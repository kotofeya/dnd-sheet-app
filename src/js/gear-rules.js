// Equipment changes are planned against actual owned items. A plan contains no saved copies.
import { gearSlotsFor, gearSlotLabel, needsBothHands, slotsForItem, itemRestriction, isArmourAllowed,
    anyClassArmourOk, checkSlotRestriction, getEffectiveScore, getEquippedSaveBonuses, armourBreakdown } from './paperdoll.js';
import { invIsWithCharacter, invQty, calculateCarriedWeight, sameItemStack, packWarnings, isMagicItem } from './inventory-rules.js';
import { getEncumbranceTier, encumbranceBarMax } from './inventory.js';
import { effectRows, effectBonus, EFFECT_STATS } from './effect-rules.js';
import { canCharacterUseWeapon, weaponAttackFigures } from './weapons.js';
import { newItemId } from './catalogue.js';
import { calculateModifier, getCreatureStage } from './state.js';
import { ABILITY_KEYS } from './character-rules.js';
import { savesAt } from './chronicle.js';
import { modText } from './effects.js';

export function captureGear(ch) {
    const slots = {};
    for (const slot of gearSlotsFor(ch)) {
        const it = ch.paperdoll?.[slot];
        if (!it) continue;
        if (!it.gearKey) it.gearKey = newItemId();
        it.lastGearSlot = slot;
        slots[slot] = { key:it.gearKey, name:it.name };
    }
    return slots;
}
export function wearingLoadout(ch,loadout) {
    if (!loadout?.slots) return false;
    const slots = gearSlotsFor(ch);
    return Object.keys(loadout.slots || {}).every(k => slots.includes(k)) &&
        slots.every(k => {
            const it = ch.paperdoll?.[k], ref = loadout.slots?.[k];
            return it ? !!ref?.key && it.gearKey === ref.key : !ref;
        });
}
export function gearBlock(ch,it,slot) {
    const bypass = anyClassArmourOk(it,ch);
    const allowed = checkSlotRestriction(slot,ch);
    if (!allowed.allowed && !(slot === 'armor' && bypass)) return allowed.reason;
    const reason = itemRestriction(it,slot,ch);
    if (reason) return reason;
    if (slot === 'armor' && !bypass && !isArmourAllowed(ch,Number(it.baseAC ?? 7)))
        return (ch.characterClass || 'Your class') + ' cannot wear ' + it.name + '.';
    const weapon = window.GlobalWeaponsDatabase?.[it.weaponId];
    if (weapon && !canCharacterUseWeapon(weapon,ch)) return it.name + ' is restricted for ' + ch.characterClass + '.';
    return '';
}

export function gearWarnings(ch) {
    const pd = ch.paperdoll || {}, warnings = packWarnings(ch);
    if (pd.offHand && needsBothHands(pd.mainHand)) warnings.push('A two-handed weapon needs your off hand free.');
    for (const slot of gearSlotsFor(ch)) {
        const it = pd[slot];
        if (!it) continue;
        const reason = gearBlock(ch,it,slot);
        if (reason) warnings.push(reason);
        if (it.forgeOptions?.requirements) warnings.push(it.name + ' requires ' + it.forgeOptions.requirements);
        if (it.isCursed) warnings.push(it.name + ' is cursed and cannot be swapped.');
    }
    for (const row of effectRows(ch)) if (row.reason)
        warnings.push(row.name + ' · ' + EFFECT_STATS[row.stat] + ' · ' + row.reason);
    const weight = calculateCarriedWeight(ch);
    if (weight > encumbranceBarMax(ch)) warnings.push('Over capacity by ' + (weight - encumbranceBarMax(ch)).toFixed(1) + ' cn.');
    return [...new Set(warnings)];
}

// A single comparison changes one slot. A full loadout also clears slots saved as empty.
export function gearPlan(ch,loadout,change = null) {
    const slots = gearSlotsFor(ch), pd = ch.paperdoll || {}, inv = ch.inventory || [];
    const target = {}, errors = [], changes = [], taken = new Set();
    const available = [...inv,...slots.map(s => pd[s]).filter(Boolean)];
    if (change && !slots.includes(change.slot)) errors.push('That equipment slot is unavailable.');
    if (!change) {
        if (!loadout?.slots) errors.push('Invalid loadout.');
        for (const slot of Object.keys(loadout?.slots || {})) if (!slots.includes(slot)) errors.push('Missing slot for ' + loadout.slots[slot]?.name);
    }
    for (const slot of slots) {
        const old = pd[slot], ref = loadout?.slots?.[slot];
        let next = null;
        if (change) next = change.slot === slot ? inv[change.index] : old;
        else if (ref) {
            const found = available.filter(it => ref.key && it.gearKey === ref.key);
            if (found.length !== 1) { errors.push(ref.name + (found.length ? ' has an ambiguous identity.' : ' is missing.')); continue; }
            next = found[0];
        }
        if (change && change.slot === slot && !next) errors.push('That item is unavailable.');
        target[slot] = next || null;
        if (next) {
            if (taken.has(next)) errors.push(next.name + ' cannot occupy two slots.');
            taken.add(next);
        }
        if (next === old || (!next && !old)) continue;
        changes.push([gearSlotLabel(ch,slot),old?.name || 'Empty',next?.name || 'Empty']);
        if (old?.isCursed) errors.push(old.name + ' is cursed. Remove the curse separately.');
        if (old?.artifact?.rules?.noRemove || old?.artifact?.onRemove) errors.push(old.name + ' requires manual removal.');
        if (!next) continue;
        if (inv.includes(next)) {
            if (!invIsWithCharacter(next,ch) || (next.location && !['Carried','Backpack','Pouch','Sack','Saddlebags'].includes(next.location)
                && ![...(ch.packs || []),...(ch.bagsOfHolding || [])].some(p => p.id === next.location)))
                errors.push(next.name + ' is not in carried inventory.');
            if (invQty(next) !== 1) errors.push(next.name + ' must be a single, available item. Split the stack first.');
        }
        const fits = slotsForItem(next,ch);
        if (!fits.includes(slot) && (fits.length || next.lastGearSlot !== slot))
            errors.push(next.name + ' does not fit ' + gearSlotLabel(ch,slot) + '.');
        const blocked = gearBlock(ch,next,slot);
        if (blocked) errors.push(blocked);
    }
    if (needsBothHands(target.mainHand) && target.offHand) errors.push('Free the off hand for the two-handed weapon.');
    if (errors.length) return { errors:[...new Set(errors)], changes, next:null, warnings:[] };
    const inventory = inv.filter(it => !taken.has(it));
    const paperdoll = { ...pd };
    for (const slot of slots) {
        const old = pd[slot], it = target[slot];
        if (old && !taken.has(old)) inventory.push({ ...old, lastGearSlot:slot, qty:1,location:'Backpack' });
        if (it === old) continue;
        if (!it) { paperdoll[slot] = null; continue; }
        const { qty,location,forTrade,...rest } = it;
        paperdoll[slot] = { ...rest, lastGearSlot:slot };
    }
    const next = { ...ch, inventory,paperdoll };
    return { errors, changes, next, warnings:gearWarnings(next) };
}
export function applyGearPlan(ch,loadout,change = null) {
    const plan = gearPlan(ch,loadout,change);
    if (plan.next) {
        ch.inventory = plan.next.inventory;
        ch.paperdoll = plan.next.paperdoll;
    }
    return plan;
}

export function gearFigures(source) {
    // Some legacy sheet helpers initialise missing IDs. Keep previews completely detached.
    const ch = JSON.parse(JSON.stringify(source));
    ch.abilities ||= {};
    const values = {};
    for (const key of ABILITY_KEYS) {
        const score = Math.max(0,getEffectiveScore(ch,key) - (key === 'constitution' ? Number(ch.conDrain || 0) : 0));
        values[EFFECT_STATS[key]] = score;
        ch.abilities[key] = { ...ch.abilities[key],modifier:calculateModifier(score) };
    }
    values['Armour class'] = armourBreakdown(ch).total - ch.abilities.dexterity.modifier;
    const saves = getEquippedSaveBonuses(ch);
    const base = savesAt(ch,Number(ch.level || 1),getCreatureStage(ch));
    Object.keys(saves).forEach((key,i) => {
        const bonus = saves[key] + (key === 'spells' ? ch.abilities.wisdom.modifier : 0);
        values[EFFECT_STATS[key] + (base ? ' save' : ' save bonus')] = base ? Math.max(2,base[i]-bonus) : bonus;
    });
    const it = ch.paperdoll?.mainHand;
    const feat = it && (ch.weaponFeats || []).find(f => f.weaponId === it.weaponId);
    const weapon = it?.weaponId && window.GlobalWeaponsDatabase?.[it.weaponId];
    const figures = weapon?.armed ? weaponAttackFigures(feat || {weaponId:it.weaponId,rank:'B'},ch,'armed') : null;
    const plus = Number(it?.magicBonus || 0);
    values['Attack vs armed'] = figures ? figures.toHit : ch.abilities.strength.modifier + plus + effectBonus(ch,'attack');
    values.Damage = figures ? figures.damage : 'Modifier ' + (ch.abilities.strength.modifier + plus + effectBonus(ch,'damage'));
    const weight = calculateCarriedWeight(ch), speed = getEncumbranceTier(weight,ch)?.speed || 0;
    const mystic = window.ClassesDatabase?.[ch.characterClass]?.mysticTable;
    const perRound = mystic ? Math.floor(mystic.movementPerRound[ch.level]*speed/120) : Math.floor(speed/3);
    values['Movement / round'] = perRound ? Math.max(0,perRound + effectBonus(ch,'movement')) : 0;
    values['Load / capacity (cn)'] = weight + ' / ' + encumbranceBarMax(ch);
    const mods = effectRows(ch).filter(r => !r.reason);
    for (const stat of ['resistance','immunity','vulnerability']) values[EFFECT_STATS[stat]] =
        mods.filter(r => r.stat === stat).map(modText).join(', ') || '—';
    values['Active effects'] = mods.map(r => r.name + ' · ' + modText(r)).join(', ') || '—';
    return values;
}
export function gearSummary(ch) {
    const equipped = Object.values(ch.paperdoll || {}).filter(Boolean);
    const items = [...(ch.inventory || []),...equipped];
    const count = a => a.reduce((n,it) => n+invQty(it),0);
    const cost = items.reduce((n,it) => {
        const price = it.story?.estimate;
        const estimate = price != null && price !== '' ? Number(price) : Number(it.valueGP) || Number(it.cost);
        return n + (estimate || 0)*invQty(it);
    },0);
    const weight = calculateCarriedWeight(ch), capacity = encumbranceBarMax(ch);
    return { total:count(items), equipped:equipped.length, magic:count(items.filter(it => it.magic || it.magicBonus || it.artifact || isMagicItem(it))),
        artifacts:count(items.filter(it => it.artifact)),weight,capacity,cost };
}
export function splitGear(ch,it,amount) {
    if (!ch.inventory.includes(it) || !sameItemStack(it,it) || !Number.isInteger(amount) || amount <= 0 || amount >= invQty(it)) return false;
    const copy = JSON.parse(JSON.stringify(it));
    Object.assign(copy,{qty:amount,id:newItemId(),uid:newItemId()});
    it.qty -= amount;
    ch.inventory.splice(ch.inventory.indexOf(it)+1,0,copy);
    return true;
}
export function mergeGear(ch,it) {
    const targets = ch.inventory.filter(o => o !== it && (o.location || 'Backpack') === (it.location || 'Backpack') &&
        !!o.forTrade === !!it.forTrade && sameItemStack(it,o));
    if (!targets.length || !ch.inventory.includes(it)) return false;
    it.qty = invQty(it) + targets.reduce((n,o) => n + invQty(o),0);
    ch.inventory = ch.inventory.filter(o => !targets.includes(o));
    return true;
}

export function inheritGearUpgrade(old,next) {
    for (const key of ['gearKey','lastGearSlot','pinned']) if (old[key]!=null) next[key]=old[key];
    next.gearSet ??= old.gearSet;
    next.story = {...old.story,history:[old.story?.history,'Upgraded '+old.name+' → '+next.name].filter(Boolean).join('\n')};
    if (old.charges!=null && next.charges!=null) next.charges = Math.min(old.charges,next.charges);
    for (const [i,power] of (next.powers || []).entries()) {
        const previous = old.powers?.[i];
        if (previous?.remaining!=null && power.remaining!=null && previous.kind===power.kind)
            power.remaining = Math.min(previous.remaining,power.remaining);
    }
}
