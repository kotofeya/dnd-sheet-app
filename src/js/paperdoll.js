import { warriorItemNote } from './warrior-rules.js';
import { campaignCatalogue } from './campaign-rules.js';
// js/paperdoll.js — the equipment paperdoll: what is worn in each slot, the armour class it gives,
// curses and charges

import { renderSpellbooks } from './magic.js';
import { syncSkillsUI } from './skills.js';
import { modText } from './effects.js';
import { effectRows } from './effect-rules.js';
import { poolButton, storageButton } from './forge-options.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    calculateModifier, clampInt, debouncedSave, escapeHtml, getCreatureStage, jsStr, okToDiscard,
    refreshOrnaments, registerModalCloser, resetFormEdits, sheetAlert, sheetConfirm, watchFormEdits
} from './state.js';
import { ABILITY_KEYS } from './character-rules.js';
import { updateCombatVitals } from './combat.js';
import { canCharacterUseWeapon } from './weapons.js';
import { RC_MAGIC_ITEMS } from './items-data.js';
import {
    newItemId, addArmourFromCatalogue, recordMagicCharges, addWeaponFromCatalogue, magicUsableNote
} from './catalogue.js';
import { openAddItemModal } from './item-editor.js';
import { inventoryLocationName, syncInventoryUI } from './inventory.js';
import { applyConDrain, updateClassStats } from './app.js';
import { drawingFor, patchHtml } from './morph.js';
import { searchList } from './search.js';
import { artifactAbilityEffects, artifactTakeOffOk } from './artifacts.js';


import { extraGearSlots, invIsWithCharacter, invQty } from './inventory-rules.js';
export function gearSlotsFor(ch) { return [...PAPERDOLL_SLOTS,...extraGearSlots(ch).map(([key]) => key)]; }
export function wornSlotsFor(ch) { return [...WORN_SLOTS,...extraGearSlots(ch).map(([key]) => key)]; }
export function gearSlotLabel(ch,slot) { return SLOT_LABELS[slot] || extraGearSlots(ch).find(([key]) => key === slot)?.[1] || slot; }

export const STANDARD_ARMORS = [
    { id: 'suit_armor', name: 'Suit Armor', baseAC: 0, weight: 750, desc: 'Complete plate harness with full enclosed helm.' },
    { id: 'plate_mail', name: 'Plate Mail', baseAC: 3, weight: 500, desc: 'Plate breastplate and greaves with open helmet.' },
    { id: 'banded_mail', name: 'Banded Mail', baseAC: 4, weight: 450, desc: 'Chain mail with horizontal metal strips fastened into it.' },
    { id: 'chain_mail', name: 'Chain Mail', baseAC: 5, weight: 400, desc: 'Interlinked metal rings with mail coif.' },
    { id: 'scale_mail', name: 'Scale Mail', baseAC: 6, weight: 300, desc: 'Leather plates with metal scales or studs sewn on.' },
    { id: 'leather_armor', name: 'Leather Armor', baseAC: 7, weight: 200, desc: 'Cured boiled leather with leather cap.' },
    { id: 'shield', name: 'Shield', acBonus: 1, weight: 100, desc: 'Grants -1 descending AC bonus (reduces AC by 1).' }
];

export let activeSelectingSlot = null;
export const PAPERDOLL_SLOTS = ['head', 'neck', 'cloak', 'mainHand', 'armor', 'offHand', 'ringLeft', 'belt', 'ringRight', 'hands', 'boots'];
// Slots whose items protect by being worn (rings and cloaks of protection, displacer cloak...).
export const WORN_SLOTS = ['ringLeft', 'ringRight', 'cloak', 'neck', 'head', 'belt', 'boots', 'hands'];

// Bonus to every saving throw from worn magic items (ring of protection, etc.).
export function getEquippedSaveBonus(character) {
    const pd = character && character.paperdoll;
    if (!pd) return 0;
    const mystic = (character.characterClass || character.class) === 'Mystic';
    const worn = gearSlotsFor(character).reduce((sum, slot) => sum + (mystic && isProtectiveItem(pd[slot]) ? 0 : (Number(pd[slot]?.saveBonus) || 0)), 0);
    return worn + (mystic ? 0 : carriedActiveItems(character).reduce((s, it) => s + (Number(it.saveBonus) || 0), 0));
}
// Items that work without being worn ("works while carried"), if they are actually with the character.
export function carriedActiveItems(character) {
    return (character?.inventory || []).filter(it => it && it.activeWhileCarried && !it.isArmor && !it.isShield && invQty(it) > 0 && invIsWithCharacter(it,character));
}

// Bonuses to particular saving throws only (saveBonusBy: { death, wands, paralysis, breath, spells }).
// The Rules Cyclopedia's displacer cloak gives +2 vs. spells, wands/staves/rods and turn to stone.
export const SAVE_KEYS = ['death', 'wands', 'paralysis', 'breath', 'spells'];
export const KNOWN_SAVE_BONUS_BY = { misc_displacer_cloak: { wands: 2, paralysis: 2, spells: 2 } };
export function itemSaveBonusBy(it) {
    if (!it) return null;
    if (it.saveBonusBy && typeof it.saveBonusBy === 'object') return it.saveBonusBy;
    return KNOWN_SAVE_BONUS_BY[it.catalogId] || null;          // items added before this existed
}
export function getEquippedSaveBonuses(character) {
    const out = { death: 0, wands: 0, paralysis: 0, breath: 0, spells: 0 };
    const all = getEquippedSaveBonus(character);
    SAVE_KEYS.forEach(k => { out[k] += all; });
    const pd = (character && character.paperdoll) || {};
    const mystic = (character && (character.characterClass || character.class)) === 'Mystic';
    const items = [...gearSlotsFor(character).map(s => pd[s]), ...(mystic ? [] : carriedActiveItems(character))].filter(Boolean);
    items.forEach(it => {
        if (mystic && isProtectiveItem(it)) return;
        const by = itemSaveBonusBy(it);
        if (by) SAVE_KEYS.forEach(k => { out[k] += Number(by[k]) || 0; });
    });
    const rows = effectRows(character);
    for (const row of rows) {
        if (!row.reason) SAVE_KEYS.forEach(k => { if (row.stat === 'saves' || row.stat === k) out[k] += row.value; });
    }
    return out;
}
export function saveBonusByTag(it) {
    const by = itemSaveBonusBy(it);
    if (!by) return '';
    const names = { death: 'death', wands: 'wands', paralysis: 'stone', breath: 'breath', spells: 'spells' };
    const groups = {};
    SAVE_KEYS.forEach(k => { const v = Number(by[k]) || 0; if (v) (groups[v] = groups[v] || []).push(names[k]); });
    return Object.entries(groups).map(([v, ks]) => `<span class="tag" style="color: var(--info);" title="Saving throw bonus">Saves +${v} vs ${ks.join(', ')}</span>`).join('');
}

// Does this inventory item belong in this paperdoll slot?
export function needsBothHands(item) {
    if (!item) return false;
    const weapon = window.GlobalWeaponsDatabase?.[item.weaponId];
    return item.twoHanded || weapon?.type === '2h-melee' || (weapon?.type === 'missile' && /bow/i.test(weapon.name));
}
export function handConflict(ch,slot,it) {
    const pd = ch.paperdoll || {};
    return ((slot === 'mainHand' && pd.offHand && needsBothHands(it)) ||
        (slot === 'offHand' && needsBothHands(pd.mainHand))) ? 'This weapon needs both hands. Free the other hand first.' : '';
}
export function itemFitsSlot(item, slot) {
    if (!item) return false;
    if (slot === 'armor') return Boolean(item.isArmor);
    if (slot === 'offHand') return Boolean(item.isShield) || (item.category === 'weapon' && item.weaponId && window.GlobalWeaponsDatabase?.[item.weaponId]?.type === '1h-melee');
    if (slot === 'mainHand') return item.category === 'weapon' || ['wand', 'staff', 'rod'].includes(item.group);
    if (slot === 'ringLeft' || slot === 'ringRight') return item.slot === 'ring';
    return item.slot === slot;
}

// Which paperdoll slots an item can go in (empty list = not wearable/holdable).
export function slotsForItem(item, ch = window.currentCharacter) {
    if (!item || item.isValuable || Number(item.valueGP) > 0) return [];
    if (item.isArmor) return ['armor'];
    if (item.isShield) return ['offHand'];
    if (item.category === 'ammo') return [];
    if (item.category === 'weapon') {
        const t = window.GlobalWeaponsDatabase?.[item.weaponId]?.type;
        return t === '1h-melee' ? ['mainHand', 'offHand'] : ['mainHand'];
    }
    if (['wand', 'staff', 'rod'].includes(item.group) || item.techWeapon) return ['mainHand'];
    if (item.slot === 'ring') return ['ringLeft', 'ringRight'];
    if (wornSlotsFor(ch).includes(item.slot)) return [item.slot];
    return [];
}
// Suits any class may wear (Blackmoor battle armour, pressure suits): not barred by the class's armour rules.
// Mystics still never wear armour.
export function anyClassArmourOk(item, character) {
    const cls = character?.characterClass || character?.class || '';
    return Boolean(item && item.isArmor && item.anyClass) && cls !== 'Mystic';
}
export const SLOT_LABELS = { head: 'head', neck: 'neck', cloak: 'cloak', mainHand: 'main hand', armor: 'armour', offHand: 'off hand', ringLeft: 'left-hand ring', ringRight: 'right-hand ring', belt: 'belt', hands: 'hands', boots: 'feet' };

// Equip an inventory item straight from the inventory list (or the catalogue).
export async function equipInventoryItem(index, wantSlot = null) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return false;
    const item = currentCharacter.inventory[index];
    const slots = slotsForItem(item);
    if (!slots.length) return false;
    if (item.qty > 1 && (item.gearKey || item.forgeKey || item.artifact || item.charges != null || item.powers?.some(p => p.kind === 'charges'))) {
        await sheetAlert('Separate unique equipment into individual items before equipping.'); return false;
    }
    if (!invQty(item) || !invIsWithCharacter(item,currentCharacter)) {
        await sheetAlert('Move this item into carried inventory before equipping it.'); return false;
    }
    if (!currentCharacter.paperdoll) syncPaperdollUI();
    const pd = currentCharacter.paperdoll;
    const allowed = slots.filter(s => checkSlotRestriction(s, currentCharacter).allowed || (s === 'armor' && anyClassArmourOk(item, currentCharacter)));
    if (!allowed.length) { await sheetAlert(checkSlotRestriction(slots[0], currentCharacter).reason); return false; }
    const itemBlock = itemRestriction(item, allowed[0], currentCharacter);
    if (itemBlock) { await sheetAlert(itemBlock); return false; }
    if (item.isArmor && !anyClassArmourOk(item, currentCharacter) && !isArmourAllowed(currentCharacter, item.baseAC !== undefined ? Number(item.baseAC) : 7)) {
        await sheetAlert(`${currentCharacter.characterClass} cannot wear that armour (${ClassesDatabase[currentCharacter.characterClass]?.allowedArmor || 'restricted'}).`);
        return false;
    }
    let slot = wantSlot && allowed.includes(wantSlot) ? wantSlot : (allowed.find(s => !pd[s]) || allowed[0]);
    const conflict = handConflict(currentCharacter,slot,item);
    if (conflict) { await sheetAlert(conflict); return false; }
    const current = pd[slot];
    if (current) {
        if (current.isCursed) { await sheetAlert(`${current.name} is cursed and cannot be removed from your ${SLOT_LABELS[slot]} without remove curse.`); return false; }
        if (current.artifact && !(await artifactTakeOffOk(current))) return false;
        if (!(await sheetConfirm(`Swap ${current.name} for ${item.name}? ${current.name} goes back to the backpack.`, 'Swap'))) return false;
        const { id: _id, ...back } = current;
        currentCharacter.inventory.push({ ...back, lastGearSlot:slot, location: 'Backpack', qty: 1 });
        pd[slot] = null;
    }
    activeSelectingSlot = slot;
    equipFromInventory(index);
    return true;
}

// Catalogue items that fit a slot, for the equip window.
export function catalogueChoicesForSlot(slot) {
    const out = [];
    const db = window.GlobalWeaponsDatabase || {};
    if (slot === 'mainHand' || slot === 'offHand') {
        Object.values(db).filter(w => !/^(oil|holy|rock|unarmed)/.test(w.id) && (slot === 'mainHand' || w.type === '1h-melee'))
            .sort((a, b) => a.name.localeCompare(b.name)).forEach(w => out.push({ kind: 'weapon', id: w.id, name: w.name, note: 'Weapon',
                unusable: typeof canCharacterUseWeapon === 'function' && currentCharacter && !canCharacterUseWeapon(w, currentCharacter) ? pdNotUsableText() : '' }));
    }
    if (typeof RC_MAGIC_ITEMS !== 'undefined') {
        campaignCatalogue(RC_MAGIC_ITEMS).forEach(x => {
            const fits = (slot === 'mainHand' && (['wand', 'staff', 'rod'].includes(x.group) || x.techWeapon))
                || ((slot === 'ringLeft' || slot === 'ringRight') && x.slot === 'ring')
                || (x.slot && x.slot === slot);
            if (!fits) return;
            const note = x.houseRule ? 'House rule' : x.group === 'tech' ? 'Blackmoor (DA3)' : 'Rules Cyclopedia';
            // Items with variants (rings of protection +1..+4, bracers AC 7..3) are listed one by one.
            const barred = itemRestriction(x, slot, currentCharacter) ? (currentCharacter?.characterClass === 'Mystic' ? 'Not for mystics' : 'Does not fit') : '';
            const usableNote = typeof magicUsableNote === 'function' ? magicUsableNote(x) : '';
            const unusable = /^usable by/i.test(usableNote) ? pdNotUsableText() : '';
            if (Array.isArray(x.variants) && x.variants.length) x.variants.forEach((v, i) => out.push({ kind: 'magic', id: `${x.id}~${i}`, name: `${x.name} ${v.suffix}`, note, cursed: x.cursed, barred, unusable, anyClass: x.anyClass }));
            else out.push({ kind: 'magic', id: x.id, name: x.name, note, cursed: x.cursed, barred, unusable, anyClass: x.anyClass });
        });
    }
    return out;
}
// "Not usable by Magic-User" for catalogue items the character's class cannot use.
export function pdNotUsableText() {
    const cls = (currentCharacter && (currentCharacter.characterClass || currentCharacter.class)) || 'your class';
    return `Not usable by ${cls}`;
}
export let paperdollModalAnyClassOnly = false;
export function renderSlotCatalogue() {
    const list = document.getElementById('paperdoll-catalogue-list');
    if (!list || !activeSelectingSlot) return;
    const q = document.getElementById('paperdoll-catalogue-search')?.value || '';
    const items = searchList(catalogueChoicesForSlot(activeSelectingSlot).filter(c => !paperdollModalAnyClassOnly || c.anyClass), c => c.name, c => [c.name], q);
    patchHtml(list, items.length ? items.map(c => `
        <button type="button" class="pd-cat-item" ${c.barred ? `disabled title="${escapeHtml(c.barred)}" style="opacity: .5; cursor: not-allowed;"` : `data-on-click="equipFromCatalogue('${jsStr(c.kind)}', '${jsStr(c.id)}')"`}>
            <span>${escapeHtml(c.name)}${c.cursed ? ' <span class="tag" style="color: var(--danger);">Cursed</span>' : ''}${c.barred ? ` <span class="tag" style="color: var(--danger);">${escapeHtml(c.barred)}</span>` : ''}${!c.barred && c.unusable ? ` <span class="tag pd-unusable" style="color: var(--warn-strong);" title="Your class cannot normally use this">${escapeHtml(c.unusable)}</span>` : ''}</span>
            <span class="eyebrow">${escapeHtml(c.note)}</span>
        </button>`).join('') : '<div class="ledger-note">Nothing in the catalogue fits this slot.</div>');
}
// Add a catalogue item to the inventory, then put it straight into the slot being chosen.
export async function equipFromCatalogue(kind, id) {
    if (!currentCharacter || !activeSelectingSlot) return;
    const slot = activeSelectingSlot;
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    const before = currentCharacter.inventory.length;
    const quiet = { quiet: true };
    let got;
    if (kind === 'weapon') got = addWeaponFromCatalogue(id, quiet);
    else if (kind === 'magic') { const [mid, vi] = String(id).split('~'); got = await recordMagicCharges(mid, quiet, vi === undefined ? null : vi); if (got < 0) return; id = mid; }
    else if (kind === 'armour') got = addArmourFromCatalogue(id, quiet);
    const inv = currentCharacter.inventory;
    let idx = typeof got === 'number' && got >= 0 && inv[got] ? got : (inv.length > before ? inv.length - 1 : -1);
    if (idx < 0) idx = inv.map(i => i.catalogId).lastIndexOf(kind === 'weapon' ? 'weapon_' + id : id);
    if (idx < 0) return;
    activeSelectingSlot = slot;
    equipFromInventory(idx);
}

// ---------------------------------------------------------------------------
// Items that change ability scores ("Strength becomes 18", "+1 Dexterity").
// They count while worn on the paperdoll, or while carried if the item says so.
// The typed score stays the character's own; the modifier uses the changed score.
// ---------------------------------------------------------------------------
export const ABILITY_PREFIX = { strength: 'str', intelligence: 'int', wisdom: 'wis', dexterity: 'dex', constitution: 'con', charisma: 'cha' };
// Catalogue items whose effect on a score the Rules Cyclopedia states outright.
export const CATALOGUE_ABILITY_MODS = {
    misc_gauntlets_of_ogre_power: [{ ability: 'strength', mode: 'set', value: 18 }],
    ring_weakness: [{ ability: 'strength', mode: 'set', value: 3 }],            // cursed (RC p. 238)
};
export function itemAbilityMods(item) {
    if (!item) return [];
    const list = Array.isArray(item.abilityMods) ? item.abilityMods : (CATALOGUE_ABILITY_MODS[item.catalogId] || []);
    return list.filter(m => m && ABILITY_KEYS.includes(m.ability) && Number.isFinite(Number(m.value)))
        .map(m => ({ ability: m.ability, mode: m.mode === 'set' ? 'set' : 'add', value: Number(m.value) }));
}
export function abilityEffectsFor(character, key) {
    const out = [];
    const push = (item, how) => itemAbilityMods(item).filter(m => m.ability === key).forEach(m => out.push({ ...m, name: item.name || 'Item', how }));
    const pd = character?.paperdoll || {};
    gearSlotsFor(character).forEach(slot => { if (pd[slot]) push(pd[slot], 'worn'); });
    carriedActiveItems(character).forEach(it => push(it, 'carried'));
    // Changes left by artifact powers (a drain until the full moon...) and artifacts' constant ones.
    out.push(...artifactAbilityEffects(character, key));
    for (const r of effectRows(character)) {
        if (!r.reason && r.stat === key) out.push({ ability: key, name: r.name, how: r.how, mode: r.mode, value: r.value });
    }
    return out;
}
// "Becomes N" effects take the highest such value; "changes by" effects are then added.
export function getEffectiveScore(character, key) {
    const base = Number(character?.abilities?.[key]?.score) || 10;
    const fx = abilityEffectsFor(character, key);
    const sets = fx.filter(f => f.mode === 'set').map(f => f.value);
    const score = (sets.length ? Math.max(...sets) : base) + fx.filter(f => f.mode === 'add').reduce((a, f) => a + f.value, 0);
    return Math.max(1, score);
}
export function applyItemAbilityEffects(character = currentCharacter) {
    if (!character || !character.abilities) return;
    ABILITY_KEYS.forEach(key => {
        const a = character.abilities[key];
        if (!a) return;
        const base = Number(a.score) || 10;
        const eff = getEffectiveScore(character, key);
        if (key === 'constitution' && typeof applyConDrain === 'function') applyConDrain(character);   // uses the changed score
        else {
            a.modifier = calculateModifier(eff);
            const modEl = document.getElementById(`${ABILITY_PREFIX[key]}-mod`);
            if (modEl && character === currentCharacter) modEl.value = a.modifier;
        }
        if (character !== currentCharacter) return;
        const input = document.getElementById(`${ABILITY_PREFIX[key]}-score`);
        if (!input) return;
        let note = document.getElementById(`${ABILITY_PREFIX[key]}-item-note`);
        if (!note) {
            note = document.createElement('span');
            note.id = `${ABILITY_PREFIX[key]}-item-note`;
            note.className = 'ability-item-note';
            input.parentElement.insertBefore(note, input.nextSibling);
        }
        const fx = abilityEffectsFor(character, key);
        if (fx.length && eff !== base) {
            note.style.display = '';
            note.textContent = `→ ${eff}`;
            note.title = `Your own score ${base}; with effects ${eff}:\n` + fx.map(f => `${f.name} (${f.how}): ${f.mode === 'set' ? 'becomes ' + f.value : (f.value > 0 ? '+' : '') + f.value}`).join('\n');
        } else { note.style.display = 'none'; note.textContent = ''; note.title = ''; }
    });
    if (character === currentCharacter && typeof refreshOrnaments === 'function') { try { refreshOrnaments(); } catch (e) { /* ornaments are cosmetic */ } }
}

// Equipment changed: saves, AC and the paperdoll all follow.
export function afterEquipChange() {
    try { applyItemAbilityEffects(); } catch (e) { console.error(e); }
    if (typeof updateClassStats === 'function') { try { updateClassStats(); } catch (e) { console.error(e); syncPaperdollUI(); } }
    else syncPaperdollUI();
    if (currentCharacter) {
        syncSkillsUI();
        renderSpellbooks();
    }
}

// Armour and shield rules come from the class data (armour: any / none / leather /
// chainOrLighter, allowedShields), so new classes need no code changes here.
export function getArmourRule(character) {
    const cls = character?.characterClass || character?.class || 'Fighter';
    const data = window.ClassesDatabase?.[cls] || {};
    return { cls, armour: data.armour || 'any', shields: data.allowedShields !== false };
}

export function isArmourAllowed(character, baseAC) {
    const { armour } = getArmourRule(character);
    if (armour === 'none') return false;
    if (armour === 'leather') return Number(baseAC) >= 7;
    if (armour === 'chainOrLighter') return Number(baseAC) >= 5;
    return true;
}

export function checkSlotRestriction(slot, character) {
    if (!character) return { allowed: true };
    const { cls, armour, shields } = getArmourRule(character);

    // Mystics: no armour (the slot is closed). Shields and protective devices are refused item by
    // item (itemRestriction), so a mystic may still wear an ordinary ring, cloak, hat or amulet.
    if (slot === 'armor' && (armour === 'none' || cls === 'Mystic')) {
        return { allowed: false, reason: `${cls}s may not wear armour.` };
    }
    if (slot === 'offHand' && !shields && cls !== 'Mystic') {
        return { allowed: false, reason: `${cls}s may not use shields.` };
    }
    return { allowed: true };
}

// 1. Descending AC from armour, shield and protective rings and cloaks, with their magic
// Rules Cyclopedia: "Mystics can never wear armor of any type, nor can they ever use protective
// magical devices (such as rings, cloaks, etc.)". DD: no "armour class boosting items such as rings
// of protection". So a mystic refuses shields and anything that improves AC or saving throws.
export function isProtectiveItem(it) {
    if (!it) return false;
    if (it.isShield === true || it.isArmor) return true;
    if (Number(it.acBonus) || Number(it.saveBonus) || it.saveBonusBy || (it.armourAC != null && it.armourAC !== '')) return true;
    if (Array.isArray(it.variants) && it.variants.some(v => Number(v.acBonus) || Number(v.saveBonus) || (v.armourAC != null && v.armourAC !== ''))) return true;
    return /\b(protection|displacement|defen[cs]e)\b/i.test(String(it.name || '')) && !/\bscroll\b/i.test(String(it.name || ''));
}
export function itemRestriction(item, slot, character) {
    const cls = character?.characterClass || character?.class || '';
    if (!item) return '';
    // Centaur barding (PC1 Table 19) fits only a centaur, and a centaur's body armour must be barding.
    if (item.centaurOnly && cls !== 'Centaur') return `${item.name || 'This barding'} is made for a centaur.`;
    if (cls === 'Centaur' && slot === 'armor' && item.isArmor && !item.centaurOnly && !item.anyClass)
        return `A centaur needs barding made for its body (PC1): ${item.name || 'this armour'} does not fit. Look for Centaur Barding in the catalogue.`;
    // Pegataur barding (PC2 p. 39) likewise.
    if (item.pegataurOnly && cls !== 'Pegataur') return `${item.name || 'This barding'} is made for a pegataur.`;
    if (cls === 'Pegataur' && slot === 'armor' && item.isArmor && !item.pegataurOnly && !item.anyClass)
        return `A pegataur needs barding made for its horse body (PC2): ${item.name || 'this armour'} does not fit. Look for Pegataur Barding in the catalogue.`;
    if (cls !== 'Mystic') return '';
    if (slot === 'offHand' ? isShieldItem(item) : isProtectiveItem(item)) {
        return `Mystics never use shields or protective devices (rings, cloaks, bracers of protection...): ${item.name || 'this item'} is not allowed.`;
    }
    return '';
}

// Natural (unarmoured) AC: mystics by level (DD Table 4-8); creature heroes such as the
// centaur by stage (PC1: AC 8 while young, AC 7 after). null = ordinary AC 9.
export function getNaturalArmourClass(character) {
    const info = window.ClassesDatabase?.[character.characterClass];
    if (!info) return null;
    const lvl = clampInt(character.level, 1, 36, 1);
    if (info.mysticTable) return info.mysticTable.armourClass[lvl] ?? 9;
    const stage = typeof getCreatureStage === 'function' ? getCreatureStage(character) : null;
    if (stage && stage.armourClass !== undefined) return stage.armourClass;
    if (Array.isArray(info.naturalArmourByLevel) && info.naturalArmourByLevel[lvl] !== undefined) return info.naturalArmourByLevel[lvl];
    return info.naturalArmourClass ?? null;
}

export function calculateEquippedArmorAC(character) {
    return armourBreakdown(character).total;
}
export function armourBreakdown(character) {
    const lines = [];
    if (!character) return { total: 9, lines };
    const natural = getNaturalArmourClass(character);
    const pd = character.paperdoll || {};
    // Unarmoured AC is 9 unless the class has a natural AC.
    let baseAC = natural ?? 9;
    lines.push({ name: natural == null ? 'Unarmoured' : 'Natural armour', value: baseAC });
    const adjust = (name, bonus) => {
        if (!bonus) return;
        baseAC -= bonus;
        lines.push({ name, value: bonus > 0 ? -bonus : '+' + Math.abs(bonus) });
    };

    // Armour: its base AC minus its magic bonus (in BECMI, armour +1 improves AC by 1, i.e. subtracts 1)
    if (pd.armor) {
        const armorBase = pd.armor.baseAC !== undefined ? Number(pd.armor.baseAC) : 7;
        const armorMagic = Number(pd.armor.magicBonus) || 0;
        // With natural armour, worn armour only counts if it is better (PC1/PC2).
        if (natural == null || armorBase - armorMagic < natural) {
            baseAC = armorBase;
            lines[0] = { name: pd.armor.name || 'Armour', value: armorBase };
            adjust('Armour enchantment', armorMagic);
        }
    }

    // Bracers of defense (house rule): armour-equivalent AC, only with no armour and no shield.
    const bracers = activeBracers(character);
    if (bracers && Number(bracers.armourAC) < baseAC) {
        baseAC = Number(bracers.armourAC);
        lines[0] = { name: bracers.name || 'Bracers', value: baseAC };
    }

    // Shield: −1 AC, plus its enchantment
    if (pd.offHand && pd.offHand.isShield && (character.characterClass || character.class) !== 'Mystic') {
        const shieldBonus = 1 + (Number(pd.offHand.magicBonus) || 0);
        adjust(pd.offHand.name || 'Shield', shieldBonus);
    }

    // Protective rings and cloaks (Ring of Protection, Cloak of Protection)
    const mystic = (character.characterClass || character.class) === 'Mystic';
    wornSlotsFor(character).forEach(slot => {
        const it = pd[slot];
        if (mystic && it && isProtectiveItem(it)) return;
        if (it && it.acBonus) {
            adjust(it.name || slot, Number(it.acBonus));
        } else if (it && it.magicBonus && !it.catalogId && (slot.includes('ring') || slot === 'cloak')) {
            // Older hand-entered items: a "+N" ring or cloak counted as protection.
            adjust(it.name || slot, Number(it.magicBonus));
        }
    });
    if (!mystic) carriedActiveItems(character).forEach(it => adjust(it.name || 'Carried item', Number(it.acBonus)));
    for (const row of effectRows(character)) if (row.stat === 'ac' && !row.reason) adjust(row.name, row.value);
    return { total: baseAC, lines };
}

// Worn bracers of defense, if they are working (no armour worn, no shield carried).
export function wornBracers(character) {
    const pd = character && character.paperdoll;
    if (!pd) return null;
    for (const slot of wornSlotsFor(character)) { const it = pd[slot]; if (it && it.armourAC != null && it.armourAC !== '') return it; }
    return null;
}
export function activeBracers(character) {
    const it = wornBracers(character);
    const pd = character && character.paperdoll;
    if (!it || pd.armor || isShieldItem(pd.offHand)) return null;
    return it;
}

// Only real shields improve AC from the off hand (a torch or dagger does not).
export function isShieldItem(item) {
    if (!item) return false;
    if (item.isShield === true || item.acBonus !== undefined) return true;
    return /\bshield\b/i.test(String(item.name || ''));
}

// One-time upgrade of equipment saved by earlier versions:
//  - armour used to be stored with its enchantment already subtracted from baseAC,
//    which made the bonus count twice; restore the raw AC;
//  - anything held in the off hand used to count as a shield.
// Catalogue items saved with effects they should not have (fixed in the catalogue later):
// an ointment of blessing only helps for 1 turn after use; a ring of spell turning works
// 2d6 times a day (not a store of charges); a ring of wishes holds 1-4 wishes, not 1-10.
export function fixCatalogueItemData(character) {
    const all = [...((character && character.inventory) || []), ...Object.values((character && character.paperdoll) || {})].filter(Boolean);
    all.forEach(it => {
        if (it.catalogId === 'misc_ointment_blessing') { delete it.acBonus; delete it.saveBonus; }
        if (it.catalogId === 'ring_spell_turning' && it.chargesRule) { delete it.charges; delete it.chargesRule; }
        if (it.catalogId === 'ring_wishes' && Number(it.charges) > 4) it.charges = 4;
    });
}

export function migrateLegacyEquipment(character) {
    try { fixCatalogueItemData(character); } catch (e) { console.error(e); }
    if (!character || character.equipmentVersion >= 2) return;
    const pd = character.paperdoll;
    if (pd && typeof pd === 'object') {
        const armor = pd.armor;
        if (armor && !armor.isArmor && Number(armor.magicBonus) && armor.baseAC !== undefined) {
            armor.baseAC = Number(armor.baseAC) + Number(armor.magicBonus);
        }
        if (pd.offHand && pd.offHand.isShield && !isShieldItem({ ...pd.offHand, isShield: false })) {
            pd.offHand.isShield = false;
        }
    }
    character.equipmentVersion = 2;
}

// 2. Taking an item off, unless it is cursed
export async function unequipSlot(slotKey) {
    if (!currentCharacter || !currentCharacter.paperdoll) return;
    const item = currentCharacter.paperdoll[slotKey];
    if (!item) return;

    // Cursed items (Rules Cyclopedia): they cannot be taken off without remove curse
    if (item.isCursed) {
        const override = await sheetConfirm(
            `CURSED ITEM COMPULSION!\n${item.name} is cursed and magically binds to you. You cannot voluntarily remove or discard it.\n\nCast "Remove Curse" to break the attunement and unequip?`
        , 'Remove curse & unequip');
        if (!override) return;
    }

    // An artifact that cannot be taken off, or that does something when it is (js/artifacts.js).
    if (item.artifact && !(await artifactTakeOffOk(item))) return;

    // Back into the inventory
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    const { id: _id, ...back } = item;
    currentCharacter.inventory.push({ ...back, lastGearSlot:slotKey, location: 'Backpack', qty: 1 });
    currentCharacter.paperdoll[slotKey] = null;

    afterEquipChange();
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// 3. Using a charge of a worn wand or staff
export function spendItemCharge(slotKey) {
    if (!currentCharacter || !currentCharacter.paperdoll?.[slotKey]) return;
    const item = currentCharacter.paperdoll[slotKey];
    if (item.charges === undefined || item.charges === null) return;

    if (item.charges <= 1) {
        item.charges = 0;
        item.magicBonus = 0;
        sheetAlert(`${item.name} used its last charge: it is now an ordinary, non-magical item.`);
    } else {
        item.charges -= 1;
    }

    syncPaperdollUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// 4. Drawing the slots, with their bonuses and charges
export function syncPaperdollUI() {
    if (!currentCharacter) return;
    if (!currentCharacter.paperdoll) {
        currentCharacter.paperdoll = {
            head: null, neck: null, cloak: null, mainHand: null,
            armor: null, offHand: null, ringLeft: null, belt: null,
            ringRight: null, hands: null, boots: null
        };
    }
    if (!('hands' in currentCharacter.paperdoll)) currentCharacter.paperdoll.hands = null;

    function renderPaperdollEffectsList() {
    const list = drawingFor(document.getElementById('paperdoll-effects-list'));
    const countBadge = document.getElementById('active-magic-count');
    if (!list || !currentCharacter) return;

    list.innerHTML = '';
    const pd = currentCharacter.paperdoll || {};
    const activeItems = [];
    const modifiers = effectRows(currentCharacter);

    Object.entries(pd).forEach(([slot, item]) => {
        if (item && (Number(item.magicBonus) || item.isCursed || (item.charges !== undefined && item.charges !== null) || item.desc || item.spellStorage || item.concentration || item.acBonus || item.saveBonus || item.talents || item.enemyBonus || item.armourAC != null || itemAbilityMods(item).length || modifiers.some(m => m.owner === item))) {
            activeItems.push({ slot, item });
        }
    });

    const panel = countBadge?.parentElement?.parentElement;
    panel?.classList.toggle('pd-no-effects', !activeItems.length && currentCharacter.sheetSections?.empty !== 'show');
    if (countBadge) countBadge.innerText = `${activeItems.length} active`;

    if (activeItems.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-sm); padding: 8px; text-align: center; border: 1px dashed color-mix(in srgb, var(--text-main) 5%, transparent); border-radius: 2px;">No active magical items equipped. Equip enchanted rings, cloaks, weapons, or armor to see effects.</div>';
        return;
    }

    activeItems.forEach(({ slot, item }) => {
        const row = document.createElement('div');
        row.style.cssText = 'border: 1px solid var(--border-color); border-radius: 2px; padding: 8px 10px; background: var(--inset); display: flex; flex-direction: column; gap: 4px;';
        
        const rules = [
            ...[warriorItemNote(currentCharacter,item)].filter(Boolean),
            ...itemAbilityMods(item).map(m => modText({ ...m, stat:m.ability })),
            ...modifiers.filter(m => m.owner === item).map(m =>
                [modText(m), m.effect.condition, m.reason].filter(Boolean).join(' · '))
        ];
        const bonusBadge = item.magicBonus && item.magicBonus !== 0
            ? `<span style="font-size: var(--fs-xs); color: ${item.magicBonus > 0 ? 'var(--info)' : 'var(--danger)'}; font-weight: bold; border: 1px solid currentColor; padding: 0 4px; border-radius: 2px;">${item.magicBonus > 0 ? '+' : ''}${Number(item.magicBonus)}</span>`
            : '';

        const cursedBadge = item.isCursed
            ? `<span style="font-size: var(--fs-xs); color: var(--danger); font-weight: bold; background: color-mix(in srgb, var(--danger) 15%, transparent); border: 1px solid var(--danger); padding: 0 4px; border-radius: 2px; display: inline-flex; align-items: center; gap: 3px;">${getIcon('skull', 13)} Cursed</span>`
            : '';

        const concBadge = item.concentration
            ? `<span style="font-size: var(--fs-xs); color: var(--arcane); font-weight: bold; border: 1px solid var(--arcane); padding: 0 4px; border-radius: 2px; display: inline-flex; align-items: center; gap: 3px;" title="Requires concentration: cannot move or cast spells while using it">${getIcon('brain', 13)} Requires concentration</span>`
            : '';

        const chargeBlock = item.pool ? `<span>${Number(item.charges)}/${Number(item.pool.max)}</span>${poolButton(-1, slot)}` : item.charges !== undefined && item.charges !== null
            ? `<div style="display: flex; align-items: center; gap: 4px;">
                 <span style="font-size: var(--fs-xs); color: var(--accent-gold); font-weight: bold; display: inline-flex; align-items: center; gap: 3px;">${getIcon('zap', 13)} ${Number(item.charges)} charges</span>
                 <button type="button" class="btn btn-sm" data-on-click="spendItemCharge('${jsStr(slot)}')" title="Spend one charge of ${escapeHtml(item.name)}" ${Number(item.charges) <= 0 ? 'disabled' : ''}>Use charge</button>
               </div>`
            : '';

        row.innerHTML = `
            <div class="pd-effect-head">
                <div class="pd-effect-id">
                    <span class="eyebrow">${escapeHtml(SLOT_LABELS[slot] || slot)}</span>
                    <strong>${escapeHtml(item.name)}</strong>
                    ${bonusBadge}
                    ${cursedBadge}
                    ${concBadge}
                    ${item.enemyBonus ? `<span class="tag" style="color: var(--info);">+${Number(item.enemyBonus.bonus)} vs ${escapeHtml(item.enemyBonus.name)}</span>` : ''}
                    ${item.acBonus && !item.isShield ? `<span class="tag" style="color: var(--info);">AC -${Number(item.acBonus)}</span>` : ''}
                    ${item.saveBonus ? `<span class="tag" style="color: var(--info);">Saves +${Number(item.saveBonus)}</span>` : ''}${saveBonusByTag(item)}
                    ${item.armourAC != null ? (activeBracers(currentCharacter) === item ? `<span class="tag" style="color: var(--info);">AC ${Number(item.armourAC)}</span>` : `<span class="tag" style="color: var(--warn);" title="Bracers work only with no armour and no shield">AC ${Number(item.armourAC)}: inactive (armour or shield)</span>`) : ''}
                </div>
                ${chargeBlock}${item.spellStorage ? storageButton(-1, slot) : ''}
            </div>
            ${rules.length ? `<div class="pd-mods">${rules.map(rule => `<span>${escapeHtml(rule)}</span>`).join('')}</div>` : ''}
            ${item.desc ? (() => {
                // Long rules text is folded to a few lines with a "more" button (no scroll box inside a scroll box).
                const long = String(item.desc).length > 120;
                const open = pdOpenEffects.has(slot);
                return `<div id="pd-eff-${slot}" class="pd-effect-desc${long && !open ? ' clamped' : ''}">${escapeHtml(item.desc)}</div>`
                    + (long ? `<button type="button" class="pd-more-btn" data-on-click="togglePdEffectText('${jsStr(slot)}')" aria-expanded="${open}" aria-controls="pd-eff-${slot}">${open ? 'Hide details' : 'Full description'}</button>` : '');
            })() : ''}
        `;
        list.appendChild(row);
    });
}

    const cls = currentCharacter.characterClass || currentCharacter.class || 'Fighter';
    const warnBadge = document.getElementById('paperdoll-class-warning');
    if (warnBadge) {
        if (cls === 'Mystic') {
            warnBadge.innerText = 'Mystic: No Armour, Shields or Protective Items';
            warnBadge.style.display = 'inline-block';
        } else if (cls === 'Magic-User') {
            warnBadge.innerText = 'Magic-User: No Armour or Shields';
            warnBadge.style.display = 'inline-block';
        } else if (cls === 'Thief' || cls === 'Assassin') {
            warnBadge.innerText = `${cls}: Leather Armour Only (No Shields)`;
            warnBadge.style.display = 'inline-block';
        } else {
            warnBadge.style.display = 'none';
        }
    }

    const slots = PAPERDOLL_SLOTS;

    slots.forEach(slotKey => {
        const el = document.getElementById(`slot-${slotKey}`);
        if (!el) return;
        const item = currentCharacter.paperdoll[slotKey];
        const contentEl = el.querySelector('.slot-content');
        let restriction = checkSlotRestriction(slotKey, currentCharacter);
        if (!restriction.allowed && slotKey === 'armor' && anyClassArmourOk(item, currentCharacter)) restriction = { allowed: true };

        el.classList.remove('equipped', 'restricted', 'limited');
        const cls = currentCharacter.characterClass || currentCharacter.class || '';

        if (!restriction.allowed && slotKey === 'armor' && !item && cls !== 'Mystic') {
            // No ordinary armour for this class, but suits any class may wear still fit.
            el.classList.add('limited');
            if (contentEl) { contentEl.innerText = 'Suits only'; contentEl.removeAttribute('title'); }
            el.title = `${restriction.reason} Suits any class may wear (Blackmoor battle armour, pressure suits) can still go here: click to choose one.`;
            el.style.borderColor = '';
        } else if (!restriction.allowed) {
            el.classList.add('restricted');
            if (contentEl) { contentEl.innerText = 'Prohibited'; contentEl.removeAttribute('title'); }
            el.title = restriction.reason;
            el.style.borderColor = '';
        } else if (item) {
            el.classList.add('equipped');
            
            let displayTitle = item.name;
            // Catalogue and forged items already carry the bonus in their name.
            if (item.magicBonus && item.magicBonus !== 0 && !/[+-]\d/.test(String(item.name))) {
                displayTitle = (item.magicBonus > 0 ? `+${item.magicBonus} ` : `${item.magicBonus} `) + displayTitle;
            }
            const nameHtml = escapeHtml(displayTitle);
            const skullHtml = item.isCursed ? `${getIcon('skull', 12)} ` : '';
            const chargesHtml = (item.charges !== undefined && item.charges !== null) ? ` <span class="pd-charges">(${item.charges}&nbsp;${getIcon('zap', 11)})</span>` : '';
            if (item.isCursed) displayTitle = 'Cursed: ' + displayTitle;
            if (item.charges !== undefined && item.charges !== null) displayTitle += ` (${item.charges} charges)`;

            if (contentEl) { patchHtml(contentEl, skullHtml + nameHtml + chargesHtml); contentEl.title = displayTitle; }
            el.title = `${displayTitle}: click for details, swap or unequip`;
            if (item.isCursed) el.style.borderColor = 'var(--danger)';
            else el.style.borderColor = (Number(item.magicBonus) > 0) ? 'var(--info)' : 'var(--accent-gold)';
        } else {
            if (contentEl) { contentEl.innerText = 'Empty'; contentEl.removeAttribute('title'); }
            el.title = `Empty ${gearSlotLabel(currentCharacter,slotKey)} slot: click to equip something`;
            el.style.borderColor = '';
        }
    });

    const autoBaseAC = calculateEquippedArmorAC(currentCharacter);
    const acBaseInput = document.getElementById('ac-base');
    if (acBaseInput) {
        acBaseInput.value = autoBaseAC;
        if (typeof updateCombatVitals === 'function') updateCombatVitals();
    }

    renderPaperdollEffectsList();
}

export function handleSlotClick(slotKey) {
    if (!currentCharacter) return;
    const restriction = checkSlotRestriction(slotKey, currentCharacter);
    if (!restriction.allowed) {
        // A suit any class may wear can still go on (or come off) the armour slot.
        const worn = currentCharacter.paperdoll && currentCharacter.paperdoll[slotKey];
        if (slotKey === 'armor' && worn && anyClassArmourOk(worn, currentCharacter)) { openSlotMenu(slotKey); return; }
        if (slotKey === 'armor' && (currentCharacter.characterClass || '') !== 'Mystic') { openPaperdollModal(slotKey, { anyClassOnly: true }); return; }
        sheetAlert(restriction.reason);
        return;
    }

    // A filled slot opens a small menu (Details, Swap…, Unequip) instead of unequipping at once.
    if (currentCharacter.paperdoll && currentCharacter.paperdoll[slotKey]) {
        openSlotMenu(slotKey);
        return;
    }

    openPaperdollModal(slotKey);

}

export let pdShowAllItems = false;          // "Show all items" in the equip window (off: only items that fit)
export let pdModalOpts = {};
export function openPaperdollModal(slotKey, opts = {}) {
    activeSelectingSlot = slotKey;
    pdModalOpts = opts || {};
    pdShowAllItems = false;
    closeSlotMenu();
    const modal = document.getElementById('paperdoll-modal');
    const titleEl = document.getElementById('paperdoll-modal-title');
    const warnEl = document.getElementById('paperdoll-modal-warning');
    const container = document.getElementById('paperdoll-options-container');

    if (!modal || !container) return;

    if (warnEl) warnEl.style.display = 'none';
    if (titleEl) titleEl.innerText = `Equip: ${gearSlotLabel(currentCharacter,slotKey)}`;
    container.innerHTML = '';
    const cls = currentCharacter.characterClass || currentCharacter.class || 'Fighter';

    // Swapping: say what is worn now and where it goes.
    const worn = currentCharacter.paperdoll && currentCharacter.paperdoll[slotKey];
    if (worn) {
        const note = document.createElement('div');
        note.className = 'ledger-note pd-worn-note';
        note.textContent = `Now worn: ${worn.name}. Whatever you choose replaces it, and ${worn.name} goes back to the backpack.`;
        container.appendChild(note);
    }

    if (opts.anyClassOnly) {
        const note = document.createElement('div');
        note.className = 'ledger-note';
        note.textContent = `${cls}s may not wear armour, but suits any class may wear (Blackmoor battle armour, pressure suits) can go here.`;
        container.appendChild(note);
    } else if (slotKey === 'armor') {
        STANDARD_ARMORS.filter(a => a.id !== 'shield').forEach(arm => {
            const isAllowed = isArmourAllowed(currentCharacter, arm.baseAC);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pd-opt';
            btn.style.cssText = `cursor: ${isAllowed ? 'pointer' : 'not-allowed'}; opacity: ${isAllowed ? '1' : '0.5'};`;
            btn.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <strong style="color: var(--accent-gold);">${arm.name} (AC ${arm.baseAC})</strong>
                    <span style="font-size: var(--fs-xs); color: var(--text-muted);">${arm.weight} cn</span>
                </div>
                <div style="font-size: var(--fs-xs); color: var(--text-muted);">${isAllowed ? arm.desc : `Not usable by ${escapeHtml(cls)}. ${arm.desc}`}</div>
            `;
            if (isAllowed) btn.onclick = () => equipStandardArmor(arm);
            else btn.disabled = true;
            container.appendChild(btn);
        });
    } else if (slotKey === 'offHand') {
        const shield = STANDARD_ARMORS.find(a => a.id === 'shield');
        const isAllowed = getArmourRule(currentCharacter).shields && cls !== 'Mystic';
        if (shield && isAllowed) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pd-opt';
            btn.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <strong style="color: var(--accent-gold);">Shield (-1 AC bonus)</strong>
                    <span style="font-size: var(--fs-xs); color: var(--text-muted);">${shield.weight} cn</span>
                </div>
                <div style="font-size: var(--fs-xs); color: var(--text-muted);">${shield.desc}</div>
            `;
            btn.onclick = () => equipShieldItem(shield);
            container.appendChild(btn);
        }
    }

    // Your own items first (those that fit; "Show all items" lists the rest too).
    const hasInv = (currentCharacter.inventory || []).some(it => !(it.isValuable || it.valueGP > 0));
    if (hasInv) {
        const sec = document.createElement('div');
        sec.innerHTML = `
            <div class="pd-section-head"><span class="pd-section-title">From your inventory</span>
                <label class="pd-show-all"><input type="checkbox" id="pd-show-all" data-on-change="setPdShowAll(this.checked)"> Show all items</label></div>
            <div id="pd-inv-list" class="pd-inv-list"></div>`;
        container.appendChild(sec);
    }

    // From the catalogue (searchable).
    const catChoices = catalogueChoicesForSlot(slotKey).filter(c => !opts.anyClassOnly || c.anyClass);
    paperdollModalAnyClassOnly = Boolean(opts.anyClassOnly);
    if (catChoices.length) {
        const sec = document.createElement('div');
        sec.innerHTML = `
            <div class="pd-section-title">From the catalogue</div>
            <input type="search" id="paperdoll-catalogue-search" class="stat-input arc-input" placeholder="Search ${catChoices.length} items" aria-label="Search the catalogue" data-on-input="renderSlotCatalogue()" style="margin: 4px 0;">
            <div id="paperdoll-catalogue-list" class="pd-cat-list"></div>`;
        container.appendChild(sec);
    } else if (slotKey === 'armor' || slotKey === 'offHand') {
        const sec = document.createElement('div');
        sec.innerHTML = `<button type="button" class="btn btn-sm" data-on-click="closePaperdollModal(); openCatalogue('forge')">Make magic ${slotKey === 'armor' ? 'armour' : 'shield'} in the Magic forge</button>`;
        container.appendChild(sec);
    }

    modal.style.display = 'flex';
    const card = modal.querySelector('.card');
    if (card) card.scrollTop = 0;
    const form = pdCustomForm();             // only the custom-item fields count as typing (not search or filters)
    if (form) { watchFormEdits(form); resetFormEdits(form); }
    renderSlotInventory();
    if (catChoices.length) renderSlotCatalogue();
}

// The inventory part of the equip window.
export function renderSlotInventory() {
    const list = document.getElementById('pd-inv-list');
    const slotKey = activeSelectingSlot;
    if (!list || !slotKey || !currentCharacter) return;
    const invItems = currentCharacter.inventory || [];
    const opts = pdModalOpts || {};
    const order = invItems.map((it, idx) => ({ it, idx, fits: itemFitsSlot(it, slotKey) }))
        .filter(o => invQty(o.it) && invIsWithCharacter(o.it,currentCharacter) && !(o.it.isValuable || o.it.valueGP > 0))
        .filter(o => !opts.anyClassOnly || anyClassArmourOk(o.it, currentCharacter))
        .filter(o => pdShowAllItems || o.fits)
        .sort((a, b) => Number(b.fits) - Number(a.fits));
    list.innerHTML = '';
    if (!order.length) {
        list.innerHTML = `<div class="ledger-note">Nothing you own fits the ${escapeHtml(gearSlotLabel(currentCharacter,slotKey))} slot. Tick “Show all items” to choose something else.</div>`;
        return;
    }
    order.forEach(({ it, idx, fits }) => {
        const barred = itemRestriction(it, slotKey, currentCharacter);
        if (barred) fits = false;
        const where = typeof inventoryLocationName === 'function' ? inventoryLocationName(it) : (it.location || 'Backpack');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pd-opt pd-inv-opt';
        btn.innerHTML = `
            <span style="color: ${fits ? 'var(--accent-gold)' : 'var(--text-main)'}; font-size: var(--fs-sm);">${escapeHtml(it.name)}${barred ? ' <span class="tag" style="color: var(--danger);">Not for mystics</span>' : ''}</span>
            <span style="font-size: var(--fs-xs); color: var(--text-muted); white-space: nowrap;">${escapeHtml(where)} · ${it.weight || 0} cn</span>
        `;
        if (barred) { btn.disabled = true; btn.title = barred; btn.style.opacity = '0.5'; btn.style.cursor = 'not-allowed'; }
        else btn.onclick = () => equipFromInventory(idx);
        list.appendChild(btn);
    });
}
export function setPdShowAll(on) { pdShowAllItems = Boolean(on); renderSlotInventory(); }

// ---------------------------------------------------------------------------
// The small menu on a filled slot: Details, Swap…, Unequip.
export let pdMenuJustClosed = null;
export function closeSlotMenu() {
    const m = document.getElementById('pd-slot-menu');
    if (m) m.remove();
}
export function openSlotMenu(slotKey) {
    const item = currentCharacter && currentCharacter.paperdoll && currentCharacter.paperdoll[slotKey];
    const slotEl = document.getElementById(`slot-${slotKey}`);
    if (!item || !slotEl) return;
    if (pdMenuJustClosed && pdMenuJustClosed.slot === slotKey && Date.now() - pdMenuJustClosed.t < 400) { pdMenuJustClosed = null; return; }   // second click on the same slot closes it
    closeSlotMenu();
    const m = document.createElement('div');
    m.id = 'pd-slot-menu';
    m.className = 'pd-slot-menu';
    m.dataset.slot = slotKey;
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', `${item.name} (${gearSlotLabel(currentCharacter,slotKey)})`);
    m.innerHTML = `
        <div class="pd-menu-title" title="${escapeHtml(item.name)}">${item.isCursed ? getIcon('skull', 12) + ' ' : ''}${escapeHtml(item.name)}</div>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="pdMenuDetails('${jsStr(slotKey)}')">Details</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="pdMenuSwap('${jsStr(slotKey)}')">Swap…</button>
        <button type="button" role="menuitem" class="btn btn-sm btn-danger" data-on-click="pdMenuUnequip('${jsStr(slotKey)}')">Unequip</button>`;
    document.body.appendChild(m);
    const r = slotEl.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    m.querySelector('button')?.focus();
}
export function pdItemDetailsText(item, slotKey) {
    const lines = [`${item.name} (${gearSlotLabel(currentCharacter,slotKey)})`];
    const facts = [];
    if (Number(item.magicBonus)) facts.push(`${Number(item.magicBonus) > 0 ? '+' : ''}${Number(item.magicBonus)} magic`);
    if (item.isArmor || slotKey === 'armor') facts.push(`AC ${item.baseAC !== undefined ? Number(item.baseAC) : 7}${Number(item.magicBonus) ? ` (${(item.baseAC !== undefined ? Number(item.baseAC) : 7) - Number(item.magicBonus)} with magic)` : ''}`);
    if (item.isShield) facts.push('Shield: AC -1');
    if (item.acBonus && !item.isShield) facts.push(`AC -${Number(item.acBonus)}`);
    if (item.saveBonus) facts.push(`Saves +${Number(item.saveBonus)}`);
    if (item.charges !== undefined && item.charges !== null && item.charges !== '') facts.push(`${item.charges} charges`);
    if (item.isCursed) facts.push('Cursed');
    if (item.concentration) facts.push('Requires concentration');
    if (Number(item.weight)) facts.push(`${Number(item.weight)} cn`);
    if (facts.length) lines.push(facts.join(' · '));
    if (item.desc) lines.push('', item.desc);
    return lines.join('\n');
}
export function pdMenuDetails(slotKey) {
    const item = currentCharacter?.paperdoll?.[slotKey];
    closeSlotMenu();
    if (item) sheetAlert(pdItemDetailsText(item, slotKey));
}
export async function pdMenuSwap(slotKey) {
    const item = currentCharacter?.paperdoll?.[slotKey];
    closeSlotMenu();
    if (!item) return;
    // A cursed item must come off first (remove curse), then the slot is free to fill.
    if (item.isCursed) {
        await unequipSlot(slotKey);
        if (currentCharacter.paperdoll[slotKey]) return;
    }
    const restricted = !checkSlotRestriction(slotKey, currentCharacter).allowed;
    openPaperdollModal(slotKey, restricted && slotKey === 'armor' ? { anyClassOnly: true } : {});
}
export function pdMenuUnequip(slotKey) { closeSlotMenu(); unequipSlot(slotKey); }
// A click anywhere else closes the menu.
document.addEventListener('pointerdown', e => {
    const m = document.getElementById('pd-slot-menu');
    if (!m || m.contains(/** @type {Node} */ (e.target))) return;
    const slotEl = document.getElementById(`slot-${m.dataset.slot}`);
    if (slotEl && slotEl.contains(/** @type {Node} */ (e.target))) pdMenuJustClosed = { slot: m.dataset.slot, t: Date.now() };
    closeSlotMenu();
}, true);
window.addEventListener('resize', closeSlotMenu);
document.addEventListener('scroll', closeSlotMenu, true);

// A name too long for its slot is shown whole, in a small label under the slot, while the slot is
// pointed at or has the keyboard. Names that fit get no label. The slot's own tooltip is held back
// meanwhile, so the name does not show twice.
/** @param {Element} slot */
export function slotNameCut(slot) {
    const c = /** @type {HTMLElement | null} */ (slot.querySelector('.slot-content'));
    return Boolean(c && (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1));
}
/** @param {HTMLElement} slot */
export function showSlotNameTip(slot) {
    const key = slot.id.replace(/^slot-/, '');
    const item = currentCharacter && currentCharacter.paperdoll && currentCharacter.paperdoll[key];
    hideSlotNameTip();                        // another slot's label (and its tooltip given back)
    if (!item || !slotNameCut(slot) || document.getElementById('pd-slot-menu')) return;
    let tip = document.getElementById('pd-name-tip');
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'pd-name-tip';
        tip.className = 'pd-name-tip';
        tip.setAttribute('role', 'tooltip');
        document.body.appendChild(tip);
    }
    const content = slot.querySelector('.slot-content');
    const name = (content && content.getAttribute('title')) || (content && content.textContent) || '';
    tip.innerHTML = `${escapeHtml(name)}<span class="pd-tip-hint">${escapeHtml(SLOT_LABELS[key] || key)}</span>`;
    tip.hidden = false;
    if (slot.title) { slot.dataset.tipTitle = slot.title; slot.removeAttribute('title'); }
    slot.setAttribute('aria-describedby', 'pd-name-tip');
    const r = slot.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const left = Math.min(Math.max(6, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - 6);
    const below = r.bottom + 6 + t.height <= window.innerHeight - 4;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(below ? r.bottom + 6 : Math.max(4, r.top - t.height - 6))}px`;
}
export function hideSlotNameTip() {
    const tip = document.getElementById('pd-name-tip');
    if (tip) tip.hidden = true;
    document.querySelectorAll('.paperdoll-slot[data-tip-title]').forEach(s => {
        const el = /** @type {HTMLElement} */ (s);
        el.title = el.dataset.tipTitle || '';
        delete el.dataset.tipTitle;
        el.removeAttribute('aria-describedby');
    });
}
document.addEventListener('pointerover', e => {
    const slot = e.target instanceof Element ? e.target.closest('.paperdoll-slot') : null;
    const tip = document.getElementById('pd-name-tip');
    if (slot && !(slot.dataset.tipTitle !== undefined && tip && !tip.hidden)) showSlotNameTip(/** @type {HTMLElement} */ (slot));
    else if (!slot) hideSlotNameTip();
});
document.addEventListener('focusin', e => {
    const slot = e.target instanceof Element && e.target.classList.contains('paperdoll-slot') ? e.target : null;
    if (slot) showSlotNameTip(/** @type {HTMLElement} */ (slot)); else hideSlotNameTip();
});
document.addEventListener('focusout', e => { if (e.target instanceof Element && e.target.classList.contains('paperdoll-slot')) hideSlotNameTip(); });
document.addEventListener('pointerdown', hideSlotNameTip, true);
document.addEventListener('scroll', hideSlotNameTip, true);

// The worn item goes back to the backpack when something else is put in its slot.
export function pdStowCurrent(slotKey) {
    const pd = currentCharacter && currentCharacter.paperdoll;
    const cur = pd && pd[slotKey];
    if (!cur) return;
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    const { id: _id, ...back } = cur;
    currentCharacter.inventory.push({ ...back, lastGearSlot:slotKey, location: 'Backpack', qty: 1 });
    pd[slotKey] = null;
}

// Longer effect text folds open and shut.
export const pdOpenEffects = new Set();
export function togglePdEffectText(slot) {
    const el = document.getElementById(`pd-eff-${slot}`);
    if (!el) return;
    const open = el.classList.contains('clamped');
    el.classList.toggle('clamped', !open);
    if (open) pdOpenEffects.add(slot); else pdOpenEffects.delete(slot);
    const btn = el.nextElementSibling;
    if (btn && btn.classList.contains('pd-more-btn')) { btn.textContent = open ? 'Hide details' : 'Full description'; btn.setAttribute('aria-expanded', String(open)); }
}

export function equipFromInventory(invIndex) {
    if (!currentCharacter || !activeSelectingSlot) return;
    const item = currentCharacter.inventory[invIndex];
    if (!item) return;
    let block = !invQty(item) || !invIsWithCharacter(item,currentCharacter) ? 'Move the item to carried inventory first.' :
        handConflict(currentCharacter,activeSelectingSlot,item) || itemRestriction(item, activeSelectingSlot, currentCharacter);
    const slotNow = activeSelectingSlot;
    if (!block && slotNow === 'armor' && !item.isArmor && item.baseAC === undefined) block = `${item.name} is not armour.`;
    if (!block && slotNow !== 'armor' && item.isArmor) block = `${item.name} is armour: put it in the armour slot.`;
    if (!block && item.isShield && slotNow !== 'offHand') block = `${item.name} is a shield: it goes in the off hand.`;
    if (!block && slotNow === 'armor' && !anyClassArmourOk(item, currentCharacter) && !isArmourAllowed(currentCharacter, item.baseAC !== undefined ? Number(item.baseAC) : 7))
        block = `${currentCharacter.characterClass} cannot wear that armour (${ClassesDatabase[currentCharacter.characterClass]?.allowedArmor || 'restricted'}).`;
    if (!block && slotNow === 'offHand' && item.isShield && !checkSlotRestriction('offHand', currentCharacter).allowed) block = checkSlotRestriction('offHand', currentCharacter).reason;
    if (block) {
        const warn = document.getElementById('paperdoll-modal-warning');
        if (warn) { warn.textContent = block; warn.style.display = 'block'; } else sheetAlert(block);
        return false;
    }

    if (item.qty > 1 && (item.gearKey || item.forgeKey || item.artifact || item.charges != null || item.powers?.some(p => p.kind === 'charges'))) {
        sheetAlert('Separate unique equipment into individual items before equipping.'); return false;
    }
    const split = item.qty > 1;
    if (split) {
        item.qty -= 1;
    } else {
        currentCharacter.inventory.splice(invIndex, 1);
    }
    pdStowCurrent(activeSelectingSlot);

    const { qty: _qty, location: _loc, id: _id, uid: _uid, forTrade: _ft, ...rest } = item;
    if (split) {
        delete rest.gearKey; delete rest.duKey; delete rest.forgeKey;
        if (rest.artifact) rest.artifact = { ...rest.artifact, id:newItemId() };
    }
    currentCharacter.paperdoll[activeSelectingSlot] = {
        ...JSON.parse(JSON.stringify(rest)),
        uid:split ? newItemId() : item.uid,
        name: item.name,
        weight: item.weight || 0,
        magicBonus: item.magicBonus || 0,
        isCursed: item.isCursed || false,
        concentration: item.concentration || false,
        charges: item.charges,
        desc: item.desc || '',
        weaponId: item.weaponId,
        isShield: activeSelectingSlot === 'offHand' && isShieldItem(item),
        // Store the RAW armour AC; the enchantment is applied once in calculateEquippedArmorAC.
        baseAC: activeSelectingSlot === 'armor' ? (item.baseAC !== undefined ? Number(item.baseAC) : 7) : undefined
    };

    closePaperdollModal();
    afterEquipChange();
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function closePaperdollModal() {
    const modal = document.getElementById('paperdoll-modal');
    if (modal) modal.style.display = 'none';
    resetFormEdits(pdCustomForm());
    activeSelectingSlot = null;
}
export function pdCustomForm() { return null; }   // the slot window no longer has a form of its own
// "Make a new item for this slot": the item window, set up for this slot; the item is equipped once added.
export function pdNewItemForSlot() {
    const slot = activeSelectingSlot;
    if (!slot) return;
    const kind = { armor: 'armour', offHand: 'shield', mainHand: 'weapon', ringLeft: 'ring', ringRight: 'ring' }[slot] || 'worn';
    closePaperdollModal();
    openAddItemModal(kind, { kind, equipSlot: slot, slot, magic: kind === 'ring' || kind === 'worn' });
}
// Esc or a click outside: the custom-item form asks before throwing away what was typed.
export async function pdCloseModalAsk() {
    if (!(await okToDiscard(pdCustomForm()))) return;
    closePaperdollModal();
}

export function handlePaperdollModalBackdrop(event) {
    if (event.target && event.target.id === 'paperdoll-modal') pdCloseModalAsk();
}
if (typeof registerModalCloser === 'function') {
    registerModalCloser('paperdoll-modal', pdCloseModalAsk);
    registerModalCloser('pd-slot-menu', closeSlotMenu);
}

export function equipStandardArmor(armorData) {
    if (!currentCharacter) return;
    const cls = currentCharacter.characterClass || currentCharacter.class || 'Fighter';
    const raceSize = cls === 'Halfling' ? 'Halfling' : 'Human';
    pdStowCurrent('armor');
    currentCharacter.paperdoll.armor = {
        name: armorData.name,
        baseAC: armorData.baseAC,
        weight: armorData.weight,
        size: raceSize,
        isArmor: true,
        magicBonus: 0,
        isCursed: false
    };
    closePaperdollModal();
    afterEquipChange();
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function equipShieldItem(shieldData) {
    if (!currentCharacter) return;
    if (handConflict(currentCharacter,'offHand',shieldData)) return sheetAlert('Free your off hand first.');
    pdStowCurrent('offHand');
    currentCharacter.paperdoll.offHand = {
        name: shieldData.name,
        acBonus: 1,
        weight: shieldData.weight,
        isShield: true,
        magicBonus: 0,
        isCursed: false
    };
    closePaperdollModal();
    afterEquipChange();
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    getEquippedSaveBonus, carriedActiveItems, itemSaveBonusBy, getEquippedSaveBonuses, saveBonusByTag,
    itemFitsSlot, slotsForItem, anyClassArmourOk, equipInventoryItem, catalogueChoicesForSlot,
    pdNotUsableText, renderSlotCatalogue, equipFromCatalogue, itemAbilityMods, abilityEffectsFor,
    getEffectiveScore, applyItemAbilityEffects, afterEquipChange, getArmourRule, isArmourAllowed,
    checkSlotRestriction, isProtectiveItem, itemRestriction, getNaturalArmourClass,
    calculateEquippedArmorAC, wornBracers, activeBracers, isShieldItem, fixCatalogueItemData,
    migrateLegacyEquipment, unequipSlot, spendItemCharge, syncPaperdollUI, handleSlotClick,
    openPaperdollModal, renderSlotInventory, setPdShowAll, closeSlotMenu, openSlotMenu,
    pdItemDetailsText, pdMenuDetails, pdMenuSwap, pdMenuUnequip, pdStowCurrent, togglePdEffectText,
    equipFromInventory, closePaperdollModal, pdCustomForm, pdNewItemForSlot, pdCloseModalAsk,
    handlePaperdollModalBackdrop, equipStandardArmor, equipShieldItem
});
