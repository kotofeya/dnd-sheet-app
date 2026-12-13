// js/spell-facts.js — the facts a player looks for in a spell, read from its description:
// damage, healing, the saving throw and what it does, bonuses and penalties, and the reverse.
// Read by patterns, so each fact is a phrase taken from the text itself, never made up; pointing at
// one shows the sentence it came from. Used by the spellbooks (js/magic.js) and the "at the table"
// panel (js/table-view.js): a line under each spell's name, the same facts marked in its text, and
// quick filters (does damage, heals, allows a save, bonus or penalty).

import { escapeHtml } from './state.js';

const DICE = String.raw`\d+d\d+(?:\s*[+−-]\s*\d+)?`;
const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/−/g, '-').trim();

export function spellFacts(spell) {
    const full = clean(`${spell?.description || ''}`);
    const out = { damage: [], heal: [], save: [], mods: [], reverse: '', rev: { damage: [], heal: [], save: [], mods: [] } };
    if (!full && !spell?.facts) return out;
    const rev = /Reversible\s*\(([^)]+)\)/i.exec(full);
    if (rev) out.reverse = rev[1].trim();
    // What the reversed spell does is told after "Reversed", "The reverse" ...: its facts are kept apart.
    const cut = full.search(/\b(?:Reversed\b|The reverse\b|reversed\s*\(|Its reverse\b|In reverse\b|a reverse\b)/);
    const main = cut > 0 ? full.slice(0, cut) : full;
    const after = cut > 0 ? full.slice(cut).replace(/Reversible\s*\([^)]*\)\.?/i, '') : '';
    // Facts written on a custom spell come first, exactly as written; what the text says is added.
    const w = spell?.facts;
    if (w && typeof w === 'object') {
        const src = 'Written on the spell';
        const split = v => String(v || '').split(/\s*;\s*/).map(x => x.trim()).filter(Boolean);
        split(w.damage).forEach(t => out.damage.push({ t, s: src }));
        split(w.heal).forEach(t => out.heal.push({ t: /^heals?\b/i.test(t) ? t : `heals ${t}`, s: src }));
        if (w.save === 'none') out.save.push({ t: 'no save', s: src });
        else if (w.save) out.save.push({ t: `save vs ${w.save}${w.saveResult ? `: ${w.saveResult === 'half' ? 'half' : 'negates'}` : ''}`, s: src });
        split(w.mods).forEach(t => out.mods.push({ t, s: src }));
        if (w.reverse) out.reverse = String(w.reverse).trim();
    }
    readFacts(main, out);
    if (after) readFacts(after, out.rev);
    return out;
}

// The sentence a fact was read from (shown when pointing at it, so it can be checked).
// Sentence ends: a full stop and a capital, not after "vs.", "e.g.", "i.e.", "etc.", "cf." or a lone letter.
const ENDS = /(?<!\b(?:vs|e\.g|i\.e|etc|cf|approx|[A-Za-z]))\.\s+(?=[A-Z(])/g;
function sentenceAt(text, i) {
    let a = 0, b = text.length;
    for (const m of text.matchAll(ENDS)) {
        if (m.index < i) a = m.index + m[0].length;
        else { b = m.index + 1; break; }
    }
    return text.slice(a, b).trim();
}
function readFacts(text, out) {
    const seen = new Set(['damage', 'heal', 'save', 'mods'].flatMap(k => (out[k] || []).map(x => String(x.t).toLowerCase())));
    let at = 0;
    const push = (list, v) => { const k = v.toLowerCase(); if (v && !seen.has(k)) { seen.add(k); list.push({ t: v, s: sentenceAt(text, at) }); } };

    // Damage: "1d6 fire damage per caster level", "for 1d6+1 (2-7) damage", "2d8 points of damage".
    const dmg = new RegExp(String.raw`(${DICE})(?:\s*\([^)]{0,12}\))?\s*(?:points?\s+of\s+|hit points?\s+of\s+)?(?:(fire|cold|electrical|electric|lightning|acid|poison|energy|holy|sonic|magical|magic|extra|additional)\s+)?(?:damage|points? of damage)`, 'gi');
    for (const m of text.matchAll(dmg)) {
        at = m.index;
        if (/\b(?:cures?|heals?|restores?|regains?)\s+[^.]{0,32}$/i.test(text.slice(Math.max(0, m.index - 45), m.index))) continue;   // "cures 1d6+1 points of damage"
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
        const perM = /^\s*(?:per|for each|for every|a)\s+(?:(\d+|two|three|four|five)\s+)?(?:(?:caster|mage|cleric|druid|spellcaster|wizard|experience|shaman)\s+)?levels?\b/i.exec(after);
        const per = perM ? (perM[1] ? ` per ${perM[1]} levels` : ' per level') : /^\s*per\s+(?:round|turn)/i.test(after) ? ` per ${/round/i.test(after) ? 'round' : 'turn'}` : '';
        push(out.damage, `${m[1].replace(/\s+/g, '')}${m[2] && !/^(extra|additional|magic|magical)$/i.test(m[2]) ? ` ${m[2].toLowerCase().replace(/electrical/, 'electric')}` : ''}${per}`);
    }
    // Healing: "cures 1d6+1 points", "heals 2d6+2 hit points", "restores 1d4 hit points".
    const heal = new RegExp(String.raw`\b(?:cures?|heals?|restores?|regains?)\s+(?:[a-z]+\s+){0,5}?(${DICE}|\d+)\s*(?:\([^)]{0,12}\)\s*)?(?:points?|hit points?|hp)`, 'gi');
    for (const m of text.matchAll(heal)) (at = m.index, push(out.heal, `heals ${m[1].replace(/\s+/g, '')}`));
    const all = /\b(?:cures?|heals?) all\b/i.exec(text);
    if (!out.heal.length && all) { at = all.index; push(out.heal, 'heals all'); }

    // Saving throw: "save vs. spells for half", "may save vs. death ray to avoid", "no saving throw".
    const save = /\b(?:may\s+|must\s+|can\s+|each\s+\w+\s+may\s+)?(?:make\s+a\s+)?sav(?:e|es|ing throw)\s+(?:vs\.?|versus|against)\s+([a-z ]+?(?: or [a-z ]+?)?)(?=[.,;:)]|\s+(?:for|to|or|at|with|negates?|avoids?|halves?|and)\b)(?:\s+(?:at\s+)?([+−-]\d+))?(?:[^.]{0,40}?\b(half|negat\w*|avoid\w*|resist\w*|escape\w*|no effect))?/gi;
    for (const m of text.matchAll(save)) {
        at = m.index;
        const raw = m[1].trim().replace(/^(?:a|the)\s+/i, '').replace(/\s+/g, ' ').toLowerCase();
        const before = text.slice(Math.max(0, m.index - 45), m.index);
        if (/[+-]\d+\s+(?:bonus\s+|penalty\s+)?(?:to|on)\b[^.]*$/i.test(before)) continue;     // "+1 to ... saves vs. fear": a bonus
        // The save's name, then what it does: halves, negates, or "or be paralysed".
        const kindM = /^(death ray or poison|death ray|death|poison|magic wands|wands?|paralysis or turn to stone|paralysis|turn to stone|petrification|dragon breath|breath(?: weapons?)?|rods?,? staffs?,? or spells?|spells?|mental spells?|fear|magic)\b/.exec(raw);
        if (!kindM && raw.length > 22) continue;
        const kind = (kindM ? kindM[1] : raw).replace(/^turn$/, 'turn to stone');
        const rest = kindM ? raw.slice(kindM[1].length) : '';
        const tail = `${rest} ${m[3] || ''}`;
        const orBe = /\bor (?:be|is|are|become|becomes)\s+((?:made|rendered|left|struck|turned|knocked|put|sent)\s+[a-z]+|[a-z]+)/.exec(rest);
        const res = /half/i.test(tail) || (!rest && /\bhalf\b[^.]*$/i.test(before)) ? 'half'
            : /negat|avoid|resist|escape|no effect|unaffected/i.test(tail) || (!rest && /\b(?:avoid|negate|resist)\w*[^.]*$/i.test(before)) ? 'negates'
            : orBe ? `or ${orBe[1]}` : '';
        push(out.save, `save vs ${kind}${m[2] ? ` at ${m[2]}` : ''}${res ? (res.startsWith('or ') ? ` ${res}` : `: ${res}`) : ''}`);
    }
    const nos = /\bno saving throw\b|\bno save\b|without a saving throw/i.exec(text);
    if (nos) { at = nos.index; push(out.save, 'no save'); }

    // Bonuses and penalties: "+1 to all attack and damage rolls", "a -2 penalty to saving throws", "AC 2 better".
    const what = String.raw`(?:attack(?:s| rolls?)?|hit rolls?|damage(?: rolls?)?|AC|armou?r class|saving throws?|saves|morale|initiative|thac0|surprise|reaction)`;
    const mod = new RegExp(String.raw`([+-]\d+)\s+(?:bonus\s+|penalty\s+)?(?:to|on|in)\s+(?:all\s+|his\s+|her\s+|their\s+|its\s+|the\s+|enemies'\s+)?(${what}(?:(?:,\s*|\s+and\s+|\s+or\s+|\s*\/\s*)(?:all\s+)?${what})*)`, 'gi');
    for (const m of text.matchAll(mod)) (at = m.index, push(out.mods, `${m[1]} ${m[2].replace(/\s+rolls?\b/gi, '').replace(/saving throws?/i, 'saves').replace(/armou?r class/i, 'AC').replace(/\s+/g, ' ').toLowerCase().replace(/\bac\b/, 'AC').replace(/thac0/, 'THAC0')}`));
    const acBetter = /\b(?:AC|armou?r class)\s+(?:is\s+)?(\d+)\s+(better|worse)/i.exec(text) || /(\d+)\s+(?:points?\s+)?(better|worse)\s+(?:to\s+)?(?:AC|armou?r class)/i.exec(text);
    if (acBetter) at = acBetter.index;
    if (acBetter) push(out.mods, `AC ${acBetter[2].toLowerCase() === 'better' ? '-' : '+'}${acBetter[1]}`);

}

// Whether a spell matches a quick filter: 'damage', 'heal', 'save', 'mods'.
export function spellHas(spell, kind) {
    const f = spellFactsCached(spell);
    if (kind === 'reverse') return Boolean(f.reverse);
    return kind === 'damage' ? f.damage.length > 0 : kind === 'heal' ? f.heal.length > 0 : kind === 'save' ? f.save.some(s => s !== 'no save') : kind === 'mods' ? f.mods.length > 0 : true;
}

// Facts are read again only when a spell's text changes.
const factsCache = new Map();
export function spellFactsCached(spell) {
    const key = `${spell?.id || ''}|${spell?.description || ''}|${JSON.stringify(spell?.facts || '')}`;
    let f = factsCache.get(key);
    if (!f) { f = spellFacts(spell); factsCache.set(key, f); if (factsCache.size > 2000) factsCache.clear(); }
    return f;
}

export const SPELL_FILTERS = [['', 'All spells'], ['damage', 'Does damage'], ['heal', 'Heals'], ['save', 'Allows a save'], ['mods', 'Bonus or penalty'], ['reverse', 'Reversible']];
// ---- Numbers "per level", worked out for the caster's level ----------------------------------------
// "1d6 fire damage per caster level (max 20d6)" at level 6 is 6d6 fire damage; "6 turns + 1 turn per level
// of the caster" is 12 turns; "1 point per two caster levels" is 3 points; "60' + 10' per level" is 120'.
// Phrases tied to another level ("per level above 8th", "per level of difference", "of the deceased")
// are left alone, as is anything not read with confidence.
const WORD_N = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const PLURAL = { foot: 'feet', turn: 'turns', round: 'rounds', hour: 'hours', day: 'days', minute: 'minutes', week: 'weeks', month: 'months', year: 'years', mile: 'miles', yard: 'yards', point: 'points', pound: 'pounds' };
const UNIT_RE = String.raw`(?:'|"|%|\s*(?:feet|foot|ft\.?|yards?|miles?|rounds?|turns?|hours?|days?|minutes?|weeks?|months?|years?|cn|lbs?\.?|pounds?|hp|hit points?|points?)(?![a-z]))`;
const AMT_RE = String.raw`(\d+d\d+|\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|an?)`;
const PER_LEVEL_RE = new RegExp(
    String.raw`(?<![\w.])(?:(\d+d\d+|\d+(?:\.\d+)?)(\s*\([^)]{1,10}\))?(${UNIT_RE})?\s*\+\s*)?` +          // a base: "6 turns +", "1d6 (1-6) turns +"
    String.raw`(\+\s*)?${AMT_RE}(${UNIT_RE})?((?:\s+(?!per\b|for\b|each\b|every\b|and\b|or\b|to\b)[A-Za-z-]+){0,3}?)` + // the amount and its noun
    String.raw`\s+(?:per|for each|for every|each|every)\s+(?:(\d+|two|three|four|five|six)\s+)?(?:(?:caster|mage|cleric|druid|spellcaster|wizard|experience|shaman)\s+)?levels?` +
    String.raw`(?:\s+of\s+(?:the\s+)?(?:caster|spellcaster|cleric|druid|mage|magic-user|wizard|shaman|windsinger))?` +
    String.raw`(?![\w/]|\s+(?:above|beyond|over|below|under|of\b|difference|the\b|is\b|higher|lower))` +
    String.raw`(\s*\((?:max(?:imum)?\.?|up to)\s*(?:of\s+)?(\+?\s*\d+d\d+(?:\s*[+-]\s*\d+)?|\+?\s*\d+(?:\.\d+)?)[^)]*\))?`, 'gi');
const num = w => WORD_N[String(w).toLowerCase()] ?? Number(w);
const unitWord = (u, n) => {
    const t = String(u || '').trim();
    if (!t || /^['"%]$/.test(t)) return t;
    if (/^(?:cn|hp|lbs?\.?|ft\.?)$/i.test(t)) return ` ${t}`;           // abbreviations stay as they are
    const sing = t.toLowerCase().replace(/^feet$/, 'foot').replace(/s$/, '').replace(/^hit point$/, 'hit point');
    const word = n === 1 ? sing : (PLURAL[sing] || (/s$/.test(t) ? t : `${t}s`));
    return ` ${/^hit point/.test(sing) ? (n === 1 ? 'hit point' : 'hit points') : word}`;
};
// Every per-level phrase in a text: where it is, and what it comes to at `level`.
export function perLevelScan(text, level) {
    const L = Math.floor(Number(level) || 0);
    const t = String(text || '');
    if (L < 1 || !/\blevel/i.test(t)) return [];
    const out = [];
    for (const m of t.matchAll(PER_LEVEL_RE)) {
        const [whole, base, baseParen, baseUnit, sign, amt, unit, words, every, , capRaw] = m;
        const times = Math.floor(L / (every ? num(every) : 1));
        const unitN = String(unit || '').trim().toLowerCase().replace(/s$/, '').replace('feet', 'foot');
        const baseUnitN = String(baseUnit || '').trim().toLowerCase().replace(/s$/, '').replace('feet', 'foot');
        const cap = capRaw ? capRaw.replace(/\s+/g, '') : '';
        let res;
        const dice = /^(\d+)d(\d+)$/i.exec(amt);
        if (dice) {
            let n = Number(dice[1]) * times;
            const capD = /^\+?(\d+)d(\d+)$/i.exec(cap);
            if (capD && capD[2] === dice[2]) n = Math.min(n, Number(capD[1]));
            res = `${base ? `${base}+` : ''}${n}d${dice[2]}${unit ? unitWord(unit, n) : ''}`;
        } else {
            let v = num(amt) * times;
            if (!Number.isFinite(v)) continue;
            const capPlus = /^\+(\d+(?:\.\d+)?)$/.exec(cap) || /^\d+d\d+[+-](\d+)$/i.exec(cap);
            const capTotal = !capPlus && /^(\d+(?:\.\d+)?)$/.exec(cap);
            if (capPlus) v = Math.min(v, Number(capPlus[1]));
            // "1d6 + 1 point of damage per caster level": the whole roll is per level (20d6+20 at 20th).
            // "1d6 hp + 2 hp per level" (a unit on each part) is one roll plus a bonus per level. When the
            // text gives a maximum, it decides: "max 20d6 +20" is the whole roll, "max 1d6 +10" the bonus.
            const bd = base && /^(\d+)d(\d+)$/i.exec(base);
            const capD = /^(\d+)d(\d+)/i.exec(cap);
            const wholeRoll = bd && !baseParen && !baseUnit && (capD ? Number(capD[1]) !== Number(bd[1]) : true);
            if (wholeRoll) {
                let n = Number(bd[1]) * times;
                if (capD && capD[2] === bd[2]) n = Math.min(n, Number(capD[1]));
                res = `${n}d${bd[2]}+${v}${unitWord(unit, v)}`;
            } else if (base && /d/i.test(base)) res = `${base}+${v}${unitWord(unit || baseUnit, v)}`;
            else if (base && (!unit || !baseUnit || unitN === baseUnitN)) {
                let total = Number(base) + v;
                if (capTotal) total = Math.min(total, Number(capTotal[1]));
                res = `${total}${unitWord(unit || baseUnit, total)}`;
            } else if (base) res = `${base}${unitWord(baseUnit, Number(base))} + ${v}${unitWord(unit, v)}`;
            else {
                if (capTotal) v = Math.min(v, Number(capTotal[1]));
                res = `${sign ? '+' : ''}${v}${unitWord(unit, v)}`;
            }
        }
        // "one arrow per level" is 6 arrows: the counted thing takes a plural (the word before "of", else the last).
        let noun = words || '';
        const count = dice ? 2 : Number((/(\d+(?:\.\d+)?)\D*$/.exec(res) || [])[1]);
        if (noun && !unit && count !== 1) {
            const ws = noun.trim().split(/\s+/); const k = ws.indexOf('of') > 0 ? ws.indexOf('of') - 1 : ws.length - 1;
            const w = ws[k];
            if (w && !/s$/i.test(w) && !/^[A-Z]{2,}$/.test(w) && !/^(?:damage|fire|cold|acid|electrical|energy|weight|metal|water|food|feet|people|men|women|children|xp|mph|gold|silver|cubic)$/i.test(w)) ws[k] = /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
            noun = ` ${ws.join(' ')}`;
        }
        out.push({ i: m.index, j: m.index + whole.length, rule: whole.trim(), out: `${res}${noun}`.trim(), level: L });
    }
    // "For every 5 caster levels, 2 more missiles are created (3 at level 6, 5 at level 11...)": the count
    // at this level, from the first example given (or 1 to start with, adding at every full step).
    const more = /\bfor every (\d+|two|three|four|five|six) (?:(?:caster|mage|cleric|druid|spellcaster|experience) )?levels?,? (\d+|one|two|three|four|five) (?:more|additional|extra) ([a-z]+)(?:[^(.]*\((\d+) at level (\d+))?/gi;
    for (const m of t.matchAll(more)) {
        const step = num(m[1]), add = num(m[2]);
        const firstN = m[4] ? Number(m[4]) : null, firstL = m[5] ? Number(m[5]) : null;
        const n = firstN !== null ? (L >= firstL ? firstN + add * Math.floor((L - firstL) / step) : firstN - add) : 1 + add * Math.floor(L / step);
        if (!Number.isFinite(n) || n < 1) continue;
        const noun = n === 1 ? m[3].replace(/s$/, '') : m[3];
        let j = m.index + m[0].length;
        if (m[4]) { const close = t.indexOf(')', j); if (close > 0 && close - j < 80) j = close + 1; }   // after the examples in brackets
        out.push({ i: m.index, j, rule: m[0].trim(), out: `${n} ${noun}`, level: L, count: true });
    }
    return out.sort((a, b) => a.i - b.i);
}
// A short text ("1 round per level of the caster") with its per-level numbers worked out ("6 rounds").
export function perLevelText(text, level) {
    const hits = perLevelScan(text, level);
    if (!hits.length) return String(text || '');
    let s = String(text), shift = 0;
    for (const h of hits) { s = s.slice(0, h.i + shift) + h.out + s.slice(h.j + shift); shift += h.out.length - (h.j - h.i); }
    return s;
}
// A per-level damage or healing tag worked out: the amount, with the cap its sentence gives.
function levelTag(x, level) {
    if (!level || !/\bper\b[^]*\blevels?\b/i.test(x.t)) return null;
    const dice = (/^(?:heals\s+)?(\d+d\d+)/i.exec(x.t) || [])[1];
    const fromSentence = dice && perLevelScan(x.s, level).find(h => h.rule.toLowerCase().startsWith(dice.toLowerCase()));
    const out = fromSentence ? fromSentence.out.replace(/\s+(?:points?\s+of\s+)?damage\b.*$/i, '').replace(/\s+points?$/i, '') : perLevelText(x.t, level);
    if (!out || out === x.t) return null;
    return { t: `${/^heals/i.test(x.t) && !/^heals/i.test(out) ? 'heals ' : ''}${out}`, s: `${x.t} at level ${level}${fromSentence ? '' : ''}: ${x.s}` };
}
// The line under a spell's name: range and duration, then the facts as small tags.
// With `level` (the caster's level for this spellbook), numbers given per level are worked out.
// ---- Area of effect: "40' sphere", "cone 60'", "line 60' × 5'", "20' cube" ---------------------------
// Read from the Effect line (or else the text), after any per-level size is worked out.
const FT = String.raw`(\d[\d,]*(?:\.\d+)?)\s*-?\s*(?:'|’|feet|foot|ft\.?)(?:[-\s](?:feet|foot)(?![a-z]))?`;
function readArea(text) {
    const t = clean(text);
    if (!t) return '';
    let m;
    if (/\bcone\b/i.test(t)) {
        if ((m = new RegExp(String.raw`${FT}\s*long,?\s*(?:and\s+|by\s+)?${FT}\s*wide`, 'i').exec(t))) return `cone ${m[1]}' × ${m[2]}'`;
        m = new RegExp(String.raw`${FT}\s*long`, 'i').exec(t) || /\bwide at (\d+)\s*(?:'|feet)/i.exec(t) || new RegExp(String.raw`cone[^.]{0,30}?${FT}`, 'i').exec(t);
        return `cone${m ? ` ${m[1]}'` : ''}`;
    }
    if ((m = new RegExp(String.raw`${FT}\s*long,?\s*(?:and\s+|by\s+)?${FT}\s*wide`, 'i').exec(t))) return `line ${m[1]}' × ${m[2]}'`;
    if ((m = new RegExp(String.raw`${FT}\s*x\s*${FT}\s*x\s*${FT}`, 'i').exec(t))) return `${m[1]}' × ${m[2]}' × ${m[3]}'`;
    if ((m = new RegExp(String.raw`${FT}\s*(?:sided\s+|per side\s+)?cube|cube\s+(?:of\s+)?${FT}`, 'i').exec(t))) return `${m[1] || m[2]}' cube`;
    if ((m = new RegExp(String.raw`${FT}\s*(diameter|radius|across)`, 'i').exec(t))) {
        const sphere = /\b(?:sphere|ball|fireball|globe|volume)\b/i.test(t);
        const radius = m[2].toLowerCase() === 'radius';
        return sphere ? `${m[1]}'${radius ? ' radius' : ''} sphere` : `${m[1]}' ${radius ? 'radius' : 'across'}`;
    }
    if ((m = new RegExp(String.raw`${FT}\s*square`, 'i').exec(t))) return `${m[1]}' square`;
    if ((m = /([\d,]+)\s*(?:square feet|sq\.?\s?ft|ft2|ft²)/i.exec(t))) return `${m[1]} sq ft`;
    return '';
}
export function spellArea(spell, level = 0) {
    const text = perLevelText(clean(spell?.description), level);
    const fromEffect = readArea(perLevelText(spell?.effect || '', level));
    if (fromEffect === 'cone') {     // a cone with no length on the Effect line: the text may give it
        const len = new RegExp(String.raw`cone[^.]{0,60}?${FT}\s*long|${FT}\s*long[^.]{0,20}cone`, 'i').exec(text);
        if (len) return { t: `cone ${len[1] || len[2]}'`, s: `Effect: ${spell.effect}` };
    }
    if (fromEffect) return { t: fromEffect, s: `Effect: ${spell.effect}` };
    // The text: only a sentence that is plainly about the spell's area (not a creature's statistics).
    for (const sentence of text.split(ENDS)) {
        if (!/\b(?:sphere|ball|cone|cube|bolt|line|area|radius|diameter|across|burst|explodes?|wall|cloud|circle)\b/i.test(sentence)) continue;
        if (/\b(?:range|detects?|sees?|within\s+\d+\S*\s+of\s+the\s+caster)\b|\bAC\s*[–-]?\d|\bHD\s*\d|\bMV\s*\d|Duration:/i.test(sentence)) continue;
        const a = readArea(sentence);
        if (a) return { t: a, s: sentence.trim() };
    }
    return null;
}

// The line under a spell's name: range and duration, then the facts as small tags.
// With `level` (the caster's level for this spellbook), numbers given per level are worked out.
// `reversed`: the reversed spell's facts are shown instead. `revAction`: makes the ↺ tag a switch.
// `oneLine`: just the key number and the save, for the one-line view.
export function spellGlanceHtml(spell, { compact = false, level = 0, reversed = false, revAction = '', oneLine = false } = {}) {
    const E = v => escapeHtml(String(v ?? ''));
    const f = spellFactsCached(spell);
    const src = reversed && f.reverse ? f.rev : f;
    const tag = (cls, x) => { const lv = levelTag(x, level); const y = lv || x; return `<span class="sf-tag ${cls}${lv ? ' sf-at-level' : ''}" title="${E(y.s)}">${E(y.t)}${cls === 'sf-dmg' ? ' damage' : ''}</span>`; };
    const counts = level && !(reversed && f.reverse) ? perLevelScan(clean(spell?.description), level).filter(h => h.count)
        .map(h => `<span class="sf-tag sf-count sf-at-level" title="${E(`${h.rule}… (at level ${h.level})`)}">${E(h.out)}</span>`) : [];
    const area = compact || oneLine ? null : spellArea(spell, level);
    const areaTag = area ? `<span class="sf-tag sf-area" title="${E(`Area: ${area.s}`)}">${E(area.t)}</span>` : '';
    // The ↺ tag: what the reverse is (and does); with revAction, a button that switches the spell over.
    let rev = '';
    if (f.reverse) {
        const revBits = [...f.rev.damage.map(x => ({ ...x, t: `${x.t} damage` })), ...f.rev.heal, ...f.rev.save, ...f.rev.mods];
        const label = reversed ? `↺ ${spell.name}` : `↺ ${f.reverse}${revBits.length && !compact && !oneLine ? `: ${revBits.map(x => x.t).join(', ')}` : ''}`;
        const short = oneLine ? '↺' : label;
        if (revAction) {
            const tip = reversed ? `Reversed: prepared as ${f.reverse}. Click to switch back to ${spell.name}.` : `Reversible. Click if you prepare it reversed, as ${f.reverse}: its name and numbers are shown instead.`;
            rev = `<button type="button" class="sf-tag sf-rev sf-rev-btn${reversed ? ' on' : ''}" data-on-click="${E(revAction)}" aria-pressed="${reversed}" title="${E(tip)}">${E(short)}</button>`;
        } else rev = `<span class="sf-tag sf-rev" title="${E(revBits.map(x => x.s)[0] || `Reversible: ${f.reverse}`)}">${E(short)}</span>`;
    }
    if (oneLine) {
        // The key number (damage, else healing, else a bonus) and the save, kept short; the full wording
        // is in the tag's tooltip and in the spell when it is opened.
        const countHit = level && !(reversed && f.reverse) ? perLevelScan(clean(spell?.description), level).find(h => h.count) : null;
        const n = countHit ? (/^(\d+)/.exec(countHit.out) || [])[1] : '';
        let key = '';
        if (src.damage[0]) {
            const lv = levelTag(src.damage[0], level); const y = lv || src.damage[0];
            key = `<span class="sf-tag sf-dmg${lv || n ? ' sf-at-level' : ''}" title="${E(`${n ? `${countHit.out}, each ` : ''}${y.t} damage. ${y.s}`)}">${E(`${n ? `${n}× ` : ''}${y.t}`)}</span>`;
        } else if (src.heal[0]) key = tag('sf-heal', src.heal[0]);
        else if (src.mods[0]) key = tag('sf-mod', src.mods[0]);
        let save = '';
        if (src.save[0]) {
            const st = String(src.save[0].t);
            const short = st === 'no save' ? 'no save' : st.replace(/^save vs /, 'save ').replace(/death ray(?: or poison)?|poison/, 'death').replace(/magic wands?|wands?/, 'wands')
                .replace(/paralysis(?: or turn to stone)?|turn to stone|petrification/, 'paralysis').replace(/dragon breath|breath(?: weapons?)?/, 'breath')
                .replace(/rods?,? staffs?,? or spells?|spells?/, 'spells').replace(/:\s*half$/, ' ½').replace(/:\s*negates$/, ' negates').replace(/\s+or\s+.*$/, '');
            save = `<span class="sf-tag sf-save" title="${E(`${st}. ${src.save[0].s}`)}">${E(short)}</span>`;
        }
        const bits = [key, save, rev].filter(Boolean);
        return bits.length ? `<span class="sf-glance sf-inline">${bits.join('')}</span>` : '';
    }
    const tags = [
        ...counts,
        ...src.damage.map(x => tag('sf-dmg', x)),
        ...src.heal.map(x => tag('sf-heal', x)),
        ...src.save.map(x => tag('sf-save', x)),
        ...src.mods.map(x => tag('sf-mod', x)),
        areaTag,
    ].filter(Boolean);
    const metaOf = (v, what) => { const w = perLevelText(v, level); return `<span class="sf-meta${w !== v ? ' sf-at-level' : ''}" title="${E(w !== v ? `${what}: ${v} (at level ${Math.floor(level)})` : what)}">${E(w)}</span>`; };
    const meta = compact ? [] : [spell.range ? metaOf(spell.range, 'Range') : '', spell.duration ? metaOf(spell.duration, 'Duration') : ''].filter(Boolean);
    if (!meta.length && !tags.length && !rev) return '';
    if (compact) return `<div class="sf-glance">${tags.join('')}${rev}</div>`;
    // Full list: range and duration on one line, the tags on their own line under it.
    // The dots are drawn in CSS so that a line which wraps never starts with one.
    const metaLine = meta.length ? `<div class="sf-meta-line"><div>${meta.join('')}</div></div>` : '';
    const tagLine = tags.length || rev ? `<div class="sf-tags">${tags.join('')}${rev}</div>` : '';
    return `<div class="sf-glance sf-stack">${metaLine}${tagLine}</div>`;
}
// The spell's text with its numbers marked: dice, saving throws, bonuses and penalties.
export function spellTextHtml(text, level = 0) {
    const raw = String(text || '');
    const hits = perLevelScan(raw, level);
    if (hits.length) {
        let html = '', at = 0;
        for (const x of hits) { html += markSpellText(escapeHtml(raw.slice(at, x.j))) + ` <span class="sf-lv" title="At caster level ${x.level}">= ${escapeHtml(x.out)}</span>`; at = x.j; }
        return html + markSpellText(escapeHtml(raw.slice(at)));
    }
    return markSpellText(escapeHtml(raw));
}
function markSpellText(h) {
    h = h.replace(/\b(\d+d\d+(?:\s*[+−-]\s*\d+)?)/g, '<mark class="sf-hl sf-hl-dice">$1</mark>');
    h = h.replace(/\b(sav(?:e|es|ing throws?)\s+(?:vs\.?|versus|against)\s+[a-z]+(?:\s(?:ray|wands?|breath|stone|spells?|poison|paralysis|magic))?)/gi, '<mark class="sf-hl sf-hl-save">$1</mark>');
    h = h.replace(/\b(no saving throw|no save)\b/gi, '<mark class="sf-hl sf-hl-save">$1</mark>');
    h = h.replace(/(^|[\s(])([+−-]\d+)(?=\s+(?:bonus|penalty|to|on)\b)/g, '$1<mark class="sf-hl sf-hl-mod">$2</mark>');
    return h;
}
