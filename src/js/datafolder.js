// js/datafolder.js — the characters folder (File > Characters folder…).
// By default the characters are kept on this computer; a folder inside OneDrive, Dropbox or
// Google Drive makes them follow the player between computers. The main process does the moving
// and remembers the choice (main.ts: data-folder-info, choose-data-folder, set-data-folder).

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, registerModalCloser, sheetConfirm, sheetToast } from './state.js';
import { renderStatusStrip } from './combat.js';
import { updateXPDisplay } from './xp-loot.js';
import { partyData, setPartyData } from './party.js';
import { applyLevelsLock, closeFileMenu, loadCharacterToUI, loadRoster, saveQueue } from './app.js';
import { patchHtml } from './morph.js';


export function dataFolderAvailable() { return Boolean(window.api && typeof window.api.dataFolderInfo === 'function'); }

export async function openDataFolderModal() {
    if (typeof closeFileMenu === 'function') closeFileMenu(false);
    let m = document.getElementById('datafolder-modal');
    if (!m) {
        m = document.createElement('div');
        m.id = 'datafolder-modal';
        m.className = 'notes-form-wrap';
        m.addEventListener('click', e => { if (e.target === m) closeDataFolderModal(); });
        document.body.appendChild(m);
    }
    m.style.display = 'flex';
    m.innerHTML = `<div class="card datafolder-card" role="dialog" aria-modal="true" aria-labelledby="datafolder-title" data-on-click="event.stopPropagation();">
        <div class="panel-head"><h2 id="datafolder-title">Characters folder</h2>
            <button type="button" class="icon-btn" data-on-click="closeDataFolderModal()" aria-label="Close">${getIcon('close', 15)}</button></div>
        <div id="datafolder-body"><div class="ledger-note">Loading…</div></div>
    </div>`;
    await renderDataFolder();
}
export function closeDataFolderModal() {
    const m = document.getElementById('datafolder-modal');
    if (m) m.style.display = 'none';
}
if (typeof registerModalCloser === 'function') registerModalCloser('datafolder-modal', closeDataFolderModal);

export async function renderDataFolder(message = '') {
    const box = document.getElementById('datafolder-body');
    if (!box) return;
    if (!dataFolderAvailable()) { box.innerHTML = '<div class="ledger-note">This needs the updated app: rebuild it (or start it again with npm start).</div>'; return; }
    let info;
    try { info = await window.api.dataFolderInfo(); } catch (err) { patchHtml(box, `<div class="ledger-note">Could not read the folder: ${escapeHtml(err?.message || String(err))}</div>`); return; }
    patchHtml(box, `
        ${message ? `<div class="ledger-note datafolder-msg">${escapeHtml(message)}</div>` : ''}
        ${info.missing ? `<div class="ledger-note datafolder-warn">Your chosen folder could not be found when the sheet started:<br><code>${escapeHtml(info.missing)}</code><br>Is OneDrive, Dropbox or Google Drive running and signed in? The folder on this computer is used meanwhile. Choose the folder again once it is back.</div>` : ''}
        <div class="datafolder-now">
            <span class="eyebrow">Your characters are kept in</span>
            <code class="datafolder-path">${escapeHtml(info.charactersFolder)}</code>
            <span class="sub-caption">${info.count} character${info.count === 1 ? '' : 's'}${info.isDefault ? ' · on this computer only (the default)' : ' · your chosen folder'}</span>
        </div>
        <div class="arc-actions">
            <button type="button" class="btn btn-sm btn-accent" data-on-click="chooseDataFolder()">Choose another folder…</button>
            <button type="button" class="btn btn-sm" data-on-click="openDataFolder()">Open the folder</button>
            ${info.isDefault ? '' : '<button type="button" class="btn btn-sm" data-on-click="useDefaultDataFolder()">Back to this computer only</button>'}
        </div>
        <details class="arc-rules" open><summary>Using it on several computers</summary>
            <p class="sub-caption">Choose a folder inside OneDrive, Dropbox or Google Drive (for example <em>OneDrive\\Mystara</em>) on each computer. The sheet keeps a <em>characters</em> folder and the party file there, so they follow you.</p>
            <p class="sub-caption">On the first computer, copy your characters there. On the next one, choose the same folder and use the characters already in it.</p>
            <p class="sub-caption">Have the sheet open on one computer at a time, and let the cloud finish syncing before you open it on the other. If a character was changed elsewhere in the meantime, that version is kept in its History before your save replaces it.</p>
            <p class="sub-caption">Backups stay on each computer (<code>${escapeHtml(info.backupsFolder)}</code>).</p>
        </details>`);
}

export async function chooseDataFolder() {
    if (!dataFolderAvailable()) return;
    let pick;
    try { pick = await window.api.chooseDataFolder(); } catch (err) { return renderDataFolder(`Could not open the folder window: ${err?.message || err}`); }
    if (!pick) return;
    if (pick.same) return renderDataFolder('That is already the folder in use.');
    const info = await window.api.dataFolderInfo();
    let bring;
    if (pick.count === 0) {
        if (!(await sheetConfirm(`Keep your characters in\n${pick.folder}\\characters ?\n\nYour ${info.count} character${info.count === 1 ? '' : 's'}${pick.hasParties ? '' : ' and parties'} are copied there. The copies here stay as they are, as a safety copy.`, 'Copy and use it'))) return;
        bring = true;
    } else {
        const choice = await dataFolderChoice(pick, info);
        if (!choice) return;
        bring = choice === 'merge';
    }
    await switchDataFolder(pick.folder, bring);
}
// The folder already holds characters (another computer's): use them, or add this computer's too.
export function dataFolderChoice(pick, info) {
    return new Promise(resolve => {
        const m = document.getElementById('datafolder-body');
        if (!m) return resolve(null);
        m.innerHTML = `
            <div class="datafolder-now">
                <span class="eyebrow">This folder already has characters</span>
                <code class="datafolder-path">${escapeHtml(pick.folder)}\\characters</code>
                <span class="sub-caption">${pick.count} character${pick.count === 1 ? '' : 's'} there; ${info.count} in the folder used now.</span>
            </div>
            <div class="datafolder-choices">
                <button type="button" class="btn btn-sm btn-accent" data-c="use">Use the characters there</button>
                <span class="sub-caption">For a second computer: you see the same characters as on the first.</span>
                <button type="button" class="btn btn-sm" data-c="merge">Use them, and add mine too</button>
                <span class="sub-caption">This computer's characters are copied in; one that is in both places is replaced only by a newer copy.</span>
                <button type="button" class="btn btn-sm" data-c="">Cancel</button>
            </div>`;
        m.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => resolve(b.dataset.c || null)));
    });
}
export async function useDefaultDataFolder() {
    if (!(await sheetConfirm('Go back to keeping the characters on this computer only?\n\nThe characters in your chosen folder are copied back here (a character in both places is replaced only by a newer copy). The chosen folder is left as it is.', 'Back to this computer'))) return;
    await switchDataFolder(null, true);
}

export async function switchDataFolder(folder, bring) {
    // Everything typed so far is written to the folder in use first.
    try { if (typeof debouncedSave?.flush === 'function') debouncedSave.flush(); if (typeof saveQueue !== 'undefined') await saveQueue; } catch (e) { console.error(e); }
    let res;
    try { res = await window.api.setDataFolder(folder, Boolean(bring)); }
    catch (err) { return renderDataFolder(`Could not use that folder: ${String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); }
    // Show the character on screen from the new folder if it is there; otherwise an empty sheet.
    try {
        const list = await window.api.getCharactersList();
        if (currentFileName && list.some(c => c.id === currentFileName)) {
            const data = await window.api.loadCharacterData(currentFileName);
            loadCharacterToUI(data);
        } else if (currentCharacter) {
            currentCharacter = null;
            currentFileName = null;
            const del = document.getElementById('delete-char-btn'); if (del) del.style.display = 'none';
            const nameEl = document.getElementById('char-name'); if (nameEl) nameEl.value = '';
            document.querySelectorAll('input.stat-input').forEach(input => { input.value = ''; });
            if (typeof updateXPDisplay === 'function') updateXPDisplay();
            if (typeof applyLevelsLock === 'function') applyLevelsLock();
            if (typeof renderStatusStrip === 'function') renderStatusStrip();
        }
        await loadRoster();
        if (typeof partyData !== 'undefined') setPartyData({ parties: [], activeId: null });    // re-read from the new folder when opened
    } catch (err) { console.error(err); }
    const parts = [];
    if (bring && res.copied) parts.push(`${res.copied} character${res.copied === 1 ? '' : 's'} copied`);
    if (bring && res.kept) parts.push(`${res.kept} already there and newer, kept`);
    await renderDataFolder(`Now using this folder: ${res.count} character${res.count === 1 ? '' : 's'}${parts.length ? ` (${parts.join(', ')})` : ''}.`);
    if (typeof sheetToast === 'function') sheetToast('Characters folder changed.', { ms: 4000 });
}

// At start: say so if the chosen folder was not there (the cloud drive not ready yet).
setTimeout(async () => {
    if (!dataFolderAvailable()) return;
    try {
        const info = await window.api.dataFolderInfo();
        if (info.missing && typeof sheetToast === 'function') sheetToast('Your characters folder was not found (is the cloud drive running?). The folder on this computer is used for now.', { action: 'Details', onAction: openDataFolderModal, ms: 12000 });
    } catch (e) { /* older app */ }
}, 1200);


// The data folder, opened in Explorer.
export function openDataFolder() {
    if (window.api && window.api.openDataFolder) window.api.openDataFolder();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    dataFolderAvailable, openDataFolderModal, closeDataFolderModal, renderDataFolder, chooseDataFolder,
    dataFolderChoice, useDefaultDataFolder, switchDataFolder, openDataFolder
});
