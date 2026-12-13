import { warriorClass, warriorProgress } from './warrior-rules.js';
import { campaignRule } from './campaign-rules.js';
// js/arcana-rules.js — the rules behind the Arcana tab (GAZ3 The Principalities of Glantri, the
// Rules Cyclopedia and the house rule for enchanting): the wizard's arcana record, the secret
// crafts' circles and chances, the Great School, the library, research chances and costs, and
// enchanting prices. No drawing here: js/arcana.js shows and edits it; the tables are in
// js/arcana-data.js.

import { getEffectiveScore } from './paperdoll.js';
import { registerActions } from './actions.js';
import { clampInt } from './state.js';
import { getCasterProfiles } from './magic.js';
import { DD_ARMOUR } from './items-data.js';
import { parseCostGp, weaponWeight } from './catalogue.js';
import { CRAFT_CIRCLES, RESEARCH_MATERIALS, RESEARCH_TIME_LIMITS, SECRET_CRAFTS } from './arcana-data.js';


export function arcanaState() {
    if (!currentCharacter) return null;
    const a = currentCharacter.arcana && typeof currentCharacter.arcana === 'object' ? currentCharacter.arcana : (currentCharacter.arcana = {});
    if (!a.craft || typeof a.craft !== 'object') a.craft = {};
    const c = a.craft;
    if (!c.learned || typeof c.learned !== 'object') c.learned = {};
    if (!c.uses || typeof c.uses !== 'object') c.uses = {};
    if (!Array.isArray(c.book)) c.book = [];
    c.runesToday = clampInt(c.runesToday, 0, 99, 0);
    if (!a.school || typeof a.school !== 'object') a.school = {};
    if (!Array.isArray(a.school.done)) a.school.done = [];
    if (!a.school.companion || typeof a.school.companion !== 'object') a.school.companion = {};
    if (!Array.isArray(a.research)) a.research = [];
    a.research = a.research.filter(p => p && typeof p === 'object' && RESEARCH_KINDS[p.kind]);
    a.research.forEach(p => { if (p.kind === 'spell' && !p.source) p.source = p.isNew === false ? 'book' : 'new'; });
    if (!a.library || typeof a.library !== 'object') a.library = { own: false, value: 0 };
    if (!Array.isArray(a.library.books)) a.library.books = [];
    if (!a.mentor || typeof a.mentor !== 'object') a.mentor = {};
    if (!Array.isArray(a.mentor.spells)) a.mentor.spells = [];
    if (!a.radiance || typeof a.radiance !== 'object') a.radiance = {};
    if (!Array.isArray(a.radiance.rotted)) a.radiance.rotted = [];
    a.radiance.rads = clampInt(a.radiance.rads, 0, 999, 0);
    return a;
}

// The level the arcane abilities work from (a Paladin-style sub-class level does not count).
export function arcaneProfile(character = currentCharacter) {
    if (!character || typeof getCasterProfiles !== 'function') return null;
    try { return getCasterProfiles(character).find(p => p.type === 'arcane' && !p.spellList) || null; } catch (e) { return null; }
}

export function isArcaneCharacter(character = currentCharacter) {
    return Boolean(arcaneProfile(character));
}

export function arcaneLevel() {
    if (warriorClass(currentCharacter) && !warriorProgress(currentCharacter).level) return 0;
    const p = arcaneProfile();
    return p ? Math.max(1, Number(p.effectiveLevel) || Number(currentCharacter.level) || 1) : (Number(currentCharacter?.level) || 1);
}

// Arcane Warriors (Mystara Extra Rules Compendium) are fighters taught by a mentor under a pact:
// no Great School, no secret orders, no Radiance; research only from 9th level as a magic-user.
export function isArcaneWarrior(character = currentCharacter) {
    return warriorClass(character);
}

export function arcIntScore() {
    return currentCharacter ? getEffectiveScore(currentCharacter, 'intelligence') : 10;
}

export const fmtDc = n => `${Math.round(Number(n) || 0).toLocaleString('en-US')} gp`;

export const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'}`;

export function currentCraft() {
    const a = arcanaState();
    return a && a.craft.order ? SECRET_CRAFTS[a.craft.order] || null : null;
}

export function craftCircleComplete(craft, learned, circle) {
    const abs = craft.abilities.filter(x => x.circle === circle);
    return abs.length > 0 && abs.every(x => learned[x.id]);
}

export function craftCircleReached(craft, learned) {
    let n = 0;
    for (let c = 1; c <= 5; c++) { if (craftCircleComplete(craft, learned, c)) n = c; else break; }
    return n;
}

// The learned ability whose mastery XP is still owed (at most one: no new cycle until it is paid).
export function craftPendingMastery(craft, learned) {
    return craft.abilities.find(x => learned[x.id] && (Number(learned[x.id].xpEarned) || 0) < CRAFT_CIRCLES[x.circle].xp) || null;
}

export function craftSuccess(ability) {
    const a = arcanaState();
    const craft = currentCraft();
    const circle = CRAFT_CIRCLES[ability.circle];
    let pct = circle.base + arcaneLevel();
    const notes = [];
    const rec = a.craft.learned[ability.id];
    if (rec && (Number(rec.xpEarned) || 0) < circle.xp) { pct = Math.floor(pct / 2); notes.push('halved until mastery XP is earned'); }
    if (craft && craft === SECRET_CRAFTS.alchemy && /^Field/.test(a.craft.detail || '')) { pct = Math.floor(pct / 2); notes.push('halved in a field laboratory'); }
    return { pct: Math.max(1, Math.min(99, pct)), notes };
}

export function meditationBonus(level = arcaneLevel()) {
    return Math.min(8, Math.max(1, Math.ceil(level / 5)));
}

export function schoolHasCourse(id) {
    const a = arcanaState();
    return Boolean(a && a.school.done.some(x => x.id === id));
}

export const RESEARCH_KINDS = { spell: 'Spell', item: 'Magic item', weapon: 'Weapon enchantment', armour: 'Armour enchantment' };

// The library's worth: the listed books (studied ones at their true value, the others at what
// you believe they are worth) plus everything else in it (the value field, which also
// receives 10% of each discovery's cost).
export function bookValue(b) { return Math.max(0, Number(b.studied && b.trueValue !== '' && b.trueValue != null ? b.trueValue : b.value) || 0); }

export function libraryBooksValue(lib) { return ((lib && lib.books) || []).reduce((s, b) => s + bookValue(b), 0); }

export function libraryTotal(lib = arcanaState()?.library) { return lib ? (Number(lib.value) || 0) + libraryBooksValue(lib) : 0; }

export function bookStudyDays(b) { return Math.max(1, Math.ceil((Number(b.trueValue) || Number(b.value) || 0) / 100)); }

export function libraryMinimum(spellLevel) {
    return 4000 + 2000 * Math.max(0, spellLevel - 1);
}

export function libraryBonus(spellLevel) {
    const a = arcanaState();
    if (!a.library.own) return 0;
    const over = libraryTotal(a.library) - libraryMinimum(spellLevel);
    return over > 0 ? Math.min(Number(campaignRule('library') || 10), Math.floor(over / 2000)) : 0;
}

// GAZ3 common spell baseline. Mentor lessons have no research project modifiers.
export function arcaneSpellChance(tier, {int=arcIntScore(), level=arcaneLevel(), isNew=false, bonus=0, radiance=false}={}) {
    const pct=(int+level)*2-(isNew ? 5 : 3)*tier+bonus;
    return Math.max(0,Math.min(94,radiance ? Math.floor(pct/2) : pct));
}

export function researchCalc(p) {
    const a = arcanaState();
    const level = arcaneLevel();
    const medit = (p.meditated && schoolHasCourse('meditation')) ? meditationBonus(level) : 0;
    const int = arcIntScore() + medit;
    const material = (RESEARCH_MATERIALS[clampInt(p.material, 0, RESEARCH_MATERIALS.length - 1, 3)] || {}).mod || 0;
    const interrupts = clampInt(p.interruptions, 0, 99, 0);
    const warnings = [];
    // Rules Cyclopedia: each earlier failed attempt at the same spell gives +5% (cumulative).
    const failBonus = p.kind === 'spell' ? 5 * clampInt(p.failures, 0, 99, 0) : 0;
    const chanceFor = (spellLevel, isNew, radiance) => {
        return arcaneSpellChance(spellLevel,{int,level,isNew,radiance,
            bonus:libraryBonus(spellLevel)+material-5*interrupts+failBonus});
    };
    let cost = 0; const chances = [];
    if (p.forge) {
        cost = p.forge.cost;
        for (const check of p.forge.checks) {
            chances.push({ label: check.label, pct: chanceFor(check.level, !check.base && !p.madeBefore, false) });
        }
        if (level < 9) warnings.push('Enchanting requires caster level 9.');
    } else if (p.kind === 'spell') {
        const L = clampInt(p.level, 1, 9, 1);
        cost = 1000 * L * (p.radiance ? 2 : 1);
        chances.push({ label: `${p.isNew ? 'New' : 'Common'} ${ordinal(L)}-level spell${p.radiance ? ' (Radiance)' : ''}${failBonus ? ` (+${failBonus}% for earlier failures)` : ''}`, pct: chanceFor(L, p.isNew, p.radiance) });
        if (a.library.own && libraryTotal(a.library) < libraryMinimum(L)) warnings.push(`Your library must be worth ${fmtDc(libraryMinimum(L))} for ${ordinal(L)}-level research.`);
    } else if (p.kind === 'item') {
        const levels = String(p.effects || '').split(/[,;\s]+/).map(Number).filter(n => n >= 1 && n <= 9);
        const total = levels.reduce((s, n) => s + n, 0);
        const cut = (RESEARCH_TIME_LIMITS[clampInt(p.timeLimit, 0, 4, 0)] || {}).cut || 0;
        const restr = clampInt(p.restrictions, 0, 9, 0);
        const initial = Math.round(total * 1000 * (1 - cut / 100) * (1 - restr / 10));
        const extra = p.permanent ? initial * 0.1 * 50 : initial * 0.1 * clampInt(p.charges, 0, 999, 0);
        cost = initial + extra;
        levels.forEach((L, i) => chances.push({ label: `Effect ${i + 1} (${ordinal(L)} level)`, pct: chanceFor(L, !p.madeBefore, false) }));
        if (!levels.length) warnings.push('List the spell level of each effect, e.g. "3" or "4, 4".');
        if (level < 9) warnings.push('Magic items can only be made from 9th level.');
        p._initial = initial;
    } else {
        const price = Math.max(0, Number(p.price) || 0), enc = Math.max(0, Number(p.enc) || 0);
        const plus = clampInt(p.plus, 1, 5, 1);
        const f = enchantFigures(p);
        const raw = f.raw;
        const initial = Math.max(p.kind === 'weapon' ? 100 : 3000, Math.ceil(raw / 10) * 10);
        cost = initial * plus;
        p._formula = `${f.text} = ${Math.round(raw).toLocaleString('en-US')} gp${initial !== Math.round(raw) ? ` → ${initial.toLocaleString('en-US')} gp${raw < (p.kind === 'weapon' ? 100 : 3000) ? ' (the minimum)' : ' (rounded up)'}` : ''} per +1`;
        chances.push({ label: `+${plus} (as a common ${ordinal(plus)}-level spell)`, pct: chanceFor(plus, false, false) });
        if (level < 9) warnings.push('Enchanting can only be done from 9th level.');
        p._initial = initial;
    }
    // GAZ3 p. 64: a week of initial research (nothing spent), then a day per 1,000 gp spent.
    let days = p.forge?.days || 7 + Math.ceil(cost / 1000);
    let firstWeek = Math.min(7, days - 1);
    // Transcription is a separate activity after discovery. It never doubles the research bill.
    // GAZ3 p. 60 wizard XP: spells 1,000 XP per spell level (x1.5 new, x1 common; nothing for a
    // failed attempt); enchanting 1 XP per gp spent (all on success, 1/10 on failure).
    const spent = (Number(p.gold) || 0) > 0 ? Number(p.gold) : cost;
    let xpSuccess, xpFail;
    if (p.kind === 'spell') { const L = clampInt(p.level, 1, 9, 1); xpSuccess = Math.round(1000 * L * (p.isNew ? 1.5 : 1)); xpFail = 0; }
    else { xpSuccess = Math.round(spent); xpFail = Math.round(spent / 10); }
    return { cost, days, firstWeek, chances, warnings, medit, xpSuccess, xpFail, spentForXp: spent };
}

// The spells you can research from the rules: magic-user spells (and the Radiance's, once shown).
export function researchableSpells() {
    const types = ['arcane'];
    if (arcanaShows('radiance')) types.push('radiance');
    return Object.values(GlobalSpellsDatabase || {}).filter(s => types.includes(s.casterType))
        .sort((x, y) => (x.level - y.level) || x.name.localeCompare(y.name));
}

// Days of work and the gold they cost: the first week is initial research (GAZ3 p. 64),
// then 1,000 gp for each further day.
export function researchGoldFor(p, days) {
    const c = researchCalc(p);
    const due = 1000 * Math.max(0, days - c.firstWeek);
    return Math.round(days >= c.days ? c.cost : Math.min(due, c.cost));
}

/** @returns {{ id: string, name: string, price: number, enc: number, armour?: any }[]} */
export function researchBaseList(kind) {
    if (kind === 'weapon') return Object.values(window.GlobalWeaponsDatabase || {}).filter(w => !/^(unarmed|rock)/.test(w.id))
        .map(w => ({ id: w.id, name: w.name, price: typeof parseCostGp === 'function' ? parseCostGp(w.cost) : Number(w.cost) || 0, enc: typeof weaponWeight === 'function' ? weaponWeight(w) : Number(w.weight) || 0 }))
        .sort((x, y) => x.name.localeCompare(y.name));
    if (kind === 'armour') return (typeof DD_ARMOUR !== 'undefined' ? DD_ARMOUR : []).map(a => ({ id: a.id, name: a.name, price: Number(a.cost) || 0, enc: Number(a.weight) || 0, armour: a }));
    return [];
}

// ---- Enchanting prices -------------------------------------------------------------------------
// GAZ3 p. 65: a weapon costs price × encumbrance × 5 per +1, armour price × encumbrance ÷ 3.
// The table's house rule (Vladar, "Mystara: revising weapons and armor enchantment rules",
// vladar.bearblog.dev) prices by what the item does instead, per +1:
//   melee weapon   (price + enc. + min. damage + max. damage) × 40
//   missile weapon (price + enc. + min. damage + max. damage + long range) × 20
//   armour         (price + enc.) × (9 − base AC) × 3, shields counting as AC 0
// Both keep the minimums (100 gp for weapons, 3,000 gp for armour), round up to 10 gp, and treat
// a dagger as a short sword (GAZ3).
export const ENCHANT_RULES = { revised: 'House rule', gaz3: 'GAZ3' };

export function enchantRule() {
    const a = arcanaState();
    return a && a.enchantRule === 'gaz3' ? 'gaz3' : 'revised';
}

// "1d8+1" -> { min: 2, max: 9 }; anything unreadable counts as 0.
export function damageRange(text) {
    const m = /^\s*(\d+)\s*d\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(String(text || ''));
    if (!m) { const n = Number(text); return Number.isFinite(n) && n > 0 ? { min: n, max: n } : { min: 0, max: 0 }; }
    const k = (m[3] === '-' ? -1 : 1) * (Number(m[4]) || 0);
    return { min: Number(m[1]) + k, max: Number(m[1]) * Number(m[2]) + k };
}

// What the weapons database says about a base weapon: its damage (two-handed for a bastard
// sword) and, for missile weapons, the long range.
export function weaponEnchantStats(w) {
    if (!w) return { damage: '', range: 0 };
    const b = (w.twoHandedArmed && w.twoHandedArmed.B) || (w.armed && w.armed.B) || {};
    const range = w.type === 'missile' ? Number(String(b.range || '').split('/').pop()) || 0 : 0;
    return { damage: b.damage && b.damage !== '-' ? String(b.damage) : '', range };
}

// The numbers a weapon or armour project is priced from, and the sum as text.
export function enchantFigures(p) {
    // Projects begun before these fields existed take them from their base item.
    if (p.kind === 'weapon' && (p.damage === undefined || p.range === undefined)) {
        const base = researchBase(p);
        const s = weaponEnchantStats(base ? window.GlobalWeaponsDatabase?.[base.id === 'dagger' ? 'sword_short' : base.id] : null);
        if (p.damage === undefined) p.damage = s.damage;
        if (p.range === undefined) p.range = s.range;
    }
    if (p.kind === 'armour' && p.ac === undefined) {
        const a = researchBase(p)?.armour;
        p.ac = a ? (a.isShield || a.baseAC === null || a.baseAC === undefined ? 0 : Number(a.baseAC)) : 0;
    }
    let price = Math.max(0, Number(p.price) || 0), enc = Math.max(0, Number(p.enc) || 0);
    const fmt = n => Number(n).toLocaleString('en-US');
    if ((p.rule || enchantRule()) === 'gaz3') {
        if (p.kind === 'weapon') return { raw: price * enc * 5, text: `${fmt(price)} gp × ${fmt(enc)} cn × 5` };
        return { raw: price * enc / 3, text: `${fmt(price)} gp × ${fmt(enc)} cn ÷ 3` };
    }
    if (p.kind === 'weapon') {
        const d = damageRange(p.damage);
        const range = Math.max(0, Number(p.range) || 0);
        if (range > 0) return { raw: (price + enc + d.min + d.max + range) * 20, text: `(${fmt(price)} + ${fmt(enc)} + ${d.min} + ${d.max} + ${fmt(range)}) × 20` };
        return { raw: (price + enc + d.min + d.max) * 40, text: `(${fmt(price)} + ${fmt(enc)} + ${d.min} + ${d.max}) × 40` };
    }
    const ac = Math.max(-5, Math.min(9, Number(p.ac) || 0));
    return { raw: (price + enc) * (9 - ac) * 3, text: `(${fmt(price)} + ${fmt(enc)}) × ${9 - ac} × 3` };
}

export function researchBase(p) { return p.baseId ? researchBaseList(p.kind).find(b => b.id === p.baseId) || null : null; }

export function researchItemName(p) {
    if (p.forge) return p.name;
    const base = researchBase(p);
    if (p.kind === 'weapon' || p.kind === 'armour') {
        const plus = clampInt(p.plus, 1, 5, 1);
        if (p.name) return /\+\d/.test(p.name) ? p.name : `${p.name} +${plus}`;
        return `${base ? base.name : RESEARCH_KINDS[p.kind]} +${plus}`;
    }
    return p.name || 'Magic item';
}

export const RADIANCE_SPELL_IDS = ['radiance_call', 'radiance_summon', 'radiance_retain', 'radiance_destiny', 'radiance_discharge', 'radiance_transcend'];

export function radianceRank() {
    const title = (currentCharacter?.dominion?.nobility?.title || '').toLowerCase();
    if (!title) return 0;
    const map = { baron: 1, viscount: 2, count: 3, marquis: 4, duke: 5, archduke: 6, prince: 7, king: 7, emperor: 7 };
    return map[title] || 0;
}

export function arcanaShows(key) {
    const a = arcanaState();
    const set = a.sections && typeof a.sections === 'object' ? a.sections[key] : undefined;
    if (typeof set === 'boolean') return set;
    if (key === 'school') return Boolean(a.school.status || a.school.done.length || a.school.current || a.craft.order);
    if (key === 'radiance') return Boolean(a.radiance.member || a.radiance.rads);
    return false;
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    arcanaState, arcaneProfile, isArcaneCharacter, arcaneLevel, isArcaneWarrior, arcIntScore,
    currentCraft, craftCircleComplete, craftCircleReached, craftPendingMastery, craftSuccess,
    meditationBonus, schoolHasCourse, bookValue, libraryBooksValue, libraryTotal, bookStudyDays,
    libraryMinimum, libraryBonus, researchCalc, researchableSpells, researchGoldFor, researchBaseList,
    enchantRule, damageRange, weaponEnchantStats, enchantFigures, researchBase, researchItemName,
    radianceRank, arcanaShows
});
