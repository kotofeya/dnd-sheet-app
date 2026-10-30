// js/character-rules.js — the character as data: reading and upgrading character files (normalizeCharacter,
// sanitizeIds), ability-score requirements, and which Immortals a cleric may serve. No drawing here:
// the sheet (js/app.js) shows the results.

import { registerActions } from './actions.js';
import { calculateModifier, clampInt } from './state.js';
import { getCasterProfiles } from './magic.js';
import { getEffectiveScore } from './paperdoll.js';


// Which alignments may serve this Immortal as a cleric (Codex Immortalis "Followers' Alignment").
export function deityClericAlignments(deity) {
    const f = String((deity && deity.followers) || '');
    const ALL = ['lawful', 'neutral', 'chaotic'];
    const m = f.match(/clerics?[^;.]*?(must be|cannot be|can't be|can be)\s+([^;.(]*)/i);
    let names = null, rule = '';
    if (m) {
        names = (m[2].match(/lawful|neutral|chaotic/gi) || []).map(x => x.toLowerCase());
        rule = m[1].toLowerCase();
        if (/^can(not|'t) be/.test(rule)) names = ALL.filter(a => !names.includes(a));
        else if (rule === 'can be' && !names.length) names = null;
    } else if (!/\bany\b/i.test(f)) {
        names = (f.match(/lawful|neutral|chaotic/gi) || []).map(x => x.toLowerCase());
    }
    return names && names.length ? [...new Set(names)] : null;
}

export function deityAlignmentWarning(deityName, alignment) {
    const deity = GlobalDeitiesDatabase && GlobalDeitiesDatabase[deityName];
    const ok = deityClericAlignments(deity);
    if (!ok || !alignment) return '';
    return ok.includes(String(alignment).toLowerCase()) ? '' : `${deityName}'s clerics must be ${ok.map(a => a[0].toUpperCase() + a.slice(1)).join(' or ')}.`;
}

export function hasDivineCasting(character) {
    return getCasterProfiles(character).some(p => p.type === 'divine');
}

export const ABILITY_ABBR = { strength: 'Str', intelligence: 'Int', wisdom: 'Wis', dexterity: 'Dex', constitution: 'Con', charisma: 'Cha' };

// Returns e.g. ["Str 10", "Int 13"] for each minimum score the character does not meet.
export function getUnmetMinScores(classInfo, character) {
    if (!classInfo || !classInfo.minScores || !character) return [];
    return Object.entries(classInfo.minScores)
        .filter(([key, min]) => (Number(character.abilities?.[key]?.score) || 0) < min)
        .map(([key, min]) => `${ABILITY_ABBR[key]} ${min}`);
}

// Returns e.g. ["Str 13"] for each racial maximum (PC1 Table 1) the character goes over.
export function getOverMaxScores(classInfo, character) {
    if (!classInfo || !classInfo.maxScores || !character) return [];
    return Object.entries(classInfo.maxScores)
        .filter(([key, max]) => (Number(character.abilities?.[key]?.score) || 0) > max)
        .map(([key, max]) => `${ABILITY_ABBR[key]} ${max}`);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function newCharacterId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    const b = window.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const ABILITY_KEYS = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma'];

// Fill in missing structures and recompute ability modifiers from scores,
// so an old or hand-edited file cannot crash saving or show stale modifiers.
// Money is always cp, sp, ep, gp and pp: amounts saved as Glantrian ducats ("1,000 dc") in logs
// and texts are rewritten as gp (1 ducat = 1 gp).
export function ducatsToGp(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 12) return;
    Object.keys(node).forEach(k => {
        const v = node[k];
        if (typeof v === 'string') { if (/\d dc\b/.test(v)) node[k] = v.replace(/(\d) dc\b/g, '$1 gp'); }
        else if (v && typeof v === 'object') ducatsToGp(v, depth + 1);
    });
}

export function normalizeCharacter(char) {
    if (!char || typeof char !== 'object') return char;
    try { ducatsToGp(char); } catch (e) { console.error(e); }
    if (!char.characterClass && typeof char.class === 'string') char.characterClass = char.class;
    if (!char.abilities || typeof char.abilities !== 'object') char.abilities = {};
    if (!Array.isArray(char.chronicle)) char.chronicle = [];
    ABILITY_KEYS.forEach(key => {
        const a = char.abilities[key];
        const score = clampInt(a && typeof a === 'object' ? a.score : a, 3, 18, 10);
        char.abilities[key] = { score, modifier: calculateModifier(score) };
    });
    char.level = clampInt(char.level, 1, 36, 1);
    // Only creature heroes with a stage below 0 XP (young centaur) may have negative XP.
    const lowestXp = Math.min(0, ...((ClassesDatabase[char.characterClass]?.preStages || []).map(s => s.xp)));
    char.experiencePoints = Math.max(lowestXp, Number(char.experiencePoints) || 0);
    if (!char.hitPoints || typeof char.hitPoints !== 'object') char.hitPoints = { current: 8, maximum: 8 };
    if (!char.savingThrows || typeof char.savingThrows !== 'object') char.savingThrows = {};
    if (!char.combatDetails || typeof char.combatDetails !== 'object') char.combatDetails = {};
    char.conDrain = clampInt(char.conDrain, 0, 18, 0);
    conDrainModifier(char);
    sanitizeIds(char);
    // Older hand-made worn items: a "+N" amulet, ring or cloak kept its bonus as a weapon-style magic
    // bonus, which only rings and cloaks counted (and only for AC). It is protection: AC and saves.
    const wornSlots = ['ring', 'ringLeft', 'ringRight', 'neck', 'head', 'cloak', 'belt', 'hands', 'boots'];
    const toProtection = it => {
        if (!it || typeof it !== 'object' || it.catalogId || it.isArmor || it.isShield || ['weapon', 'ammo'].includes(it.category)) return;
        const n = Number(it.magicBonus) || 0;
        if (n <= 0 || Number(it.acBonus) || Number(it.saveBonus)) return;
        it.acBonus = n; it.saveBonus = n; it.magic = true; delete it.magicBonus;
    };
    if (char.paperdoll && typeof char.paperdoll === 'object') wornSlots.forEach(s => toProtection(char.paperdoll[s]));
    if (Array.isArray(char.inventory)) char.inventory.forEach(it => { if (it && wornSlots.includes(it.slot)) toProtection(it); });
    if (Array.isArray(char.inventory)) {
        const seen = new Set();
        char.inventory.forEach(it => {
            if (!it || typeof it !== 'object') return;
            if (it.qty === undefined || it.qty === null || it.qty === '' || !Number.isFinite(Number(it.qty))) it.qty = 1;
            if (it.id) { if (seen.has(it.id)) it.id = `it_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`; seen.add(it.id); }
        });
    }
    return char;
}

// The CON modifier after Constitution drain, set on the character (the sheet then shows it).
export function conDrainModifier(char) {
    if (!char || !char.abilities || !char.abilities.constitution) return null;
    const score = typeof getEffectiveScore === 'function' ? getEffectiveScore(char, 'constitution') : char.abilities.constitution.score;
    const drain = clampInt(char.conDrain, 0, 18, 0);
    const effective = Math.max(0, score - drain);
    const baseMod = calculateModifier(score);
    const mod = effective > 0 ? calculateModifier(effective) : -3;
    char.abilities.constitution.modifier = mod;
    return { drain, effective, baseMod, mod };
}

// Ids are placed inside the controls' actions (data-on-click: fn('id')), so they must be
// plain word characters. Anything else (e.g. from a hand-edited or shared file)
// is rewritten, and every reference to it is updated to match.
export function sanitizeIds(char) {
    const clean = id => String(id ?? '').replace(/[^\w-]/g, '_');
    const remap = {};
    ['bagsOfHolding', 'mounts'].forEach(key => {
        if (!Array.isArray(char[key])) return;
        char[key].forEach(entry => {
            if (!entry || typeof entry !== 'object') return;
            const safe = clean(entry.id);
            if (safe !== entry.id) { remap[entry.id] = safe; entry.id = safe; }
        });
    });
    if (Array.isArray(char.inventory)) {
        char.inventory.forEach(item => {
            if (item && remap[item.location] !== undefined) item.location = remap[item.location];
        });
    }
    // Arcana and dominion lists also put their ids in onclick handlers.
    const freshId = () => `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const cleanList = list => { if (Array.isArray(list)) list.forEach(e => { if (e && typeof e === 'object') e.id = (e.id === undefined || e.id === null || e.id === '') ? freshId() : clean(e.id); }); };
    cleanList(char.chronicle);
    if (char.arcana && typeof char.arcana === 'object') {
        cleanList(char.arcana.research);
        if (char.arcana.mentor && typeof char.arcana.mentor === 'object') cleanList(char.arcana.mentor.spells);
        if (char.arcana.craft && typeof char.arcana.craft === 'object') cleanList(char.arcana.craft.book);
    }
    cleanList(char.companions);
    if (char.calendar && typeof char.calendar === 'object') { cleanList(char.calendar.timers); cleanList(char.calendar.events); }
    if (char.campaignNotes && typeof char.campaignNotes === 'object') {
        cleanList(char.campaignNotes.journalEntries);
        cleanList(char.campaignNotes.npcs);
        cleanList(char.campaignNotes.factions);
    }
    if (char.dominion && typeof char.dominion === 'object') {
        cleanList(char.dominion.resources);
        cleanList(char.dominion.officials);
    }
    const book = char.spellbook;
    if (book && typeof book === 'object') {
        const spellRemap = {};
        if (Array.isArray(book.customSpells)) {
            book.customSpells.forEach(sp => {
                if (!sp || typeof sp !== 'object') return;
                const safe = clean(sp.id);
                if (safe !== sp.id) { spellRemap[sp.id] = safe; sp.id = safe; }
            });
        }
        if (Array.isArray(book.knownSpellIds)) book.knownSpellIds = book.knownSpellIds.map(clean);
        if (book.preparedSpells && typeof book.preparedSpells === 'object') {
            const fixed = {};
            Object.entries(book.preparedSpells).forEach(([k, v]) => { fixed[clean(spellRemap[k] ?? k)] = v; });
            book.preparedSpells = fixed;
        }
    }
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    deityClericAlignments, deityAlignmentWarning, hasDivineCasting, getUnmetMinScores, getOverMaxScores,
    newCharacterId, ducatsToGp, normalizeCharacter, conDrainModifier, sanitizeIds
});
