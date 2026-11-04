// js/inventory-valuables.js — gems, jewellery and art objects: their lists, merging identical ones,
// and moving them between the purse and the vault.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, sheetToast } from './state.js';
import { invIsWithCharacter } from './inventory-rules.js';
import {
    invAskClose, inventoryLocationName, inventoryPlaces, invWatchForm, syncInventoryUI
} from './inventory.js';
import { notesFormModal } from './notes.js';
import { drawingFor } from './morph.js';


export let pendingValuableTransferIndex = null;

// Gems and valuables: those with the character go in the pouch list, the rest in the vault list.
// Each shows where it really is when that is not simply the pouch or the vault.
export function renderGemsLists() {
    const pouchContainer = drawingFor(document.getElementById('pouch-gems-list'));
    const vaultContainer = drawingFor(document.getElementById('vault-gems-list'));
    if (!pouchContainer || !vaultContainer || !currentCharacter) return;

    pouchContainer.innerHTML = '';
    vaultContainer.innerHTML = '';

    const items = currentCharacter.inventory || [];
    const valuables = items.filter(i => i.isValuable || i.valueGP > 0);

    let pouchCount = 0;
    let vaultCount = 0;

    valuables.forEach(item => {
        const originalIndex = items.indexOf(item);
        const qty = Number(item.qty) || 1;
        const qtyBadge = qty > 1 ? `<span style="color: var(--accent-gold); font-weight: bold; margin-right: 3px;">x${qty}</span>` : '';
        const totalVal = (Number(item.valueGP) || 0) * qty;
        const valText = qty > 1 ? `${totalVal} gp, ${item.valueGP} each` : `${item.valueGP || 0} gp`;
        const loc = item.location || 'Pouch';
        const isPouch = invIsWithCharacter({ location: loc });
        const plain = loc === 'Pouch' || loc === 'Vault';
        const placeTag = plain ? '' : `<span class="tag" title="Where it is kept">${escapeHtml(inventoryLocationName(item))}</span>`;

        const row = document.createElement('div');
        row.className = 'inv-gem-row';
        row.style.cssText = 'display: flex; justify-content: space-between; align-items: center; background: var(--inset); border: 1px solid color-mix(in srgb, var(--text-main) 5%, transparent); padding: 4px 6px; border-radius: 2px; font-size: var(--fs-xs); gap: 6px;';

        const transferBtn = isPouch
            ? `<button type="button" class="btn btn-sm" data-on-click="initiateValuableTransfer(${originalIndex})" title="Put it in the Vault">${getIcon('arrowRight', 14)} Vault</button>`
            : `<button type="button" class="btn btn-sm" data-on-click="initiateValuableTransfer(${originalIndex})" title="Take it into your pouch">${getIcon('arrowLeft', 14)} Pouch</button>`;

        const spendOneBtn = qty > 1
            ? `<button type="button" class="icon-btn" data-on-click="adjustItemQty(${originalIndex}, -1)" title="Spend or discard one" aria-label="Spend one ${escapeHtml(item.name)}">-1</button>`
            : '';

        row.innerHTML = `
            <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0;" title="${escapeHtml(item.name)} (${valText})">
                ${qtyBadge}<span style="color: ${isPouch ? 'var(--accent-gold)' : 'var(--text-main)'}; display: inline-flex; align-items: center; gap: 4px;">${getIcon('gem', 14)} ${escapeHtml(item.name)}</span>
                <span style="color: var(--text-muted); font-size: var(--fs-xs);">(${valText})</span> ${placeTag}
            </div>
            <div style="display: flex; align-items: center; gap: 4px; flex-shrink: 0;">
                ${spendOneBtn}
                ${transferBtn}
                <button type="button" class="btn btn-sm" data-on-click="openMoneyWindow({ gem: ${originalIndex} })" title="Move it anywhere: a bag of holding, a mount, the vault...">${getIcon('swap', 14)} Move…</button>
                <button type="button" class="icon-btn danger" data-on-click="removeInventoryItem(${originalIndex})" title="Remove / discard valuable" aria-label="Remove ${escapeHtml(item.name)}">${getIcon('close', 15)}</button>
            </div>
        `;

        if (isPouch) {
            pouchCount++;
            pouchContainer.appendChild(row);
        } else {
            vaultCount++;
            vaultContainer.appendChild(row);
        }
    });

    if (pouchCount === 0) pouchContainer.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-xs);">No gems or valuables with you.</div>';
    if (vaultCount === 0) vaultContainer.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-xs);">No gems or valuables stored.</div>';
}

// "+ Add gem / valuable": a gem, jewellery or art object with its value (1 cn each, as a gem).
export async function addValuableItem(where = 'Pouch') {
    if (!currentCharacter || typeof notesFormModal !== 'function') return;
    const places = [['Pouch', 'Pouch (carried)'], ...inventoryPlaces()];
    const res = await notesFormModal({
        title: 'Add a gem or valuable', okText: 'Add',
        fields: [
            { key: 'name', label: 'What it is', placeholder: 'e.g. Ruby, gold necklace', wide: true },
            { key: 'qty', label: 'How many', placeholder: '1' },
            { key: 'value', label: 'Value (gp each)', placeholder: '100' },
            { key: 'place', label: 'Kept in', type: 'select', options: places.map(([value, label]) => ({ value, label })) },
        ],
        values: { qty: '1', value: '', place: where },
    });
    if (!res || res === '__delete__') return;
    const name = String(res.name || '').trim() || 'Gem';
    const qty = Math.max(1, Math.round(Number(res.qty) || 1));
    const valueGP = Math.max(0, Number(String(res.value || '').replace(/[^\d.]/g, '')) || 0);
    const location = places.some(p => p[0] === res.place) ? res.place : 'Pouch';
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    currentCharacter.inventory.push({ name, qty, weight: 1, valueGP, location, isValuable: true });
    mergeIdenticalValuables();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
    if (typeof sheetToast === 'function') sheetToast(`Added ${qty > 1 ? qty + ' × ' : ''}${name} (${valueGP} gp${qty > 1 ? ' each' : ''}).`);
}

export function initiateValuableTransfer(index) {
    if (!currentCharacter || !currentCharacter.inventory?.[index]) return;
    const item = currentCharacter.inventory[index];
    const qty = Number(item.qty) || 1;

    // A single piece moves at once
    if (qty <= 1) {
        const targetLoc = invIsWithCharacter(item) ? 'Vault' : 'Pouch';
        item.location = targetLoc;
        mergeIdenticalValuables();
        syncInventoryUI();
        if (typeof debouncedSave === 'function') debouncedSave();
        return;
    }

    // A stack of several: ask how many
    pendingValuableTransferIndex = index;
    const modal = document.getElementById('valuable-transfer-modal');
    const nameEl = document.getElementById('valuable-transfer-item-name');
    const dirEl = document.getElementById('valuable-transfer-direction-text');
    const availEl = document.getElementById('valuable-transfer-avail-badge');
    const input = document.getElementById('valuable-transfer-qty-input');
    const err = document.getElementById('valuable-transfer-error');

    if (err) err.style.display = 'none';
    if (nameEl) nameEl.innerText = item.name;
    if (dirEl) {
        const from = escapeHtml(inventoryLocationName(item));
        dirEl.innerHTML = invIsWithCharacter(item) ? `Depositing: ${from} ${getIcon('arrowRight', 14)} Vault` : `Withdrawing: ${from} ${getIcon('arrowRight', 14)} Pouch`;
    }
    if (availEl) availEl.innerText = `Available: ${qty}`;
    if (input) {
        input.value = 1;
        input.max = qty;
    }

    if (modal) modal.style.display = 'flex';
    invWatchForm('valuable-transfer-modal');
}

export function closeValuableTransferModal() {
    const modal = document.getElementById('valuable-transfer-modal');
    if (modal) modal.style.display = 'none';
    pendingValuableTransferIndex = null;
}

export function handleValuableTransferModalBackdrop(event) {
    if (event.target && event.target.id === 'valuable-transfer-modal') invAskClose('valuable-transfer-modal', closeValuableTransferModal);
}

export function setValuableTransferMax() {
    if (pendingValuableTransferIndex === null || !currentCharacter?.inventory?.[pendingValuableTransferIndex]) return;
    const item = currentCharacter.inventory[pendingValuableTransferIndex];
    const input = document.getElementById('valuable-transfer-qty-input');
    if (input) input.value = Number(item.qty) || 1;
}

export function mergeIdenticalValuables() {
    if (!currentCharacter || !Array.isArray(currentCharacter.inventory)) return;
    const merged = [];

    currentCharacter.inventory.forEach(item => {
        if (item.isValuable || item.valueGP > 0) {
            const existing = merged.find(m => 
                String(m.name || '').toLowerCase() === String(item.name || '').toLowerCase() && 
                m.location === item.location && 
                Number(m.valueGP) === Number(item.valueGP)
            );
            if (existing) {
                existing.qty = (Number(existing.qty) || 1) + (Number(item.qty) || 1);
            } else {
                merged.push(item);
            }
        } else {
            merged.push(item);
        }
    });

    currentCharacter.inventory = merged;
}

export function executeValuableTransfer() {
    if (pendingValuableTransferIndex === null || !currentCharacter?.inventory?.[pendingValuableTransferIndex]) return;
    const item = currentCharacter.inventory[pendingValuableTransferIndex];
    const availableQty = Number(item.qty) || 1;
    const input = document.getElementById('valuable-transfer-qty-input');
    const moveQty = Math.max(1, Number(input?.value) || 1);
    const err = document.getElementById('valuable-transfer-error');

    if (moveQty > availableQty) {
        if (err) { err.innerText = `Cannot move more than available (${availableQty})!`; err.style.display = 'block'; }
        return;
    }

    const targetLocation = invIsWithCharacter(item) ? 'Vault' : 'Pouch';

    if (moveQty === availableQty) {
        // The whole stack moves
        item.location = targetLocation;
    } else {
        // Part of the stack becomes a new entry
        item.qty = availableQty - moveQty;
        const { id: _id, uid: _uid, ...copy } = item;
        currentCharacter.inventory.push({ ...JSON.parse(JSON.stringify(copy)), qty: moveQty, weight: Number(item.weight) || 0, valueGP: item.valueGP || 0, location: targetLocation, isValuable: true });
    }

    mergeIdenticalValuables();
    closeValuableTransferModal();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    renderGemsLists, addValuableItem, initiateValuableTransfer, closeValuableTransferModal,
    handleValuableTransferModalBackdrop, setValuableTransferMax, mergeIdenticalValuables,
    executeValuableTransfer
});
