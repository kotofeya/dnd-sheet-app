import { setRuleCampaigns } from './campaign-rules.js';
// js/party.js — the Party view: every member at a glance, a shared party treasury,
// and splitting treasure and XP awards between the members' sheets.
// Parties are kept in parties.json beside the characters folder (main process).

import { renderOverview } from './overview.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    debouncedSave, getCreatureStage, getPrimeRequisiteBonus, getXpBonusClass, getXpTableFor,
    nextXpThreshold, registerModalCloser, safeHtml, sheetAlert, sheetConfirm, toRoman, trustedHtml,
    xpAwardCap
} from './state.js';
import { syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { awardRawXp } from './dominion.js';
import { loadRoster, saveChanges, saveQueue, showSaveError } from './app.js';
import { patchHtml } from './morph.js';


export let partyData = { parties: [], activeId: null };
export let partyMembers = [];         // [{ file, data, missing }]
export let partyBusy = false;
export let partyRenaming = false;     // the party name is being edited in place

export const COIN_KEYS = ['pp', 'gp', 'ep', 'sp', 'cp'];
export const COIN_GP = { pp: 5, gp: 1, ep: 0.5, sp: 0.1, cp: 0.01 };
export const coinsGp = c => COIN_KEYS.reduce((s, k) => s + (Number(c?.[k]) || 0) * COIN_GP[k], 0);
// Personal coin wealth includes every location in the Money window except the shared treasury.
export function rosterGold(c) {
    const purses = [c.coins, c.vaultCoins];
    for (const group of [c.mounts, c.bagsOfHolding]) if (Array.isArray(group))
        for (const holder of group) purses.push(holder?.coins);
    return Math.round(purses.reduce((sum, purse) => sum + coinsGp(purse), 0) * 100) / 100;
}
export function partyWealth(members, party) {
    const personal = members.reduce((sum, m) => sum + rosterGold(m.data), 0);
    const shared = coinsGp(party.treasury) + party.items.reduce((sum, it) => sum + (Number(it.value) || 0), 0);
    return { personal, shared, total: Math.round((personal + shared) * 100) / 100 };
}
export const fmtCoins = c => COIN_KEYS.filter(k => Number(c?.[k])).map(k => `${Number(c[k]).toLocaleString('en-US')} ${k}`).join(', ') || 'none';

// The parties as read from parties.json (other parts of the sheet re-read them through this).
export function setPartyData(d) { partyData = d; setRuleCampaigns(d); }
export function activeParty() {
    return partyData.parties.find(p => p.id === partyData.activeId) || partyData.parties[0] || null;
}
export async function saveParties() {
    try { if (window.api.saveParties) await window.api.saveParties(partyData); }
    catch (e) { console.error(e); if (typeof showSaveError === 'function') showSaveError(`Could not save the party: ${e?.message || e}`); }
}
export function newParty(name = 'The Party') {
    const p = { id: `party_${Date.now().toString(36)}`, name, members: [], treasury: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, items: [], notes: '', log: [] };
    partyData.parties.push(p);
    partyData.activeId = p.id;
    return p;
}
export function partyLog(text) {
    const p = activeParty(); if (!p) return;
    p.log.push({ at: new Date().toISOString(), text });
    if (p.log.length > 200) p.log = p.log.slice(-200);
}

export async function openPartyView() {
    const m = document.getElementById('party-modal'); if (!m) return;
    m.style.display = 'flex';
    document.getElementById('party-body').innerHTML = '<div class="ledger-note" style="padding: 12px;">Loading the party…</div>';
    try {
        const data = window.api.getParties ? await window.api.getParties() : null;
        if (data?.readError) throw new Error('Could not read parties.json. The original file has been kept.');
        setPartyData(data && Array.isArray(data.parties) ? data : { parties: [] });
    } catch (e) { document.getElementById('party-body').textContent = String(e.message || e); return; }
    if (!partyData.parties.length) {
        const p = newParty();
        // Start with the character on screen, if any.
        if (currentFileName && !currentCharacter?.roster?.archived) p.members.push(currentFileName);
        await saveParties();
    }
    if (!activeParty()) partyData.activeId = partyData.parties[0].id;
    partyRenaming = false;
    await loadPartyMembers();
    renderPartyView();
}
export function closePartyView() {
    const m = document.getElementById('party-modal'); if (m) m.style.display = 'none';
    partyRenaming = false;
    renderOverview(true);
}
registerModalCloser('party-modal', closePartyView);
export async function loadPartyMembers() {
    const p = activeParty();
    if (typeof debouncedSave?.flush === 'function') debouncedSave.flush();
    try { await saveQueue; } catch (e) { /* shown elsewhere */ }
    partyMembers = await Promise.all((p ? p.members : []).map(async file => {
        if (file === currentFileName && currentCharacter) return { file, data: currentCharacter, current: true };
        try { return { file, data: await window.api.loadCharacterData(file) }; }
        catch (e) { return { file, data: null, missing: true }; }
    }));
}

// ----- Member stats ---------------------------------------------------------------------------
export function memberNextXp(c) {
    try {
        // The next stage for a young creature hero, otherwise the next level.
        if (typeof nextXpThreshold === 'function') { const n = nextXpThreshold(c); return n ? n.xp : null; }
        const t = getXpTableFor(c);
        const lvl = Number(c.level) || 1;
        return t && t[lvl + 1] !== undefined ? t[lvl + 1] : null;
    } catch (e) { return null; }
}
export function memberSpellsLeft(c) {
    const b = c.spellbook;
    if (!b || !b.preparedSpells) return null;
    const prep = Object.values(b.preparedSpells).reduce((s, n) => s + (Number(n) || 0), 0);
    if (!prep) return null;
    const cast = Object.entries(b.castSpells || {}).reduce((s, [id, n]) => s + Math.min(Number(n) || 0, Number(b.preparedSpells[id]) || 0), 0);
    return { left: prep - cast, prep };
}
export function memberXpBonus(c) {
    try { return getPrimeRequisiteBonus(getXpBonusClass(c), c.abilities) || 0; } catch (e) { return 0; }
}

// ----- Rendering ---------------------------------------------------------------------------------
export async function renderPartyView() {
    const body = document.getElementById('party-body'); if (!body) return;
    const p = activeParty();
    if (!p) { body.innerHTML = ''; return; }
    let roster = [];
    try { roster = (await window.api.getCharactersList()).filter(r => !r.template && (!r.archived || p.members.includes(r.id))); } catch (e) { roster = []; }
    const memberRows = partyMembers.map(({ file, data: c, missing, current }) => {
        if (missing || !c) return safeHtml`<tr><td colspan="7" class="sub-caption">Missing character (${file}) <button type="button" class="btn btn-sm" data-on-click="togglePartyMember('${file}', false)">Remove</button></td></tr>`;
        const hp = c.hitPoints || {}; const cur = Number(hp.current) || 0, max = Math.max(1, Number(hp.maximum) || 1);
        const pct = Math.max(0, Math.min(100, Math.round(cur / max * 100)));
        const next = memberNextXp(c);
        const sp = memberSpellsLeft(c);
        const cls = c.subClass ? safeHtml`${c.characterClass} / ${c.subClass}` : c.characterClass;
        return safeHtml`<tr>
            <td><button type="button" class="arc-name party-open" data-on-click="openPartyMember('${file}')" title="Open this sheet">${c.name || 'Unnamed'}</button>${current ? safeHtml` <span class="tag">on screen</span>` : ''}</td>
            <td>${cls || ''} <strong>${toRoman(Number(c.level) || 1)}</strong></td>
            <td><div class="party-hp"><div class="party-hp-bar"><div style="width: ${pct}%; background: var(--${pct <= 25 ? 'danger' : pct <= 50 ? 'warn' : 'good'});"></div></div><span>${cur} / ${max}</span></div></td>
            <td class="party-num">${String(c.armorClass ?? '—')}</td>
            <td class="party-num">${(Number(c.experiencePoints) || 0).toLocaleString('en-US')}${next !== null ? safeHtml`<div class="sub-caption" style="margin: 0;">${Math.max(0, next - (Number(c.experiencePoints) || 0)).toLocaleString('en-US')} to go</div>` : ''}</td>
            <td class="party-num">${sp ? safeHtml`${sp.left} / ${sp.prep}` : '—'}</td>
            <td class="party-num">${Math.floor(coinsGp(c.coins)).toLocaleString('en-US')} gp</td>
        </tr>`;
    });
    const live = partyMembers.filter(m => m.data && !m.missing);
    const t = p.treasury;
    const { personal, shared, total } = partyWealth(live, p);
    const shareInputs = live.map(m => safeHtml`<label class="arc-field arc-narrow"><span class="eyebrow">${m.data.name || '?'}</span><input type="number" min="0" step="0.5" class="stat-input arc-input party-share" data-file="${m.file}" value="${Number(p.shares?.[m.file] ?? 1)}" data-on-change="setPartyShare('${m.file}', this.value)"></label>`);
    patchHtml(body, String(safeHtml`
        <div class="arc-fields party-picker">
            ${partyRenaming ? safeHtml`
            <label class="arc-field"><span class="eyebrow">Party name</span><input type="text" id="party-rename-input" class="stat-input arc-input" maxlength="80" value="${p.name}" data-on-keydown="if (event.key === 'Enter') { event.preventDefault(); renameParty(this.value); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelPartyRename(); }"></label>
            <span class="arc-actions" style="margin: 0;"><button type="button" class="btn btn-sm btn-accent" data-on-click="saveRenamedParty()">Save name</button><button type="button" class="btn btn-sm" data-on-click="cancelPartyRename()">Cancel</button></span>`
            : safeHtml`
            <label class="arc-field"><span class="eyebrow">Party</span><span class="party-pick-row"><select class="stat-input arc-input" aria-label="Party" data-on-change="switchParty(this.value)">${partyData.parties.map(x => safeHtml`<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${x.name}</option>`)}</select><button type="button" class="icon-btn party-rename-btn" data-on-click="startPartyRename()" title="Rename this party" aria-label="Rename this party">${trustedHtml(getIcon('edit', 14))}</button></span></label>
            <span class="arc-actions" style="margin: 0;"><button type="button" class="btn btn-sm" data-on-click="addParty()">+ New party</button></span>`}
        </div>

        <div class="ledger-note">Combined wealth <strong>${total.toLocaleString('en-US')} gp</strong> · Members’ coins in all locations ${personal.toLocaleString('en-US')} gp · Treasury and valued shared items ${shared.toLocaleString('en-US')} gp</div>
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Members</span><span class="eyebrow">${live.length} character${live.length === 1 ? '' : 's'}</span></div>
        ${live.length ? safeHtml`<div class="party-table-wrap"><table class="party-table"><thead><tr><th>Name</th><th>Class</th><th>Hit points</th><th>AC</th><th>XP</th><th>Spells left</th><th>Purse</th></tr></thead><tbody>${memberRows}</tbody></table></div>` : safeHtml`<p class="sub-caption">No members yet: tick characters below.</p>`}
        <details class="arc-rules" ${live.length ? '' : 'open'}><summary>Choose members</summary>
            <div class="cat-talents">${roster.length ? roster.map(r => safeHtml`<label class="arc-check cat-talent"><input type="checkbox" ${p.members.includes(r.id) ? 'checked' : ''} data-on-change="togglePartyMember('${r.id}', this.checked)"> ${r.name || r.id} <span class="eyebrow">${String(r.class || '')} ${String(r.level || '')}</span></label>`) : safeHtml`<span class="sub-caption">No saved characters.</span>`}</div>
        </details>

        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Party treasury</span><span class="eyebrow">${Math.floor(coinsGp(t) * 100) / 100} gp in value</span></div>
        <div class="arc-fields">${COIN_KEYS.map(k => safeHtml`<label class="arc-field arc-narrow"><span class="eyebrow">${k.toUpperCase()}</span><input type="number" min="0" class="stat-input arc-input" value="${Number(t[k]) || 0}" data-on-change="setTreasuryCoin('${k}', this.value)"></label>`)}</div>
        <div class="arc-book">${p.items.length ? p.items.map(it => safeHtml`<div class="arc-book-row"><span>${it.text}</span>${it.value ? safeHtml`<span class="eyebrow">${Number(it.value).toLocaleString('en-US')} gp</span>` : ''}<button type="button" class="icon-btn danger" data-on-click="removeTreasuryItem('${it.id}')" aria-label="Remove">${trustedHtml(getIcon('close', 13))}</button></div>`) : safeHtml`<div class="ledger-note">No shared items, gems or art.</div>`}</div>
        <div class="arc-actions"><input type="text" id="party-item-text" class="stat-input arc-input" placeholder="Shared item, gem or art object" style="flex: 1;"><input type="number" id="party-item-value" class="stat-input arc-input" placeholder="Value gp" style="max-width: 110px;"><button type="button" class="btn btn-sm" data-on-click="addTreasuryItem()">Add</button></div>

        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Divide treasure &amp; award XP</span><span class="eyebrow">each member's prime-requisite bonus applies to XP</span></div>
        ${live.length ? safeHtml`
        <div class="arc-fields">${shareInputs}</div>
        <p class="sub-caption arc-note">Shares: 1 each by default; give a retainer or hireling ½ a share, or 0 to leave someone out.</p>
        <div class="arc-fields">
            <label class="arc-field arc-narrow"><span class="eyebrow">XP for the party</span><input type="number" min="0" id="party-xp" class="stat-input arc-input" placeholder="0" data-on-input="renderPartySplitPreview()"></label>
            <label class="arc-field"><span class="eyebrow">Source (for the logs)</span><input type="text" id="party-source" class="stat-input arc-input" placeholder="e.g. Session 12: the Black Tower"></label>
        </div>
        <div class="arc-fields">${COIN_KEYS.map(k => safeHtml`<label class="arc-field arc-narrow"><span class="eyebrow">Split ${k.toUpperCase()}</span><input type="number" min="0" id="party-split-${k}" class="stat-input arc-input" placeholder="0" data-on-input="renderPartySplitPreview()"></label>`)}
            <label class="arc-check"><input type="checkbox" id="party-from-treasury" data-on-change="renderPartySplitPreview()"> Take the coins from the party treasury</label>
            <button type="button" class="btn btn-sm" data-on-click="fillSplitFromTreasury()">Use whole treasury</button>
        </div>
        <div id="party-split-preview"></div>
        <div class="arc-actions"><button type="button" class="btn btn-sm btn-accent" data-on-click="applyPartySplit()">Divide and award</button></div>` : safeHtml`<p class="sub-caption">Add members first.</p>`}

        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Party notes</span></div>
        <textarea class="stat-input arc-input" rows="3" placeholder="Goals, rumours, debts, who carries what…" data-on-change="setPartyNotes(this.value)">${p.notes || ''}</textarea>
        ${p.log.length ? safeHtml`<details class="arc-rules"><summary>Party log (${p.log.length})</summary><div class="chronicle-list">${p.log.slice().reverse().map(e => safeHtml`<div class="chronicle-row" style="grid-template-columns: 1fr;"><div><div class="chronicle-text">${e.text}</div><div class="chronicle-meta">${new Date(e.at).toLocaleString()}</div></div></div>`)}</div></details>` : ''}
        <div class="party-delete-row"><button type="button" class="link-btn party-delete" data-on-click="deleteParty()">Delete this party…</button><span class="sub-caption">The characters themselves are kept.</span></div>`));
    renderPartySplitPreview();
}

// ----- Party editing ------------------------------------------------------------------------------
export async function switchParty(id) { partyRenaming = false; partyData.activeId = id; await saveParties(); await loadPartyMembers(); renderPartyView(); }
export async function addParty() { partyRenaming = false; newParty(`Party ${partyData.parties.length + 1}`); await saveParties(); await loadPartyMembers(); renderPartyView(); }
export async function deleteParty() {
    const p = activeParty(); if (!p) return;
    if (!(await sheetConfirm(`Delete the party "${p.name}"? The characters themselves are not touched.`, 'Delete'))) return;
    partyData.parties = partyData.parties.filter(x => x.id !== p.id);
    if (!partyData.parties.length) newParty();
    partyData.activeId = partyData.parties[0].id;
    await saveParties(); await loadPartyMembers(); renderPartyView();
}
export async function renameParty(name) { const p = activeParty(); if (!p) return; p.name = String(name || '').trim().slice(0, 80) || 'The Party'; partyRenaming = false; await saveParties(); renderPartyView(); }
export function saveRenamedParty() { return renameParty(document.getElementById('party-rename-input')?.value); }
export function startPartyRename() {
    partyRenaming = true;
    renderPartyView().then(() => { const el = document.getElementById('party-rename-input'); if (el) { el.focus(); el.select(); } });
}
export function cancelPartyRename() { partyRenaming = false; renderPartyView(); }
export async function setPartyNotes(v) { const p = activeParty(); if (!p) return; p.notes = String(v || '').slice(0, 20000); await saveParties(); }
export async function togglePartyMember(file, on) {
    const p = activeParty(); if (!p) return;
    p.members = p.members.filter(f => f !== file);
    if (on) p.members.push(file);
    await saveParties(); await loadPartyMembers(); renderPartyView();
}
export async function setPartyShare(file, v) {
    const p = activeParty(); if (!p) return;
    if (!p.shares) p.shares = {};
    p.shares[file] = Math.max(0, Math.round((Number(v) || 0) * 2) / 2);
    await saveParties(); renderPartySplitPreview();
}
export async function setTreasuryCoin(k, v) { const p = activeParty(); if (!p) return; p.treasury[k] = Math.max(0, Math.floor(Number(v) || 0)); await saveParties(); renderPartyView(); }
export async function addTreasuryItem() {
    const p = activeParty(); if (!p) return;
    const text = (document.getElementById('party-item-text')?.value || '').trim(); if (!text) return;
    const value = Math.max(0, Number(document.getElementById('party-item-value')?.value) || 0);
    p.items.push({ id: `pi_${Date.now().toString(36)}`, text: text.slice(0, 200), value });
    partyLog(`Added to the party treasury: ${text}${value ? ` (${value} gp)` : ''}.`);
    await saveParties(); renderPartyView();
}
export async function removeTreasuryItem(id) { const p = activeParty(); if (!p) return; p.items = p.items.filter(i => i.id !== id); await saveParties(); renderPartyView(); }
export function openPartyMember(file) {
    closePartyView();
    if (file === currentFileName) return;
    const sel = document.getElementById('character-roster'); if (!sel) return;
    if (![...sel.options].some(o => o.value === file)) {
        sheetAlert('Restore this character from the roster archive before opening it.');
        return;
    }
    sel.value = file;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
}
export function fillSplitFromTreasury() {
    const p = activeParty(); if (!p) return;
    COIN_KEYS.forEach(k => { const el = document.getElementById(`party-split-${k}`); if (el) el.value = Number(p.treasury[k]) || ''; });
    const box = document.getElementById('party-from-treasury'); if (box) box.checked = true;
    renderPartySplitPreview();
}

// ----- Dividing treasure and XP --------------------------------------------------------------------
export function readSplit() {
    const p = activeParty();
    const coins = {}; COIN_KEYS.forEach(k => { coins[k] = Math.max(0, Math.floor(Number(document.getElementById(`party-split-${k}`)?.value) || 0)); });
    const xp = Math.max(0, Math.floor(Number(document.getElementById('party-xp')?.value) || 0));
    const fromTreasury = Boolean(document.getElementById('party-from-treasury')?.checked);
    const live = partyMembers.filter(m => m.data && !m.missing);
    const shares = live.map(m => ({ m, share: Number(p.shares?.[m.file] ?? 1) }));
    const total = shares.reduce((s, x) => s + x.share, 0);
    const per = shares.map(({ m, share }) => {
        const got = {}; COIN_KEYS.forEach(k => { got[k] = total ? Math.floor(coins[k] * share / total) : 0; });
        const baseXp = total ? Math.floor(xp * share / total) : 0;
        const bonus = memberXpBonus(m.data);
        return { m, share, coins: got, baseXp, bonus, xp: Math.floor(baseXp * (1 + bonus / 100)) };
    });
    const left = {}; COIN_KEYS.forEach(k => { left[k] = coins[k] - per.reduce((s, x) => s + x.coins[k], 0); });
    return { coins, xp, fromTreasury, per, left, total };
}
export function renderPartySplitPreview() {
    const el = document.getElementById('party-split-preview'); if (!el) return;
    const s = readSplit(); const p = activeParty();
    const any = s.xp || COIN_KEYS.some(k => s.coins[k]);
    if (!any) { el.innerHTML = ''; return; }
    const short = s.fromTreasury ? COIN_KEYS.filter(k => s.coins[k] > (Number(p.treasury[k]) || 0)) : [];
    patchHtml(el, String(safeHtml`
        <div class="party-table-wrap"><table class="party-table"><thead><tr><th>Member</th><th>Shares</th><th>Coins</th><th>XP</th></tr></thead><tbody>
        ${s.per.map(x => safeHtml`<tr><td>${x.m.data.name || '?'}</td><td class="party-num">${x.share}</td><td>${fmtCoins(x.coins)}</td><td class="party-num">${x.xp.toLocaleString('en-US')}${x.bonus ? safeHtml` <span class="eyebrow">(${x.baseXp.toLocaleString('en-US')} ${x.bonus > 0 ? '+' : ''}${x.bonus}%)</span>` : ''}</td></tr>`)}
        </tbody></table></div>
        <p class="sub-caption arc-note">Left over (goes to the party treasury): ${fmtCoins(s.left)}.${!s.total ? safeHtml` <span style="color: var(--danger);">Nobody has a share.</span>` : ''}${short.length ? safeHtml` <span style="color: var(--danger);">The treasury does not hold that much ${short.join(', ')}.</span>` : ''}</p>`));
}
// Add XP to a character's data (one level per award at most, like the sheet's own award).
export function addXpToData(c, amount, text) {
    const table = getXpTableFor(c);
    const lvl = Number(c.level) || 1;
    const before = Number(c.experiencePoints) || 0;
    let xp = before + amount;
    if (table && lvl < 36) xp = Math.min(xp, typeof xpAwardCap === 'function' ? xpAwardCap(c) : (table[lvl + 2] ?? Infinity) - 1);
    const stageBefore = typeof getCreatureStage === 'function' ? getCreatureStage(c) : null;
    c.experiencePoints = xp;
    let after = lvl;
    if (table && lvl < 36 && table[lvl + 1] !== undefined && xp >= table[lvl + 1]) { after = lvl + 1; c.level = after; }
    if (!Array.isArray(c.chronicle)) c.chronicle = [];
    const stamp = () => ({ id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString() });
    c.chronicle.push({ ...stamp(), kind: 'xp', text: `${text}: +${(xp - before).toLocaleString('en-US')} XP${xp - before < amount ? ' (capped: one level per award)' : ''}. Total ${xp.toLocaleString('en-US')}.`, data: { awarded: amount, credited: xp - before, total: xp } });
    if (after > lvl) c.chronicle.push({ ...stamp(), kind: 'level', text: `Level ${lvl} → ${after} (party award). Hit points not yet rolled: add them on the sheet.`, data: { from: lvl, to: after } });
    else {
        const stageAfter = typeof getCreatureStage === 'function' ? getCreatureStage(c) : null;
        if (stageBefore && stageAfter !== stageBefore) c.chronicle.push({ ...stamp(), kind: 'level', text: `${stageBefore.name} → ${stageAfter ? stageAfter.name : 'level I'} (party award). New Hit Dice not yet rolled: add them on the sheet.`, data: { from: lvl, to: after } });
    }
    return { credited: xp - before, levelUp: after > lvl ? [lvl, after] : null };
}
export async function applyPartySplit() {
    if (partyBusy) return;
    const p = activeParty(); if (!p) return;
    const s = readSplit();
    if (!s.total) { await sheetAlert('Nobody has a share.'); return; }
    if (!s.xp && !COIN_KEYS.some(k => s.coins[k])) { await sheetAlert('Enter XP or coins to divide.'); return; }
    if (s.fromTreasury && COIN_KEYS.some(k => s.coins[k] > (Number(p.treasury[k]) || 0))) { await sheetAlert('The party treasury does not hold that many coins.'); return; }
    if (!(await sheetConfirm(`Divide ${fmtCoins(s.coins)}${s.xp ? ` and ${s.xp.toLocaleString('en-US')} XP` : ''} between ${s.per.filter(x => x.share).length} members? Each sheet is updated and saved.`, 'Divide'))) return;
    partyBusy = true;
    const source = (document.getElementById('party-source')?.value || '').trim();
    const label = source || `Party award (${p.name})`;
    const results = [];
    try {
        if (typeof debouncedSave?.flush === 'function') debouncedSave.flush();
        try { await saveQueue; } catch (e) { /* */ }
        for (const x of s.per) {
            if (!x.share) continue;
            const isCurrent = x.m.file === currentFileName && currentCharacter;
            const c = isCurrent ? currentCharacter : await window.api.loadCharacterData(x.m.file);
            if (!c.coins) c.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
            COIN_KEYS.forEach(k => { c.coins[k] = (Number(c.coins[k]) || 0) + x.coins[k]; });
            const coinText = COIN_KEYS.some(k => x.coins[k]) ? fmtCoins(x.coins) : '';
            let lv = null;
            if (isCurrent) {
                if (coinText && typeof addChronicleEntry === 'function') addChronicleEntry('treasure', `${label}: share of the treasure (${x.share} share${x.share === 1 ? '' : 's'}): ${coinText}.`, { coins: x.coins });
                if (x.xp) {
                    const lvlBefore = Number(c.level) || 1;
                    awardRawXp(x.xp, `${label}${x.bonus ? ` (${x.baseXp.toLocaleString('en-US')} ${x.bonus > 0 ? '+' : ''}${x.bonus}% bonus)` : ''}`);
                    if ((Number(c.level) || 1) > lvlBefore) lv = [lvlBefore, c.level];
                }
                if (typeof syncInventoryUI === 'function') syncInventoryUI();
                saveChanges();
            } else {
                if (!Array.isArray(c.chronicle)) c.chronicle = [];
                if (coinText) c.chronicle.push({ id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString(), kind: 'treasure', text: `${label}: share of the treasure (${x.share} share${x.share === 1 ? '' : 's'}): ${coinText}.`, data: { coins: x.coins } });
                if (x.xp) lv = addXpToData(c, x.xp, `${label}${x.bonus ? ` (${x.baseXp.toLocaleString('en-US')} ${x.bonus > 0 ? '+' : ''}${x.bonus}% bonus)` : ''}`).levelUp;
                const res = await window.api.saveCharacter({ data: c, oldFilename: x.m.file });
                if (res && res.filename && res.filename !== x.m.file) p.members = p.members.map(f => (f === x.m.file ? res.filename : f));
            }
            results.push(`${c.name}: ${coinText || 'no coins'}${x.xp ? `, ${x.xp.toLocaleString('en-US')} XP` : ''}${lv ? ` (level ${lv[1]}!)` : ''}`);
        }
        if (s.fromTreasury) COIN_KEYS.forEach(k => { p.treasury[k] = (Number(p.treasury[k]) || 0) - s.coins[k] + s.left[k]; });
        else COIN_KEYS.forEach(k => { p.treasury[k] = (Number(p.treasury[k]) || 0) + s.left[k]; });
        partyLog(`${label}: divided ${fmtCoins(s.coins)}${s.xp ? ` and ${s.xp.toLocaleString('en-US')} XP` : ''}. ${results.join('; ')}.`);
        await saveParties();
        if (typeof loadRoster === 'function') loadRoster();
    } catch (e) {
        console.error(e);
        await sheetAlert(`Something went wrong while dividing: ${e?.message || e}. Check the members' sheets.`);
    } finally {
        partyBusy = false;
    }
    COIN_KEYS.forEach(k => { const el = document.getElementById(`party-split-${k}`); if (el) el.value = ''; });
    await loadPartyMembers();
    await renderPartyView();
    const msg = results.some(r => r.includes('level')) ? ' Members who gained a level need their hit points rolled on their sheets.' : '';
    await sheetAlert(`Done. ${results.join('\n')}${msg}`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    setPartyData, activeParty, saveParties, newParty, partyLog, openPartyView, closePartyView,
    loadPartyMembers, memberNextXp, memberSpellsLeft, memberXpBonus, renderPartyView, switchParty,
    addParty, deleteParty, renameParty, saveRenamedParty, startPartyRename, cancelPartyRename,
    setPartyNotes, togglePartyMember, setPartyShare, setTreasuryCoin, addTreasuryItem,
    removeTreasuryItem, openPartyMember, fillSplitFromTreasury, readSplit, renderPartySplitPreview,
    addXpToData, applyPartySplit
});
