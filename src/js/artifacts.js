// js/artifacts.js — artifacts: items made by Immortals, with powers of their own.
//
// Rules Cyclopedia, Chapter 16 (p. 249): each artifact is unique and designed by the DM; it works at
// 40th level. Its magnitude (minor, lesser, greater, major) sets how many powers it may have and of
// which types (attack, information and movement, transformation, defense), and how many handicaps and
// penalties come with it (Artifacts Table). A handicap is permanent and cannot be negated while the
// character has the artifact; it usually appears when a power is first used. A penalty is temporary
// and is offset by magic or time. Kept on the item (item.artifact), so the artifact goes wherever the
// item goes. Two extras for artifacts that need them: the Master Set's charges (power points that
// recharge by themselves; no power below 10), and powers costing what the DM says: a prepared spell
// of a given level, or so many uses a day (week, ...).
// What the sheet keeps for an artifact beyond its powers: penalties that cost hit points (a fixed
// number, or a share of the charges a power spent) on one power or on every power; ways to recharge
// other than time (feeding it, a sacrifice...), each a button; durations of powers, shown while in
// effect; and handicaps the sheet itself can hold to (no healing from potions and spells, no natural
// healing, cannot be taken off, what taking it off does).
// A power can also change the character's ability scores when it is used (a drain until the next full
// moon, for so many days, ...); those changes go on the sheet (js/paperdoll.js getEffectiveScore) and
// end by themselves as the calendar moves (js/calendar.js calls artifactsTimePassed).

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, safeSetVal, sheetAlert, sheetConfirm, sheetToast } from './state.js';
import { updateCombatVitals } from './combat.js';
import { CAL, CAL_MONTHS, calendarState, calParts } from './calendar.js';
import { getCasterProfiles, getSpellsForProfile, magSpellsChanged, renderSpellbooks } from './magic.js';
import { PAPERDOLL_SLOTS, abilityEffectsFor, afterEquipChange } from './paperdoll.js';
import { invIsWithCharacter } from './inventory-rules.js';
import { inventoryLocationName, syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { patchHtml } from './morph.js';
import { closeAddItemModal } from './item-editor.js';

const artE = v => escapeHtml(String(v ?? ''));
export const ARTIFACT_CLASSES = [['minor', 'Minor'], ['lesser', 'Lesser'], ['greater', 'Greater'], ['major', 'Major']];
export const ART_COST_KINDS = [['free', 'Nothing'], ['always', 'Always on (nothing to use)'], ['pp', 'Charges (power points)'], ['spell', 'A prepared spell'], ['uses', 'Uses per day / week…']];
export const ART_PERIODS = [['turn', 'a turn'], ['hour', 'an hour'], ['day', 'a day'], ['week', 'a week'], ['month', 'a month']];
export const ART_ABILITIES = [['strength', 'STR'], ['intelligence', 'INT'], ['wisdom', 'WIS'], ['dexterity', 'DEX'], ['constitution', 'CON'], ['charisma', 'CHA']];
export const ART_POWER_TYPES = [['attack', 'Attack'], ['info', 'Information & movement'], ['transform', 'Transformation'], ['defense', 'Defense']];
// Rules Cyclopedia p. 249, Artifacts Table: the most powers, of each type, handicaps and penalties.
export const ART_LIMITS = {
    minor:   { powers: 8,  attack: 2, info: 1, transform: 2, defense: 3, handicap: 1, penalty: 1 },
    lesser:  { powers: 11, attack: 3, info: 2, transform: 2, defense: 4, handicap: 2, penalty: 3 },
    greater: { powers: 14, attack: 4, info: 3, transform: 3, defense: 4, handicap: 3, penalty: 5 },
    major:   { powers: 17, attack: 4, info: 4, transform: 4, defense: 5, handicap: 4, penalty: 8 },
};
export const ART_UNTIL = [['fullmoon', 'the next full moon'], ['newmoon', 'the next new moon'], ['turns', 'turns'], ['hours', 'hours'], ['days', 'days'], ['weeks', 'weeks'], ['manual', 'removed by hand']];
const ART_PERIOD_SECS = { turn: 600, hour: 3600, day: 86400, week: 7 * 86400, month: 28 * 86400 };
const artAbbr = key => (ART_ABILITIES.find(a => a[0] === key) || [key, key])[1];
const artNewId = p => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---- Data -------------------------------------------------------------------------------------------
export function blankArtifact() {
    return { cls: 'minor', usableBy: '', activation: '', always: '', pool: null, powers: [], anyUse: [], recharges: [],
        handicapFx: [], handicapStart: 'firstUse', handicapOn: false, handicaps: '', penalties: '',
        rules: { noMagicHeal: false, noNaturalHeal: false, noRemove: false }, rulesWhen: 'equipped', onRemove: '' };
}
export function blankPower() {
    return { id: artNewId('pw'), name: '', type: 'attack', text: '', cost: { kind: 'free', pp: 10, level: 1, uses: 1, per: 'day', used: 0 }, duration: { n: 0, unit: 'turns' }, onUse: [], onShort: [] };
}
export function blankEffect(until = 'fullmoon') { return { ability: 'intelligence', mode: 'add', amount: -1, until, n: 1 }; }
// The handicap's changes (artifacts saved before handicaps were counted had "passive" changes, on at once).
export function artHandicapFx(art) { return [...(art.handicapFx || []), ...(art.passive || []).map(x => ({ ...x, mode: x.mode || 'add' }))]; }
export function artHandicapActive(art) { return art.handicapStart === 'now' || Boolean(art.handicapOn) || ((art.passive || []).length > 0 && !(art.handicapFx || []).length); }
const artFxWord = (e, times = 1) => (e.ability === 'hp'
    ? (e.mode === 'share' ? `loses 1 hp for every ${Math.max(1, Number(e.amount) || 1)} charges spent` : `loses ${Math.abs(Number(e.amount) || 0) * times} hp`)
    : e.mode === 'set' ? `${artAbbr(e.ability)} becomes ${Number(e.amount)}` : `${artAbbr(e.ability)} ${Number(e.amount) * times > 0 ? '+' : '−'}${Math.abs(Number(e.amount) * times)}`);
const artFxReal = e => Boolean(Number(e.amount) || e.mode === 'set');
// Hit points: lost at once (a penalty) or won back (a way to recharge). Returns the change made.
function artChangeHp(delta) {
    const ch = window.currentCharacter;
    if (!ch || !delta) return 0;
    if (!ch.hitPoints) ch.hitPoints = /** @type {any} */ ({});
    const field = /** @type {HTMLInputElement|null} */ (document.getElementById('hp-current'));
    const max = Number(/** @type {HTMLInputElement|null} */ (document.getElementById('hp-max'))?.value) || Number(ch.hitPoints.maximum) || 0;
    const cur = Number(field ? field.value : ch.hitPoints.current) || 0;
    const next = delta > 0 ? Math.max(cur, Math.min(max || cur + delta, cur + delta)) : cur + delta;
    ch.hitPoints.current = next;
    safeSetVal('hp-current', next);
    try { updateCombatVitals(); } catch (e) { console.error(e); }
    return next - cur;
}

// Every artifact the character owns: equipped (paperdoll) and in the inventory, wherever it is kept.
export function characterArtifacts(ch = window.currentCharacter) {
    if (!ch) return [];
    const out = [];
    const pd = ch.paperdoll || {};
    PAPERDOLL_SLOTS.forEach(slot => { const it = pd[slot]; if (it && it.artifact) out.push({ item: it, where: 'equipped', withYou: true }); });
    (Array.isArray(ch.inventory) ? ch.inventory : []).forEach(it => {
        if (it && it.artifact) out.push({ item: it, where: inventoryLocationName(it), withYou: invIsWithCharacter(it, ch) });
    });
    out.forEach(a => { if (!a.item.artifact.id) a.item.artifact.id = artNewId('art'); });
    return out;
}
function artFind(id) { return characterArtifacts().find(a => a.item.artifact.id === id) || null; }
// Handicaps the sheet holds to, while the artifact is worn or held (or, if so set, while carried).
function artRuleOn(a, rule) {
    const art = a.item.artifact;
    if (!art.rules || !art.rules[rule]) return false;
    return art.rulesWhen === 'with' ? a.withYou : a.where === 'equipped';
}
export function artifactsBlocking(rule, ch = window.currentCharacter) { return characterArtifacts(ch).filter(a => artRuleOn(a, rule)).map(a => a.item.name || 'an artifact'); }
// Taking an artifact off (js/paperdoll.js unequipSlot): it may be one that cannot be removed, or
// taking it off may do something; the player says whether it still comes off.
export async function artifactTakeOffOk(item) {
    const art = item && item.artifact;
    if (!art) return true;
    const stuck = art.rules && art.rules.noRemove;
    if (!stuck && !art.onRemove) return true;
    return sheetConfirm(`${stuck ? `${item.name || 'This artifact'} cannot be taken off (its handicap).` : `Taking off ${item.name || 'this artifact'}:`}${art.onRemove ? `\n\n${art.onRemove}` : ''}\n\nTake it off anyway (the DM allows it, or it is forced)?`, 'Take it off');
}
export function effectsList(ch = window.currentCharacter) {
    if (!ch) return [];
    if (!Array.isArray(ch.artifactEffects)) ch.artifactEffects = [];
    return ch.artifactEffects;
}

// What the artifacts do to an ability score now (js/paperdoll.js abilityEffectsFor): the penalties
// left by powers used, and the handicaps of each artifact the character has (wherever it is kept: a
// handicap cannot be negated while the character has the artifact), once they have begun.
export function artifactAbilityEffects(ch, key) {
    if (!ch) return [];
    const out = [];
    effectsList(ch).filter(e => e.ability === key && (Number(e.amount) || e.mode === 'set')).forEach(e => out.push({ ability: key, mode: e.mode === 'set' ? 'set' : 'add', value: Number(e.amount), name: `${e.source}${e.power ? ` (${e.power})` : ''}`, how: 'artifact' }));
    characterArtifacts(ch).forEach(a => {
        const art = a.item.artifact;
        if (!artHandicapActive(art)) return;
        artHandicapFx(art).filter(x => x.ability === key && (Number(x.amount) || x.mode === 'set'))
            .forEach(x => out.push({ ability: key, mode: x.mode === 'set' ? 'set' : 'add', value: Number(x.amount), name: `${a.item.name || 'Artifact'} (handicap)`, how: 'artifact' }));
    });
    return out;
}

// ---- Time --------------------------------------------------------------------------------------------
const artDayText = t => { const p = calParts(t); return `${p.day} ${CAL_MONTHS[p.month]}`; };
// When an effect begun now ends: a calendar time (whole days) or a number of seconds left.
export function effectEnd(def, now) {
    const p = calParts(now);
    const n = Math.max(1, Number(def.n) || 1);
    switch (def.until) {
        case 'fullmoon': { const t = ((p.monthAbs + (p.day < 15 ? 0 : 1)) * 28 + 14) * CAL.DAY; return { until: t, secsLeft: null, text: `until the full moon, ${artDayText(t)}` }; }
        case 'newmoon': { const t = (p.monthAbs + 1) * 28 * CAL.DAY; return { until: t, secsLeft: null, text: `until the new moon, ${artDayText(t)}` }; }
        case 'days': return { until: now + n * CAL.DAY, secsLeft: null, text: `for ${n} day${n > 1 ? 's' : ''}, until ${artDayText(now + n * CAL.DAY)}` };
        case 'weeks': return { until: now + n * CAL.WEEK, secsLeft: null, text: `for ${n} week${n > 1 ? 's' : ''}, until ${artDayText(now + n * CAL.WEEK)}` };
        case 'hours': return { until: null, secsLeft: n * 3600, text: `for ${n} hour${n > 1 ? 's' : ''}` };
        case 'turns': return { until: null, secsLeft: n * 600, text: `for ${n} turn${n > 1 ? 's' : ''}` };
        default: return { until: null, secsLeft: null, text: 'until removed' };
    }
}
export function untilLabel(def) {
    const u = ART_UNTIL.find(x => x[0] === def.until);
    return ['turns', 'hours', 'days', 'weeks'].includes(def.until) ? `${Math.max(1, Number(def.n) || 1)} ${u ? u[1] : def.until}` : (u ? u[1] : '');
}

// Called by the calendar when time passes (js/calendar.js). Charges come back, uses refill and
// changes whose time is up end. Returns lines for the time log.
export function artifactsTimePassed(before, after, secs) {
    const ch = window.currentCharacter;
    if (!ch) return [];
    const notes = [];
    const s = Math.max(0, Number(secs) || 0);
    const days = after.dayAbs - before.dayAbs;
    characterArtifacts(ch).forEach(({ item }) => {
        const art = item.artifact;
        const pool = art.pool;
        if (pool && Number(pool.recharge) > 0) {
            const per = ART_PERIOD_SECS[pool.per] || ART_PERIOD_SECS.day;
            pool.carry = (Number(pool.carry) || 0) + s;
            const k = Math.floor(pool.carry / per);
            pool.carry -= k * per;
            const was = Number(pool.current) || 0, max = Number(pool.max) || 0;
            if (k > 0 && was < max) {
                pool.current = Math.min(max, was + k * Number(pool.recharge));
                notes.push(`${item.name || 'artifact'}: ${pool.current} of ${max} charges`);
            }
        }
        (art.powers || []).forEach(pw => {
            const c = pw.cost || {};
            if (c.kind !== 'uses' || !(Number(c.used) > 0)) return;
            const refill = c.per === 'turn' ? s >= 600 : c.per === 'hour' ? s >= 3600 || days > 0
                : c.per === 'day' ? days > 0 : c.per === 'week' ? Math.floor(after.dayAbs / 7) !== Math.floor(before.dayAbs / 7)
                : c.per === 'month' ? after.monthAbs !== before.monthAbs : false;
            if (refill) c.used = 0;
        });
    });
    const now = calendarState(ch).t;
    artExpireEffects(s, now);
    // Everything that ended at this new time, also what a redraw during the same step already ended.
    const ended = artEnded.filter(x => x.t === now).map(x => x.text);
    artEnded.length = 0;
    if (ended.length) notes.push(`${ended.join(', ')} ended`);
    renderArtifacts();
    return notes;
}
// Ends the changes whose time is up (secs: time just passed, for those counted in turns or hours).
const artEnded = [];
function artExpireEffects(secs, now) {
    const list = effectsList();
    const ended = [];
    for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        if (e.secsLeft !== null && e.secsLeft !== undefined) e.secsLeft = Number(e.secsLeft) - (Number(secs) || 0);
        const over = (e.until !== null && e.until !== undefined && now >= Number(e.until)) || (e.secsLeft !== null && e.secsLeft !== undefined && e.secsLeft <= 0);
        if (over) { ended.push(e.kind === 'power' ? `${e.power} (${e.source})` : `${artFxWord(e)} (${e.source})`); list.splice(i, 1); }
    }
    if (ended.length) { ended.forEach(text => artEnded.push({ text, t: now })); try { afterEquipChange(); } catch (e) { console.error(e); } }
    return ended;
}

// ---- Spells paid to a power ------------------------------------------------------------------------
// Prepared spells not yet cast today, over all the character's spellbooks.
export function spellsReady(ch = window.currentCharacter) {
    if (!ch) return [];
    const profiles = getCasterProfiles(ch).filter(p => p.type && Array.isArray(p.slots) && p.slots.length && Number(p.effectiveLevel) > 0 && !p.notReadyNote);
    const book = ch.spellbook || {};
    const prep = book.preparedSpells || {}, cast = book.castSpells || {};
    const seen = new Set(), out = [];
    profiles.forEach(p => getSpellsForProfile(p, book, ch.deity).forEach(s => {
        if (seen.has(s.id) || s.level > p.slots.length) return;
        seen.add(s.id);
        const n = Number(prep[s.id]) || 0, left = n - Math.min(Number(cast[s.id]) || 0, n);
        if (left > 0) out.push({ id: s.id, name: s.name, level: s.level, left });
    }));
    return out;
}
// The spell a power of level L takes: one of that level if any is left, otherwise the highest lower
// one, and how many levels short that leaves (0: paid in full).
export function spellFor(level, ch = window.currentCharacter) {
    const ready = spellsReady(ch);
    const L = Math.max(1, Number(level) || 1);
    const exact = ready.filter(s => s.level === L).sort((a, b) => a.name.localeCompare(b.name))[0];
    if (exact) return { spell: exact, short: 0 };
    const lower = ready.filter(s => s.level < L).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))[0];
    return lower ? { spell: lower, short: L - lower.level } : { spell: null, short: L };
}

// ---- Using a power -----------------------------------------------------------------------------------
export function costText(c) {
    if (!c || c.kind === 'free') return 'no cost';
    if (c.kind === 'always') return 'always on';
    if (c.kind === 'pp') return `${Number(c.pp) || 0} charges`;
    if (c.kind === 'spell') return `a level ${Math.max(1, Number(c.level) || 1)} spell`;
    if (c.kind === 'uses') { const per = ART_PERIODS.find(p => p[0] === c.per); return `${Math.max(1, Number(c.uses) || 1)} ${per ? per[1] : 'a day'}`; }
    return '';
}
// Why a power cannot be used now ('' when it can).
export function cannotUse(a, pw) {
    if (!a.withYou) return `${a.item.name || 'The artifact'} is not with you (${a.where}).`;
    const c = pw.cost || {};
    const pool = a.item.artifact.pool;
    if (c.kind === 'pp') {
        if (!pool) return 'This artifact has no charges set (Edit: Charges).';
        const cur = Number(pool.current) || 0;
        if (pool.floor10 !== false && cur < 10) return `Below 10 charges no power works until it recharges (${cur} left).`;
        if (cur < (Number(c.pp) || 0)) return `Not enough charges: ${cur} left, ${Number(c.pp) || 0} needed.`;
    }
    if (c.kind === 'uses' && (Number(c.used) || 0) >= Math.max(1, Number(c.uses) || 1)) return 'No uses left: they come back as time passes.';
    return '';
}
const artForUntil = e => {
    const n = Math.max(1, Number(e.n) || 1);
    const unit = { turns: 'turn', hours: 'hour', days: 'day', weeks: 'week' }[e.until];
    return unit ? `for ${n} ${unit}${n > 1 ? 's' : ''}` : `until ${untilLabel(e)}`;
};
const artEffectsText = (list, times = 1) => list.filter(artFxReal).map(e => (e.ability === 'hp' ? artFxWord(e, times) : `${artFxWord(e, times)} ${artForUntil(e)}`)).join(', ');
const ART_DUR_UNITS = [['rounds', 'rounds'], ['turns', 'turns'], ['hours', 'hours'], ['days', 'days']];
const artDurText = d => (d && Number(d.n) > 0 ? `lasts ${Number(d.n)} ${(ART_DUR_UNITS.find(u => u[0] === d.unit) || ['', 'turns'])[1].replace(/s$/, Number(d.n) > 1 ? 's' : '')}` : '');

export async function useArtifactPower(artId, powerId) {
    const ch = window.currentCharacter;
    const a = artFind(artId);
    if (!ch || !a) return;
    const art = a.item.artifact;
    const pw = (art.powers || []).find(p => p.id === powerId);
    if (!pw) return;
    const why = cannotUse(a, pw);
    if (why) { sheetAlert(why); return; }
    const c = pw.cost || {};
    if (c.kind === 'always') return;
    let pay = null;
    if (c.kind === 'spell') {
        pay = spellFor(c.level, ch);
        if (pay.short > 0) {
            const fx = (pw.onShort || []).filter(e => Number(e.amount));
            const what = pay.spell ? `The highest spell you have left is level ${pay.spell.level} (${pay.spell.name}): ${pay.short} level${pay.short > 1 ? 's' : ''} short.` : `You have no prepared spell left: ${pay.short} level${pay.short > 1 ? 's' : ''} short.`;
            const ok = await sheetConfirm(`${pw.name || 'This power'} takes a level ${Math.max(1, Number(c.level) || 1)} spell. ${what}${fx.length ? `\n\nUsing it anyway: ${artEffectsText(fx, pay.short)}.` : ''}\n\nUse it?`, 'Use it');
            if (!ok) return;
        }
    }
    // Pay.
    const paid = [];
    if (c.kind === 'pp' && art.pool) { art.pool.current = Math.max(0, (Number(art.pool.current) || 0) - (Number(c.pp) || 0)); paid.push(`${Number(c.pp) || 0} charges (${art.pool.current} left)`); }
    if (c.kind === 'uses') { c.used = (Number(c.used) || 0) + 1; paid.push(`use ${c.used} of ${Math.max(1, Number(c.uses) || 1)}`); }
    if (pay && pay.spell) {
        const book = ch.spellbook || (ch.spellbook = /** @type {any} */ ({}));
        if (!book.castSpells) book.castSpells = {};
        book.castSpells[pay.spell.id] = (Number(book.castSpells[pay.spell.id]) || 0) + 1;
        paid.push(`${pay.spell.name} (level ${pay.spell.level})`);
        try { renderSpellbooks(); magSpellsChanged(); } catch (e) { console.error(e); }
    }
    // Effects.
    const now = calendarState(ch).t;
    const added = [];
    const spent = c.kind === 'pp' ? (Number(c.pp) || 0) : 0;
    const addFx = (def, times) => {
        if (def.ability === 'hp') {
            const lose = def.mode === 'share' ? Math.floor(spent / Math.max(1, Number(def.amount) || 1)) : Math.abs(Number(def.amount) || 0) * times;
            if (lose > 0) { artChangeHp(-lose); added.push(`loses ${lose} hp`); }
            return;
        }
        const set = def.mode === 'set';
        const amount = set ? Number(def.amount) : Number(def.amount) * times;
        if (!amount && !set) return;
        const end = effectEnd(def, now);
        const fx = { id: artNewId('fx'), ability: def.ability, mode: set ? 'set' : 'add', amount, source: a.item.name || 'Artifact', power: pw.name || '', artId, until: end.until, secsLeft: end.secsLeft, untilText: end.text };
        effectsList(ch).push(fx);
        added.push(`${artFxWord(fx)} ${end.text}`);
    };
    (pw.onUse || []).forEach(d => addFx(d, 1));
    (art.anyUse || []).forEach(d => addFx(d, 1));
    if (pay && pay.short > 0) (pw.onShort || []).forEach(d => addFx(d, pay.short));
    // A power with a duration is shown as in effect until its time is up.
    const dur = pw.duration;
    if (dur && Number(dur.n) > 0) {
        const n = Number(dur.n);
        const end = dur.unit === 'rounds' ? { until: null, secsLeft: n * 10, text: `for ${n} round${n > 1 ? 's' : ''}` } : effectEnd({ until: dur.unit === 'days' ? 'days' : dur.unit === 'hours' ? 'hours' : 'turns', n }, now);
        effectsList(ch).push({ id: artNewId('fx'), kind: 'power', power: pw.name || 'Power', source: a.item.name || 'Artifact', artId, until: end.until, secsLeft: end.secsLeft, untilText: end.text });
    }
    // The handicap usually appears when a power is first used (Rules Cyclopedia p. 249).
    const hfx = artHandicapFx(art).filter(x => Number(x.amount) || x.mode === 'set');
    if (!artHandicapActive(art) && art.handicapStart !== 'now' && (hfx.length || art.handicaps)) {
        art.handicapOn = true;
        added.push(`handicap begins${hfx.length ? `: ${hfx.map(x => artFxWord(x)).join(', ')}` : ''}${art.handicaps ? ` (${art.handicaps})` : ''}`);
    }
    if (added.length) { try { afterEquipChange(); } catch (e) { console.error(e); } }
    // A score brought to 0 or below (the Mask of Bachraeus kills its wearer at Strength 0).
    const zero = ART_ABILITIES.filter(([k]) => {
        const base = Number(ch.abilities?.[k]?.score) || 10;
        const fx = abilityEffectsFor(ch, k);
        const sets = fx.filter(f => f.mode === 'set').map(f => f.value);
        return (sets.length ? Math.max(...sets) : base) + fx.filter(f => f.mode === 'add').reduce((s, f) => s + f.value, 0) <= 0;
    }).map(([, l]) => l);
    const line = `${a.item.name || 'Artifact'}: ${pw.name || 'a power'}${paid.length ? ` (${paid.join(', ')})` : ''}${added.length ? `. ${added.join('; ')}` : ''}.`;
    try { addChronicleEntry('artifact', line); } catch (e) { console.error(e); }
    sheetToast(line, { ms: 7000 });
    renderArtifacts();
    debouncedSave();
    if (zero.length) sheetAlert(`${zero.join(' and ')} ${zero.length > 1 ? 'are' : 'is'} now at 0 or below. Some artifacts kill their user at 0 (the Mask of Bachraeus at Strength 0): check this one's rules with the DM.`);
    else if ((Number(ch.hitPoints?.current) || 0) <= 0 && added.some(x => /hp$/.test(x))) sheetAlert(`${a.item.name || 'The artifact'} has taken the last of your hit points (${Number(ch.hitPoints.current) || 0}).`);
}

export function stepArtifactCharges(artId, delta) {
    const a = artFind(artId);
    if (!a || !a.item.artifact.pool) return;
    const p = a.item.artifact.pool;
    p.current = Math.max(0, Math.min(Number(p.max) || 0, (Number(p.current) || 0) + delta));
    renderArtifacts();
    debouncedSave();
}
// A way to recharge other than time (feeding the artifact, a sacrifice...): charges back, and hit
// points for the user if it gives them.
export function artifactRecharge(artId, rid) {
    const a = artFind(artId);
    const r = a && (a.item.artifact.recharges || []).find(x => x.id === rid);
    if (!a || !r) return;
    const art = a.item.artifact;
    const bits = [];
    if (art.pool && Number(r.pp)) {
        const was = Number(art.pool.current) || 0;
        art.pool.current = Math.min(Number(art.pool.max) || 0, was + Number(r.pp));
        bits.push(`+${art.pool.current - was} charges (${art.pool.current} of ${Number(art.pool.max) || 0})`);
    }
    if (Number(r.hp)) { const got = artChangeHp(Number(r.hp)); bits.push(`${got >= 0 ? '+' : ''}${got} hp`); }
    const line = `${a.item.name || 'Artifact'}: ${r.name || 'recharged'}${bits.length ? ` (${bits.join(', ')})` : ''}.`;
    try { addChronicleEntry('artifact', line); } catch (e) { console.error(e); }
    sheetToast(line, { ms: 6000 });
    renderArtifacts();
    debouncedSave();
}
export function toggleArtifactUse(artId, powerId, i) {
    const a = artFind(artId);
    const pw = a && (a.item.artifact.powers || []).find(p => p.id === powerId);
    if (!pw) return;
    const used = Number(pw.cost.used) || 0;
    pw.cost.used = i < used ? i : i + 1;
    renderArtifacts();
    debouncedSave();
}
export function endArtifactEffect(id) {
    const list = effectsList();
    const i = list.findIndex(e => e.id === id);
    if (i < 0) return;
    list.splice(i, 1);
    try { afterEquipChange(); } catch (e) { console.error(e); }
    renderArtifacts();
    debouncedSave();
}

// ---- The card (Class Abilities) and the "at the table" part -------------------------------------------
function artPoolHtml(a, compact) {
    const p = a.item.artifact.pool;
    if (!p) return '';
    const id = a.item.artifact.id;
    const cur = Number(p.current) || 0, max = Number(p.max) || 0;
    const per = ART_PERIODS.find(x => x[0] === p.per);
    return `<div class="art-pool">
        <span class="eyebrow">Charges</span>
        <span class="tv-step"><button type="button" class="icon-btn" data-on-click="stepArtifactCharges('${jsStr(id)}', -1)" aria-label="One charge less">−</button><strong>${cur}</strong><button type="button" class="icon-btn" data-on-click="stepArtifactCharges('${jsStr(id)}', 1)" aria-label="One charge more">+</button></span>
        <span class="art-pool-of">of ${max}${Number(p.recharge) > 0 ? ` · +${Number(p.recharge)} ${per ? per[1] : 'a day'}` : ''}${!compact && p.floor10 !== false ? ' · nothing works below 10' : ''}</span>
        <div class="xp-bar art-bar" aria-hidden="true"><div class="xp-bar-fill" style="width: ${max ? Math.round(100 * cur / max) : 0}%;"></div></div>
        ${artRechargeButtons(a)}
    </div>`;
}
function artRechargeButtons(a) {
    const list = (a.item.artifact.recharges || []).filter(r => r.name || Number(r.pp) || Number(r.hp));
    if (!list.length) return '';
    return `<div class="art-recharges">${list.map(r => `<button type="button" class="btn btn-sm" data-on-click="artifactRecharge('${jsStr(a.item.artifact.id)}', '${jsStr(r.id)}')" title="${artE(r.note || '')}"${a.withYou ? '' : ' aria-disabled="true"'}>${artE(r.name || 'Recharge')}${Number(r.pp) ? ` +${Number(r.pp)}` : ''}${Number(r.hp) ? ` · +${Number(r.hp)} hp` : ''}</button>`).join('')}</div>`;
}
function artPowerRow(a, pw, compact) {
    const id = a.item.artifact.id, pid = pw.id;
    const why = cannotUse(a, pw);
    const c = pw.cost || {};
    const uses = c.kind === 'uses' ? Math.max(1, Number(c.uses) || 1) : 0;
    const pips = uses && uses <= 12 ? `<span class="du-pips">${Array.from({ length: uses }, (_, i) => `<button type="button" class="du-pip${i < (Number(c.used) || 0) ? ' spent' : ''}" data-on-click="toggleArtifactUse('${jsStr(id)}', '${jsStr(pid)}', ${i})" aria-label="${artE(pw.name)} use ${i + 1}"></button>`).join('')}</span>` : '';
    const pen = artEffectsText(pw.onUse || []);
    const fx = [pen ? `penalty: ${pen}` : '', (pw.onShort || []).some(e => Number(e.amount) || e.mode === 'set') ? `if short of a spell, for each level: ${artEffectsText(pw.onShort)}` : ''].filter(Boolean).join('; ');
    return `<div class="art-power${why ? ' art-off' : ''}">
        <div class="art-power-main">
            <strong>${artE(pw.name || 'Power')}</strong><span class="tv-meta">${artE([compact ? '' : (ART_POWER_TYPES.find(t => t[0] === pw.type) || ['', ''])[1], c.kind === 'free' || c.kind === 'always' ? '' : costText(c), artDurText(pw.duration)].filter(Boolean).join(' · '))}</span>
            ${!compact && pw.text ? `<span class="art-power-text">${artE(pw.text)}</span>` : ''}
            ${fx ? `<span class="art-power-fx">${artE(fx)}</span>` : ''}
        </div>
        ${pips}
        ${c.kind === 'always' ? `<span class="tag art-always" title="${a.withYou ? 'Works all the time, nothing to use' : 'Works only while the artifact is with you'}">${a.withYou ? 'Always on' : 'Not with you'}</span>`
            : `<button type="button" class="btn btn-sm art-use" data-on-click="useArtifactPower('${jsStr(id)}', '${jsStr(pid)}')" ${why ? `aria-disabled="true" title="${artE(why)}"` : `title="Use ${artE(pw.name || 'this power')}: ${artE(costText(c))}"`}>Use</button>`}
    </div>`;
}
function artEffectsHtml(compact) {
    const list = effectsList();
    if (!list.length) return '';
    const left = e => {
        if (e.secsLeft === null || e.secsLeft === undefined) return e.untilText || 'until removed';
        const s = Number(e.secsLeft);
        if (s < 600) { const r = Math.max(1, Math.ceil(s / 10)); return `${r} round${r > 1 ? 's' : ''} left`; }
        if (s >= 3600 && s % 3600 === 0) { const h = s / 3600; return `${h} hour${h > 1 ? 's' : ''} left`; }
        const t = Math.ceil(s / 600); return `${t} turn${t > 1 ? 's' : ''} left`;
    };
    return `<div class="art-effects"><div class="eyebrow eyebrow-strong">On you now</div>${list.map(e => `<div class="art-effect${e.kind === 'power' ? ' art-effect-power' : ''}">
        <span><strong>${artE(e.kind === 'power' ? e.power : e.mode === 'set' ? `${artAbbr(e.ability)} = ${e.amount}` : `${artAbbr(e.ability)} ${e.amount > 0 ? '+' : '−'}${Math.abs(e.amount)}`)}</strong> <span class="tv-meta">${e.kind === 'power' ? 'in effect · ' : ''}${artE(e.source)}${e.power && e.kind !== 'power' && !compact ? ` · ${artE(e.power)}` : ''} · ${artE(left(e))}</span></span>
        <button type="button" class="btn btn-sm" data-on-click="endArtifactEffect('${jsStr(e.id)}')" title="End it now (the DM lifted it, or it was cured)">End</button>
    </div>`).join('')}</div>`;
}
function artifactBlock(a) {
    const art = a.item.artifact;
    const cls = ARTIFACT_CLASSES.find(c => c[0] === art.cls);
    const hfx = artHandicapFx(art).filter(x => Number(x.amount) || x.mode === 'set').map(x => artFxWord(x)).join(', ');
    const hOn = artHandicapActive(art);
    const handicap = [hfx, art.handicaps].filter(Boolean).join(' · ');
    return `<div class="art-block${a.withYou ? '' : ' art-away'}">
        <div class="art-head">
            <h3>${artE(a.item.name || 'Artifact')}</h3>
            <span class="tag">${artE(cls ? cls[1] : 'Minor')} artifact</span>
            ${a.withYou ? '' : `<span class="tag" title="Its powers cannot be used from here">${artE(a.where)}: not with you</span>`}
            <span style="flex: 1;"></span>
            <button type="button" class="btn btn-sm" data-on-click="openArtifactEditor('${jsStr(art.id)}')">Edit</button>
        </div>
        ${art.usableBy || art.activation ? `<p class="art-line">${[art.usableBy ? `<span class="eyebrow">Usable by</span> ${artE(art.usableBy)}` : '', art.activation ? `<span class="eyebrow">To use</span> ${artE(art.activation)}` : ''].filter(Boolean).join(' · ')}</p>` : ''}
        ${art.always ? `<p class="art-line"><span class="eyebrow">Always</span> ${artE(art.always)}</p>` : ''}
        <p class="art-line art-note">Works at 40th level. Wishes have no effect on it.</p>
        ${artPoolHtml(a, false)}
        ${artPowersHtml(a, false)}
        ${handicap ? `<p class="art-line art-bad"><span class="eyebrow">Handicap</span> ${artE(handicap)} <span class="tag${hOn ? ' art-on' : ''}">${hOn ? 'in effect' : 'begins when a power is first used'}</span></p>` : ''}
        ${(art.anyUse || []).some(artFxReal) ? `<p class="art-line art-bad"><span class="eyebrow">Each use of any power</span> ${artE(artEffectsText(art.anyUse))}</p>` : ''}
        ${art.penalties ? `<p class="art-line art-bad"><span class="eyebrow">Penalties</span> ${artE(art.penalties)}</p>` : ''}
        ${artRulesHtml(a)}
    </div>`;
}
function artRulesHtml(a) {
    const art = a.item.artifact, r = art.rules || {};
    const tags = [r.noMagicHeal ? 'No healing from potions or spells' : '', r.noNaturalHeal ? 'No natural healing' : '', r.noRemove ? 'Cannot be taken off' : ''].filter(Boolean);
    if (!tags.length && !art.onRemove) return '';
    const on = rule => artRuleOn(a, rule);
    const live = (r.noMagicHeal && on('noMagicHeal')) || (r.noNaturalHeal && on('noNaturalHeal')) || (r.noRemove && on('noRemove'));
    return `<p class="art-line art-bad">${tags.map(t => `<span class="tag${live ? ' art-on' : ''}">${artE(t)}</span>`).join(' ')}${tags.length ? ` <span class="tv-meta">${artE(art.rulesWhen === 'with' ? 'while carried' : 'while worn or held')}${live ? '' : ' (not now)'}</span>` : ''}${art.onRemove ? ` <span class="eyebrow">Taken off</span> ${artE(art.onRemove)}` : ''}</p>`;
}

// The powers list, which folds (per artifact, on the card and in the panel alike; saved with the
// character). Folded, the heading still says how many powers there are; effects running stay shown below.
function artPowersHtml(a, compact) {
    const art = a.item.artifact;
    const list = art.powers || [];
    if (!list.length) return compact ? '' : '<p class="ledger-note">No powers written yet: Edit to add them.</p>';
    const folded = Boolean(art.powersFolded);
    const pid = `art-pw-${art.id}${compact ? '-tv' : ''}`;
    return `<div class="art-pow-head"><button type="button" class="art-fold${folded ? ' folded' : ''}" data-on-click="toggleArtifactPowers('${jsStr(art.id)}')" aria-expanded="${!folded}" aria-controls="${pid}" title="${folded ? 'Show' : 'Fold'} the powers">Powers <span class="tv-meta">${list.length}${folded ? ' · folded' : ''}</span></button></div>
        <div id="${pid}" class="art-pow-list"${folded ? ' hidden' : ''}>${list.map(pw => artPowerRow(a, pw, compact)).join('')}</div>`;
}
export function toggleArtifactPowers(artId) {
    const a = characterArtifacts().find(x => x.item.artifact.id === artId);
    if (!a) return;
    a.item.artifact.powersFolded = !a.item.artifact.powersFolded;
    debouncedSave();
    renderArtifacts();
}

let artRendering = false;
export function renderArtifacts() {
    const card = document.getElementById('artifacts-card');
    const ch = window.currentCharacter;
    if (!card) return;
    if (!ch) { card.style.display = 'none'; return; }
    if (artRendering) return;
    artRendering = true;
    try {
        artExpireEffects(0, calendarState(ch).t);       // a date set by hand past the end
        const arts = characterArtifacts(ch);
        card.style.display = '';
        patchHtml(card, `
            <div class="panel-head">
                <h2>Artifacts</h2>
                <div class="panel-head-tools"><button type="button" class="btn btn-sm" data-on-click="chooseArtifactItem()" title="Mark an item in the inventory as an artifact and write its powers">+ Make an item an artifact</button></div>
            </div>
            ${arts.length ? arts.map(artifactBlock).join('') : '<div class="ledger-note" data-help="artifacts-intro">Artifacts are items made by the Immortals, with powers of their own. Mark an item as an artifact to write its powers, what each one costs (charges, a prepared spell, uses a day) and what it does to you; the sheet then keeps count, and drains like "−1 INT until the full moon" end by themselves on the calendar.</div>'}
            ${artEffectsHtml(false)}`);
    } finally { artRendering = false; }
}
// The "at the table" panel's part (js/table-view.js): the artifacts along, their powers and charges.
export function artifactsTableHtml() {
    const arts = characterArtifacts().filter(a => a.withYou);
    const fx = artEffectsHtml(true);
    if (!arts.length && !fx) return '';
    return `<section class="tv-sec" aria-labelledby="tv-h-art">
        <h3 id="tv-h-art">Artifacts</h3>
        ${arts.map(a => `<div class="art-tv"><div class="tv-atk-name"><strong>${artE(a.item.name || 'Artifact')}</strong></div>${artPoolHtml(a, true)}${artPowersHtml(a, true)}</div>`).join('')}
        ${fx}
    </section>`;
}

// ---- Making an item an artifact, and the artifact window --------------------------------------------
let artDraft = null, artDraftItem = null;
export async function chooseArtifactItem() {
    const ch = window.currentCharacter;
    if (!ch) return;
    const items = [];
    const pd = ch.paperdoll || {};
    PAPERDOLL_SLOTS.forEach(slot => { const it = pd[slot]; if (it && !it.artifact) items.push(it); });
    (ch.inventory || []).forEach(it => { if (it && !it.artifact && !it.isValuable) items.push(it); });
    if (!items.length) { sheetAlert('There is nothing in the inventory to make an artifact of: add the item first (Inventory tab).'); return; }
    // Magic items first: an artifact is usually one already.
    const sorted = items.slice().sort((x, y) => Number(Boolean(y.magic || y.magicBonus)) - Number(Boolean(x.magic || x.magicBonus)) || String(x.name).localeCompare(String(y.name)));
    window.__artPick = sorted;
    openArtifactWindow(null, `<label class="arc-field"><span class="eyebrow">Which item?</span><select id="art-pick" class="stat-input arc-input">${sorted.map((it, i) => `<option value="${i}">${artE(it.name || 'Item')}${/artifact/i.test(it.desc || '') ? ' (described as an artifact)' : ''}</option>`).join('')}</select></label>
        <p class="ledger-note">Its powers, costs and effects are written in the next step.</p>`, [['Cancel', 'closeArtifactWindow()'], ['Next', 'artifactPickNext()', true]]);
}
export function artifactPickNext() {
    const i = Number(/** @type {HTMLSelectElement|null} */ (document.getElementById('art-pick'))?.value);
    const it = (window.__artPick || [])[i];
    if (!it) return;
    artDraftItem = it;
    artDraft = blankArtifact();
    if (/greater artifact/i.test(it.desc || '')) artDraft.cls = 'greater'; else if (/lesser artifact/i.test(it.desc || '')) artDraft.cls = 'lesser'; else if (/major artifact/i.test(it.desc || '')) artDraft.cls = 'major';
    renderArtifactEditor();
}
// Opens the artifact window for an artifact (by id) or for an inventory item (by index).
export function openArtifactEditor(artId) {
    const a = artFind(artId);
    if (!a) return;
    artDraftItem = a.item;
    artDraft = JSON.parse(JSON.stringify(a.item.artifact));
    renderArtifactEditor();
}
export function openArtifactForItem(index) {
    const it = (window.currentCharacter?.inventory || [])[Number(index)];
    if (!it) return;
    try { closeAddItemModal(); } catch (e) { /* the item window may already be closed */ }
    artDraftItem = it;
    artDraft = it.artifact ? JSON.parse(JSON.stringify(it.artifact)) : blankArtifact();
    renderArtifactEditor();
}

function openArtifactWindow(title, body, buttons) {
    let wrap = document.getElementById('artifact-modal');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'artifact-modal';
        wrap.className = 'notes-form-wrap';
        wrap.setAttribute('role', 'dialog');
        wrap.setAttribute('aria-modal', 'true');
        wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.getElementById('sheet-dialog')) { e.stopPropagation(); closeArtifactWindow(); } });
        document.body.appendChild(wrap);
    }
    wrap.setAttribute('aria-label', title || 'Make an item an artifact');
    wrap.innerHTML = `<div class="card notes-form-card art-modal-card">
        <div class="arc-row-head" style="border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
            <h2 style="border: none; padding: 0; margin: 0; font-size: 1.1rem;">${artE(title || 'Make an item an artifact')}</h2>
            <button type="button" class="icon-btn" data-on-click="closeArtifactWindow()" aria-label="Close">${getIcon('close', 14)}</button>
        </div>
        <div class="art-modal-body" id="art-modal-body">${body}</div>
        <div class="notes-form-actions">${buttons.map(([label, act, primary, danger]) => label === '|' ? '<span style="flex: 1;"></span>' : `<button type="button" class="btn btn-sm${primary ? ' btn-primary' : ''}${danger ? ' btn-danger' : ''}" data-on-click="${act}">${artE(label)}</button>`).join('')}</div>
    </div>`;
    setTimeout(() => /** @type {HTMLElement|null} */ (wrap.querySelector('select, input, textarea'))?.focus(), 30);
}
export function closeArtifactWindow() {
    document.getElementById('artifact-modal')?.remove();
    artDraft = null; artDraftItem = null;
}

const artOpt = (v, l, cur) => `<option value="${artE(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${artE(l)}</option>`;
function artEffectRows(list, path, hint, permanent = false) {
    const targets = permanent ? ART_ABILITIES : [...ART_ABILITIES, ['hp', 'Hit points']];
    return `<div class="art-fx-list">${list.map((e, i) => e.ability === 'hp' && !permanent ? `<div class="art-fx-row">
        <select class="stat-input arc-input" aria-label="What it changes" data-on-change="artSetTarget('${jsStr(`${path}.${i}`)}', this.value)">${targets.map(([v, l]) => artOpt(v, l, e.ability)).join('')}</select>
        <select class="stat-input arc-input" aria-label="How many hit points are lost" data-on-change="artSet('${jsStr(`${path}.${i}.mode`)}', this.value, true)">${artOpt('lose', 'loses', e.mode)}${artOpt('share', 'loses 1 for every … charges spent', e.mode)}</select>
        <input type="number" min="1" class="stat-input arc-input art-num" value="${artE(e.amount)}" aria-label="${e.mode === 'share' ? 'Charges spent for each hit point lost (10: a tenth of the cost)' : 'Hit points lost'}" data-on-input="artSet('${jsStr(`${path}.${i}.amount`)}', this.value)">
        <span class="art-fx-until">${e.mode === 'share' ? 'charges spent' : 'hit points, at once'}</span>
        <button type="button" class="icon-btn danger" data-on-click="artRemove('${jsStr(path)}', ${i})" aria-label="Remove this change">${getIcon('close', 13)}</button>
    </div>` : `<div class="art-fx-row">
        <select class="stat-input arc-input" aria-label="What it changes" data-on-change="artSetTarget('${jsStr(`${path}.${i}`)}', this.value)">${targets.map(([v, l]) => artOpt(v, l, e.ability)).join('')}</select>
        <select class="stat-input arc-input" aria-label="Changes by, or becomes" data-on-change="artSet('${jsStr(`${path}.${i}.mode`)}', this.value)">${artOpt('add', 'changes by', e.mode || 'add')}${artOpt('set', 'becomes', e.mode || 'add')}</select>
        <input type="number" class="stat-input arc-input art-num" value="${artE(e.amount)}" aria-label="By how much (−1 lowers it by one), or the score it becomes" data-on-input="artSet('${jsStr(`${path}.${i}.amount`)}', this.value)">
        ${permanent ? '' : `<span class="art-fx-until">until</span>
        <select class="stat-input arc-input" aria-label="Until" data-on-change="artSet('${jsStr(`${path}.${i}.until`)}', this.value, true)">${ART_UNTIL.map(([v, l]) => artOpt(v, l, e.until)).join('')}</select>
        ${['turns', 'hours', 'days', 'weeks'].includes(e.until) ? `<input type="number" min="1" class="stat-input arc-input art-num" value="${artE(e.n || 1)}" aria-label="How many" data-on-input="artSet('${jsStr(`${path}.${i}.n`)}', this.value)">` : ''}`}
        <button type="button" class="icon-btn danger" data-on-click="artRemove('${jsStr(path)}', ${i})" aria-label="Remove this change">${getIcon('close', 13)}</button>
    </div>`).join('')}<button type="button" class="link-btn" data-on-click="artAdd('${jsStr(path)}')">+ ${artE(hint)}</button></div>`;
}
// The Artifacts Table limits for the class chosen, against what is written (the DM may go his own way:
// shown, not enforced).
function artLimitsHtml(d) {
    const lim = ART_LIMITS[d.cls] || ART_LIMITS.minor;
    const powers = d.powers || [];
    const count = t => powers.filter(p => (p.type || 'attack') === t).length;
    // One penalty (or handicap) may hit several powers, like the mask's Strength loss: counted by the score it changes.
    const penalties = new Set([...powers.flatMap(p => (p.onUse || []).filter(artFxReal).map(e => e.ability)), ...(d.anyUse || []).filter(artFxReal).map(e => e.ability)]).size + (String(d.onRemove || '').trim() ? 1 : 0);
    // Handicaps: each score changed, and each rule the sheet keeps to; penalties: also what taking it off does.
    const r = d.rules || {};
    const handicaps = new Set(artHandicapFx(d).filter(artFxReal).map(e => e.ability)).size + ['noMagicHeal', 'noNaturalHeal', 'noRemove'].filter(k => r[k]).length;
    const cell = (label, n, max) => `<span class="art-lim${n > max ? ' over' : ''}">${artE(label)} <strong>${n}</strong>/${max}</span>`;
    return `<div class="art-limits" aria-live="polite"><span class="eyebrow">Artifacts Table (Rules Cyclopedia p. 249), most for a ${artE((ARTIFACT_CLASSES.find(c => c[0] === d.cls) || ['', 'Minor'])[1].toLowerCase())} artifact</span>
        <div>${cell('Powers', powers.length, lim.powers)}${ART_POWER_TYPES.map(([t, l]) => cell(l, count(t), lim[t])).join('')}${cell('Handicaps', handicaps, lim.handicap)}${cell('Penalties', penalties, lim.penalty)}</div></div>`;
}
function renderArtifactEditor() {
    if (!artDraft || !artDraftItem) return;
    const d = artDraft;
    const powers = (d.powers || []).map((pw, i) => {
        const c = pw.cost || (pw.cost = blankPower().cost);
        const P = `powers.${i}`;
        return `<fieldset class="art-ed-power">
            <legend>Power ${i + 1}</legend>
            <div class="art-ed-grid">
                <label class="arc-field"><span class="eyebrow">Name</span><input type="text" class="stat-input arc-input" value="${artE(pw.name)}" placeholder="e.g. Cure Disease" data-on-input="artSet('${jsStr(`${P}.name`)}', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Type</span><select class="stat-input arc-input" data-on-change="artSet('${jsStr(`${P}.type`)}', this.value, true)">${ART_POWER_TYPES.map(([v, l]) => artOpt(v, l, pw.type || 'attack')).join('')}</select></label>
                <label class="arc-field"><span class="eyebrow">Costs</span><select class="stat-input arc-input" data-on-change="artSet('${jsStr(`${P}.cost.kind`)}', this.value, true)">${ART_COST_KINDS.map(([v, l]) => artOpt(v, l, c.kind)).join('')}</select></label>
                ${c.kind === 'pp' ? `<label class="arc-field"><span class="eyebrow">Charges</span><input type="number" min="0" class="stat-input arc-input" value="${artE(c.pp)}" data-on-input="artSet('${jsStr(`${P}.cost.pp`)}', this.value)"></label>` : ''}
                ${c.kind === 'spell' ? `<label class="arc-field"><span class="eyebrow">Spell level</span><input type="number" min="1" max="9" class="stat-input arc-input" value="${artE(c.level)}" data-on-input="artSet('${jsStr(`${P}.cost.level`)}', this.value)"></label>` : ''}
                ${c.kind === 'uses' ? `<label class="arc-field"><span class="eyebrow">Uses</span><input type="number" min="1" max="99" class="stat-input arc-input" value="${artE(c.uses)}" data-on-input="artSet('${jsStr(`${P}.cost.uses`)}', this.value)"></label>
                    <label class="arc-field"><span class="eyebrow">Per</span><select class="stat-input arc-input" data-on-change="artSet('${jsStr(`${P}.cost.per`)}', this.value)">${ART_PERIODS.map(([v, l]) => artOpt(v, l.replace(/^an? /, ''), c.per)).join('')}</select></label>` : ''}
            </div>
            <div class="art-ed-grid art-ed-dur">
                <label class="arc-field"><span class="eyebrow">Lasts (0: at once)</span><input type="number" min="0" class="stat-input arc-input" value="${artE((pw.duration || {}).n || 0)}" data-on-input="artSet('${jsStr(`${P}.duration.n`)}', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Of</span><select class="stat-input arc-input" data-on-change="artSet('${jsStr(`${P}.duration.unit`)}', this.value)">${ART_DUR_UNITS.map(([v, l]) => artOpt(v, l, (pw.duration || {}).unit || 'turns')).join('')}</select></label>
            </div>
            <label class="arc-field"><span class="eyebrow">What it does</span><textarea class="stat-input arc-input" rows="2" placeholder="Range, effect…" data-on-input="artSet('${jsStr(`${P}.text`)}', this.value)">${artE(pw.text)}</textarea></label>
            ${c.kind === 'always' ? '' : `<div class="art-ed-sub"><span class="eyebrow">Penalty: each time it is used, it changes</span>${artEffectRows(pw.onUse || (pw.onUse = []), `${P}.onUse`, 'a penalty (e.g. STR −1 for 1 hour)')}</div>`}
            ${c.kind === 'spell' ? `<div class="art-ed-sub"><span class="eyebrow">Without a spell of that level: for each level short</span>${artEffectRows(pw.onShort || (pw.onShort = []), `${P}.onShort`, 'a change for each level short (e.g. INT −1 until the full moon)')}</div>` : ''}
            <div class="art-ed-row-end"><button type="button" class="btn btn-sm btn-danger" data-on-click="artRemove('powers', ${i})">Remove this power</button></div>
        </fieldset>`;
    }).join('');
    const pool = d.pool;
    const body = `
        <p class="ledger-note">${artE(artDraftItem.name || 'Item')}${artDraftItem.desc ? ' — its description is on the item (Inventory); copy from it what the sheet should count.' : ''}</p>
        <div class="art-ed-grid">
            <label class="arc-field"><span class="eyebrow">Magnitude</span><select class="stat-input arc-input" data-on-change="artSet('cls', this.value, true)">${ARTIFACT_CLASSES.map(([v, l]) => artOpt(v, l, d.cls)).join('')}</select></label>
            <label class="arc-field"><span class="eyebrow">Usable by</span><input type="text" class="stat-input arc-input" value="${artE(d.usableBy)}" placeholder="e.g. Magic-users only" data-on-input="artSet('usableBy', this.value)"></label>
            <label class="arc-field art-wide"><span class="eyebrow">To use it</span><input type="text" class="stat-input arc-input" value="${artE(d.activation)}" placeholder="e.g. held in hand; command word" data-on-input="artSet('activation', this.value)"></label>
            <label class="arc-field art-wide"><span class="eyebrow">Always (no cost)</span><input type="text" class="stat-input arc-input" value="${artE(d.always)}" placeholder="e.g. 50' field mindless undead cannot enter" data-on-input="artSet('always', this.value)"></label>
        </div>
        ${artLimitsHtml(d)}
        <section class="art-ed-pool">
            <label class="arc-check"><input type="checkbox" ${pool ? 'checked' : ''} data-on-change="artTogglePool(this.checked)"> Charges (power points), as in the Master Set (the Rules Cyclopedia has none)</label>
            ${pool ? `<div class="art-ed-grid">
                <label class="arc-field"><span class="eyebrow">Most</span><input type="number" min="0" class="stat-input arc-input" value="${artE(pool.max)}" data-on-input="artSet('pool.max', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Now</span><input type="number" min="0" class="stat-input arc-input" value="${artE(pool.current)}" data-on-input="artSet('pool.current', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Recharges</span><input type="number" min="0" class="stat-input arc-input" value="${artE(pool.recharge)}" data-on-input="artSet('pool.recharge', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Every</span><select class="stat-input arc-input" data-on-change="artSet('pool.per', this.value)">${ART_PERIODS.map(([v, l]) => artOpt(v, l.replace(/^an? /, ''), pool.per)).join('')}</select></label>
            </div>
            <label class="arc-check"><input type="checkbox" ${pool.floor10 !== false ? 'checked' : ''} data-on-change="artSet('pool.floor10', this.checked)"> No power works while it has fewer than 10 charges</label>` : ''}
        </section>
        <details class="art-ed-paste"${(d.powers || []).length ? '' : ' open'}>
            <summary>Paste a list of powers</summary>
            <p class="ledger-note">One power a line, as artifacts are usually written: charges, type letter (A attack, B information &amp; movement, C transformation, D defense), name, then details in brackets, e.g. <em>70 (A) control lesser undead (DR 20T, EF up to 7 HD)</em>. A line like <em>Powers (250 PP)</em> sets the charges. "DR 12T" (turns), "DR 6R" (rounds), "DR 2H" (hours) or "DR 1 day" becomes how long it lasts.</p>
            <textarea class="stat-input arc-input" rows="5" aria-label="Powers to paste, one a line" data-on-input="artSet('pasteText', this.value)">${artE(d.pasteText || '')}</textarea>
            <div><button type="button" class="btn btn-sm" data-on-click="artPastePowers()">Add these powers</button></div>
        </details>
        <div class="art-ed-powers">${powers}<button type="button" class="btn btn-sm" data-on-click="artAdd('powers')">+ Add a power</button></div>
        <div class="art-ed-sub"><span class="eyebrow">Penalty on every power: each time any power is used, it changes</span>${artEffectRows(d.anyUse || (d.anyUse = []), 'anyUse', 'a penalty on every use (e.g. hit points: 1 for every 10 charges spent)')}</div>
        ${d.pool ? `<div class="art-ed-sub"><span class="eyebrow">Other ways to recharge (a button each)</span>
            <div class="art-fx-list">${(d.recharges || (d.recharges = [])).map((r, i) => `<div class="art-fx-row">
                <input type="text" class="stat-input arc-input" value="${artE(r.name)}" placeholder="e.g. Feed it a living creature" aria-label="Name" data-on-input="artSet('${jsStr(`recharges.${i}.name`)}', this.value)">
                <span class="art-fx-until">+</span><input type="number" min="0" class="stat-input arc-input art-num" value="${artE(r.pp)}" aria-label="Charges regained" data-on-input="artSet('${jsStr(`recharges.${i}.pp`)}', this.value)"><span class="art-fx-until">charges</span>
                <span class="art-fx-until">+</span><input type="number" min="0" class="stat-input arc-input art-num" value="${artE(r.hp)}" aria-label="Hit points regained by the user" data-on-input="artSet('${jsStr(`recharges.${i}.hp`)}', this.value)"><span class="art-fx-until">hp</span>
                <button type="button" class="icon-btn danger" data-on-click="artRemove('recharges', ${i})" aria-label="Remove this way to recharge">${getIcon('close', 13)}</button>
            </div>`).join('')}<button type="button" class="link-btn" data-on-click="artAdd('recharges')">+ a way to recharge</button></div></div>` : ''}
        <section class="art-ed-hand">
            <div class="art-ed-sub"><span class="eyebrow">Handicap: permanent while the character has it, whatever is tried</span>
                <label class="arc-field"><span class="eyebrow">Begins</span><select class="stat-input arc-input" data-on-change="artSet('handicapStart', this.value)">${artOpt('firstUse', 'when a power is first used (usual)', d.handicapStart || 'firstUse')}${artOpt('now', 'at once (on taking it up)', d.handicapStart || 'firstUse')}</select></label>
                ${artEffectRows(d.handicapFx || (d.handicapFx = []), 'handicapFx', 'a handicap that changes a score (e.g. CHA becomes 4)', true)}
                <label class="arc-field"><span class="eyebrow">Handicaps, in words</span><textarea class="stat-input arc-input" rows="2" placeholder="e.g. The mask cannot be removed while the wearer lives" data-on-input="artSet('handicaps', this.value)">${artE(d.handicaps)}</textarea></label>
            </div>
            <div class="art-ed-sub"><span class="eyebrow">Handicaps the sheet keeps to</span>
                <label class="arc-check"><input type="checkbox" ${d.rules?.noMagicHeal ? 'checked' : ''} data-on-change="artSet('rules.noMagicHeal', this.checked, true)"> No healing from potions or spells (Heal asks first)</label>
                <label class="arc-check"><input type="checkbox" ${d.rules?.noNaturalHeal ? 'checked' : ''} data-on-change="artSet('rules.noNaturalHeal', this.checked, true)"> No natural healing as days pass</label>
                <label class="arc-check"><input type="checkbox" ${d.rules?.noRemove ? 'checked' : ''} data-on-change="artSet('rules.noRemove', this.checked, true)"> Cannot be taken off</label>
                <label class="arc-field"><span class="eyebrow">These hold</span><select class="stat-input arc-input" data-on-change="artSet('rulesWhen', this.value)">${artOpt('equipped', 'while it is worn or held', d.rulesWhen || 'equipped')}${artOpt('with', 'while it is carried', d.rulesWhen || 'equipped')}</select></label>
                <label class="arc-field"><span class="eyebrow">Taking it off (shown before it comes off)</span><input type="text" class="stat-input arc-input" value="${artE(d.onRemove || '')}" placeholder="e.g. Withdrawal: catatonic for 2d10 days" data-on-input="artSet('onRemove', this.value)" data-on-change="artSet('onRemove', this.value, true)"></label>
            </div>
            <label class="arc-field"><span class="eyebrow">Penalties, in words (those that change a score go with each power)</span><textarea class="stat-input arc-input" rows="2" data-on-input="artSet('penalties', this.value)">${artE(d.penalties)}</textarea></label>
        </section>`;
    const existing = Boolean(artDraftItem.artifact);
    const scroll = document.getElementById('art-modal-body')?.scrollTop || 0;
    openArtifactWindow(`Artifact: ${artDraftItem.name || 'Item'}`, body, [
        ...(existing ? [['No longer an artifact', 'artUnmake()', false, true]] : []), ['|', ''],
        ['Cancel', 'closeArtifactWindow()'], ['Save', 'artSave()', true]]);
    const b = document.getElementById('art-modal-body'); if (b) b.scrollTop = scroll;
}

// Editing the artDraft: a dotted path into it ("powers.0.cost.kind").
export function artSet(path, value, rerender = false) {
    if (!artDraft) return;
    const keys = String(path).split('.');
    let o = artDraft;
    for (let i = 0; i < keys.length - 1; i++) { if (o[keys[i]] === undefined) o[keys[i]] = {}; o = o[keys[i]]; }
    const k = keys[keys.length - 1];
    const numeric = ['amount', 'n', 'pp', 'level', 'uses', 'max', 'current', 'recharge', 'hp'];
    o[k] = numeric.includes(k) ? (value === '' ? '' : Math.round(Number(value) || 0)) : value;
    if (rerender) renderArtifactEditor();
}
export function artAdd(path) {
    if (!artDraft) return;
    const keys = String(path).split('.');
    let o = artDraft;
    keys.forEach((k, i) => { if (i < keys.length - 1) o = o[k]; });
    const k = keys[keys.length - 1];
    if (!Array.isArray(o[k])) o[k] = [];
    o[k].push(k === 'powers' ? blankPower() : k === 'recharges' ? { id: artNewId('rc'), name: '', pp: 10, hp: 0, note: '' }
        : k === 'handicapFx' ? { ...blankEffect('manual'), ability: 'charisma' } : k === 'anyUse' ? { ability: 'hp', mode: 'share', amount: 10, until: 'manual', n: 1 }
        : k === 'onUse' ? { ...blankEffect('hours'), ability: 'strength' } : blankEffect('fullmoon'));
    renderArtifactEditor();
}
// A change's target: an ability score, or hit points (lost at once, no duration).
export function artSetTarget(path, value) {
    if (!artDraft) return;
    let o = artDraft;
    String(path).split('.').forEach(k => { o = o[k]; });
    if (!o) return;
    if (value === 'hp') { o.ability = 'hp'; if (o.mode !== 'lose' && o.mode !== 'share') { o.mode = 'lose'; o.amount = Math.abs(Number(o.amount) || 1); } }
    else { if (o.ability === 'hp') { o.mode = 'add'; o.amount = -1; } o.ability = value; }
    renderArtifactEditor();
}
// Powers pasted as artifacts are usually written: "70 (A) control lesser undead (DR 20T, EF ...)".
const ART_TYPE_LETTER = { A: 'attack', B: 'info', C: 'transform', D: 'defense' };
export function parseArtifactPowers(text) {
    const powers = [];
    let pool = null;
    String(text || '').split(/\r?\n/).forEach(raw => {
        const line = raw.trim();
        if (!line) return;
        const total = /^powers?\b[^0-9]*\(?\s*(\d+)\s*PP\s*\)?/i.exec(line) || /^\(?\s*(\d+)\s*PP\s*\)?\s*:?$/i.exec(line);
        if (total) { pool = Number(total[1]); return; }
        const m = /^(\d+)?\s*\(\s*([ABCD])\s*\)\s*(.+)$/i.exec(line);
        if (!m) return;
        const rest = m[3].trim();
        // Bracketed groups with range, duration or effect are details; others stay in the name.
        const groups = [...rest.matchAll(/\(([^()]*)\)/g)];
        const isDetail = g => /\b(R|DR|EF|AE|Self|Touch|range|duration)\b/i.test(g);
        let name = rest, details = [];
        groups.forEach(g => { if (isDetail(g[1])) { details.push(g[1].trim()); name = name.replace(g[0], ''); } });
        name = name.replace(/\s+/g, ' ').replace(/\*\s*/g, '* ').trim().replace(/\*$/, '*');
        const pw = blankPower();
        pw.name = name.charAt(0).toUpperCase() + name.slice(1);
        pw.type = ART_TYPE_LETTER[m[2].toUpperCase()] || 'attack';
        pw.text = details.join('; ');
        if (m[1]) pw.cost = { ...pw.cost, kind: 'pp', pp: Number(m[1]) };
        const dr = /\bDR\s*(\d+)\s*(T|R|H|D|turns?|rounds?|hours?|days?)\b/i.exec(pw.text);
        if (dr) {
            const u = dr[2].toLowerCase();
            pw.duration = { n: Number(dr[1]), unit: u.startsWith('r') ? 'rounds' : u.startsWith('h') ? 'hours' : u.startsWith('d') ? 'days' : 'turns' };
        }
        powers.push(pw);
    });
    return { powers, pool };
}
export function artPastePowers() {
    if (!artDraft) return;
    const { powers, pool } = parseArtifactPowers(artDraft.pasteText);
    if (!powers.length && !pool) { sheetAlert('No powers found: write one a line, like "70 (A) control lesser undead (DR 20T)".'); return; }
    artDraft.powers = [...(artDraft.powers || []), ...powers];
    if (pool) artDraft.pool = { ...(artDraft.pool || { recharge: 0, per: 'day', floor10: true, carry: 0 }), max: pool, current: pool };
    else if (powers.some(p => p.cost.kind === 'pp') && !artDraft.pool) artDraft.pool = { max: 100, current: 100, recharge: 0, per: 'day', floor10: true, carry: 0 };
    artDraft.pasteText = '';
    renderArtifactEditor();
    sheetToast(`${powers.length} power${powers.length === 1 ? '' : 's'} added${pool ? `, ${pool} charges` : ''}: check each one below.`, { ms: 5000 });
}
export function artRemove(path, i) {
    if (!artDraft) return;
    let o = artDraft;
    String(path).split('.').forEach(k => { o = o[k]; });
    if (Array.isArray(o)) o.splice(Number(i), 1);
    renderArtifactEditor();
}
export function artTogglePool(on) {
    if (!artDraft) return;
    artDraft.pool = on ? (artDraft.pool || { max: 100, current: 100, recharge: 10, per: 'turn', floor10: true, carry: 0 }) : null;
    renderArtifactEditor();
}
export function artSave() {
    if (!artDraft || !artDraftItem) return;
    const d = artDraft;
    d.powers = (d.powers || []).filter(pw => String(pw.name || '').trim() || String(pw.text || '').trim());
    const artClean = list => (list || []).filter(artFxReal);
    // Changes written before handicaps were counted become the handicap, in effect at once as they were.
    if ((d.passive || []).length) { d.handicapFx = [...(d.handicapFx || []), ...d.passive]; if (!d.handicapOn) d.handicapStart = 'now'; }
    delete d.passive;
    d.handicapFx = artClean(d.handicapFx);
    d.powers.forEach(pw => { pw.onUse = artClean(pw.onUse); pw.onShort = artClean(pw.onShort); if (pw.duration) pw.duration.n = Math.max(0, Number(pw.duration.n) || 0); });
    d.anyUse = artClean(d.anyUse);
    d.recharges = (d.recharges || []).filter(r => String(r.name || '').trim() || Number(r.pp) || Number(r.hp));
    delete d.pasteText;
    if (d.pool) { d.pool.max = Math.max(0, Number(d.pool.max) || 0); d.pool.current = Math.max(0, Math.min(d.pool.max, Number(d.pool.current) || 0)); d.pool.recharge = Math.max(0, Number(d.pool.recharge) || 0); }
    if (!d.id) d.id = artNewId('art');
    const isNew = !artDraftItem.artifact;
    artDraftItem.artifact = d;
    artDraftItem.magic = true;
    const name = artDraftItem.name || 'Item';
    closeArtifactWindow();
    if (isNew) { try { addChronicleEntry('artifact', `${name} is a ${(ARTIFACT_CLASSES.find(c => c[0] === d.cls) || ['', 'Minor'])[1].toLowerCase()} artifact.`); } catch (e) { console.error(e); } }
    try { afterEquipChange(); } catch (e) { console.error(e); }
    try { syncInventoryUI(); } catch (e) { console.error(e); }
    renderArtifacts();
    debouncedSave();
}
export async function artUnmake() {
    if (!artDraftItem) return;
    const name = artDraftItem.name || 'This item';
    if (!(await sheetConfirm(`${name} stops being an artifact on the sheet: its powers, charges and drawbacks written here are removed (the item stays). Changes already on the character stay until they end.`, 'Remove'))) return;
    delete artDraftItem.artifact;
    closeArtifactWindow();
    try { afterEquipChange(); } catch (e) { console.error(e); }
    try { syncInventoryUI(); } catch (e) { console.error(e); }
    renderArtifacts();
    debouncedSave();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    toggleArtifactPowers,
    renderArtifacts, useArtifactPower, stepArtifactCharges, toggleArtifactUse, endArtifactEffect,
    chooseArtifactItem, artifactPickNext, openArtifactEditor, openArtifactForItem, closeArtifactWindow,
    artSet, artAdd, artRemove, artTogglePool, artSave, artUnmake, characterArtifacts, artifactsTimePassed,
    artSetTarget, artPastePowers, artifactRecharge, artifactTakeOffOk, artifactsBlocking, parseArtifactPowers
});
