const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');
const s = loadSheet();
const { call } = s;
const effect = (stats, extra = {}) => ({
    name: 'Ward', mods: Object.entries(stats).map(([stat, value]) => ({ stat, value })), ...extra
});

test('forged fixed scores and adjustments follow the same rules as older items', () => {
    const ch = s.setCharacter(makeCharacter());
    s.call('openForgeProject');
    s.call('forgeItemSet', 'type', 'ring');
    s.call('forgePower', 0, 'name', 'Giant strength');
    s.call('forgeSet', 'sheetEffects', [
        { name: 'Giant strength', group: 'Brawn', mods: [{ stat: 'strength', mode: 'set', value: 18 }] },
        effect({ strength: 2 }, { group: 'Brawn' })
    ]);
    const ring = JSON.parse(JSON.stringify(s.call('buildForgeItem')));
    assert.equal(call('itemFormFromItem', ring).sheetEffects[0].mods[0].mode, 'set');
    ch.paperdoll.ringLeft = ring;
    assert.equal(call('getEffectiveScore', ch, 'strength'), 20);
    ch.paperdoll.belt = { abilityMods: [{ ability: 'strength', mode: 'set', value: 16 }] };
    assert.equal(call('getEffectiveScore', ch, 'strength'), 20);
    ring.sheetEffects[0].enabled = false;
    assert.equal(call('getEffectiveScore', ch, 'strength'), 18);
    delete ch.paperdoll.ringLeft;
    assert.equal(call('getEffectiveScore', ch, 'strength'), 16);
    delete ch.paperdoll.belt;
    assert.equal(call('getEffectiveScore', ch, 'strength'), 10);
});

test('grouped effects use strongest bonus and penalty and expire by calendar day', () => {
    const ch = s.setCharacter(makeCharacter({ calendar: { t: 0 }, sheetEffects: [
        effect({ ac: 1, strength: 2 }, { group: 'Ward' }),
        effect({ ac: 3 }, { group: 'ward', until: 86400 }),
        effect({ ac: -1 }, { group: 'ward' }), effect({ ac: -2 }, { group: 'ward' }),
        effect({ ac: 2 }), effect({ ac: 20 }, { enabled: false }),
    ] }));
    assert.equal(call('calculateEquippedArmorAC', ch), 6);
    assert.equal(call('getEffectiveScore', ch, 'strength'), 12);
    assert.equal(ch.abilities.strength.score, 10);
    ch.calendar.t = 86400;
    assert.equal(call('calculateEquippedArmorAC', ch), 8);
    assert.equal(call('effectSources', ch)[1].expired, true);
    ch.calendar.t = 0;
    assert.equal(call('calculateEquippedArmorAC', ch), 6);
});

test('worn, carried and stored sources combine with legacy items exactly once', () => {
    const ch = s.setCharacter(makeCharacter({
        paperdoll: { armor: { baseAC: 5, magicBonus: 1 }, offHand: { isShield: true },
            ringLeft: { acBonus: 1, saveBonus: 1, sheetEffects: [effect({ spells: 2 })] } },
        inventory: [{ activeWhileCarried: true, location: 'bag', sheetEffects: [effect({ ac: 2, saves: 1, capacity: 100 })] }],
        bagsOfHolding: [{ id: 'bag', location: 'Carried' }]
    }));
    assert.equal(call('armourBreakdown', ch).total, 0);
    assert.equal(call('getEquippedSaveBonuses', ch).spells, 4);
    assert.equal(call('getEquippedSaveBonuses', ch).death, 2);
    assert.equal(call('getEncumbranceTiers', ch)[0].max, 500);
    ch.bagsOfHolding[0].location = 'Vault';
    assert.equal(call('calculateEquippedArmorAC', ch), 2);
    assert.equal(call('getEncumbranceTiers', ch)[0].max, 400);
    delete ch.paperdoll.ringLeft;
    assert.equal(call('getEquippedSaveBonuses', ch).spells, 0);
});

test('caster bonuses do not mutate slot tables or grant new spell levels', () => {
    const ch = s.setCharacter(makeCharacter({ characterClass: 'Magic-User', level: 3 }));
    const base = call('getCasterProfile', ch);
    ch.sheetEffects = [effect({ slot1: 1, slot9: 1, caster: 2 })];
    const changed = call('getCasterProfiles', ch)[0];
    assert.equal(changed.effectiveLevel, 5);
    assert.equal(changed.slots[0], base.slots[0] + 1);
    assert.equal(changed.slots.length, base.slots.length);
    ch.sheetEffects[0].enabled = false;
    assert.deepEqual(call('getCasterProfile', ch), base);
});

test('weapon and skill modifiers are applied to their targets', () => {
    const ch = s.setCharacter(makeCharacter({ thac0: 0 }));
    const feat = { weaponId: 'sword_normal', rank: 'B' };
    const base = call('weaponAttackFigures', feat, ch, 'armed');
    ch.sheetEffects = [effect({ attack: 2, damage: -1 }), { mods: [{ stat: 'skill', detail: 'tracking', value: 2 }] }];
    const changed = call('weaponAttackFigures', feat, ch, 'armed');
    assert.equal(changed.thac0, base.thac0 - 2);
    assert.match(changed.damage, /- 1 \(effects\)/);
    assert.equal(call('skillChancePct', { name: 'Tracking' }), 60);
    assert.equal(call('skillChancePct', { name: 'Swimming' }), 50);
});

test('forge and item form preserve independent effects without editing the original', () => {
    s.setCharacter(makeCharacter());
    s.call('openForgeProject');
    s.call('forgeItemSet', 'type', 'ring');
    s.call('forgePower', 0, 'name', 'Ward');
    s.call('forgeSet', 'sheetEffects', [effect({ ac: 2 })]);
    const item = call('buildForgeItem');
    const draft = call('itemFormFromItem', item);
    draft.sheetEffects[0].enabled = false;
    assert.equal(item.sheetEffects[0].enabled, undefined);
    assert.equal(call('itemFormFields', draft).out.sheetEffects[0].enabled, false);
});
