// js/item-editor.js — the Add / Edit item dialog of the Inventory tab: the form, its kinds of
// item (weapon, armour, worn, potion…), magic effects, and saving the item back to the inventory.

import { itemEffectsHtml } from './effects.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    clampInt, debouncedSave, escapeHtml, jsStr, okToDiscard, resetFormEdits, watchFormEdits
} from './state.js';
import { afterEquipChange, equipInventoryItem, itemAbilityMods } from './paperdoll.js';
import { forgeItemSet, forgeSet, openCatalogue, parseCostGp, weaponWeight } from './catalogue.js';
import {
    gearEditWarning, sameItemStack, invQty, wornSlotChoices, itemArmourChoices, itemKindOf, itemWeaponChoices, MAGIC_ITEM_GROUPS
} from './inventory-rules.js';
import { inventoryLocationName, inventoryPlaces, syncInventoryUI } from './inventory.js';
import { patchHtml } from './morph.js';
import { openArtifactForItem } from './artifacts.js';


// ----- The item window: one form for every kind of item --------------------------------------------
// You first say what the item is; the form then shows only what matters for that kind, and a summary
// line says exactly what the item will do on the sheet.
export let editingItemIndex = null;

export let itemForm = null;            // what the form shows

export let itemFormEquipSlot = null;   // made from the paperdoll: equip it in this slot once saved

export const ITEM_KINDS = [
    { id: 'gear', label: 'Gear', hint: 'Rope, tools, a lute: anything simply carried' },
    { id: 'weapon', label: 'Weapon' },
    { id: 'ammo', label: 'Ammunition', hint: 'Arrows, quarrels, sling stones' },
    { id: 'armour', label: 'Armour' },
    { id: 'shield', label: 'Shield' },
    { id: 'ring', label: 'Ring' },
    { id: 'worn', label: 'Worn item', hint: 'Amulet, necklace, cloak, helm, belt, gloves, bracers, boots' },
    { id: 'wand', label: 'Wand, staff or rod' },
    { id: 'potion', label: 'Potion' },
    { id: 'scroll', label: 'Scroll' },
    { id: 'consumable', label: 'Supplies', hint: 'Rations, torches, oil, holy water' },
];

export const ITEM_ALWAYS_MAGIC = ['wand', 'potion', 'scroll'];

export const ITEM_ENCHANT_KINDS = ['weapon', 'ammo', 'armour', 'shield'];

export const ITEM_PROTECT_KINDS = ['ring', 'worn', 'gear', 'wand'];

export const ITEM_EFFECT_KINDS = ['gear', 'weapon', 'armour', 'shield', 'ring', 'worn', 'wand'];

export const ITEM_EFFECT_ABILITIES = [['strength', 'Strength'], ['intelligence', 'Intelligence'], ['wisdom', 'Wisdom'], ['dexterity', 'Dexterity'], ['constitution', 'Constitution'], ['charisma', 'Charisma']];

export function itemFormBlank(kind = 'gear') {
    return {
        kind, name: '', qty: kind === 'ammo' ? 20 : 1, weight: kind === 'ammo' ? 1 : 0, cost: '', location: 'Backpack', desc: '',
        weaponId: '', armourId: '', customAC: 7, slot: 'neck', wandType: 'wand',
        magic: ITEM_ALWAYS_MAGIC.includes(kind) || kind === 'ring', enchant: 0,
        protection: 0, splitProtection: false, acBonus: 0, saveBonus: 0,
        charges: '', usesCount: '', usesPer: 'day', abilityMods: [], carried: false, concentration: false, cursed: false, note: '',
    };
}

export function itemFormFromItem(it) {
    const kind = itemKindOf(it);
    const f = itemFormBlank(kind);
    Object.assign(f, {
        name: it.name || '', qty: invQty(it), weight: Number(it.weight) || 0, cost: Number(it.cost) ? Number(it.cost) : '',
        location: it.location || 'Backpack', desc: it.desc || '', weaponId: it.weaponId || '',
        slot: kind === 'worn' ? it.slot : 'neck', wandType: ['wand', 'staff', 'rod'].includes(it.group) ? it.group : 'wand',
        magic: it.magic === true || MAGIC_ITEM_GROUPS.includes(it.group) || Boolean(Number(it.magicBonus) || Number(it.saveBonus) || (Number(it.acBonus) && !it.isShield)) || ITEM_ALWAYS_MAGIC.includes(kind),
        sheetEffects: JSON.parse(JSON.stringify(it.sheetEffects || [])),
        charges: it.charges ?? '', abilityMods: typeof itemAbilityMods === 'function' ? itemAbilityMods(it) : (it.abilityMods || []),
        carried: Boolean(it.activeWhileCarried), concentration: Boolean(it.concentration), cursed: Boolean(it.isCursed),
        usesCount: it.usesPer && Number(it.usesPer.count) > 0 ? Number(it.usesPer.count) : '', usesPer: (it.usesPer && it.usesPer.per) || 'day',
    });
    if (ITEM_ENCHANT_KINDS.includes(kind)) f.enchant = Number(it.magicBonus) || 0;
    if (kind === 'armour') {
        const ac = it.baseAC !== undefined && it.baseAC !== null ? Number(it.baseAC) : 7;
        const choices = itemArmourChoices();
        const byId = choices.find(a => a.id === it.catalogId || a.id === it.armourId);
        const byAc = choices.find(a => a.baseAC === ac && !a.centaurOnly && !a.pegataurOnly && !!a.centaurOnly === !!it.centaurOnly && !!a.pegataurOnly === !!it.pegataurOnly)
            || choices.find(a => a.baseAC === ac && !!a.centaurOnly === !!it.centaurOnly && !!a.pegataurOnly === !!it.pegataurOnly);
        const pick = byId || byAc;
        f.armourId = pick ? pick.id : 'custom';
        f.customAC = ac;
    }
    if (ITEM_PROTECT_KINDS.includes(kind)) {
        let ac = Number(it.acBonus) || 0, sv = Number(it.saveBonus) || 0;
        // Older hand-made items: a "+3" amulet or ring did nothing (or only AC). It is protection.
        if (!ac && !sv && Number(it.magicBonus) > 0 && !it.catalogId) {
            ac = sv = Number(it.magicBonus);
            f.note = `This item had a magic bonus of +${ac}, which does nothing on a ${kind === 'ring' ? 'ring' : 'worn item'}. It is shown below as protection +${ac}: save to keep it.`;
        }
        if (ac === sv) f.protection = ac; else { f.splitProtection = true; f.acBonus = ac; f.saveBonus = sv; }
    }
    return f;
}

export function itemFormSet(key, value) {
    if (!itemForm) return;
    const nums = ['qty', 'weight', 'enchant', 'protection', 'acBonus', 'saveBonus', 'customAC'];
    itemForm[key] = nums.includes(key) ? (value === '' ? '' : Number(value)) : value;
    if (key === 'weaponId' && editingItemIndex === null) {
        // A new weapon: its weight, value and name come from the weapon list (you can still change them).
        const w = (window.GlobalWeaponsDatabase || {})[value];
        if (w) {
            if (!Number(itemForm.weight) && typeof weaponWeight === 'function') itemForm.weight = weaponWeight(w);
            if (!itemForm.cost && typeof parseCostGp === 'function') itemForm.cost = parseCostGp(w.cost) || '';
            if (!itemForm.name) itemForm.name = w.name;
        }
        return renderItemForm();
    }
    if (key === 'armourId' && editingItemIndex === null) {
        const a = itemArmourChoices().find(x => x.id === value);
        if (a) {
            if (!Number(itemForm.weight)) itemForm.weight = a.weight || 0;
            if (!itemForm.cost) itemForm.cost = a.cost || '';
            if (!itemForm.name) itemForm.name = a.name;
        }
        return renderItemForm();
    }
    if (['magic', 'splitProtection', 'armourId', 'enchant', 'protection', 'carried'].includes(key)) return renderItemForm();
    updateItemSummary();
}

export function itemFormKind(kind) {
    if (!itemForm || itemForm.kind === kind) return;
    const was = itemForm.kind;
    itemForm.kind = kind;
    if (ITEM_ALWAYS_MAGIC.includes(kind) || (kind === 'ring' && editingItemIndex === null && !itemForm.name)) itemForm.magic = true;
    if (kind === 'ammo' && was !== 'ammo' && editingItemIndex === null && Number(itemForm.qty) === 1) itemForm.qty = 20;
    if (was === 'ammo' && kind !== 'ammo' && editingItemIndex === null && Number(itemForm.qty) === 20) itemForm.qty = 1;
    // An enchantment and a protection bonus are the same "+N" said two ways: carry it over.
    if (ITEM_ENCHANT_KINDS.includes(was) && ITEM_PROTECT_KINDS.includes(kind) && itemForm.enchant > 0 && !itemForm.protection) itemForm.protection = itemForm.enchant;
    if (ITEM_PROTECT_KINDS.includes(was) && ITEM_ENCHANT_KINDS.includes(kind) && itemForm.protection > 0 && !itemForm.enchant) itemForm.enchant = itemForm.protection;
    renderItemForm();
}

export function itemFormEffectsFromDom() {
    if (!itemForm) return;
    itemForm.abilityMods = [...document.querySelectorAll('#item-ability-effects .item-effect-row')].map(r => ({
        ability: r.querySelector('.ie-ability').value,
        mode: r.querySelector('.ie-mode').value === 'set' ? 'set' : 'add',
        value: clampInt(r.querySelector('.ie-value').value, -20, 50, 0),
    }));
    updateItemSummary();
}

export function itemFormAddEffect() {
    if (!itemForm) return;
    itemFormEffectsFromDom();
    itemForm.abilityMods.push({ ability: 'strength', mode: 'set', value: 18 });
    renderItemForm();
}

export function itemFormRemoveEffect(i) {
    if (!itemForm) return;
    itemFormEffectsFromDom();
    itemForm.abilityMods.splice(i, 1);
    renderItemForm();
}

export function itemEffectRowHtml(e, i) {
    return `<div class="item-effect-row">
        <select class="stat-input arc-input ie-ability" aria-label="Ability" data-on-change="itemFormEffectsFromDom()">${ITEM_EFFECT_ABILITIES.map(([k, n]) => `<option value="${k}" ${e.ability === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <select class="stat-input arc-input ie-mode" aria-label="How" data-on-change="itemFormEffectsFromDom()">
            <option value="set" ${e.mode === 'set' ? 'selected' : ''}>becomes</option>
            <option value="add" ${e.mode !== 'set' ? 'selected' : ''}>changes by</option>
        </select>
        <input type="number" class="stat-input arc-input ie-value" value="${Number(e.value) || 0}" min="-20" max="50" aria-label="Amount" data-on-input="itemFormEffectsFromDom()">
        <button type="button" class="icon-btn danger" data-on-click="itemFormRemoveEffect(${i})" title="Remove this effect" aria-label="Remove this effect">${getIcon('close', 13)}</button>
    </div>`;
}

// One line saying what the item will do on the sheet.
export function itemFormSummary(f) {
    const parts = [];
    const kind = ITEM_KINDS.find(k => k.id === f.kind);
    const signed = n => `${n > 0 ? '+' : ''}${n}`;
    if (f.kind === 'weapon') {
        const w = (window.GlobalWeaponsDatabase || {})[f.weaponId];
        parts.push(w ? `${w.name}${f.magic && f.enchant ? ` ${signed(f.enchant)}` : ''}: uses your ${w.name.toLowerCase()} mastery` : 'Weapon (not in the weapon list, so no mastery or damage figures)');
        if (f.magic && f.enchant) parts.push(`${signed(f.enchant)} to hit and damage when held`);
    } else if (f.kind === 'ammo') {
        parts.push('Ammunition');
        if (f.magic && f.enchant) parts.push(`${signed(f.enchant)} to hit and damage`);
    } else if (f.kind === 'armour') {
        const a = itemArmourChoices().find(x => x.id === f.armourId);
        const ac = a ? a.baseAC : Number(f.customAC) || 0;
        const ench = f.magic ? Number(f.enchant) || 0 : 0;
        parts.push(`Armour AC ${ac}${ench ? `, AC ${ac - ench} with the enchantment` : ''} when worn`);
    } else if (f.kind === 'shield') {
        const ench = f.magic ? Number(f.enchant) || 0 : 0;
        parts.push(`Shield: AC ${1 + ench} better when held${ench ? ` (1 + ${ench} enchantment)` : ''}`);
    } else if (f.kind === 'worn') {
        parts.push(`Worn on the ${(wornSlotChoices().find(([s]) => s === f.slot) || ['', 'body'])[1].split(' ')[0].toLowerCase()}`);
    } else if (f.kind === 'wand') {
        parts.push(`${f.wandType[0].toUpperCase() + f.wandType.slice(1)}, held in the main hand`);
    } else parts.push(kind ? kind.label : 'Item');

    if (f.magic && ITEM_PROTECT_KINDS.includes(f.kind)) {
        const ac = f.splitProtection ? Number(f.acBonus) || 0 : Number(f.protection) || 0;
        const sv = f.splitProtection ? Number(f.saveBonus) || 0 : Number(f.protection) || 0;
        if (ac) parts.push(`AC ${ac} better`);
        if (sv) parts.push(`saving throws +${sv}`);
    }
    if (f.magic && ITEM_EFFECT_KINDS.includes(f.kind)) (f.abilityMods || []).filter(m => m.mode === 'set' || Number(m.value)).forEach(m => parts.push(`${m.ability[0].toUpperCase() + m.ability.slice(1, 3)} ${m.mode === 'set' ? 'becomes ' + m.value : signed(Number(m.value))}`));
    if (f.magic && f.charges !== '' && f.charges !== undefined && f.charges !== null) parts.push(`${f.charges} charges`);
    if (f.magic && Number(f.usesCount) > 0 && !['potion', 'scroll'].includes(f.kind)) parts.push(`${Number(f.usesCount)} time${Number(f.usesCount) > 1 ? 's' : ''} ${({ hour: 'an hour', day: 'a day', week: 'a week', month: 'a month' })[f.usesPer] || 'a day'} (on the Daily Uses card)`);
    const hasEffect = f.magic && (ITEM_PROTECT_KINDS.includes(f.kind) && (f.protection || f.acBonus || f.saveBonus) || (f.abilityMods || []).length);
    if (hasEffect && ITEM_PROTECT_KINDS.includes(f.kind)) {
        if (f.kind === 'gear' || f.carried) parts.push('works while carried (not in the Vault, at home or on a mount)');
        else if (f.kind === 'wand') parts.push('works while held');
        else parts.push(`works once equipped on the paperdoll (${f.kind === 'ring' ? 'a hand' : (wornSlotChoices().find(([s]) => s === f.slot) || ['', ''])[1].split(' ')[0]})`);
    }
    if (f.magic && f.cursed) parts.push('cursed: cannot be taken off without remove curse');
    return parts.join(' · ');
}

export function updateItemSummary() {
    const el = document.getElementById('item-summary');
    if (el && itemForm) el.textContent = itemFormSummary(itemForm);
}

export function renderItemForm() {
    const box = document.getElementById('item-form-body');
    if (!box || !itemForm) return;
    const f = itemForm;
    const esc = escapeHtml;
    const opt = (v, l, cur) => `<option value="${esc(String(v))}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`;
    const places = typeof inventoryPlaces === 'function' ? inventoryPlaces() : [['Backpack', 'Backpack']];
    if (f.location && !places.some(([v]) => v === f.location)) places.push([f.location, inventoryLocationName({ location: f.location })]);
    const kindInfo = ITEM_KINDS.find(k => k.id === f.kind) || ITEM_KINDS[0];

    let kindFields = '';
    if (f.kind === 'weapon') {
        kindFields = `<label class="arc-field item-span-2"><span class="eyebrow">Weapon type</span>
            <select class="stat-input arc-input" data-on-change="itemFormSet('weaponId', this.value)">${opt('', 'Not in the list', f.weaponId)}${itemWeaponChoices().map(w => opt(w.id, w.name, f.weaponId)).join('')}</select></label>`;
    } else if (f.kind === 'armour') {
        kindFields = `<label class="arc-field item-span-2"><span class="eyebrow">Armour type</span>
            <select class="stat-input arc-input" data-on-change="itemFormSet('armourId', this.value)">${opt('', 'Choose…', f.armourId)}${itemArmourChoices().map(a => opt(a.id, `${a.name} (AC ${a.baseAC})`, f.armourId)).join('')}${opt('custom', 'Other: set the AC yourself', f.armourId)}</select></label>
            ${f.armourId === 'custom' ? `<label class="arc-field"><span class="eyebrow">Armour Class</span><input type="number" class="stat-input arc-input" min="-5" max="9" value="${esc(String(f.customAC))}" data-on-input="itemFormSet('customAC', this.value)"></label>` : ''}`;
    } else if (f.kind === 'worn') {
        kindFields = `<label class="arc-field item-span-2"><span class="eyebrow">Worn on</span>
            <select class="stat-input arc-input" data-on-change="itemFormSet('slot', this.value)">${wornSlotChoices().map(([s, l]) => opt(s, l, f.slot)).join('')}</select></label>`;
    } else if (f.kind === 'wand') {
        kindFields = `<label class="arc-field"><span class="eyebrow">Which</span>
            <select class="stat-input arc-input" data-on-change="itemFormSet('wandType', this.value)">${opt('wand', 'Wand', f.wandType)}${opt('staff', 'Staff', f.wandType)}${opt('rod', 'Rod', f.wandType)}</select></label>
            <label class="arc-field"><span class="eyebrow">Charges</span><input type="number" class="stat-input arc-input" min="0" value="${esc(String(f.charges))}" placeholder="e.g. 20" data-on-input="itemFormSet('charges', this.value)"></label>`;
    }

    let magicHtml = '';
    if (f.magic) {
        const bits = [];
        if (ITEM_ENCHANT_KINDS.includes(f.kind)) {
            const label = f.kind === 'weapon' || f.kind === 'ammo' ? 'Enchantment (hit & damage)' : 'Enchantment (AC)';
            bits.push(`<label class="arc-field"><span class="eyebrow">${label}</span><select class="stat-input arc-input" data-on-change="itemFormSet('enchant', this.value)">${[0, 1, 2, 3, 4, 5, -1, -2, -3].map(n => opt(n, n === 0 ? 'None' : (n > 0 ? `+${n}` : `−${-n}`), f.enchant)).join('')}</select></label>`);
        }
        if (ITEM_PROTECT_KINDS.includes(f.kind)) {
            if (!f.splitProtection) {
                bits.push(`<label class="arc-field"><span class="eyebrow">Protection (AC & saves)</span><select class="stat-input arc-input" data-on-change="itemFormSet('protection', this.value)">${[0, 1, 2, 3, 4, 5].map(n => opt(n, n ? `+${n}` : 'None', f.protection)).join('')}</select></label>`);
            } else {
                bits.push(`<label class="arc-field"><span class="eyebrow">AC better by</span><input type="number" class="stat-input arc-input" min="0" max="10" value="${esc(String(f.acBonus))}" data-on-input="itemFormSet('acBonus', this.value)"></label>`);
                bits.push(`<label class="arc-field"><span class="eyebrow">Saving throws +</span><input type="number" class="stat-input arc-input" min="0" max="10" value="${esc(String(f.saveBonus))}" data-on-input="itemFormSet('saveBonus', this.value)"></label>`);
            }
        }
        if (!['potion', 'scroll'].includes(f.kind) && !(Array.isArray(editingItemIndex !== null && currentCharacter.inventory[editingItemIndex]?.powers) && currentCharacter.inventory[editingItemIndex].powers.length)) {
            bits.push(`<label class="arc-field" title="For powers usable only so often: the item then appears on the Daily Uses card (Class Abilities) while it is with you"><span class="eyebrow">Limited uses</span>
                <span class="uses-pair"><input type="number" class="stat-input arc-input" min="0" max="99" value="${esc(String(f.usesCount))}" placeholder="Any" aria-label="Uses" data-on-input="itemFormSet('usesCount', this.value)">
                <select class="stat-input arc-input" aria-label="Per" data-on-change="itemFormSet('usesPer', this.value)">${[['hour', 'an hour'], ['day', 'a day'], ['week', 'a week'], ['month', 'a month']].map(([v, l]) => opt(v, l, f.usesPer)).join('')}</select></span></label>`);
        }
        if (f.kind !== 'wand' && !['potion', 'scroll'].includes(f.kind)) {
            bits.push(`<label class="arc-field"><span class="eyebrow">Charges (if any)</span><input type="number" class="stat-input arc-input" min="0" value="${esc(String(f.charges))}" placeholder="None" data-on-input="itemFormSet('charges', this.value)"></label>`);
        }
        const split = ITEM_PROTECT_KINDS.includes(f.kind)
            ? `<label class="item-effects-check"><input type="checkbox" ${f.splitProtection ? 'checked' : ''} data-on-change="itemFormSet('splitProtection', this.checked)"> Different bonuses for AC and saving throws</label>` : '';
        const effects = ITEM_EFFECT_KINDS.includes(f.kind) ? `
            <div class="item-sub">
                <div class="eyebrow eyebrow-strong">Ability scores</div>
                <div id="item-ability-effects" class="item-ability-effects">${(f.abilityMods || []).map(itemEffectRowHtml).join('')}</div>
                <button type="button" class="btn btn-sm" data-on-click="itemFormAddEffect()">+ Ability score effect</button>
                <span class="sub-caption">e.g. gauntlets of ogre power: Strength becomes 18.</span>
            </div>` : '';
        const carried = ['ring', 'worn', 'wand'].includes(f.kind)
            ? `<label class="item-effects-check" title="For things that work without being equipped, such as an ioun stone"><input type="checkbox" ${f.carried ? 'checked' : ''} data-on-change="itemFormSet('carried', this.checked)"> Works while carried (no need to wear it)</label>` : '';
        const flags = `<div class="item-flags">
                ${carried}
                <label class="item-effects-check"><input type="checkbox" ${f.concentration ? 'checked' : ''} data-on-change="itemFormSet('concentration', this.checked)"> Requires concentration</label>
                <label class="item-effects-check item-cursed"><input type="checkbox" ${f.cursed ? 'checked' : ''} data-on-change="itemFormSet('cursed', this.checked)"> Cursed</label>
            </div>`;
        const forgeLink = editingItemIndex === null && !itemFormEquipSlot
            ? `<p class="sub-caption item-forge-link">Is your character making or commissioning it? <button type="button" class="link-btn" data-on-click="itemFormToForge()">The Magic forge</button> works out its cost, time and chance of success.</p>` : '';
        magicHtml = `${bits.length ? `<div class="item-form-grid">${bits.join('')}</div>` : ''}${split}${effects}${flags}${itemEffectsHtml('item', f)}${forgeLink}`;
    }

    patchHtml(box, `
        <div class="item-kinds" role="radiogroup" aria-label="What is it?">
            ${ITEM_KINDS.map(k => `<button type="button" role="radio" aria-checked="${k.id === f.kind}" class="item-kind${k.id === f.kind ? ' on' : ''}" title="${esc(k.hint || k.label)}" data-on-click="itemFormKind('${jsStr(k.id)}')">${esc(k.label)}</button>`).join('')}
        </div>
        ${kindInfo.hint ? `<div class="sub-caption item-kind-hint">${esc(kindInfo.hint)}</div>` : ''}
        ${f.note ? `<div class="ledger-note item-note">${esc(f.note)}</div>` : ''}
        <label class="arc-field"><span class="eyebrow">Name</span>
            <input type="text" id="item-name-input" class="stat-input arc-input" value="${esc(f.name)}" placeholder="${f.kind === 'worn' ? 'e.g. Amulet of protection +2' : f.kind === 'ring' ? 'e.g. Ring of fire resistance' : 'Name'}" data-on-input="itemFormSet('name', this.value)"></label>
        <div class="item-form-grid">
            ${kindFields}
            <label class="arc-field"><span class="eyebrow">Quantity</span><input type="number" id="item-qty-input" class="stat-input arc-input" min="0" value="${esc(String(f.qty))}" data-on-input="itemFormSet('qty', this.value)"></label>
            <label class="arc-field"><span class="eyebrow">Weight (cn each)</span><input type="number" id="item-weight-input" class="stat-input arc-input" min="0" value="${esc(String(f.weight))}" data-on-input="itemFormSet('weight', this.value)"></label>
            <label class="arc-field"><span class="eyebrow">Value (gp each)</span><input type="number" id="item-cost-input" class="stat-input arc-input" min="0" step="any" value="${esc(String(f.cost))}" placeholder="e.g. 50" title="Used by the For trade total and the Value sort" data-on-input="itemFormSet('cost', this.value)"></label>
            <label class="arc-field"><span class="eyebrow">Kept in</span><select id="item-location-input" class="stat-input arc-input" data-on-change="itemFormSet('location', this.value)">${places.map(([v, l]) => opt(v, l, f.location)).join('')}</select></label>
        </div>
        <section class="item-magic${f.magic ? ' on' : ''}">
            ${ITEM_ALWAYS_MAGIC.includes(f.kind)
                ? `<div class="eyebrow eyebrow-strong">Magic</div>`
                : `<label class="item-effects-check item-magic-toggle"><input type="checkbox" id="item-is-magic" ${f.magic ? 'checked' : ''} data-on-change="itemFormSet('magic', this.checked)"> Magical <span class="sub-caption">(shown under Magic Items)</span></label>`}
            ${magicHtml}
            ${editingItemIndex !== null && currentCharacter?.inventory?.[editingItemIndex] ? `<div class="item-art-row"><button type="button" class="btn btn-sm" data-on-click="itemFormArtifact()" title="Artifact powers: what each costs (charges, a prepared spell, uses a day) and what it does to you. Saves the item first.">${currentCharacter.inventory[editingItemIndex].artifact ? 'Artifact powers…' : 'Make it an artifact…'}</button></div>` : ''}
        </section>
        <label class="arc-field"><span class="eyebrow">Description / what it does</span>
            <textarea id="item-desc-input" class="stat-input arc-input" placeholder="Rules text, command word, special powers…" style="min-height: 56px; resize: vertical;" data-on-input="itemFormSet('desc', this.value)">${esc(f.desc)}</textarea></label>
        <div class="item-summary" aria-live="polite"><span class="eyebrow">On the sheet</span> <span id="item-summary"></span></div>`);
    updateItemSummary();
}

export function setItemModalMode(editing) {
    const title = document.getElementById('item-modal-title');
    const btn = document.getElementById('item-modal-save');
    if (title) title.innerText = editing ? 'Edit item' : (itemFormEquipSlot ? 'New item to equip' : 'Add an item');
    if (btn) btn.innerText = editing ? 'Save changes' : (itemFormEquipSlot ? 'Add and equip' : 'Add item');
}

export function showItemModal() {
    const modal = document.getElementById('item-modal');
    if (!modal) return;
    const errorEl = document.getElementById('item-modal-error');
    if (errorEl) errorEl.style.display = 'none';
    renderItemForm();
    modal.style.display = 'flex';
    const card = modal.querySelector('.card');
    watchFormEdits(card); resetFormEdits(card);
    setTimeout(() => document.getElementById('item-name-input')?.focus(), 0);
}

// defaultCategory: 'equipment' | 'weapon' | 'ammo' | 'consumable', or a kind id; opts.magic, opts.kind, opts.equipSlot.
export function openAddItemModal(defaultCategory = 'equipment', opts = {}) {
    editingItemIndex = null;
    itemFormEquipSlot = opts.equipSlot || null;
    const kind = opts.kind || ({ equipment: 'gear', weapon: 'weapon', ammo: 'ammo', consumable: 'consumable' }[defaultCategory]) || (ITEM_KINDS.some(k => k.id === defaultCategory) ? defaultCategory : 'gear');
    itemForm = itemFormBlank(opts.magic && kind === 'gear' ? 'worn' : kind);
    if (opts.magic) itemForm.magic = true;
    if (opts.slot) itemForm.slot = opts.slot;
    setItemModalMode(false);
    showItemModal();
}

export function editInventoryItem(index) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const item = currentCharacter.inventory[index];
    if (!item) return;
    editingItemIndex = index;
    itemFormEquipSlot = null;
    itemForm = itemFormFromItem(item);
    setItemModalMode(true);
    showItemModal();
}

// The form as item fields. Only the fields the form manages are set or removed; anything else an item
// carries (catalogue id, talents, special save bonuses...) is kept.
export const ITEM_FORM_KEYS = ['sheetEffects', 'usesPer', 'category', 'slot', 'isArmor', 'isShield', 'baseAC', 'armourId', 'magicBonus', 'acBonus', 'saveBonus', 'magic', 'charges', 'abilityMods',
    'activeWhileCarried', 'concentration', 'isCursed', 'centaurOnly', 'pegataurOnly'];

export function itemFormFields(f) {
    const out = { name: f.name.trim().slice(0, 120), qty: 1, weight: Math.max(0, Number(f.weight) || 0), location: f.location || 'Backpack', desc: (f.desc || '').trim() };
    const q = Number(f.qty);
    out.qty = editingItemIndex !== null ? Math.max(0, Math.round(Number.isFinite(q) ? q : 1)) : Math.max(1, Math.round(q) || 1);
    const cost = Math.max(0, Number(f.cost) || 0);
    if (cost) out.cost = cost;
    const magic = f.magic || ITEM_ALWAYS_MAGIC.includes(f.kind);
    out.category = { weapon: 'weapon', ammo: 'ammo', potion: 'consumable', scroll: 'consumable', consumable: 'consumable' }[f.kind] || 'equipment';
    let group = null;
    if (f.kind === 'weapon' && f.weaponId) out.weaponId = f.weaponId;
    if (f.kind === 'armour') {
        const a = itemArmourChoices().find(x => x.id === f.armourId);
        out.isArmor = true; out.baseAC = a ? a.baseAC : Math.max(-5, Math.min(9, Math.round(Number(f.customAC) || 0)));
        if (a) { out.armourId = a.id; if (a.centaurOnly) out.centaurOnly = true; if (a.pegataurOnly) out.pegataurOnly = true; }
        group = 'armour';
    }
    if (f.kind === 'shield') { out.isShield = true; out.acBonus = 1; group = 'armour'; }
    if (f.kind === 'ring') { out.slot = 'ring'; if (magic) group = 'ring'; }
    if (f.kind === 'worn') { out.slot = f.slot || 'neck'; if (magic) group = 'misc'; }
    if (f.kind === 'wand') group = f.wandType || 'wand';
    if (f.kind === 'potion') group = 'potion';
    if (f.kind === 'scroll') group = 'scroll';
    if (f.kind === 'gear' && magic) group = 'misc';
    if (magic) {
        out.magic = true;
        if (ITEM_ENCHANT_KINDS.includes(f.kind) && Number(f.enchant)) out.magicBonus = Number(f.enchant);
        if (ITEM_PROTECT_KINDS.includes(f.kind)) {
            const ac = f.splitProtection ? Math.max(0, Math.min(10, Number(f.acBonus) || 0)) : Number(f.protection) || 0;
            const sv = f.splitProtection ? Math.max(0, Math.min(10, Number(f.saveBonus) || 0)) : Number(f.protection) || 0;
            if (ac) out.acBonus = ac;
            if (sv) out.saveBonus = sv;
        }
        const ch = f.charges;
        if (ch !== '' && ch !== null && ch !== undefined && Number.isFinite(Number(ch))) out.charges = Math.max(0, Math.round(Number(ch)));
        if (ITEM_EFFECT_KINDS.includes(f.kind)) {
            const mods = (f.abilityMods || []).map(m => ({ ability: m.ability, mode: m.mode === 'set' ? 'set' : 'add', value: clampInt(m.value, -20, 50, 0) })).filter(m => m.mode === 'set' || m.value !== 0);
            if (mods.length) out.abilityMods = mods;
        }
        // Gear is never worn, so its effects work while it is carried.
        if (f.sheetEffects?.length) out.sheetEffects = f.sheetEffects;
        const hasEffect = out.sheetEffects || out.acBonus && !out.isShield || out.saveBonus || out.abilityMods;
        if ((f.kind === 'gear' && hasEffect) || (['ring', 'worn', 'wand'].includes(f.kind) && f.carried)) out.activeWhileCarried = true;
        if (f.concentration) out.concentration = true;
        const uc = Math.round(Number(f.usesCount) || 0);
        if (uc > 0 && !['potion', 'scroll'].includes(f.kind)) out.usesPer = { count: Math.min(99, uc), per: ['hour', 'day', 'week', 'month'].includes(f.usesPer) ? f.usesPer : 'day' };
        if (f.cursed) out.isCursed = true;
    } else if (f.kind === 'wand') {
        out.magic = true;
    }
    if (f.kind === 'wand') { const ch = f.charges; if (ch !== '' && ch !== null && ch !== undefined && Number.isFinite(Number(ch))) out.charges = Math.max(0, Math.round(Number(ch))); }
    return { out, group };
}

export async function saveInventoryItem() {
    if (!currentCharacter || !itemForm) return;
    if (document.getElementById('item-ability-effects')) itemFormEffectsFromDom();
    const f = itemForm;
    const errorEl = document.getElementById('item-modal-error');
    const fail = msg => { if (errorEl) { errorEl.innerText = msg; errorEl.style.display = 'block'; } };
    if (!f.name.trim()) return fail('Please enter a name.');
    if (f.kind === 'armour' && !f.armourId) return fail('Choose the armour type (or "Other" to set its AC).');
    const { out, group } = itemFormFields(f);
    const old = editingItemIndex===null ? null : currentCharacter.inventory?.[editingItemIndex];
    const warning = gearEditWarning(currentCharacter,old,out);
    if (warning) return fail(warning);
    if (out.qty>1 && (!sameItemStack(out,out) || (old && !sameItemStack(old,old))) && (!old || invQty(old)!==out.qty))
        return fail('Record unique items individually.');
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    let index;
    if (editingItemIndex !== null && currentCharacter.inventory[editingItemIndex]) {
        const it = currentCharacter.inventory[editingItemIndex];
        ITEM_FORM_KEYS.forEach(k => { delete it[k]; });
        if (f.kind !== 'weapon') delete it.weaponId;
        if (!out.cost) delete it.cost;
        if (MAGIC_ITEM_GROUPS.includes(it.group) || it.group === 'armour' || !it.group) delete it.group;
        Object.assign(it, out);
        if (it.pool) it.charges = Math.min(it.pool.max, Math.max(0, Number(it.charges) || 0));
        if (group && !(it.group && !MAGIC_ITEM_GROUPS.includes(it.group) && it.group !== 'armour')) it.group = group;
        index = editingItemIndex;
    } else {
        /** @type {any} */
        const fresh = { ...out, isValuable: false };
        if (group) fresh.group = group;
        currentCharacter.inventory.push(fresh);
        index = currentCharacter.inventory.length - 1;
    }
    const equipSlot = itemFormEquipSlot;
    editingItemIndex = null;
    itemFormEquipSlot = null;
    closeAddItemModal();
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
    if (typeof afterEquipChange === 'function') afterEquipChange();
    if (equipSlot && typeof equipInventoryItem === 'function') await equipInventoryItem(index, equipSlot);
}

// The item window's "Make it an artifact" button: save the item, then open its artifact window.
export async function itemFormArtifact() {
    const idx = editingItemIndex;
    await saveInventoryItem();
    if (editingItemIndex === null && idx !== null) openArtifactForItem(idx);
}

export async function itemFormToForge() {
    if (!(await okToDiscard(document.querySelector('#item-modal .card')))) return;
    const kind = itemForm && itemForm.kind;
    closeAddItemModal();
    if (typeof openCatalogue !== 'function') return;
    openCatalogue('forge');
    // Weapons and armour use the forge's arms rules; anything else its "Other magic item" rules.
    if (typeof forgeSet === 'function') {
        const fk = { weapon: 'weapon', ammo: 'missile', armour: 'armour', shield: 'shield' }[kind] || 'item';
        forgeSet('kind', fk);
        if (fk === 'item' && typeof forgeItemSet === 'function') forgeItemSet('type', { ring: 'ring', wand: (itemForm && itemForm.wandType) || 'wand', potion: 'potion', scroll: 'scroll' }[kind] || 'misc');
    }
}

// "STR 18", "DEX +1" tags for an item's ability effects.
export function abilityEffectTags(item) {
    const mods = typeof itemAbilityMods === 'function' ? itemAbilityMods(item) : [];
    return mods.map(m => `<span class="tag" style="color: var(--good);" title="${m.mode === 'set' ? 'Sets' : 'Changes'} ${m.ability} ${m.mode === 'set' ? 'to' : 'by'} ${m.value}${item.activeWhileCarried ? ' while carried' : ' while worn'}">${m.ability.slice(0, 3).toUpperCase()} ${m.mode === 'set' ? m.value : (m.value > 0 ? '+' : '') + m.value}</span>`);
}

export function useItemCharge(index) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const item = currentCharacter.inventory[index];
    if (!item || item.charges === undefined || item.charges === null) return;
    item.charges = Math.max(0, (Number(item.charges) || 0) - 1);
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function closeAddItemModal() {
    const modal = document.getElementById('item-modal');
    if (modal) modal.style.display = 'none';
    resetFormEdits(modal && modal.querySelector('.card'));
}

// Esc or a click outside: ask before throwing away what was typed.
export async function invCloseItemModalAsk() {
    if (!(await okToDiscard(document.querySelector('#item-modal .card')))) return;
    closeAddItemModal();
}

export function handleItemModalBackdrop(event) {
    if (event.target && event.target.id === 'item-modal') invCloseItemModalAsk();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    itemFormArtifact,
    itemFormBlank, itemFormFromItem, itemFormSet, itemFormKind, itemFormEffectsFromDom,
    itemFormAddEffect, itemFormRemoveEffect, itemEffectRowHtml, itemFormSummary, updateItemSummary,
    renderItemForm, setItemModalMode, showItemModal, openAddItemModal, editInventoryItem,
    itemFormFields, saveInventoryItem, itemFormToForge, abilityEffectTags, useItemCharge,
    closeAddItemModal, invCloseItemModalAsk, handleItemModalBackdrop
});
