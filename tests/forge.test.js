const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

function wizard() {
    const s = loadSheet();
    s.setCharacter(makeCharacter({ characterClass: 'Magic-User', level: 12 }));
    s.run('syncInventoryUI = renderSpellbooks = sheetToast = () => {}');
    return s;
}

test('Compendium green dragon slayer: stacked restrictions and GAZ3 weapon price', () => {
    const s = wizard();
    s.call('openForgeProject', '', 'weapon');
    s.call('forgeSet', 'rule', 'gaz3');
    s.call('forgeSet', 'bonus', 5);
    s.call('forgePowerAdd');
    for (const [key, value] of Object.entries({ name: 'Disintegrate', level: 6, restrict: 2, conditions: 'green dragons' }))
        s.call('forgePower', 0, key, value);
    const r = s.call('forgeResult');
    assert.equal(r.enchantCost, 15000);
    assert.equal(r.powersCost, 28800);
    assert.equal(r.cost, 43800);
    s.call('saveForgeProject');
    const p = s.run('arcanaState().research[0]');
    assert.equal(s.call('researchCalc', p).cost, r.cost);
    assert.equal(s.call('researchGoldFor', p, 51), 43800);
    assert.match(p.forge.item.desc, /green dragons/);
    s.call('updateResearch', p.id, 'passedChecks', 1);
    s.call('resolveResearch', p.id, true);
    const item = s.run('currentCharacter.inventory[0]');
    assert.equal(item.magicBonus, 5);
    assert.doesNotMatch(item.desc, /Disintegrate/);
    assert.equal(item.powers, undefined);
});

test('custom armour keeps its weight, AC and price in both workflows', () => {
    const s = wizard();
    s.call('openForgeProject', '', 'armour');
    for (const [key, value] of Object.entries({ base: 'custom', customName: 'Moon mail', customPrice: 60,
        customWeight: 500, customAC: 3, bonus: 2, rule: 'revised' })) s.call('forgeSet', key, value);
    const item = s.call('buildForgeItem');
    assert.equal(item.enchantCost, 20160);
    assert.equal(item.baseAC, 3);
    assert.equal(item.weight, 500);
    assert.equal(item.name, 'Moon mail +2');
    s.call('saveForgeProject');
    const p = s.run('arcanaState().research[0]');
    assert.deepEqual(p.forge.item, item);
    assert.equal(s.call('researchCalc', p).cost, item.enchantCost);
});

test('custom powers and charge pools survive project edits, retry and completion', () => {
    const s = wizard();
    s.call('openForgeProject');
    s.call('forgeItemSet', 'type', 'wand');
    s.call('forgePower', 0, 'name', 'Moonlight');
    s.call('forgePower', 0, 'use', 'charges');
    s.call('forgePower', 0, 'charges', 4);
    s.call('forgePower', 0, 'customCost', '321');
    s.call('forgePowerAdd');
    s.call('forgePower', 1, 'name', 'Starlight');
    s.call('saveForgeProject');
    const p = s.run('arcanaState().research[0]');
    assert.equal(s.run('currentCharacter.inventory.length'), 0);
    s.call('openForgeProject', p.id);
    s.call('forgePower', 1, 'text', 'Silver glow');
    s.call('saveForgeProject');
    assert.equal(s.run('arcanaState().research.length'), 1);
    s.call('resolveResearch', p.id, false);
    s.call('retryResearch', p.id);
    const retry = s.run('arcanaState().research[1]');
    s.call('resolveResearch', retry.id, true);
    const item = s.run('currentCharacter.inventory[0]');
    assert.equal(item.powers[0].cost, 321);
    assert.equal(item.powers[1].text, 'Silver glow');
    s.call('changePowerCharge', 0, 1, -1);
    assert.equal(item.powers[1].remaining, 3);
    assert.equal(item.powers[0].remaining, undefined);
    assert.equal(p.forge.item.powers[1].remaining, undefined);
});

test('consumables have one non-rechargeable use, limited powers keep their own schedule', () => {
    const s = wizard();
    s.call('openForgeProject');
    s.call('forgePower', 0, 'name', 'Spark');
    s.call('forgePower', 0, 'level', 2);
    s.call('forgePower', 0, 'use', 'perday');
    s.call('forgePower', 0, 'uses', 2);
    s.call('forgePower', 0, 'period', 'week');
    const item = s.call('buildForgeItem');
    assert.equal(item.enchantCost, 5880);
    assert.equal(item.powers[0].period, 'week');
    s.call('forgeItemSet', 'type', 'potion');
    s.call('addForgedItem');
    const potion = s.run('currentCharacter.inventory[0]');
    assert.equal(potion.charges, 1);
    assert.equal(potion.enchantCost, 1760);
    assert.equal(potion.powers[0].nonRecharge, true);
});
