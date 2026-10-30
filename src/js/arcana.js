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
import { switchTab } from './app.js';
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
export const arcRoll = sides => 1 + Math.floor(Math.random() * sides);

// Show the Arcana tab only for characters who cast magic-user spells.
export function updateArcanaTabVisibility() {
    const btn = document.getElementById('btn-tab-arcana');
    if (!btn) return;
    const show = Boolean(currentCharacter) && isArcaneCharacter();
    btn.style.display = show ? '' : 'none';
    const tab = document.getElementById('tab-arcana');
    if (!show && tab && tab.classList.contains('active-tab') && typeof switchTab === 'function') switchTab('tab-core');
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
export function castRetainPower() {
    const a = arcanaState(); if (!a) return;
    const roll = arcRoll(20);
    a.radiance.rads += roll;
    const level = arcaneLevel();
    const excess = Math.max(0, a.radiance.rads - level);
    let text = `Retain Power: +${roll} rads (now ${a.radiance.rads}).`;
    if (excess > 0) {
        const check = arcRoll(100);
        if (check <= excess) {
            const dmg = 2 * excess;
            const hp = currentCharacter.hitPoints || (currentCharacter.hitPoints = { current: 0, maximum: 0 });
            hp.current = (Number(hp.current) || 0) - dmg;
            safeSetVal('hp-current', hp.current);
            if (typeof updateCombatVitals === 'function') updateCombatVitals();
            const part = rotRandomPart();
            text += ` Over the safe limit by ${excess}: rolled ${check} ≤ ${excess}, took ${dmg} damage${part ? ` and the rot struck the ${part.toLowerCase()}` : ''}.`;
        } else {
            text += ` Over the safe limit by ${excess} (rolled ${check}, no harm).`;
        }
    }
    arcanaLog(text, { rads: a.radiance.rads });
    arcanaSave();
}
export function rotRandomPart() {
    const a = arcanaState();
    const free = RADIANCE_BODY_PARTS.filter(p => !a.radiance.rotted.includes(p));
    if (!free.length) return null;
    const part = free[Math.floor(Math.random() * free.length)];
    a.radiance.rotted.push(part);
    return part;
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
export function checkRadianceCorruption() {
    const a = arcanaState(); if (!a) return;
    const roll = arcRoll(100);
    let text;
    if (roll === 1) {
        const part = rotRandomPart();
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
                <button type="button" class="btn btn-sm btn-accent" data-on-click="castRetainPower()">Cast Retain Power (+1d20)</button>
                <input type="number" id="radiance-spend" class="stat-input arc-input" min="0" placeholder="Rads" style="max-width: 90px;">
                <select id="radiance-spend-for" class="stat-input arc-input" style="max-width: 170px;"><option>Control Destiny</option><option>Discharge</option><option>Transcend Life Force</option><option>Other</option></select>
                <button type="button" class="btn btn-sm" data-on-click="spendRads()">Spend</button>
            </div>
            <p class="sub-caption" style="margin: 6px 0 0;">Control Destiny: 1 rad per point a roll is changed, at least 5 rads each time. Discharge: a 20d6 blast, its cloud spreading 200 yards per rad. Transcend Life Force needs 50 rads.</p>
        </div>
        <div class="arc-panel">
            <div class="arc-row-head"><strong>The rot</strong><span class="eyebrow">${rotCount} / 10 parts affected</span></div>
            <div class="arc-rot">${RADIANCE_BODY_PARTS.map(p => `<label class="arc-check"><input type="checkbox" ${r.rotted.includes(p) ? 'checked' : ''} data-on-change="toggleRotPart('${jsStr(p)}', this.checked)"> ${escapeHtml(p)}</label>`).join('')}</div>
            <div class="arc-actions"><button type="button" class="btn btn-sm" data-on-click="checkRadianceCorruption()">Used a Radiance spell: roll 1%</button><span id="radiance-msg" class="sub-caption" style="margin: 0;"></span></div>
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
export function setMentorField(field, value) {
    const a = arcanaState(); if (!a) return;
    const m = a.mentor;
    if (field === 'dead' || field === 'freed') {
        m[field] = Boolean(value);
        if (field === 'freed' && value) arcanaLog(`Freed from the pact with ${m.name || 'the mentor'} (final gift of at least 30,000 gp).`);
        if (field === 'dead' && value) arcanaLog(`Mentor ${m.name || ''} died. Magical progress stops until a new mentor is found.`);
    } else {
        m[field] = String(value || '').slice(0, 300);
    }
    arcanaSave();
}
export function addMentorSpell() {
    const a = arcanaState(); if (!a) return;
    const name = (document.getElementById('mentor-spell-name')?.value || '').trim();
    const level = clampInt(document.getElementById('mentor-spell-level')?.value, 1, 9, 1);
    if (!name) return;
    a.mentor.spells.push({ id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: name.slice(0, 80), level, status: 'studying', days: 0 });
    arcanaSave();
}
export function resolveMentorSpell(id, learned) {
    const a = arcanaState(); if (!a) return;
    const sp = a.mentor.spells.find(x => x.id === id); if (!sp) return;
    sp.status = learned ? 'learned' : 'failed';
    let extra = '';
    if (learned) extra = addResearchedSpell({ name: sp.name, level: sp.level });
    arcanaLog(`${learned ? 'Learned' : 'Failed to learn'} ${sp.name} (level ${sp.level}) from ${a.mentor.name || 'the mentor'}.${extra}`);
    if (typeof renderSpellbooks === 'function') renderSpellbooks();
    arcanaSave();
}
export async function removeMentorSpell(id) {
    const a = arcanaState(); if (!a) return;
    const sp = a.mentor.spells.find(x => x.id === id); if (!sp) return;
    if (!(await sheetConfirm(`Remove ${sp.name} from the spells taught by your mentor?${sp.status === 'learned' ? ' It stays in your spellbook.' : ''}`, 'Remove'))) return;
    a.mentor.spells = a.mentor.spells.filter(x => x.id !== id);
    arcanaSave();
}
export function renderMentorCard() {
    const a = arcanaState();
    const m = a.mentor;
    const level = arcaneLevel();
    const fighterLevel = Number(currentCharacter.level) || 1;
    const start = Number(currentCharacter.arcaneWarriorStartLevel) || 9;
    const maxSpell = Math.max(0, arcIntScore() - 10);
    const rows = m.spells.map(sp => `
        <div class="arc-book-row">
            <span><strong>${escapeHtml(sp.name)}</strong> <span class="eyebrow">level ${sp.level}</span></span>
            <span class="eyebrow">Gift ${(1000 * sp.level).toLocaleString('en-US')} gp · ${7 + sp.level} days</span>
            ${sp.status === 'studying'
                ? `<button type="button" class="btn btn-sm btn-accent" data-on-click="resolveMentorSpell('${jsStr(sp.id)}', true)">Learned</button><button type="button" class="btn btn-sm" data-on-click="resolveMentorSpell('${jsStr(sp.id)}', false)">Failed</button>`
                : `<span class="tag" style="color: var(--${sp.status === 'learned' ? 'good' : 'danger'});">${sp.status === 'learned' ? 'Learned' : 'Failed'}</span>`}
            <button type="button" class="icon-btn danger" data-on-click="removeMentorSpell('${jsStr(sp.id)}')" title="Remove ${escapeHtml(sp.name)}" aria-label="Remove ${escapeHtml(sp.name)}">${getIcon('close', 13)}</button>
        </div>`).join('');
    return `
    <div class="card" id="arcana-mentor-card">
        <div class="panel-head">
            <h2>Mentor &amp; Pact</h2>
            <span class="eyebrow eyebrow-strong">Casts as a level ${toRoman(level)} magic-user</span>
        </div>
        <p class="sub-caption">An arcane warrior serves a mage as a knight serves a church: he protects his mentor and fights his enemies, and in return is housed, protected and taught. He learns only the spells his mentor teaches him.</p>
        <div class="arc-fields">
            <label class="arc-field"><span class="eyebrow">Mentor</span><input type="text" class="stat-input arc-input" value="${escapeHtml(m.name || '')}" placeholder="A mage of higher level than you" data-on-change="setMentorField('name', this.value)">${typeof gazMaybeLinkHtml === 'function' ? gazMaybeLinkHtml(m.name) : ''}</label>
            <label class="arc-field"><span class="eyebrow">Terms of the pact</span><input type="text" class="stat-input arc-input" value="${escapeHtml(m.pact || '')}" placeholder="Geas, gifts, quests, oaths..." data-on-change="setMentorField('pact', this.value)"></label>
        </div>
        <div class="tally" style="margin: 10px 0;">
            <span>Apprenticed at fighter level <strong>${start}</strong> (study: ${2 * start} weeks)</span>
            <span>Highest spell level <strong>${maxSpell}</strong> (Int − 10)</span>
            <span>Next magic-user level at fighter level <strong>${fighterLevel % 2 === start % 2 ? fighterLevel + 2 : fighterLevel + 1}</strong></span>
        </div>
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Spells from the mentor</span><span class="eyebrow">gift 1,000 gp per spell level · 1 week + 1 day per level, then the learning check</span></div>
        <div class="arc-book">${rows || '<div class="ledger-note">No spells taught yet.</div>'}</div>
        <div class="arc-actions">
            <input type="text" id="mentor-spell-name" class="stat-input arc-input" placeholder="Spell name" aria-label="Spell name" style="flex: 1;">
            <input type="number" id="mentor-spell-level" class="stat-input arc-input" min="1" max="${Math.max(1, maxSpell)}" value="1" style="max-width: 80px;" title="Spell level" aria-label="Spell level">
            <button type="button" class="btn btn-sm" data-on-click="addMentorSpell()">Begin learning</button>
        </div>
        ${level < 9 ? `<p class="sub-caption arc-note">Writing a spell without your mentor before magic-user level 9 risks a flawed formula: ${[1, 2, 3, 4, 5, 6].map(l => `${l * 5}% at level ${l}`).join(', ')}. A flawed spell is only found out when first cast.</p>` : ''}
        <div class="arc-fields" style="margin-top: 10px;">
            ${level >= 9 ? `<label class="arc-check"><input type="checkbox" ${m.freed ? 'checked' : ''} data-on-change="setMentorField('freed', this.checked)"> Freed from the pact (final gift of 30,000 gp or more)</label>` : ''}
            <label class="arc-check"><input type="checkbox" ${m.dead ? 'checked' : ''} data-on-change="setMentorField('dead', this.checked)"> Mentor has died</label>
        </div>
        ${m.dead && level < 9 && !m.freed ? '<p class="sub-caption arc-note" style="color: var(--danger);">Your mentor died before you reached magic-user level 9: your magic cannot advance until you swear to a new mentor, and fighter levels gained meanwhile do not count toward your spellcasting.</p>' : ''}
        ${m.freed ? '<p class="sub-caption arc-note">Free of the pact. Breaking it any other way makes your old mentor a sworn enemy.</p>' : ''}
        <p class="sub-caption arc-note">Arcane scrolls (with read magic) and magic-user items work for you, but always with a 10% chance of failing or malfunctioning.</p>
        <div class="arc-source">Mystara Extra Rules Compendium, Arcane Warrior</div>
    </div>`;
}

// ---------------------------------------------------------------------------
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
    castRetainPower, rotRandomPart, spendRads, checkRadianceCorruption, toggleRotPart,
    toggleRadianceSpell, renderRadianceCard, setMentorField, addMentorSpell, resolveMentorSpell,
    removeMentorSpell, renderMentorCard, setArcanaSection, setArcanaSchoolView, renderGlantriCard,
    renderArcanaSections, renderArcana, toggleLibPick
});
