import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    debouncedSave, escapeHtml, getCreatureStage, getPrimeRequisiteBonus, getXpBonusClass, getXpTableFor,
    jsStr, okToDiscard, refreshOrnaments, registerModalCloser, renderXpBar, resetFormEdits, safeSetVal,
    watchFormEdits
} from './state.js';
import { mergeIdenticalValuables } from './inventory-valuables.js';
import { syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { patchHtml } from './morph.js';

export function addLootItemRow(qty = 1, value = '', name = '') {
    const container = document.getElementById('loot-items-container');
    if (!container) return;

    const rowId = 'loot-row-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4);
    const row = document.createElement('div');
    row.id = rowId;
    row.className = 'loot-item-row';
    row.style.cssText = 'display: grid; grid-template-columns: 50px 1fr 80px 28px; gap: 6px; align-items: center;';
    
    row.innerHTML = `
        <input type="number" class="stat-input loot-item-qty" value="${escapeHtml(qty)}" min="1" placeholder="Qty" style="border: 1px solid var(--border-color); padding: 4px; border-radius: 2px; text-align: center;" title="Quantity" aria-label="Quantity">
        <input type="text" class="stat-input loot-item-desc" value="${escapeHtml(name)}" placeholder="Item (e.g. Ruby, Crown)" style="border: 1px solid var(--border-color); padding: 4px 6px; border-radius: 2px; text-align: left;" title="Description" aria-label="Gem or art object">
        <input type="number" class="stat-input loot-item-val" value="${escapeHtml(value)}" min="0" placeholder="GP each" style="border: 1px solid var(--border-color); padding: 4px 6px; border-radius: 2px; text-align: right;" title="Value per item in GP" aria-label="Value per item in GP">
        <button type="button" class="icon-btn danger" data-on-click="removeLootItemRow('${jsStr(rowId)}')" title="Remove this item" aria-label="Remove this item">${getIcon('close', 15)}</button>
    `;

    row.querySelectorAll('input').forEach(input => {
        input.addEventListener('input', calculateLootTotal);
    });

    container.appendChild(row);
    calculateLootTotal();
}

export function removeLootItemRow(rowId) {
    const row = document.getElementById(rowId);
    if (row) {
        row.remove();
        calculateLootTotal();
    }
}

// The places a share can go into: purse, vault, bags of holding, mounts and vehicles.
export function lootPlaces() {
    const ch = currentCharacter || /** @type {Character} */ ({});
    return [['purse', 'Purse (carried)'], ['vault', 'Vault'], ['none', 'Nowhere: already added (XP only)'],
        ...(ch.bagsOfHolding || []).map(b => [`bag:${b.id}`, `${b.name || 'Bag of holding'}${b.location === 'Vault' ? ' (in the vault)' : ''}`]),
        ...(ch.mounts || []).map(m => [`mount:${m.id}`, `On ${m.name || 'the mount'}`])];
}
export function fillLootPlaces() {
    const sel = document.getElementById('loot-place'); if (!sel) return;
    const keep = sel.value || window.__lootPlace || 'purse';
    const places = lootPlaces();
    patchHtml(sel, places.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join(''));
    sel.value = places.some(p => p[0] === keep) ? keep : 'purse';
}
// Which experience card the calculator fills: the class ('main') or the sub-class ('sub').
let lootFor = 'main';
// The coins object and the inventory location for a place id.
export function lootTarget(id) {
    const ch = currentCharacter;
    const blank = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
    if (id && id.startsWith('bag:')) { const b = (ch.bagsOfHolding || []).find(x => x.id === id.slice(4)); if (b) { if (!b.coins) b.coins = blank(); return { coins: b.coins, location: b.id, label: b.name || 'the bag of holding' }; } }
    if (id && id.startsWith('mount:')) { const m = (ch.mounts || []).find(x => x.id === id.slice(6)); if (m) { if (!m.coins) m.coins = blank(); return { coins: m.coins, location: m.id, label: m.name || 'the mount' }; } }
    if (id === 'vault') { if (!ch.vaultCoins) ch.vaultCoins = blank(); return { coins: ch.vaultCoins, location: 'Vault', label: 'the vault' }; }
    if (!ch.coins) ch.coins = blank();
    return { coins: ch.coins, location: 'Pouch', label: 'the purse' };
}

export function openLootModal(forWhich = 'main') {
    lootFor = forWhich === 'sub' && currentCharacter?.subClass ? 'sub' : 'main';
    fillLootPlaces();
    // For the sub-class the same treasure has usually gone through the class calculator already,
    // so its coins are not added a second time unless a place is chosen.
    const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('loot-place'));
    if (sel) sel.value = lootFor === 'sub' ? 'none' : (sel.value === 'none' ? (window.__lootPlace && window.__lootPlace !== 'none' ? window.__lootPlace : 'purse') : sel.value);
    if (sel && !sel.value) sel.value = 'purse';
    const forEl = document.getElementById('loot-for');
    if (forEl) forEl.textContent = lootFor === 'sub' ? ` For the sub-class experience (${currentCharacter.subClass}).` : '';
    const container = document.getElementById('loot-items-container');
    if (container && container.children.length === 0) {
        addLootItemRow(1, '', '');
    }
    const modal = document.getElementById('loot-calc-modal');
    modal.style.display = 'flex';
    if (typeof resetFormEdits === 'function') resetFormEdits(modal);
    calculateLootTotal();
    setTimeout(() => document.getElementById('loot-cp')?.focus(), 30);
}

export function closeLootModal() {
    document.getElementById('loot-calc-modal').style.display = 'none';
}

// Esc or a click outside: ask before throwing away what was typed, then clear the calculator.
export async function dismissLootModal() {
    const modal = document.getElementById('loot-calc-modal');
    if (!modal) return;
    if (modal.__edited) {
        if (typeof okToDiscard === 'function' && !(await okToDiscard(modal))) return;
        resetLootCalculator();
    }
    closeLootModal();
}
(function setupLootWindow() {
    const modal = document.getElementById('loot-calc-modal');
    if (!modal) return;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Treasure and coin calculator');
    if (typeof watchFormEdits === 'function') watchFormEdits(modal);
    modal.addEventListener('click', e => { if (e.target === modal) dismissLootModal(); });
    if (typeof registerModalCloser === 'function') registerModalCloser('loot-calc-modal', dismissLootModal);
})();

export function calculateLootTotal() {
    const cp = Number(document.getElementById('loot-cp').value) || 0;
    const sp = Number(document.getElementById('loot-sp').value) || 0;
    const ep = Number(document.getElementById('loot-ep').value) || 0;
    const gp = Number(document.getElementById('loot-gp').value) || 0;
    const pp = Number(document.getElementById('loot-pp').value) || 0;
    const pcs = Math.max(1, Number(document.getElementById('loot-party-pcs').value) || 1);

    const totalCoinsGP = Math.floor((cp / 100) + (sp / 10) + (ep / 2) + gp + (pp * 5));
    const coinShareGP = Math.floor(totalCoinsGP / pcs);
    const remainderGP = totalCoinsGP - (coinShareGP * pcs);

    let personalItemsGP = 0;
    document.querySelectorAll('.loot-item-row').forEach(row => {
        const qty = Number(row.querySelector('.loot-item-qty').value) || 0;
        const val = Number(row.querySelector('.loot-item-val').value) || 0;
        personalItemsGP += (qty * val);
    });

    const myTotalGP = coinShareGP + personalItemsGP;

    const shareDisplay = document.getElementById('loot-calc-coin-share');
    const remainderDisplay = document.getElementById('loot-calc-remainder');
    const totalDisplay = document.getElementById('loot-calc-total');

    if (shareDisplay) shareDisplay.innerText = `${coinShareGP} GP`;
    if (remainderDisplay) remainderDisplay.innerText = `${remainderGP} GP`;
    if (totalDisplay) totalDisplay.innerText = `${myTotalGP} GP`;

    return { totalCoinsGP, coinShareGP, remainderGP, myTotalGP, pcs };
}

export function applyLootCalculation() {
    const { myTotalGP, pcs } = calculateLootTotal();
    const treasureInput = /** @type {HTMLInputElement|null} */ (document.getElementById(lootFor === 'sub' ? 'sub-calc-xp-treasure' : 'calc-xp-treasure'));
    if (treasureInput) {
        treasureInput.value = String(myTotalGP);
    }

    // The character's share of the coins goes into the chosen place
    if (currentCharacter) {
        const placeId = document.getElementById('loot-place')?.value || 'purse';
        if (placeId !== 'none') window.__lootPlace = placeId;
    }
    if (currentCharacter && (document.getElementById('loot-place')?.value || 'purse') !== 'none') {
        const placeId = document.getElementById('loot-place')?.value || 'purse';
        const target = lootTarget(placeId);
        const cp = Number(document.getElementById('loot-cp')?.value) || 0;
        const sp = Number(document.getElementById('loot-sp')?.value) || 0;
        const ep = Number(document.getElementById('loot-ep')?.value) || 0;
        const gp = Number(document.getElementById('loot-gp')?.value) || 0;
        const pp = Number(document.getElementById('loot-pp')?.value) || 0;
        const shareCount = pcs || 1;

        target.coins.cp = (Number(target.coins.cp) || 0) + Math.floor(cp / shareCount);
        target.coins.sp = (Number(target.coins.sp) || 0) + Math.floor(sp / shareCount);
        target.coins.ep = (Number(target.coins.ep) || 0) + Math.floor(ep / shareCount);
        target.coins.gp = (Number(target.coins.gp) || 0) + Math.floor(gp / shareCount);
        target.coins.pp = (Number(target.coins.pp) || 0) + Math.floor(pp / shareCount);

        // Gems and jewellery the character keeps are added to the inventory
        if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
        document.querySelectorAll('.loot-item-row').forEach(row => {
            const qty = Number(row.querySelector('.loot-item-qty')?.value) || 1;
            const typed = row.querySelector('.loot-item-desc')?.value.trim() || '';
            const val = Number(row.querySelector('.loot-item-val')?.value) || 0;
            const desc = typed || 'Gem';

            // Skip blank rows (no name and no value) instead of adding a 0 gp "Gem".
            if (val > 0 || typed) {
                currentCharacter.inventory.push({
                    name: desc,
                    qty: qty,
                    weight: 1, // a gem weighs 1 cn in BECMI
                    valueGP: val,
                    location: target.location,
                    isValuable: true
                });
            }
        });

        if (typeof mergeIdenticalValuables === 'function') mergeIdenticalValuables();
        if (typeof syncInventoryUI === 'function') syncInventoryUI();
        if (typeof debouncedSave === 'function') debouncedSave();

        // Record the share in the adventure log.
        const coinTxt = /** @type {[string, number][]} */ ([['pp', pp], ['gp', gp], ['ep', ep], ['sp', sp], ['cp', cp]])
            .map(([k, v]) => /** @type {[string, number]} */ ([k, Math.floor(v / shareCount)])).filter(([, v]) => v > 0).map(([k, v]) => `${v.toLocaleString('en-US')} ${k}`);
        const gems = [...document.querySelectorAll('.loot-item-row')].map(row => {
            const qty = Number(row.querySelector('.loot-item-qty')?.value) || 1;
            const typed = row.querySelector('.loot-item-desc')?.value.trim() || '';
            const val = Number(row.querySelector('.loot-item-val')?.value) || 0;
            return (val > 0 || typed) ? `${qty > 1 ? qty + '× ' : ''}${typed || 'Gem'}${val ? ` (${val.toLocaleString('en-US')} gp)` : ''}` : '';
        }).filter(Boolean);
        if (coinTxt.length || gems.length) {
            const party = shareCount > 1 ? ` (share of ${shareCount})` : '';
            addChronicleEntry('treasure', `Treasure${party}${placeId !== 'purse' ? `, put in ${target.label}` : ''}: ${[coinTxt.join(', '), gems.join(', ')].filter(Boolean).join('; ')}. Worth ${Number(myTotalGP).toLocaleString('en-US')} gp in all.`,
                { coins: Object.fromEntries(coinTxt.map(t => t.split(' ').reverse())), gems, shareOf: shareCount, totalGP: myTotalGP });
        }
    }

    resetLootCalculator();   // applying the same haul twice must not add it twice
    if (lootFor === 'sub') updateSubXPPreview(); else updateXPPreview();
    closeLootModal();
}

export function resetLootCalculator() {
    ['loot-cp', 'loot-sp', 'loot-ep', 'loot-gp', 'loot-pp'].forEach(id => safeSetVal(id, ''));
    const container = document.getElementById('loot-items-container');
    if (container) container.innerHTML = '';
    calculateLootTotal();
}

export function updateXPPreview() {
    if (!currentCharacter) return;
    const monster = Number(document.getElementById('calc-xp-monster').value) || 0;
    const treasure = Number(document.getElementById('calc-xp-treasure').value) || 0;
    const baseXP = monster + treasure;
    
    if (baseXP <= 0) {
        document.getElementById('xp-preview').innerText = "";
        return;
    }

    const primeBonus = getPrimeRequisiteBonus(getXpBonusClass(currentCharacter), currentCharacter.abilities);
    const mapBonus = document.getElementById('bonus-map').checked ? 5 : 0;
    const marriedBonus = document.getElementById('bonus-married').checked ? 5 : 0;
    const totalBonusPct = primeBonus + mapBonus + marriedBonus;

    const finalXP = Math.floor(baseXP + (baseXP * (totalBonusPct / 100)));
    document.getElementById('xp-preview').innerText = `Preview: +${baseXP} Base, ${formatPercent(totalBonusPct)} Bonus = +${finalXP} XP Total`;
}

export function updateXPDisplay() {
    if (!currentCharacter) {
        document.getElementById('prime-bonus-display').innerText = `+0%`;
        renderXpBar('', 1, 0, null);
        return;
    }

    const primeBonus = getPrimeRequisiteBonus(getXpBonusClass(currentCharacter), currentCharacter.abilities);
    document.getElementById('prime-bonus-display').innerText = formatPercent(primeBonus);

    const table = getXpTableFor(currentCharacter);
    const xp = Number(currentCharacter.experiencePoints) || 0;
    const stage = getCreatureStage(currentCharacter);
    let stageInfo = null;
    if (stage) {
        // Bar from this stage to the next stage, or to 1st level.
        const stages = ClassesDatabase[currentCharacter.characterClass].preStages;
        const next = stages.find(s => s.xp > stage.xp);
        stageInfo = { fromLabel: stage.name, from: stage.xp, toLabel: next ? next.name : 'Level I', to: next ? next.xp : table[1] };
    }
    renderXpBar('', currentCharacter.level, xp, table, stageInfo);
    if (typeof refreshOrnaments === 'function') refreshOrnaments();
}

export function updateSubClassDisplay() {
    const subCard = document.getElementById('subclass-xp-card');
    const subLvlGroup = document.getElementById('subclass-level-group');
    const arcaneStartGroup = document.getElementById('arcane-start-group');
    const badge = document.getElementById('subclass-name-badge');
    const primeDisplay = document.getElementById('sub-prime-bonus-display');

    if (!subCard || !subLvlGroup || !arcaneStartGroup) return;

    if (!currentCharacter || !currentCharacter.subClass) {
        subCard.style.display = 'none';
        subLvlGroup.style.display = 'none';
        arcaneStartGroup.style.display = 'none';
        return;
    }

    // Sub-classes that keep their own separate level and XP bar (Shadow Shaman).
    const independentSubclasses = Object.values(ClassesDatabase).filter(c => c.ownXpTrack).map(c => c.name);
    const isArcaneWarrior = currentCharacter.subClass === 'Arcane Warrior';

    if (independentSubclasses.includes(currentCharacter.subClass)) {
        subCard.style.display = 'grid';
        subLvlGroup.style.display = 'flex';
        arcaneStartGroup.style.display = 'none';

        if (badge) badge.innerText = currentCharacter.subClass;

        const subPrimeBonus = getPrimeRequisiteBonus(currentCharacter.subClass, currentCharacter.abilities);
        if (primeDisplay) primeDisplay.innerText = formatPercent(subPrimeBonus);

        const subClassInfo = ClassesDatabase[currentCharacter.subClass];
        const subLvl = currentCharacter.subClassLevel || 1;
        const subXP = currentCharacter.subClassXP || 0;

        renderXpBar('sub-', subLvl, subXP, subClassInfo ? subClassInfo.xpTable : null);
    } else if (isArcaneWarrior) {
        subCard.style.display = 'none';
        subLvlGroup.style.display = 'none';
        arcaneStartGroup.style.display = 'flex';
        const start=document.getElementById('char-arcane-start');
        start.min='9';
        start.max=String(Math.min(36,Number(currentCharacter.level)));
        start.setAttribute('aria-label','Fighter level at start of Arcane Warrior pact');
    } else {
        subCard.style.display = 'none';
        subLvlGroup.style.display = 'none';
        arcaneStartGroup.style.display = 'none';
    }
}

export function updateSubXPPreview() {
    if (!currentCharacter || !currentCharacter.subClass) return;
    const monsterInput = document.getElementById('sub-calc-xp-monster');
    const treasureInput = document.getElementById('sub-calc-xp-treasure');
    const previewDisplay = document.getElementById('sub-xp-preview');
    const mapBox = document.getElementById('sub-bonus-map');
    const marriedBox = document.getElementById('sub-bonus-married');

    if (!previewDisplay) return;

    const monster = (monsterInput && monsterInput.value) ? Number(monsterInput.value) : 0;
    const treasure = (treasureInput && treasureInput.value) ? Number(treasureInput.value) : 0;
    const baseXP = monster + treasure;
    
    if (baseXP <= 0) {
        previewDisplay.innerText = "";
        return;
    }

    const primeBonus = getPrimeRequisiteBonus(currentCharacter.subClass, currentCharacter.abilities);
    const mapBonus = (mapBox && mapBox.checked) ? 5 : 0;
    const marriedBonus = (marriedBox && marriedBox.checked) ? 5 : 0;
    const totalBonusPct = primeBonus + mapBonus + marriedBonus;

    const finalXP = Math.floor(baseXP + (baseXP * (totalBonusPct / 100)));
    previewDisplay.innerText = `Preview: +${baseXP} Base, ${formatPercent(totalBonusPct)} Bonus = +${finalXP} XP Total`;
}

// The calculator's fields
['loot-cp', 'loot-sp', 'loot-ep', 'loot-gp', 'loot-pp', 'loot-party-pcs'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', calculateLootTotal);
});
['calc-xp-monster', 'calc-xp-treasure'].forEach(id => { 
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateXPPreview); 
});
['bonus-map', 'bonus-married'].forEach(id => { 
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', updateXPPreview); 
});
['sub-calc-xp-monster', 'sub-calc-xp-treasure'].forEach(id => { 
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateSubXPPreview); 
});
['sub-bonus-map', 'sub-bonus-married'].forEach(id => { 
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', updateSubXPPreview); 
});
// The Married / Map Maker boxes belong to the character on screen.
[['bonus-map', 'map'], ['bonus-married', 'married'], ['sub-bonus-map', 'subMap'], ['sub-bonus-married', 'subMarried']].forEach(([id, k]) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => {
        if (!currentCharacter) return;
        if (!currentCharacter.xpBonuses || typeof currentCharacter.xpBonuses !== 'object') currentCharacter.xpBonuses = {};
        currentCharacter.xpBonuses[k] = el.checked;
        if (typeof debouncedSave === 'function') debouncedSave();
    });
});


export async function copyLootSummary() {
    const cp = Number(document.getElementById('loot-cp')?.value) || 0;
    const sp = Number(document.getElementById('loot-sp')?.value) || 0;
    const ep = Number(document.getElementById('loot-ep')?.value) || 0;
    const gp = Number(document.getElementById('loot-gp')?.value) || 0;
    const pp = Number(document.getElementById('loot-pp')?.value) || 0;
    const pcs = Math.max(1, Number(document.getElementById('loot-party-pcs')?.value) || 1);

    const coinTotalGP = Math.floor((cp / 100) + (sp / 10) + (ep / 2) + gp + (pp * 5));
    const shareGP = Math.floor(coinTotalGP / pcs);
    const remainderGP = coinTotalGP % pcs;

    // Gems and art objects
    let itemsList = [];
    document.querySelectorAll('.loot-item-row').forEach(row => {
        const qty = Number(row.querySelector('.loot-item-qty')?.value) || 1;
        const desc = row.querySelector('.loot-item-desc')?.value.trim() || 'Valuable';
        const val = Number(row.querySelector('.loot-item-val')?.value) || 0;
        if (val > 0 || desc !== 'Valuable') {
            itemsList.push(`• ${qty > 1 ? `x${qty} ` : ''}${desc} (${val} GP each)`);
        }
    });

    let lines = [
        "=== PARTY TREASURE SUMMARY ===",
        `Total Party Coins: ${coinTotalGP.toLocaleString()} GP value`,
        `Party Size: ${pcs} adventurer(s)`,
        `Each PC Coin Share: ${shareGP.toLocaleString()} GP`,
        remainderGP > 0 ? `Unsplit Coin Remainder: ${remainderGP} GP` : null,
        itemsList.length > 0 ? `\n--- Gems & Art Objects ---\n${itemsList.join('\n')}` : null,
        "=============================="
    ].filter(Boolean);

    const textToCopy = lines.join('\n');

    // Copy to the clipboard (Clipboard API, or a hidden text box where that is not available)
    let copied = false;
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(textToCopy);
            copied = true;
        }
    } catch (e) {
        console.warn('Navigator clipboard write failed, attempting fallback...', e);
    }

    if (!copied) {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try {
            copied = document.execCommand('copy');
        } catch (err) {
            console.error('Fallback execCommand copy failed:', err);
        }
        document.body.removeChild(ta);
    }

    // Show on the button that it worked (a green tick)
    const btn = document.getElementById('loot-copy-btn');
    if (btn) {
        const originalHTML = btn.innerHTML;
        btn.innerHTML = `<span style="color: var(--good);">${getIcon('check', 13)} Copied</span>`;
        btn.style.borderColor = 'var(--good)';
        setTimeout(() => {
            btn.innerHTML = originalHTML;
            btn.style.borderColor = '';
        }, 2000);
    }
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    addLootItemRow, removeLootItemRow, lootPlaces, fillLootPlaces, lootTarget, openLootModal,
    closeLootModal, dismissLootModal, calculateLootTotal, applyLootCalculation, resetLootCalculator,
    updateXPPreview, updateXPDisplay, updateSubClassDisplay, updateSubXPPreview, copyLootSummary
});
