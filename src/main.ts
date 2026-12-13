import { app, BrowserWindow, ipcMain, IpcMainInvokeEvent, dialog, MessageBoxOptions, shell, screen } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { promises as fsPromises } from 'fs';
import { catalogueFile, readDesigns, changeDesign, mergeDesigns } from './custom-items';
import { randomUUID } from 'crypto';

function createWindow() {
    // The window opens where and how big it was last time (kept in settings.json), if that
    // place is still on a screen; otherwise a comfortable default.
    const saved = readSettings().window;
    const onScreen = (b: any) => {
        try { return screen.getAllDisplays().some((d: any) => { const a = d.workArea; return b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y >= a.y - 20 && b.y < a.y + a.height - 50; }); }
        catch { return false; }
    };
    const bounds = saved && saved.width >= 700 && saved.height >= 500 && onScreen(saved)
        ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : { width: 1240, height: 900 };
    const mainWindow = new BrowserWindow({
        ...bounds,
        minWidth: 700,
        minHeight: 500,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js') // the bridge to the page (preload.ts)
        }
    });

    if (saved && saved.maximized) mainWindow.maximize();
    mainWindow.on('close', () => {
        try {
            const b = mainWindow.getNormalBounds();
            const s = readSettings();
            s.window = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: mainWindow.isMaximized() };
            writeSettings(s);
        } catch { /* never block closing */ }
    });

    mainWindow.loadFile(path.join(__dirname, '../src/index.html'));
    // Links to web pages (the gazetteer's sources) open in the web browser, never inside the sheet.
    mainWindow.webContents.setWindowOpenHandler(({ url }: { url: string }) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (e: any, url: string) => {
        if (/^https?:\/\//i.test(url)) { e.preventDefault(); shell.openExternal(url); }
    });

    // Keep a log of the sheet's warnings and errors (app.log next to the saved characters),
    // so problems can be traced after the fact.
    const logFile = path.join(app.getPath('userData'), 'app.log');
    const writeLog = (text: string) => {
        try {
            if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1_000_000) fs.renameSync(logFile, logFile + '.old');
            fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${text}\n`);
        } catch { /* logging must never break the app */ }
    };
    mainWindow.webContents.on('console-message', (...args: any[]) => {
        const e = args[0] || {};
        // Newer Electron passes one event object; older versions pass (event, level, message, line, source).
        const level = e.level ?? args[1];
        const message = e.message ?? args[2];
        const line = e.lineNumber ?? args[3];
        const source = e.sourceId ?? args[4];
        const isProblem = level === 'warning' || level === 'error' || level === 2 || level === 3;
        if (isProblem) writeLog(`${String(level).toUpperCase()} ${message} (${String(source || '').split('/').slice(-2).join('/')}:${line})`);
    });
    mainWindow.webContents.on('render-process-gone', (_e: any, details: any) => writeLog(`RENDERER GONE ${JSON.stringify(details)}`));
    writeLog(`Started (version ${APP_VERSION || app.getVersion()})`);
    // What the screen and graphics card are doing, to make sense of a blurred or broken display.
    try {
        const d = screen.getPrimaryDisplay();
        const gpu = app.getGPUFeatureStatus() as unknown as Record<string, string>;
        writeLog(`Display ${d.size.width}x${d.size.height} at ${Math.round(d.scaleFactor * 100)}% scaling; graphics acceleration ${GRAPHICS_ON ? 'on' : 'off'}; `
            + `gpu ${['gpu_compositing', 'rasterization', 'webgl'].map(k => `${k}=${gpu[k]}`).join(' ')}`);
    } catch { /* logging must never break the app */ }
}

// One data folder for every way of starting the app. "npm start" (electron ./dist/main.js) has no
// package.json name, so Electron called it "Electron"; the built .exe is called "dnd-sheet-app".
// Both now use %APPDATA%\Mystara Character Sheet, and characters saved by either are copied in once
// (files that already exist are never overwritten; the old folders are left as they were).
const DATA_DIR = path.join(app.getPath('appData'), 'Mystara Character Sheet');
// The app's version, from package.json beside dist\ (the project folder, or resources\app in the
// built app, where the release script writes it). Shown in the title bar and the File menu.
const APP_VERSION: string = (() => {
    try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || ''); } catch { return ''; }
})();
ipcMain.handle('app-version', () => APP_VERSION);
app.setPath('userData', DATA_DIR);
// One copy of the app at a time: two windows saving the same characters would overwrite each
// other (and Chromium cannot share its cache folder). Starting it again brings the open window forward.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    });
}
function copyMissing(from: string, to: string) {
    if (!fs.existsSync(from)) return;
    if (fs.statSync(from).isDirectory()) {
        if (!fs.existsSync(to)) fs.mkdirSync(to, { recursive: true });
        for (const f of fs.readdirSync(from)) copyMissing(path.join(from, f), path.join(to, f));
    } else if (!fs.existsSync(to)) {
        fs.copyFileSync(from, to);
    }
}
// Each old folder is copied in only once (a marker file remembers it), so characters deleted or
// renamed here do not come back from the old folders at the next start. Where the characters
// folder already had files before markers existed, the copy was made by an earlier version.
const hadCharacters = fs.existsSync(path.join(DATA_DIR, 'characters')) && fs.readdirSync(path.join(DATA_DIR, 'characters')).some((f: string) => f.endsWith('.json'));
for (const old of ['Electron', 'dnd-sheet-app']) {
    const base = path.join(app.getPath('appData'), old);
    const marker = path.join(DATA_DIR, `.imported-${old}`);
    try {
        if (fs.existsSync(marker)) continue;
        if (!hadCharacters) {
            copyMissing(path.join(base, 'characters'), path.join(DATA_DIR, 'characters'));
            copyMissing(path.join(base, 'parties.json'), path.join(DATA_DIR, 'parties.json'));
        }
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(marker, `Characters from ${base} were copied here on ${new Date().toISOString()}; they are not copied again.\n`);
    } catch (err) {
        console.error(`Could not copy saved characters from ${base}:`, err);
    }
}

// --- Where the characters live -------------------------------------------------
// By default in %APPDATA%\Mystara Character Sheet (characters\ and parties.json). The player can
// choose another folder instead, for example inside OneDrive, Dropbox or Google Drive, so the
// characters follow them between computers; the choice is kept in settings.json. Backups, logs
// and settings always stay on this computer.
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
type Settings = { dataFolder?: string; window?: { x: number; y: number; width: number; height: number; maximized?: boolean }; graphicsAcceleration?: boolean };
function readSettings(): Settings {
    try { const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); return s && typeof s === 'object' ? s : {}; } catch { return {}; }
}
function writeSettings(s: Settings): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2), 'utf8');
}
// Graphics acceleration: on unless the player turned it off (File menu), or the app was started
// with --disable-gpu. Some graphics drivers draw the sheet's text broken or blurred with it on.
// It has to be decided before the app is ready, so a change takes effect at the next start.
const GRAPHICS_ON = readSettings().graphicsAcceleration !== false && !process.argv.includes('--disable-gpu');
if (!GRAPHICS_ON) app.disableHardwareAcceleration();
ipcMain.handle('get-graphics', () => ({ on: GRAPHICS_ON }));
ipcMain.handle('set-graphics', (_e: IpcMainInvokeEvent, on: unknown) => {
    const s = readSettings();
    if (on === false) s.graphicsAcceleration = false; else delete s.graphicsAcceleration;
    writeSettings(s);
    // Start again with the new setting: closing the window saves its place, then the app quits
    // and the relaunch begins.
    app.relaunch();
    BrowserWindow.getAllWindows().forEach(w => w.close());
    return true;
});
let DATA_ROOT = DATA_DIR;
let CHAR_DIR = path.resolve(DATA_DIR, 'characters');
let HISTORY_DIR = path.join(CHAR_DIR, 'history');
let PARTIES_FILE = path.join(DATA_DIR, 'parties.json');
let dataFolderMissing: string | null = null;        // chosen folder not found at start (cloud drive not ready?)
function useDataRoot(root: string): void {
    const r = path.resolve(root);
    fs.mkdirSync(path.join(r, 'characters'), { recursive: true });
    DATA_ROOT = r;
    CHAR_DIR = path.resolve(r, 'characters');
    HISTORY_DIR = path.join(CHAR_DIR, 'history');
    PARTIES_FILE = path.join(r, 'parties.json');
}
(() => {
    const chosen = readSettings().dataFolder;
    if (typeof chosen === 'string' && chosen) {
        try {
            if (fs.existsSync(chosen) && fs.statSync(chosen).isDirectory()) { useDataRoot(chosen); return; }
        } catch (err) { console.error('Could not use the chosen data folder:', err); }
        dataFolderMissing = chosen;
    }
    useDataRoot(DATA_DIR);
})();
function countCharacters(root: string): number {
    try { return fs.readdirSync(path.join(root, 'characters')).filter((f: string) => f.endsWith('.json')).length; } catch { return 0; }
}
// When a file was last read or written by this window: a newer file on disk was changed elsewhere
// (another computer, through the cloud folder), and is kept in History before it is overwritten.
const seenMtime = new Map<string, number>();
function noteMtime(file: string): void {
    try { seenMtime.set(file, fs.statSync(file).mtimeMs); } catch { /* not there */ }
}

// 1. The list of characters
ipcMain.handle('get-characters-list', (_event, details = false) => {
    const files = fs.readdirSync(CHAR_DIR).filter((f: string) => f.endsWith('.json'));
    return files.map((file: string) => {
        const filePath = path.join(CHAR_DIR, file);
        try {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            const basic = { id: file, name: data.name, class: data.characterClass, level: data.level,
                archived: !!data.roster?.archived, template: !!data.roster?.template, favourite: !!data.roster?.favourite };
            if (!details) return { ...basic, links:data.roster?.links };
            const { roster, bio, campaignNotes, notes, race, alignment, hitPoints, armorClass, experiencePoints,
                coins, vaultCoins, bagsOfHolding, mounts } = data;
            const purses = (items: any) => Array.isArray(items) ? items.map(i => ({ id: i?.id, name: i?.name, coins: i?.coins, location: i?.location })) : [];
            return { ...basic, modified: fs.statSync(filePath).mtimeMs, details: {
                roster, bio, campaignNotes, notes, race, alignment, hitPoints, armorClass, experiencePoints,
                characterClass: data.characterClass, deity: data.deity, dominion: data.dominion,
                holdings: data.holdings, extraSlots:data.extraSlots, gearSets:data.gearSets, packs:data.packs, inventory: data.inventory, paperdoll: data.paperdoll,
                spellbook: data.spellbook, skills: data.skills, research: data.arcana?.research,
                abilities: data.abilities, conDrain: data.conDrain, sheetEffects: data.sheetEffects,
                artifactEffects: data.artifactEffects, calendar: { t: data.calendar?.t },
                coins, vaultCoins, bagsOfHolding: purses(bagsOfHolding), mounts: purses(mounts)
            } };
        } catch (e) {
            return { id: file, name: "Error Loading", class: "Unknown", level: 0 };
        }
    });
});

ipcMain.handle('get-classes-db', () => {
    try {
        const candidatePaths = [
            path.join(__dirname, 'classes_2.js'),
            path.join(__dirname, 'classes.js'),
            path.join(__dirname, 'data', 'classes_2.js'),
            path.join(__dirname, 'data', 'classes.js')
        ];

        for (const p of candidatePaths) {
            if (fs.existsSync(p)) {
                delete require.cache[require.resolve(p)];
                const loaded = require(p);
                if (loaded && loaded.ClassesDatabase) {
                    return loaded.ClassesDatabase;
                }
            }
        }
    } catch (err) {
        console.error("Could not load ClassesDatabase:", err);
    }
    return {};
});

ipcMain.handle('get-spells-db', () => {
    try {
        const candidatePaths = [
            path.join(__dirname, 'data', 'spells_db.js'),
            path.join(__dirname, 'spells_db.js')
        ];
        for (const p of candidatePaths) {
            if (fs.existsSync(p)) {
                delete require.cache[require.resolve(p)];
                return require(p).SpellsDatabase || {};
            }
        }
    } catch (err) { 
        console.error("Error loading SpellsDatabase:", err); 
    }
    return {};
});

ipcMain.handle('get-deities-db', () => {
    try {
        const candidatePaths = [
            path.join(__dirname, 'data', 'deities_db.js'),
            path.join(__dirname, 'deities_db.js')
        ];
        for (const p of candidatePaths) {
            if (fs.existsSync(p)) {
                delete require.cache[require.resolve(p)];
                return require(p).DeitiesDatabase || {};
            }
        }
    } catch (err) {
        console.error("Error loading DeitiesDatabase:", err);
    }
    return {};
});

ipcMain.handle('get-weapons-db', () => {
    try {
        const candidatePaths = [
            path.join(__dirname, 'weapons_db.js'),
            path.join(__dirname, 'data', 'weapons_db.js')
        ];
        for (const p of candidatePaths) {
            if (fs.existsSync(p)) {
                delete require.cache[require.resolve(p)];
                const loaded = require(p);
                if (loaded && loaded.WeaponsDatabase) return loaded.WeaponsDatabase;
            }
        }
    } catch (err) {
        console.error("Error loading WeaponsDatabase:", err);
    }
    return {};
});

// --- Character file access -------------------------------------------------
// Every file name that comes from the renderer is validated here, so a
// malicious or malformed value can never reach outside the characters folder.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveCharacterPath(filename: unknown): string {
    if (typeof filename !== 'string' || !/^[\w.-]+\.json$/.test(filename)) {
        throw new Error(`Invalid character file name: ${String(filename)}`);
    }
    const full = path.resolve(CHAR_DIR, filename);
    if (path.dirname(full) !== CHAR_DIR) throw new Error('Path escapes the characters folder');
    return full;
}

// --- Version history -----------------------------------------------------
// Before a character file is overwritten, the previous copy is kept as a restore
// point in characters/history/<uuid>/<timestamp>.json: at most one every
// HISTORY_INTERVAL_MS while editing (always when forced), keeping HISTORY_KEEP.
const HISTORY_INTERVAL_MS = 10 * 60 * 1000;
const HISTORY_KEEP = 40;
const VERSION_RE = /^\d{10,16}\.json$/;

function historyDirFor(filename: unknown): string | null {
    if (typeof filename !== 'string') return null;
    const id = filename.replace(/\.json$/, '');
    if (!UUID_RE.test(id)) return null;              // legacy name-based files get history once migrated
    return path.join(HISTORY_DIR, id);
}

async function listVersionFiles(dir: string): Promise<string[]> {
    try {
        return (await fsPromises.readdir(dir)).filter(f => VERSION_RE.test(f)).sort().reverse();   // newest first
    } catch {
        return [];
    }
}

async function snapshotBeforeWrite(target: string, filename: string, force: boolean): Promise<void> {
    const dir = historyDirFor(filename);
    if (!dir || !fs.existsSync(target)) return;
    const existing = await listVersionFiles(dir);
    const newest = existing[0] ? Number(existing[0].replace('.json', '')) : 0;
    if (!force && Date.now() - newest < HISTORY_INTERVAL_MS) return;
    await fsPromises.mkdir(dir, { recursive: true });
    await fsPromises.copyFile(target, path.join(dir, `${Date.now()}.json`));
    for (const old of (await listVersionFiles(dir)).slice(HISTORY_KEEP)) {
        await fsPromises.rm(path.join(dir, old), { force: true });
    }
}

ipcMain.handle('list-character-versions', async (_event: IpcMainInvokeEvent, filename: unknown) => {
    resolveCharacterPath(filename);
    const dir = historyDirFor(filename);
    if (!dir) return [];
    const out = [];
    for (const file of await listVersionFiles(dir)) {
        try {
            const data = JSON.parse(await fsPromises.readFile(path.join(dir, file), 'utf8'));
            out.push({ file, savedAt: Number(file.replace('.json', '')), name: data.name, characterClass: data.characterClass,
                       level: data.level, experiencePoints: data.experiencePoints, hitPoints: data.hitPoints });
        } catch {
            out.push({ file, savedAt: Number(file.replace('.json', '')), name: '(unreadable)' });
        }
    }
    return out;
});

ipcMain.handle('load-character-version', async (_event: IpcMainInvokeEvent, filename: unknown, versionFile: unknown) => {
    resolveCharacterPath(filename);
    const dir = historyDirFor(filename);
    if (!dir || typeof versionFile !== 'string' || !VERSION_RE.test(versionFile)) throw new Error('Invalid version');
    return JSON.parse(await fsPromises.readFile(path.join(dir, versionFile), 'utf8'));
});

// 2. Loading a character
ipcMain.handle('load-character-data', async (_event: IpcMainInvokeEvent, filename: unknown) => {
    const full = resolveCharacterPath(filename);
    const data = await fsPromises.readFile(full, 'utf8');
    noteMtime(full);
    return JSON.parse(data);
});

// Patch only the roster fields, including for legacy sheets named before UUIDs.
ipcMain.handle('update-roster-profile', async (_event, filename: string, patch: Record<string, unknown>) => {
    const full = resolveCharacterPath(filename);
    const raw = await fsPromises.readFile(full, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid character');
    const profile = { ...data.roster };
    for (const key of ['race','title','nickname','status','campaign','ruleMode','player','role','location','tags','notes',
        'birthplace','nationality','heritage','residence','faith','patron','allegiance','memberships','estates','relations'])
        if (typeof patch[key] === 'string') profile[key] = patch[key];
    for (const key of ['archived','favourite'])
        if (typeof patch[key] === 'boolean') profile[key] = patch[key];
    if (Array.isArray(patch.links)) {
        profile.links = patch.links.map(link => {
            if (!link || typeof link.file !== 'string' || typeof link.role !== 'string' || link.file === filename)
                throw new Error('Invalid relationship');
            resolveCharacterPath(link.file);
            return { file: link.file, role: link.role.slice(0, 120), name: String(link.name || '').slice(0, 200) };
        });
    }
    data.roster = profile;
    await snapshotBeforeWrite(full, filename, false);
    if (raw !== await fsPromises.readFile(full, 'utf8')) throw new Error('Character changed. Reopen the roster and try again.');
    const tmp = full + '.profile.tmp';
    await fsPromises.writeFile(tmp, JSON.stringify(data, null, 4), 'utf8');
    await fsPromises.rename(tmp, full);
    noteMtime(full);
    return profile;
});

// 3. Saving. Files are named by a stable UUID (not by character name), so
// renaming a character or giving two characters the same name can no longer
// overwrite or delete another sheet. Writes are atomic (temp file + rename),
// and a legacy name-based file is removed only AFTER the new file is on disk.
ipcMain.handle('save-character', async (_event: IpcMainInvokeEvent, payload: unknown) => {
    const { data, oldFilename, snapshot } = (payload ?? {}) as { data?: any; oldFilename?: unknown; snapshot?: boolean };
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid character payload');

    if (typeof data.id !== 'string' || !UUID_RE.test(data.id)) data.id = randomUUID();
    const filename = `${data.id}.json`;
    const target = resolveCharacterPath(filename);
    const tmp = `${target}.tmp`;

    // Changed on disk since this window read or wrote it (another computer, through a cloud folder):
    // that version is kept in History first, so nothing is lost.
    let overwroteNewer = false;
    try {
        const seen = seenMtime.get(target);
        if (seen !== undefined && fs.existsSync(target) && fs.statSync(target).mtimeMs > seen + 1500) overwroteNewer = true;
    } catch { /* not there */ }
    await snapshotBeforeWrite(target, filename, Boolean(snapshot) || overwroteNewer);
    await fsPromises.writeFile(tmp, JSON.stringify(data, null, 4), 'utf8');
    await fsPromises.rename(tmp, target);
    noteMtime(target);

    if (typeof oldFilename === 'string' && oldFilename && oldFilename !== filename) {
        await fsPromises.rm(resolveCharacterPath(oldFilename), { force: true });
    }
    return { filename, id: data.id as string, overwroteNewer };
});

ipcMain.handle('get-designs', () => readDesigns(DATA_ROOT));
ipcMain.handle('change-design', (_event: IpcMainInvokeEvent, change: Parameters<typeof changeDesign>[1]) => changeDesign(DATA_ROOT, change));

// Parties: one shared file beside the characters folder (members, treasury, notes).
ipcMain.handle('get-parties', async () => {
    try {
        const data = JSON.parse(await fsPromises.readFile(PARTIES_FILE, 'utf8'));
        if (!Array.isArray(data?.parties)) throw new Error('Invalid party data');
        return data;
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { parties: [] };
        return { parties: [], readError: true };
    }
});
ipcMain.handle('save-parties', async (_event: IpcMainInvokeEvent, payload: unknown) => {
    const data = payload as { parties?: unknown; readError?: boolean };
    if (data?.readError) throw new Error('Could not read parties.json. The original file has been kept.');
    if (!data || typeof data !== 'object' || !Array.isArray(data.parties)) throw new Error('Invalid parties payload');
    const tmp = `${PARTIES_FILE}.tmp`;
    await fsPromises.writeFile(tmp, JSON.stringify(data, null, 4), 'utf8');
    await fsPromises.rename(tmp, PARTIES_FILE);
    return true;
});

// --- Backups ---------------------------------------------------------------
// Copies of every character file (and parties.json) in Mystara Character Sheet\backups:
// automatically once a week, before each level-up (that character only), or on demand.
// Each backup is a folder "<date> <time> <reason>" with a backup.json describing it.
const BACKUP_DIR = path.join(app.getPath('userData'), 'backups');
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP = { weekly: 12, levelup: 40, manual: 40 } as Record<string, number>;
type BackupKind = 'weekly' | 'levelup' | 'manual';
type BackupFile = { file: string; name?: string; characterClass?: string; level?: number; experiencePoints?: number };
type BackupMeta = { kind: BackupKind; reason: string; created: number; files: BackupFile[] };

function stamp(d = new Date()): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
function safeLabel(s: string): string { return s.replace(/[^\p{L}\p{N} .()'_-]+/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || 'backup'; }

async function readMeta(folder: string): Promise<BackupMeta | null> {
    try { return JSON.parse(await fsPromises.readFile(path.join(BACKUP_DIR, folder, 'backup.json'), 'utf8')); } catch { return null; }
}
async function listBackupFolders(): Promise<{ folder: string; meta: BackupMeta }[]> {
    let dirs: string[] = [];
    try { dirs = await fsPromises.readdir(BACKUP_DIR); } catch { return []; }
    const out: { folder: string; meta: BackupMeta }[] = [];
    for (const d of dirs) {
        const meta = await readMeta(d);
        if (meta) out.push({ folder: d, meta });
    }
    return out.sort((a, b) => b.meta.created - a.meta.created);           // newest first
}
async function describeCharacter(full: string, file: string): Promise<BackupFile> {
    try {
        const d = JSON.parse(await fsPromises.readFile(full, 'utf8'));
        return { file, name: d.name, characterClass: d.characterClass, level: d.level, experiencePoints: d.experiencePoints };
    } catch { return { file, name: '(unreadable)' }; }
}
// Copy the given character files (all when none given) into a new backup folder.
async function makeBackup(kind: BackupKind, reason: string, only?: string[]): Promise<{ folder: string; count: number }> {
    const files = only ?? fs.readdirSync(CHAR_DIR).filter((f: string) => f.endsWith('.json'));
    let folder = `${stamp()} ${safeLabel(reason)}`;
    for (let n = 2; fs.existsSync(path.join(BACKUP_DIR, folder)); n++) folder = `${stamp()} ${safeLabel(reason)} (${n})`;
    const dir = path.join(BACKUP_DIR, folder);
    await fsPromises.mkdir(dir, { recursive: true });
    const meta: BackupMeta = { kind, reason, created: Date.now(), files: [] };
    for (const f of files) {
        const src = resolveCharacterPath(f);
        if (!fs.existsSync(src)) continue;
        await fsPromises.copyFile(src, path.join(dir, f));
        meta.files.push(await describeCharacter(src, f));
    }
    const catalogue = path.join(DATA_ROOT, catalogueFile);
    if (!only && fs.existsSync(catalogue)) await fsPromises.copyFile(catalogue, path.join(dir, catalogueFile));
    if (!only && fs.existsSync(PARTIES_FILE)) await fsPromises.copyFile(PARTIES_FILE, path.join(dir, 'parties.json'));
    await fsPromises.writeFile(path.join(dir, 'backup.json'), JSON.stringify(meta, null, 2), 'utf8');
    // Keep only the newest backups of this kind.
    const sameKind = (await listBackupFolders()).filter(b => b.meta.kind === kind);
    for (const old of sameKind.slice(KEEP[kind] ?? 40)) await fsPromises.rm(path.join(BACKUP_DIR, old.folder), { recursive: true, force: true });
    return { folder, count: meta.files.length };
}
// The weekly backup: made when the newest weekly one is a week old (checked at start and every 6 hours).
async function weeklyBackupIfDue(): Promise<void> {
    try {
        const last = (await listBackupFolders()).find(b => b.meta.kind === 'weekly');
        if (last && Date.now() - last.meta.created < WEEK_MS) return;
        if (!fs.readdirSync(CHAR_DIR).some((f: string) => f.endsWith('.json'))) return;
        await makeBackup('weekly', 'weekly');
    } catch (err) { console.error('Weekly backup failed:', err); }
}
function backupFolderPath(folder: unknown): string {
    if (typeof folder !== 'string' || !/^[\p{L}\p{N} .()'_-]+$/u.test(folder)) throw new Error('Invalid backup folder');
    const full = path.resolve(BACKUP_DIR, folder);
    if (path.dirname(full) !== path.resolve(BACKUP_DIR)) throw new Error('Path escapes the backups folder');
    return full;
}

ipcMain.handle('list-backups', async () => (await listBackupFolders()).map(b => ({ folder: b.folder, ...b.meta })));
ipcMain.handle('backup-all', async (_e: IpcMainInvokeEvent, reason: unknown) => makeBackup('manual', typeof reason === 'string' && reason ? reason : 'manual'));
ipcMain.handle('backup-character', async (_e: IpcMainInvokeEvent, filename: unknown, reason: unknown) => {
    resolveCharacterPath(filename);
    return makeBackup('levelup', typeof reason === 'string' && reason ? reason : 'before level-up', [filename as string]);
});
ipcMain.handle('load-backup-file', async (_e: IpcMainInvokeEvent, folder: unknown, file: unknown) => {
    const dir = backupFolderPath(folder);
    if (typeof file !== 'string' || !/^[\w.-]+\.json$/.test(file) || file === 'backup.json' || file === catalogueFile || file === 'parties.json') throw new Error('Invalid file');
    return JSON.parse(await fsPromises.readFile(path.join(dir, file), 'utf8'));
});
ipcMain.handle('open-backups-folder', async (_e: IpcMainInvokeEvent, folder: unknown) => {
    await fsPromises.mkdir(BACKUP_DIR, { recursive: true });
    return shell.openPath(folder ? backupFolderPath(folder) : BACKUP_DIR);
});

// --- Choosing the characters folder ---------------------------------------------
ipcMain.handle('data-folder-info', () => ({
    folder: DATA_ROOT, charactersFolder: CHAR_DIR, defaultFolder: DATA_DIR, backupsFolder: BACKUP_DIR,
    isDefault: path.resolve(DATA_ROOT) === path.resolve(DATA_DIR), missing: dataFolderMissing, count: countCharacters(DATA_ROOT),
}));
ipcMain.handle('choose-data-folder', async (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const opts: any = { title: 'Choose a folder for your characters', defaultPath: DATA_ROOT, properties: ['openDirectory', 'createDirectory'] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (win && !win.isDestroyed()) { win.focus(); win.webContents.focus(); }
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
    let folder = path.resolve(r.filePaths[0]);
    // The characters folder itself was picked: use the folder that holds it.
    try { if (path.basename(folder).toLowerCase() === 'characters' && fs.readdirSync(folder).some((f: string) => f.endsWith('.json'))) folder = path.dirname(folder); } catch { /* unreadable */ }
    return { folder, count: countCharacters(folder), same: folder === path.resolve(DATA_ROOT), hasParties: fs.existsSync(path.join(folder, 'parties.json')),
             isDefault: folder === path.resolve(DATA_DIR) };
});
// Switch to another folder (null: back to the default one). With bring, this computer's characters
// are copied there first: a character already there is replaced only by a newer copy; the originals
// stay where they were, as a safety copy.
ipcMain.handle('set-data-folder', async (_e: IpcMainInvokeEvent, folder: unknown, bring: unknown) => {
    const target = folder === null || folder === undefined || folder === '' ? path.resolve(DATA_DIR) : (typeof folder === 'string' ? path.resolve(folder) : '');
    if (!target || !path.isAbsolute(target)) throw new Error('Invalid folder');
    const backups = path.resolve(BACKUP_DIR);
    if (target === backups || target.startsWith(backups + path.sep)) throw new Error('The backups folder cannot hold the characters.');
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error('That folder cannot be found.');
    const probe = path.join(target, `.mystara-write-test-${Date.now()}`);
    try { fs.writeFileSync(probe, 'ok'); fs.rmSync(probe, { force: true }); } catch { throw new Error('The sheet cannot write in that folder.'); }
    let copied = 0, kept = 0;
    const from = DATA_ROOT;
    if (bring && target !== path.resolve(from)) {
        const src = path.join(from, 'characters'), dst = path.join(target, 'characters');
        await fsPromises.mkdir(dst, { recursive: true });
        for (const f of fs.readdirSync(src).filter((x: string) => x.endsWith('.json'))) {
            const a = path.join(src, f), b = path.join(dst, f);
            if (!fs.existsSync(b) || fs.statSync(a).mtimeMs > fs.statSync(b).mtimeMs + 1000) { await fsPromises.copyFile(a, b); copied++; }
            else kept++;
        }
        copyMissing(path.join(src, 'history'), path.join(dst, 'history'));
        mergeDesigns(from, target);
        const pa = path.join(from, 'parties.json'), pb = path.join(target, 'parties.json');
        if (fs.existsSync(pa) && !fs.existsSync(pb)) await fsPromises.copyFile(pa, pb);
        // Maps: copy the images that are not there yet, and add this computer's maps to the list.
        const mine = readMapList(from);
        if (mine.length) {
            const theirs = readMapList(target);
            fs.mkdirSync(mapsDir(target), { recursive: true });
            for (const m of mine) {
                if (m.dir) { copyMissing(path.join(mapsDir(from), m.dir), path.join(mapsDir(target), m.dir)); }
                const a = path.join(mapsDir(from), m.file), b = path.join(mapsDir(target), m.file);
                if (fs.existsSync(a) && !fs.existsSync(b)) { fs.mkdirSync(path.dirname(b), { recursive: true }); await fsPromises.copyFile(a, b); }
                if (!theirs.some(t => t.id === m.id)) theirs.push(m);
            }
            fs.writeFileSync(path.join(mapsDir(target), 'maps.json'), JSON.stringify({ maps: theirs }, null, 2), 'utf8');
        }
    }
    useDataRoot(target);
    dataFolderMissing = null;
    seenMtime.clear();
    startBundledMaps();
    const s = readSettings();
    if (target === path.resolve(DATA_DIR)) delete s.dataFolder; else s.dataFolder = target;
    writeSettings(s);
    return { folder: DATA_ROOT, copied, kept, count: countCharacters(DATA_ROOT) };
});
ipcMain.handle('open-data-folder', async () => shell.openPath(DATA_ROOT));

// --- World maps -------------------------------------------------------------------
// The map images live in <characters folder's parent>/maps, so they follow a chosen OneDrive or
// Dropbox folder too. maps/maps.json lists them; every character's pins refer to a map by its id.
// A big map can be cut into tiles (dir/L0/c_r.jpg, dir/L1/..., dir/base.jpg): the sheet then shows
// base.jpg and loads only the sharp tiles in view. tiles = { w, h, size, levels, ext } of the full picture.
type MapEntry = { id: string; name: string; file: string; added: number; dir?: string; tiles?: any; default?: boolean };
const MAP_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
function mapsDir(root = DATA_ROOT): string { return path.join(root, 'maps'); }
function readMapList(root = DATA_ROOT): MapEntry[] {
    try {
        const d = JSON.parse(fs.readFileSync(path.join(mapsDir(root), 'maps.json'), 'utf8'));
        const inside = (p: string) => { const full = path.resolve(mapsDir(root), p); return full.startsWith(path.resolve(mapsDir(root)) + path.sep); };
        const list = (Array.isArray(d?.maps) ? d.maps : []).filter((m: any) => m && typeof m.id === 'string' && typeof m.file === 'string' && inside(m.file) && (!m.dir || inside(m.dir)));
        // The default map (for every character) comes first.
        return list.sort((a: any, b: any) => (b.default ? 1 : 0) - (a.default ? 1 : 0));
    } catch { return []; }
}
async function writeMapList(list: MapEntry[]): Promise<void> {
    await fsPromises.mkdir(mapsDir(), { recursive: true });
    const file = path.join(mapsDir(), 'maps.json'), tmp = `${file}.tmp`;
    await fsPromises.writeFile(tmp, JSON.stringify({ maps: list }, null, 2), 'utf8');
    await fsPromises.rename(tmp, file);
}
function mapView(m: MapEntry) {
    const full = path.join(mapsDir(), m.file);
    const exists = fs.existsSync(full);
    const { pathToFileURL } = require('url');
    const tilesUrl = m.dir && m.tiles ? `${pathToFileURL(path.join(mapsDir(), m.dir)).href}/` : '';
    return { ...m, missing: !exists, url: exists ? `${pathToFileURL(full).href}?v=${Math.round(fs.statSync(full).mtimeMs)}` : '', tilesUrl };
}
// --- Maps that come with the app ----------------------------------------------------
// The release carries maps every player gets (resources\app\maps: the Known World with its hex grid
// and gazetteer). Each is copied into the maps folder once, when the app starts or the characters
// folder changes; a map the player removed is not brought back (maps/bundled.json remembers what was
// offered there). The gazetteer files belong to the app: a newer release replaces older copies.
const BUNDLED_MAPS = path.join(app.getAppPath(), 'maps');
async function copyTree(from: string, to: string, replace: boolean): Promise<number> {
    let n = 0;
    let st: fs.Stats;
    try { st = await fsPromises.stat(from); } catch { return 0; }
    if (st.isDirectory()) {
        await fsPromises.mkdir(to, { recursive: true });
        for (const f of await fsPromises.readdir(from)) n += await copyTree(path.join(from, f), path.join(to, f), replace);
        return n;
    }
    if (fs.existsSync(to)) {
        if (!replace) return 0;
        try { if ((await fsPromises.readFile(from)).equals(await fsPromises.readFile(to))) return 0; } catch { /* copy it */ }
    }
    const tmp = `${to}.tmp`;
    await fsPromises.copyFile(from, tmp);
    await fsPromises.rename(tmp, to);
    return 1;
}
async function installBundledMaps(): Promise<void> {
    if (path.resolve(BUNDLED_MAPS) === path.resolve(mapsDir())) return;
    let bundled: any[] = [];
    try { bundled = JSON.parse(await fsPromises.readFile(path.join(BUNDLED_MAPS, 'maps.json'), 'utf8')).maps; } catch { return; }
    if (!Array.isArray(bundled) || !bundled.length) return;
    const offeredFile = path.join(mapsDir(), 'bundled.json');
    let offered: string[] = [];
    try { const o = JSON.parse(fs.readFileSync(offeredFile, 'utf8')).offered; if (Array.isArray(o)) offered = o; } catch { /* none yet */ }
    let list = readMapList(), changed = false, offeredChanged = false;
    for (const m of bundled) {
        if (!m || typeof m.id !== 'string' || typeof m.dir !== 'string' || typeof m.file !== 'string') continue;
        const src = path.join(BUNDLED_MAPS, m.dir);
        let mine: any = list.find(x => x.id === m.id);
        if (!mine && !offered.includes(m.id)) {
            await copyTree(src, path.join(mapsDir(), m.dir), false);
            mine = { ...m, added: Date.now() };
            list.push(mine); changed = true;
        }
        if (!offered.includes(m.id)) { offered.push(m.id); offeredChanged = true; }
        if (mine && mine.dir) {
            const n = await copyTree(path.join(src, 'gazetteer'), path.join(mapsDir(), mine.dir, 'gazetteer'), true);
            if (n) console.log(`Gazetteer of ${m.name}: ${n} file(s) brought up to date.`);
            if (!mine.hex && m.hex) { mine.hex = m.hex; changed = true; }
        }
    }
    if (changed) await writeMapList(list.sort((a: any, b: any) => (b.default ? 1 : 0) - (a.default ? 1 : 0)));
    if (offeredChanged) {
        await fsPromises.mkdir(mapsDir(), { recursive: true });
        await fsPromises.writeFile(offeredFile, JSON.stringify({ offered }, null, 2), 'utf8');
    }
}
let bundledMapsReady: Promise<void> = Promise.resolve();
function startBundledMaps(): void {
    bundledMapsReady = bundledMapsReady.then(installBundledMaps).catch(err => console.error('Could not install the maps that come with the app:', err));
}
ipcMain.handle('list-maps', async () => { await bundledMapsReady; return readMapList().map(mapView); });
ipcMain.handle('add-map', async (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const opts: any = { title: 'Choose a map image', properties: ['openFile'], filters: [{ name: 'Images', extensions: MAP_EXTS.map(e => e.slice(1)) }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (win && !win.isDestroyed()) { win.focus(); win.webContents.focus(); }
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    if (!MAP_EXTS.includes(ext)) throw new Error('That is not a picture file the sheet can show.');
    const id = `map_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await fsPromises.mkdir(mapsDir(), { recursive: true });
    // A huge picture (over 8,000 pixels a side) is copied at a smaller size: it would lag badly.
    let file = id + ext;
    try {
        const { nativeImage } = require('electron');
        const img = nativeImage.createFromPath(src);
        const size = img.isEmpty() ? null : img.getSize();
        const MAX = 8000;
        if (size && Math.max(size.width, size.height) > MAX) {
            const k = MAX / Math.max(size.width, size.height);
            const small = img.resize({ width: Math.round(size.width * k), height: Math.round(size.height * k), quality: 'best' });
            file = `${id}.jpg`;
            await fsPromises.writeFile(path.join(mapsDir(), file), small.toJPEG(88));
        }
    } catch (err) { console.error('Could not check the map size:', err); }
    if (file === id + ext) await fsPromises.copyFile(src, path.join(mapsDir(), file));
    const entry: MapEntry = { id, name: path.basename(src, path.extname(src)).replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'Map', file, added: Date.now() };
    const list = readMapList(); list.push(entry);
    await writeMapList(list);
    return mapView(entry);
});
ipcMain.handle('rename-map', async (_e: IpcMainInvokeEvent, id: unknown, name: unknown) => {
    const list = readMapList(); const m = list.find(x => x.id === id);
    if (!m) throw new Error('That map is not in the library.');
    m.name = String(name || '').trim().slice(0, 80) || m.name;
    await writeMapList(list);
    return mapView(m);
});
ipcMain.handle('remove-map', async (_e: IpcMainInvokeEvent, id: unknown) => {
    const list = readMapList(); const m = list.find(x => x.id === id);
    if (!m) return false;
    await writeMapList(list.filter(x => x.id !== id));
    if (m.dir) await fsPromises.rm(path.join(mapsDir(), m.dir), { recursive: true, force: true });
    else await fsPromises.rm(path.join(mapsDir(), m.file), { force: true });
    return true;
});
// The gazetteer of a map: places described in the books, kept as JSON files in <map dir>/gazetteer/.
// Read-only for the sheet; each character keeps its own notes about them.
ipcMain.handle('get-gazetteer', async (_e: IpcMainInvokeEvent, id: unknown) => {
    await bundledMapsReady;
    const m = readMapList().find(x => x.id === id);
    if (!m || !m.dir) return [];
    const dir = path.join(mapsDir(), m.dir, 'gazetteer');
    let files: string[] = [];
    try { files = (await fsPromises.readdir(dir)).filter((f: string) => f.toLowerCase().endsWith('.json')).sort(); } catch { return []; }
    const out: any[] = [];
    for (const f of files) {
        try {
            const d = JSON.parse(await fsPromises.readFile(path.join(dir, f), 'utf8'));
            if (d && typeof d.id === 'string' && Array.isArray(d.places)) out.push(d);
        } catch (err) { console.error(`Could not read the gazetteer file ${f}:`, err); }
    }
    return out;
});
ipcMain.handle('open-maps-folder', async () => { await fsPromises.mkdir(mapsDir(), { recursive: true }); return shell.openPath(mapsDir()); });

// 4. Deleting a character for good
ipcMain.handle('delete-character', async (_event: IpcMainInvokeEvent, filename: unknown) => {
    await fsPromises.rm(resolveCharacterPath(filename), { force: true });
    return true;
});

ipcMain.handle('show-confirm', async (event: IpcMainInvokeEvent, message: string) => {
    // Attach the dialog to the sheet's window and give focus back afterwards: an unparented
    // dialog on Windows can leave the window not taking clicks or typing.
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: MessageBoxOptions = {
        type: 'warning',
        buttons: ['Cancel', 'Delete'],
        defaultId: 1,
        cancelId: 0,
        title: 'Confirm Deletion',
        message: message,
    };
    const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (win && !win.isDestroyed()) { win.focus(); win.webContents.focus(); }
    // True when the 'Delete' button (index 1) was pressed
    return result.response === 1; 
});

app.whenReady().then(() => {
    if (!gotSingleInstanceLock) return;
    startBundledMaps();
    createWindow();
    weeklyBackupIfDue();
    setInterval(weeklyBackupIfDue, 6 * 60 * 60 * 1000);
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
