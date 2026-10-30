// js/inventory-containers.js — where coins and items are kept apart from the character: moving
// coins between purse and vault, bags of holding (with their own coins), and mounts with saddlebags.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, safeSetVal, sheetAlert, sheetConfirm } from './state.js';
import {
    BAG_OF_HOLDING_EMPTY_CN, bagOfHoldingWeight, getBagContentsWeight, getMountContentsWeight,
    MOUNT_TYPES_DB
} from './inventory-rules.js';
import { invAskClose, invWatchForm, syncInventoryUI } from './inventory.js';
import { drawingFor } from './morph.js';


export let currentTransferDirection = 'deposit'; // 'deposit' (Pouch -> Vault) | 'withdraw' (Vault -> Pouch)

// direction: 'deposit' (Pouch -> Vault, from the pouch card) or 'withdraw' (Vault -> Pouch, from the vault card).
export function openCoinTransferModal(direction = 'deposit') {
    const modal = document.getElementById('coin-transfer-modal');
    if (!modal) return;
    const err = document.getElementById('transfer-modal-error');
    if (err) err.style.display = 'none';
    setTransferDirection(direction === 'withdraw' ? 'withdraw' : 'deposit');
    updateTransferBalancePreview();
    modal.style.display = 'flex';
    invWatchForm('coin-transfer-modal');
}

export function closeCoinTransferModal() {
    const modal = document.getElementById('coin-transfer-modal');
    if (modal) modal.style.display = 'none';
}

export function handleCoinTransferModalBackdrop(event) {
    if (event.target && event.target.id === 'coin-transfer-modal') invAskClose('coin-transfer-modal', closeCoinTransferModal);
}

export function setTransferDirection(dir) {
    currentTransferDirection = dir;
    const depBtn = document.getElementById('transfer-dir-deposit');
    const witBtn = document.getElementById('transfer-dir-withdraw');
    if (dir === 'deposit') {
        if (depBtn) { depBtn.style.background = 'var(--accent-gold)'; depBtn.style.color = 'var(--on-accent)'; }
        if (witBtn) { witBtn.style.background = 'transparent'; witBtn.style.color = 'var(--text-muted)'; }
    } else {
        if (witBtn) { witBtn.style.background = 'var(--accent-gold)'; witBtn.style.color = 'var(--on-accent)'; }
        if (depBtn) { depBtn.style.background = 'transparent'; depBtn.style.color = 'var(--text-muted)'; }
    }
    updateTransferBalancePreview();
}

export function getSourceCoinsObject() {
    if (!currentCharacter) return {};
    return (currentTransferDirection === 'deposit') ? (currentCharacter.coins || {}) : (currentCharacter.vaultCoins || {});
}

export function updateTransferBalancePreview() {
    const coinType = document.getElementById('transfer-coin-select')?.value || 'gp';
    const source = getSourceCoinsObject();
    const available = Number(source[coinType]) || 0;
    const balEl = document.getElementById('transfer-source-balance');
    if (balEl) {
        balEl.innerText = `Available: ${available} ${coinType.toUpperCase()}`;
    }
}

export function setTransferAmountPreset(delta) {
    const input = document.getElementById('transfer-amount-input');
    if (!input) return;
    const current = Number(input.value) || 0;
    input.value = current + delta;
}

export function setTransferMaxAmount() {
    const coinType = document.getElementById('transfer-coin-select')?.value || 'gp';
    const source = getSourceCoinsObject();
    const available = Number(source[coinType]) || 0;
    const input = document.getElementById('transfer-amount-input');
    if (input) input.value = available;
}

export function executeCoinTransfer() {
    if (!currentCharacter) return;
    const coinType = document.getElementById('transfer-coin-select')?.value || 'gp';
    const amount = Math.floor(Number(document.getElementById('transfer-amount-input')?.value) || 0);
    const errEl = document.getElementById('transfer-modal-error');

    if (!currentCharacter.coins) currentCharacter.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!currentCharacter.vaultCoins) currentCharacter.vaultCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

    const source = (currentTransferDirection === 'deposit') ? currentCharacter.coins : currentCharacter.vaultCoins;
    const target = (currentTransferDirection === 'deposit') ? currentCharacter.vaultCoins : currentCharacter.coins;
    const currentAvailable = Number(source[coinType]) || 0;

    if (amount <= 0) {
        if (errEl) { errEl.innerText = 'Please enter an amount greater than 0.'; errEl.style.display = 'block'; }
        return;
    }

    if (amount > currentAvailable) {
        if (errEl) { errEl.innerText = `Not enough ${coinType.toUpperCase()}! You only have ${currentAvailable}.`; errEl.style.display = 'block'; }
        return;
    }

    source[coinType] = currentAvailable - amount;
    target[coinType] = (Number(target[coinType]) || 0) + amount;

    closeCoinTransferModal();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function addNewBagOfHolding() {
    if (!currentCharacter) return;
    if (!Array.isArray(currentCharacter.bagsOfHolding)) currentCharacter.bagsOfHolding = [];
    const count = currentCharacter.bagsOfHolding.length + 1;
    currentCharacter.bagsOfHolding.push({
        id: 'boh_' + Date.now(),
        name: `Bag of Holding #${count}`,
        location: 'Carried', // 'Carried' | 'Vault'
        coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }
    });
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
}

export async function removeBagOfHolding(bagId) {
    if (!currentCharacter || !Array.isArray(currentCharacter.bagsOfHolding)) return;
    const bag = currentCharacter.bagsOfHolding.find(b => b.id === bagId);
    if (!bag) return;

    const items = currentCharacter.inventory || [];
    const contentsWeight = getBagContentsWeight(bag, items);
    if (contentsWeight > 0) {
        await sheetAlert(`Empty ${bag.name} first: take out its coins and items, then remove it.`);
        return;
    }

    const isConfirmed = await sheetConfirm(`Remove ${bag.name}?`, 'Remove');
    if (!isConfirmed) return;

    currentCharacter.bagsOfHolding = currentCharacter.bagsOfHolding.filter(b => b.id !== bagId);
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
}

export function toggleBagLocation(bagId) {
    if (!currentCharacter || !Array.isArray(currentCharacter.bagsOfHolding)) return;
    const bag = currentCharacter.bagsOfHolding.find(b => b.id === bagId);
    if (!bag) return;
    bag.location = (bag.location === 'Vault') ? 'Carried' : 'Vault';
    if (typeof debouncedSave === 'function') debouncedSave();
    syncInventoryUI();
}

export function renderBagsOfHolding() {
    const container = drawingFor(document.getElementById('bags-container'));
    if (!container || !currentCharacter) return;
    container.innerHTML = '';

    const bags = currentCharacter.bagsOfHolding || [];
    const items = currentCharacter.inventory || [];

    const emptyCn = document.getElementById('boh-empty-cn');
    if (emptyCn) emptyCn.textContent = String(BAG_OF_HOLDING_EMPTY_CN);
    if (bags.length === 0) {
        container.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; grid-column: 1/-1;">No Bags of Holding owned. Click "+ Add Bag of Holding" if your character has found one.</div>';
        return;
    }

    bags.forEach(bag => {
        const contentsWeight = getBagContentsWeight(bag, items);
        const pct = Math.min(100, Math.round((contentsWeight / 10000) * 100));
        const isOverfilled = contentsWeight > 10000;
        const isCarried = bag.location !== 'Vault';
        const effectiveWeight = isCarried ? bagOfHoldingWeight(contentsWeight) : 0;

        const coins = bag.coins || {};
        let coinStrings = [];
        if (coins.pp > 0) coinStrings.push(`${coins.pp} PP`);
        if (coins.gp > 0) coinStrings.push(`${coins.gp} GP`);
        if (coins.ep > 0) coinStrings.push(`${coins.ep} EP`);
        if (coins.sp > 0) coinStrings.push(`${coins.sp} SP`);
        if (coins.cp > 0) coinStrings.push(`${coins.cp} CP`);
        const coinsDisplay = coinStrings.length > 0 ? coinStrings.join(', ') : 'No coins';

        const card = document.createElement('div');
        card.style.cssText = 'background: var(--inset); border: 1px solid var(--border-color); border-radius: 2px; padding: 12px; display: flex; flex-direction: column; gap: 8px;';
        card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <strong style="color: var(--accent-gold); font-size: 0.95rem; display: inline-flex; align-items: center; gap: 5px;">${getIcon('bag', 15)} ${escapeHtml(bag.name)}</strong>
                    <div style="font-size: 0.7rem; color: var(--text-muted);">
                        Carried Weight: <span style="color: ${isCarried ? 'var(--text-main)' : 'var(--good)'}; font-weight: bold;">${effectiveWeight} cn</span> (${isCarried ? 'on person' : 'in Vault'})
                    </div>
                </div>
                <div style="display: flex; gap: 4px; align-items: center;">
                    <button type="button" data-on-click="toggleBagLocation('${jsStr(bag.id)}')" style="background: transparent; border: 1px solid ${isCarried ? 'var(--info)' : 'var(--accent-gold)'}; color: ${isCarried ? 'var(--info)' : 'var(--accent-gold)'}; border-radius: 2px; padding: 2px 6px; font-size: 0.65rem; cursor: pointer;">
                        ${isCarried ? `${getIcon('arrowRight', 14)} Put in Vault` : `${getIcon('arrowLeft', 14)} Carry Bag`}
                    </button>
                    <button type="button" data-on-click="removeBagOfHolding('${jsStr(bag.id)}')" style="background: transparent; border: none; color: var(--danger); cursor: pointer; font-size: 0.85rem; padding: 0 4px;" title="Delete empty bag" aria-label="Delete bag">${getIcon('close', 15)}</button>
                </div>
            </div>

            <div>
                <div style="display: flex; justify-content: space-between; font-size: 0.75rem; margin-bottom: 3px;">
                    <span style="color: var(--text-muted);">Inside: <strong style="color: ${isOverfilled ? 'var(--danger)' : 'var(--text-main)'};">${contentsWeight}</strong> / 10,000 cn</span>
                    <span style="color: ${isOverfilled ? 'var(--danger)' : 'var(--text-muted)'};">${pct}%</span>
                </div>
                <div style="background: var(--shadow); border: 1px solid var(--border-color); height: 6px; border-radius: 2px; overflow: hidden;">
                    <div style="width: ${pct}%; height: 100%; background: ${isOverfilled ? 'var(--danger)' : (pct > 80 ? 'var(--warn-strong)' : 'var(--good)')};"></div>
                </div>
            </div>

            <div style="background: color-mix(in srgb, var(--text-main) 3%, transparent); border: 1px solid color-mix(in srgb, var(--text-main) 5%, transparent); border-radius: 2px; padding: 6px 8px; display: flex; justify-content: space-between; align-items: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; display: flex; align-items: center; gap: 4px;">
                    ${typeof getIcon === 'function' ? getIcon('coin', 14) : ''}
                    <span>${coinsDisplay}</span>
                </div>
                <span style="display: flex; gap: 4px; flex-shrink: 0;">
                    <button type="button" data-on-click="openMoneyWindow({ tab: 'spend', mode: 'receive', where: 'bag:${jsStr(bag.id)}' })" style="background: transparent; border: 1px solid var(--good); color: var(--good); border-radius: 2px; padding: 2px 6px; font-size: 0.65rem; cursor: pointer;" title="Put coins or gems found on the way straight into the bag">+ Add</button>
                    <button type="button" data-on-click="openMoneyWindow({ from: 'purse', to: 'bag:${jsStr(bag.id)}' })" style="background: transparent; border: 1px solid var(--accent-gold); color: var(--accent-gold); border-radius: 2px; padding: 2px 6px; font-size: 0.65rem; cursor: pointer;">Move…</button>
                </span>
            </div>
        `;
        container.appendChild(card);
    });
}

export let currentActiveBagId = null;

export let bagCoinDirection = 'in'; // 'in': Pouch -> Bag, 'out': Bag -> Pouch

export function openBagCoinModal(bagId) {
    currentActiveBagId = bagId;
    const bag = (currentCharacter.bagsOfHolding || []).find(b => b.id === bagId);
    if (!bag) return;
    const modal = document.getElementById('bag-coin-modal');
    const title = document.getElementById('bag-coin-title');
    const err = document.getElementById('bag-coin-error');
    if (err) err.style.display = 'none';
    if (title) title.innerText = `Coins: ${bag.name}`;
    setBagCoinDirection('in');
    if (modal) modal.style.display = 'flex';
    invWatchForm('bag-coin-modal');
}

export function closeBagCoinModal() {
    const modal = document.getElementById('bag-coin-modal');
    if (modal) modal.style.display = 'none';
    currentActiveBagId = null;
}

export function handleBagCoinModalBackdrop(event) {
    if (event.target && event.target.id === 'bag-coin-modal') invAskClose('bag-coin-modal', closeBagCoinModal);
}

export function setBagCoinDirection(dir) {
    bagCoinDirection = dir;
    const inBtn = document.getElementById('bag-dir-in');
    const outBtn = document.getElementById('bag-dir-out');
    if (dir === 'in') {
        if (inBtn) { inBtn.style.background = 'var(--accent-gold)'; inBtn.style.color = 'var(--on-accent)'; }
        if (outBtn) { outBtn.style.background = 'transparent'; outBtn.style.color = 'var(--text-muted)'; }
    } else {
        if (outBtn) { outBtn.style.background = 'var(--accent-gold)'; outBtn.style.color = 'var(--on-accent)'; }
        if (inBtn) { inBtn.style.background = 'transparent'; inBtn.style.color = 'var(--text-muted)'; }
    }
    updateBagCoinPreview();
}

export function updateBagCoinPreview() {
    const coinType = document.getElementById('bag-coin-select')?.value || 'gp';
    const bag = (currentCharacter.bagsOfHolding || []).find(b => b.id === currentActiveBagId);
    const availEl = document.getElementById('bag-coin-available');
    if (!bag || !availEl) return;

    const source = (bagCoinDirection === 'in') ? (currentCharacter.coins || {}) : (bag.coins || {});
    const count = Number(source[coinType]) || 0;
    availEl.innerText = `Available: ${count} ${coinType.toUpperCase()}`;
}

export function executeBagCoinTransfer() {
    const bag = (currentCharacter.bagsOfHolding || []).find(b => b.id === currentActiveBagId);
    if (!bag || !currentCharacter) return;
    if (!bag.coins) bag.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!currentCharacter.coins) currentCharacter.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

    const coinType = document.getElementById('bag-coin-select')?.value || 'gp';
    const amount = Math.floor(Number(document.getElementById('bag-coin-amount')?.value) || 0);
    const errEl = document.getElementById('bag-coin-error');
    if (amount <= 0) { if (errEl) { errEl.innerText = 'Please enter an amount greater than 0.'; errEl.style.display = 'block'; } return; }

    const source = (bagCoinDirection === 'in') ? currentCharacter.coins : bag.coins;
    const target = (bagCoinDirection === 'in') ? bag.coins : currentCharacter.coins;
    const avail = Number(source[coinType]) || 0;

    if (amount > avail) {
        if (errEl) { errEl.innerText = `Not enough ${coinType.toUpperCase()}! You only have ${avail}.`; errEl.style.display = 'block'; }
        return;
    }

    if (bagCoinDirection === 'in') {
        const currentInside = getBagContentsWeight(bag, currentCharacter.inventory || []);
        if (currentInside + amount > 10000) {
            if (errEl) { errEl.innerText = `Exceeds 10,000 cn capacity! Available room: ${10000 - currentInside} cn.`; errEl.style.display = 'block'; }
            return;
        }
    }

    source[coinType] = avail - amount;
    target[coinType] = (Number(target[coinType]) || 0) + amount;

    closeBagCoinModal();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export function renderMounts() {
    const container = drawingFor(document.getElementById('mounts-container'));
    if (!container || !currentCharacter) return;
    container.innerHTML = '';

    const mounts = currentCharacter.mounts || [];
    const items = currentCharacter.inventory || [];

    if (mounts.length === 0) {
        container.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; grid-column: 1/-1;">No mounts or transport assigned. Click "+ Add Mount / Cart" if the party bought mules or horses.</div>';
        return;
    }

    mounts.forEach(mount => {
        const typeDef = MOUNT_TYPES_DB[mount.type] || MOUNT_TYPES_DB['mule'];
        const currentWeight = getMountContentsWeight(mount, items);
        const maxWeight = mount.customMax || typeDef.max;
        const normalWeight = mount.customNormal || typeDef.normal;
        const pct = Math.min(100, Math.round((currentWeight / maxWeight) * 100));

        let statusLabel = `Normal Load (${typeDef.speedNormal})`;
        let statusColor = 'var(--good)';
        let statusBg = 'color-mix(in srgb, var(--good) 15%, transparent)';

        if (currentWeight > maxWeight) {
            statusLabel = 'Overburdened (Cannot Move)';
            statusColor = 'var(--danger)';
            statusBg = 'color-mix(in srgb, var(--danger) 15%, transparent)';
        } else if (currentWeight > normalWeight) {
            statusLabel = `Half Speed (${typeDef.speedLoaded})`;
            statusColor = 'var(--warn-strong)';
            statusBg = 'color-mix(in srgb, var(--warn-strong) 15%, transparent)';
        }

        const coins = mount.coins || {};
        let coinStrings = [];
        if (coins.pp > 0) coinStrings.push(`${coins.pp} PP`);
        if (coins.gp > 0) coinStrings.push(`${coins.gp} GP`);
        if (coins.ep > 0) coinStrings.push(`${coins.ep} EP`);
        if (coins.sp > 0) coinStrings.push(`${coins.sp} SP`);
        if (coins.cp > 0) coinStrings.push(`${coins.cp} CP`);
        const coinsDisplay = coinStrings.length > 0 ? coinStrings.join(', ') : 'Empty';

        const card = document.createElement('div');
        card.style.cssText = 'background: var(--inset); border: 1px solid var(--border-color); border-radius: 2px; padding: 12px; display: flex; flex-direction: column; gap: 8px;';
        card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    ${typeof getIcon === 'function' ? getIcon(typeDef.icon, 20) : ''}
                    <div>
                        <strong style="color: var(--accent-gold); font-size: 0.95rem;">${escapeHtml(mount.name)}</strong>
                        <div style="font-size: 0.7rem; color: var(--text-muted);">${typeDef.name}</div>
                    </div>
                </div>
                <div style="display: flex; gap: 4px; align-items: center;">
                    <div style="font-size: 0.68rem; font-weight: bold; padding: 2px 6px; border-radius: 2px; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusColor};">${statusLabel}</div>
                    <button type="button" data-on-click="removeMount('${jsStr(mount.id)}')" style="background: transparent; border: none; color: var(--danger); cursor: pointer; font-size: 0.85rem; padding: 0 4px;" title="Remove mount" aria-label="Remove mount">${getIcon('close', 15)}</button>
                </div>
            </div>

            <div>
                <div style="display: flex; justify-content: space-between; font-size: 0.75rem; margin-bottom: 3px;">
                    <span style="color: var(--text-muted);">Cargo: <strong style="color: ${statusColor};">${currentWeight}</strong> / ${maxWeight} cn</span>
                    <span style="color: var(--text-muted); font-size: 0.7rem;">Normal: ≤${normalWeight} cn</span>
                </div>
                <div style="background: var(--shadow); border: 1px solid var(--border-color); height: 6px; border-radius: 2px; overflow: hidden;">
                    <div style="width: ${pct}%; height: 100%; background: ${statusColor}; transition: width 0.3s;"></div>
                </div>
            </div>

            <div style="background: color-mix(in srgb, var(--text-main) 3%, transparent); border: 1px solid color-mix(in srgb, var(--text-main) 5%, transparent); border-radius: 2px; padding: 6px 8px; display: flex; justify-content: space-between; align-items: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; display: flex; align-items: center; gap: 4px;">
                    ${typeof getIcon === 'function' ? getIcon('coin', 14) : ''}
                    <span>${coinsDisplay}</span>
                </div>
                <span style="display: flex; gap: 4px; flex-shrink: 0;">
                    <button type="button" data-on-click="openMoneyWindow({ tab: 'spend', mode: 'receive', where: 'mount:${jsStr(mount.id)}' })" style="background: transparent; border: 1px solid var(--good); color: var(--good); border-radius: 2px; padding: 2px 6px; font-size: 0.65rem; cursor: pointer;" title="Put coins or gems straight into its packs">+ Add</button>
                    <button type="button" data-on-click="openMoneyWindow({ from: 'purse', to: 'mount:${jsStr(mount.id)}' })" style="background: transparent; border: 1px solid var(--accent-gold); color: var(--accent-gold); border-radius: 2px; padding: 2px 6px; font-size: 0.65rem; cursor: pointer;">Move…</button>
                </span>
            </div>
        `;
        container.appendChild(card);
    });
}

export function openAddMountModal() {
    const modal = document.getElementById('mount-modal');
    if (!modal) return;
    const err = document.getElementById('mount-modal-error');
    if (err) err.style.display = 'none';
    safeSetVal('mount-name-input', '');
    const sel = document.getElementById('mount-type-select');
    if (sel) {
        const keep = sel.value || 'riding_horse';
        sel.innerHTML = Object.entries(MOUNT_TYPES_DB).map(([k, m]) => `<option value="${k}">${escapeHtml(m.name)} (${m.normal.toLocaleString('en-US')} / ${m.max.toLocaleString('en-US')} cn)</option>`).join('');
        sel.value = MOUNT_TYPES_DB[keep] ? keep : 'riding_horse';
    }
    modal.style.display = 'flex';
    invWatchForm('mount-modal');
}

export function closeAddMountModal() {
    const modal = document.getElementById('mount-modal');
    if (modal) modal.style.display = 'none';
}

export function handleMountModalBackdrop(event) {
    if (event.target && event.target.id === 'mount-modal') invAskClose('mount-modal', closeAddMountModal);
}

export function saveNewMount() {
    if (!currentCharacter) return;

    const nameInput = document.getElementById('mount-name-input');
    const typeSelect = document.getElementById('mount-type-select');
    const errEl = document.getElementById('mount-modal-error');

    const name = nameInput ? nameInput.value.trim() : '';
    const type = typeSelect ? typeSelect.value : 'riding_horse';

    if (!name) {
        if (errEl) {
            errEl.innerText = 'Please enter a name for the mount or transport.';
            errEl.style.display = 'block';
        } else {
            sheetAlert('Please enter a name for the mount or transport.');
        }
        return;
    }

    if (errEl) errEl.style.display = 'none';

    if (!Array.isArray(currentCharacter.mounts)) {
        currentCharacter.mounts = [];
    }

    const newMount = {
        id: 'mount_' + Date.now(),
        name: name,
        type: type,
        coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }
    };

    currentCharacter.mounts.push(newMount);

    closeAddMountModal();
    
    try {
        syncInventoryUI();
    } catch (e) {
        console.error('Error during syncInventoryUI after adding mount:', e);
    }

    if (typeof debouncedSave === 'function') debouncedSave();
}

export async function removeMount(mountId) {
    if (!currentCharacter || !Array.isArray(currentCharacter.mounts)) return;
    const mount = currentCharacter.mounts.find(m => m.id === mountId);
    if (!mount) return;

    const items = currentCharacter.inventory || [];
    const cargoWeight = getMountContentsWeight(mount, items);
    if (cargoWeight > 0) {
        await sheetAlert(`Unload ${mount.name} first: take off all items and saddlebag coins, then remove it.`);
        return;
    }

    const isConfirmed = await sheetConfirm(`Remove ${mount.name} from party?`, 'Remove');
    if (!isConfirmed) return;

    currentCharacter.mounts = currentCharacter.mounts.filter(m => m.id !== mountId);
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

export let activeMountCoinId = null;

export let mountCoinDirection = 'in'; // 'in': Pouch -> Mount, 'out': Mount -> Pouch

export function openMountCoinModal(mountId) {
    activeMountCoinId = mountId;
    const mount = (currentCharacter.mounts || []).find(m => m.id === mountId);
    if (!mount) return;
    const modal = document.getElementById('mount-coin-modal');
    const title = document.getElementById('mount-coin-title');
    const err = document.getElementById('mount-coin-error');
    if (err) err.style.display = 'none';
    if (title) title.innerText = `Saddlebags: ${mount.name}`;
    setMountCoinDirection('in');
    if (modal) modal.style.display = 'flex';
    invWatchForm('mount-coin-modal');
}

export function closeMountCoinModal() {
    const modal = document.getElementById('mount-coin-modal');
    if (modal) modal.style.display = 'none';
    activeMountCoinId = null;
}

export function handleMountCoinModalBackdrop(event) {
    if (event.target && event.target.id === 'mount-coin-modal') invAskClose('mount-coin-modal', closeMountCoinModal);
}

export function setMountCoinDirection(dir) {
    mountCoinDirection = dir;
    const inBtn = document.getElementById('mount-dir-in');
    const outBtn = document.getElementById('mount-dir-out');
    if (dir === 'in') {
        if (inBtn) { inBtn.style.background = 'var(--accent-gold)'; inBtn.style.color = 'var(--on-accent)'; }
        if (outBtn) { outBtn.style.background = 'transparent'; outBtn.style.color = 'var(--text-muted)'; }
    } else {
        if (outBtn) { outBtn.style.background = 'var(--accent-gold)'; outBtn.style.color = 'var(--on-accent)'; }
        if (inBtn) { inBtn.style.background = 'transparent'; inBtn.style.color = 'var(--text-muted)'; }
    }
    updateMountCoinPreview();
}

export function updateMountCoinPreview() {
    const coinType = document.getElementById('mount-coin-select')?.value || 'gp';
    const mount = (currentCharacter.mounts || []).find(m => m.id === activeMountCoinId);
    const availEl = document.getElementById('mount-coin-available');
    if (!mount || !availEl) return;

    const source = (mountCoinDirection === 'in') ? (currentCharacter.coins || {}) : (mount.coins || {});
    const count = Number(source[coinType]) || 0;
    availEl.innerText = `Available: ${count} ${coinType.toUpperCase()}`;
}

export function executeMountCoinTransfer() {
    const mount = (currentCharacter.mounts || []).find(m => m.id === activeMountCoinId);
    if (!mount || !currentCharacter) return;
    if (!mount.coins) mount.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    if (!currentCharacter.coins) currentCharacter.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

    const coinType = document.getElementById('mount-coin-select')?.value || 'gp';
    const amount = Math.floor(Number(document.getElementById('mount-coin-amount')?.value) || 0);
    const errEl = document.getElementById('mount-coin-error');
    if (amount <= 0) { if (errEl) { errEl.innerText = 'Please enter an amount greater than 0.'; errEl.style.display = 'block'; } return; }

    const source = (mountCoinDirection === 'in') ? currentCharacter.coins : mount.coins;
    const target = (mountCoinDirection === 'in') ? mount.coins : currentCharacter.coins;
    const avail = Number(source[coinType]) || 0;

    if (amount > avail) {
        if (errEl) { errEl.innerText = `Not enough ${coinType.toUpperCase()}! You only have ${avail}.`; errEl.style.display = 'block'; }
        return;
    }

    source[coinType] = avail - amount;
    target[coinType] = (Number(target[coinType]) || 0) + amount;

    closeMountCoinModal();
    syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    openCoinTransferModal, closeCoinTransferModal, handleCoinTransferModalBackdrop,
    setTransferDirection, getSourceCoinsObject, updateTransferBalancePreview, setTransferAmountPreset,
    setTransferMaxAmount, executeCoinTransfer, addNewBagOfHolding, removeBagOfHolding,
    toggleBagLocation, renderBagsOfHolding, openBagCoinModal, closeBagCoinModal,
    handleBagCoinModalBackdrop, setBagCoinDirection, updateBagCoinPreview, executeBagCoinTransfer,
    renderMounts, openAddMountModal, closeAddMountModal, handleMountModalBackdrop, saveNewMount,
    removeMount, openMountCoinModal, closeMountCoinModal, handleMountCoinModalBackdrop,
    setMountCoinDirection, updateMountCoinPreview, executeMountCoinTransfer
});
