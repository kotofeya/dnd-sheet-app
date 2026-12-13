// Effects are stored on their source. Only the derived values change when a source expires.
import { invIsWithCharacter, invQty } from './inventory-rules.js';
import { ABILITY_KEYS } from './character-rules.js';
import { gearSlotsFor } from './paperdoll.js';

export const EFFECT_STATS = {
    ac: 'Armour class', saves: 'All saves', death: 'Death / poison', wands: 'Wands',
    paralysis: 'Paralysis / stone', breath: 'Breath', spells: 'Spells / rods / staves',
    attack: 'Attack', damage: 'Damage', initiative: 'Initiative',
    strength: 'Strength', intelligence: 'Intelligence', wisdom: 'Wisdom',
    dexterity: 'Dexterity', constitution: 'Constitution', charisma: 'Charisma',
    movement: 'Movement (ft/round)', capacity: 'Carrying capacity (cn)', skill: 'General skill',
    caster: 'Caster level', ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['slot' + (i + 1), 'Spell slots, level ' + (i + 1)])),
    resistance: 'Resistance (%)', immunity: 'Immunity', vulnerability: 'Vulnerability (%)', note: 'Other rule'
};

export function effectSources(ch) {
    const list = [];
    const collect = (owner, how) => {
        if (!Array.isArray(owner?.sheetEffects)) return;
        owner.sheetEffects.forEach((effect, index) => {
            if (!effect || !Array.isArray(effect.mods)) return;
            const expired = effect.until != null && Number(ch.calendar?.t) >= effect.until;
            const active = !expired && effect.enabled !== false;
            list.push({ effect, owner, index, how, active, expired,
                name: [how === 'character' ? '' : owner.name, effect.name].filter(Boolean).join(' · ') || 'Effect' });
        });
    };
    collect(ch, 'character');
    for (const slot of gearSlotsFor(ch)) collect(ch?.paperdoll?.[slot], 'worn');
    for (const it of ch?.inventory || []) {
        if (it?.activeWhileCarried && it.sheetEffects && !it.isArmor && !it.isShield && invQty(it) && invIsWithCharacter(it, ch)) collect(it, 'carried');
    }
    for (const set of ch?.gearSets || []) {
        const pieces = gearSlotsFor(ch).filter(slot => ch.paperdoll?.[slot]?.gearSet === set.name).length;
        for (const tier of set.tiers || []) if (pieces >= tier.count) {
            const first = list.length;
            collect(tier,'set');
            for (const row of list.slice(first)) row.name = set.name + ' (' + tier.count + ') · ' + (row.effect.name || 'Bonus');
        }
    }
    return list;
}

// Named groups keep the strongest bonus and strongest penalty per statistic.
// Unnamed modifiers add together. Never rewrite a base score or the source record.
export function effectRows(ch) {
    const rows = [];
    const winners = new Map();
    for (const source of effectSources(ch)) {
        if (!source.active) continue;
        for (const mod of source.effect.mods) {
            if (!mod || !Object.hasOwn(EFFECT_STATS, mod.stat) || !Number.isFinite(Number(mod.value))) continue;
            const value = Number(mod.value);
            const detail = String(mod.detail || '').trim();
            const group = String(source.effect.group || '').trim().toLowerCase();
            const blocked = ch.characterClass === 'Mystic' && source.owner !== ch &&
                ['ac','saves','death','wands','paralysis','breath','spells'].includes(mod.stat);
            const mode = mod.mode === 'set' && ABILITY_KEYS.includes(mod.stat) ? 'set' : 'add';
            const row = { ...source, stat: mod.stat, mode, value, detail, reason: blocked ? 'Mystic restriction' : '' };
            rows.push(row);
            if (blocked || !group) continue;
            const key = JSON.stringify([group, mod.stat, mode, mod.stat === 'skill' ? detail.toLowerCase() : '', value < 0]);
            const previous = winners.get(key);
            if (previous && Math.abs(previous.value) >= Math.abs(value)) row.reason = 'Not stacked';
            else {
                if (previous) previous.reason = 'Not stacked';
                winners.set(key, row);
            }
        }
    }
    return rows;
}

export function effectBonus(ch, stat, skill = '') {
    return effectRows(ch).reduce((sum, r) => {
        if (r.reason || r.mode === 'set' || r.stat !== stat) return sum;
        if (stat === 'skill' && r.detail && r.detail.toLowerCase() !== String(skill || '').toLowerCase()) return sum;
        return sum + r.value;
    }, 0);
}

export function effectCasting(ch, profile) {
    if (!profile.type || !profile.effectiveLevel) return profile;
    const rows = effectRows(ch).filter(r => !r.reason);
    const bonus = stat => rows.reduce((n, r) => n + (r.stat === stat ? r.value : 0), 0);
    return { ...profile, effectiveLevel: Math.max(1, profile.effectiveLevel + bonus('caster')),
        slots: profile.slots.map((n, i) => Math.max(0, Number(n || 0) + bonus('slot' + (i + 1)))) };
}
