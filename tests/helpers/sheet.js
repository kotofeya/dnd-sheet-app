// tests/helpers/sheet.js — loads the sheet's modules (src/js/*.js, in the order js/main.js imports
// them) into a Node "vm" context, so tests can call their rule functions directly, without a
// browser or Electron. Each module is run with its import and export words taken out, so all the
// sheet's names share one scope here (in the app each module imports what it uses; `npm run
// typecheck` checks those imports). The page is not drawn: `document` is a stub that finds no
// elements, so code that draws simply does nothing. Uses only Node's built-in modules.
//
//   const sheet = loadSheet();                  // fresh, independent copy each call
//   sheet.call('calculateModifier', 16);        // a function from the page scripts
//   sheet.get('ARMY_TYPES');                    // any top-level const/let/function
//   sheet.setCharacter({ ...a character... });  // what the page calls currentCharacter

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');

// The page's databases, as the app loads them (compiled by `npm run build` into dist/data).
function loadDatabases() {
    const req = f => require(path.join(ROOT, 'dist', 'data', f));
    return {
        classes: req('classes.js').ClassesDatabase,
        spells: req('spells_db.js').SpellsDatabase,
        deities: req('deities_db.js').DeitiesDatabase,
        weapons: req('weapons_db.js').WeaponsDatabase,
    };
}

// An element that accepts anything and finds nothing. getElementById hands one out for any id, so
// scripts that wire up their buttons when they load run to the end.
function stubElement() {
    const el = {
        style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' }, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        children: [], childNodes: [], options: [], value: '', innerHTML: '', innerText: '', textContent: '',
        appendChild: c => c, removeChild: c => c, insertBefore: c => c, append() {}, prepend() {}, remove() {},
        setAttribute() {}, getAttribute: () => null, removeAttribute() {}, hasAttribute: () => false,
        addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
        querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [], closest: () => null,
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }),
        focus() {}, blur() {}, click() {}, scrollIntoView() {},
    };
    return el;
}

// The modules in the order js/main.js loads them (the theme script in the page head first).
function scriptList() {
    const main = fs.readFileSync(path.join(SRC, 'js', 'main.js'), 'utf8');
    return ['js/theme-boot.js', ...[...main.matchAll(/^import '\.\/([^']+)';/gm)].map(m => `js/${m[1]}`)];
}

// A module as a plain script: no import lines, no export words.
function asScript(code) {
    return code
        .replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+';[ \t]*\r?$/gm, m => m.replace(/[^\r\n]/g, ''))
        .replace(/^import\s+'[^']+';[ \t]*\r?$/gm, '')
        .replace(/^export (?=(?:async )?function|const |let |var |class )/gm, '');
}

function loadSheet({ databases = loadDatabases() } = {}) {
    const storage = new Map();
    const context = {
        console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, structuredClone,
        URL, Intl, TextEncoder, TextDecoder, crypto: globalThis.crypto,
        localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
        navigator: { userAgent: 'node-test', language: 'en-US', clipboard: { writeText: async () => {} } },
        requestAnimationFrame: f => setTimeout(f, 0), cancelAnimationFrame: clearTimeout,
        matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        Event: class { constructor(type) { this.type = type; } },
        CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
        MutationObserver: class { observe() {} disconnect() {} },
        ResizeObserver: class { observe() {} disconnect() {} },
        IntersectionObserver: class { observe() {} disconnect() {} },
        Image: class { },
        alert() {}, confirm: () => true, prompt: () => null,
        addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, scrollTo() {},
        innerWidth: 1400, innerHeight: 900, scrollY: 0,
    };
    // window.api as preload.ts gives it, without a main process: the databases, no characters,
    // and every other call answers nothing (saving goes nowhere).
    const apiKnown = {
        getCharactersList: async () => [], getParties: async () => ({ parties: [] }), listMaps: async () => [], getGazetteer: async () => [],
        appVersion: async () => 'test', dataFolderInfo: async () => ({}),
        getClassesDB: async () => databases.classes, getSpellsDB: async () => databases.spells,
        getDeitiesDB: async () => databases.deities, getWeaponsDB: async () => databases.weapons,
    };
    context.api = new Proxy(apiKnown, { get: (t, k) => (k in t ? t[k] : async () => null) });
    const doc = stubElement();
    Object.assign(doc, {
        getElementById: () => stubElement(), createElement: () => stubElement(), createElementNS: () => stubElement(),
        createTextNode: () => stubElement(), createDocumentFragment: () => stubElement(),
        body: stubElement(), documentElement: stubElement(), head: stubElement(), readyState: 'complete',
    });
    context.document = doc;
    context.window = context;
    context.self = context;
    context.globalThis = context;
    vm.createContext(context);

    const failures = [];
    for (const rel of scriptList()) {
        const file = path.join(SRC, rel);
        try {
            vm.runInContext(asScript(fs.readFileSync(file, 'utf8')), context, { filename: file });
        } catch (err) {
            failures.push(`${rel}: ${err && err.message}`);
        }
    }
    // What app.js's initApp() does when the window opens.
    context.ClassesDatabase = databases.classes;
    context.GlobalSpellsDatabase = databases.spells;
    context.GlobalDeitiesDatabase = databases.deities;
    context.GlobalWeaponsDatabase = databases.weapons;
    vm.runInContext('if (typeof addUnarmedCombatWeapons === "function") addUnarmedCombatWeapons();', context);

    return {
        context,
        failures,
        get: name => vm.runInContext(name, context),
        call: (name, ...args) => vm.runInContext(name, context)(...args),
        run: code => vm.runInContext(code, context),
        setCharacter: ch => { context.currentCharacter = ch; return ch; },
    };
}

// A plain character for tests; fields as the sheet saves them.
function makeCharacter(over = {}) {
    const ability = (score, modifier = 0) => ({ score, modifier });
    return {
        name: 'Test Hero', characterClass: 'Fighter', subClass: '', level: 1, experiencePoints: 0, thac0: 19,
        abilities: { strength: ability(10), intelligence: ability(10), wisdom: ability(10), dexterity: ability(10), constitution: ability(10), charisma: ability(10) },
        paperdoll: {}, inventory: [], weaponFeats: [], skills: [], companions: [], armyUnits: [],
        ...over,
    };
}

module.exports = { loadSheet, loadDatabases, makeCharacter, scriptList, ROOT };
