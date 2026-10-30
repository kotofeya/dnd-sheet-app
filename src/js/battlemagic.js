// js/battlemagic.js — the character's spells on the battlefield (BATTLESYSTEM, TSR 1019, [14.0]),
// D&D rules only. For each spell: its BATTLESYSTEM category (what the rules do with it), range and
// area at table scale ([14.2]: range in feet ÷ 10 = inches, as movement; area 30' = 1"), and for
// damage and healing spells the hit dice of effect on figures ([14.5]: d6 and d8 dice count as hit
// dice, any other damage in hit points ÷ 4; [14.16]: cures 1 HD per spell level, heal 2 HD).

import { registerActions } from './actions.js';
import { escapeHtml } from './state.js';
import { getCasterProfiles, getSpellsForProfile, getTurningLevel } from './magic.js';
import { patchHtml } from './morph.js';


export const BM_CATEGORIES = {
    artillery: { label: 'Artillery', pass: true, rule: 'Damages every creature in the area: a figure of 10 creatures in a 6 HD fireball takes 60 HD. A figure that would die even if all saved is removed; one that would live even if all failed is wounded; otherwise it saves: success wounds, failure removes it. A line or the near half of a cone fired from the front or rear only wounds.' },
    charm: { label: 'Charm / hold', pass: true, rule: 'Each figure in the area saves as one. A charmed commander takes his unit over to the enemy for 1d4 + his Charisma bonus game rounds; held, slept or paralysed figures get an Immobilized marker. Sleep breaks when a friendly figure stays in contact for a full game round.' },
    bonus: { label: 'Bonus / penalty', pass: false, rule: 'Works on a figure only if it can affect every creature the figure stands for (10 protection spells for a 10:1 figure, but one haste covers 24 creatures). Haste lets a figure move and still cast or shoot, or move double, or fight for double damage.' },
    invisibility: { label: 'Invisibility', pass: false, rule: 'Invisible figures move in secret (written down or told to the referee), always in skirmish formation, and get −4 to AC while invisible. Figures that cannot see them cannot shoot or cast at them.' },
    fear: { label: 'Fear', pass: false, rule: 'Figures that fail their save rout or are stunned, as the spell says.' },
    troops: { label: 'Create troops', pass: false, rule: 'Summoned or animated creatures join the battle as new figures or units.' },
    detection: { label: 'Detection', pass: false, rule: 'Works as usual. Asking about enemy plans reveals at most what one brigade will do next game round; heroes and commanders protected from detection are immune.' },
    defense: { label: 'Defense', pass: true, rule: 'Works as usual. Mirror image divides the hit dice of damage among the images and the caster.' },
    movement: { label: 'Movement', pass: false, rule: 'Works as usual; always used in the missile and magic phase.' },
    illusion: { label: 'Illusion', pass: false, rule: 'Troops get a save only if their player chooses to disbelieve: 1:1 figures save at once, others first check morale (+1 if the illusion lacks a sense such as sound). Disbelieving something real fails any save against it.' },
    terrain: { label: 'Terrain', pass: false, rule: 'Place terrain pieces or markers for the walls, fog, mud and the like; movement behind an obscuring wall is hidden from the enemy.' },
    healing: { label: 'Healing', pass: false, rule: 'On a wounded figure: cure wounds heals 1 HD per spell level, heal-type magic 2 HD per level, healing in hit points ÷ 4; once half the figure\'s hit dice are healed its wound marker comes off. Raise dead brings back one individual, who cannot fight again that battle.' },
    individual: { label: 'Individuals only', pass: false, rule: 'Meant for heroes and commanders against other heroes and commanders; resolve with the normal rules. Command, hold person, blindness, feeblemind, finger of death, enlarge, polymorph, power word stun or blind, dance and magic jar (and the like) may be cast as pass-through fire.' },
    special: { label: 'Special', pass: false, rule: 'Works as described in the spell; the referee rules on unusual uses.' },
};
// The spells named in the book's lists [14.5]–[14.18] (AD&D and D&D names; a sheet spell is matched
// by name, ignoring case, spaces and punctuation). Spells the book does not list are left to the
// referee and not shown here.
export const BM_SPELLS = {
    artillery: ['spiritual hammer', 'sticks to snakes', 'flame strike', 'insect plague', 'earthquake', 'holy word', 'unholy word',
        'shillelagh', 'call lightning', 'fire seeds', 'fire storm',
        'magic missile', 'shocking grasp', 'stinking cloud', 'fireball', 'fire ball', 'flame arrow', 'lightning bolt', 'ice storm', 'cloudkill',
        'cone of cold', 'death spell', 'disintegrate', 'otiluke\'s freezing sphere', 'delayed blast fireball', 'delayed blast fire ball',
        'mordenkainen\'s sword', 'bigby\'s clenched fist', 'incendiary cloud', 'bigby\'s crushing hand', 'explosive cloud', 'meteor swarm',
        'power word kill', 'color spray', 'prismatic spray'],
    charm: ['snake charm', 'entangle', 'charm person or mammal', 'hold animal', 'hold plant', 'confusion',
        'charm person', 'friends', 'sleep', 'forget', 'ray of enfeeblement', 'hold person', 'suggestion', 'charm monster', 'fire charm',
        'feeblemind', 'hold monster', 'geas', 'repulsion', 'charm plants', 'charm plant', 'antipathy/sympathy', 'mass charm', 'maze', 'temporal stasis',
        'hypnotism', 'blindness', 'deafness', 'hypnotic pattern', 'paralyzation', 'emotion', 'chaos', 'mass suggestion'],
    bonus: ['bless', 'protection from evil', 'resist cold', 'sanctuary', 'chant', 'resist fire', 'prayer', 'survival',
        'protection from evil 10\' radius', 'protection from evil 10\' rad.', 'protection from lightning', 'protection from fire', 'anti-animal shell',
        'protection from normal missiles', 'haste', 'slow', 'fumble', 'dispel exhaustion'],
    invisibility: ['invisibility to animals', 'invisibility', 'invisibility 10\' radius', 'mass invisibility', 'improved invisibility'],
    fear: ['fear', 'scare'],
    troops: ['animate dead', 'aerial servant', 'animate object', 'conjure animals', 'gate', 'summon insects',
        'animal summoning i', 'animal summoning ii', 'animal summoning iii', 'conjure fire elemental', 'conjure earth elemental', 'animate rock', 'creeping doom',
        'find familiar', 'unseen servant', 'monster summoning i', 'monster summoning ii', 'monster summoning iii', 'monster summoning iv',
        'monster summoning v', 'monster summoning vi', 'monster summoning vii', 'conjure elemental', 'mordenkainen\'s faithful hound',
        'invisible stalker', 'cacodemon', 'clone', 'create magical monster', 'create magical monsters',
        'shadow monsters', 'demi-shadow monsters', 'summon shadow', 'shades'],
    detection: ['detect evil', 'detect magic', 'augury', 'detect charm', 'know alignment', 'speak with animals', 'locate object', 'speak with the dead',
        'detect lie', 'divination', 'speak with plants', 'tongues', 'commune', 'true seeing', 'find the path', 'speak with monsters', 'stone tell',
        'detect snares and pits', 'locate animals', 'locate plants', 'commune with nature',
        'identify', 'comprehend languages', 'detect invisibility', 'esp', 'clairaudience', 'clairvoyance', 'infravision', 'wizard eye',
        'contact other plane', 'legend lore', 'true sight', 'detect illusion', 'vision'],
    defense: ['blade barrier', 'barrier', 'word of recall', 'barkskin', 'repel insects', 'anti-plant shell', 'feather fall', 'hold portal', 'shield',
        'mirror image', 'rope trick', 'blink', 'leomund\'s tiny hut', 'fire shield', 'minor globe of invulnerability', 'bigby\'s interposing hand',
        'anti-magic shell', 'bigby\'s forceful hand', 'globe of invulnerability', 'guards & wards', 'guards and wards', 'bigby\'s grasping hand',
        'duo-dimension', 'statue', 'mind blank', 'serten\'s spell immunity', 'prismatic sphere', 'blur', 'prismatic wall'],
    movement: ['astral spell', 'travel', 'wind walk', 'plant door', 'pass plant', 'transport via plants', 'transport through plants', 'chariot of sustarre',
        'spider climb', 'jump', 'levitate', 'fly', 'dimension door', 'passwall', 'teleport', 'phase door'],
    illusion: ['dancing lights', 'ventriloquism', 'audible glamer', 'fools gold', 'leomund\'s trap', 'nystul\'s magic aura', 'phantasmal force',
        'massmorph', 'project image', 'projected image', 'simulacrum', 'change self', 'improved phantasmal force', 'shadow magic',
        'demi-shadow magic', 'permanent illusion', 'programmed illusion', 'veil', 'spectral force', 'shadow door', 'phantasmal killer'],
    terrain: ['wall of thorns', 'web', 'dig', 'wall of ice', 'wall of force', 'hallucinatory terrain', 'distance distortion', 'wall of iron',
        'wall of stone', 'move earth', 'wall of fog', 'fog cloud', 'transmute rock to mud', 'dissolve', 'wall of fire', 'pass without trace',
        'tree', 'obscurement', 'hallucinatory forest', 'pyrotechnics', 'trip', 'plant growth', 'snare'],
    healing: ['cure light wounds', 'slow poison', 'cure blindness', 'cure disease', 'cure serious wounds', 'cure critical wounds', 'cureall',
        'raise dead fully', 'restore', 'neutralize poison', 'raise dead', 'heal', 'regeneration', 'resurrection'],
    individual: ['command', 'feign death', 'remove curse', 'curse', 'cause light wounds', 'cause serious wounds', 'cause critical wounds',
        'exorcise', 'atonement', 'plane shift', 'quest', 'slay living', 'harm', 'energy drain', 'wither', 'destruction',
        'animal friendship', 'finger of death', 'transmute metal to wood', 'enlarge', 'strength',
        'polymorph other', 'polymorph self', 'polymorph any object', 'polymorph others', 'flesh to stone', 'tenser\'s transformation', 'power word stun',
        'otto\'s irresistible dance', 'otto\'s irresistable dance', 'dance', 'power word blind', 'magic jar', 'trap the soul', 'imprisonment', 'shape change'],
    special: ['create water', 'light', 'purify food and drink', 'purify food and water', 'silence 15\' radius', 'silence 15\' rad.', 'continual light',
        'create food and water', 'create food', 'dispel magic', 'glyph of warding', 'lower water', 'dispel evil', 'part water', 'striking', 'symbol',
        'faerie fire', 'purify water', 'heat metal', 'produce flame', 'warp wood', 'stone shape', 'water breathing', 'produce fire', 'animal growth', 'turn wood',
        'affect normal fires', 'burning hands', 'erase', 'mending', 'message', 'push', 'read magic', 'tenser\'s floating disc', 'floating disc', 'write',
        'darkness 15\' radius', 'darkness', 'knock', 'shatter', 'wizard lock', 'explosive runes', 'enchanted weapon', 'extension i', 'extension ii',
        'extension iii', 'fire trap', 'rary\'s mnemonic enhancer', 'airy water', 'leomund\'s secret chest', 'telekinesis', 'enchant an item',
        'spiritwrack', 'stone to flesh', 'sword', 'drawmij\'s instant summons', 'limited wish', 'reverse gravity', 'vanish', 'glassteel',
        'permanency', 'time stop', 'wish', 'gaze reflection', 'misdirection', 'continual darkness', 'dispel illusion', 'non-detection',
        'minor creation', 'major creation', 'alter reality'],
};
// Names compared without case, spaces or punctuation: "Fire Ball" = "Fireball", "Protection from Evil 10' Radius" = "... 10' rad".
export const bmKey = name => String(name || '').toLowerCase().replace(/\s*\*$/, '').replace(/\s*\((reversed|reverse)\)\s*$/, '').replace(/radius$/, 'rad').replace(/[^a-z0-9]/g, '');
export const BM_LOOKUP = (() => {
    const m = new Map();
    Object.entries(BM_SPELLS).forEach(([cat, names]) => names.forEach(n => { const k = bmKey(n); if (!m.has(k)) m.set(k, cat); }));
    return m;
})();
// The book's category of a spell, or null when the book does not list it.
export function bmCategory(spell) {
    return BM_LOOKUP.get(bmKey(spell && spell.name)) || null;
}

// Feet to table inches: ranges ÷ 10 ([14.2], as movement), areas ÷ 30.
export function bmInches(n, div) {
    const v = n / div;
    const whole = Math.floor(v + 1e-9), frac = v - whole;
    /** @type {[number, string][]} */
    const fr = [[0, ''], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, '']];
    let best = fr[0], d = 9;
    fr.forEach(f => { if (Math.abs(frac - f[0]) < d) { d = Math.abs(frac - f[0]); best = f; } });
    const w = whole + (best[0] === 1 ? 1 : 0);
    if (d > 0.05) return `${Math.round(v * 10) / 10}"`;
    return `${w || !best[1] ? w : ''}${best[1]}"`;
}
export function bmRange(text) {
    const t = String(text || '').replace(/[’′]/g, "'").trim();
    if (!t || /^touch|^0'?$|^self|^caster/i.test(t)) return t || '—';
    const yd = /(\d[\d,]*)\s*(yards?|yds?)\b/i.exec(t);
    if (yd) return bmInches(Number(yd[1].replace(/,/g, '')) * 3, 10);
    const ft = /(\d[\d,]*)\s*-?\s*(?:'|ft\b|feet\b|foot\b)/i.exec(t);
    if (ft) return bmInches(Number(ft[1].replace(/,/g, '')), 10) + (/per level|\/level/i.test(t) ? ' per level' : '');
    if (/mile/i.test(t)) return `${t} (off the table)`;
    return t;
}
export function bmArea(text) {
    return String(text || '').replace(/[’′]/g, "'").replace(/(\d[\d,]*)\s*-?\s*(?:'|ft\b|feet\b|foot\b)/gi, (_, n) => bmInches(Number(n.replace(/,/g, '')), 30))
        .replace(/(\d[\d,]*)\s*(?:yards?|yds?)\b/gi, (_, n) => bmInches(Number(n.replace(/,/g, '')) * 3, 30));
}
// Hit dice of effect on figures, for the spells whose numbers the rules make plain.
export function bmEffect(spell, level, cat) {
    const n = String(spell.name || '').toLowerCase();
    const desc = String(spell.description || '');
    if (/^(fireball|fire ball|lightning bolt)$/.test(n)) return `${level} HD of damage to every creature in it (1d6 per level)`;
    if (n === 'magic missile') {
        // 1d6+1 is read on the D8 column ([8.5]), and D6 or D8 damage counts as that many hit dice
        // ([14.5]): 1 HD per missile. 1 missile, +2 for every 5 caster levels (3 at 6th, 5 at 11th...).
        const missiles = 1 + 2 * Math.floor((Math.max(1, level) - 1) / 5);
        return `${missiles} HD of damage: ${missiles} missile${missiles > 1 ? 's' : ''} at 1 HD each, no roll and no save, on one unit or split; a hero takes 1d6+1 per missile`;
    }
    if (n === 'death spell') return '4d8 HD of creatures in it, weakest first, each saving vs death ray';
    if (n === 'sleep') return '2d8 HD of creatures of 4+1 HD or less; no save';
    if (n === 'meteor swarm') return '8 HD per meteor (8d6) on its target, plus the blast around it';
    if (n === 'cloudkill') return 'kills creatures under 5 HD that fail to save; 1 hp a round to others';
    if (cat === 'healing') {
        if (/^cure .*wounds$/.test(n)) return `${spell.level} HD healed on a wounded figure (1 per spell level)`;
        if (/^(heal|cure ?all|cureall|restore|regenerat|resurrection)/.test(n)) return `${2 * spell.level} HD healed on a wounded figure (2 per spell level)`;
    }
    if (cat === 'artillery') {
        if (/1d6 (?:\w+ )?damage per (?:caster )?level|1d6 per (?:caster )?level/i.test(desc)) return `${level} HD of damage to every creature in it`;
        const d = /(\d+)d(6|8)\b/.exec(desc);
        if (d) return `${d[1]} HD of damage (${d[0]})`;
        const o = /(\d+)d(\d+)/.exec(desc);
        if (o) return `${o[0]} hit points ÷ 4 in hit dice`;
    }
    return '';
}

export let bmShowAll = false;
export function setBattleSpellsAll(on) { bmShowAll = Boolean(on); renderBattleMagic(); }

export function renderBattleMagic() {
    const card = document.getElementById('battle-magic-card');
    const box = document.getElementById('battle-magic');
    const ch = window.currentCharacter;
    if (!card || !box || !ch) return;
    const profiles = typeof getCasterProfiles === 'function' ? getCasterProfiles(ch).filter(p => p.type && Array.isArray(p.slots) && p.slots.length && Number(p.effectiveLevel) > 0) : [];
    const turning = typeof getTurningLevel === 'function' ? getTurningLevel(ch) : 0;
    if (!profiles.length && turning <= 0) { card.style.display = 'none'; return; }
    card.style.display = '';
    const book = ch.spellbook || {};
    const prep = book.preparedSpells || {};
    const seen = new Set();
    const rows = [];
    const notInBook = [];
    profiles.forEach(p => (typeof getSpellsForProfile === 'function' ? getSpellsForProfile(p, book, ch.deity) : []).forEach(s => {
        if (!s || seen.has(s.id) || s.level > p.slots.length) return;
        const n = Number(prep[s.id]) || 0;
        if (!bmShowAll && n <= 0) return;
        seen.add(s.id);
        const cat = bmCategory(s);
        // Only the spells the book lists; the rest are left to the referee.
        if (!cat) { notInBook.push(s.name); return; }
        rows.push({ s, n, cat, level: Number(p.effectiveLevel) || Number(ch.level) || 1 });
    }));
    rows.sort((a, b) => (a.s.level - b.s.level) || a.s.name.localeCompare(b.s.name));
    const list = items => `<ul class="uc-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
    const usedCats = [...new Set(rows.map(r => r.cat))];

    const general = [
        'Spells, wands and other magic are used in the <strong>missile and magic phase</strong>; spells marked "pass-through" may also be cast at enemies moving past during their movement.',
        'A caster <strong>cannot move</strong> in a round he casts (unless hasted); someone using a magic item moves at half speed.',
        'You need a clear <strong>line of sight</strong>: woods, buildings and units in closed, open or mob formation block it. If the range or the sight line turns out short, the spell is lost.',
        'In contact with the enemy, you may cast only on yourself or on the figures you touch. A commander who casts puts his unit out of command for that game round.',
        'Each figure saves as one: success saves the whole figure, failure fails it.',
        'Ranges are in inches on the table: <strong>feet ÷ 10</strong>; areas <strong>30\' = 1"</strong>. Casualties from magic are removed at once, with no strike back, and each figure removed by magic forces a morale check (−1).',
    ];
    const turnRules = turning > 0 ? [
        `Turning a unit of undead (you turn as level ${turning}) routs at least one figure, even if you turned fewer hit dice than a whole figure; destroying them destroys at least one figure.`,
        'You may try again on the same unit each game round until an attempt fails; then not that unit again, though you may turn the same kind of undead in another unit.',
    ] : [];

    const table = rows.length ? `
        <div class="ledger bm-ledger">
            <div class="ledger-row ledger-headings bm-row" aria-hidden="true"><span class="eyebrow">Spell</span><span class="eyebrow">Battle use</span><span class="eyebrow">Range</span><span class="eyebrow">Area at table scale</span><span class="eyebrow">On figures</span></div>
            ${rows.map(r => {
                const c = BM_CATEGORIES[r.cat];
                const effect = bmEffect(r.s, r.level, r.cat);
                return `<div class="ledger-row bm-row">
                    <span class="ledger-name">${escapeHtml(r.s.name)} <span class="bm-lvl">${r.s.level}</span>${r.n > 0 ? ` <span class="tag" title="Prepared">×${r.n}</span>` : ''}</span>
                    <span title="${escapeHtml(c.rule)}">${escapeHtml(c.label)}${c.pass ? ' <span class="tag" title="May be cast as pass-through fire">pass-through</span>' : ''}</span>
                    <span class="bm-range">${escapeHtml(bmRange(r.s.range))}</span>
                    <span>${escapeHtml(bmArea(r.s.effect || ''))}</span>
                    <span>${escapeHtml(effect || '—')}</span>
                </div>`;
            }).join('')}
        </div>` : `<div class="ledger-note" style="padding: 8px 0;">${bmShowAll ? 'No spells in your spellbook yet.' : 'No spells prepared. Show all your spells, or prepare some on the Class Abilities tab.'}</div>`;

    patchHtml(box, `
        <div class="bm-tools"><label class="arc-check"><input type="checkbox" ${bmShowAll ? 'checked' : ''} data-on-change="setBattleSpellsAll(this.checked)"> Show all my spells, not only the prepared ones</label></div>
        ${profiles.length ? table : ''}
        ${notInBook.length ? `<p class="uc-sum" title="${escapeHtml(notInBook.sort().join(', '))}">${notInBook.length} of your ${bmShowAll ? '' : 'prepared '}spells are not in the BATTLESYSTEM lists and are not shown; the referee rules on those.</p>` : ''}
        <div class="note-cols uc-cols bs-cols">
            <div class="note-col"><div class="note-col-head"><span class="note-col-title">Casting in battle</span></div>${list(general)}</div>
            ${usedCats.length ? `<div class="note-col"><div class="note-col-head"><span class="note-col-title">What each use means</span></div>${list(usedCats.map(k => `<strong>${escapeHtml(BM_CATEGORIES[k].label)}</strong>: ${escapeHtml(BM_CATEGORIES[k].rule)}`))}</div>` : ''}
            ${turnRules.length ? `<div class="note-col"><div class="note-col-head"><span class="note-col-title">Turning undead</span></div>${list(turnRules)}</div>` : ''}
        </div>`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    bmCategory, bmInches, bmRange, bmArea, bmEffect, setBattleSpellsAll, renderBattleMagic
});
