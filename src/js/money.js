// js/money.js — one window for all money: move coins between any two places (purse, vault,
// bags of holding, mounts and vehicles, the party treasury), change coins, and spend or receive.
// Values: 1 pp = 5 gp, 1 gp = 2 ep = 10 sp = 100 cp (Rules Cyclopedia). Each coin weighs 1 cn.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, registerModalCloser, sheetAlert, sheetToast } from './state.js';
import {
    getBagContentsWeight, getMountContentsWeight, invIsWithCharacter, MOUNT_TYPES_DB
} from './inventory-rules.js';
import { mergeIdenticalValuables } from './inventory-valuables.js';
import { inventoryLocationName, syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { activeParty, partyData, partyLog, saveParties, setPartyData } from './party.js';
import { spendCoins } from './holdings.js';
import { patchHtml } from './morph.js';


export const MONEY_KEYS = ['pp', 'gp', 'ep', 'sp', 'cp'];
export const MONEY_CP = { pp: 500, gp: 100, ep: 50, sp: 10, cp: 1 };
export const MONEY_NAMES = { pp: 'Platinum', gp: 'Gold', ep: 'Electrum', sp: 'Silver', cp: 'Copper' };
export const BAG_HOLDS_CN = 10000;

export let moneyState = null;      // { tab, from, to, amounts:{}, where, mode, ... }
export let moneyParty = null;      // the active party, when this character is one of its members

export function moneyBlank() { return { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }; }
export function moneyCp(c) { return MONEY_KEYS.reduce((s, k) => s + (Number(c?.[k]) || 0) * MONEY_CP[k], 0); }
export function moneyCount(c) { return MONEY_KEYS.reduce((s, k) => s + (Number(c?.[k]) || 0), 0); }
export function moneyGpText(cp) {
    const gp = cp / 100;
    return `${gp.toLocaleString('en-US', { maximumFractionDigits: 2 })} gp`;
}
export function moneyCoinsText(c) {
    const parts = MONEY_KEYS.filter(k => Number(c?.[k])).map(k => `${Number(c[k]).toLocaleString('en-US')} ${k}`);
    return parts.length ? parts.join(', ') : 'no coins';
}

// Every place that can hold coins. Each has an id, a label, a note and its coins object.
export function moneyPlaces() {
    const ch = currentCharacter;
    if (!ch) return [];
    if (!ch.coins) ch.coins = moneyBlank();
    if (!ch.vaultCoins) ch.vaultCoins = moneyBlank();
    const out = [
        { id: 'purse', label: 'Purse', note: 'carried: each coin weighs 1 cn', coins: ch.coins },
        { id: 'vault', label: 'Vault', note: 'kept at home, weighs nothing', coins: ch.vaultCoins },
    ];
    (ch.bagsOfHolding || []).forEach(b => {
        if (!b.coins) b.coins = moneyBlank();
        out.push({ id: `bag:${b.id}`, label: b.name || 'Bag of holding', note: b.location === 'Vault' ? 'bag of holding, in the vault' : 'bag of holding, carried', coins: b.coins, bag: b });
    });
    (ch.mounts || []).forEach(m => {
        if (!m.coins) m.coins = moneyBlank();
        out.push({ id: `mount:${m.id}`, label: m.name || 'Mount', note: 'carried by the animal or vehicle', coins: m.coins, mount: m });
    });
    if (moneyParty) {
        if (!moneyParty.treasury) moneyParty.treasury = moneyBlank();
        out.push({ id: 'party', label: `${moneyParty.name || 'Party'} treasury`, note: 'shared with the party', coins: moneyParty.treasury, party: true });
    }
    return out;
}
export function moneyPlace(id) { return moneyPlaces().find(p => p.id === id) || null; }

// ---- Gems and valuables (inventory items marked valuable) -------------------------------
// The purse stands for everything carried that is not in a bag or on a mount; the vault for
// everything kept away (vault, homes); a bag or mount for what is inside it. The party treasury holds coins only.
export function moneyIsValuable(i) { return Boolean(i && (i.isValuable || Number(i.valueGP) > 0)); }
export function moneyGemsAt(place) {
    const ch = currentCharacter; if (!ch || !place || place.party) return [];
    const containers = new Set([...(ch.bagsOfHolding || []).map(b => b.id), ...(ch.mounts || []).map(m => m.id)]);
    const withYou = i => typeof invIsWithCharacter === 'function' ? invIsWithCharacter(i) : (i.location || 'Pouch') !== 'Vault';
    const test = place.bag ? i => i.location === place.bag.id
        : place.mount ? i => i.location === place.mount.id
        : place.id === 'purse' ? i => !containers.has(i.location) && withYou(i)
        : i => !containers.has(i.location) && !withYou(i);
    return (ch.inventory || []).map((item, idx) => ({ item, idx })).filter(x => moneyIsValuable(x.item) && test(x.item));
}
export function moneyGemDest(place) {
    return place.bag ? place.bag.id : place.mount ? place.mount.id : place.id === 'purse' ? 'Pouch' : 'Vault';
}
export function moneyGemQty(i) { return Math.max(1, Number(i.qty) || 1); }
export function moneyGemsValue(list) { return list.reduce((s, x) => s + (Number(x.item.valueGP) || 0) * moneyGemQty(x.item), 0); }

// A bag of holding holds 10,000 cn of coins and items together; a mount up to twice its normal load.
export function moneyRoomWarning(place, addCoins) {
    if (!place || !addCoins) return '';
    const items = currentCharacter?.inventory || [];
    if (place.bag) {
        const inside = typeof getBagContentsWeight === 'function' ? getBagContentsWeight(place.bag, items)
            : moneyCount(place.coins) + items.filter(i => i.location === place.bag.id).reduce((s, i) => s + (Number(i.weight) || 0) * (Number(i.qty) || 1), 0);
        const capacity = place.bag.capacity || BAG_HOLDS_CN;
        if (inside + addCoins > capacity) return `${place.label} would hold ${(inside + addCoins).toLocaleString('en-US')} cn, more than its ${capacity.toLocaleString('en-US')} cn.`;
    }
    if (place.mount && typeof getMountContentsWeight === 'function' && typeof MOUNT_TYPES_DB !== 'undefined') {
        const t = MOUNT_TYPES_DB[place.mount.type];
        const load = getMountContentsWeight(place.mount, items) + addCoins;
        if (t && t.max && load > t.max) return `${place.label} would carry ${load.toLocaleString('en-US')} cn, more than it can (${t.max.toLocaleString('en-US')} cn).`;
        if (t && t.normal && load > t.normal) return `${place.label} would carry ${load.toLocaleString('en-US')} cn and move at half speed (normal load ${t.normal.toLocaleString('en-US')} cn).`;
    }
    return '';
}

// ---- Opening -------------------------------------------------------------------------
export async function moneyLoadParty() {
    moneyParty = null;
    try {
        if (typeof partyData === 'undefined' || !currentFileName) return;
        if (!partyData.parties.length && window.api?.getParties) {
            const d = await window.api.getParties();
            if (d && Array.isArray(d.parties)) setPartyData(d);
        }
        const p = typeof activeParty === 'function' ? activeParty() : null;
        if (p && Array.isArray(p.members) && p.members.includes(currentFileName)) moneyParty = p;
    } catch (e) { console.error(e); }
}
// opts: { tab: 'move'|'change'|'spend', from, to, where }
export async function openMoneyWindow(opts = {}) {
    if (!currentCharacter) { if (typeof sheetAlert === 'function') sheetAlert('Open or create a character first.'); return; }
    await moneyLoadParty();
    const ids = moneyPlaces().map(p => p.id);
    const pick = (id, fallback) => ids.includes(id) ? id : fallback;
    const from = pick(opts.from, 'purse');
    let to = pick(opts.to, from === 'vault' ? 'purse' : 'vault');
    if (to === from) to = ids.find(x => x !== from) || from;
    moneyState = { tab: opts.tab || 'move', from, to, amounts: moneyBlank(), sum: '', where: pick(opts.where, from), mode: opts.mode || 'spend',
        spendGp: '', receive: moneyBlank(), why: '', changeFrom: 'cp', changeTo: 'gp', changeAmount: '', fee: 0, error: '', gems: {}, found: [] };
    // A gem's own Move button: start with that gem chosen, from where it is.
    if (Number.isInteger(opts.gem)) {
        const item = currentCharacter.inventory?.[opts.gem];
        const home = item ? moneyPlaces().find(p => moneyGemsAt(p).some(x => x.idx === opts.gem)) : null;
        if (home) {
            moneyState.from = home.id;
            if (moneyState.to === home.id) moneyState.to = home.id === 'purse' ? 'vault' : 'purse';
            moneyState.gems[opts.gem] = moneyGemQty(item);
        }
    }
    let m = document.getElementById('money-modal');
    if (!m) {
        m = document.createElement('div');
        m.id = 'money-modal';
        m.className = 'notes-form-wrap';
        m.addEventListener('click', e => { if (e.target === m) closeMoneyWindow(); });
        document.body.appendChild(m);
    }
    m.style.display = 'flex';
    renderMoneyWindow();
}
export function closeMoneyWindow() {
    const m = document.getElementById('money-modal');
    if (m) m.style.display = 'none';
    moneyState = null;
}
if (typeof registerModalCloser === 'function') registerModalCloser('money-modal', closeMoneyWindow);

// ---- Drawing -------------------------------------------------------------------------
export function moneyPlaceOptions(selected, exclude) {
    return moneyPlaces().map(p => `<option value="${escapeHtml(p.id)}" ${p.id === selected ? 'selected' : ''} ${p.id === exclude ? 'disabled' : ''}>${escapeHtml(p.label)} (${escapeHtml(moneyGpText(moneyCp(p.coins)))})</option>`).join('');
}
export function renderMoneyWindow() {
    const m = document.getElementById('money-modal');
    if (!m || !moneyState) return;
    const s = moneyState;
    const tabs = [['move', 'Move'], ['change', 'Change coins'], ['spend', 'Spend / receive']];
    const body = s.tab === 'change' ? moneyChangeHtml() : s.tab === 'spend' ? moneySpendHtml() : moneyMoveHtml();
    patchHtml(m, `<div class="card money-card" role="dialog" aria-modal="true" aria-labelledby="money-title" data-on-click="event.stopPropagation();">
        <div class="panel-head"><h2 id="money-title">Money</h2>
            <button type="button" class="icon-btn" data-on-click="closeMoneyWindow()" aria-label="Close">${getIcon('close', 15)}</button></div>
        <div class="money-tabs" role="tablist">${tabs.map(([id, label]) => `<button type="button" role="tab" aria-selected="${s.tab === id}" class="money-tab${s.tab === id ? ' active' : ''}" data-on-click="setMoneyTab('${jsStr(id)}')">${label}</button>`).join('')}</div>
        ${moneyOverviewHtml()}
        <div class="money-body">${body}</div>
        ${s.error ? `<div class="money-error">${escapeHtml(s.error)}</div>` : ''}
    </div>`);
}
// Every place at a glance; click one to use it.
export function moneyOverviewHtml() {
    const s = moneyState;
    const active = s.tab === 'move' ? [s.from, s.to] : [s.where];
    return `<div class="money-places">${moneyPlaces().map(p => {
        const role = s.tab === 'move' ? (p.id === s.from ? 'from' : p.id === s.to ? 'to' : '') : (p.id === s.where ? 'here' : '');
        return `<button type="button" class="money-place${active.includes(p.id) ? ' active' : ''}" data-on-click="moneyPickPlace('${jsStr(p.id)}')" title="${escapeHtml(p.note)}">
            <span class="money-place-name">${escapeHtml(p.label)}${role ? ` <span class="money-role">${role}</span>` : ''}</span>
            <span class="money-place-sum">${escapeHtml(moneyGpText(moneyCp(p.coins)))}</span>
            <span class="money-place-coins">${escapeHtml(moneyCoinsText(p.coins))}</span>
            ${(() => { const g = moneyGemsAt(p); const n = g.reduce((s, x) => s + moneyGemQty(x.item), 0); return n ? `<span class="money-place-coins">${n} gem${n === 1 ? '' : 's'} / valuable${n === 1 ? '' : 's'} (${moneyGemsValue(g).toLocaleString('en-US')} gp)</span>` : ''; })()}
        </button>`;
    }).join('')}</div>`;
}
export function moneyMoveHtml() {
    const s = moneyState;
    const from = moneyPlace(s.from), to = moneyPlace(s.to);
    if (!from || !to) return '<div class="ledger-note">Choose where the coins come from and where they go.</div>';
    const rows = MONEY_KEYS.map(k => {
        const has = Number(from.coins[k]) || 0;
        const want = Number(s.amounts[k]) || 0;
        return `<div class="money-row${want > has ? ' over' : ''}">
            <span class="money-coin">${MONEY_NAMES[k]} <span class="eyebrow">${k}</span></span>
            <span class="money-has">${has.toLocaleString('en-US')}</span>
            <input type="number" min="0" max="${has}" class="stat-input money-input" value="${want || ''}" placeholder="0" aria-label="${MONEY_NAMES[k]} to move" data-on-input="setMoneyAmount('${jsStr(k)}', this.value)">
            <button type="button" class="btn btn-sm" data-on-click="setMoneyAmount('${jsStr(k)}', ${has}, true)" ${has ? '' : 'disabled'}>All</button>
        </div>`;
    }).join('');
    const moving = s.amounts;
    const gems = moneyGemsAt(from);
    const gemSel = moneyGemSelection(from);
    const count = moneyCount(moving);
    const warn = moneyRoomWarning(to, count + gemSel.weight);
    const gemRows = to.party ? (gems.length ? '<p class="sub-caption">The party treasury holds coins only; share gems in the Party window.</p>' : '')
        : gems.length ? `<div class="money-table money-gems">
            <div class="money-row money-head"><span>Gems &amp; valuables</span><span>${escapeHtml(from.label)} has</span><span>Move</span><span></span></div>
            ${gems.map(({ item, idx }) => {
                const has = moneyGemQty(item); const want = Number(s.gems[idx]) || 0;
                const plain = ['Pouch', 'Vault'].includes(item.location || 'Pouch') || from.bag || from.mount;
                return `<div class="money-row${want > has ? ' over' : ''}">
                    <span class="money-coin" title="${escapeHtml(item.name)}">${getIcon('gem', 13)} ${escapeHtml(item.name)} <span class="eyebrow">${Number(item.valueGP) || 0} gp${has > 1 ? ' each' : ''}</span>${plain ? '' : ` <span class="tag">${escapeHtml(typeof inventoryLocationName === 'function' ? inventoryLocationName(item) : item.location)}</span>`}</span>
                    <span class="money-has">${has}</span>
                    <input type="number" min="0" max="${has}" class="stat-input money-input" value="${want || ''}" placeholder="0" aria-label="How many ${escapeHtml(item.name)} to move" data-on-input="setMoneyGem(${idx}, this.value)">
                    <button type="button" class="btn btn-sm" data-on-click="setMoneyGem(${idx}, ${has}, true)">All</button>
                </div>`;
            }).join('')}
        </div>` : '';
    return `
        <div class="money-fromto">
            <label class="arc-field"><span class="eyebrow">From</span><select class="stat-input arc-input" data-on-change="setMoneyField('from', this.value)">${moneyPlaceOptions(s.from, s.to)}</select></label>
            <button type="button" class="icon-btn money-swap" data-on-click="swapMoneyPlaces()" title="Swap" aria-label="Swap from and to">⇄</button>
            <label class="arc-field"><span class="eyebrow">To</span><select class="stat-input arc-input" data-on-change="setMoneyField('to', this.value)">${moneyPlaceOptions(s.to, s.from)}</select></label>
        </div>
        <div class="money-table">
            <div class="money-row money-head"><span>Coin</span><span>${escapeHtml(from.label)} has</span><span>Move</span><span></span></div>
            ${rows}
        </div>
        ${gemRows}
        <div class="arc-actions">
            <button type="button" class="btn btn-sm" data-on-click="moneyMoveEverything()">Everything</button>
            <button type="button" class="btn btn-sm" data-on-click="moneyClearAmounts()">Clear</button>
            <span class="money-or">or an amount worth</span>
            <input type="text" inputmode="decimal" class="stat-input money-sum" value="${escapeHtml(s.sum)}" placeholder="e.g. 250" aria-label="Amount in gold pieces" data-on-change="moneyPickSum(this.value)">
            <span class="eyebrow">gp</span>
        </div>
        <div class="money-summary">${moneyMoveSummary(count, moving, gemSel)}</div>
        ${warn ? `<div class="money-warn">${escapeHtml(warn)}</div>` : ''}
        <div class="arc-actions money-go">
            <button type="button" class="btn btn-accent" data-on-click="doMoneyMove()" ${count || gemSel.n ? '' : 'disabled'}>Move to ${escapeHtml(to.label)}</button>
        </div>`;
}
export function moneyChangeHtml() {
    const s = moneyState;
    const here = moneyPlace(s.where);
    if (!here) return '';
    const res = moneyChangeResult();
    const opt = (sel) => MONEY_KEYS.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${MONEY_NAMES[k]} (${k})</option>`).join('');
    return `
        <label class="arc-field"><span class="eyebrow">Where</span><select class="stat-input arc-input" data-on-change="setMoneyField('where', this.value)">${moneyPlaceOptions(s.where)}</select></label>
        <div class="money-change">
            <label class="arc-field arc-narrow"><span class="eyebrow">Change</span><input type="number" min="0" class="stat-input arc-input" value="${escapeHtml(String(s.changeAmount))}" placeholder="0" data-on-input="setMoneyField('changeAmount', this.value, true)"></label>
            <label class="arc-field"><span class="eyebrow">of</span><select class="stat-input arc-input" data-on-change="setMoneyField('changeFrom', this.value)">${opt(s.changeFrom)}</select></label>
            <button type="button" class="btn btn-sm money-all" data-on-click="setMoneyField('changeAmount', ${Number(here.coins[s.changeFrom]) || 0})">All ${(Number(here.coins[s.changeFrom]) || 0).toLocaleString('en-US')}</button>
            <label class="arc-field"><span class="eyebrow">into</span><select class="stat-input arc-input" data-on-change="setMoneyField('changeTo', this.value)">${opt(s.changeTo)}</select></label>
            <label class="arc-field arc-narrow" title="A money changer usually keeps a part of the coins"><span class="eyebrow">Fee %</span><input type="number" min="0" max="100" class="stat-input arc-input" value="${Number(s.fee) || 0}" data-on-input="setMoneyField('fee', this.value, true)"></label>
        </div>
        <div class="money-summary">${res.text}</div>
        <div class="arc-actions money-go">
            <button type="button" class="btn btn-sm" data-on-click="moneyTidyUp()" title="Change copper, silver and electrum into as many gold pieces as they make (lighter to carry); no fee">Turn small coins into gold</button>
            <button type="button" class="btn btn-accent" data-on-click="doMoneyChange()" ${res.ok ? '' : 'disabled'} style="margin-left: auto;">Change</button>
        </div>
        <p class="sub-caption">1 pp = 5 gp · 1 gp = 2 ep = 10 sp = 100 cp. Coins that do not make a whole new coin stay as they are.</p>`;
}
export function moneySpendHtml() {
    const s = moneyState;
    const here = moneyPlace(s.where);
    if (!here) return '';
    const spend = s.mode !== 'receive';
    const cp = spend ? Math.round((Number(String(s.spendGp).replace(',', '.')) || 0) * 100) : moneyCp(s.receive);
    const short = spend && cp > moneyCp(here.coins);
    const foundN = spend || here.party ? 0 : moneyFoundList().length;
    return `
        <div class="money-fromto">
            <label class="arc-field"><span class="eyebrow">Where</span><select class="stat-input arc-input" data-on-change="setMoneyField('where', this.value)">${moneyPlaceOptions(s.where)}</select></label>
            <div class="money-mode" role="radiogroup" aria-label="Spend or receive">
                <button type="button" class="money-tab${spend ? ' active' : ''}" aria-checked="${spend}" role="radio" data-on-click="setMoneyField('mode', 'spend')">Spend</button>
                <button type="button" class="money-tab${spend ? '' : ' active'}" aria-checked="${!spend}" role="radio" data-on-click="setMoneyField('mode', 'receive')">Receive</button>
            </div>
        </div>
        ${spend ? `<div class="arc-actions">
                <label class="arc-field arc-narrow"><span class="eyebrow">Amount</span><input type="text" inputmode="decimal" class="stat-input arc-input" value="${escapeHtml(String(s.spendGp))}" placeholder="e.g. 12.5" data-on-input="setMoneyField('spendGp', this.value, true)"></label>
                <span class="eyebrow" style="align-self: flex-end; padding-bottom: 8px;">gp</span>
            </div>
            <p class="sub-caption">Paid with gold first, then other coins; change comes back in gold, silver and copper. Write 0.5 for 5 sp, 0.05 for 5 cp.</p>`
        : `<div class="money-table">${MONEY_KEYS.map(k => `<div class="money-row money-row-3"><span class="money-coin">${MONEY_NAMES[k]} <span class="eyebrow">${k}</span></span>
                <input type="number" min="0" class="stat-input money-input" value="${Number(s.receive[k]) || ''}" placeholder="0" aria-label="${MONEY_NAMES[k]} received" data-on-input="setMoneyReceive('${jsStr(k)}', this.value)"><span></span></div>`).join('')}</div>
            ${here.party ? '' : `<div class="money-found">
                <div class="money-row money-head money-found-row"><span>Gems &amp; valuables</span><span>How many</span><span>gp each</span><span></span></div>
                ${s.found.map((g, i) => `<div class="money-row money-found-row">
                    <input type="text" class="stat-input money-input" value="${escapeHtml(g.name)}" placeholder="e.g. Ruby" aria-label="What it is" data-on-input="setMoneyFound(${i}, 'name', this.value)">
                    <input type="number" min="1" class="stat-input money-input" value="${escapeHtml(String(g.qty))}" aria-label="How many" data-on-input="setMoneyFound(${i}, 'qty', this.value)">
                    <input type="number" min="0" class="stat-input money-input" value="${escapeHtml(String(g.value))}" placeholder="0" aria-label="Value in gp each" data-on-input="setMoneyFound(${i}, 'value', this.value)">
                    <button type="button" class="icon-btn danger" data-on-click="removeMoneyFound(${i})" aria-label="Remove">${getIcon('close', 13)}</button>
                </div>`).join('')}
                <button type="button" class="btn btn-sm" data-on-click="addMoneyFound()" style="align-self: flex-start;">+ Gem or valuable</button>
            </div>`}`}
        <label class="arc-field"><span class="eyebrow">What for (written in the log)</span><input type="text" class="stat-input arc-input" value="${escapeHtml(s.why)}" placeholder="${spend ? 'e.g. Rooms at the inn' : 'e.g. Sold the old armour'}" data-on-input="setMoneyField('why', this.value, true)"></label>
        <div class="money-summary">${moneySpendSummary(here, spend, cp)}</div>
        ${short ? `<div class="money-warn">Not enough money there.</div>` : ''}
        <div class="arc-actions money-go"><button type="button" class="btn btn-accent" data-on-click="doMoneySpendReceive()" ${(cp || foundN) && !short ? '' : 'disabled'}>${spend ? 'Spend' : `Put in ${escapeHtml(here.label)}`}</button></div>`;
}

// ---- Changing state -----------------------------------------------------------------
export function setMoneyTab(tab) {
    if (!moneyState) return;
    moneyState.tab = tab; moneyState.error = '';
    if (tab !== 'move' && !moneyPlace(moneyState.where)) moneyState.where = moneyState.from;
    renderMoneyWindow();
}
// quiet: typing in a box; redraw only the parts that depend on it, keeping the cursor in place.
export function setMoneyField(field, value, quiet = false) {
    const s = moneyState; if (!s) return;
    s.error = '';
    if (field === 'from' || field === 'to') {
        s[field] = value;
        if (s.from === s.to) { const other = moneyPlaces().find(p => p.id !== value); if (field === 'from') s.to = other?.id || s.to; else s.from = other?.id || s.from; }
        if (field === 'from') { s.amounts = moneyBlank(); s.sum = ''; s.gems = {}; }
        if (field === 'to' && moneyPlace(s.to)?.party) s.gems = {};
    } else if (field === 'fee') s.fee = Math.max(0, Math.min(100, Number(value) || 0));
    else if (field === 'changeAmount') s.changeAmount = value === '' ? '' : Math.max(0, Math.floor(Number(value) || 0));
    else s[field] = value;
    if (quiet) moneyRefreshParts(); else renderMoneyWindow();
}
export function moneyRefreshParts() {
    const m = document.getElementById('money-modal'); if (!m || !moneyState) return;
    const s = moneyState;
    const summary = m.querySelector('.money-summary');
    const go = m.querySelector('.money-go .btn-accent');
    if (s.tab === 'move') {
        const count = moneyCount(s.amounts);
        const from = moneyPlace(s.from);
        const gemSel = moneyGemSelection(from);
        if (summary) summary.innerHTML = moneyMoveSummary(count, s.amounts, gemSel);
        m.querySelectorAll('.money-table:not(.money-gems) .money-row:not(.money-head)').forEach((row, i) => { const k = MONEY_KEYS[i]; row.classList.toggle('over', (Number(s.amounts[k]) || 0) > (Number(from?.coins[k]) || 0)); });
        const gemList = moneyGemsAt(from);
        m.querySelectorAll('.money-gems .money-row:not(.money-head)').forEach((row, i) => { const g = gemList[i]; if (g) row.classList.toggle('over', (Number(s.gems[g.idx]) || 0) > moneyGemQty(g.item)); });
        let warnEl = m.querySelector('.money-warn');
        const warn = moneyRoomWarning(moneyPlace(s.to), count + gemSel.weight);
        if (warn && !warnEl) { warnEl = document.createElement('div'); warnEl.className = 'money-warn'; summary?.after(warnEl); }
        if (warnEl) { if (warn) warnEl.textContent = warn; else warnEl.remove(); }
        if (go) go.disabled = !count && !gemSel.n;
    } else if (s.tab === 'change') {
        const res = moneyChangeResult();
        if (summary) summary.innerHTML = res.text;
        if (go) go.disabled = !res.ok;
    } else {
        const here = moneyPlace(s.where);
        const spend = s.mode !== 'receive';
        const cp = spend ? Math.round((Number(String(s.spendGp).replace(',', '.')) || 0) * 100) : moneyCp(s.receive);
        const short = spend && here && cp > moneyCp(here.coins);
        if (summary) summary.innerHTML = moneySpendSummary(here, spend, cp);
        let warnEl = m.querySelector('.money-warn');
        if (short && !warnEl) { warnEl = document.createElement('div'); warnEl.className = 'money-warn'; summary?.after(warnEl); }
        if (warnEl) { if (short) warnEl.textContent = 'Not enough money there.'; else warnEl.remove(); }
        if (go) go.disabled = !(cp || (!spend && here && !here.party && moneyFoundList().length)) || short;
    }
}
export function moneyPickPlace(id) {
    const s = moneyState; if (!s) return;
    if (s.tab === 'move') {
        if (id === s.from) return;
        if (id === s.to) return swapMoneyPlaces();
        // Clicking a place: it receives (the usual wish is "put this there"); the source stays.
        s.to = id;
    } else s.where = id;
    s.error = '';
    renderMoneyWindow();
}
export function swapMoneyPlaces() {
    const s = moneyState; if (!s) return;
    [s.from, s.to] = [s.to, s.from];
    s.amounts = moneyBlank(); s.sum = ''; s.gems = {};
    renderMoneyWindow();
}
export function setMoneyAmount(k, value, redraw = false) {
    const s = moneyState; if (!s) return;
    s.amounts[k] = Math.max(0, Math.floor(Number(value) || 0));
    s.sum = '';
    if (redraw) renderMoneyWindow(); else moneyRefreshParts();
}
export function setMoneyGem(idx, value, redraw = false) {
    const s = moneyState; if (!s) return;
    s.gems[idx] = Math.max(0, Math.floor(Number(value) || 0));
    if (redraw) renderMoneyWindow(); else moneyRefreshParts();
}
// The gems chosen at a place: how many, their worth and weight.
export function moneyGemSelection(from) {
    const s = moneyState; const out = { n: 0, value: 0, weight: 0, list: [] };
    if (!s || !from) return out;
    const to = moneyPlace(s.to);
    if (to?.party) return out;
    moneyGemsAt(from).forEach(({ item, idx }) => {
        const q = Math.min(Number(s.gems[idx]) || 0, moneyGemQty(item));
        if (!q) return;
        out.n += q; out.value += q * (Number(item.valueGP) || 0); out.weight += q * (Number(item.weight) || 0);
        out.list.push({ item, idx, q });
    });
    return out;
}
export function moneyMoveSummary(count, coins, gemSel) {
    const parts = [];
    if (count) parts.push(`<strong>${count.toLocaleString('en-US')}</strong> coin${count === 1 ? '' : 's'} worth <strong>${moneyGpText(moneyCp(coins))}</strong> (${count.toLocaleString('en-US')} cn)`);
    if (gemSel.n) parts.push(`<strong>${gemSel.n}</strong> gem${gemSel.n === 1 ? '' : 's'} / valuable${gemSel.n === 1 ? '' : 's'} worth <strong>${gemSel.value.toLocaleString('en-US')} gp</strong>${gemSel.weight ? ` (${gemSel.weight.toLocaleString('en-US')} cn)` : ''}`);
    return parts.length ? `Moving ${parts.join(' and ')}.` : 'Nothing chosen yet.';
}
// Gems found, typed in the Receive form.
export function moneyFoundList() {
    return (moneyState?.found || []).filter(g => String(g.name || '').trim() || Number(g.value) > 0)
        .map(g => ({ name: String(g.name || '').trim() || 'Gem', qty: Math.max(1, Math.floor(Number(g.qty) || 1)), value: Math.max(0, Number(g.value) || 0) }));
}
export function addMoneyFound() { if (!moneyState) return; moneyState.found.push({ name: '', qty: 1, value: '' }); renderMoneyWindow(); }
export function removeMoneyFound(i) { if (!moneyState) return; moneyState.found.splice(i, 1); renderMoneyWindow(); }
export function setMoneyFound(i, field, value) {
    const g = moneyState?.found?.[i]; if (!g) return;
    g[field] = value;
    moneyRefreshParts();
}
export function moneySpendSummary(here, spend, cp) {
    if (!here) return '';
    if (spend) return cp ? `Spending <strong>${moneyGpText(cp)}</strong> from the ${escapeHtml(here.label.toLowerCase())}, which holds ${moneyGpText(moneyCp(here.coins))}.` : 'Nothing entered yet.';
    const found = here.party ? [] : moneyFoundList();
    const gemsGp = found.reduce((s, g) => s + g.qty * g.value, 0);
    const n = found.reduce((s, g) => s + g.qty, 0);
    const parts = [];
    if (cp) parts.push(`<strong>${moneyGpText(cp)}</strong> in coins`);
    if (n) parts.push(`<strong>${n}</strong> gem${n === 1 ? '' : 's'} / valuable${n === 1 ? '' : 's'} worth <strong>${gemsGp.toLocaleString('en-US')} gp</strong>`);
    if (!parts.length) return 'Nothing entered yet.';
    const weight = moneyCount(moneyState?.receive) + n;
    const warn = moneyRoomWarning(here, weight);
    return `Putting ${parts.join(' and ')} into ${escapeHtml(here.label)}.${warn ? ` <span class="money-warn">${escapeHtml(warn)}</span>` : ''}`;
}
export function setMoneyReceive(k, value) {
    const s = moneyState; if (!s) return;
    s.receive[k] = Math.max(0, Math.floor(Number(value) || 0));
    moneyRefreshParts();
}
export function moneyMoveEverything() {
    const s = moneyState; const from = moneyPlace(s?.from); if (!from) return;
    MONEY_KEYS.forEach(k => { s.amounts[k] = Number(from.coins[k]) || 0; });
    s.sum = '';
    if (!moneyPlace(s.to)?.party) moneyGemsAt(from).forEach(({ item, idx }) => { s.gems[idx] = moneyGemQty(item); });
    renderMoneyWindow();
}
export function moneyClearAmounts() {
    const s = moneyState; if (!s) return;
    s.amounts = moneyBlank(); s.sum = ''; s.gems = {};
    renderMoneyWindow();
}
// Choose coins worth a sum (largest coins first, without changing any); a little over if it cannot be exact.
export function moneyPickSum(text) {
    const s = moneyState; const from = moneyPlace(s?.from); if (!from) return;
    s.sum = String(text || '').trim();
    let want = Math.round((Number(s.sum.replace(',', '.')) || 0) * 100);
    s.amounts = moneyBlank();
    s.error = '';
    if (want <= 0) return renderMoneyWindow();
    if (want > moneyCp(from.coins)) { s.error = `${from.label} holds only ${moneyGpText(moneyCp(from.coins))}.`; return renderMoneyWindow(); }
    for (const k of MONEY_KEYS) {
        const n = Math.min(Number(from.coins[k]) || 0, Math.floor(want / MONEY_CP[k]));
        s.amounts[k] = n; want -= n * MONEY_CP[k];
    }
    if (want > 0) {
        // Not exact with these coins: add the smallest coin that covers the rest.
        const k = [...MONEY_KEYS].reverse().find(x => (Number(from.coins[x]) || 0) > s.amounts[x] && MONEY_CP[x] >= want);
        if (k) { s.amounts[k]++; s.error = `Those coins cannot make the exact sum: ${moneyGpText(moneyCp(s.amounts))} chosen instead.`; }
    }
    renderMoneyWindow();
}
export function moneyChangeResult() {
    const s = moneyState; const here = moneyPlace(s?.where);
    if (!here) return { ok: false, text: '' };
    const n = Number(s.changeAmount) || 0;
    const from = s.changeFrom, to = s.changeTo;
    if (from === to) return { ok: false, text: 'Choose two different coins.' };
    if (!n) return { ok: false, text: 'How many coins to change?' };
    const has = Number(here.coins[from]) || 0;
    if (n > has) return { ok: false, text: `The ${here.label.toLowerCase()} holds only ${has.toLocaleString('en-US')} ${from}.` };
    const valueCp = n * MONEY_CP[from] * (1 - (Number(s.fee) || 0) / 100);
    const get = Math.floor(valueCp / MONEY_CP[to] + 1e-9);
    // Only the coins needed for whole new coins are handed over (before the fee).
    const used = get ? Math.min(n, Math.ceil(get * MONEY_CP[to] / (MONEY_CP[from] * (1 - (Number(s.fee) || 0) / 100)) - 1e-9)) : 0;
    if (!get) return { ok: false, text: `${n.toLocaleString('en-US')} ${from} do not make a whole ${to}.` };
    const keep = n - used;
    return { ok: true, get, used, text: `Hand over <strong>${used.toLocaleString('en-US')} ${from}</strong> and get <strong>${get.toLocaleString('en-US')} ${to}</strong>${keep ? `; ${keep.toLocaleString('en-US')} ${from} stay as they are` : ''}${Number(s.fee) ? ` (after a ${Number(s.fee)}% fee)` : ''}.` };
}

// ---- Doing it -------------------------------------------------------------------------
// The coins of every place as they were, for Undo.
export function moneySnapshot(withItems = false) {
    /** @type {any} */
    const places = moneyPlaces().map(p => ({ id: p.id, coins: { ...p.coins } }));
    if (withItems) places.inventory = JSON.stringify(currentCharacter?.inventory || []);
    return places;
}
export function moneyRestore(snap) {
    snap.forEach(x => { const p = moneyPlace(x.id); if (p) MONEY_KEYS.forEach(k => { p.coins[k] = Number(x.coins[k]) || 0; }); });
    if (snap.inventory && currentCharacter) { try { currentCharacter.inventory = JSON.parse(snap.inventory); } catch (e) { console.error(e); } }
    moneyAfter(snap.some(x => x.id === 'party'));
}
export function moneyAfter(partyTouched) {
    if (typeof syncInventoryUI === 'function') { try { syncInventoryUI(); } catch (e) { console.error(e); } }
    if (typeof debouncedSave === 'function') debouncedSave();
    if (partyTouched && moneyParty && typeof saveParties === 'function') saveParties();
    if (document.getElementById('money-modal')?.style.display === 'flex' && moneyState) renderMoneyWindow();
}
export function moneyDoneToast(text, snap) {
    if (typeof sheetToast === 'function') sheetToast(text, { action: 'Undo', onAction: () => moneyRestore(snap), ms: 8000 });
}
export function doMoneyMove() {
    const s = moneyState; if (!s) return;
    const from = moneyPlace(s.from), to = moneyPlace(s.to);
    if (!from || !to || from === to) return;
    const short = MONEY_KEYS.filter(k => (Number(s.amounts[k]) || 0) > (Number(from.coins[k]) || 0));
    if (short.length) { s.error = `${from.label} does not hold that many ${short.join(', ')}.`; return renderMoneyWindow(); }
    const gemSel = moneyGemSelection(from);
    const snap = moneySnapshot(gemSel.n > 0);
    // Gems: whole stacks move; part of a stack is split off (then merged with a like stack there).
    if (gemSel.n) {
        const inv = currentCharacter.inventory;
        const dest = moneyGemDest(to);
        const adds = [];
        gemSel.list.forEach(({ item, q }) => {
            const has = moneyGemQty(item);
            if (q >= has) item.location = dest;
            else {
                item.qty = has - q;
                const { id: _id, uid: _uid, ...copy } = item;
                adds.push({ ...JSON.parse(JSON.stringify(copy)), qty: q, location: dest, isValuable: true });
            }
        });
        inv.push(...adds);
        if (typeof mergeIdenticalValuables === 'function') mergeIdenticalValuables();
    }
    const gemText = gemSel.list.map(x => `${x.q > 1 ? x.q + ' × ' : ''}${x.item.name}`).join(', ');
    const moved = { ...s.amounts };
    MONEY_KEYS.forEach(k => {
        const n = Number(moved[k]) || 0;
        from.coins[k] = (Number(from.coins[k]) || 0) - n;
        to.coins[k] = (Number(to.coins[k]) || 0) + n;
    });
    if (from.party || to.party) {
        if (typeof partyLog === 'function') partyLog(`${currentCharacter.name || 'A member'} ${to.party ? 'put' : 'took'} ${moneyCoinsText(moved)} ${to.party ? 'into' : 'from'} the treasury.`);
    }
    s.amounts = moneyBlank(); s.sum = ''; s.error = ''; s.gems = {};
    moneyAfter(from.party || to.party);
    const what = [moneyCount(moved) ? moneyCoinsText(moved) : '', gemText].filter(Boolean).join(' and ');
    moneyDoneToast(`Moved ${what} from ${from.label} to ${to.label}.`, snap);
}
export function doMoneyChange() {
    const s = moneyState; const here = moneyPlace(s?.where); if (!here) return;
    const res = moneyChangeResult(); if (!res.ok) return;
    const snap = moneySnapshot();
    here.coins[s.changeFrom] = (Number(here.coins[s.changeFrom]) || 0) - res.used;
    here.coins[s.changeTo] = (Number(here.coins[s.changeTo]) || 0) + res.get;
    const text = `Changed ${res.used.toLocaleString('en-US')} ${s.changeFrom} into ${res.get.toLocaleString('en-US')} ${s.changeTo} (${here.label}).`;
    s.changeAmount = '';
    moneyAfter(here.party);
    moneyDoneToast(text, snap);
}
// cp, sp and ep into gold, as far as they make whole gold pieces (the rest stays as it is).
export function moneyTidyUp() {
    const s = moneyState; const here = moneyPlace(s?.where); if (!here) return;
    const c = here.coins;
    const small = (Number(c.cp) || 0) + (Number(c.sp) || 0) * 10 + (Number(c.ep) || 0) * 50;
    const gp = Math.floor(small / 100);
    if (!gp) { s.error = 'Not enough small coins to make a gold piece.'; return renderMoneyWindow(); }
    const snap = moneySnapshot();
    // Keep the change in the fewest coins: electrum is only kept if it was there already.
    let rest = small - gp * 100;
    const ep = Math.min(Number(c.ep) || 0, Math.floor(rest / 50)); rest -= ep * 50;
    const sp = Math.floor(rest / 10); rest -= sp * 10;
    c.gp = (Number(c.gp) || 0) + gp; c.ep = ep; c.sp = sp; c.cp = rest;
    moneyAfter(here.party);
    moneyDoneToast(`Changed small coins into ${gp.toLocaleString('en-US')} gp (${here.label}).`, snap);
}
export function doMoneySpendReceive() {
    const s = moneyState; const here = moneyPlace(s?.where); if (!here) return;
    const spend = s.mode !== 'receive';
    const snap = moneySnapshot(!spend && moneyFoundList().length > 0);
    let cp, text;
    if (spend) {
        cp = Math.round((Number(String(s.spendGp).replace(',', '.')) || 0) * 100);
        if (!cp) return;
        if (cp > moneyCp(here.coins)) { s.error = 'Not enough money there.'; return renderMoneyWindow(); }
        if (typeof spendCoins === 'function') spendCoins(here.coins, cp);
        text = `Spent ${moneyGpText(cp)} from the ${here.label.toLowerCase()}`;
    } else {
        cp = moneyCp(s.receive);
        const found = here.party ? [] : moneyFoundList();
        if (!cp && !found.length) return;
        MONEY_KEYS.forEach(k => { here.coins[k] = (Number(here.coins[k]) || 0) + (Number(s.receive[k]) || 0); });
        if (found.length) {
            if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
            const dest = moneyGemDest(here);
            found.forEach(g => currentCharacter.inventory.push({ name: g.name, qty: g.qty, weight: 1, valueGP: g.value, location: dest, isValuable: true }));
            if (typeof mergeIdenticalValuables === 'function') mergeIdenticalValuables();
        }
        const what = [cp ? moneyCoinsText(s.receive) : '', found.map(g => `${g.qty > 1 ? g.qty + ' × ' : ''}${g.name} (${g.value.toLocaleString('en-US')} gp${g.qty > 1 ? ' each' : ''})`).join(', ')].filter(Boolean).join(' and ');
        cp += found.reduce((s2, g) => s2 + g.qty * g.value * 100, 0);
        text = `Put ${what} into ${here.label}`;
    }
    const why = String(s.why || '').trim();
    if (typeof addChronicleEntry === 'function') addChronicleEntry('treasure', `${text}${why ? `: ${why}` : ''}.`, { totalGP: (spend ? -cp : cp) / 100, money: true });
    if (here.party && typeof partyLog === 'function') partyLog(`${currentCharacter.name || 'A member'}: ${text.charAt(0).toLowerCase()}${text.slice(1)}${why ? ` (${why})` : ''}.`);
    s.spendGp = ''; s.receive = moneyBlank(); s.why = ''; s.error = ''; s.found = [];
    moneyAfter(here.party);
    moneyDoneToast(`${text}.`, snap);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    moneyBlank, moneyCp, moneyCount, moneyGpText, moneyCoinsText, moneyPlaces, moneyPlace,
    moneyIsValuable, moneyGemsAt, moneyGemDest, moneyGemQty, moneyGemsValue, moneyRoomWarning,
    moneyLoadParty, openMoneyWindow, closeMoneyWindow, moneyPlaceOptions, renderMoneyWindow,
    moneyOverviewHtml, moneyMoveHtml, moneyChangeHtml, moneySpendHtml, setMoneyTab, setMoneyField,
    moneyRefreshParts, moneyPickPlace, swapMoneyPlaces, setMoneyAmount, setMoneyGem, moneyGemSelection,
    moneyMoveSummary, moneyFoundList, addMoneyFound, removeMoneyFound, setMoneyFound, moneySpendSummary,
    setMoneyReceive, moneyMoveEverything, moneyClearAmounts, moneyPickSum, moneyChangeResult,
    moneySnapshot, moneyRestore, moneyAfter, moneyDoneToast, doMoneyMove, doMoneyChange, moneyTidyUp,
    doMoneySpendReceive
});
