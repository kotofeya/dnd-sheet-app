// tests/sheet-rules.test.js — the rules the sheet's pages compute, checked against the books.
// The page scripts are loaded into Node by tests/helpers/sheet.js; nothing is drawn.
// Run after `npm run build` (the databases come from dist/data):   npm test
// Every expected number below comes from the rulebook named beside it, not from the sheet.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

const sheet = loadSheet();
const fn = name => sheet.get(name);

test('all page scripts load without errors', () => {
    assert.deepEqual(sheet.failures, []);
});

test('ability modifiers (Rules Cyclopedia / Dark Dungeons Table 3-1)', () => {
    const mod = fn('calculateModifier');
    const expect = { 3: -3, 4: -2, 5: -2, 6: -1, 8: -1, 9: 0, 12: 0, 13: 1, 15: 1, 16: 2, 17: 2, 18: 3 };
    for (const [score, m] of Object.entries(expect)) assert.equal(mod(Number(score)), m, `score ${score}`);
});

test('THAC0 comes from the class table', () => {
    const table = fn('getThac0TableFor')(makeCharacter({ characterClass: 'Fighter' }));
    assert.equal(table[1], 19);
    assert.equal(table[36], -3);
});

test('Thyatian calendar: 12 months of 28 days, 1 Nuwmont is a Lunadain (Dawn of the Emperors)', () => {
    const CAL = fn('CAL'), parts = fn('calParts'), text = fn('calDateText');
    assert.equal(CAL.YEAR, 336 * CAL.DAY);
    const p = parts(1000 * CAL.YEAR);
    assert.equal(text(p), 'Lunadain, 1 Nuwmont 1000 AC');
    const felmont15 = parts(1000 * CAL.YEAR + (6 * 28 + 14) * CAL.DAY);
    assert.equal(text(felmont15, false), '15 Felmont 1000 AC');
    assert.equal(fn('calMoon')(15), 'Full moon');           // the Day of Valerias is a full moon
    // GAZ13 p. 36: day 101 of the shadow elf year is the 5th of the Month of Crystals.
    assert.match(fn('shadowElfDateText')(parts(100 * CAL.DAY)), /^5 of the Month of Crystals/);
});

test('weapon feats: striking and wrestling have a free Basic rank (RC Chapter 8)', () => {
    const cost = fn('weaponFeatCost');
    const fighter = makeCharacter(), mystic = makeCharacter({ characterClass: 'Mystic' });
    assert.equal(cost('wrestling', 'B', fighter), 0);
    assert.equal(cost('wrestling', 'S', fighter), 1);
    assert.equal(cost('unarmed_strikes', 'E', fighter), 2);
    assert.equal(cost('unarmed_strikes', 'S', mystic), 2);       // mystics still pay (Dark Dungeons)
    assert.equal(cost('sword_normal', 'S', fighter), 2);
});

test('striking: damage, knockout and Hit Dice limit (RC Chapter 8)', () => {
    const strike = fn('strikingStats');
    const ch = makeCharacter({ level: 1, thac0: 19 });
    ch.abilities.strength = { score: 16, modifier: 2 };
    let s = strike(ch, 'armed');
    assert.equal(s.rank, 'B');
    assert.equal(s.toHit, 2);
    assert.equal(s.thac0, 17);
    assert.equal(s.damage, '3');                 // 1 point + Strength bonus
    assert.equal(s.canKnockOut, false);          // below 4 Hit Dice: stun only
    assert.equal(s.koSave, 4);                   // the victim saves at +4
    ch.level = 4;
    assert.equal(strike(ch, 'armed').canKnockOut, true);
    ch.weaponFeats = [{ weaponId: 'unarmed_strikes', rank: 'M' }];
    s = strike(ch, 'armed');
    assert.equal(s.damage, '2d4 + 2 (at least 1)');   // boxing table, Master, primary target
    assert.equal(s.koSave, 1);                        // save −3 at Master
    assert.equal(s.offHand, true);
});

test('wrestling rating: the Rules Cyclopedia\'s own example (9th level dwarf)', () => {
    // Str 17 (+2), Dex 8 (−1), chain mail +3 and a shield: WR 10; without the shield 11; out of armour 15.
    const ch = makeCharacter({ characterClass: 'Dwarf', level: 9,
        paperdoll: { armor: { name: 'Chain Mail +3', baseAC: 5, magicBonus: 3, isArmor: true }, offHand: { name: 'Shield', isShield: true } } });
    ch.abilities.strength = { score: 17, modifier: 2 };
    ch.abilities.dexterity = { score: 8, modifier: -1 };
    const wr = fn('wrestlingRating');
    assert.equal(wr(ch).total, 10);
    assert.equal(wr(ch, { noShield: true }).total, 11);
    assert.equal(wr(ch, { noShield: true, noArmour: true }).total, 15);
});

test('BATTLESYSTEM: Charisma bonus (Table 8) and dice conversion ([8.5])', () => {
    const cb = fn('bsCharismaBonus');
    assert.deepEqual([2, 3, 5, 7, 14, 15, 17, 19].map(cb), [-3, -2, -1, 0, 0, 1, 2, 3]);
    const col = fn('bsCrtColumn');
    assert.equal(col('1d6+1'), 'D8');            // the book's examples
    assert.equal(col('1d12+4'), 'D20');
    assert.equal(col('1d20+3'), 'D20 + D4');
    assert.equal(col('1d20-3'), 'D14');
    assert.equal(col('1d6-4'), 'D2');
    assert.equal(col('2d4'), 'D4 × 2');
});

test('BATTLESYSTEM: command radius and attack rating ([4.8], [8.3])', () => {
    const ratings = fn('massCombatRatings');
    const fighter = makeCharacter({ level: 10, thac0: 13, weaponFeats: [{ weaponId: 'sword_normal', rank: 'B' }] });
    fighter.abilities.charisma = { score: 15, modifier: 1 };
    let r = ratings(fighter, 90);
    assert.equal(r.cr, 15);                      // (15 + 10) ÷ 2, +3" for a fighter
    assert.equal(r.cb, 1);
    assert.equal(r.mv, 9);                       // 90' a turn ÷ 10
    assert.equal(r.weapons[0].ar, 28);           // THAC0 13 + 15 alone
    assert.equal(r.weapons[0].column, 'D8');
    const mage = makeCharacter({ characterClass: 'Magic-User', level: 20 });
    mage.abilities.charisma = { score: 7, modifier: -1 };
    assert.equal(ratings(mage).cr, 13);          // (7 + 20) ÷ 2, no fighter bonus
    mage.inventory = [{ name: 'Rod of Ruling' }];    // [14.20]: +2 Charisma as a commander
    r = ratings(mage);
    assert.equal(r.cha, 9);
    assert.equal(r.cr, 14);
});

test('army units: figures, morale and discipline (BATTLESYSTEM Tables 1, 3, 6)', () => {
    const rate = fn('armyRate');
    // The book's example: twelve figures of 1 HD orcs at 10:1, longswords +1, AC 8, Regular: Base Morale 12.
    let r = rate({ type: 'regular', count: 120, race: 'Orc', hd: '1', ac: 8, thac0: 19, magic: true, alignment: 'C', intelligence: 'average' });
    assert.equal(r.ratio, 10);
    assert.equal(r.figures, 12);
    assert.equal(r.hdPerFigure, 10);             // "a single orc figure (10 orcs) has 10 hit dice"
    assert.equal(r.baseMl, 12);
    assert.equal(r.baseDl, 11);                  // chaotic −1
    assert.equal(r.ar, 19);                      // THAC0 19 + 0 at 10:1
    // The book's example: six figures of 9 HD hill giants with potions, AC 4, skirmish: Base Morale 13.
    r = rate({ type: 'skirmish', count: 12, race: 'Giant', hd: '9', ac: 4, thac0: 12, magic: true });
    assert.equal(r.ratio, 2);
    assert.equal(r.figures, 6);
    assert.equal(r.baseMl, 13);
    assert.equal(r.ar, 22);                      // THAC0 12 + 10 at 2:1
    // Table 1 ratios.
    const ratio = h => fn('armyRatio')(fn('armyHd')(h));
    assert.deepEqual(['1/2', '1', '4', '4+1', '8', '9', '12'].map(ratio), [10, 10, 10, 5, 5, 2, 2]);
    // [11.2] cavalry: HD the average of rider and mount, rounded up; the poorer AC; the mount's movement.
    r = rate({ type: 'regular', count: 40, hd: '1/2', ac: 3, thac0: 20, mv: 9, mounted: true, mountHd: '3', mountAc: 7, mountMv: 12 });
    assert.equal(r.hd.n, 2);
    assert.equal(r.ac, 7);
    assert.equal(r.mv, 12);
    // A mob may not cast spells.
    r = rate({ type: 'mob', count: 200, hd: '1/2', ac: 9, spells: 'Sleep' });
    assert.ok(r.warnings.some(w => /mob can never cast/i.test(w)));
});

test('army units: when a morale check is due (BATTLESYSTEM Table 5)', () => {
    const rate = fn('armyRate'), due = fn('armyMoraleDue');
    const unit = lost => ({ type: 'regular', count: 120, hd: '1', ac: 6, lost });
    const check = (lost, checked) => due({ ...unit(lost), moraleChecked: checked }, rate(unit(lost)));
    assert.equal(check(2, 0), '');                               // under 25%
    assert.match(check(3, 0), /quarter/);                        // 3 of 12
    assert.match(check(6, 0), /half/);
    assert.equal(check(6, 6), '');                               // already checked
    assert.match(check(7, 6), /another figure/);                 // every loss after half
    assert.equal(check(12, 6), '');                              // destroyed
});

test('enchanting weapons and armour: GAZ3 and the table\'s house rule (Vladar)', () => {
    sheet.setCharacter(makeCharacter({ characterClass: 'Magic-User', level: 9, arcana: {} }));
    const cost = (kind, baseId, rule) => {
        sheet.call('setEnchantRule', rule);
        sheet.call('addResearchProject', kind);
        const projects = sheet.run('arcanaState().research');
        const p = projects[projects.length - 1];
        sheet.call('updateResearch', p.id, 'baseId', baseId);
        const c = sheet.call('researchCalc', p).cost;
        projects.pop();
        return c;
    };
    // The article's tables, +1 each.
    const revised = { bow_short: 4040, bow_long: 5740, crossbow_light: 5340, crossbow_heavy: 7600, sword_short: 1760, dagger: 1760,
        sword_normal: 3160, sword_bastard: 4240, lance: 8040, shield_tusked: 19280 };
    for (const [id, gp] of Object.entries(revised)) assert.equal(cost('weapon', id, 'revised'), gp, id);
    assert.equal(cost('armour', 'dd_leather', 'revised'), 3000);      // the 3,000 gp minimum
    assert.equal(cost('armour', 'dd_chain', 'revised'), 5280);
    assert.equal(cost('armour', 'dd_plate', 'revised'), 10080);
    assert.equal(cost('armour', 'dd_suit', 'revised'), 27000);
    assert.equal(cost('armour', 'pc1_barding_plate', 'revised'), 86100);
    // GAZ3: price × encumbrance × 5 (weapons), price × encumbrance ÷ 3 (armour); a dagger as a short sword.
    assert.equal(cost('weapon', 'sword_normal', 'gaz3'), 3000);
    assert.equal(cost('weapon', 'dagger', 'gaz3'), 1050);
    assert.equal(cost('armour', 'dd_suit', 'gaz3'), 62500);
});

test('spells in battle: scale, categories and effects (BATTLESYSTEM [14.2], [14.5], [14.16])', () => {
    assert.equal(fn('bmRange')("240'"), '24"');                 // D&D: feet ÷ 10, as movement
    assert.equal(fn('bmRange')('120 yards'), '36"');
    assert.equal(fn('bmArea')("Explosion in a sphere 40' diameter"), 'Explosion in a sphere 1⅓" diameter');   // 30' = 1"
    const cat = name => fn('bmCategory')({ name });
    assert.equal(cat('Fireball'), 'artillery');
    assert.equal(cat('Fire Ball'), 'artillery');
    assert.equal(cat('Hold Person'), 'charm');
    assert.equal(cat('Cureall'), 'healing');
    assert.equal(cat('Choke'), null);                           // not in the book: left to the referee
    const missiles = level => fn('bmEffect')({ name: 'Magic Missile' }, level, 'artillery');
    assert.match(missiles(1), /^1 HD/);                         // 1d6+1 reads as D8: 1 HD per missile
    assert.match(missiles(6), /^3 HD/);                         // 1 missile + 2 per 5 levels
    assert.match(missiles(20), /^7 HD/);
    assert.match(fn('bmEffect')({ name: 'Fireball' }, 6, 'artillery'), /^6 HD of damage to every creature/);
    assert.match(fn('bmEffect')({ name: 'Cure Serious Wounds', level: 4 }, 9, 'healing'), /^4 HD healed/);
});

test('a day passing makes the spells cast ready again (owner\'s ruling, 2026-11-04)', async () => {
    // + Day, + Week, Pass time and Rest a day all pass whole days: a night's sleep, then study or prayer.
    const quietErrors = console.error; console.error = () => {};      // the page's drawing code has no page here
    try {
        const caster = () => {
            const ch = makeCharacter({ characterClass: 'Magic-User', level: 5 });
            ch.spellbook = { knownSpellIds: ['arcane_sleep', 'arcane_magic_missile'], customSpells: [], preparedSpells: { arcane_sleep: 1, arcane_magic_missile: 1 }, castSpells: { arcane_sleep: 1, arcane_magic_missile: 1 } };
            return sheet.setCharacter(ch);
        };
        const a = caster();
        await sheet.call('advanceTime', 86400, { quiet: true });
        assert.deepEqual(JSON.parse(JSON.stringify(a.spellbook.castSpells)), {}, 'one day');
        const b = caster();
        await sheet.call('advanceTime', 7 * 86400, { quiet: true, rest: true });
        assert.deepEqual(JSON.parse(JSON.stringify(b.spellbook.castSpells)), {}, 'a week of rest');
        const c = caster();
        await sheet.call('advanceTime', 86400, { quiet: true, recoverSpells: false });
        assert.equal(c.spellbook.castSpells.arcane_sleep, 1, 'kept when asked not to recover');
    } finally { console.error = quietErrors; }
});
