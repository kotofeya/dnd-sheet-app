import { warriorItemNote } from './warrior-rules.js';
// js/inventory.js — the Inventory tab: the item lists (weapons, magic, equipment), sorting,
// filtering, searching, moving and selecting items, and the encumbrance shown on the sheet.
// The other parts: inventory-rules.js (weights and encumbrance), item-editor.js (the Add / Edit
// item dialog), inventory-valuables.js (gems and art), inventory-containers.js (coins, bags of
// holding, mounts).

import { poolButton, storageButton, rechargeAvailable } from './forge-options.js';
import { registerActions } from './actions.js';
import { getIcon, hydrateIcons, ICON_ATTRS, SVG_ICONS } from './icons.js';
import {
    debouncedSave, escapeHtml, jsStr, okToDiscard, registerModalCloser, resetFormEdits, safeSetVal,
    sheetAlert, sheetConfirm, sheetToast, watchFormEdits
} from './state.js';
import { updateCombatVitals } from './combat.js';
import { afterEquipChange, saveBonusByTag, gearSlotLabel, slotsForItem } from './paperdoll.js';
import { fmtCost } from './catalogue.js';
import {
    calculateCarriedWeight, ENCUMBRANCE_BAR_MAX, getEncumbranceTiers, invIsWithCharacter, invQty,
    isMagicItem, isWeaponOrAmmo, sameItemStack
} from './inventory-rules.js';
import { addValuableItem, closeValuableTransferModal, renderGemsLists } from './inventory-valuables.js';
import {
    closeAddMountModal, closeBagCoinModal, closeCoinTransferModal, closeMountCoinModal,
    executeMountCoinTransfer, handleMountCoinModalBackdrop, handleMountModalBackdrop, openAddMountModal,
    openMountCoinModal, removeMount, renderBagsOfHolding, renderMounts, saveNewMount,
    setMountCoinDirection, updateMountCoinPreview
} from './inventory-containers.js';
import {
    abilityEffectTags, invCloseItemModalAsk, itemFormAddEffect, itemFormEffectsFromDom, itemFormKind,
    itemFormRemoveEffect, itemFormSet, itemFormToForge
} from './item-editor.js';
import { gearMoveWarning, packName, packPath, gearEditWarning } from './inventory-rules.js';
import { renderGear, gearSearchText } from './gear.js';
import { renderDailyUses, renderSupplies } from './everyday.js';
import { notesFormModal } from './notes.js';
import { drawingFor, patchHtml } from './morph.js';
import { findSnippetHtml, matchesWords, nameHasWords } from './search.js';
import { ARTIFACT_CLASSES } from './artifacts.js';


// Icons this module needs that the shared set may not have yet (added only if missing).
(function invAddIcons() {
    if (typeof SVG_ICONS !== 'object' || typeof ICON_ATTRS !== 'string') return;
    const extra = {
        search: '<circle cx="10.5" cy="10.5" r="6" fill="currentColor" fill-opacity=".12"/><path d="M15 15l5.5 5.5"/>',
        eyeOff: '<path d="M2.5 12c2.6-4 5.8-6 9.5-6s6.9 2 9.5 6c-2.6 4-5.8 6-9.5 6s-6.9-2-9.5-6z" fill="currentColor" fill-opacity=".12"/><circle cx="12" cy="12" r="3"/><path d="M4 20 20 4"/>',
    };
    Object.entries(extra).forEach(([k, body]) => { if (!SVG_ICONS[k]) SVG_ICONS[k] = `<svg ${ICON_ATTRS}>${body}</svg>`; });
    if (document.readyState !== 'loading' && typeof hydrateIcons === 'function') hydrateIcons();
})();


export function getEncumbranceTier(cn, character = window.currentCharacter) {
    return getEncumbranceTiers(character).find(t => cn <= t.max);
}

export function encumbranceBarMax(character = window.currentCharacter) {
    const tiers = getEncumbranceTiers(character);
    return tiers.length > 1 ? tiers[tiers.length - 2].max : ENCUMBRANCE_BAR_MAX;
}

// The Combat tab's Load list follows the character's own table.
export function syncMovementLoadOptions(character = window.currentCharacter) {
    const sel = document.getElementById('movement-load');
    if (!sel) return;
    const tiers = getEncumbranceTiers(character);
    const sig = tiers.map(t => t.speed).join(',');
    if (sel.dataset.sig === sig) return;
    const keep = sel.value;
    patchHtml(sel, tiers.map(t => `<option value="${t.speed}">${t.label} (${t.speed}')</option>`).join(''));
    sel.dataset.sig = sig;
    sel.value = tiers.some(t => String(t.speed) === keep) ? keep : String(tiers[0].speed);
}


export function syncInventoryUI() {
    if (!currentCharacter) return;
    if (!currentCharacter.coins) currentCharacter.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!currentCharacter.vaultCoins) currentCharacter.vaultCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];

    // The purse fields
    safeSetVal('coin-cp', currentCharacter.coins.cp || 0);
    safeSetVal('coin-sp', currentCharacter.coins.sp || 0);
    safeSetVal('coin-ep', currentCharacter.coins.ep || 0);
    safeSetVal('coin-gp', currentCharacter.coins.gp || 0);
    safeSetVal('coin-pp', currentCharacter.coins.pp || 0);

    // The vault fields
    safeSetVal('vault-cp', currentCharacter.vaultCoins.cp || 0);
    safeSetVal('vault-sp', currentCharacter.vaultCoins.sp || 0);
    safeSetVal('vault-ep', currentCharacter.vaultCoins.ep || 0);
    safeSetVal('vault-gp', currentCharacter.vaultCoins.gp || 0);
    safeSetVal('vault-pp', currentCharacter.vaultCoins.pp || 0);

    const totalWeight = calculateCarriedWeight(currentCharacter);
    const weightEl = document.getElementById('inv-total-weight');
    const badgeEl = document.getElementById('encumbrance-badge');
    const barEl = document.getElementById('encumbrance-bar-fill');

    if (weightEl) weightEl.innerText = String(totalWeight);

    const tier = getEncumbranceTier(totalWeight);
    const category = `${tier.label} (${tier.speed}')`;
    const baseTurnSpeed = tier.speed;
    const color = tier.color;
    const bg = tier.bg;

    if (badgeEl) {
        badgeEl.innerText = category;
        badgeEl.style.color = color;
        badgeEl.style.borderColor = color;
        badgeEl.style.background = bg;
    }

    if (barEl) {
        const pct = Math.min(100, Math.round((totalWeight / encumbranceBarMax(currentCharacter)) * 100));
        barEl.style.width = pct + '%';
        barEl.style.background = color;
    }

    // The movement rates in the status strip
    syncMovementLoadOptions(currentCharacter);
    const moveSelect = document.getElementById('movement-load');
    if (moveSelect && moveSelect.value !== String(baseTurnSpeed)) {
        moveSelect.value = String(baseTurnSpeed);
        if (typeof updateCombatVitals === 'function') updateCombatVitals();
    }

    renderGemsLists();
    renderBagsOfHolding();
    renderMounts();
    renderWeaponsList();
    renderMagicItemsList();
    renderEquipmentList();
    renderInventoryToolbar();
    renderGear();
    if (typeof renderSupplies === 'function') { try { renderSupplies(); } catch (e) { console.error(e); } }
    if (typeof renderDailyUses === 'function') { try { renderDailyUses(); } catch (e) { console.error(e); } }
}


export function transferAllCoins(direction) {
    if (!currentCharacter) return;
    if (!currentCharacter.coins) currentCharacter.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!currentCharacter.vaultCoins) currentCharacter.vaultCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

    const denominations = ['cp', 'sp', 'ep', 'gp', 'pp'];
    if (direction === 'toVault') {
        denominations.forEach(d => {
            currentCharacter.vaultCoins[d] = (currentCharacter.vaultCoins[d] || 0) + (currentCharacter.coins[d] || 0);
            currentCharacter.coins[d] = 0;
        });
    } else if (direction === 'toPouch') {
        denominations.forEach(d => {
            currentCharacter.coins[d] = (currentCharacter.coins[d] || 0) + (currentCharacter.vaultCoins[d] || 0);
            currentCharacter.vaultCoins[d] = 0;
        });
    }

    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}


// Item descriptions are folded away; the ids of the open ones are remembered while the sheet is open.
export const invOpenDesc = new Set();
// ---------------------------------------------------------------------------
// The "⋯" menu on an item row: the actions used now and then (description, trade, edit, remove), so the
// row keeps only its main action and the quantity.
export function closeInvRowMenu(returnFocus = false) {
    const m = document.getElementById('inv-row-menu');
    if (!m) return;
    const btn = document.querySelector(`.inv-more-btn[aria-expanded="true"]`);
    m.remove();
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (returnFocus) btn.focus(); }
}
export function openInvRowMenu(index, btn) {
    const item = currentCharacter?.inventory?.[index];
    if (!item || !btn) return;
    const was = document.getElementById('inv-row-menu');
    const sameBtn = was && btn.getAttribute('aria-expanded') === 'true';
    closeInvRowMenu();
    if (sameBtn) return;                                  // a second click on ⋯ closes it
    const hasDesc = Boolean(item.desc && String(item.desc).trim());
    const descOpen = hasDesc && invOpenDesc.has(item.id);
    const E = escapeHtml;
    const m = document.createElement('div');
    m.id = 'inv-row-menu';
    m.className = 'row-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', `${item.name}: more`);
    m.innerHTML = `
        <div class="row-menu-title" title="${E(item.name)}">${E(item.name)}</div>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); gearDetails(${index})">History, tags &amp; set</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); gearPin(${index})">${item.pinned ? 'Unpin' : 'Pin to top'}</button>
        ${slotsForItem(item).length ? `<button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); gearCompare(${index})">Compare equipment</button>` : ''}
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); gearStack(${index})">Split / merge stack</button>
        ${hasDesc ? `<button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); toggleInvItemDesc(${index})">${getIcon(descOpen ? 'up' : 'down', 13)} ${descOpen ? 'Hide description' : 'Show description'}</button>` : ''}
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); toggleItemForTrade(${index})" title="${item.forTrade ? 'Take it off the For trade list' : 'Put it on the For trade list with its value'}">${getIcon('coin', 13)} ${item.forTrade ? 'Not for trade' : 'Mark for trade'}</button>
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); editInventoryItem(${index})">${getIcon('edit', 13)} Edit item</button>
        ${rechargeAvailable(item) ? `<button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); startRecharge(${index})">Recharge in Arcana</button>` : ''}
        <button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); openInventoryForge(${index})">Open in Magic forge</button>
        ${item.magic || item.magicBonus || isMagicItem(item) ? `<button type="button" role="menuitem" class="btn btn-sm" data-on-click="closeInvRowMenu(); saveInventoryDesign(${index})">Save to My items</button>` : ''}
        <button type="button" role="menuitem" class="btn btn-sm btn-danger" data-on-click="closeInvRowMenu(); removeInventoryItem(${index})">${getIcon('close', 13)} Remove item</button>`;
    document.body.appendChild(m);
    btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    const items = () => [...m.querySelectorAll('[role="menuitem"]')];
    items()[0]?.focus();
    // Up and down move through the menu; Tab leaves it.
    m.addEventListener('keydown', e => {
        const list = items(), i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
        else if (e.key === 'Tab') closeInvRowMenu();
    });
}
registerModalCloser('inv-row-menu', () => closeInvRowMenu(true));      // Escape closes it
// A click anywhere else, or the page scrolling, closes it.
document.addEventListener('pointerdown', e => {
    const m = document.getElementById('inv-row-menu');
    const t = /** @type {Element} */ (e.target);
    if (!m || m.contains(t) || (t && t.closest && t.closest('.inv-more-btn[aria-expanded="true"]'))) return;
    closeInvRowMenu();
}, true);
window.addEventListener('scroll', () => closeInvRowMenu(), true);

export function toggleInvItemDesc(index) {
    const item = currentCharacter?.inventory?.[index];
    const el = document.getElementById(`inv-desc-${index}`);
    if (!el || !item) return;
    const open = el.hidden;
    el.hidden = !open;
    if (item.id) { if (open) invOpenDesc.add(item.id); else invOpenDesc.delete(item.id); }
    document.querySelectorAll(`[data-desc-for="${index}"]`).forEach(b => {
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (b.classList.contains('inv-desc-toggle')) { b.innerHTML = getIcon(open ? 'up' : 'down', 15); b.title = open ? 'Hide the description' : 'Show the description'; }
    });
}

export function consumeAmmunition(index, amount = 1) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const item = currentCharacter.inventory[index];
    if (!item) return;

    const currentQty = Number(item.qty) || 0;
    if (currentQty <= 0) {
        if (typeof sheetToast === 'function') sheetToast(`${item.name} is used up: refill or buy more.`);
        return;
    }

    item.qty = Math.max(0, currentQty - amount);
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function refillAmmunition(index, amount = 20) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const item = currentCharacter.inventory[index];
    if (!item) return;

    const warning = gearEditWarning(currentCharacter,item,{...item,qty:invQty(item)+amount});
    if (warning) return sheetAlert(warning);
    item.qty = invQty(item) + amount;
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}


export function renderWeaponsList() {
    const list = drawingFor(document.getElementById('weapons-list'));
    if (!list || !currentCharacter) return;
    list.innerHTML = '';

    const items = currentCharacter.inventory || [];
    const weapons = items.filter(i => !(i.isValuable || i.valueGP > 0) && isWeaponOrAmmo(i));

    if (weapons.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-sm);">No weapons or ammunition yet. Use the Catalogue or "+ Add Weapon / Ammo" to record them.</div>';
        return;
    }

    renderCustomItemList(weapons, list, true);
}

export function renderMagicItemsList() {
    const list = drawingFor(document.getElementById('magic-items-list'));
    if (!list || !currentCharacter) return;
    list.innerHTML = '';
    const items = (currentCharacter.inventory || []).filter(i => !(i.isValuable || i.valueGP > 0) && isMagicItem(i));
    const count = document.getElementById('magic-items-count');
    if (count) {
        // Count pieces with the character; things in the Vault, at home or on a mount are counted apart.
        const pieces = list => list.reduce((n, i) => n + Math.max(1, invQty(i)), 0);
        const withYou = pieces(items.filter(i => invIsWithCharacter(i))), away = pieces(items.filter(i => !invIsWithCharacter(i)));
        count.innerText = `${withYou} carried${away ? `, ${away} stored` : ''}`;
        count.title = 'Carried: with the character (backpack, belt, a bag of holding they carry). Stored: in the Vault, at a home or on a mount.';
    }
    if (items.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-sm);">No magic items yet. Use the Catalogue to add potions, scrolls, wands, rings and more.</div>';
        return;
    }
    renderCustomItemList(items, list, false);
}

export function renderEquipmentList() {
    const list = drawingFor(document.getElementById('equipment-list'));
    if (!list || !currentCharacter) return;
    list.innerHTML = '';

    const items = currentCharacter.inventory || [];
    const gear = items.filter(i => !(i.isValuable || i.valueGP > 0) && !isWeaponOrAmmo(i) && !isMagicItem(i));

    if (gear.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-sm);">No adventuring gear logged yet. Click "+ Add Gear" to record packs, ropes, and torches.</div>';
        return;
    }

    renderCustomItemList(gear, list, false);
}

// --- Sorting, filtering and "for trade" ---------------------------------------
// Kept per character: inventorySort (order) and inventoryShow { trade: bool, places: [...] }
// (no places ticked = every place; "for trade" narrows whatever places are shown).
// "For trade" is a flag on the item.
export const INV_SORTS = {
    added: null,
    name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
    weight: (a, b) => (Number(b.weight) || 0) * (Number(b.qty) || 0) - (Number(a.weight) || 0) * (Number(a.qty) || 0),
    value: (a, b) => (Number(b.cost) || 0) * Math.max(1, Number(b.qty) || 0) - (Number(a.cost) || 0) * Math.max(1, Number(a.qty) || 0),
    location: (a, b) => inventoryLocationName(a).localeCompare(inventoryLocationName(b)),
};
export const INV_PLACES = [['Carried', 'Carried / belt'], ['Backpack', 'Backpack'], ['Sack', 'Sack'], ['Saddlebags', 'Saddlebags'], ['Vault', 'Vault / stronghold']];
export function inventoryShowState() {
    const c = currentCharacter || /** @type {Character} */ ({});
    if (c.inventoryTradeOnly) { c.inventoryShow = 'trade'; delete c.inventoryTradeOnly; }      // older setting
    if (c.inventorySort === 'trade') c.inventorySort = 'added';                                // removed sort
    let s = c.inventoryShow;
    // Older single choices: 'all', 'trade', 'loc:<where>'.
    if (typeof s === 'string') s = s === 'trade' ? { trade: true, places: [] } : s.startsWith('loc:') ? { trade: false, places: [s.slice(4)] } : null;
    if (!s || typeof s !== 'object') return { trade: false, places: [] };
    return { trade: Boolean(s.trade), places: Array.isArray(s.places) ? s.places.map(String) : [] };
}
export function inventoryShowMode() {
    const s = inventoryShowState();
    if (invSearchText.trim()) return 'filtered';
    return !s.trade && !s.places.length ? 'all' : s.trade && !s.places.length ? 'trade' : 'filtered';
}
// Every place an item can be kept: the fixed spots, bags of holding, mounts, and homes.
export function inventoryPlaces(extra) {
    const c = currentCharacter || /** @type {Character} */ ({});
    const places = INV_PLACES.map(([v, l]) => [v, l]);
    (c.bagsOfHolding || []).forEach(b => places.push([b.id, `Bag: ${b.name}`]));
    (c.mounts || []).forEach(m => places.push([m.id, `On ${m.name}`]));
    (c.holdings || []).filter(h => h.status !== 'lost').forEach(h => places.push([h.id, `Home: ${h.name}`]));
    (c.packs || []).forEach(p => places.push([p.id,packName(c,p)]));
    if (extra && !places.some(p => p[0] === extra)) places.push([extra, extra]);
    return places;
}


// Move an item (or part of a stack) to another place.
export async function moveInventoryItem(index, place, selectEl) {
    const items = currentCharacter && currentCharacter.inventory;
    const item = items && items[index];
    if (!item || !place) return;
    const from = item.location || 'Backpack';
    if (place === from) return;
    const qty = Number(item.qty) || 0;
    let howMany = qty;
    if (qty > 1 && typeof notesFormModal === 'function') {
        const placeName = (inventoryPlaces().find(p => p[0] === place) || [place, place])[1];
        const res = await notesFormModal({
            title: `Move ${item.name}`,
            values: { n: String(qty) },
            fields: [{ key: 'n', label: `How many to ${placeName}? (of ${qty})`, wide: true }],
            okText: 'Move',
        });
        if (!res || res === '__delete__') { if (selectEl) selectEl.value = from; return; }
        howMany = Math.max(0, Math.min(qty, Math.round(Number(res.n) || 0)));
        if (!howMany) { if (selectEl) selectEl.value = from; return; }
    }
    const warning = gearMoveWarning(currentCharacter,[item],place,howMany);
    if (warning || (howMany < qty && !sameItemStack(item,item))) {
        if (selectEl) selectEl.value = from;
        return sheetAlert(warning || 'A unique item cannot be split.');
    }
    const target = items.find(o => o !== item && (o.location || 'Backpack') === place && !!o.forTrade===!!item.forTrade && sameItemStack(o, item));
    if (howMany >= qty) {
        if (target) { target.qty = (Number(target.qty) || 0) + qty; items.splice(index, 1); }
        else item.location = place;
    } else {
        item.qty = qty - howMany;
        if (target) target.qty = (Number(target.qty) || 0) + howMany;
        else items.splice(index + 1, 0, { ...JSON.parse(JSON.stringify(item)), qty: howMany, location: place, uid:undefined, id: item.id ? item.id + '_' + Date.now().toString(36) : undefined });
    }
    syncInventoryUI();
    if (item.activeWhileCarried) afterEquipChange();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// Move every item the Show filter currently lists (weapons, magic items and gear) to one place.
export async function moveShownItems(place, selectEl) {
    if (selectEl) selectEl.value = '';
    if (!currentCharacter || !place) return;
    const items = currentCharacter.inventory || [];
    const shown = items.filter(i => !(i.isValuable || i.valueGP > 0) && inventoryShowFilter(i) && (i.location || 'Backpack') !== place);
    const placeName = (inventoryPlaces().find(p => p[0] === place) || [place, place])[1];
    if (!shown.length) { await sheetAlert(`Everything shown is already in ${placeName}.`); return; }
    const filterNote = inventoryShowMode() === 'all' ? 'all your items' : 'every item shown by the current filter';
    if (!(await sheetConfirm(`Move ${shown.length} item${shown.length > 1 ? 's' : ''} (${filterNote}) to ${placeName}?`, 'Move'))) return;
    const warning = gearMoveWarning(currentCharacter,shown,place);
    if (warning) return sheetAlert(warning);
    shown.forEach(it => {
        const target = items.find(o => o !== it && (o.location || 'Backpack') === place && !!o.forTrade===!!it.forTrade && sameItemStack(o, it));
        if (target) { target.qty = (Number(target.qty) || 0) + (Number(it.qty) || 0); it.__gone = true; }
        else it.location = place;
    });
    currentCharacter.inventory = items.filter(i => !i.__gone);
    if (shown.some(it => it.activeWhileCarried)) afterEquipChange();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// Search box and ticked items (not saved with the character).
export let invSearchText = '';
export const invSelected = new Set();
export let invSelectedOwner = null;
// The sheet's search (js/search.js): every word somewhere in the item's name, description or place.
export function invSearchMatch(item) {
    if (!invSearchText.trim()) return true;
    const where = typeof inventoryLocationName === 'function' ? inventoryLocationName(item) : (item.location || '');
    return matchesWords([item.name, item.desc, where,gearSearchText(item)], invSearchText);
}
export function setInventorySearch(text) {
    invSearchText = String(text || '');
    syncInventoryUI();
}
export function invPickItems() {
    if (!currentCharacter) return [];
    return (currentCharacter.inventory || []).filter(i => i.id && invSelected.has(i.id));
}
export function toggleInvPick(id, on) {
    if (on) invSelected.add(id); else invSelected.delete(id);
    renderInventoryToolbar();
    document.querySelectorAll('.inv-pick').forEach(cb => { cb.closest('.inv-item-row')?.classList.toggle('inv-picked', cb.checked); });
}
export function selectShownItems(on) {
    if (!currentCharacter) return;
    (currentCharacter.inventory || []).filter(i => !(i.isValuable || i.valueGP > 0) && inventoryShowFilter(i))
        .forEach(i => { if (!i.id) i.id = 'it_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7); if (on) invSelected.add(i.id); else invSelected.delete(i.id); });
    syncInventoryUI();
}
export async function moveSelectedItems(place, selectEl) {
    if (selectEl) selectEl.value = '';
    if (!currentCharacter || !place) return;
    const items = currentCharacter.inventory || [];
    const picked = invPickItems().filter(i => (i.location || 'Backpack') !== place);
    if (!picked.length) return;
    const warning = gearMoveWarning(currentCharacter,picked,place);
    if (warning) return sheetAlert(warning);
    picked.forEach(it => {
        const target = items.find(o => o !== it && !o.__gone && (o.location || 'Backpack') === place && !!o.forTrade===!!it.forTrade && sameItemStack(o, it));
        if (target) { target.qty = (Number(target.qty) || 0) + (Number(it.qty) || 0); it.__gone = true; invSelected.delete(it.id); }
        else it.location = place;
    });
    currentCharacter.inventory = items.filter(i => !i.__gone);
    if (picked.some(it => it.activeWhileCarried)) afterEquipChange();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}
export function markSelectedForTrade(on) {
    invPickItems().forEach(i => { if (on) i.forTrade = true; else delete i.forTrade; });
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}
export async function deleteSelectedItems() {
    const picked = invPickItems();
    if (!picked.length) return;
    const names = picked.slice(0, 6).map(i => i.name).join(', ') + (picked.length > 6 ? `, and ${picked.length - 6} more` : '');
    if (!(await sheetConfirm(`Delete ${picked.length} item${picked.length > 1 ? 's' : ''} from the inventory?\n\n${names}`, 'Delete'))) return;
    const gone = new Set(picked);
    const hadActive = picked.some(i => i.activeWhileCarried);
    currentCharacter.inventory = (currentCharacter.inventory || []).filter(i => !gone.has(i));
    picked.forEach(i => invSelected.delete(i.id));
    if (hadActive && typeof afterEquipChange === 'function') setTimeout(afterEquipChange, 0);
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function inventoryShowFilter(item) {
    if (!invSearchMatch(item)) return false;
    const s = inventoryShowState();
    if (s.trade && !item.forTrade) return false;
    if (s.places.length) {
        const {root,path} = packPath(currentCharacter,item.location || 'Backpack');
        if (!s.places.includes(root) && !path.some(p=>s.places.includes(p.id))) return false;
    }
    return true;
}
// One spelling for every place, everywhere (row lists, item window, supplies, Show filter).
export function inventoryLocationName(item) {
    const loc = String((item && item.location) || 'Backpack');
    if (loc === 'Pouch') return 'Pouch';
    const c = currentCharacter || /** @type {Character} */ ({});
    const lost = (c.holdings || []).find(h => h.id === loc && h.status === 'lost');
    if (lost) return `Home: ${lost.name}`;
    const hit = inventoryPlaces().find(p => p[0] === loc);
    return hit ? hit[1] : loc;
}
export function sortInventorySubset(subset) {
    const mode = (currentCharacter && currentCharacter.inventorySort) || 'added';
    let list = subset.filter(inventoryShowFilter);
    const cmp = INV_SORTS[mode];
    // Stable sort, ties keep the order the items were added; names break ties for the other sorts.
    if (cmp) list = list.map((it, i) => ({ it, i })).sort((x, y) => cmp(x.it, y.it) || (mode !== 'name' ? INV_SORTS.name(x.it, y.it) : 0) || x.i - y.i).map(x => x.it);
    // While searching, items with every word in the name come first (each part in the chosen order).
    if (invSearchText.trim()) list = [...list.filter(i => nameHasWords(i.name, invSearchText)), ...list.filter(i => !nameHasWords(i.name, invSearchText))];
    return list.sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned));
}
export function setInventorySort(mode) {
    if (!currentCharacter) return;
    currentCharacter.inventorySort = INV_SORTS.hasOwnProperty(mode) ? mode : 'added';
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}
// mode: 'all' (clear), 'trade' (toggle), or 'loc:<where>' (toggle that place).
export function setInventoryShow(mode, on) {
    if (!currentCharacter) return;
    const s = inventoryShowState();
    if (!mode || mode === 'all') { s.trade = false; s.places = []; }
    else if (mode === 'trade') s.trade = on === undefined ? !s.trade : Boolean(on);
    else if (mode.startsWith('loc:')) {
        const p = mode.slice(4); const has = s.places.includes(p);
        const want = on === undefined ? !has : Boolean(on);
        if (want && !has) s.places.push(p); else if (!want && has) s.places = s.places.filter(x => x !== p);
    }
    if (!s.trade && !s.places.length) delete currentCharacter.inventoryShow; else currentCharacter.inventoryShow = s;
    delete currentCharacter.inventoryTradeOnly;
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}
export function toggleItemForTrade(index) {
    const item = currentCharacter && currentCharacter.inventory && currentCharacter.inventory[index];
    if (!item) return;
    if (item.forTrade) delete item.forTrade; else item.forTrade = true;
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}
export function renderInventoryToolbar() {
    if (!currentCharacter) return;
    const sel = document.getElementById('inv-sort');
    if (sel) sel.value = currentCharacter.inventorySort || 'added';
    const show = document.getElementById('inv-show');
    if (show) {
        const c = currentCharacter;
        const st = inventoryShowState();
        const places = inventoryPlaces();
        // Any other place an item was put (older or hand-typed locations).
        (c.inventory || []).forEach(i => { const l = i.location || 'Backpack'; if (!places.some(p => p[0] === l)) places.push([l, l]); });
        const count = pred => (c.inventory || []).filter(pred).length;
        const box = (val, label, n, checked) => `<label class="inv-show-opt"><input type="checkbox" ${checked ? 'checked' : ''} data-v="${escapeHtml(val)}" data-on-change="setInventoryShow(this.dataset.v, this.checked)"> <span>${escapeHtml(label)}</span> <span class="inv-show-n">${n}</span></label>`;
        const placeNames = st.places.map(p => (places.find(x => x[0] === p) || [p, p])[1]);
        const summary = !st.trade && !st.places.length ? `All items (${count(() => true)})`
            : [st.trade ? 'For trade' : '', placeNames.length > 2 ? `${placeNames.length} places` : placeNames.join(' + ')].filter(Boolean).join(' · ')
              + ` (${count(inventoryShowFilter)})`;
        const wasOpen = show.open;
        patchHtml(show, `<summary class="stat-input">${escapeHtml(summary)}</summary>
            <div class="inv-show-menu">
                <button type="button" class="btn btn-sm" data-on-click="setInventoryShow('all')" ${!st.trade && !st.places.length ? 'disabled' : ''}>Show everything</button>
                ${box('trade', 'Only items for trade', count(i => i.forTrade), st.trade)}
                <div class="inv-show-sep">Kept in (none ticked = everywhere)</div>
                ${places.map(([v, l]) => box(`loc:${v}`, l, count(i => (i.location || 'Backpack') === v), st.places.includes(v))).join('')}
            </div>`);
        show.open = wasOpen;
        show.classList.toggle('inv-filter-on', st.trade || st.places.length > 0);
    }
    // Ticked items: forget ones that no longer exist (or belong to another character).
    if (invSelectedOwner !== currentCharacter) { invSelected.clear(); invSelectedOwner = currentCharacter; }
    const ids = new Set((currentCharacter.inventory || []).map(i => i.id));
    [...invSelected].forEach(id => { if (!ids.has(id)) invSelected.delete(id); });
    const bar = document.getElementById('inv-select-bar');
    if (bar) {
        const n = invSelected.size;
        const placeOpts = inventoryPlaces().map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');
        patchHtml(bar, n
            ? `<strong>${n} ticked</strong>
               <select class="stat-input" data-on-change="moveSelectedItems(this.value, this)" aria-label="Move the ticked items"><option value="">Move to…</option>${placeOpts}</select>
               <button type="button" class="btn btn-sm" data-on-click="markSelectedForTrade(true)">Mark for trade</button>
               <button type="button" class="btn btn-sm" data-on-click="markSelectedForTrade(false)">Keep (unmark)</button>
               <button type="button" class="btn btn-sm btn-danger" data-on-click="deleteSelectedItems()">Delete</button>
               <button type="button" class="btn btn-sm" data-on-click="selectShownItems(true)">Tick all shown</button>
               <button type="button" class="btn btn-sm" data-on-click="selectShownItems(false)">Untick all</button>`
            : `<span class="ledger-note" data-help="inv-tick">Tick items to move, mark or delete several at once.</span> <button type="button" class="btn btn-sm" data-on-click="selectShownItems(true)">Tick all shown</button>`);
        bar.classList.toggle('on', n > 0);
    }
    const srch = document.getElementById('inv-search');
    if (srch && document.activeElement !== srch && srch.value !== invSearchText) srch.value = invSearchText;
    const mv = document.getElementById('inv-move-all');
    if (mv) patchHtml(mv, `<option value="">Choose a place…</option>` + inventoryPlaces().map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join(''));
    const sum = document.getElementById('inv-trade-summary');
    if (sum) {
        const trade = (currentCharacter.inventory || []).filter(i => i.forTrade);
        const value = trade.reduce((t, i) => t + (Number(i.cost) || 0) * Math.max(1, Number(i.qty) || 0), 0);
        const pieces = trade.reduce((t, i) => t + Math.max(1, Number(i.qty) || 0), 0);
        patchHtml(sum, trade.length
            ? `${getIcon('coin', 13)} For trade: <strong>${pieces}</strong> item${pieces === 1 ? '' : 's'}${value ? ` · list price <strong>${typeof fmtCost === 'function' ? fmtCost(value) : value + ' gp'}</strong>` : ''}`
            : '<span class="ledger-note" data-help="inv-trade">To put an item up for trade, use “Mark for trade” in its ⋯ menu (or tick several and mark them together).</span>');
    }
}

export function renderCustomItemList(subset, container, isWeaponSection) {
    subset = sortInventorySubset(subset);
    if (!subset.length && inventoryShowMode() !== 'all') {
        container.innerHTML = `<div class="ledger-note">${inventoryShowMode() === 'trade' ? 'Nothing here is marked for trade.' : invSearchText.trim() ? `Nothing of this kind matches “${escapeHtml(invSearchText.trim())}”.` : 'Nothing of this kind matches the Show filter.'}</div>`;
        return;
    }
    const allItems = currentCharacter.inventory || [];
    const bags = currentCharacter.bagsOfHolding || [];
    const mounts = currentCharacter.mounts || [];
    
    const containerMap = {};
    for (const pack of currentCharacter.packs || []) containerMap[pack.id] = escapeHtml(packName(currentCharacter,pack));
    bags.forEach(b => { 
        containerMap[b.id] = `${typeof getIcon === 'function' ? getIcon('bag', 13) : ''} ${escapeHtml(b.name)} (0 cn)`; 
    });
    mounts.forEach(m => { 
        containerMap[m.id] = `${typeof getIcon === 'function' ? getIcon('horse', 13) : ''} ${escapeHtml(m.name)} (0 cn)`; 
    });
    (currentCharacter.holdings || []).forEach(h => {
        containerMap[h.id] = `${typeof getIcon === 'function' ? getIcon('vault', 13) : ''} ${escapeHtml(h.name)}`;
    });

    subset.forEach(item => {
        const originalIndex = allItems.indexOf(item);
        if (!item.id) item.id = 'it_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const picked = invSelected.has(item.id);
        const qty = Number(item.qty) || 0;
        const totalItemWeight = Math.round((Number(item.weight) || 0) * qty * 100) / 100;
        const isDepleted = qty <= 0;
        // Whole words only: "Ring of Regeneration" is not a ration, "Thunderbolt" boots are not bolts.
        const isAmmoOrConsumable = item.category === 'ammo' || item.category === 'consumable' ||
            (!item.magic && !item.slot && /\b(arrows?|bolts?|quarrels?|torch(es)?|rations?)\b/i.test(item.name || ''));

        let locLabel = containerMap[item.location] || item.location || 'Backpack';
        const isOutsidePC = !invIsWithCharacter(item,currentCharacter) || bags.some(b=>b.id===item.location);

        const magicBadge = item.magicBonus && item.magicBonus !== 0
            ? `<span style="font-size: var(--fs-xs); color: ${item.magicBonus > 0 ? 'var(--info)' : 'var(--danger)'}; font-weight: bold; border: 1px solid currentColor; padding: 0 4px; border-radius: 2px;">${item.magicBonus > 0 ? '+' : ''}${item.magicBonus}</span>`
            : '';

        const cursedBadge = item.isCursed
            ? `<span style="font-size: var(--fs-xs); color: var(--danger); font-weight: bold; background: color-mix(in srgb, var(--danger) 15%, transparent); border: 1px solid var(--danger); padding: 0 4px; border-radius: 2px; display: inline-flex; align-items: center; gap: 3px;">${getIcon('skull', 12)} Cursed</span>`
            : '';

        const hasDesc = Boolean(item.desc && item.desc.trim());
        const extraBadges = [];
        if (item.enemyBonus) extraBadges.push(`<span class="tag" style="color: var(--info);">+${Number(item.enemyBonus.bonus)} vs ${escapeHtml(item.enemyBonus.name)}</span>`);
        if (Array.isArray(item.talents)) item.talents.forEach(t => extraBadges.push(`<span class="tag" style="color: var(--arcane);">${escapeHtml(t)}</span>`));
        if (item.intelligence) extraBadges.push(`<span class="tag" style="color: var(--arcane);">Int ${Number(item.intelligence.int) || ''}</span>`);
        if (item.acBonus && !item.isShield) extraBadges.push(`<span class="tag" style="color: var(--info);">AC -${Number(item.acBonus)}</span>`);
        if (item.saveBonus) extraBadges.push(`<span class="tag" style="color: var(--info);">Saves +${Number(item.saveBonus)}</span>`);
        if (typeof saveBonusByTag === 'function') { const t = saveBonusByTag(item); if (t) extraBadges.push(t); }
        if (item.artifact) extraBadges.push(`<button type="button" class="tag art-tag" data-on-click="openArtifactEditor('${jsStr(String(item.artifact.id || ''))}')" title="Artifact: its powers, charges and effects (also on the Class Abilities tab)">${escapeHtml((ARTIFACT_CLASSES.find(c => c[0] === item.artifact.cls) || ['', 'Minor'])[1])} artifact</button>`);
        extraBadges.push(...abilityEffectTags(item));
        if (item.armourAC != null && item.armourAC !== '') extraBadges.push(`<span class="tag" style="color: var(--info);" title="Only with no armour and no shield">AC ${Number(item.armourAC)} unarmoured</span>`);
        if (item.isArmor && item.baseAC !== undefined) extraBadges.push(`<span class="tag">AC ${Number(item.baseAC) - (Number(item.magicBonus) || 0)}</span>`);
        const hasCharges = item.charges !== undefined && item.charges !== null && item.charges !== '';
        const powerCharges = (Array.isArray(item.powers) ? item.powers : []).map((power, i) => {
            if (power?.kind !== 'charges' || !power.charges || (hasCharges && !item.pool)) return '';
            const left = Number(power.remaining ?? power.charges);
            return `<span class="tag">${escapeHtml(power.name)} · ${left}/${Number(power.charges)}</span>
                <button type="button" class="btn btn-sm" data-on-click="changePowerCharge(${originalIndex}, ${i}, -1)" ${left <= 0 ? 'disabled' : ''}>Use charge</button>
                <button type="button" class="btn btn-sm" data-on-click="changePowerCharge(${originalIndex}, ${i}, 1)" ${left >= power.charges ? 'disabled' : ''}>${power.nonRecharge ? 'Undo use' : 'Restore charge'}</button>`;
        }).join('');
        const chargeHtml = item.pool ? `<span class="tag">${Number(item.charges)}/${Number(item.pool.max)}</span>${poolButton(originalIndex)}${powerCharges}` : hasCharges
            ? `<span class="tag" style="color: var(--accent-gold);" title="${escapeHtml(item.chargesRule ? 'Charges left (found with ' + item.chargesRule + ')' : 'Charges left')}">${getIcon('zap', 11)} ${Number(item.charges)}</span>
               <button type="button" data-on-click="useItemCharge(${originalIndex})" class="btn btn-sm inv-use-charge" title="Spend one charge of ${escapeHtml(item.name)}" ${Number(item.charges) <= 0 ? 'disabled' : ''}>Use charge</button>`
            : powerCharges;
        const stackValue = (Number(item.cost) || 0) * Math.max(1, qty);
        const costHtml = stackValue ? ` · <span title="Value of the stack">${typeof fmtCost === 'function' ? fmtCost(stackValue) : stackValue + ' gp'}</span>` : '';

        const row = document.createElement('div');
        row.className = 'inv-item-row' + (picked ? ' inv-picked' : '');
        row.style.cssText = `border: none; border-bottom: 1px dotted ${isDepleted ? 'var(--danger)' : 'var(--border-color)'}; border-radius: 0; padding: 10px 2px; background: ${isDepleted ? 'color-mix(in srgb, var(--danger) 6%, transparent)' : 'transparent'}; display: flex; flex-direction: column; gap: 6px;`;

        // The quick Shoot / Use button
        let quickActionButton = '';
        if (isAmmoOrConsumable) {
            const isMissileAmmo = item.category === 'ammo' || /arrow|bolt/i.test(String(item.name || ''));
            const shootLabel = isMissileAmmo ? `${getIcon('bow', 13)} Shoot` : 'Use one';
            quickActionButton = isDepleted
                ? `<button type="button" class="btn btn-sm inv-quick" data-on-click="refillAmmunition(${originalIndex}, 20)" title="Put 20 back in the stack">+ Refill</button>`
                : `<button type="button" class="btn btn-sm inv-quick inv-quick-use" data-on-click="consumeAmmunition(${originalIndex}, 1)" title="${isMissileAmmo ? 'Fire one: takes one from the stack' : 'Use one: takes one from the stack'}">${shootLabel}</button>`;
        }
        // A row with a Shoot / Use / Use charge button does not also need a bare minus.
        const hasQuickUse = Boolean(quickActionButton) || Boolean(chargeHtml);
        const descOpen = hasDesc && invOpenDesc.has(item.id);

        const arcaneWarning = warriorItemNote(currentCharacter,item);
        const nameHtml = hasDesc
            ? `<button type="button" class="ledger-name inv-name-btn" data-desc-for="${originalIndex}" data-on-click="toggleInvItemDesc(${originalIndex})" aria-expanded="${descOpen}" aria-controls="inv-desc-${originalIndex}" title="Show or hide the description" style="color: ${isDepleted ? 'var(--danger)' : 'var(--text-main)'};">${escapeHtml(item.name)}</button>`
            : `<strong class="ledger-name" style="color: ${isDepleted ? 'var(--danger)' : 'var(--text-main)'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(item.name)}</strong>`;
        row.innerHTML = `
            <div class="inv-line">
                <div class="inv-line-main">
                    <input type="checkbox" class="inv-pick" ${picked ? 'checked' : ''} data-on-change="toggleInvPick('${jsStr(String(item.id))}', this.checked)" title="Tick to move, mark or delete several items at once" aria-label="Select ${escapeHtml(item.name)}">
                    <span style="font-size: var(--fs-xs); color: ${isDepleted ? 'var(--danger)' : 'var(--accent-gold)'}; font-weight: bold; background: ${isDepleted ? 'color-mix(in srgb, var(--danger) 20%, transparent)' : 'var(--accent-gold-dim)'}; padding: 1px 6px; border-radius: 2px;">
                        ${isDepleted ? 'Used up' : `x${qty}`}
                    </span>
                    ${item.pinned ? '★ ' : ''}${nameHtml}
                    ${[item.story?.category,item.story?.tags,item.story?.identified,item.gearSet].filter(Boolean).map(s=>`<span class="tag">${escapeHtml(s)}</span>`).join('')}
                    ${magicBadge}
                    ${cursedBadge}
                    ${extraBadges.join('')}
                    ${item.forTrade ? '<span class="tag inv-trade-tag" title="Marked for trade">For trade</span>' : ''}
                    <select class="inv-loc-select" data-on-change="moveInventoryItem(${originalIndex}, this.value, this)" title="Where it is kept: choose another place to move it" aria-label="Move ${escapeHtml(item.name)}">${inventoryPlaces(item.location || 'Backpack').map(([v, l]) => `<option value="${escapeHtml(v)}" ${v === (item.location || 'Backpack') ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>
                </div>

                <div class="inv-line-acts">
                    <span style="font-size: var(--fs-sm); color: ${isOutsidePC ? 'var(--good)' : 'var(--text-muted)'}; font-family: var(--font-headings);">
                        ${isOutsidePC ? '0 cn' : `${totalItemWeight} cn`}${costHtml}
                    </span>
                    ${arcaneWarning ? `<span class="tag" style="white-space:normal;overflow-wrap:anywhere">${arcaneWarning}</span>` : ''}
                    ${chargeHtml}${item.spellStorage ? storageButton(originalIndex) : ''}
                    ${quickActionButton}
                    <div style="display: flex; gap: 3px; align-items: center;">
                        ${hasQuickUse ? '' : `<button type="button" data-on-click="adjustItemQty(${originalIndex}, -1)" class="icon-btn" title="One fewer" aria-label="One fewer ${escapeHtml(item.name)}">-</button>`}
                        <button type="button" data-on-click="adjustItemQty(${originalIndex}, 1)" class="icon-btn" title="One more" aria-label="One more ${escapeHtml(item.name)}">+</button>
                        ${typeof slotsForItem === 'function' && slotsForItem(item).length ? `<button type="button" data-on-click="equipInventoryItem(${originalIndex})" class="btn btn-sm" title="Put on or wield (${slotsForItem(item).map(s => escapeHtml(gearSlotLabel(currentCharacter,s))).join(' or ')})">Equip</button>` : ''}
                        <button type="button" class="icon-btn inv-more-btn" data-on-click="openInvRowMenu(${originalIndex}, this)" aria-haspopup="menu" aria-expanded="false" title="More: ${hasDesc ? 'description, ' : ''}trade, edit, remove" aria-label="More for ${escapeHtml(item.name)}">⋯</button>
                    </div>
                </div>
            </div>
            ${invSearchText.trim() && !descOpen ? findSnippetHtml(item.name, [item.desc], invSearchText, { cls: 'inv-find', title: "Found in the item's description" }) : ''}
            ${hasDesc ? `
                <div id="inv-desc-${originalIndex}" class="ledger-note inv-item-desc" style="word-break: break-word;" ${descOpen ? '' : 'hidden'}>
                    ${escapeHtml(item.desc)}
                </div>
            ` : ''}
        `;
        container.appendChild(row);
    });
}

export function populateItemLocationSelect() {
    const select = document.getElementById('item-location-input');
    if (!select || !currentCharacter) return;
    patchHtml(select, inventoryPlaces().map(([v, l]) => `<option value="${escapeHtml(v)}" ${v === 'Backpack' ? 'selected' : ''}>${escapeHtml(l)}</option>`).join(''));
}


export function adjustItemQty(index, delta) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const item = currentCharacter.inventory[index];
    if (!item) return;
    if (delta > 0 && !sameItemStack(item,item)) return sheetAlert('Unique equipment cannot be multiplied. Add a separate copy.');
    const warning = delta>0 && gearEditWarning(currentCharacter,item,{...item,qty:invQty(item)+delta});
    if (warning) return sheetAlert(warning);
    item.qty = invQty(item) + delta;
    if (item.qty <= 0) {
        currentCharacter.inventory.splice(index, 1);
    }
    if (item.activeWhileCarried) afterEquipChange();
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
}

export async function removeInventoryItem(index) {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const isConfirmed = await sheetConfirm('Delete this item from inventory?', 'Remove');
    if (!isConfirmed) return;
    const removed = currentCharacter.inventory[index];
    currentCharacter.inventory.splice(index, 1);
    if (removed && removed.activeWhileCarried && typeof afterEquipChange === 'function') setTimeout(afterEquipChange, 0);
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
}

// Typing in the purse and vault coin fields saves at once
['coin-cp', 'coin-sp', 'coin-ep', 'coin-gp', 'coin-pp'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('input', (e) => {
            if (!currentCharacter) return;
            if (!currentCharacter.coins) currentCharacter.coins = {};
            const coinKey = id.replace('coin-', '');
            currentCharacter.coins[coinKey] = Math.max(0, Number(e.target.value) || 0);
            
            const totalWeight = calculateCarriedWeight(currentCharacter);
            const weightEl = document.getElementById('inv-total-weight');
            if (weightEl) weightEl.innerText = String(totalWeight);
            syncInventoryUI();
            if (typeof debouncedSave === 'function') debouncedSave();
        });
    }
});

['vault-cp', 'vault-sp', 'vault-ep', 'vault-gp', 'vault-pp'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('input', (e) => {
            if (!currentCharacter) return;
            if (!currentCharacter.vaultCoins) currentCharacter.vaultCoins = {};
            const coinKey = id.replace('vault-', '');
            currentCharacter.vaultCoins[coinKey] = Math.max(0, Number(e.target.value) || 0);
            if (typeof debouncedSave === 'function') debouncedSave();
        });
    }
});


// The Show list closes when you click anywhere else.
document.addEventListener('click', e => {
    const dd = document.getElementById('inv-show');
    if (dd && dd.open && !dd.contains(/** @type {Node} */ (e.target))) dd.open = false;
});

// ---------------------------------------------------------------------------
// Esc and clicks outside. Every window here holds a small form: a click outside or Esc
// closes it, asking first only if something was typed.
export function invWatchForm(id) {
    const card = document.querySelector(`#${id} .card`);
    if (card) { watchFormEdits(card); resetFormEdits(card); }
}
export async function invAskClose(id, close) {
    if (!(await okToDiscard(document.querySelector(`#${id} .card`)))) return;
    close();
}
if (typeof registerModalCloser === 'function') {
    registerModalCloser('item-modal', invCloseItemModalAsk);
    [['valuable-transfer-modal', closeValuableTransferModal], ['coin-transfer-modal', closeCoinTransferModal], ['bag-coin-modal', closeBagCoinModal],
     ['mount-modal', closeAddMountModal], ['mount-coin-modal', closeMountCoinModal]]
        .forEach(([id, close]) => registerModalCloser(id, () => invAskClose(id, close)));
}

// The functions the page's controls may call (js/actions.js).
export function changePowerCharge(index, i, delta) {
    const power = currentCharacter?.inventory?.[index]?.powers?.[i];
    if (power?.kind !== 'charges' || !power.charges) return;
    power.remaining = Math.max(0, Math.min(power.charges, Number(power.remaining ?? power.charges) + delta));
    syncInventoryUI();
    debouncedSave();
}

registerActions({
    changePowerCharge,
    openInvRowMenu, closeInvRowMenu,
    getEncumbranceTier, encumbranceBarMax, syncMovementLoadOptions, syncInventoryUI, transferAllCoins,
    toggleInvItemDesc, consumeAmmunition, refillAmmunition, renderWeaponsList, renderMagicItemsList,
    renderEquipmentList, inventoryShowState, inventoryShowMode, inventoryPlaces, moveInventoryItem,
    moveShownItems, invSearchMatch, setInventorySearch, invPickItems, toggleInvPick, selectShownItems,
    moveSelectedItems, markSelectedForTrade, deleteSelectedItems, inventoryShowFilter,
    inventoryLocationName, sortInventorySubset, setInventorySort, setInventoryShow, toggleItemForTrade,
    renderInventoryToolbar, renderCustomItemList, populateItemLocationSelect, adjustItemQty,
    removeInventoryItem, invWatchForm, invAskClose
});
