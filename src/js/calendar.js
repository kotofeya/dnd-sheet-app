import { warriorClass, warriorProgress, warriorCanStudy, warriorStudyDays, warriorStudyActive, warriorResearchAllowed } from './warrior-rules.js';
import { campaignRecovery, campaignHealing, campaignRecoveryHint } from './campaign-rules.js';
// js/calendar.js — the game calendar and clock (Mystara's Thyatian calendar).
// 12 months of 28 days (336 days a year), weeks of 7 days, so every month and year starts on Lunadain.
// Months, holidays and seasons: Dawn of the Emperors, Players' Guide to Thyatis pp. 17-18.
// Shadow elf calendar: GAZ13 The Shadow Elves p. 36. Natural healing: Dark Dungeons p. 143.
// The calendar counts whole days (no time of day). Internally the date is stored as seconds since
// 1 Nuwmont, 0 AC, always on the start of a day.

import { restoreForgePools } from './forge-options.js';
import { afterEquipChange } from './paperdoll.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    clampInt, debouncedSave, escapeHtml, jsStr, registerModalCloser, safeSetVal, sheetAlert,
    sheetConfirm, sheetToast
} from './state.js';
import { getCasterProfiles, restSpellbook } from './magic.js';
import { addChronicleEntry } from './chronicle.js';
import { RESEARCH_KINDS } from './arcana-rules.js';
import { arcanaTimePassed, craftStudyAddDays } from './arcana-school.js';
import { researchTimePassed, researchWorkDays } from './arcana-research.js';
import { renderArcana } from './arcana.js';
import { activeParty, partyData, setPartyData } from './party.js';
import { compLog, monthlyCost, renderCompanions } from './companions.js';
import {
    holdingsDue, holdingsLog, holdingsPay, householdBills, monthlyPaySource, paySourceFunds,
    paySourceLabel, paySourceSelect, renderHoldings
} from './holdings.js';
import { everydayTimePassed } from './everyday.js';
import { loadCharacterToUI, saveChanges } from './app.js';
import { birthdayOf, notesFormModal, renderBirthday, syncBirthdayAge } from './notes.js';
import { patchHtml } from './morph.js';
import { artifactsBlocking, artifactsTimePassed } from './artifacts.js';


export const CAL_MONTHS = ['Nuwmont', 'Vatermont', 'Thaumont', 'Flaurmont', 'Yarthmont', 'Klarmont', 'Felmont', 'Fyrmont', 'Ambyrmont', 'Sviftmont', 'Eirmont', 'Kaldmont'];
export const CAL_WEEKDAYS = ['Lunadain', 'Gromdain', 'Tserdain', 'Moldain', 'Nytdain', 'Loshdain', 'Soladain'];
export const CAL_SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter'];
// GAZ13 names 15 months for a 14-month year; its own worked example (day 101 = 5th of Crystals) omits "Name".
export const SHADOW_ELF_MONTHS = ['Gathering', 'Refuge', 'Stone', 'Shaman', 'Crystals', 'Birth', 'Wanderers', 'Temple', 'Food', 'Days', 'Army', 'King', 'Others', 'Bounty'];
export const CAL = { ROUND: 10, TURN: 600, HOUR: 3600, DAY: 86400, WEEK: 7 * 86400, MONTH: 28 * 86400, YEAR: 336 * 86400 };
// The Mystaran zodiac, one House per Thyatian month (Alphatian month names alongside).
// Kit Navarro, "Arcana Mystara: The Mystaran Zodiac", The Vaults of Pandius (pandius.com/mzodiac.html).
export const CAL_ZODIAC = [
    { sign: 'Manticore', alphatian: 'Nyxmir', glyph: 'barbed wings and tail', rulers: 'Vanya, Planet of Ventures (Thyatian); Rathanos, Planet of Ardor (Alphatian)', virtues: 'bold, brave and cunning', flaws: 'short-tempered, violent, always looking for a fight' },
    { sign: 'Hydra', alphatian: 'Amphimir', glyph: 'many heads', rulers: 'Asterius, Alphaks', virtues: 'resourceful and shrewd; weighs many options and spots opportunities early', flaws: 'self-centred and greedy for the sake of self-preservation' },
    { sign: 'Centaur', alphatian: 'Alphamir', glyph: 'bow and arrow', rulers: 'Ixion, the Sun (life, birth and beginnings)', virtues: 'vigorous, strong and generous', flaws: 'egotistic, overly dramatic, extravagant, a spendthrift' },
    { sign: 'Basilisk', alphatian: 'Sulamir', glyph: 'crowned six-legged lizard', rulers: 'Valerias (love and romance)', virtues: 'passionate, robust, enthusiastic, an inspiring leader', flaws: 'overzealous, obsessive, domineering' },
    { sign: 'Chimera', alphatian: 'Sudmir', glyph: 'three heads on one body', rulers: 'Valerias (ancient); Patera, the Dark Moon (modern)', virtues: 'earthy confidence, enjoys material pleasures, a charismatic mystique', flaws: 'heedless, hedonistic, possessive, can seem aloof' },
    { sign: 'Gorgon', alphatian: 'Vertmir', glyph: 'bull\'s head with horns', rulers: 'Matera, the Moon (mind and consciousness)', virtues: 'reserved, quiet, studious', flaws: 'reclusive, inexpressive, prefers study to action' },
    { sign: 'Griffon', alphatian: 'Islamir', glyph: 'eagle\'s head and lion\'s body, wings poised for flight', rulers: 'Khoronus, Planet of Time', virtues: 'calm, warm, practical and steadfast', flaws: 'banal, fatalistic, resistant to change' },
    { sign: 'Dragon', alphatian: 'Andrumir', glyph: 'dragon taking wing', rulers: 'Khoronus (constancy) and Ordana (transformation)', virtues: 'independent, detached from worldly things, a keen sense of time, ambitious', flaws: 'impersonal, cold, antisocial' },
    { sign: 'Salamander', alphatian: 'Cyprimir', glyph: 'two salamanders, of fire and frost, moving apart', rulers: 'Tarastia (justice, revenge, punishment and reward)', virtues: 'calm, practical, sees both sides of an issue', flaws: 'overly critical, wishy-washy, miserly' },
    { sign: 'Pegasus', alphatian: 'Hastmir', glyph: 'winged horse', rulers: 'Asterius (thoughts, ideas, opportunities) and Alphatia (imagination, creativity)', virtues: 'enterprising, creative, fun, unafraid of risk', flaws: 'reckless and fickle; projects stay flights of fancy' },
    { sign: 'Warrior', alphatian: 'Eimir', glyph: 'helmet', rulers: 'Rathanos (Alphatian) or Vanya (Thyatian); later also Protius', virtues: 'courageous, astute, efficient; with Protius, wise and purposeful', flaws: 'jaded, heartless in its efficiency' },
    { sign: 'Giant', alphatian: 'Burymir', glyph: 'titan with a ploughshare', rulers: 'Tarastia (law) and Thanatos', virtues: 'strong, steadfast, a stubborn survivor', flaws: 'selfish, even more than the Salamander' },
];
export function zodiacOf(month) { return CAL_ZODIAC[((Number(month) % 12) + 12) % 12] || null; }
export function zodiacText(z) { return z ? `House of the ${z.sign} (${z.glyph}). Ruled by ${z.rulers}. At best ${z.virtues}; at worst ${z.flaws}.` : ''; }

// Thyatian holidays (month index, first day, last day).
export const CAL_HOLIDAYS = [
    [0, 1, 7, 'New Year and the Winter Festivals (also the Crowning of Zendrolion I)'],
    [1, 22, 28, 'Late Vatermont: the port of Thyatis declares the Shipping Season open (the exact day varies)'],
    [2, 1, 1, 'First day of Spring; planting begins'],
    [3, 22, 22, 'Birthday of Emperor Thincol I: games, parades, gold for the poor'],
    [5, 1, 1, 'First day of Summer'],
    [5, 15, 21, 'Kerendan Days of the Hoof: races, jousts and horse fairs'],
    [6, 15, 15, 'Day of Valerias: romance, betrothals and duels for love'],
    [8, 1, 1, 'First day of Autumn'],
    [9, 8, 8, 'Vanya\'s Day: gifts, feasting, and only duels to the death'],
    [10, 22, 22, 'Protius\' Day: end of the shipping season'],
    [11, 1, 1, 'First day of Winter'],
    [11, 15, 21, 'Footman\'s Games: tournaments, fairs and bazaars'],
];

// ---------------------------------------------------------------------------
export function calendarState(ch = currentCharacter) {
    if (!ch) return null;
    if (!ch.calendar || typeof ch.calendar !== 'object') ch.calendar = {};
    const c = ch.calendar;
    if (!Number.isFinite(Number(c.t))) c.t = 1000 * CAL.YEAR;     // 1 Nuwmont 1000 AC
    c.t = Math.floor(Number(c.t) / CAL.DAY) * CAL.DAY;           // whole days only
    // Bills start with the next month after the calendar is first used.
    if (c.wagesMonth === undefined) c.wagesMonth = calParts(c.t).monthAbs;
    if (c.dominionMonth === undefined) c.dominionMonth = calParts(c.t).monthAbs;
    if (!Array.isArray(c.timers)) c.timers = [];
    if (c.downtime!=null && !Array.isArray(c.downtime)) delete c.downtime;
    if (!Array.isArray(c.events)) c.events = [];
    if (!c.settings || typeof c.settings !== 'object') c.settings = { heal: true, age: true, shadowElf: false };
    return c;
}
// The date was set by hand (not lived through): bills and dominion accounts start again from the new month.
export function rebaseCalendarBills(c) {
    const m = calParts(c.t).monthAbs;
    ['wagesMonth', 'holdingsMonth', 'dominionMonth'].forEach(k => { if (c[k] === undefined || Number(c[k]) < m) c[k] = m; });
}
export function calParts(t) {
    const year = Math.floor(t / CAL.YEAR);
    let rem = t - year * CAL.YEAR;
    const doy = Math.floor(rem / CAL.DAY);
    rem -= doy * CAL.DAY;
    const month = Math.floor(doy / 28);
    return {
        year, doy, month, day: doy % 28 + 1, weekday: doy % 7,
        hour: Math.floor(rem / 3600), minute: Math.floor((rem % 3600) / 60), second: rem % 60,
        monthAbs: year * 12 + month, dayAbs: Math.floor(t / CAL.DAY),
    };
}
export function downtimeSchedule(queue,now) {
    let cursor=now;
    return queue.map(block=>{
        const start=cursor;
        if (!block.paused) cursor+=block.days*CAL.DAY;
        return {block,start,end:cursor};
    });
}

export function calMoon(day) {
    // Matera is full on the 15th (Dawn of the Emperors: the Day of Valerias, 15 Felmont, is a full moon).
    if (day >= 13 && day <= 17) return 'Full moon';
    if (day <= 2 || day >= 27) return 'New moon';
    if (day >= 6 && day <= 10) return 'First quarter';
    if (day >= 20 && day <= 24) return 'Last quarter';
    return day < 15 ? 'Waxing moon' : 'Waning moon';
}
export const pad2 = n => String(n).padStart(2, '0');
export function calDateText(p, long = true) {
    return `${long ? CAL_WEEKDAYS[p.weekday] + ', ' : ''}${p.day} ${CAL_MONTHS[p.month]} ${p.year} AC`;
}
export function shadowElfDateText(p) {
    return `${p.doy % 24 + 1} of the Month of ${SHADOW_ELF_MONTHS[Math.floor(p.doy / 24)]}, year ${p.year + 1105}`;
}
// Short in-game date for log entries and the journal (e.g. "17 Thaumont 1000 AC").
export function gameDateText() {
    if (!currentCharacter) return '';
    return calDateText(calParts(calendarState().t), false);
}
export function holidaysOn(month, day, year) {
    const c = calendarState();
    const fixed = CAL_HOLIDAYS.filter(h => h[0] === month && day >= h[1] && day <= h[2]).map(h => ({ name: h[3], fixed: true }));
    const own = (c?.events || []).filter(e => Number(e.month) === month && Number(e.day) === day && (!e.year || Number(e.year) === year)).map(e => ({ name: e.name, id: e.id }));
    const b = typeof birthdayOf === 'function' ? birthdayOf() : null;
    const bday = b && b.month === month && b.day === day && (b.year === null || year >= b.year)
        ? [{ name: `${currentCharacter.name || 'The character'}'s birthday${b.year !== null && year > b.year ? ` (${year - b.year})` : ''}`, birthday: true }] : [];
    return [...bday, ...fixed, ...own];
}
export function formatDuration(secs) {
    // Less than a day: hours and turns (artifact powers, lights...).
    if (secs > 0 && secs < CAL.DAY) {
        const h = Math.floor(secs / CAL.HOUR), t = Math.round((secs % CAL.HOUR) / CAL.TURN);
        const parts = [h ? `${h} hour${h === 1 ? '' : 's'}` : '', t ? `${t} turn${t === 1 ? '' : 's'}` : ''].filter(Boolean);
        return parts.join(' and ') || `${Math.round(secs / CAL.ROUND)} rounds`;
    }
    const d = Math.max(0, Math.round(secs / CAL.DAY));
    if (d >= 28 && d % 28 === 0) { const m = d / 28; return `${m} month${m === 1 ? '' : 's'}`; }
    if (d >= 7 && d % 7 === 0) { const w = d / 7; return `${w} week${w === 1 ? '' : 's'}`; }
    return `${d} day${d === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------------------
// What is due: monthly wages and dominion accounts, weapon training, studies, expired timers.
export function calendarDue() {
    const ch = currentCharacter;
    if (!ch) return [];
    const c = calendarState();
    const p = calParts(c.t);
    /** @type {{ text: string, tab?: string, timer?: string }[]} */
    const due = [];
    const wages = typeof monthlyCost === 'function' && Array.isArray(ch.companions) ? ch.companions.reduce((s, x) => s + monthlyCost(x), 0) : 0;
    const wMonths = c.wagesMonth === undefined ? 1 : p.monthAbs - c.wagesMonth;
    if (wages > 0 && wMonths > 0) due.push({ text: wMonths > 1 ? `Wages owed for ${wMonths} months: ${(wages * wMonths).toLocaleString('en-US')} gp` : `Wages for ${CAL_MONTHS[p.month]}: ${wages.toLocaleString('en-US')} gp`, tab: 'tab-companions' });
    if (ch.dominion?.has && (c.dominionMonth === undefined || c.dominionMonth < p.monthAbs)) due.push({ text: 'Dominion accounts for the month', tab: 'tab-dominion' });
    const tr = ch.weaponTraining?.active;
    if (tr) {
        const weeksSince = c.trainingWeekT !== undefined ? Math.floor((c.t - c.trainingWeekT) / CAL.WEEK) : 0;
        if (weeksSince >= 1) due.push({ text: `Weapon training: ${weeksSince} week${weeksSince > 1 ? 's' : ''} passed since the last training week`, tab: 'tab-combat' });
    }
    c.timers.filter(x => x.ends <= c.t).forEach(x => due.push({ text: `${x.name}: time is up`, timer: x.id }));
    if (typeof holdingsDue === 'function') due.push(...holdingsDue());
    return due;
}
export function activeStudies() {
    const a = currentCharacter?.arcana;
    if (!a) return [];
    /** @type {{ key: string, label: string, auto?: boolean, add: (n: number) => string | void }[]} */
    const out = [];
    // Research counted by the calendar is ticked by default (untick it if you were away); by hand, unticked.
    (a.research || []).filter(r => warriorResearchAllowed(currentCharacter) && r.status === 'active' && !(r.counting !== 'hand' && r.paused)).forEach(r => out.push({ key: `research:${r.id}`, label: `Research: ${r.name || r.kind}`, auto: r.counting !== 'hand',
        add: n => {
            if (typeof researchWorkDays !== 'function') { r.days = (Number(r.days) || 0) + n; return; }
            const done = researchWorkDays(r, n);
            const what = `research on ${r.name || (typeof RESEARCH_KINDS !== 'undefined' ? RESEARCH_KINDS[r.kind] : r.kind)}`;
            return done < n ? `+${done} day${done === 1 ? '' : 's'} to ${what}; the money ran out after that` : `+${n} day${n > 1 ? 's' : ''} to ${what}`;
        } }));
    if (a.craft?.study) out.push({ key: 'craft', label: 'Secret craft study', add: n => {
        if (typeof craftStudyAddDays !== 'function') { a.craft.study.days = (Number(a.craft.study.days) || 0) + n; return; }
        const r = craftStudyAddDays(n);
        return r.short ? `+${r.added} day${r.added === 1 ? '' : 's'} to secret craft study; not enough money for the fee after that` : `+${r.added} day${r.added === 1 ? '' : 's'} to secret craft study`;
    } });
    if (warriorClass(currentCharacter)) {
        const p=warriorProgress(currentCharacter);
        if (p.pending && p.days<p.required && a.mentor?.name && warriorCanStudy(currentCharacter)) {
            out.push({key:'apprenticeship',label:'Arcane apprenticeship',add:n=>{
                a.mentor.days=Math.min(p.required,(Number(a.mentor.days)||0)+n);
            }});
        }
    }
    for (const s of a.mentor?.spells || []) {
        const limit=warriorStudyDays(s);
        if (s.status!=='studying' || !warriorStudyActive(currentCharacter,s) || s.days>=limit) continue;
        out.push({key:'mentor:'+s.id,label:(s.method==='research'?'Writing ':'Learning ')+s.name,
            add:n=>{s.days=Math.min(limit,(Number(s.days)||0)+n);}});
    }
    return out;
}

// ---------------------------------------------------------------------------
// Passing time
// opts: { rest: bool (full rest), studies: [keys], recoverSpells: bool, quiet: bool }
export async function advanceTime(secs, opts = {}) {
    const ch = currentCharacter;
    if (!ch || !(secs > 0)) return;
    // Undo: a deep copy of the whole character as it was before time passed (pending edits written first).
    let undoSnap = null;
    if (!opts.quiet && opts.undo !== false) {
        if (typeof debouncedSave?.flush === 'function') { try { debouncedSave.flush(); } catch (e) { console.error(e); } }
        try { undoSnap = JSON.stringify(ch); } catch (e) { undoSnap = null; }
    }
    const c = calendarState();
    const before = calParts(c.t);
    const dueBefore = new Set(calendarDue().map(d => d.text));
    c.t += Math.round(secs);
    const after = calParts(c.t);
    const notes = [];

    // Dark Dungeons p. 143 supplies the default rates when there is no campaign override.
    const mornings = after.dayAbs - before.dayAbs;
    restoreForgePools(ch, mornings);
    const noHeal = mornings > 0 ? artifactsBlocking('noNaturalHeal') : [];
    const dailyHp = campaignHealing(ch,opts.rest);
    if (dailyHp && noHeal.length && c.settings.heal && ch.hitPoints && (Number(ch.hitPoints.current) || 0) < (Number(ch.hitPoints.maximum) || 0)) notes.push(`no natural healing (${noHeal.join(', ')})`);
    if (dailyHp && c.settings.heal && mornings > 0 && ch.hitPoints && !noHeal.length) {
        const max = Number(ch.hitPoints.maximum) || 0, cur = Number(ch.hitPoints.current) || 0;
        if (cur < max && cur > 0) {
            const heal = Math.min(max - cur, mornings * dailyHp);
            ch.hitPoints.current = cur + heal;
            if (typeof safeSetVal === 'function') safeSetVal('hp-current', ch.hitPoints.current);
            notes.push(`healed ${heal} hp (${mornings} day${mornings > 1 ? 's' : ''}, ${opts.rest ? 'resting' : 'active'})`);
        }
    }
    // Downtime counted toward studies.
    const days = Math.floor(secs / CAL.DAY);
    if (days > 0 && Array.isArray(opts.studies) && opts.studies.length) {
        activeStudies().filter(s => !s.auto && opts.studies.includes(s.key)).forEach(s => { const r = s.add(days); notes.push(typeof r === 'string' ? r : `+${days} day${days > 1 ? 's' : ''} to ${s.label.toLowerCase()}`); });
    }
    // Research counted by the calendar follows every day that passes (unless unticked in Pass time).
    if (days > 0 && typeof researchTimePassed === 'function') {
        try { notes.push(...researchTimePassed(days, Array.isArray(opts.skipStudies) ? opts.skipStudies : [])); } catch (e) { console.error(e); }
    }
    if (days > 0 && typeof renderArcana === 'function') { try { renderArcana(); } catch (e) { console.error(e); } }
    // Ageing: on the character's birthday, or on 1 Nuwmont if no birthday is set.
    const bday = typeof birthdayOf === 'function' ? birthdayOf(ch) : null;
    if (bday && ch.bio) {
        let crossed = 0;
        for (let y = before.year; y <= after.year; y++) {
            const tb = (y * 336 + bday.month * 28 + bday.day - 1) * CAL.DAY;
            if (tb > c.t - Math.round(secs) && tb <= c.t) crossed++;
        }
        if (crossed > 0) {
            const old = ch.bio.age;
            if (bday.year !== null) syncBirthdayAge();
            else if (c.settings.age && Number.isFinite(parseInt(ch.bio.age, 10))) {
                ch.bio.age = String(parseInt(ch.bio.age, 10) + crossed);
                if (typeof safeSetVal === 'function') safeSetVal('bio-age', ch.bio.age);
            }
            notes.push(String(ch.bio.age) !== String(old) && ch.bio.age ? `birthday (${bday.day} ${CAL_MONTHS[bday.month]}): now ${ch.bio.age} years old` : `birthday (${bday.day} ${CAL_MONTHS[bday.month]})`);
        }
    } else if (c.settings.age && after.year > before.year && ch.bio) {
        const age = parseInt(ch.bio.age, 10);
        if (Number.isFinite(age)) {
            ch.bio.age = String(age + (after.year - before.year));
            if (typeof safeSetVal === 'function') safeSetVal('bio-age', ch.bio.age);
            notes.push(`now ${ch.bio.age} years old`);
        }
    }
    if (typeof renderBirthday === 'function') { try { renderBirthday(); } catch (e) { console.error(e); } }
    // Daily uses refill, rations are eaten and lights burn down (js/everyday.js).
    if (typeof everydayTimePassed === 'function') { try { notes.push(...everydayTimePassed(before, after, secs)); } catch (e) { console.error(e); } }
    // Artifacts recharge, and changes they left end when their time is up (js/artifacts.js).
    try { notes.push(...artifactsTimePassed(before, after, secs)); } catch (e) { console.error(e); }
    // Arcana (research, crafting...) follows the days that passed (js/arcana.js, optional hook).
    if (typeof arcanaTimePassed === 'function') {
        try { const r = arcanaTimePassed(mornings); if (Array.isArray(r)) notes.push(...r.filter(x => typeof x === 'string' && x)); } catch (e) { console.error(e); }
    }
    // Monthly bills paid by themselves (option): one charge for each month that began.
    const autoPaid = c.settings.autoPay ? autoPayMonthly(after) : [];
    notes.push(...autoPaid);
    // Morning recovery is the default. Campaigns may require full rest or manual refill.
    if (mornings > 0 && opts.recoverSpells !== false && campaignRecovery(ch,opts.rest) && typeof getCasterProfiles === 'function' && typeof restSpellbook === 'function') {
        const profiles = getCasterProfiles(ch) || [];
        const castBefore = Object.values((ch.spellbook && ch.spellbook.castSpells) || {}).reduce((s, n) => s + (Number(n) || 0), 0);
        profiles.forEach(pr => { try { restSpellbook(pr.key); } catch (e) { console.error(e); } });
        if (profiles.length && castBefore > 0) notes.push('spells recovered');
    }

    if (ch.sheetEffects?.some(e => e.until != null)) {
        for (const e of ch.sheetEffects) if (e.enabled !== false && e.until != null && e.until > c.t - Math.round(secs) && e.until <= c.t) notes.push(e.name + ' expired');
        afterEquipChange();
    }
    const planNote = opts.onDaysApplied?.();
    if (planNote) notes.push(planNote);
    const label = opts.label || `${formatDuration(secs)} passed`;
    if (typeof addChronicleEntry === 'function') addChronicleEntry('time', `${label}: now ${calDateText(after)}.${notes.length ? ' ' + notes.join('; ') + '.' : ''}`, { from: before, secs, ...(opts.downtimeRecord ? {downtime:opts.downtimeRecord} : {}) });
    if (typeof debouncedSave === 'function') debouncedSave();
    renderGameClock();
    if (document.getElementById('calendar-modal')) renderCalendarModal();

    // New alerts: timers that ran out and bills that could not be paid stop the game (a message box);
    // holidays, new bills and the rest go in one short message with an Undo button.
    if (opts.quiet) return;
    let postState = null;
    if (undoSnap) {
        if (typeof debouncedSave?.flush === 'function') { try { debouncedSave.flush(); } catch (e) { console.error(e); } }
        try { postState = JSON.stringify(ch); } catch (e) { postState = null; }
    }
    const freshDue = calendarDue().filter(d => !dueBefore.has(d.text));
    const blocking = freshDue.filter(d => d.timer).map(d => d.text);
    const light = freshDue.filter(d => !d.timer).map(d => d.text);
    autoPaid.forEach(t => (/^could not pay/.test(t) ? blocking : light).push(t.charAt(0).toUpperCase() + t.slice(1)));
    if (after.dayAbs !== before.dayAbs) {
        // Every holiday on the days lived through (a week can cross several).
        const seen = new Set();
        for (let d = before.dayAbs + 1; d <= after.dayAbs && seen.size < 6; d++) {
            const p = calParts(d * CAL.DAY);
            holidaysOn(p.month, p.day, p.year).forEach(h => { const n = h.name.split(':')[0].split('(')[0].trim(); if (!seen.has(n)) { seen.add(n); light.push(d === after.dayAbs ? `Today: ${n}` : `${n} (${p.day} ${CAL_MONTHS[p.month]})`); } });
        }
    }
    if (blocking.length && typeof sheetAlert === 'function') await sheetAlert(`${calDateText(after)}\n\n${blocking.map(f => '• ' + f).join('\n')}`);
    calTimeToast({ label: opts.toastLabel || label, after, notes, light, undoSnap, postState, charRef: ch, file: currentFileName });
}

// One message after time passes: what happened, with an Undo button for about ten seconds.
// Only the latest one is kept (an older Undo would also throw away the time passed since).
export let calCloseLastToast = null;
export function calTimeToast({ label, after, notes, light, undoSnap, postState, charRef, file }) {
    if (typeof sheetToast !== 'function') return;
    const bits = [`now ${calDateText(after, false)}`, ...light, ...notes.filter(n => !/^paid |^could not pay/.test(n))];
    const shown = bits.slice(0, 4).join(' · ') + (bits.length > 4 ? ` · and ${bits.length - 4} more (see the log)` : '');
    const text = `${label} · ${shown}`;
    if (typeof calCloseLastToast === 'function') { try { calCloseLastToast(); } catch (e) { /* already gone */ } }
    if (!undoSnap) { calCloseLastToast = sheetToast(text, { ms: 8000 }); return; }
    calCloseLastToast = sheetToast(text, { action: 'Undo', ms: 10000, onAction: () => calUndoTime({ label, undoSnap, postState, charRef, file }) });
}
export async function calUndoTime({ label, undoSnap, postState, charRef, file }) {
    if (!currentCharacter || currentCharacter !== charRef || currentFileName !== file) {
        await sheetAlert('Another character is on screen now, so the time that passed cannot be undone.');
        return;
    }
    if (typeof debouncedSave?.flush === 'function') { try { debouncedSave.flush(); } catch (e) { console.error(e); } }
    let now = null;
    try { now = JSON.stringify(currentCharacter); } catch (e) { now = null; }
    if (postState && now !== postState) {
        if (!(await sheetConfirm(`The sheet has changed since “${label}”. Undo anyway? The changes made since then are lost too.`, 'Undo anyway'))) return;
        if (currentCharacter !== charRef) return;
    }
    const keepFile = currentFileName;
    const data = JSON.parse(undoSnap);
    loadCharacterToUI(data);
    currentFileName = keepFile;
    if (document.getElementById('calendar-modal')) { const p = calParts(calendarState().t); calView = { year: p.year, month: p.month }; renderCalendarModal(); }
    if (typeof saveChanges === 'function') saveChanges();
    sheetToast(`Undone: ${label.charAt(0).toLowerCase() + label.slice(1)}.`, { ms: 4000 });
}

// Wages and household costs for each new month, from the purse. Returns lines for the log.
export function autoPayMonthly(now) {
    const ch = currentCharacter, c = calendarState(), out = [];
    if (typeof holdingsPay !== 'function' || typeof paySourceFunds !== 'function') return out;
    const src = monthlyPaySource();
    const fmt = n => `${(Math.round(n * 100) / 100).toLocaleString('en-US')} gp`;
    const bill = (monthKey, perMonth, what, logFn, names) => {
        if (c[monthKey] === undefined) { c[monthKey] = now.monthAbs; return; }
        const months = now.monthAbs - c[monthKey];
        if (months <= 0 || !(perMonth > 0)) { if (months > 0 && !(perMonth > 0)) c[monthKey] = now.monthAbs; return; }
        const total = perMonth * months;
        const label = months > 1 ? `${months} months of ${what}` : `${what} for ${CAL_MONTHS[now.month]}`;
        if (paySourceFunds(src) + 1e-9 < total) { out.push(`could not pay ${label} (${fmt(total)}): not enough in the ${src === 'purse' ? 'purse' : src === 'vault' ? 'vault' : 'purse and vault'}`); return; }
        holdingsPay(total, src);      // enough money, so this never stops to ask
        c[monthKey] = now.monthAbs;
        out.push(`paid ${label}: ${fmt(total)}`);
        if (typeof logFn === 'function') logFn(`Paid automatically from the ${paySourceLabel(src)}: ${label}, ${fmt(total)}${names ? ` (${names})` : ''}.`, { spent: total, auto: true });
    };
    const comps = Array.isArray(ch.companions) && typeof monthlyCost === 'function' ? ch.companions.filter(x => monthlyCost(x) > 0) : [];
    bill('wagesMonth', comps.reduce((s, x) => s + monthlyCost(x), 0), 'wages', typeof compLog === 'function' ? compLog : null, comps.map(x => x.name).join(', '));
    const homes = typeof householdBills === 'function' ? householdBills() : [];
    bill('holdingsMonth', homes.reduce((s, b) => s + b.amount, 0), 'household costs', typeof holdingsLog === 'function' ? holdingsLog : null, homes.map(b => b.name).join(', '));
    if (out.length) {
        if (typeof renderCompanions === 'function') { try { renderCompanions(); } catch (e) { console.error(e); } }
        if (typeof renderHoldings === 'function') { try { renderHoldings(); } catch (e) { console.error(e); } }
    }
    return out;
}

export async function quickAdvance(kind) {
    if (kind === 'day') return advanceTime(CAL.DAY, { label: 'A day passed' });
    if (kind === 'week') return advanceTime(CAL.WEEK, { label: 'A week passed' });
    if (kind === 'rest') return advanceTime(CAL.DAY, { label: 'Rested a day', rest: true });
}

// Pass time: for a length of time, or until a chosen date (both are lived through: healing, spells,
// studies, bills, drains that end). `preset.until` (a calendar time) opens it at a date.
export async function openPassTime(preset = {}) {
    if (!currentCharacter) return;
    const c = calendarState();
    const studies = activeStudies();
    window.__calStudyPick = studies.filter(s => s.auto).map(s => s.key);
    const until = calParts(Number.isFinite(Number(preset.until)) && Number(preset.until) > c.t ? Number(preset.until) : c.t + CAL.DAY);
    const dayOpts = Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: `${i + 1}` }));
    const formP = notesFormModal({
        title: 'Pass time', okText: 'Pass time',
        fields: [
            { key: 'how', label: 'How', type: 'select', options: [{ value: 'for', label: 'For a length of time' }, { value: 'until', label: 'Until a date' }] },
            { key: 'amount', label: 'How much', placeholder: 'e.g. 3' },
            { key: 'unit', label: 'Unit', type: 'select', options: [
                { value: CAL.DAY, label: 'days' }, { value: CAL.WEEK, label: 'weeks' }, { value: CAL.MONTH, label: 'months (28 days)' }] },
            { key: 'uday', label: 'Day', type: 'select', options: dayOpts },
            { key: 'umonth', label: 'Month', type: 'select', options: CAL_MONTHS.map((n, i) => ({ value: i, label: n })) },
            { key: 'uyear', label: 'Year (AC)', placeholder: String(until.year) },
            { key: 'rest', label: 'Activity', type: 'select', options: [{ value: '', label: 'Active' }, { value: '1', label: 'Complete rest' }],
                hint: campaignRecoveryHint(currentCharacter) },
            { key: 'why', label: 'What happened (for the log)', placeholder: 'e.g. Travelled to Specularum', wide: true },
        ],
        values: { how: preset.until ? 'until' : 'for', amount: '1', unit: CAL.DAY, uday: until.day, umonth: until.month, uyear: String(until.year) },
        extraHtml: `<p class="cal-pass-preview" id="cal-pass-preview" aria-live="polite"></p>${studies.length ? `<div class="cal-studies"><span class="eyebrow">Count the days toward</span>${studies.map(s => `<label class="arc-check"><input type="checkbox" class="cal-study" value="${escapeHtml(s.key)}" ${s.auto ? 'checked' : ''}> ${escapeHtml(s.label)}</label>`).join('')}</div>` : ''}`,
    });
    calPassFormUpdate();
    const res = await formP;
    // notesFormModal removes its DOM before resolving, so read the study boxes from a snapshot taken on click.
    if (!res) return;
    let secs, label;
    if (res.how === 'until') {
        const target = calPassTarget(res);
        if (target === null) { await sheetAlert('That date is not a real date. Days are 1-28 and the year a number.'); return; }
        if (target <= c.t) { await sheetAlert('That date is not in the future. To go back, set the date in the Calendar (no time is lived through).'); return; }
        secs = target - c.t;
        const d = formatDuration(secs);
        label = res.why ? `${res.why} (${d})` : `${d.charAt(0).toUpperCase()}${d.slice(1)} passed`;
    } else {
        secs = Math.round((Number(res.amount) || 0) * Number(res.unit) / CAL.DAY) * CAL.DAY;   // whole days
        label = res.why ? `${res.why} (${formatDuration(secs)})` : undefined;
    }
    if (!(secs > 0)) return;
    const picked = window.__calStudyPick || [];
    await advanceTime(secs, { rest: res.rest === '1', studies: picked, skipStudies: studies.filter(s => s.auto && !picked.includes(s.key)).map(s => s.key), label, toastLabel: res.how === 'until' ? `${formatDuration(secs)} passed` : undefined });
    window.__calStudyPick = [];
}
// The date chosen in the Pass time window, as a calendar time (null if not a real date).
function calPassTarget(v) {
    const d = Number(v.uday), m = Number(v.umonth), y = Number(String(v.uyear).trim());
    if (!Number.isInteger(d) || d < 1 || d > 28 || !Number.isInteger(m) || m < 0 || m > 11 || !Number.isInteger(y) || String(v.uyear).trim() === '') return null;
    return y * CAL.YEAR + (m * 28 + d - 1) * CAL.DAY;
}
// Show the fields for the chosen way, and what will happen ("12 days, until Moldain 14 Thaumont 1000 AC").
function calPassFormUpdate() {
    const form = document.getElementById('notes-form-modal');
    if (!form || !document.getElementById('cal-pass-preview') || !currentCharacter) return;
    const val = k => document.getElementById(`nf-${k}`)?.value ?? '';
    const until = val('how') === 'until';
    ['amount', 'unit'].forEach(k => { const f = /** @type {HTMLElement|null} */ (document.getElementById(`nf-${k}`)?.closest('.arc-field')); if (f) f.hidden = until; });
    ['uday', 'umonth', 'uyear'].forEach(k => { const f = /** @type {HTMLElement|null} */ (document.getElementById(`nf-${k}`)?.closest('.arc-field')); if (f) f.hidden = !until; });
    const now = calendarState().t;
    let target = null;
    if (until) target = calPassTarget({ uday: val('uday'), umonth: val('umonth'), uyear: val('uyear') });
    else { const secs = Math.round((Number(val('amount')) || 0) * Number(val('unit')) / CAL.DAY) * CAL.DAY; target = secs > 0 ? now + secs : null; }
    const out = document.getElementById('cal-pass-preview');
    if (target === null) out.textContent = until ? 'Choose a day, a month and a year.' : 'How much time?';
    else if (target <= now) out.textContent = target === now ? 'That is today.' : 'That date is in the past: time cannot pass backwards. To go back, set the date in the Calendar.';
    else out.textContent = `${formatDuration(target - now)} will pass: from ${calDateText(calParts(now))} to ${calDateText(calParts(target))}.`;
    out.classList.toggle('bad', target === null || target <= now);
}
document.addEventListener('input', e => { if (e.target && e.target.closest && e.target.closest('#notes-form-modal') && document.getElementById('cal-pass-preview')) calPassFormUpdate(); }, true);
document.addEventListener('change', e => { if (e.target && e.target.closest && e.target.closest('#notes-form-modal') && document.getElementById('cal-pass-preview')) calPassFormUpdate(); }, true);
// Remember which study boxes were ticked before the dialog closes.
document.addEventListener('change', e => {
    if (e.target && e.target.classList && e.target.classList.contains('cal-study')) {
        window.__calStudyPick = [...document.querySelectorAll('.cal-study:checked')].map(x => x.value);
    }
}, true);

// ---------------------------------------------------------------------------
// The compact calendar bar (this computer's choice, for tables that keep time elsewhere, e.g. Roll20):
// only "Rest a day" shows; Calendar, + Day, + Week and Pass time are under "Time ▾".
const CLOCK_COMPACT_KEY = 'sheet-clock-compact';
export function clockCompact() { try { return localStorage.getItem(CLOCK_COMPACT_KEY) === '1'; } catch (e) { return false; } }
export function setClockCompact(on) {
    try { localStorage.setItem(CLOCK_COMPACT_KEY, on ? '1' : '0'); } catch (e) { /* storage unavailable */ }
    renderGameClock();
    if (document.getElementById('calendar-modal')) renderCalendarModal();
}
export function closeClockMenu(returnFocus = false) {
    const m = document.getElementById('clock-menu');
    if (!m) return;
    const btn = document.querySelector('.clock-more-btn[aria-expanded="true"]');
    m.remove();
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (returnFocus) btn.focus(); }
}
export function openClockMenu(btn) {
    const open = document.getElementById('clock-menu');
    closeClockMenu();
    if (open || !btn) return;                               // a second click closes it
    const m = document.createElement('div');
    m.id = 'clock-menu';
    m.className = 'row-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', 'Time');
    m.innerHTML = `
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeClockMenu(); openDowntime()">Downtime</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeClockMenu(); openCalendar()">${getIcon('hourglass', 13)} Calendar…</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeClockMenu(); quickAdvance('day')">+ Day</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeClockMenu(); quickAdvance('week')">+ Week</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeClockMenu(); openPassTime()">Pass time…</button>`;
    document.body.appendChild(m);
    btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = `${Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8)}px`;
    m.style.top = `${r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
    const items = () => [...m.querySelectorAll('[role="menuitem"]')];
    items()[0]?.focus();
    m.addEventListener('keydown', e => {
        const list = items(), i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
        else if (e.key === 'Tab') closeClockMenu();
    });
}
registerModalCloser('clock-menu', () => closeClockMenu(true));
document.addEventListener('pointerdown', e => {
    const m = document.getElementById('clock-menu');
    const t = /** @type {Element} */ (e.target);
    if (!m || m.contains(t) || (t && t.closest && t.closest('.clock-more-btn[aria-expanded="true"]'))) return;
    closeClockMenu();
}, true);
window.addEventListener('scroll', () => closeClockMenu(), true);

// ---------------------------------------------------------------------------
// The clock bar under the character's name
export function renderGameClock() {
    const bar = document.getElementById('game-clock');
    if (!bar) return;
    if (!currentCharacter) { bar.style.display = 'none'; return; }
    bar.style.display = '';
    const c = calendarState();
    const p = calParts(c.t);
    const today = holidaysOn(p.month, p.day, p.year);
    const due = calendarDue();
    const nextTimer = c.timers.filter(x => x.ends > c.t).sort((a, b) => a.ends - b.ends)[0];
    patchHtml(bar, `
        <button type="button" class="game-clock-date" data-on-click="openCalendar()" title="Open the calendar">
            <span class="gc-date">${escapeHtml(calDateText(p))}</span>
            <span class="gc-meta">${CAL_SEASONS[p.month]} · ${calMoon(p.day)}${c.settings.shadowElf ? ` · ${escapeHtml(shadowElfDateText(p))}` : ''}</span>
            ${today.length ? `<span class="gc-holiday" title="${escapeHtml(today.map(h => h.name).join('\n'))}">${getIcon('star', 12)} ${escapeHtml(today[0].name.split(':')[0].split('(')[0].trim())}</span>` : ''}
            ${nextTimer ? `<span class="gc-timer" title="Next timer">${getIcon('hourglass', 12)} ${escapeHtml(nextTimer.name)}: ${formatDuration(nextTimer.ends - c.t)}</span>` : ''}
            ${due.length ? `<span class="gc-due" title="${escapeHtml(due.map(d => d.text).join('\n'))}">${due.length} due</span>` : ''}
        </button>
        <span class="game-clock-btns${clockCompact()?' clock-compact':''}" role="group" aria-label="Pass time">
            <button type="button" class="clock-full btn btn-sm" data-on-click="openCalendar()" title="Calendar, timers, events and options">${getIcon('hourglass', 13)} Calendar</button>
            <button type="button" class="clock-full btn btn-sm" data-on-click="openDowntime()">Downtime</button>
            <button type="button" class="clock-full btn btn-sm" data-on-click="quickAdvance('day')">+ Day</button>
            <button type="button" class="clock-full btn btn-sm" data-on-click="quickAdvance('week')">+ Week</button>
            <button type="button" class="clock-full btn btn-sm btn-accent" data-on-click="openPassTime()">Pass time…</button>
            <button type="button" class="btn btn-sm" data-on-click="quickAdvance('rest')" title="${campaignRecoveryHint(currentCharacter)}">Rest a day</button>
            <button type="button" class="btn btn-sm clock-more-btn" data-on-click="openClockMenu(this)" aria-haspopup="menu" aria-expanded="false" title="Calendar, Downtime, + Day, + Week, Pass time">${getIcon('hourglass', 13)} Time ▾</button>
        </span>`);
}

// ---------------------------------------------------------------------------
// The calendar window
export let calView = null;      // { year, month } being shown
export function openCalendar() {
    if (!currentCharacter) return;
    const p = calParts(calendarState().t);
    calView = { year: p.year, month: p.month };
    let m = document.getElementById('calendar-modal');
    if (!m) {
        m = document.createElement('div');
        m.id = 'calendar-modal';
        m.className = 'notes-form-wrap';
        m.setAttribute('role', 'dialog');
        m.setAttribute('aria-modal', 'true');
        m.addEventListener('click', e => { if (e.target === m) closeCalendar(); });
        document.body.appendChild(m);
    }
    renderCalendarModal();
}
export function closeCalendar() {
    document.getElementById('calendar-modal')?.remove();
}
// Open the calendar at its options (where wages and household costs are paid from).
export function openCalendarSettings() {
    openCalendar();
    const box = document.getElementById('cal-options');
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    box.classList.remove('notes-flash'); void box.offsetWidth; box.classList.add('notes-flash');
    setTimeout(() => box.classList.remove('notes-flash'), 2000);
}
if (typeof registerModalCloser === 'function') registerModalCloser('calendar-modal', closeCalendar);
export function calShiftMonth(delta) {
    let m = calView.month + delta, y = calView.year;
    while (m < 0) { m += 12; y--; } while (m > 11) { m -= 12; y++; }
    calView = { year: y, month: m };
    renderCalendarModal();
}
export function renderCalendarModal() {
    const m = document.getElementById('calendar-modal');
    if (!m || !currentCharacter) return;
    const c = calendarState();
    const now = calParts(c.t);
    if (!calView) calView = { year: now.year, month: now.month };      // not opened through openCalendar
    const { year, month } = calView;
    const plan = downtimeSchedule(c.downtime || [],c.t);
    const cells = [];
    for (let d = 1; d <= 28; d++) {
        const hol = holidaysOn(month, d, year);
        const date = year*CAL.YEAR + month*CAL.MONTH + (d-1)*CAL.DAY;
        const reserved = plan.find(row=>date>=row.start && date<row.end);
        const isToday = year === now.year && month === now.month && d === now.day;
        const moon = calMoon(d);
        cells.push(`<button type="button" class="cal-day${reserved ? ' cal-planned' : ''}${isToday ? ' today' : ''}${hol.length ? ' holiday' : ''}${hol.some(h => h.birthday) ? ' birthday' : ''}" data-on-click="calPickDay(${d})" title="${escapeHtml([`${CAL_WEEKDAYS[(d - 1) % 7]} ${d} ${CAL_MONTHS[month]}`, moon, ...hol.map(h => h.name), ...(reserved ? ['Downtime · '+reserved.block.title] : [])].join('\n'))}">
            <span class="cal-num">${d}</span>${moon === 'Full moon' && d === 15 ? '<span class="cal-moon full" aria-label="Full moon"></span>' : moon === 'New moon' && d === 1 ? '<span class="cal-moon new" aria-label="New moon"></span>' : ''}
            ${hol.length ? `<span class="cal-hol">${escapeHtml(hol[0].name.split(':')[0].split('(')[0].trim())}</span>` : ''}</button>`);
    }
    const bdayHere = typeof birthdayOf === 'function' ? birthdayOf() : null;
    const monthHols = [...(bdayHere && bdayHere.month === month ? [`${bdayHere.day}: ${escapeHtml(currentCharacter.name || 'The character')}'s birthday${bdayHere.year !== null ? ` (born ${bdayHere.year} AC)` : ''}`] : []),
        ...CAL_HOLIDAYS.filter(h => h[0] === month).map(h => `${h[1]}${h[2] !== h[1] ? '-' + h[2] : ''}: ${h[3]}`),
        ...c.events.filter(e => Number(e.month) === month && (!e.year || Number(e.year) === year)).map(e => `${e.day}: ${e.name}${e.year ? '' : ' (every year)'} <button type="button" class="icon-btn danger" data-on-click="removeCalendarEvent('${jsStr(e.id)}')" aria-label="Remove event">${getIcon('close', 11)}</button>`)];
    const timers = c.timers.slice().sort((a, b) => a.ends - b.ends);
    const due = calendarDue();
    patchHtml(m, `
    <div class="card cal-card">
        <div class="arc-row-head" style="border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
            <div><h2 style="border: none; padding: 0; margin: 0; font-size: 1.15rem;">${escapeHtml(calDateText(now))}</h2>
                <span class="sub-caption">${CAL_SEASONS[now.month]}, ${calMoon(now.day).toLowerCase()} · Shadow elves: ${escapeHtml(shadowElfDateText(now))}</span></div>
            <button type="button" class="btn btn-sm" data-on-click="closeCalendar(); openDowntime()">Downtime</button>
            <button type="button" class="icon-btn" data-on-click="closeCalendar()" aria-label="Close">${getIcon('close', 14)}</button>
        </div>
        <div class="cal-layout">
            <div>
                <div class="cal-nav">
                    <button type="button" class="icon-btn" data-on-click="calShiftMonth(-1)" aria-label="Previous month">${getIcon('arrowLeft', 14)}</button>
                    <strong>${CAL_MONTHS[month]} ${year} AC</strong> <span class="eyebrow">${CAL_SEASONS[month]}</span>
                    <span class="eyebrow cal-zodiac" title="${escapeHtml(zodiacText(zodiacOf(month)) + ' Alphatian month: ' + zodiacOf(month).alphatian + '.')}">${getIcon('star', 11)} ${escapeHtml(zodiacOf(month).sign)}</span>
                    <button type="button" class="icon-btn" data-on-click="calShiftMonth(1)" aria-label="Next month">${getIcon('arrowRight', 14)}</button>
                </div>
                <div class="cal-grid">${CAL_WEEKDAYS.map(w => `<span class="cal-wd" title="${w}">${w.slice(0, 3)}</span>`).join('')}${cells.join('')}</div>
                <p class="sub-caption">Click a day to jump to it (or to add an event). Matera is full on the 15th.${plan.some(row=>row.end>row.start)?' Underlined days have planned downtime. Hover for details.':''}</p>
                ${monthHols.length ? `<div class="cal-list"><span class="eyebrow eyebrow-strong">This month</span>${monthHols.map(h => `<div>${h}</div>`).join('')}</div>` : ''}
            </div>
            <div class="cal-side">
                <div class="cal-list"><span class="eyebrow eyebrow-strong">Due</span>${due.length ? due.map(d => `<div class="cal-due-row">${escapeHtml(d.text)} ${d.tab ? `<button type="button" class="link-btn" data-on-click="closeCalendar(); switchTab('${jsStr(d.tab)}')">open</button>` : ''}${d.timer ? `<button type="button" class="link-btn" data-on-click="removeCalendarTimer('${jsStr(d.timer)}')">clear</button>` : ''}</div>`).join('') : '<div class="ledger-note">Nothing due.</div>'}</div>
                <div class="cal-list"><span class="arc-row-head"><span class="eyebrow eyebrow-strong">Timers</span><button type="button" class="btn btn-sm" data-on-click="addCalendarTimer()">+ Timer</button></span>
                    ${timers.length ? timers.map(x => `<div class="cal-timer${x.ends <= c.t ? ' done' : ''}"><span>${escapeHtml(x.name)}</span><span class="eyebrow">${x.ends <= c.t ? 'done' : formatDuration(x.ends - c.t) + ' left'}</span><button type="button" class="icon-btn danger" data-on-click="removeCalendarTimer('${jsStr(x.id)}')" aria-label="Remove timer">${getIcon('close', 11)}</button></div>`).join('') : '<div class="ledger-note">No timers. Count down the days to anything: a ship sailing, a debt falling due, a wand recharging.</div>'}</div>
                <div class="cal-list"><span class="eyebrow eyebrow-strong">Go to a date</span>
                    <div class="cal-set">
                        <input type="number" id="cal-set-day" class="stat-input arc-input" min="1" max="28" value="${now.day}" aria-label="Day">
                        <select id="cal-set-month" class="stat-input arc-input" aria-label="Month">${CAL_MONTHS.map((n, i) => `<option value="${i}" ${i === now.month ? 'selected' : ''}>${n}</option>`).join('')}</select>
                        <input type="number" id="cal-set-year" class="stat-input arc-input" value="${now.year}" aria-label="Year (AC)">
                    </div>
                    <div class="cal-set-btns">
                        <button type="button" class="btn btn-sm btn-accent" data-on-click="passTimeToFormDate()" title="Lived through, like + Day: healing, spells, studies, bills and effects that end">Pass time until then…</button>
                        <button type="button" class="btn btn-sm" data-on-click="setCalendarFromForm()" title="Only moves the calendar: no healing, bills or log entry. Also goes back in time.">Just set the date</button>
                    </div>
                    <p class="sub-caption"><strong>Pass time until then</strong> lives through the days, as + Day does (into the future only). <strong>Just set the date</strong> only moves the calendar, forwards or back.</p>
                </div>
                <div class="cal-list" id="cal-options"><span class="eyebrow eyebrow-strong">Options</span>
                    <label class="arc-check"><input type="checkbox" ${c.settings.heal ? 'checked' : ''} data-on-change="setCalendarSetting('heal', this.checked)"> Heal naturally each day · ${campaignRecoveryHint(currentCharacter)}</label>
                    <label class="arc-check"><input type="checkbox" ${c.settings.age ? 'checked' : ''} data-on-change="setCalendarSetting('age', this.checked)"> Add a year to the character's age on their birthday (1 Nuwmont if no birthday is set)</label>
                    <div class="cal-bills-opts"><span class="eyebrow">Monthly bills (wages and household costs)</span>
                    ${typeof paySourceSelect === 'function' ? paySourceSelect() : ''}
                    <label class="arc-check"><input type="checkbox" ${c.settings.autoPay ? 'checked' : ''} data-on-change="setCalendarSetting('autoPay', this.checked)"> Pay them automatically when a new month begins</label></div>
                    <label class="arc-check"><input type="checkbox" ${c.settings.shadowElf ? 'checked' : ''} data-on-change="setCalendarSetting('shadowElf', this.checked)"> Show the shadow elf date on the calendar bar</label>
                    <label class="arc-check" title="For tables that keep time elsewhere (e.g. Roll20). Saved on this computer, for every character."><input type="checkbox" ${clockCompact() ? 'checked' : ''} data-on-change="setClockCompact(this.checked)"> Compact calendar bar: only “Rest a day”; Calendar, + Day, + Week and Pass time under “Time ▾”</label>
                    ${typeof activeParty === 'function' ? '<button type="button" class="btn btn-sm" data-on-click="shareDateWithParty()" title="Set every party member\'s calendar to this date and time">Share this date with the party</button>' : ''}
                </div>
            </div>
        </div>
        <div class="arc-source">Calendar and holidays: Dawn of the Emperors, Players' Guide to Thyatis pp. 17-18 · Shadow elf calendar: GAZ13 p. 36 · Healing: Dark Dungeons p. 143</div>
    </div>`);
}

export async function calPickDay(d) {
    const c = calendarState();
    const now = calParts(c.t);
    const label = `${CAL_WEEKDAYS[(d - 1) % 7]}, ${d} ${CAL_MONTHS[calView.month]} ${calView.year} AC`;
    const res = await notesFormModal({
        title: label, okText: 'Save',
        fields: [
            { key: 'action', label: 'What to do', type: 'select', options: [
                { value: 'pass', label: 'Pass time until this day (counts as lived time)' },
                { value: 'set', label: 'Set the calendar to this day (no healing or log)' },
                { value: 'event', label: 'Add an event on this day' },
                { value: 'yearly', label: 'Add a yearly event (birthday, festival...)' }] },
            { key: 'name', label: 'Event name (for events)', placeholder: 'e.g. Meeting with the Duke', wide: true },
        ],
        values: { action: calView.year * CAL.YEAR + (calView.month * 28 + d - 1) * CAL.DAY > c.t ? 'pass' : 'event' },
    });
    if (!res) return;
    const target = calView.year * CAL.YEAR + (calView.month * 28 + d - 1) * CAL.DAY;
    if (res.action === 'pass') {
        if (target <= c.t) { await sheetAlert('That day is not in the future. Use “Set the calendar” to go back.'); return; }
        closeCalendar();
        await openPassTime({ until: target });
    } else if (res.action === 'set') {
        c.t = target;
        if (currentCharacter.sheetEffects?.length) afterEquipChange();
        rebaseCalendarBills(c);
        if (typeof debouncedSave === 'function') debouncedSave();
        renderGameClock(); renderCalendarModal();
    } else {
        if (!res.name) return;
        c.events.push({ id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: res.name.slice(0, 120), month: calView.month, day: d, year: res.action === 'yearly' ? null : calView.year });
        if (typeof debouncedSave === 'function') debouncedSave();
        renderCalendarModal(); renderGameClock();
    }
}
export function removeCalendarEvent(id) {
    const c = calendarState();
    c.events = c.events.filter(e => e.id !== id);
    if (typeof debouncedSave === 'function') debouncedSave();
    renderCalendarModal(); renderGameClock();
}
// The date in the calendar window's "Go to a date" box, lived through (opens Pass time at that date).
export async function passTimeToFormDate() {
    const c = calendarState();
    const d = clampInt(document.getElementById('cal-set-day')?.value, 1, 28, 1);
    const mo = clampInt(document.getElementById('cal-set-month')?.value, 0, 11, 0);
    const y = clampInt(document.getElementById('cal-set-year')?.value, -5000, 20000, 1000);
    const target = y * CAL.YEAR + (mo * 28 + d - 1) * CAL.DAY;
    if (target <= c.t) { await sheetAlert('That date is not in the future: time cannot pass backwards. Use “Just set the date” to go back.'); return; }
    closeCalendar();
    await openPassTime({ until: target });
}
export function setCalendarFromForm() {
    const c = calendarState();
    const d = clampInt(document.getElementById('cal-set-day')?.value, 1, 28, 1);
    const mo = clampInt(document.getElementById('cal-set-month')?.value, 0, 11, 0);
    const y = clampInt(document.getElementById('cal-set-year')?.value, -5000, 20000, 1000);
    c.t = y * CAL.YEAR + (mo * 28 + d - 1) * CAL.DAY;
    if (currentCharacter.sheetEffects?.length) afterEquipChange();
    rebaseCalendarBills(c);
    calView = { year: y, month: mo };
    if (typeof debouncedSave === 'function') debouncedSave();
    if (typeof syncBirthdayAge === 'function') { syncBirthdayAge(); renderBirthday(); }
    renderGameClock(); renderCalendarModal();
}
export function setCalendarSetting(key, value) {
    calendarState().settings[key] = !!value;
    if (typeof debouncedSave === 'function') debouncedSave();
    renderGameClock();
    if (document.getElementById('calendar-modal')) renderCalendarModal();
    if (key === 'autoPay') {
        if (typeof renderCompanions === 'function') { try { renderCompanions(); } catch (e) { console.error(e); } }
        if (typeof renderHoldings === 'function') { try { renderHoldings(); } catch (e) { console.error(e); } }
    }
}
export async function addCalendarTimer() {
    const res = await notesFormModal({
        title: 'New timer', okText: 'Start',
        fields: [
            { key: 'name', label: 'Name', placeholder: 'e.g. Ship sails, Debt is due, Wand recharges' },
            { key: 'amount', label: 'Lasts', placeholder: 'e.g. 6' },
            { key: 'unit', label: 'Unit', type: 'select', options: [
                { value: CAL.DAY, label: 'days' }, { value: CAL.WEEK, label: 'weeks' }, { value: CAL.MONTH, label: 'months' }] },
        ],
        values: { amount: '3', unit: CAL.DAY },
    });
    if (!res) return;
    const secs = Math.round(Math.max(0, Number(res.amount) || 0)) * Number(res.unit);
    const name = (res.name || 'Timer').slice(0, 80);
    if (!(secs > 0)) return;
    const c = calendarState();
    c.timers.push({ id: `tm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name, ends: c.t + secs, length: secs });
    if (typeof debouncedSave === 'function') debouncedSave();
    renderGameClock(); renderCalendarModal();
}
export function removeCalendarTimer(id) {
    const c = calendarState();
    c.timers = c.timers.filter(x => x.id !== id);
    if (typeof debouncedSave === 'function') debouncedSave();
    renderGameClock(); renderCalendarModal();
}

// Copy this character's date and time to the other members of the active party.
export async function shareDateWithParty() {
    if (typeof partyData !== 'undefined' && !partyData.parties.length && window.api.getParties) {
        try { const d = await window.api.getParties(); if (d && Array.isArray(d.parties)) setPartyData(d); } catch (e) { console.error(e); }
    }
    const party = typeof activeParty === 'function' ? activeParty() : null;
    const members = (party?.members || []).filter(f => typeof f === 'string' && f && f !== currentFileName);
    if (!members.length) { await sheetAlert('No other party members to share the date with. Add them in the Party window first.'); return; }
    if (!(await sheetConfirm(`Set the calendar of ${members.length} other party member${members.length > 1 ? 's' : ''} to ${gameDateText()}?`, 'Share'))) return;
    const t = calendarState().t;
    let done = 0;
    for (const file of members) {
        try {
            const data = await window.api.loadCharacterData(file);
            if (!data) continue;
            if (!data.calendar || typeof data.calendar !== 'object') data.calendar = {};
            data.calendar.t = t;
            rebaseCalendarBills(data.calendar);
            await window.api.saveCharacter({ data, oldFilename: file });
            done++;
        } catch (e) { console.error(e); }
    }
    await sheetAlert(`Date shared with ${done} party member${done === 1 ? '' : 's'}.`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    passTimeToFormDate, clockCompact, setClockCompact, openClockMenu, closeClockMenu,
    zodiacOf, zodiacText, calendarState, rebaseCalendarBills, calParts, calMoon, calDateText,
    shadowElfDateText, gameDateText, holidaysOn, formatDuration, calendarDue, activeStudies,
    advanceTime, calTimeToast, calUndoTime, autoPayMonthly, quickAdvance, openPassTime, renderGameClock,
    openCalendar, closeCalendar, openCalendarSettings, calShiftMonth, renderCalendarModal, calPickDay,
    removeCalendarEvent, setCalendarFromForm, setCalendarSetting, addCalendarTimer, removeCalendarTimer,
    shareDateWithParty
});
