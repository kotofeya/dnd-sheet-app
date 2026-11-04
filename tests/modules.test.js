// tests/modules.test.js — how the sheet's modules fit together.
// The page loads one module, js/main.js, which loads the rest. A module that others use while they
// load (registerModalCloser, the item tables…) must not itself import the screens: with modules,
// whatever a module imports is loaded before it, so such an import would load the screens first,
// before the things they need at load time exist.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers/sheet');

const JS = path.join(ROOT, 'src', 'js');
const importsOf = file => [...fs.readFileSync(path.join(JS, file), 'utf8').matchAll(/^import\s*(?:\{[^}]*\}\s*from\s*)?'\.\/([^']+)';/gm)].map(m => m[1]);

test('the page loads js/main.js as its one module', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map(m => m[0]);
    assert.deepEqual(scripts, ['<script src="js/theme-boot.js">', '<script type="module" src="js/main.js">']);
});

test('js/main.js loads every module in src/js', () => {
    const loaded = new Set(importsOf('main.js'));
    const all = fs.readdirSync(JS).filter(f => f.endsWith('.js') && !['main.js', 'theme-boot.js'].includes(f));
    assert.deepEqual(all.filter(f => !loaded.has(f)), [], 'modules main.js does not load');
});

test('modules import only files that exist', () => {
    const missing = [];
    for (const f of fs.readdirSync(JS).filter(n => n.endsWith('.js')))
        for (const dep of importsOf(f)) if (!fs.existsSync(path.join(JS, dep))) missing.push(`${f} → ${dep}`);
    assert.deepEqual(missing, []);
});

test('the base modules import nothing but each other', () => {
    const BASE = ['actions.js', 'morph.js', 'icons.js', 'state.js', 'search.js', 'items-data.js', 'arcana-data.js'];
    assert.deepEqual(importsOf('actions.js'), [], 'actions.js must import nothing');
    for (const f of BASE) {
        const outside = importsOf(f).filter(dep => !BASE.includes(dep));
        assert.deepEqual(outside, [], `${f} imports ${outside.join(', ')}`);
    }
});
