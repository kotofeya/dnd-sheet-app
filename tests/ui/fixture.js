// tests/ui/fixture.js — the data the UI test gives the sheet in place of the main process: your
// characters, parties and maps (read only; nothing is ever written back), and the rule databases.
// fixtureApi() turns that data into the same window.api that src/preload.ts provides.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..');

// Where the app keeps its data: %APPDATA%\Mystara Character Sheet, or the folder chosen in its
// settings (for example in OneDrive). Characters live in <data folder>/characters.
function defaultDataFolder() {
    const base = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Mystara Character Sheet');
    try {
        const s = JSON.parse(fs.readFileSync(path.join(base, 'settings.json'), 'utf8'));
        if (s && typeof s.dataFolder === 'string' && fs.existsSync(s.dataFolder)) return s.dataFolder;
    } catch { /* no settings: the default folder */ }
    return base;
}

function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function loadFixture({ dataFolder = defaultDataFolder() } = {}) {
    const charDir = path.join(dataFolder, 'characters');
    const characters = {};
    if (fs.existsSync(charDir)) {
        for (const f of fs.readdirSync(charDir).filter(n => n.endsWith('.json')).sort()) {
            const data = readJson(path.join(charDir, f), null);
            if (data) characters[f] = data;
        }
    }
    // Maps: the player's maps folder, else the maps that come with the app.
    const userMaps = path.join(dataFolder, 'maps');
    const mapsDir = fs.existsSync(path.join(userMaps, 'maps.json')) ? userMaps : path.join(ROOT, 'maps');
    const mapList = (readJson(path.join(mapsDir, 'maps.json'), { maps: [] }).maps || []).filter(m => m && m.id && m.file);
    const maps = mapList.map(m => {
        const full = path.join(mapsDir, m.file);
        return { ...m, missing: !fs.existsSync(full), url: fs.existsSync(full) ? pathToFileURL(full).href : '',
            tilesUrl: m.dir && m.tiles ? `${pathToFileURL(path.join(mapsDir, m.dir)).href}/` : '' };
    });
    const gazetteer = {};
    for (const m of mapList.filter(x => x.dir)) {
        const dir = path.join(mapsDir, m.dir, 'gazetteer');
        gazetteer[m.id] = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort().map(n => readJson(path.join(dir, n), null)).filter(Boolean) : [];
    }
    const db = f => require(path.join(ROOT, 'dist', 'data', f));
    return {
        dataFolder,
        characters,
        parties: readJson(path.join(dataFolder, 'parties.json'), { parties: [] }),
        maps, gazetteer,
        databases: {
            classes: db('classes.js').ClassesDatabase, spells: db('spells_db.js').SpellsDatabase,
            deities: db('deities_db.js').DeitiesDatabase, weapons: db('weapons_db.js').WeaponsDatabase,
        },
    };
}

// The window.api of src/preload.ts, answered from the fixture. Saves are accepted and dropped.
// Kept free of Node so the same function can also run inside a browser page.
function fixtureApi(data) {
    const clone = v => JSON.parse(JSON.stringify(v));
    const nothing = async () => null;
    const designs = [];
    return {
        getCharactersList: async () => Object.entries(data.characters).map(([id, d]) => ({ id, name: d.name, class: d.characterClass, level: d.level })),
        loadCharacterData: async id => clone(data.characters[id]),
        // Like the app (src/main.ts): the file is named after the character's id, so the roster keeps it selected.
        saveCharacter: async payload => ({ filename: (payload && payload.data && payload.data.id ? `${payload.data.id}.json` : 'test.json'), id: payload && payload.data && payload.data.id }),
        deleteCharacter: nothing, listCharacterVersions: async () => [], loadCharacterVersion: nothing,
        showConfirm: async () => false,
        getDesigns: async () => clone(designs),
        changeDesign: async ({ action, design }) => {
            if (action === 'create') designs.push({ ...clone(design), id: 'test-' + designs.length });
            return clone(designs);
        },
        getParties: async () => clone(data.parties), saveParties: nothing,
        listBackups: async () => [], backupAll: nothing, backupCharacter: nothing, loadBackupFile: nothing, openBackupsFolder: nothing,
        dataFolderInfo: async () => ({ folder: data.dataFolder, isDefault: true, missing: null, count: Object.keys(data.characters).length }),
        chooseDataFolder: nothing, setDataFolder: nothing, openDataFolder: nothing,
        appVersion: async () => 'test',
        listMaps: async () => clone(data.maps), addMap: nothing, renameMap: nothing, removeMap: nothing, openMapsFolder: nothing,
        getGazetteer: async id => clone(data.gazetteer[id] || []),
        getClassesDB: async () => data.databases.classes, getSpellsDB: async () => data.databases.spells,
        getDeitiesDB: async () => data.databases.deities, getWeaponsDB: async () => data.databases.weapons,
    };
}

module.exports = { loadFixture, fixtureApi, defaultDataFolder, ROOT };
