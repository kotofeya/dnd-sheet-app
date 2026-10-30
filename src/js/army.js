// js/army.js — army units for the Mass Combat tab, rated for the BATTLESYSTEM game (TSR 1019, 1985).
// Each unit is saved on the character: currentCharacter.armyUnits = [{ id, name, type, count, lost, race,
// hd, size, ac, thac0, mv, attacks, melee, missile, mounted, mount, mountHd, mountAc, mountMv,
// mountDamage, magic, asterisks, intelligence, alignment, commander, source, notes }].
// From those the sheet works out the figures and their ratio (Table 1), hit dice per figure, Attack
// Rating (THAC0 + Table 9), the CRT column of each weapon ([8.5]), Base Morale (Table 3), Discipline
// (Table 6) and the morale in play after losses (Table 4). Cavalry is rated as in [11.2].

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, sheetConfirm, sheetToast } from './state.js';
import { bsCharismaBonus, bsCommandCharisma, bsCrtColumn } from './combat.js';
import { BM_CATEGORIES, bmArea, bmCategory, bmEffect, bmRange } from './battlemagic.js';
import { notesFormModal } from './notes.js';
import { patchHtml } from './morph.js';


export const ARMY_TYPES = {
    regular: { label: 'Regular', min: 4, max: 48, ml: 1, note: 'Needs a Unit Commander to fight at full effect; closed or open formation.' },
    skirmish: { label: 'Skirmish', min: 1, max: 24, ml: 0, note: 'Scouts and ambushers: always 1" apart, never move into contact with enemy units.' },
    mob: { label: 'Mob', min: 12, max: 96, ml: 0, note: 'Always out of command; moves only on a commander\'s order; no missiles or spells.' },
    elite: { label: 'Elite (scenario)', min: 4, max: 48, ml: 3, note: 'A special unit type the scenario must allow: acts as Regular with +2 morale and may enter skirmish formation.' },
};
// D&D rules throughout (the box set gives AD&D and D&D versions): special abilities count as the
// asterisks after a monster's hit dice, +1 morale for every two; intelligence is the D&D score.
export const ARMY_ASTERISKS = { 0: 'None', 1: '* (no bonus)', 2: '** (+1)', 3: '*** (+1)', 4: '**** (+2)', 5: '***** (+2)', 6: '****** (+3)' };
export const ARMY_INT = { low: 'Int 7 or less (−1 DL)', average: 'Int 8–12', high: 'Int 13 or more (+1 DL)' };
export function armyAsterisks(u) {
    if (u.asterisks !== undefined && u.asterisks !== '') return Math.max(0, Math.min(6, Math.round(Number(u.asterisks) || 0)));
    return { special: 2, exceptional: 2, both: 4 }[u.abilities] || 0;   // units saved before this rule
}
export const ARMY_ALIGN = { L: 'Lawful (+1 DL)', N: 'Neutral', C: 'Chaotic (−1 DL)' };
export const ARMY_DEMIHUMANS = /\b(dwarf|dwarves|elf|elves|halfling|gnome|shadow elf)\b/i;

// Hit dice as written in the books: "1/2", "1-1", "4+1", "9". Returns { n, plus, minus, text }.
export function armyHd(text) {
    const t = String(text ?? '').trim();
    if (/^1\/2$|^½$|^0?\.5$/.test(t)) return { n: 0.5, plus: 0, minus: 0, text: '½' };
    const m = /^(\d+(?:\.\d+)?)\s*(?:([+-])\s*(\d+))?$/.exec(t);
    if (!m) return { n: 1, plus: 0, minus: 0, text: t || '1' };
    const k = Number(m[3]) || 0;
    return { n: Number(m[1]), plus: m[2] === '+' ? k : 0, minus: m[2] === '-' ? k : 0, text: t };
}
// Table 1: creatures per figure.
export function armyRatio(hd) {
    if (hd.n >= 9) return 2;
    if (hd.n > 4 || (hd.n === 4 && hd.plus > 0)) return 5;
    return 10;
}
export const ARMY_RATIO_ADJ = { 10: 0, 5: 5, 2: 10 };

// "Sword 1d8" -> { name: 'Sword', damage: '1d8' }; several damages ("1d6/1d6") are kept together.
export function armyWeapon(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    const m = /^(.*?)\s*((?:\d*d\d+(?:\s*[+-]\s*\d+)?)(?:\s*\/\s*\d*d\d+(?:\s*[+-]\s*\d+)?)*)\s*$/i.exec(t);
    return m && m[2] ? { name: m[1] || 'Weapon', damage: m[2].replace(/\s+/g, '') } : { name: t, damage: '' };
}
// The CRT column(s) of a damage text: "1d6/1d6" -> "D6 + D6".
export function armyColumns(damage) {
    const parts = String(damage || '').split('/').filter(Boolean);
    const cols = parts.map(p => (typeof bsCrtColumn === 'function' ? bsCrtColumn(p) : null) || '?');
    return cols.length ? cols.join(' + ') : '—';
}

// Everything the sheet works out for one unit.
export function armyRate(u) {
    const riderHd = armyHd(u.hd);
    const mounted = Boolean(u.mounted);
    const mountHd = armyHd(u.mountHd || '2');
    // [11.2] Cavalry: HD the average of rider and mount (rounded up), the poorer AC, the mount's MV.
    const hd = mounted ? { n: Math.ceil((riderHd.n + mountHd.n) / 2), plus: 0, minus: 0, text: String(Math.ceil((riderHd.n + mountHd.n) / 2)) } : riderHd;
    const ratio = armyRatio(hd);
    const count = Math.max(0, Math.round(Number(u.count) || 0));
    const figures = Math.max(0, Math.round(count / ratio));
    const lost = Math.max(0, Math.min(figures, Math.round(Number(u.lost) || 0)));
    const hdPerFigure = Math.max(0.5, hd.n) * ratio;
    const ac = mounted ? Math.max(Number(u.ac) || 0, Number(u.mountAc) || 0) : (Number(u.ac) || 0);
    const mv = mounted ? (Number(u.mountMv) || 0) : (Number(u.mv) || 0);
    const thac0 = Number(u.thac0) || 19;
    const ar = thac0 + (ARMY_RATIO_ADJ[ratio] ?? 0);
    const weapons = [armyWeapon(u.melee), armyWeapon(u.missile) && { ...armyWeapon(u.missile), missile: true }].filter(Boolean);
    if (mounted && u.mountDamage) weapons.push({ name: `${u.mount || 'Mount'} (with the rider's attack)`, damage: String(u.mountDamage).replace(/\s+/g, ''), mount: true });

    // Table 3: Base Morale.
    /** @type {[string, number][]} */
    const ml = [['Initial', 11]];
    const n = hd.n - (hd.minus ? 0.01 : 0);
    if (n <= 0.5) ml.push(['½ HD or less', -2]);
    else if (n < 1) ml.push(['Under 1 HD', -1]);
    else if (hd.n >= 15) ml.push(['Over 14 HD', 3]);
    else if (hd.n >= 9) ml.push(['9–14 HD', 2]);
    else if (hd.n >= 4) ml.push(['4–8 HD', 1]);
    if (ARMY_DEMIHUMANS.test(u.race || '')) ml.push(['Demihumans', 1]);
    const stars = Math.floor(armyAsterisks(u) / 2);
    if (stars) ml.push([`Special abilities (${'*'.repeat(armyAsterisks(u))})`, stars]);
    if (u.magic) ml.push(['Magic equipment', 1]);
    if (figures <= 6) ml.push(['6 figures or fewer', -2]);
    else if (figures <= 11) ml.push(['7–11 figures', -1]);
    if (ac <= 0) ml.push(['AC 0 or better', 2]);
    else if (ac <= 4) ml.push(['AC 1–4', 1]);
    else if (ac >= 8) ml.push(['AC 8–10', -1]);
    if (mounted) ml.push(['Mounted', 1]);
    if (u.type === 'regular' || u.type === 'elite') ml.push(['Regular', 1]);
    if (u.type === 'elite') ml.push(['Elite', 2]);
    const baseMl = ml.reduce((s, x) => s + x[1], 0);
    // Table 6: Discipline adds intelligence and alignment.
    const dl = [...ml];
    if (u.intelligence === 'low') dl.push(['Int 7 or less', -1]);
    if (u.intelligence === 'high') dl.push(['Int 13 or more', 1]);
    if (u.alignment === 'C') dl.push(['Chaotic', -1]);
    if (u.alignment === 'L') dl.push(['Lawful', 1]);
    const baseDl = dl.reduce((s, x) => s + x[1], 0);
    // Table 4: losses so far.
    const lossPct = figures ? lost / figures : 0;
    const lossMl = lossPct >= 0.75 ? -4 : lossPct >= 0.5 ? -2 : 0;

    const warnings = [];
    const t = ARMY_TYPES[u.type] || ARMY_TYPES.regular;
    if (figures < t.min || figures > t.max) warnings.push(`A ${t.label.toLowerCase()} unit starts a battle with ${t.min}–${t.max} figures (this one has ${figures}).`);
    if (count && count % ratio) warnings.push(`${count} creatures do not make whole figures of ${ratio}: counted as ${figures}.`);
    if (u.type === 'mob' && weapons.some(w => w.missile)) warnings.push('A mob can never use missile weapons.');
    if (u.type === 'mob' && armySpells(u).length) warnings.push('A mob can never cast spells; only innate spell-like powers, and only when successfully ordered.');
    return { hd, ratio, count, figures, lost, left: figures - lost, hdPerFigure, ac, mv, thac0, ar, weapons, ml, baseMl, dl, baseDl, lossPct, lossMl, warnings };
}

// ---- Defaults for the mercenaries of the Companions tab ---------------------------------------
// Rules Cyclopedia, Chapter 11, Mercenaries Table: every mercenary is 1st level (1 HD, THAC0 19;
// goblins 1-1 HD), with the equipment listed there; only the peasant "Normal Man" is a normal man
// (½ HD, THAC0 20). Armour class follows that equipment (leather 7, chain 5, plate 3, shield −1).
// Mounts from Chapter 14: war horse AC 7, 3 HD, 120', 1d6/1d6; riding (light) horse AC 7, 2 HD, 240',
// 1d4/1d4; mule AC 7, 2 HD, 120', 1d4; wolf AC 7, 2+2 HD, 180', 1d6.
export const ARMY_RACES = {
    Human: { hd: '1', thac0: 19, intelligence: 'average', alignment: 'N' },
    Dwarf: { hd: '1', thac0: 19, intelligence: 'average', alignment: 'L' },
    Elf: { hd: '1', thac0: 19, intelligence: 'average', alignment: 'N' },
    Orc: { hd: '1', thac0: 19, intelligence: 'average', alignment: 'C' },
    Goblin: { hd: '1-1', thac0: 19, intelligence: 'average', alignment: 'C' },
};
// Keyed by the Companions tab's troop names; rc is the Rules Cyclopedia's name for the same troops.
export const ARMY_MERC_GEAR = {
    'Archer':           { rc: 'Archer', ac: 7, mv: 12, melee: 'Sword 1d8', missile: 'Short bow 1d6' },
    'Cavalry, heavy':   { rc: 'Horseman, Heavy', ac: 3, mv: 9, melee: 'Lance 1d10', mount: 'War horse', mountHd: '3', mountAc: 7, mountMv: 12, mountDamage: '1d6/1d6' },
    'Cavalry, light':   { rc: 'Horseman, Light', ac: 7, mv: 12, melee: 'Lance 1d10', mount: 'War horse', mountHd: '3', mountAc: 7, mountMv: 12, mountDamage: '1d6/1d6' },
    'Cavalry, medium':  { rc: 'Horseman, Medium', ac: 5, mv: 9, melee: 'Lance 1d10', mount: 'War horse', mountHd: '3', mountAc: 7, mountMv: 12, mountDamage: '1d6/1d6' },
    'Crossbowman':      { rc: 'Crossbowman', ac: 5, mv: 9, melee: '', missile: 'Heavy crossbow 2d4' },
    'Footman, heavy':   { rc: 'Footman, Heavy', ac: 4, mv: 9, melee: 'Sword 1d8' },
    'Footman, light':   { rc: 'Footman, Light', ac: 6, mv: 12, melee: 'Sword 1d8' },
    'Horse archer':     { rc: 'Bowman, Mounted', ac: 9, mv: 12, melee: '', missile: 'Short bow 1d6', mount: 'Light horse', mountHd: '2', mountAc: 7, mountMv: 24, mountDamage: '1d4/1d4' },
    'Longbowman':       { rc: 'Longbowman', ac: 5, mv: 9, melee: 'Sword 1d8', missile: 'Long bow 1d6' },
    'Militia':          { rc: 'Normal Man', ac: 9, mv: 12, melee: 'Spear 1d6', normalMan: true },
    'Pony crossbowman': { rc: 'Crossbowman, Mounted', ac: 9, mv: 6, melee: '', missile: 'Crossbow 1d6', mount: 'Mule', mountHd: '2', mountAc: 7, mountMv: 12, mountDamage: '1d4' },
    'Wolf rider':       { rc: 'Wolf-Rider', ac: 7, mv: 12, melee: 'Spear 1d6', mount: 'Wolf', mountHd: '2+2', mountAc: 7, mountMv: 18, mountDamage: '1d6' },
};

export function armyUnits() {
    if (!currentCharacter) return [];
    if (!Array.isArray(currentCharacter.armyUnits)) currentCharacter.armyUnits = [];
    return currentCharacter.armyUnits;
}
export function armySave() { if (typeof debouncedSave === 'function') debouncedSave(); renderArmyUnits(); }

export function armyUnitFromMercenary(c) {
    const gear = ARMY_MERC_GEAR[c.troop] || { ac: 9, mv: 12, melee: 'Sword 1d8' };
    const race = gear.normalMan ? { ...ARMY_RACES.Human, hd: '1/2', thac0: 20 } : (ARMY_RACES[c.race] || ARMY_RACES.Human);
    return {
        id: `au_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: c.name && c.name !== 'Mercenaries' ? c.name : `${c.troop || 'Mercenaries'}${c.race && c.race !== 'Human' ? ` (${c.race})` : ''}`,
        type: 'regular', count: Number(c.count) || 10, lost: 0, race: c.race || 'Human', hd: race.hd, size: c.race === 'Dwarf' || c.race === 'Goblin' ? 'S' : 'M',
        ac: c.ac !== undefined && c.ac !== '' ? Number(c.ac) : gear.ac, thac0: race.thac0, mv: gear.mv, attacks: 1,
        melee: gear.melee || '', missile: gear.missile || '',
        mounted: Boolean(gear.mount), mount: gear.mount || '', mountHd: gear.mountHd || '', mountAc: gear.mountAc ?? '', mountMv: gear.mountMv ?? '', mountDamage: gear.mountDamage || '',
        magic: false, asterisks: 0, intelligence: race.intelligence, alignment: race.alignment,
        commander: '', source: c.id, notes: gear.rc ? `Rules Cyclopedia: ${gear.rc}${gear.normalMan ? ' (a normal man, not 1st level)' : ', 1st level'}.` : '',
    };
}
export function addArmyFromMercenaries() {
    const units = armyUnits();
    const have = new Set(units.map(u => u.source).filter(Boolean));
    const mercs = (Array.isArray(currentCharacter?.companions) ? currentCharacter.companions : [])
        .filter(c => c && c.kind === 'mercenary' && !['dismissed', 'dead'].includes(c.status) && !have.has(c.id));
    if (!mercs.length) {
        if (typeof sheetToast === 'function') sheetToast('No hired mercenaries left to add (Companions tab).');
        return;
    }
    mercs.forEach(c => units.push(armyUnitFromMercenary(c)));
    armySave();
    if (typeof sheetToast === 'function') sheetToast(`Added ${mercs.length} unit${mercs.length > 1 ? 's' : ''} from your mercenaries.`);
}

// Races and creatures that serve in armies (Rules Cyclopedia: the mercenary races first, then
// other humanoids of Chapter 14). A race typed by an older version stays in the list.
export const ARMY_RACE_LIST = ['Human', 'Dwarf', 'Elf', 'Halfling', 'Orc', 'Goblin',
    'Bugbear', 'Centaur', 'Gnoll', 'Gnome', 'Hobgoblin', 'Kobold', 'Lizard Man', 'Ogre', 'Troglodyte', 'Giant', 'Undead', 'Other'];
export function armyRaceOptions(current) {
    const list = [...ARMY_RACE_LIST];
    if (current && !list.includes(current)) list.splice(list.length - 1, 0, current);
    return list.map(r => ({ value: r, label: r }));
}

// ---- Spellcasting units ([14.1]) --------------------------------------------------------------
// "Magic Missile ×2, Sleep" -> [{ name, per }]: the spells every creature of the unit can cast, and
// how many times a day each. A figure may cast a spell only if every creature in it can.
export function armySpells(u) {
    return String(u.spells || '').split(/[,;\n]+/).map(t => t.trim()).filter(Boolean).map(t => {
        const m = /^(.*?)\s*(?:[×x*]\s*(\d+))?$/i.exec(t);
        return { name: (m && m[1] ? m[1] : t).trim(), per: Math.max(1, Number(m && m[2]) || 1) };
    });
}
export function armySpellLookup(name) {
    const n = String(name || '').toLowerCase();
    return Object.values(window.GlobalSpellsDatabase || {}).find(s => String(s.name || '').toLowerCase() === n)
        || Object.values(window.GlobalSpellsDatabase || {}).find(s => String(s.name || '').toLowerCase().replace(/\s+/g, '') === n.replace(/\s+/g, '')) || null;
}
export function setArmySpellLeft(id, name, value) {
    const u = armyUnits().find(x => x.id === id); if (!u) return;
    if (!u.spellsLeft || typeof u.spellsLeft !== 'object') u.spellsLeft = {};
    u.spellsLeft[name] = Math.max(0, Math.round(Number(value) || 0));
    armySave();
}
export function armySpellsHtml(u, r) {
    const spells = armySpells(u);
    if (!spells.length) return '';
    const lvl = Math.max(1, Number(u.casterLevel) || 1);
    const left = u.spellsLeft && typeof u.spellsLeft === 'object' ? u.spellsLeft : {};
    const rows = spells.map(sp => {
        const s = armySpellLookup(sp.name);
        const cat = typeof bmCategory === 'function' ? bmCategory(s || { name: sp.name }) : null;
        // Only the spells the BATTLESYSTEM book lists are rated.
        if (!cat) return `<div class="ledger-row bm-row army-spell">
            <span class="ledger-name">${escapeHtml(sp.name)} <span class="tag" title="${s ? 'Not in the BATTLESYSTEM spell lists: the referee rules on it' : 'Not found: check the spelling'}">${s ? 'not in the book' : '?'}</span></span>
            <span>—</span><span class="bm-range">—</span><span class="uc-sum">${s ? 'Not covered by the BATTLESYSTEM rules.' : 'No such spell in the spell list.'}</span><span></span></div>`;
        const c = (typeof BM_CATEGORIES !== 'undefined' && BM_CATEGORIES[cat]) || { label: '—', rule: '' };
        const effect = s && typeof bmEffect === 'function' ? bmEffect(s, lvl, cat) : '';
        const hd = /^(\d+) HD of damage/.exec(effect || '');
        const perFigure = hd
            ? (/every creature/.test(effect) ? `a figure casts ${r.ratio} at once: ${Number(hd[1]) * r.ratio} HD to every creature where they all land` : `${Number(hd[1]) * r.ratio} HD from each figure (${r.ratio} casters × ${hd[1]})`)
            : `${r.ratio} spells from each figure, one per creature`;
        const n = left[sp.name] ?? sp.per;
        return `<div class="ledger-row bm-row army-spell">
            <span class="ledger-name">${escapeHtml(s ? s.name : sp.name)}${s ? ` <span class="bm-lvl">${s.level}</span>` : ''}</span>
            <span title="${escapeHtml(c.rule)}">${escapeHtml(c.label)}${c.pass ? ' <span class="tag" title="May be cast as pass-through fire">pass-through</span>' : ''}</span>
            <span class="bm-range">${escapeHtml(s && typeof bmRange === 'function' ? bmRange(s.range) : '—')}</span>
            <span>${escapeHtml(s && typeof bmArea === 'function' ? bmArea(s.effect || '') : '')}${effect ? `<br><span class="uc-sum">${escapeHtml(effect)} — ${escapeHtml(perFigure)}</span>` : `<br><span class="uc-sum">${escapeHtml(perFigure)}</span>`}</span>
            <span class="army-casts" title="Casts left today for each creature (of ${sp.per})"><input type="number" class="stat-input army-lost" min="0" max="${sp.per}" value="${n}" data-on-change="setArmySpellLeft('${jsStr(u.id)}', ${escapeHtml(JSON.stringify(sp.name))}, this.value)" aria-label="Casts left of ${escapeHtml(sp.name)}"> / ${sp.per} left</span>
        </div>`;
    }).join('');
    const rules = [
        u.type === 'mob' ? 'A mob cannot cast spells.' : u.type === 'skirmish' ? 'A skirmish unit may cast whatever it has.' : 'A regular unit casts freely while in command; out of command it must first pass a morale check, or it cannot use magic that round.',
        'Each figure casts only spells every creature in it knows; the figure\'s creatures all cast at once (one spell each), in the missile and magic phase or as pass-through fire where allowed.',
        'A figure that casts cannot move that game round (unless hasted). Magic weapons without powers need no special rule.',
    ];
    return `<div class="army-spells">
        <div class="army-spells-head"><span class="eyebrow">Spells (each creature, caster level ${lvl})</span></div>
        <div class="ledger bm-ledger">${rows}</div>
        <ul class="uc-list uc-sum">${rules.map(x => `<li>${x}</li>`).join('')}</ul>
    </div>`;
}

export async function editArmyUnit(id) {
    const units = armyUnits();
    const u = id ? units.find(x => x.id === id) : null;
    const yes = [{ value: '', label: 'No' }, { value: '1', label: 'Yes' }];
    const sel = obj => Object.entries(obj).map(([value, label]) => ({ value, label }));
    const people = [currentCharacter?.name, ...(currentCharacter?.companions || []).filter(c => c && c.kind === 'retainer').map(c => c.name)].filter(Boolean);
    const res = await notesFormModal({
        title: u ? `Edit ${u.name}` : 'New army unit',
        canDelete: Boolean(u),
        values: u ? { ...u, asterisks: String(armyAsterisks(u)), mounted: u.mounted ? '1' : '', magic: u.magic ? '1' : '' } : { asterisks: '0', type: 'regular', count: 100, race: 'Human', hd: '1', size: 'M', ac: 6, thac0: 19, mv: 12, attacks: 1, melee: 'Sword 1d8', abilities: 'none', intelligence: 'average', alignment: 'N', lost: 0 },
        fields: [
            { key: 'name', label: 'Unit name', placeholder: 'e.g. Second Footmen', wide: true },
            { key: 'type', label: 'Unit type', type: 'select', options: Object.entries(ARMY_TYPES).map(([value, t]) => ({ value, label: t.label })) },
            { key: 'count', label: 'Creatures in the unit', placeholder: '100' },
            { key: 'lost', label: 'Figures lost so far', placeholder: '0', hint: 'For the morale penalties after losses' },
            { key: 'race', label: 'Race or creature', type: 'select', options: armyRaceOptions(u && u.race), hint: 'Set its hit dice and THAC0 below' },
            { key: 'hd', label: 'Hit dice each', placeholder: '1/2, 1, 1-1, 4+1', hint: 'Mercenaries are 1st level (1 HD); peasants ½' },
            { key: 'size', label: 'Size', type: 'select', options: [{ value: 'S', label: 'Small' }, { value: 'M', label: 'Man-sized' }, { value: 'L', label: 'Large' }] },
            { key: 'ac', label: 'Armour class', placeholder: '7' },
            { key: 'thac0', label: 'THAC0', placeholder: '20', hint: '1st-level soldiers 19; normal men 20' },
            { key: 'mv', label: 'Movement (inches)', placeholder: '12', hint: 'Feet per turn ÷ 10' },
            { key: 'attacks', label: 'Attacks each', placeholder: '1' },
            { key: 'melee', label: 'Melee weapon and damage', placeholder: 'Sword 1d8' },
            { key: 'missile', label: 'Missile weapon and damage', placeholder: 'Short bow 1d6' },
            { key: 'mounted', label: 'Mounted', type: 'select', options: yes },
            { key: 'mount', label: 'Mount', placeholder: 'War horse' },
            { key: 'mountHd', label: 'Mount hit dice', placeholder: '3' },
            { key: 'mountAc', label: 'Mount armour class', placeholder: '7' },
            { key: 'mountMv', label: 'Mount movement (inches)', placeholder: '12' },
            { key: 'mountDamage', label: 'Mount damage', placeholder: '1d6/1d6' },
            { key: 'magic', label: 'Magic equipment', type: 'select', options: yes },
            { key: 'asterisks', label: 'Asterisks after the hit dice', type: 'select', options: sel(ARMY_ASTERISKS), hint: 'Special abilities: +1 morale for every two' },
            { key: 'intelligence', label: 'Intelligence', type: 'select', options: sel(ARMY_INT) },
            { key: 'alignment', label: 'Alignment', type: 'select', options: sel(ARMY_ALIGN) },
            { key: 'spells', label: 'Spells each creature can cast', placeholder: 'Magic Missile ×2, Sleep', wide: true, hint: 'Leave empty for a unit without magic. A figure casts only what every creature in it can.' },
            { key: 'casterLevel', label: 'Caster level', placeholder: '1' },
            { key: 'commander', label: 'Unit commander', list: people },
            { key: 'notes', label: 'Notes', type: 'textarea', rows: 3, wide: true },
        ],
    });
    if (res === null) return;
    if (res === '__delete__') {
        if (!(await sheetConfirm(`Remove ${u.name || 'this unit'}?`, 'Remove'))) return;
        currentCharacter.armyUnits = units.filter(x => x.id !== u.id);
        armySave();
        return;
    }
    const num = (v, d) => (v === '' || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
    const out = {
        ...(u || { id: `au_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, source: '' }),
        ...res,
        name: res.name || 'Unit',
        count: Math.max(0, Math.round(num(res.count, 10))), lost: Math.max(0, Math.round(num(res.lost, 0))),
        ac: num(res.ac, 9), thac0: num(res.thac0, 19), mv: num(res.mv, 12), attacks: Math.max(1, Math.round(num(res.attacks, 1))),
        mountAc: res.mountAc === '' ? '' : num(res.mountAc, 7), mountMv: res.mountMv === '' ? '' : num(res.mountMv, 12),
        mounted: res.mounted === '1', magic: res.magic === '1',
        casterLevel: Math.max(1, Math.round(num(res.casterLevel, 1))),
    };
    if (u) Object.assign(u, out); else units.push(out);
    armySave();
}
export function setArmyLost(id, value) {
    const u = armyUnits().find(x => x.id === id); if (!u) return;
    u.lost = Math.max(0, Math.round(Number(value) || 0));
    // A correction downwards also lowers the mark of the last check made.
    if ((Number(u.moraleChecked) || 0) > u.lost) u.moraleChecked = u.lost;
    armySave();
}
// Table 5: a check is due when the losses pass 25% or 50% of the original figures, and for every
// figure lost after that. Returns the reason, or '' when no check is due since the last one made.
export function armyMoraleDue(u, r) {
    if (!r.figures || r.lost >= r.figures) return '';
    const checked = Math.max(0, Number(u.moraleChecked) || 0);
    if (r.lost <= checked) return '';
    const t25 = Math.ceil(r.figures * 0.25), t50 = Math.ceil(r.figures * 0.5);
    if (r.lost > t50 && checked >= t50) return 'another figure lost after half the unit';
    if (r.lost >= t50 && checked < t50) return 'half of its figures lost';
    if (r.lost >= t25 && checked < t25) return 'a quarter of its figures lost';
    return '';
}
// The player records the outcome of the check: passed, failed in closed formation (breaks to open
// formation) or failed in open formation (routs).
export function armyMoraleResult(id, result) {
    const u = armyUnits().find(x => x.id === id); if (!u) return;
    u.moraleChecked = Math.max(0, Math.round(Number(u.lost) || 0));
    if (result === 'rout') u.routed = true;
    if (result === 'open') u.formation = 'open';
    armySave();
}
export function armyRallied(id) {
    const u = armyUnits().find(x => x.id === id); if (!u) return;
    u.routed = false;
    armySave();
}

// [4.3]–[4.5], [4.6] Tables 4, 5 and 7: when a unit checks morale and discipline, what changes the
// roll, and what a failure does.
export const ARMY_MORALE_WHEN = [
    'After losing <strong>25%</strong> of its original figures, and again after <strong>50%</strong>.',
    'After that, <strong>every time</strong> it loses another figure.',
    'Every time a figure is removed <strong>by magic</strong> (−1 to that check).',
    'When its <strong>commander is killed</strong> (−1 to that check).',
    'At the end of a melee phase while touching <strong>undead or level drainers</strong> (−3), or a creature it <strong>cannot harm</strong> (only hit by magic weapons and the like).',
    'Skirmishers: each figure checks when a friendly unit within its movement range <strong>routs</strong>.',
    'Whenever a scenario or other rule calls for one. One attack that meets several conditions needs only one check.',
];
export const ARMY_MORALE_MODS = [
    'Lost 50% or more −2; 75% or more −4.',
    'Enemy in contact with its rear −2.',
    'Out of command −2 (not skirmishers; mobs always).',
    'Open or mob formation that charged and did not reach the enemy −3.',
    'Closed formation +1. A mob with friendly regular infantry right behind it (within 6") +2.',
    'Commander\'s Charisma bonus, while he leads it.',
];
export const ARMY_MORALE_FAIL = [
    'Roll 2d10: equal to or under the current morale passes.',
    'Failed in closed formation: it breaks into open formation where it stands.',
    'Failed in open, skirmish or mob formation: it <strong>routs</strong>, moving its movement plus a third away from the enemy and ending with its back to them. A commander may try to rally it in the next rally phase.',
    'Units that never check morale (berserkers) cannot rout, but still have a morale rating for other checks.',
];
export const ARMY_DISCIPLINE_WHEN = [
    'At the start of its movement phase it sees an enemy it hates (a racial enemy, as the DM rules) within charge range.',
    'Chaotic units, or units of Int 7 or less: an enemy in melee with it makes a fighting withdrawal or flees, or it is ordered to charge in closed formation.',
    'Mobs and berserkers: at the start of their movement phase they see any enemy within charge range.',
    'Failed: the unit goes out of command, drops to open formation and attacks or charges the enemy until one side routs or is destroyed. Its commander cannot take it back until the attack is over.',
];
export function armyMoraleGuide() {
    const list = items => `<ul class="uc-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
    return `<div class="note-cols uc-cols army-guide">
        <div class="note-col"><div class="note-col-head"><span class="note-col-title">When to check morale</span></div>${list(ARMY_MORALE_WHEN)}</div>
        <div class="note-col"><div class="note-col-head"><span class="note-col-title">The roll and what failure does</span></div>${list(ARMY_MORALE_FAIL)}
            <div class="note-col-head" style="margin-top: 6px;"><span class="note-col-title">Modifiers to current morale</span></div>${list(ARMY_MORALE_MODS)}</div>
    </div>
    <details class="uc-optional army-guide-more"><summary>Discipline checks</summary>${list(ARMY_DISCIPLINE_WHEN)}</details>`;
}

export function renderArmyUnits() {
    const box = document.getElementById('army-units');
    if (!box || !currentCharacter) return;
    const units = armyUnits();
    const me = currentCharacter.name || '';
    const cha = typeof bsCommandCharisma === 'function' ? bsCommandCharisma(currentCharacter).cha : Number(currentCharacter.abilities?.charisma?.score) || 0;
    const myCb = typeof bsCharismaBonus === 'function' ? bsCharismaBonus(cha) : 0;
    const signed = n => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
    const mercsLeft = (currentCharacter.companions || []).some(c => c && c.kind === 'mercenary' && !['dismissed', 'dead'].includes(c.status) && !units.some(u => u.source === c.id));
    const tools = `<div class="army-tools">
        ${mercsLeft ? '<button type="button" class="btn btn-sm" data-on-click="addArmyFromMercenaries()" title="A unit for each group of mercenaries hired on the Companions tab">From mercenaries</button>' : ''}
        <button type="button" class="btn btn-sm btn-accent" data-on-click="editArmyUnit()">+ Unit</button></div>`;
    document.getElementById('army-tools-slot') && (document.getElementById('army-tools-slot').innerHTML = tools);
    if (!units.length) {
        patchHtml(box, `<div class="ledger-note" style="padding: 10px 0;">No units yet. Add one by hand${mercsLeft ? ', or turn the mercenaries you hired into units' : ''}.</div>`);
        return;
    }
    patchHtml(box, units.map(u => {
        const r = armyRate(u);
        const t = ARMY_TYPES[u.type] || ARMY_TYPES.regular;
        const mineToLead = u.commander && me && u.commander.trim().toLowerCase() === me.trim().toLowerCase();
        const mlNow = r.baseMl + r.lossMl;
        const stat = (label, value, title = '') => `<div class="uc-stat"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="eyebrow">${label}</span><span class="uc-num">${value}</span></div>`;
        const breakdown = list => list.map(([k, v]) => `${k} ${k === 'Initial' ? v : signed(v)}`).join(' · ');
        const weapons = r.weapons.map(w => `<div class="army-weapon"><span>${escapeHtml(w.name)}${w.missile ? ' <span class="tag">missile</span>' : ''}</span><span>${escapeHtml(w.damage || '—')}</span><span title="Combat Results Table column">${escapeHtml(armyColumns(w.damage))}${!w.mount && Number(u.attacks) > 1 ? ` × ${u.attacks} attacks` : ''}</span></div>`).join('');
        return `
        <div class="army-unit">
            <div class="army-head">
                <div>
                    <span class="army-name">${escapeHtml(u.name)}</span>
                    <span class="tag" title="${escapeHtml(t.note)}">${escapeHtml(t.label)}</span>
                    ${u.mounted ? `<span class="tag">Cavalry${u.mount ? `: ${escapeHtml(u.mount)}` : ''}</span>` : ''}
                    ${u.routed ? `<span class="tag army-routed">Routed</span> <button type="button" class="btn btn-sm" data-on-click="armyRallied('${jsStr(u.id)}')" title="A commander rallied it in the rally phase">Rallied</button>` : ''}
                </div>
                <button type="button" class="icon-btn" data-on-click="editArmyUnit('${jsStr(u.id)}')" title="Edit unit" aria-label="Edit ${escapeHtml(u.name)}">${getIcon('edit', 14)}</button>
            </div>
            <p class="uc-sum">${r.count.toLocaleString('en-US')} ${escapeHtml(u.race || 'creatures')} (${escapeHtml(r.hd.text)} HD${u.mounted ? ', rider and mount averaged' : ''}) · <strong>${r.figures}</strong> figures at ${r.ratio}:1, ${r.hdPerFigure} HD each${u.commander ? ` · led by ${escapeHtml(u.commander)}` : ''}</p>
            <div class="uc-stats">
                ${stat('AC', r.ac, u.mounted ? 'The poorer AC of rider and mount' : '')}
                ${stat('AR', `<span class="rubric">${r.ar}</span>`, `THAC0 ${r.thac0} + ${ARMY_RATIO_ADJ[r.ratio]} for ${r.ratio}:1 figures`)}
                ${stat('MV', `${r.mv}"`, u.mounted ? "The mount's movement" : '')}
                ${stat('Morale', r.baseMl, breakdown(r.ml))}
                ${stat('Discipline', r.baseDl, breakdown(r.dl))}
                <div class="uc-stat"><span class="eyebrow">Figures lost</span><span class="uc-num"><input type="number" class="stat-input army-lost" min="0" max="${r.figures}" value="${r.lost}" data-on-change="setArmyLost('${jsStr(u.id)}', this.value)" aria-label="Figures lost"> / ${r.figures}</span></div>
            </div>
            ${(() => {
                const due = armyMoraleDue(u, r);
                if (!due) return '';
                const target = mlNow + (mineToLead ? myCb : 0);
                return `<div class="army-check" role="alert">
                    <div><strong>Morale check needed</strong> — ${escapeHtml(due)} (${r.lost} of ${r.figures}). Roll 2d10: <strong>${target} or less</strong> passes${r.lossMl ? ` (${signed(r.lossMl)} for losses already counted${mineToLead && myCb ? `, ${signed(myCb)} for your Charisma` : ''})` : (mineToLead && myCb ? ` (${signed(myCb)} for your Charisma counted)` : '')}; add formation, rear attack and command modifiers from the rules below.</div>
                    <div class="army-check-btns">
                        <button type="button" class="btn btn-sm" data-on-click="armyMoraleResult('${jsStr(u.id)}', 'pass')">Passed</button>
                        <button type="button" class="btn btn-sm" data-on-click="armyMoraleResult('${jsStr(u.id)}', 'open')" title="A unit in closed formation that fails breaks into open formation where it stands">Failed: to open formation</button>
                        <button type="button" class="btn btn-sm btn-danger" data-on-click="armyMoraleResult('${jsStr(u.id)}', 'rout')" title="A unit in open, skirmish or mob formation that fails routs">Failed: routs</button>
                    </div></div>`;
            })()}
            ${weapons ? `<div class="army-weapons">${weapons}</div>` : ''}
            ${armySpellsHtml(u, r)}
            <p class="uc-sum">Morale check: 2d10 ≤ ${mlNow}${r.lossMl ? ` (${signed(r.lossMl)} for losses)` : ''}${mineToLead ? `, ${mlNow + myCb} with you in command (Charisma ${signed(myCb)})` : ''}. ${r.lost >= r.figures ? 'Destroyed.' : r.lossPct >= 0.5 ? 'A check after every further figure lost.' : `Next checks at ${[0.25, 0.5].map(p => Math.ceil(r.figures * p)).filter(x => x > r.lost).join(' and ')} figures lost, then after every loss.`}</p>
            ${u.type === 'skirmish' ? '<p class="uc-sum">Skirmishers: each figure also checks when a friendly unit within its movement range routs.</p>' : ''}
            ${u.type === 'mob' ? '<p class="uc-sum">Mob: always out of command (−2); +2 with friendly regular infantry directly behind it within 6".</p>' : ''}
            ${r.warnings.map(w => `<p class="sub-caption arc-note" style="color: var(--warn);">${escapeHtml(w)}</p>`).join('')}
            ${u.notes ? `<p class="sub-caption arc-note">${escapeHtml(u.notes)}</p>` : ''}
        </div>`;
    }).join('') + `<div class="army-guide-wrap"><h3 class="army-guide-title">Morale rules</h3>${armyMoraleGuide()}</div>`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    armyAsterisks, armyHd, armyRatio, armyWeapon, armyColumns, armyRate, armyUnits, armySave,
    armyUnitFromMercenary, addArmyFromMercenaries, armyRaceOptions, armySpells, armySpellLookup,
    setArmySpellLeft, armySpellsHtml, editArmyUnit, setArmyLost, armyMoraleDue, armyMoraleResult,
    armyRallied, armyMoraleGuide, renderArmyUnits
});
