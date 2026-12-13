// tests/readers.test.js — the sheet's "readers": what it reads out of a spell's or an artifact's text.
// Per-level numbers worked out for the caster (js/spell-facts.js perLevelScan / perLevelText), the tags
// under each spell (spellFacts, spellGlanceHtml), area of effect (spellArea), the spellbook search
// (js/magic.js) and pasted artifact powers (js/artifacts.js parseArtifactPowers).
// The page scripts are loaded into Node by tests/helpers/sheet.js; nothing is drawn.
// Run after `npm run build` (the spells come from dist/data):   npm test
// Expected numbers come from the Rules Cyclopedia (RC), as cited, or from the wording being read.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet } = require('./helpers/sheet');

const sheet = loadSheet();
const fn = name => sheet.get(name);
test('spellbook links follow available books, including secondary and replacement casters', () => {
    const anchors = (characterClass, subClass, subClassXP = 1000000) =>
        Array.from(fn('availableSpellbooks')({ characterClass, level:10, subClass, subClassLevel:8, subClassXP }), p => p.anchor);
    const main = 'spellbook-section', option = 'spellbook-section-option';
    assert.deepEqual(anchors('Fighter'), []);
    assert.deepEqual(anchors('Magic-User'), [main]);
    assert.deepEqual(anchors('Shadow Elf', 'Shadow Shaman', 0), [main]);
    assert.deepEqual(anchors('Shadow Elf', 'Shadow Shaman'), [main,option]);
    assert.deepEqual(anchors('Gnome', 'Gnome Shaman'), [option]);
    assert.deepEqual(anchors('Pegataur', 'Pegataur Wicca'), [option]);
});

const spells = Object.values(sheet.get('GlobalSpellsDatabase'));
const spell = id => { const s = spells.find(x => x.id === id); assert.ok(s, `spell ${id} is in the database`); return s; };
// Values made inside the loaded sheet (another context) compared as plain data.
const plain = v => JSON.parse(JSON.stringify(v));
const tagsText = html => String(html).replace(/title="[^"]*"/g, '').replace(/<[^>]+>/g, '|').split('|').map(s => s.trim()).filter(Boolean);
// The worked-out phrase a per-level rule in `text` comes to at `level`.
const at = (text, level) => fn('perLevelText')(text, level);

test('the readers load with the page scripts', () => {
    assert.deepEqual(sheet.failures, []);
    for (const name of ['perLevelScan', 'perLevelText', 'spellFacts', 'spellGlanceHtml', 'spellArea', 'parseArtifactPowers', 'spellMatchesSearch', 'spellSearchSnippet']) {
        assert.equal(typeof fn(name), 'function', name);
    }
});

// ---- Per-level numbers --------------------------------------------------------------------------
test('Fireball and Lightning Bolt: 1d6 per level of the caster (RC p. 49, p. 50)', () => {
    const scan = (id, L) => fn('perLevelScan')(spell(id).description, L).map(h => h.out);
    assert.deepEqual(plain(scan('arcane_fireball', 6)), ['6d6 fire damage']);              // RC's own example: 6d6 at 6th level
    assert.deepEqual(plain(scan('arcane_fireball', 20)), ['20d6 fire damage']);
    assert.deepEqual(plain(scan('arcane_lightning_bolt', 9)), ['9d6 damage']);
    assert.deepEqual(plain(scan('arcane_delayed_blast_fireball', 18)), ['18d6 damage']);
});

test('spell damage caps hold above level 20 in the book, sidebar, one-line view and expanded text', () => {
    const ids = ['arcane_fireball','arcane_lightning_bolt','arcane_delayed_blast_fireball',
        'arcane_ice_storm_wall_of_ice','windsong_song_of_the_snowstorm_high','imm_acid_rain',
        'imm_boneshatter','imm_ice_spear','imm_freezing_sphere','shaman_fireball'];
    for (const id of ids) for (const level of [19,20,21,36]) {
        const s = spell(id), expected = Math.min(level,20)+'d6';
        for (const opts of [{},{compact:true},{oneLine:true}]) {
            const labels = tagsText(fn('spellGlanceHtml')(s,{level,...opts})).join(' ');
            assert.ok(labels.includes(expected),id+' at '+level+' · '+labels);
        }
        assert.ok(fn('spellTextHtml')(s.description,level).includes('= '+expected),id);
    }
});

test('effect summaries retain individual damage limits without limiting duration or protection', () => {
    for (const [id,limit] of Object.entries({imm_arcane_breath:'20d4',imm_entropic_sphere:'10d6',
        imm_searing_light:'20d6+20',imm_lightning_strike:'20d6',imm_shocking_grasp:'5d6',
        shaman_cone_of_cold:'20d6',shaman_delayed_action_fireball:'20d6',imm_purifying_flame:'20d6'})) {
        assert.ok(at(spell(id).effect,36).includes(limit),id);
    }
    assert.match(at(spell('imm_freezing_sphere').description,36),/20d8 hp/);
    assert.match(at(spell('imm_acid_rain').description,36),/36 rounds/);
    assert.match(at(spell('druid_protection_from_lightning').description,36),/36d6/);
});

test('Magic Missile: 1 missile, two more for every five levels: 3 at 6th, 5 at 11th (RC p. 46)', () => {
    const missiles = L => fn('perLevelScan')(spell('arcane_magic_missile').description, L).filter(h => h.count).map(h => h.out)[0];
    const expected = { 1: '1 missile', 5: '1 missile', 6: '3 missiles', 10: '3 missiles', 11: '5 missiles', 16: '7 missiles', 20: '7 missiles', 21: '9 missiles' };
    for (const [L, out] of Object.entries(expected)) assert.equal(missiles(Number(L)), out, `level ${L}`);
});

test('durations and ranges with a base plus so much per level (RC spell descriptions)', () => {
    assert.equal(at(spell('arcane_polymorph_self').duration, 9), '15 turns');      // 6 turns + 1 turn per level
    assert.equal(at(spell('arcane_hold_monster').duration, 12), '18 turns');       // 6 turns + 1 turn per level
    assert.equal(at(spell('arcane_fly').duration, 10), '1d6+10 turns');            // 1d6 turns + 1 turn per level
    assert.equal(at(spell('arcane_locate_object').range, 12), "180'");              // 60' + 10' per level
});

test('the wording the reader understands', () => {
    assert.equal(at('1 round per level of the caster', 7), '7 rounds');
    assert.equal(at('One turn per level of the druid', 1), '1 turn');                 // singular at 1
    assert.equal(at('one arrow per caster level', 6), '6 arrows');                   // the counted thing takes a plural
    assert.equal(at('1 point per two caster levels', 21), '10 points');              // per N levels, rounded down
    assert.equal(at('1d6 damage per level (max 10d6)', 14), '10d6 damage');               // the cap applies
    assert.equal(at('1d4 points of damage per mage level (max 20d4)', 25), '20d4 points of damage');
    assert.equal(at('30% + 1% per level (max 66%)', 50), '66%');                     // a cap on the total
    assert.equal(at('+2 hp per mage level (max +20)', 15), '+20 hp');                 // a cap on the bonus
    assert.equal(at("10' radius per level of the caster", 4), "40' radius");
    assert.equal(at('200 cn of weight per level of caster', 3), '600 cn of weight'); // abbreviations stay
});

test('a roll plus a number "per level" (owner\'s ruling, 2026-11-04)', () => {
    const scan = (id, L) => fn('perLevelScan')(spell(id).description, L).map(h => h.out);
    // "1d6 + 1 point of damage per caster level (max 20d6 +20 hp)": the whole roll is per level.
    assert.deepEqual(plain(scan('imm_searing_light', 20)), ['20d6+20 points of damage']);
    assert.deepEqual(plain(scan('imm_searing_light', 7)), ['7d6+7 points of damage']);
    assert.equal(at(spell('imm_searing_light').effect, 20), 'Solar ray causes 20d6+20 hp');
    // A unit on each part ("1d6 hp + 2 hp per level"), or a maximum like "1d6 +10": one roll plus a bonus.
    assert.equal(at(spell('imm_burning_hands').effect, 5), 'Produce a tongue of flames that strikes a target and causes 1d6+10 hp');
    assert.equal(at(spell('imm_elemental_explosion').effect, 20), 'An element deflagrates and causes 1d8+20 hp to all within 10 feet');
    assert.deepEqual(plain(scan('imm_curative_power', 20))[0], '1d6+10 points');
    assert.equal(at(spell('arcane_fly').duration, 20), '1d6+20 turns');         // "1d6 (1-6) turns + 1 turn per level"
});

test('rules tied to another level are left as written', () => {
    for (const text of ['+4 days per level above 8th', 'a 5% chance of failure per level of difference', '1,000 gp per level of the deceased', '5% per level the other caster is higher']) {
        assert.equal(at(text, 20), text, text);
    }
    // Raise Dead's "+4 days per level above 8th" (RC p. 35) is not worked out as "per level".
    assert.ok(!fn('perLevelScan')(spell('divine_raise_dead').description, 20).some(h => /above/.test(h.rule)));
});

test('no level, no working out', () => {
    assert.equal(at('1 round per level of the caster', 0), '1 round per level of the caster');
    assert.deepEqual(plain(fn('perLevelScan')(spell('arcane_fireball').description, 0)), []);
});

// ---- Tags under the spell -----------------------------------------------------------------------
test('Fireball tags at 20th level: damage worked out, save for half (RC p. 49)', () => {
    const full = tagsText(fn('spellGlanceHtml')(spell('arcane_fireball'), { level: 20 }));
    assert.ok(full.includes('20d6 fire damage'), full.join(' | '));
    assert.ok(full.includes('save vs spells: half'), full.join(' | '));
    const one = tagsText(fn('spellGlanceHtml')(spell('arcane_fireball'), { level: 20, oneLine: true }));
    assert.deepEqual(one, ['20d6 fire', 'save spells ½']);
});

test('Magic Missile one-line tag: missiles × damage each, no save (RC p. 46)', () => {
    const one = tagsText(fn('spellGlanceHtml')(spell('arcane_magic_missile'), { level: 11, oneLine: true }));
    assert.deepEqual(one, ['5× 1d6+1', 'no save']);
});

test('Cure Light Wounds: heals 1d6+1; reversed it is Cause Light Wounds, 1d6+1 damage (RC p. 33)', () => {
    const f = fn('spellFacts')(spell('divine_cure_light'));
    assert.deepEqual(plain(f.heal.map(x => x.t)), ['heals 1d6+1']);
    assert.equal(f.reverse, 'Cause Light Wounds');
    assert.deepEqual(plain(f.rev.damage.map(x => x.t)), ['1d6+1']);
    const reversed = tagsText(fn('spellGlanceHtml')(spell('divine_cure_light'), { level: 5, reversed: true }));
    assert.ok(reversed.includes('1d6+1 damage'), reversed.join(' | '));
    assert.ok(!reversed.includes('heals 1d6+1'), 'the healing tag is not shown when reversed');
    assert.ok(reversed.includes('↺ Cure Light Wounds'), 'the switch says what it goes back to');
});

test('facts written on a custom spell come first, exactly as written', () => {
    const custom = { id: 'custom_test', name: 'Bone Lance', description: 'A lance of bone.', facts: { damage: '2d8 + 1 per level', save: 'spells', saveResult: 'half', mods: '-2 AC for 1 round' } };
    const tags = tagsText(fn('spellGlanceHtml')(custom, { level: 0 }));
    assert.ok(tags.includes('2d8 + 1 per level damage'), tags.join(' | '));
    assert.ok(tags.includes('save vs spells: half'), tags.join(' | '));
    assert.ok(tags.includes('-2 AC for 1 round'), tags.join(' | '));
});

// ---- Area of effect -----------------------------------------------------------------------------
test('areas of effect (RC spell descriptions)', () => {
    const area = (id, L = 10) => (fn('spellArea')(spell(id), L) || {}).t || null;
    assert.equal(area('arcane_fireball'), "40' sphere");                 // 40' diameter
    assert.equal(area('arcane_lightning_bolt'), "line 60' × 5'");          // 60' long, 5' wide
    assert.equal(area('arcane_dispel_magic'), "20' cube");
    assert.equal(area('arcane_ice_storm_wall_of_ice'), "20' × 20' × 20'");
    assert.equal(area('fairy_fear'), "cone 60' × 30'");                   // as a wand of fear: 60' long, 30' wide
    assert.equal(area('fairy_precipitation', 10), "130' across");         // 30' + 10' per level
    assert.equal(area('arcane_magic_missile'), null);                     // no area
});

// ---- Spellbook search ---------------------------------------------------------------------------
test('search: every word must be somewhere in the spell; the text match is shown', () => {
    const match = fn('spellMatchesSearch');
    assert.equal(match(spell('arcane_fly'), 'fly concentration'), true);
    assert.equal(match(spell('arcane_fly'), 'concentration fly'), true);    // any order
    assert.equal(match(spell('arcane_fireball'), 'fly concentration'), false);
    const snip = fn('spellSearchSnippet')(spell('arcane_fly'), 'concentration');
    assert.match(snip, /<mark class="find-hit">concentration<\/mark>/);
    assert.equal(fn('spellSearchSnippet')(spell('arcane_fly'), 'fly'), '');   // in the name: no snippet
});

test('one search everywhere: words in any order, names first, the text match shown (js/search.js)', () => {
    const list = [
        { name: 'Rope, hemp (50\')', desc: 'Holds three people. Silk is lighter.' },
        { name: 'Silk rope (50\')', desc: 'Light and strong.' },
        { name: 'Lantern', desc: 'Burns oil for four hours.' },
    ];
    const found = fn('searchList')(list, x => x.name, x => [x.name, x.desc], 'rope silk');
    assert.deepEqual(plain(found.map(x => x.name)), ['Silk rope (50\')', 'Rope, hemp (50\')']);   // both words: in the name first
    assert.equal(fn('searchList')(list, x => x.name, x => [x.name, x.desc], '').length, 3);              // no words: everything
    assert.equal(fn('matchesWords')(['Lantern', 'Burns oil'], 'oil lantern'), true);
    assert.equal(fn('matchesWords')(['Lantern', 'Burns oil'], 'oil rope'), false);
    assert.equal(fn('matchesWords')(['Lighting a room'], 'light'), true);            // a word's start: endings are fine
    assert.equal(fn('matchesWords')(['Sets it alight'], 'light'), false);            // not the middle of a word
    assert.equal(fn('matchesWords')(['Sword +1, flames on command'], '+1 flame'), true);
    assert.match(fn('findSnippetHtml')('Rope, hemp', ['Holds three people. Silk is lighter.'], 'rope silk'), /<mark class="find-hit">Silk<\/mark>/);
    assert.equal(fn('findSnippetHtml')('Silk rope', ['Light and strong.'], 'rope silk'), '');            // all in the name: no line
    // The catalogue reads its search box the same way.
    sheet.get('catalogueState').query = 'oil flask';
    assert.equal(fn('catalogueMatches')('Oil, flask of'), true);
    assert.equal(fn('catalogueMatches')('Flask'), false);
    sheet.get('catalogueState').query = '';
});

// ---- Artifacts ----------------------------------------------------------------------------------
test('artifact limits: the Artifacts Table (RC p. 249)', () => {
    const L = plain(sheet.get('ART_LIMITS'));
    assert.deepEqual(L.minor, { powers: 8, attack: 2, info: 1, transform: 2, defense: 3, handicap: 1, penalty: 1 });
    assert.deepEqual(L.lesser, { powers: 11, attack: 3, info: 2, transform: 2, defense: 4, handicap: 2, penalty: 3 });
    assert.deepEqual(L.greater, { powers: 14, attack: 4, info: 3, transform: 3, defense: 4, handicap: 3, penalty: 5 });
    assert.deepEqual(L.major, { powers: 17, attack: 4, info: 4, transform: 4, defense: 5, handicap: 4, penalty: 8 });
});

test('pasting artifact powers in the RC notation: cost (letter) name (details)', () => {
    const { powers, pool } = plain(fn('parseArtifactPowers')([
        'Powers (250 PP):',
        '15 (D) mindmask* (reverse ESP) (Self, DR 12T)',
        "20 (B) infravision (Self, DR 1 day, EF see 60')",
        "90 (C) create magical monsters (R 60', DR 3T, EF 40 HD total)",
        '100 (A) life trapping',
        'Handicaps: this line is not a power',
        '(A) a power with no cost (Touch)',
    ].join('\n')));
    assert.equal(pool, 250);
    assert.deepEqual(powers.map(p => [p.name, p.type, p.cost.kind, p.cost.kind === 'pp' ? p.cost.pp : null]), [
        ['Mindmask* (reverse ESP)', 'defense', 'pp', 15],          // a bracket that is not a detail stays in the name
        ['Infravision', 'info', 'pp', 20],
        ['Create magical monsters', 'transform', 'pp', 90],
        ['Life trapping', 'attack', 'pp', 100],
        ['A power with no cost', 'attack', 'free', null],
    ]);
    assert.deepEqual(powers.map(p => p.duration && p.duration.n ? `${p.duration.n} ${p.duration.unit}` : ''), ['12 turns', '1 days', '3 turns', '', '']);
    assert.equal(powers[2].text, "R 60', DR 3T, EF 40 HD total");
    assert.equal(powers[0].text, 'Self, DR 12T');
});

test('pasting: nothing recognisable gives nothing', () => {
    assert.deepEqual(plain(fn('parseArtifactPowers')('just some notes\nabout the mask')), { powers: [], pool: null });
    assert.deepEqual(plain(fn('parseArtifactPowers')('')), { powers: [], pool: null });
});
