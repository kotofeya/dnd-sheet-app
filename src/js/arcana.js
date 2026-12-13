import { renderMentorCard } from './warrior.js';
import { requestRollResult, notesFormModal } from './notes.js';
import { schoolDeskHtml, deskFilter } from './arcana-desk.js';
// js/arcana.js — the Arcana tab for wizards (GAZ3 The Principalities of Glantri): paying for
// things, the Brotherhood of the Radiance, the mentor, and drawing the tab's sections.
// The other parts: arcana-rules.js (the rules and the arcana record), arcana-school.js (the
// secret crafts and the Great School), arcana-research.js (research, enchanting, the library),
// arcana-data.js (the tables).

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { clampInt, debouncedSave, escapeHtml, jsStr, safeSetVal, sheetConfirm, toRoman } from './state.js';
import { updateCombatVitals } from './combat.js';
import { renderSpellbooks } from './magic.js';
import { syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { GAZ3, RADIANCE_BODY_PARTS, RADIANCE_RANKS, RADIANCE_RULES } from './arcana-data.js';
import {
    arcanaShows, arcanaState, arcaneLevel, arcIntScore, currentCraft, fmtDc, isArcaneCharacter,
    isArcaneWarrior, libraryTotal, meditationBonus, RADIANCE_SPELL_IDS, radianceRank, researchCalc,
    schoolHasCourse
} from './arcana-rules.js';
import {
    addCraftBookEntry, addCraftMasteryXp, addTaughtSpells, adjustCraftStudy, adjustRunesToday,
    arcanaTimePassed, cancelCraftStudy, checkCourseCompletion, deleteCraftBookEntry, dropCourse,
    finishCourseNow, finishCraftStudy, forgetCraftAbility, gainCraftByDuel, removeCompletedCourse,
    renderCraftCard, renderSchoolCard, resetCraftUses, setCompanionField, setCraftField, setCraftOrder,
    setSchoolField, startCourse, startCraftStudy, toggleCraftUse, toggleSpellCombination
} from './arcana-school.js';
import {
    addResearchedSpell, addResearchedSpellToLibrary, addResearchProject, countResearchedSpells,
    deleteResearch, editLibraryBook, libraryCanTakeResearch, renderResearchCard, reopenResearch,
    researchTimePassed, resolveResearch, setLibrary, setWizardXp, studyLibraryBook, updateResearch,
    wizardXpOn, workResearchDay
} from './arcana-research.js';
import { PAY_SOURCES, paySourceFunds, paySourceWallets, spendCoins } from './holdings.js';
import { gazMaybeLinkHtml } from './atlas.js';
import { switchTab, syncTabAria } from './app.js';
import { patchHtml } from './morph.js';


// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

export function arcanaSave(rerender = true) {
    if (typeof debouncedSave === 'function') debouncedSave();
    if (rerender) renderArcana();
}
export function arcanaLog(text, data = {}) {
    if (typeof addChronicleEntry === 'function') addChronicleEntry('arcana', text, data);
}

// ---- Paying for research and study (js/holdings.js money helpers) -------------------------
// Research and Secret Craft fees are taken from the purse (or vault) as the days are worked.
export function arcanaPaySource() {
    const a = currentCharacter?.arcana;
    const ok = typeof PAY_SOURCES !== 'undefined' && PAY_SOURCES.some(p => p[0] === a?.paySource);
    // Default: the purse, then the vault (a wizard's gold mostly sits at home).
    return ok ? a.paySource : 'purseFirst';
}
export function arcanaCanPay() { return typeof paySourceWallets === 'function' && typeof spendCoins === 'function'; }
export function arcanaFunds() { return arcanaCanPay() ? paySourceFunds(arcanaPaySource()) : Infinity; }
// gp > 0: take it (false if there is not enough); gp < 0: give it back (a correction).
export function arcanaCharge(gp) {
    gp = Math.round(Number(gp) || 0);
    if (!gp || !arcanaCanPay()) return true;
    const src = arcanaPaySource();
    if (gp < 0) {
        const w = paySourceWallets(src)[0];
        w.gp = (Number(w.gp) || 0) - gp;
    } else {
        if (paySourceFunds(src) + 1e-9 < gp) return false;
        let due = gp * 100;
        for (const w of paySourceWallets(src)) { if (due <= 0) break; due = spendCoins(w, due); }
    }
    if (typeof syncInventoryUI === 'function') { try { syncInventoryUI(); } catch (e) { console.error(e); } }
    return true;
}
export function setArcanaPaySource(src) {
    const a = arcanaState(); if (!a) return;
    a.paySource = String(src || 'purse');
    arcanaSave();
}
export function arcanaPayLine() {
    if (!arcanaCanPay()) return '';
    const cur = arcanaPaySource();
    return `<label class="arc-check arc-pay" title="Research costs and study fees are taken from here as the days are worked">Pay from <select class="stat-input arc-input" data-on-change="setArcanaPaySource(this.value)">${PAY_SOURCES.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="sub-caption" style="margin: 0;">holds ${fmtDc(Math.floor(arcanaFunds()))}</span></label>`;
}
export function arcanaNoMoney(need) {
    const where = { purse: 'Your purse holds', vault: 'Your vault holds' }[arcanaPaySource()] || 'Your purse and vault together hold';
    return `${where} only ${fmtDc(Math.floor(arcanaFunds()))}, and ${fmtDc(need)} is needed.`;
}


// Show the Arcana tab only for characters who cast magic-user spells.
export function updateArcanaTabVisibility() {
    const btn = document.getElementById('btn-tab-arcana');
    if (!btn) return;
    const show = Boolean(currentCharacter) && isArcaneCharacter();
    syncTabAria();
    const tab = document.getElementById('tab-arcana');
    if (!show && tab && tab.classList.contains('active-tab') && typeof switchTab === 'function') switchTab('tab-overview');
}

// ---------------------------------------------------------------------------
// The Radiance
// ---------------------------------------------------------------------------

export function setRadianceField(field, value) {
    const a = arcanaState(); if (!a) return;
    if (field === 'member') {
        a.radiance.member = Boolean(value);
        arcanaLog(value ? 'Joined the Brotherhood of the Radiance.' : 'Left the Brotherhood of the Radiance.');
    } else {
        a.radiance[field] = String(value || '').slice(0, 200);
    }
    arcanaSave();
}
export function adjustRads(delta) {
    const a = arcanaState(); if (!a) return;
    a.radiance.rads = Math.max(0, a.radiance.rads + delta);
    arcanaSave();
}
// Retain Power: store 1d20 rads. Above your level each excess rad gives a 1% chance of
// 2 hp damage per excess rad and the rotting disease, checked when the spell is cast.
export async function castRetainPower() {
    const a = arcanaState(); if (!a) return;
    const roll = await requestRollResult('Retain Power',20,'Rads gained. If you exceed your safe limit, enter a second check before applying any changes.');
    if (roll === null) return;
    const excess = Math.max(0, a.radiance.rads + roll - arcaneLevel());
    const check = excess ? await requestRollResult('Radiance overload',100,`Over the safe limit by ${excess}. A result of ${excess} or less causes rot and ${2*excess} damage.`) : null;
    if (excess && check === null) return;
    const part = excess && check <= excess ? await chooseRotPart(a) : '';
    if (part === null) return;
    a.radiance.rads += roll;
    if (part) a.radiance.rotted.push(part);
    let text = `Retain Power: +${roll} rads (now ${a.radiance.rads}).`;
    if (excess > 0) {
        if (check <= excess) {
            const dmg = 2 * excess;
            const hp = currentCharacter.hitPoints || (currentCharacter.hitPoints = { current: 0, maximum: 0 });
            hp.current = (Number(hp.current) || 0) - dmg;
            safeSetVal('hp-current', hp.current);
            if (typeof updateCombatVitals === 'function') updateCombatVitals();
            text += ` Over the safe limit by ${excess}: rolled ${check} ≤ ${excess}, took ${dmg} damage${part ? ` and the rot struck the ${part.toLowerCase()}` : ''}.`;
        } else {
            text += ` Over the safe limit by ${excess} (rolled ${check}, no harm).`;
        }
    }
    arcanaLog(text, { rads: a.radiance.rads });
    arcanaSave();
}
async function chooseRotPart(a) {
    const owner = currentCharacter;
    const free = RADIANCE_BODY_PARTS.filter(p => !a.radiance.rotted.includes(p));
    if (!free.length) return '';
    const result = await notesFormModal({ title:'Radiance rot', okText:'Apply', fields:[
        { key:'part', label:'Affected body part', type:'select', wide:true, options:free.map(value => ({value,label:value})) }
    ] });
    return owner === currentCharacter && free.includes(result?.part) ? result.part : null;
}
export function spendRads() {
    const a = arcanaState(); if (!a) return;
    const input = document.getElementById('radiance-spend');
    const n = Math.max(0, Math.trunc(Number(input?.value) || 0));
    const purpose = document.getElementById('radiance-spend-for')?.value || 'Control Destiny';
    if (!n) return;
    const spent = Math.min(n, a.radiance.rads);
    a.radiance.rads -= spent;
    arcanaLog(`${purpose}: spent ${spent} rads (${a.radiance.rads} left).`, { rads: a.radiance.rads, spent });
    arcanaSave();
}
// Every use of a Radiance spell carries a 1% chance of rot.
export async function checkRadianceCorruption() {
    const a = arcanaState(); if (!a) return;
    const roll = await requestRollResult('Radiance corruption',100,'A result of 1 causes rot.');
    if (roll === null) return;
    let text;
    if (roll === 1) {
        const part = await chooseRotPart(a);
        if (part === null) return;
        if (part) a.radiance.rotted.push(part);
        text = part ? `Radiance corruption check: rolled 01. The rot strikes the ${part.toLowerCase()}.` : 'Radiance corruption check: rolled 01, and the whole body is already affected.';
    } else {
        text = `Radiance corruption check: rolled ${String(roll).padStart(2, '0')}, no harm.`;
    }
    arcanaLog(text, { roll });
    arcanaSave();
    const msg = document.getElementById('radiance-msg');
    if (msg) msg.textContent = text;
}
export function toggleRotPart(part, on) {
    const a = arcanaState(); if (!a) return;
    a.radiance.rotted = a.radiance.rotted.filter(p => p !== part);
    if (on) a.radiance.rotted.push(part);
    arcanaSave();
}
export function toggleRadianceSpell(id, on) {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!Array.isArray(book.knownSpellIds)) book.knownSpellIds = [];
    book.knownSpellIds = book.knownSpellIds.filter(x => x !== id);
    if (on) book.knownSpellIds.push(id);
    const sp = GlobalSpellsDatabase[id];
    if (sp) arcanaLog(on ? `Discovered the Radiance spell ${sp.name}.` : `Removed ${sp.name} from the spellbook.`);
    if (typeof renderSpellbooks === 'function') renderSpellbooks();
    arcanaSave();
}

export function renderRadianceCard() {
    const a = arcanaState();
    const r = a.radiance;
    const level = arcaneLevel();
    const head = `
        <div class="panel-head">
            <h2>The Radiance</h2>
            <label class="arc-check"><input type="checkbox" ${r.member ? 'checked' : ''} data-on-change="setRadianceField('member', this.checked)"> Brother of the Radiance</label>
        </div>`;
    if (!r.member) {
        return `<div class="card" id="arcana-radiance-card">${head}
            <p class="sub-caption">A magical power radiating from beneath Glantri City enhances the spells of those who know its secret and may, at the very end, open the way to Immortality in the Sphere of Energy. Only noble wizards of the Brotherhood can draw on it, through spells they must research themselves.</p>
            <div class="arc-source">${escapeHtml(GAZ3)}, pp. 68, 77-79</div></div>`;
    }
    const rank = radianceRank();
    const rankInfo = RADIANCE_RANKS.find(x => x.rank === rank);
    const title = currentCharacter?.dominion?.nobility?.title || '';
    const excess = Math.max(0, r.rads - level);
    const glowing = r.rads >= 12;
    const known = new Set((currentCharacter.spellbook?.knownSpellIds) || []);
    const spellsHtml = RADIANCE_SPELL_IDS.map(id => {
        const sp = GlobalSpellsDatabase[id];
        if (!sp) return '';
        return `
        <div class="arc-ability${known.has(id) ? ' learned' : ''}">
            <div class="arc-row-head">
                <button type="button" class="arc-name" data-on-click="this.closest('.arc-ability').classList.toggle('open')">${escapeHtml(sp.name)} <span class="eyebrow">Level ${sp.level}</span></button>
                <label class="arc-check"><input type="checkbox" ${known.has(id) ? 'checked' : ''} data-on-change="toggleRadianceSpell('${jsStr(id)}', this.checked)"> In spellbook</label>
            </div>
            <div class="arc-text">${escapeHtml(`Range: ${sp.range}. Duration: ${sp.duration}. ${sp.description}`)}</div>
        </div>`;
    }).join('');
    const rotCount = r.rotted.length;
    return `
    <div class="card" id="arcana-radiance-card">
        ${head}
        <div class="tally" style="margin-bottom: 10px;">
            <span>Title <strong>${escapeHtml(title || 'none')}</strong></span>
            ${rank ? `<span>Call upon Radiance <strong>+${rank} caster level${rank > 1 ? 's' : ''}</strong> or <strong>+${rank * 10}%</strong> range, duration or area</span>
                <span>Draw within <strong>${rankInfo.callRange} miles</strong> of the capital or your receptacle</span>
                <span>Summon Radiance range <strong>${24 * rank} miles</strong></span>`
                : '<span>Set a noble title (Baron to Prince) on the Dominion tab to draw on the Radiance.</span>'}
        </div>
        <div class="arc-fields">
            <label class="arc-field"><span class="eyebrow">Receptacle</span><input type="text" class="stat-input arc-input" value="${escapeHtml(r.receptacle || '')}" placeholder="Crystal of 4,000 cn+ in your dominion" data-on-change="setRadianceField('receptacle', this.value)"></label>
        </div>
        <div class="arc-panel${excess ? ' arc-warn' : ''}">
            <div class="arc-row-head"><strong>Stored power</strong>
                <span class="arc-actions" style="margin: 0;"><button type="button" class="btn btn-sm" data-on-click="adjustRads(-1)">-</button><strong style="min-width: 40px; text-align: center; font-size: 1.2rem;">${r.rads}</strong><span class="eyebrow">rads</span><button type="button" class="btn btn-sm" data-on-click="adjustRads(1)">+</button></span></div>
            <p class="sub-caption" style="margin: 6px 0;">Safe limit: <strong>${level}</strong> (your level).${excess ? ` <span style="color: var(--danger);">${excess} over: each Retain Power has a ${excess}% chance of ${2 * excess} damage and the rot.</span>` : ''}${glowing ? ' <strong>You glow an eerie blue</strong> (12+ rads; cannot be dispelled).' : ''}</p>
            <div class="arc-actions">
                <button type="button" class="btn btn-sm btn-accent" data-on-click="castRetainPower()">Retain Power · Enter d20</button>
                <input type="number" id="radiance-spend" class="stat-input arc-input" min="0" placeholder="Rads" style="max-width: 90px;">
                <select id="radiance-spend-for" class="stat-input arc-input" style="max-width: 170px;"><option>Control Destiny</option><option>Discharge</option><option>Transcend Life Force</option><option>Other</option></select>
                <button type="button" class="btn btn-sm" data-on-click="spendRads()">Spend</button>
            </div>
            <p class="sub-caption" style="margin: 6px 0 0;">Control Destiny: 1 rad per point a roll is changed, at least 5 rads each time. Discharge: a 20d6 blast, its cloud spreading 200 yards per rad. Transcend Life Force needs 50 rads.</p>
        </div>
        <div class="arc-panel">
            <div class="arc-row-head"><strong>The rot</strong><span class="eyebrow">${rotCount} / 10 parts affected</span></div>
            <div class="arc-rot">${RADIANCE_BODY_PARTS.map(p => `<label class="arc-check"><input type="checkbox" ${r.rotted.includes(p) ? 'checked' : ''} data-on-change="toggleRotPart('${jsStr(p)}', this.checked)"> ${escapeHtml(p)}</label>`).join('')}</div>
            <div class="arc-actions"><button type="button" class="btn btn-sm" data-on-click="checkRadianceCorruption()">Corruption check · Enter d100</button><span id="radiance-msg" class="sub-caption" style="margin: 0;"></span></div>
            ${rotCount >= 10 ? `<p class="sub-caption" style="color: var(--danger);">The whole body is affected: the wizard becomes ${level >= 21 ? 'a lich' : 'a zombie-like creature (1 HD per level)'}.</p>` : ''}
        </div>
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Radiance spells</span><span class="eyebrow">found only through research and quests</span></div>
        ${spellsHtml}
        <details class="arc-rules"><summary>The Radiance and the Brotherhood</summary><ul>${RADIANCE_RULES.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></details>
        <div class="arc-source">${escapeHtml(GAZ3)}, pp. 68, 77-79</div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Arcane Warrior: mentor and pact (Mystara Extra Rules Compendium)
// ---------------------------------------------------------------------------
// Mentor records and study outcomes live with the Arcane Warrior rules.
// Tab
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Optional sections. Not every wizard is part of the Great School (and its secret crafts), and
// the Radiance is a secret few know of: both stay hidden unless switched on (or already in use).
// ---------------------------------------------------------------------------
export async function setArcanaSection(key, on) {
    const a = arcanaState(); if (!a) return;
    if (!on && key === 'radiance' && a.radiance.member && !(await sheetConfirm('Hide the Radiance? Nothing is lost: switch it on again to see it.', 'Hide'))) { renderArcana(); return; }
    if (!a.sections || typeof a.sections !== 'object') a.sections = {};
    a.sections[key] = Boolean(on);
    arcanaSave();
}
export function setArcanaSchoolView(view) {
    const a = arcanaState(); if (!a) return;
    a.schoolView = view === 'craft' ? 'craft' : 'school';
    arcanaSave();
}
// The Great School and its secret crafts in one card, as two views.
export function renderGlantriCard() {
    const a = arcanaState();
    const view = a.schoolView === 'craft' ? 'craft' : 'school';
    const craft = currentCraft();
    const inner = view === 'craft' ? renderCraftCard() : renderSchoolCard();
    const inset = inner
        .replace(/^\s*<div class="card" id="[^"]+">/, '<div class="arc-inset">')
        .replace('<h2>Great School of Magic</h2>', '<h3 class="arc-inset-title">Your place at the School</h3>')
        .replace('<h2>Secret Craft</h2>', '<h3 class="arc-inset-title">Secret order</h3>');
    const tab = (id, label) => `<button type="button" role="tab" aria-selected="${view === id}" class="arc-view${view === id ? ' on' : ''}" data-on-click="setArcanaSchoolView('${jsStr(id)}')">${label}</button>`;
    return `
    <div class="card" id="arcana-glantri-card">
        <div class="panel-head">
            <h2>Great School of Magic</h2>
            <div class="arc-views" role="tablist" aria-label="Great School of Magic">
                ${tab('school', 'School &amp; courses')}
                ${tab('craft', `Secret craft${craft ? `: ${escapeHtml(craft.name)}` : ''}`)}
            </div>
        </div>
        ${schoolDeskHtml(a)}
        ${inset}
    </div>`;
}
export function renderArcanaSections() {
    const a = arcanaState();
    const box = (key, label, hint) => `<label class="arc-check" title="${escapeHtml(hint)}"><input type="checkbox" ${arcanaShows(key) ? 'checked' : ''} data-on-change="setArcanaSection('${jsStr(key)}', this.checked)"> ${label}</label>`;
    return `
    <details class="arc-sections">
        <summary>Optional sections</summary>
        <div class="arc-sections-body">
            ${box('school', 'Great School of Magic and the secret crafts', 'For students and graduates of the Great School of Magic of Glantri (GAZ3)')}
            ${box('radiance', 'The Radiance', 'Only for those who know the secret (GAZ3)')}
            <span class="sub-caption">Hidden sections keep everything entered in them.</span>
        </div>
    </details>`;
}

export function renderArcana() {
    updateArcanaTabVisibility();
    const root = document.getElementById('arcana-root');
    if (!root || !currentCharacter) return;
    if (!isArcaneCharacter()) { root.innerHTML = ''; return; }
    arcanaState();
    // Keep what the user is typing in a field across a re-render.
    const active = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : null;
    if (isArcaneWarrior()) {
        patchHtml(root, renderMentorCard() + renderResearchCard());
    } else {
        checkCourseCompletion();
        patchHtml(root, (arcanaShows('school') ? renderGlantriCard() : '') + renderResearchCard()
            + (arcanaShows('radiance') ? renderRadianceCard() : '') + renderArcanaSections());
    }
    deskFilter('research-archive');
    deskFilter('research-books');
    if (active) { const el = document.getElementById(active); if (el) el.focus(); }
}


// Library dialog: a spell ticked or unticked, and the running cost (100 gp per spell level).
export function toggleLibPick(id, on) {
    if (!window.__libPick) return;
    window.__libPick[on ? 'add' : 'delete'](id);
    const sum = document.getElementById('lib-pick-sum');
    if (sum) sum.textContent = [...window.__libPick].reduce((t, x) => t + 100 * ((window.__libPickLvl || {})[x] || 0), 0).toLocaleString('en-US') + ' gp';
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    arcanaSave, arcanaLog, arcanaPaySource, arcanaCanPay, arcanaFunds, arcanaCharge, setArcanaPaySource,
    arcanaPayLine, arcanaNoMoney, updateArcanaTabVisibility, setRadianceField, adjustRads,
    castRetainPower, spendRads, checkRadianceCorruption, toggleRotPart,
    toggleRadianceSpell, renderRadianceCard, setArcanaSection, setArcanaSchoolView, renderGlantriCard,
    renderArcanaSections, renderArcana, toggleLibPick
});
