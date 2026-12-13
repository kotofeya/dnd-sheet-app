const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

function setup() {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({ characterClass: 'Magic-User', level: 12 }));
    s.run('renderCatalogue = renderCatalogueBody = syncInventoryUI = afterEquipChange = syncPaperdollUI = sheetToast = renderSpellbooks = () => {}');
    s.context.api = { saveCharacter: async () => null };
    return { s, ch, call: s.call };
}

test('all official entries can be used as templates without granting the item', () => {
    const { s, ch, call } = setup();
    for (const x of s.get('RC_MAGIC_ITEMS')) {
        call('forgeOfficial', x.id);
        const item = call('buildForgeItem');
        assert.equal(item.catalogId, x.id);
        assert.ok(item.name && Number.isFinite(item.enchantCost), x.id);
        if (x.techWeapon) assert.equal(item.techWeapon, x.techWeapon);
    }
    assert.equal(ch.inventory.length, 0);
    assert.equal(ch.bagsOfHolding?.length || 0, 0);
});

test('shared charges, morning recovery, spell storage and commission pricing', async () => {
    const { s, ch, call } = setup();
    call('openForgeProject');
    call('forgeItemSet', 'type', 'staff');
    for (const [i, name] of ['Moonlight', 'Stars'].entries()) {
        if (i) call('forgePowerAdd');
        call('forgePower', i, 'name', name);
        call('forgePower', i, 'use', 'shared');
        call('forgePower', i, 'spend', i + 1);
    }
    for (const [k,v] of Object.entries({ maximum: 10, recovery: 'day', restore: 2, current: 6,
        makerLevel: 10, materials: 500, days: 28, stored: 'Light, Sleep', spellCapacity: 3, sentient: true }))
        call('forgeOption', k, v);
    const item = call('buildForgeItem');
    assert.equal(item.creation.labour, 5000);
    assert.equal(item.enchantCost, 9500);
    assert.equal(item.intelligence.int, 10);
    assert.equal(item.spellStorage.spells.length, 2);
    ch.inventory.push(item);
    s.run("notesFormModal = async () => ({ action: '1' })");
    await call('manageForgePool', 0);
    assert.equal(item.charges, 4);
    call('restoreForgePools', ch, 1);
    assert.equal(item.charges, 6);
    call('restoreForgePools', ch, 9);
    assert.equal(item.charges, 10);
    call('saveForgeProject');
    assert.equal(call('researchCalc', ch.arcana.research[0]).days, 28);
});

test('a +0 enchantment costs only the powers and an upgrade replaces the original only after success', () => {
    const { ch, call } = setup();
    const sword = { name: 'Oak', category: 'weapon', weaponId: 'sword_normal', qty: 1, location: 'Vault', magicBonus: 1, uid: 'old' };
    ch.inventory.push(sword);
    call('openInventoryForge', 0);
    call('forgeSet', 'bonus', 0);
    call('forgePowerAdd');
    call('forgePower', 0, 'name', 'Moonlight');
    assert.equal(call('forgeResult').enchantCost, 0);
    call('forgeSet', 'bonus', 3);
    call('saveForgeProject');
    const p = ch.arcana.research[0];
    assert.equal(sword.magicBonus, 1);
    call('resolveResearch', p.id, false);
    assert.equal(ch.inventory[0], sword);
    call('retryResearch', p.id);
    call('resolveResearch', ch.arcana.research[1].id, true);
    assert.equal(ch.inventory.length, 1);
    assert.equal(ch.inventory[0].uid, 'old');
    assert.equal(ch.inventory[0].location, 'Vault');
    assert.equal(ch.inventory[0].magicBonus, 3);
});

test('a recharge follows an equipped item, checks capacity and never creates a second item', async () => {
    const { s, ch, call } = setup();
    const wand = { name: 'Reed', charges: 2, powers: [{ kind: 'charges', charges: 8, level: 3, name: 'Glow' }] };
    ch.inventory.push(wand);
    s.run("notesFormModal = async () => ({ amount: '6', level: '3', days: '2', cost: '' })");
    await call('startRecharge', 0);
    const p = ch.arcana.research[0];
    assert.equal(call('researchGoldFor', p, 2), 1800);
    ch.paperdoll.mainHand = ch.inventory.pop();
    call('resolveResearch', p.id, true);
    assert.equal(wand.charges, 8);
    assert.equal(ch.inventory.length, 0);
    assert.equal(call('rechargeAvailable', wand), false);
});

test('forged containers have individual capacities and weight rules', () => {
    const { ch, call } = setup();
    call('openForgeProject');
    call('forgePowerRemove', 0);
    call('forgeOption', 'container', true);
    call('forgeOption', 'capacity', 2000);
    call('forgeOption', 'fullWeight', 100);
    call('forgeItemSet', 'name', 'Deep pockets');
    call('addForgedItem');
    assert.equal(ch.inventory.length, 0);
    const bag = ch.bagsOfHolding[0];
    assert.equal(bag.name, 'Deep pockets');
    assert.equal(call('bagOfHoldingWeight', 1000, bag), 50);
    assert.equal(call('bagOfHoldingWeight', 1000), 60);
});

test('adding a shared pool keeps an independent power partially spent', () => {
    const { call } = setup();
    const original = { name: 'Moon staff', group: 'staff', charges: 2,
        powers: [{ name: 'Light', kind: 'charges', charges: 8 }] };
    call('openTemplateForge', original, original);
    call('forgeOption', 'pool', true);
    call('forgeOption', 'maximum', 15);
    const item = call('buildForgeItem');
    assert.equal(item.charges, 15);
    assert.equal(item.powers[0].remaining, 2);
    assert.equal(original.charges, 2);
});
