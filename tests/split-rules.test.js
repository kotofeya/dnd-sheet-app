// tests/split-rules.test.js — the rules that were moved out of the screens into their own modules
// (js/inventory-rules.js, js/arcana-rules.js, js/character-rules.js), called with plain data.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

const sheet = loadSheet();
const fn = name => sheet.get(name);

test('carried weight: coins weigh 1 cn each; the vault, homes and mounts are not carried (RC p. 87)', () => {
    const ch = makeCharacter({
        coins: { gp: 100, sp: 50 },
        inventory: [
            { name: 'Rope', weight: 50, qty: 1, location: 'Backpack' },
            { name: 'Arrows', weight: 1, qty: 20, location: 'Carried' },
            { name: 'Spent torches', weight: 20, qty: 0, location: 'Backpack' },      // used up: nothing
            { name: 'Chest', weight: 500, qty: 1, location: 'Vault' },
            { name: 'Saddle', weight: 300, qty: 1, location: 'mount1' },
            { name: 'Gold bar', weight: 100, qty: 1, location: 'bag1' },
        ],
        paperdoll: { armor: { name: 'Chain mail', weight: 400 } },
        mounts: [{ id: 'mount1', name: 'Horse' }],
        bagsOfHolding: [{ id: 'bag1', name: 'Bag', location: 'Carried', coins: {} }],
    });
    // 150 coins + 50 rope + 20 arrows + 400 armour + the bag (10 cn at least; 100 cn inside → 6 cn)
    assert.equal(fn('calculateCarriedWeight')(ch), 150 + 50 + 20 + 400 + 10);
    assert.equal(fn('invIsWithCharacter')(ch.inventory[0], ch), true);
    assert.equal(fn('invIsWithCharacter')(ch.inventory[3], ch), false);
    assert.equal(fn('invIsWithCharacter')(ch.inventory[4], ch), false);
});

test('a bag of holding weighs 600 cn full (10,000 cn), never less than 10 cn', () => {
    const w = fn('bagOfHoldingWeight');
    assert.equal(w(10000), 600);
    assert.equal(w(5000), 300);
    assert.equal(w(0), 10);
});

test('encumbrance: 400 cn unencumbered at 120\', the next band 90\' (RC p. 87)', () => {
    const tiers = fn('getEncumbranceTiers')(makeCharacter());
    assert.deepEqual(JSON.parse(JSON.stringify(tiers.slice(0, 2).map(t => [t.max, t.speed]))), [[400, 120], [800, 90]]);
});

test('what kind of item an inventory entry is', () => {
    const kind = fn('itemKindOf');
    assert.equal(kind({ isShield: true }), 'shield');
    assert.equal(kind({ category: 'weapon' }), 'weapon');
    assert.equal(kind({ group: 'wand' }), 'wand');
    assert.equal(kind({ group: 'potion' }), 'potion');
    assert.equal(kind({ name: 'Rope' }), 'gear');
    assert.equal(fn('isMagicItem')({ name: 'Ring', acBonus: 1 }), true);
    assert.equal(fn('isMagicItem')({ name: 'Sword', category: 'weapon', magicBonus: 1 }), false);   // weapons are listed apart
});

test('research needs a library of 4,000 gp + 2,000 per spell level above 1st; every 2,000 over adds +1% (GAZ3)', () => {
    sheet.setCharacter(makeCharacter({ characterClass: 'Magic-User', level: 9, arcana: { library: { own: true, value: 12000, books: [] } } }));
    assert.equal(fn('libraryMinimum')(1), 4000);
    assert.equal(fn('libraryMinimum')(3), 8000);
    assert.equal(fn('libraryBonus')(3), 2);                 // 12,000 − 8,000 = 4,000 over
    assert.equal(fn('libraryBonus')(5), 0);                 // needs 12,000: nothing over
    sheet.setCharacter(null);
});

test('enchanting reads dice and the house-rule price of a weapon (vladar.bearblog.dev)', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(fn('damageRange')('1d8+1'))), { min: 2, max: 9 });
    assert.deepEqual(JSON.parse(JSON.stringify(fn('damageRange')('2d4'))), { min: 2, max: 8 });
    sheet.setCharacter(makeCharacter({ arcana: {} }));
    // Normal sword: 10 gp, 60 cn, 1d8 → (10 + 60 + 1 + 8) × 40 = 3,160 per +1.
    assert.equal(fn('enchantFigures')({ kind: 'weapon', price: 10, enc: 60, damage: '1d8', range: 0 }).raw, 3160);
    sheet.setCharacter(null);
});

test('an old character file is upgraded on loading', () => {
    const old = { name: 'Old', class: 'Fighter', level: '3', abilities: { strength: 16, dexterity: { score: 9 } },
        inventory: [{ id: 'a', name: 'Gem worth 100 dc' }, { id: 'a', name: 'Twin' }] };
    const c = fn('normalizeCharacter')(old);
    assert.equal(c.characterClass, 'Fighter');
    assert.equal(c.level, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(c.abilities.strength)), { score: 16, modifier: 2 });
    assert.equal(c.abilities.wisdom.score, 10);                // missing scores become 10
    assert.equal(c.inventory[0].name, 'Gem worth 100 gp');      // ducats are gold pieces
    assert.notEqual(c.inventory[0].id, c.inventory[1].id);      // no two items share an id
    assert.equal(c.inventory[1].qty, 1);
});

test('Constitution drain lowers the CON modifier; CON 0 is death (Compendium)', () => {
    const ch = makeCharacter({ conDrain: 4 });
    ch.abilities.constitution = { score: 16, modifier: 2 };
    const d = fn('conDrainModifier')(ch);
    assert.equal(d.effective, 12);
    assert.equal(ch.abilities.constitution.modifier, 0);
    ch.conDrain = 16;
    assert.equal(fn('conDrainModifier')(ch).mod, -3);
});
