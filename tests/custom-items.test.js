const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { loadSheet, makeCharacter } = require('./helpers/sheet');
const { catalogueFile, changeDesign, readDesigns, mergeDesigns } = require('../dist/custom-items');

function temporaryFolder(t) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-designs-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    return folder;
}
const sample = name => ({ item: { name, magic: true }, tags: 'Alfheim', favourite: false });

test('shared designs survive restart and folder merge, and stale edits cannot overwrite changes', t => {
    const a = temporaryFolder(t), b = temporaryFolder(t);
    assert.deepEqual(readDesigns(a), []);
    const [original] = changeDesign(a, { action: 'create', design: sample('Oak') });
    const [newer] = changeDesign(a, { action: 'update', design: { ...original, favourite: true } });
    assert.throws(() => changeDesign(a, { action: 'delete', design: original }), /changed/);
    assert.deepEqual(readDesigns(a), [newer]);
    changeDesign(b, { action: 'create', design: sample('Birch') });
    mergeDesigns(a, b);
    mergeDesigns(a, b);
    assert.deepEqual(readDesigns(b).map(d => d.item.name), ['Birch','Oak']);
    changeDesign(a, { action: 'delete', design: newer });
    assert.deepEqual(readDesigns(a), []);
    assert.equal(readDesigns(b).length, 2);
});

test('an unreadable catalogue is never replaced when saving a new design', t => {
    const dir = temporaryFolder(t);
    const file = path.join(dir, catalogueFile);
    for (const bad of ['{', '{}', '{"designs":[null]}']) {
        fs.writeFileSync(file, bad);
        assert.throws(() => changeDesign(dir, { action: 'create', design: sample('New') }));
        assert.equal(fs.readFileSync(file, 'utf8'), bad);
    }
});

test('save from Forge, search, copy across characters and edit an independent draft', async t => {
    const root = temporaryFolder(t);
    const s = loadSheet();
    const first = s.setCharacter(makeCharacter());
    s.context.api = {
        saveCharacter: async () => null,
        getDesigns: async () => readDesigns(root),
        changeDesign: async change => changeDesign(root, change)
    };
    s.run("syncInventoryUI = sheetToast = () => {}; notesFormModal = async () => ({ name: 'Oak <ring>', tags: 'Alfheim' })");
    s.call('openForgeProject');
    s.call('forgeItemSet', 'type', 'ring');
    s.call('forgePower', 0, 'name', 'Moonlight');
    s.call('forgePower', 0, 'use', 'charges');
    s.call('forgePower', 0, 'charges', 7);
    s.call('forgeSet', 'sheetEffects', [{ name: 'Brawn', mods: [{ stat: 'strength', mode: 'set', value: 18 }] }]);
    await s.call('saveForgeDesign');
    assert.equal(first.inventory.length, 0);
    const [stored] = readDesigns(root);
    await s.call('loadDesigns');
    s.call('setCatalogueQuery', 'Alfheim strength');
    assert.match(s.call('renderDesigns'), /Oak &lt;ring&gt;/);
    s.call('setCatalogueQuery', 'Karameikos');
    assert.doesNotMatch(s.call('renderDesigns'), /Oak/);
    await s.call('designAction', stored.id, 'add');
    await s.call('designAction', stored.id, 'add');
    assert.equal(first.inventory.length, 2);
    assert.notEqual(first.inventory[0].uid, first.inventory[1].uid);
    first.inventory[0].charges = 0;
    first.inventory[0].sheetEffects[0].enabled = false;
    const second = s.setCharacter(makeCharacter());
    await s.call('designAction', stored.id, 'add');
    assert.equal(second.inventory[0].charges, 7);
    assert.equal(second.inventory[0].sheetEffects[0].enabled, undefined);
    await s.call('designAction', stored.id, 'forge');
    s.call('forgePower', 0, 'charges', 14);
    await s.call('saveForgeDesign', true);
    assert.equal(readDesigns(root)[0].item.charges, 14);
    assert.equal(second.inventory[0].charges, 7);
});

test('inventory templates drop owner data and reset charge pools without touching the original', () => {
    const s = loadSheet();
    const item = { name: 'Test', uid: 'owner', id: 'index', duKey: 'uses', location: 'Vault', forTrade: true, qty: 3,
        powers: [{ kind: 'charges', charges: 8, remaining: 1 }], charges: 1 };
    const template = s.call('designTemplate', item);
    for (const k of ['uid','id','duKey','location','forTrade']) assert.equal(template[k], undefined);
    assert.equal(template.charges, 8);
    assert.equal(template.qty, 1);
    assert.equal(template.powers[0].remaining, undefined);
    assert.equal(item.powers[0].remaining, 1);
});
