// tests/ui/run-ui.js — the UI smoke test. Opens the sheet in a hidden Electron window with your
// real characters (read only: nothing is saved), opens each character and every tab, and fails on
// any script error, console error or empty panel.
//
//   npm run test:ui                         your characters, from the app's data folder
//   npm run test:ui -- --data "D:\Some\Folder"   another data folder (holding characters\)
//   npm run test:ui -- --only Lily          one character
//   npm run test:ui -- --show               watch it run
//
// Run `npm run build` first if src/*.ts or src/data changed (the databases come from dist/data).

const { app, BrowserWindow } = require('electron');
const path = require('path');
const { sheetSmoke } = require('./smoke');
const { defaultDataFolder, ROOT } = require('./fixture');

const argValue = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const dataFolder = argValue('--data') || defaultDataFolder();
const only = argValue('--only');
const show = process.argv.includes('--show');

// Its own profile, so the test never touches the app's settings, cache or window position.
app.setPath('userData', path.join(app.getPath('temp'), 'mystara-sheet-ui-test'));

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        show, width: 1400, height: 1000,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true, nodeIntegration: false, sandbox: false,
            additionalArguments: [`--sheet-test-data=${dataFolder}`],
        },
    });
    const crashes = [];
    win.webContents.on('render-process-gone', (_e, details) => crashes.push(`The page crashed: ${details.reason}`));
    win.webContents.on('preload-error', (_e, file, err) => crashes.push(`Preload failed: ${err && err.message}`));

    let result;
    try {
        await win.loadFile(path.join(ROOT, 'src', 'index.html'));
        result = await win.webContents.executeJavaScript(`(${sheetSmoke.toString()})(${JSON.stringify({ only })})`, true);
    } catch (err) {
        result = { ok: false, characters: [], errors: [String(err && err.stack || err)] };
    }

    console.log(`\nUI smoke test — characters from ${dataFolder}\n`);
    for (const c of result.characters) {
        const bad = c.problems.length || c.errors.length;
        console.log(`${bad ? 'FAIL' : 'ok  '}  ${c.name}: ${c.tabs} tabs`);
        c.problems.forEach(p => console.log(`        - ${p}`));
        c.errors.forEach(e => console.log(`        - ${e.split('\n')[0]}`));
    }
    (result.errors || []).concat(crashes).forEach(e => console.log(`FAIL  ${e}`));
    const ok = result.ok && crashes.length === 0;
    console.log(`\n${ok ? 'All characters and tabs opened without errors.' : 'Problems found (see above).'}\n`);
    app.exit(ok ? 0 : 1);
});
