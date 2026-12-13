import { warriorClass, warriorProgress, warriorRequirements } from './warrior-rules.js';
import { setRuleCampaigns } from './campaign-rules.js';
// js/app.js — the sheet itself: the tabs, the File menu, loading, saving and creating characters,
// the class, level and Immortal fields, and starting up (initApp, called by js/main.js).
// The character file's rules (upgrading old files, requirements) are in character-rules.js.

import { renderSheetEffects } from './effects.js';
import { renderOverview } from './overview.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    calculateModifier, clampInt, debouncedSave, escapeHtml, getClassOption, getCreatureStage,
    getPrimeRequisiteBonus, getThac0TableFor, getXpBonusClass, getXpTableFor, lowestXpFor, readXp,
    refreshOrnaments, registerModalCloser, safeHtml, safeSetText, safeSetVal, setSaveHandler,
    sheetAlert, sheetConfirm, sheetToast, writeXp, xpAwardCap
} from './state.js';
import {
    conDrainModifier, deityAlignmentWarning, getOverMaxScores, getUnmetMinScores, hasDivineCasting,
    newCharacterId, normalizeCharacter, UUID_RE
} from './character-rules.js';
import {
    addUnarmedCombatWeapons, getHpFormula, renderCombatManoeuvres, renderMassCombat, renderStatusStrip,
    renderTabJumps, updateCombatVitals
} from './combat.js';
import { renderWeaponFeatsGrid, syncWeaponFeatsUI, updateWeaponCostPreview } from './weapons.js';
import {
    getCasterProfiles, renderClassProficiencies, renderSpellbooks, renderTurnUndead, updateClassFeaturesDisplay
} from './magic.js';
import { syncSkillsUI } from './skills.js';
import {
    applyItemAbilityEffects, getEquippedSaveBonuses, migrateLegacyEquipment, syncPaperdollUI
} from './paperdoll.js';
import { syncInventoryUI, syncMovementLoadOptions } from './inventory.js';
import { updateSubClassDisplay, updateXPDisplay, updateXPPreview } from './xp-loot.js';
import { addChronicleEntry, openLevelUpDialog, renderChronicle } from './chronicle.js';
import { renderArcana } from './arcana.js';
import { renderDominion } from './dominion.js';
import { openCreationGuide } from './creation.js';
import { renderCompanions } from './companions.js';
import { renderArmyUnits } from './army.js';
import { renderBattleMagic } from './battlemagic.js';
import { renderHoldings } from './holdings.js';
import { renderAtlas } from './atlas.js';
import { renderGameClock } from './calendar.js';
import { isArcaneCharacter } from './arcana-rules.js';
import { renderTrainingPanel } from './training.js';
import { notesFormModal, syncNotesUI } from './notes.js';
import { patchHtml } from './morph.js';

// Depth is relative to the start of the tab so changes above it do not shift the bookmark.
const tabDepths=new Map();
function tabStart(panel) {
    return Math.max(0,window.scrollY+panel.getBoundingClientRect().top-sheetNavHeight()-12);
}
function rememberTabDepth() {
    const panel=document.querySelector('.tab-content.active-tab');
    if (!panel || !currentCharacter || !currentFileName || panel.id==='tab-map') return;
    if (!tabDepths.has(currentFileName)) tabDepths.set(currentFileName,new Map());
    tabDepths.get(currentFileName).set(panel.id,Math.max(0,window.scrollY-tabStart(panel)));
}
function restoreTabDepth(panel,leavingHeader) {
    if (!panel || panel.id==='tab-map') return;
    const depth=tabDepths.get(currentFileName)?.get(panel.id)||0;
    const top=leavingHeader || depth ? tabStart(panel)+depth : 0;
    window.scrollTo({top,behavior:'instant'});
}
function sectionAvailable(ch,id) {
    if (id === 'tab-arcana') return !!ch && isArcaneCharacter(ch);
    if (id === 'tab-spellbook') return !!ch && getCasterProfiles(ch).some(p =>
        p.notReadyNote || (p.type && p.slots?.length && Number(p.effectiveLevel)>0));
    return true;
}

// Decisions use saved records only. Rendering a tab can create empty default objects.
export function sheetTabVisible(ch,id) {
    if (id === 'tab-overview') return true;
    if (!sectionAvailable(ch,id)) return false;
    if (!ch) return true;
    const mode = ch.sheetSections?.[id];
    if (mode === 'show' || mode === 'hide') return mode === 'show';
    const any = list => Array.isArray(list) && list.some(Boolean);
    switch (id) {
        case 'tab-companions': return any(ch.companions) || any(ch.mounts);
        case 'tab-holdings': return any(ch.holdings) || any(ch.vessels);
        case 'tab-mass': return any(ch.armyUnits) || (Array.isArray(ch.companions) &&
            ch.companions.some(c => c?.kind === 'mercenary' && !['dead','dismissed'].includes(c.status)));
        case 'tab-map': return ['pins','areas','tokens'].some(key => any(ch.atlas?.[key]));
        case 'tab-dominion': {
            const defaults = {taxRate:1,payLiege:true,tithe:true,addXp:true};
            const populated = v => Array.isArray(v) ? any(v) : v && typeof v === 'object'
                ? Object.values(v).some(populated) : Boolean(v);
            return Object.entries(ch.dominion || {}).some(([k,v]) =>
                Object.hasOwn(defaults,k) ? v !== defaults[k] : populated(v));
        }
        default: return true;
    }
}

export async function editSheetSections() {
    const ch = currentCharacter;
    if (!ch) return sheetToast('Choose a character first.');
    document.getElementById('appearance-panel')?.hidePopover?.();
    const tabs = [...document.querySelectorAll('.tabs .tab-btn')].map(btn =>
        ({value:tabButtonTarget(btn),label:btn.dataset.pageLabel || btn.textContent.trim()}))
        .filter(t => sectionAvailable(ch,t.value));
    const prefs = ch.sheetSections || {};
    const fields = tabs.filter(t => t.value !== 'tab-overview').map(({value:key,label}) => ({
        key,label,type:'select',options:[
            {value:'auto',label:sheetTabVisible({...ch,sheetSections:null},key) ? 'Auto · visible' : 'Auto · hidden'},
            {value:'show',label:'Always show'}, {value:'hide',label:'Hide'}
        ]
    }));
    fields.push({ key:'empty',label:'Empty sections',type:'select', options:[
        {value:'auto',label:'Hide when empty'}, {value:'show',label:'Show all'}
    ] }, {key:'visit',label:'Open after saving',type:'select',options:[{value:'',label:'Stay here'},...tabs]});
    const result = await notesFormModal({title:'Sheet sections · '+ch.name,fields,values:prefs,okText:'Save sections',
        extraHtml:'<p class="sub-caption">Auto shows optional tabs when this character has records. Open a hidden tab once to add the first record. Hiding keeps all data. Empty sections include Overview panels, training and research.</p>'});
    if (!result || ch !== currentCharacter) return;
    const saved = Object.fromEntries(fields.filter(f => f.key !== 'visit' && ['show','hide'].includes(result[f.key]))
        .map(f => [f.key,result[f.key]]));
    for (const id of ['tab-spellbook','tab-arcana']) {
        if (!sectionAvailable(ch,id) && ['show','hide'].includes(prefs[id])) saved[id]=prefs[id];
    }
    if (Object.keys(saved).length) ch.sheetSections = saved;
    else delete ch.sheetSections;
    const active = document.querySelector('.tab-content.active-tab')?.id;
    renderOverview();
    renderTrainingPanel();
    if (result.visit) switchTab(result.visit);
    else if (!sheetTabVisible(ch,active)) switchTab('tab-overview');
    else if (['tab-arcana','tab-companions','tab-holdings','tab-inventory'].includes(active)) switchTab(active);
    syncTabAria();
    debouncedSave();
}

export function switchTab(tabId) {
    if (!sectionAvailable(currentCharacter,tabId)) tabId='tab-overview';
    try { if (document.getElementById(tabId)) localStorage.setItem('sheet-last-tab', tabId); } catch (e) { /* storage unavailable */ }
    try {
        const previous=document.querySelector('.tab-content.active-tab');
        const changing=previous && previous.id!==tabId;
        const leavingHeader=window.scrollY>0 || !!document.getElementById('sheet-section')?.offsetWidth;
        if (changing) rememberTabDepth();
        // 1. Hide every tab and clear the active marks
        document.querySelectorAll('.tab-content').forEach(tab => {
            tab.classList.remove('active-tab');
            tab.style.display = '';          // visibility comes from .active-tab in style.css
        });
        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));

        // 2. Show the chosen tab
        const targetTab = document.getElementById(tabId);
        if (targetTab) {
            targetTab.classList.add('active-tab');
        } else {
            console.warn(`Tab content "#${tabId}" not found in DOM!`);
        }

        // 3. Highlight its button
        const allBtns = document.querySelectorAll('.tab-btn');
        allBtns.forEach(btn => {
            if (tabButtonTarget(btn) === tabId) {
                btn.classList.add('active');
            }
        });
        syncTabAria();

        if (tabId === 'tab-overview') renderOverview(true);

        // 4. Let the tab's parts draw themselves (each guarded, so one failure does not stop the rest)
        if ((tabId === 'tab-features' || tabId === 'tab-spellbook') && typeof updateClassFeaturesDisplay === 'function') {
            try { updateClassFeaturesDisplay(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-combat') {
            try { if (typeof syncWeaponFeatsUI === 'function') syncWeaponFeatsUI(); } catch (e) { console.error(e); }
            try { if (typeof renderCombatManoeuvres === 'function') renderCombatManoeuvres(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-skills' && typeof syncSkillsUI === 'function') {
            try { syncSkillsUI(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-inventory') {
            try { if (typeof syncPaperdollUI === 'function') syncPaperdollUI(); } catch (e) { console.error(e); }
            try { if (typeof syncInventoryUI === 'function') syncInventoryUI(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-arcana') {
            try { if (typeof renderArcana === 'function') renderArcana(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-companions') {
            try { if (typeof renderCompanions === 'function') renderCompanions(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-holdings') {
            try { if (typeof renderHoldings === 'function') renderHoldings(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-dominion') {
            try { if (typeof renderDominion === 'function') renderDominion(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-mass') {
            try { if (typeof renderMassCombat === 'function') renderMassCombat(); } catch (e) { console.error(e); }
            try { if (typeof renderBattleMagic === 'function') renderBattleMagic(); } catch (e) { console.error(e); }
            try { if (typeof renderArmyUnits === 'function') renderArmyUnits(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-notes') {
            try { if (typeof syncNotesUI === 'function') syncNotesUI(); } catch (e) { console.error(e); }
        }
        if (tabId === 'tab-map' && typeof renderAtlas === 'function') {
            // The map is the whole tab: bring it into view below the tab bar and status strip.
            try { Promise.resolve(renderAtlas()).then(() => { const card = document.querySelector('#atlas-root .atlas-card'); if (card && document.getElementById('atlas-view')) window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - sheetNavHeight() - 8) }); }); } catch (e) { console.error(e); }
        }
        // Restore synchronously so a caller can still target a particular card afterwards.
        renderTabJumps();
        if (changing) restoreTabDepth(targetTab,leavingHeader);
    } catch (err) {
        console.error('Critical error in switchTab:', err);
    }
}


// The tab bar is a tablist: each tab button names the panel it shows and says whether it is selected.
export function tabButtonTarget(btn) {
    const m = (btn.getAttribute('data-on-click') || '').match(/switchTab\(\s*['"]([^'"]+)['"]/);
    return m ? m[1] : '';
}
// Desktop uses a single tab per group. The compact picker links to each page directly.
function groupSheetPages(buttons) {
    const sub = document.getElementById('sheet-subnav');
    if (!sub) return;
    const groups = [
        ['Abilities & Skills',['tab-features','tab-skills']],
        ['Estates & Command',['tab-holdings','tab-dominion','tab-mass']]
    ];
    let pages = [];
    for (const [title,ids] of groups) {
        const members = buttons.filter(b=>ids.includes(tabButtonTarget(b)));
        const visible = members.filter(b=>b.style.display!=='none');
        const selected = visible.find(b=>b.classList.contains('active'));
        const primary = selected || visible[0];
        for (const b of members) {
            b.dataset.pageLabel ||= b.textContent.trim();
            b.classList.toggle('sub-page',visible.length>1 && b!==primary);
            const name = visible.length>1 && b===primary ? title : b.dataset.pageLabel;
            if (b.textContent!==name) b.textContent=name;
        }
        if (selected && visible.length>1) pages=visible;
    }
    sub.hidden = !pages.length;
    const key=pages.map(b=>tabButtonTarget(b)).join(' ');
    if (key !== sub.dataset.pages) {
        sub.dataset.pages=key;
        sub.replaceChildren(...pages.map(b=>{
            const btn=document.createElement('button');
            btn.type='button';
            btn.className='btn btn-sm';
            btn.textContent=b.dataset.pageLabel;
            btn.onclick=()=>switchTab(tabButtonTarget(b));
            return btn;
        }));
    }
    pages.forEach((b,i)=>sub.children[i].setAttribute('aria-pressed',String(b.classList.contains('active'))));
}

export function syncTabAria() {
    const bar = document.querySelector('.tabs');
    if (!bar) return;
    // Direct links may open a hidden section temporarily, without changing its preference.
    for (const btn of bar.querySelectorAll('.tab-btn')) {
        const id = tabButtonTarget(btn);
        const visible = sheetTabVisible(currentCharacter,id) || btn.classList.contains('active');
        if (btn.style.display !== (visible ? '' : 'none')) btn.style.display = visible ? '' : 'none';
    }
    groupSheetPages([...bar.querySelectorAll('.tab-btn')]);
    const picker=document.getElementById('sheet-section');
    if (picker) {
        const visible=[...bar.querySelectorAll('.tab-btn')].filter(btn=>btn.style.display!=='none');
        if (picker.options.length!==visible.length || visible.some((btn,i)=>picker.options[i].value!==tabButtonTarget(btn))) {
            picker.replaceChildren(...visible.map(btn=>new Option(btn.dataset.pageLabel || btn.textContent.trim(),tabButtonTarget(btn))));
        }
        picker.value=tabButtonTarget(bar.querySelector('.tab-btn.active')||visible[0]);
    }
    bar.setAttribute('role', 'tablist');
    if (!bar.hasAttribute('aria-label')) bar.setAttribute('aria-label', 'Sheet sections');
    bar.querySelectorAll('.tab-btn').forEach(btn => {
        const target = tabButtonTarget(btn);
        const selected = btn.classList.contains('active');
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.setAttribute('tabindex', selected ? '0' : '-1');
        if (target) {
            btn.setAttribute('aria-controls', target);
            const panel = document.getElementById(target);
            if (panel) {
                panel.setAttribute('role', 'tabpanel');
                if (!btn.id) btn.id = `tabbtn-${target}`;
                panel.setAttribute('aria-labelledby', btn.id);
            }
        }
    });
}
// Arrow keys move between tabs (Home/End jump to the first/last), as in any tab list.
document.addEventListener('keydown', e => {
    const btn = e.target && e.target.closest && e.target.closest('.tabs .tab-btn');
    if (!btn || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = [...document.querySelectorAll('.tabs .tab-btn')].filter(t => t.offsetParent !== null);
    const i = tabs.indexOf(btn);
    if (i < 0) return;
    const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1]
        : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    e.preventDefault();
    next.focus();
    switchTab(tabButtonTarget(next));
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncTabAria); else syncTabAria();

// ---- File menu (Export, Import, History, Backups, Delete) ----------------------------------
export function fileMenuEl() { return document.getElementById('file-menu'); }
export function fileMenuItems() { return [...(fileMenuEl()?.querySelectorAll('[role="menuitem"]') || [])].filter(b => b.style.display !== 'none' && !b.hasAttribute('hidden') && !b.disabled); }
export function openFileMenu(focusFirst = true) {
    const menu = fileMenuEl(), btn = document.getElementById('file-menu-btn');
    if (!menu || !btn) return;
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (focusFirst) fileMenuItems()[0]?.focus();
}
export function closeFileMenu(returnFocus = true) {
    const menu = fileMenuEl(), btn = document.getElementById('file-menu-btn');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (returnFocus) btn.focus(); }
}
export function toggleFileMenu() {
    const menu = fileMenuEl();
    if (!menu) return;
    if (menu.hidden) openFileMenu(true); else closeFileMenu(true);
}
(function setupFileMenu() {
    const start = () => {
        const menu = fileMenuEl(), btn = document.getElementById('file-menu-btn');
        if (!menu || !btn) return;
        if (typeof registerModalCloser === 'function') registerModalCloser('file-menu', () => closeFileMenu(true));
        // Choosing an item closes the menu first (the item's own action then runs).
        menu.addEventListener('click', e => { if (e.target.closest('[role="menuitem"]')) closeFileMenu(false); }, true);
        menu.addEventListener('keydown', e => {
            const items = fileMenuItems();
            const i = items.indexOf(document.activeElement);
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const n = items.length; if (!n) return;
                items[(i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n].focus();
            } else if (e.key === 'Home' || e.key === 'End') {
                e.preventDefault();
                (e.key === 'Home' ? items[0] : items[items.length - 1])?.focus();
            } else if (e.key === 'Tab') {
                closeFileMenu(false);
            }
        });
        btn.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                openFileMenu(false);
                const items = fileMenuItems();
                (e.key === 'ArrowDown' ? items[0] : items[items.length - 1])?.focus();
            }
        });
        // A click anywhere else closes it.
        document.addEventListener('mousedown', e => {
            if (!menu.hidden && !e.target.closest('#file-menu-wrap')) closeFileMenu(false);
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// ---- Class, level and XP lock --------------------------------------------------------------
// Normally these change through XP awards and the level-up window; "Edit" in the header unlocks
// them for a correction by hand. A new blank sheet starts unlocked.
export const LV_LOCK_FIELDS = ['char-class', 'char-subclass', 'char-level', 'char-sublevel', 'char-xp', 'char-subxp'];
export let levelsLocked = true;
export function applyLevelsLock() {
    const hasChar = Boolean(currentCharacter);
    const group = document.getElementById('lv-lock-group');
    if (group) group.style.display = hasChar ? '' : 'none';
    const locked = hasChar && levelsLocked;
    LV_LOCK_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.tagName === 'SELECT') el.disabled = locked;
        else el.readOnly = locked;
        el.classList.toggle('lv-locked', locked);
        if (locked) el.title = 'Locked: changes through XP awards and the level-up window. Press Edit in the header to change it by hand.';
        else if (el.title.startsWith('Locked:')) el.title = '';
    });
    const btn = document.getElementById('lv-lock-btn');
    if (btn) {
        btn.setAttribute('aria-pressed', locked ? 'false' : 'true');
        const text = document.getElementById('lv-lock-text');
        if (text) text.textContent = locked ? 'Edit' : 'Done';
        const icon = btn.querySelector('[data-icon], .ui-icon');
        if (icon && typeof getIcon === 'function') icon.outerHTML = getIcon(locked ? 'lock' : 'unlock', 14);
        btn.setAttribute('aria-label', locked ? 'Edit class, level and XP by hand' : 'Done: lock class, level and XP');
    }
}
export function setLevelsLocked(locked) { levelsLocked = Boolean(locked); applyLevelsLock(); }
export function toggleLevelsLock() {
    setLevelsLocked(!levelsLocked);
    if (!levelsLocked) document.getElementById('char-level')?.focus();
}

export async function loadRoster() {
    if (window.api.getParties) {
        try {
            const groups = await window.api.getParties();
            if (groups.readError) throw new Error('Unreadable parties.json');
            setRuleCampaigns(groups);
        } catch (error) {
            console.error(error);
            setRuleCampaigns(null);
            sheetToast('Campaign rules unavailable. Using character settings.');
        }
    }
    const roster = await window.api.getCharactersList();
    const select = document.getElementById('character-roster');
    select.innerHTML = '<option value="">-- Select Character --</option>';
    roster.sort((a,b) => Number(!!b.favourite) - Number(!!a.favourite) || String(a.name).localeCompare(String(b.name)));
    roster.forEach(char => {
        if (char.template || (char.archived && currentFileName !== char.id)) return;
        const option = document.createElement('option');
        option.value = char.id;
        option.textContent = `${char.favourite ? '★ ' : ''}${char.archived ? '[Archived] ' : ''}${char.name} (${char.class} ${char.level})`;
        if (currentFileName === char.id) {
            option.selected = true;
            document.getElementById('delete-char-btn').style.display = 'inline-flex';
        }
        select.appendChild(option);
    });
}

export function populateDeitiesDropdown(keepValue) {
    const select = document.getElementById('char-deity');
    if (!select) return;
    const currentValue = keepValue || (currentCharacter ? currentCharacter.deity : select.value);
    select.innerHTML = '<option value="">None</option>';
    Object.keys(GlobalDeitiesDatabase).sort((a, b) => a.localeCompare(b)).forEach(deityName => {
        const d = GlobalDeitiesDatabase[deityName] || {};
        // Immortals without clerics (Rad's priests are arcane Shepherds) are not offered,
        // unless an older character already has one.
        if (d.noClerics && deityName !== currentValue) return;
        const option = document.createElement('option');
        option.value = deityName;
        option.textContent = d.alignment ? `${deityName} (${d.alignment})` : deityName;
        if (deityName === currentValue) option.selected = true;
        select.appendChild(option);
    });
}


export function openDeityInfo(name) {
    const deityName = name || (currentCharacter && currentCharacter.deity) || document.getElementById('char-deity')?.value;
    const d = deityName && GlobalDeitiesDatabase ? GlobalDeitiesDatabase[deityName] : null;
    if (!d) { sheetAlert('Choose a deity first.'); return; }
    const row = (label, val) => val ? `<div class="deity-row"><span class="deity-label">${label}</span><span>${escapeHtml(val)}</span></div>` : '';
    const byLevel = {};
    (d.extraSpells || []).forEach(e => {
        const s = GlobalSpellsDatabase[e.id];
        if (!s) return;
        (byLevel[e.level] = byLevel[e.level] || []).push(`<span title="${escapeHtml(s.source || '')}">${escapeHtml(s.name)}</span>${e.replaces ? ` <span class="deity-repl">(in place of ${escapeHtml(e.replaces.replace(/\*/g, ''))})</span>` : ''}`);
    });
    const ord = n => ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][n - 1] || n + 'th';
    const spellsHtml = Object.keys(byLevel).sort((a, b) => Number(a) - Number(b)).map(l => `<div class="deity-row"><span class="deity-label">${ord(Number(l))}</span><span>${byLevel[l].join(', ')}</span></div>`).join('');
    const warn = currentCharacter ? deityAlignmentWarning(deityName, currentCharacter.alignment) : '';
    const old = document.getElementById('deity-info'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'deity-info';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.className = 'deity-overlay';
    wrap.innerHTML = `
        <div class="card deity-card">
            <div class="panel-head"><h2>${escapeHtml(deityName)}</h2><button type="button" class="btn btn-sm" data-close aria-label="Close">${getIcon('close', 14)}</button></div>
            ${d.titles ? `<p class="deity-titles">${escapeHtml(d.titles)}</p>` : ''}
            ${warn ? `<p class="deity-warn">${escapeHtml(warn)}</p>` : ''}
            ${row('Rank', [d.rank, d.alignment, d.sphere && 'Sphere of ' + d.sphere].filter(Boolean).join(', '))}
            ${row('Symbol', d.symbol)}
            ${row('Portfolio', d.portfolio)}
            ${row('Followers', d.followers)}
            ${row('Weapons', d.weaponsText)}
            ${row('Clerics', d.clericPowers)}
            ${row('Paladins', d.paladinPowers)}
            ${row('Avengers', d.avengerPowers)}
            ${row('Spells (Codex)', d.codexSpells)}
            <h3 class="deity-sub">Additional spells</h3>
            ${d.spellNote ? `<p class="deity-note">${escapeHtml(d.spellNote)}</p>` : ''}
            ${d.druidSpellLevels ? `<p class="deity-note">Also prays for every druid spell up to ${ord(d.druidSpellLevels)} level.</p>` : ''}
            ${spellsHtml || (d.spellNote || d.druidSpellLevels ? '' : '<p class="deity-note">None listed.</p>')}
            <p class="deity-src">Codex Immortalis${d.source ? ' · sources: ' + escapeHtml(d.source) : ''}; spells: Tome of the Magic of Mystara Vol. 2, Appendix.</p>
        </div>`;
    // Read-only window: Esc (registered below) and a click outside close it.
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) closeDeityInfo(); });
    document.body.appendChild(wrap);
    wrap.querySelector('[data-close]')?.focus();
}
export function closeDeityInfo() {
    document.getElementById('deity-info')?.remove();
    document.getElementById('deity-info-btn')?.focus();
}
if (typeof registerModalCloser === 'function') registerModalCloser('deity-info', closeDeityInfo);


export function updateDeityDisplay() {
    const deityGroup = document.getElementById('deity-group');
    const select = document.getElementById('char-deity');
    if (!deityGroup || !currentCharacter) return;
    const option = getClassOption(currentCharacter);
    const fixed = option && option.fixedDeity;
    deityGroup.style.display = (fixed || hasDivineCasting(currentCharacter)) ? 'flex' : 'none';
    if (select) {
        // A Shadow Shaman serves Rafiel alone: set it and lock the picker.
        if (fixed && currentCharacter.deity !== fixed) {
            currentCharacter.deity = fixed;
            safeSetVal('char-deity', fixed);
        }
        select.disabled = Boolean(fixed);
        const noCl = currentCharacter.deity && GlobalDeitiesDatabase[currentCharacter.deity]?.noClerics;
        const warn = noCl || (currentCharacter.deity ? deityAlignmentWarning(currentCharacter.deity, currentCharacter.alignment) : '');
        select.title = fixed ? `${option.name}s serve ${fixed} only` : warn;
        select.classList.toggle('deity-mismatch', Boolean(warn));
        // A fixed deity is not a choice: show it as plain text instead of a greyed-out drop-down.
        const fixedText = document.getElementById('char-deity-fixed');
        if (fixedText) {
            const d = fixed ? GlobalDeitiesDatabase[fixed] : null;
            fixedText.textContent = fixed ? (d && d.alignment ? `${fixed} (${d.alignment})` : fixed) : '';
            fixedText.title = fixed ? `${option.name}s serve ${fixed} only` : '';
            fixedText.style.display = fixed ? '' : 'none';
            select.style.display = fixed ? 'none' : '';
        }
    }
    const infoBtn = document.getElementById('deity-info-btn');
    if (infoBtn) infoBtn.disabled = !currentCharacter.deity;
}

export function updateSubclassOptions() {
    const subSelect = document.getElementById('char-subclass');
    if (!subSelect || !currentCharacter) return;

    const currentSub = currentCharacter.subClass || "";
    const className = currentCharacter.characterClass || "Fighter";
    const level = Number(currentCharacter.level) || 1;

    let options = [{ value: "", label: "None" }];
    if (className === 'Fighter' && level >= 9) {
        options.push({ value: "Paladin", label: "Paladin" });
        options.push({ value: "Avenger", label: "Avenger" });
        // Arcane Warrior needs Str 10 and Int 13 (Mystara Extra Rules Compendium).
        const unmet = getUnmetMinScores(ClassesDatabase['Arcane Warrior'], currentCharacter);
        options.push({
            value: "Arcane Warrior",
            label: unmet.length ? `Arcane Warrior (needs ${unmet.join(', ')})` : "Arcane Warrior",
            disabled: unmet.length > 0 && currentSub !== 'Arcane Warrior',
        });
    }
    // Class options offered to this class only (Shadow Shaman for a Shadow Elf).
    Object.values(ClassesDatabase).filter(c => c.optionOf === className).forEach(c => {
        const unmet = getUnmetMinScores(c, currentCharacter);
        options.push({
            value: c.name,
            label: unmet.length ? `${c.name} (needs ${unmet.join(', ')})` : c.name,
            disabled: unmet.length > 0 && currentSub !== c.name,
        });
    });

    subSelect.innerHTML = '';
    options.forEach(opt => {
        const optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        if (opt.disabled) optionEl.disabled = true;
        if (opt.value === currentSub) optionEl.selected = true;
        subSelect.appendChild(optionEl);
    });

    if (!options.some(opt => opt.value === currentSub)) {
        currentCharacter.subClass = "";
        subSelect.value = "";
    }
}


// Warn (without blocking) when the class's entry requirements are not met.
export function renderClassRequirements() {
    const el = document.getElementById('class-req-warning');
    if (!el || !currentCharacter) return;
    const classInfo = ClassesDatabase[currentCharacter.characterClass];
    const subInfo = currentCharacter.subClass ? ClassesDatabase[currentCharacter.subClass] : null;
    const notes = [];
    const unmet = getUnmetMinScores(classInfo, currentCharacter);
    if (unmet.length) notes.push(`Requires ${unmet.join(', ')}`);
    const over = getOverMaxScores(classInfo, currentCharacter);
    if (over.length) notes.push(`Maximum ${over.join(', ')}`);
    const subUnmet = getUnmetMinScores(subInfo, currentCharacter);
    if (subUnmet.length) notes.push(`${currentCharacter.subClass} requires ${subUnmet.join(', ')}`);
    [...(classInfo?.restrictions || []), ...(subInfo?.restrictions || [])].forEach(r => notes.push(r));
    if (warriorClass(currentCharacter)) {
        const req=warriorRequirements(currentCharacter);
        const missing=[!req.instinct?.freeSlots && 'Fighting Instinct (bonus)',!req.arcane && 'Arcane Magic',!req.strength && 'Strength skill'].filter(Boolean);
        if (missing.length) notes.push('Missing · '+missing.join(', '));
    }
    el.textContent = notes.join(' · ');
    el.style.display = notes.length ? 'block' : 'none';
    el.style.color = (unmet.length || subUnmet.length || over.length) ? 'var(--warn)' : 'var(--text-muted)';
}

export function updateClassStats() {
    const className = document.getElementById('char-class').value;
    const level = clampInt(document.getElementById('char-level').value, 1, 36, 1);
    const classInfo = ClassesDatabase[className];
    if (!classInfo) return; 

    document.getElementById('char-hd').value = "d" + classInfo.hitDie;
    
    if (classInfo.saves && classInfo.saves.length > 0) {
        // Some creature heroes save at another level (a brownie as a halfling of its Hit Dice, a pooka by
        // the higher of level and Hit Dice...), and by stage before 1st level (PC1).
        const stage = (currentCharacter && typeof getCreatureStage === 'function') ? getCreatureStage(currentCharacter) : null;
        const saveLevel = clampInt(stage?.saveLevel ?? classInfo.saveLevels?.[level] ?? level, 1, 36, level);
        let saves0 = classInfo.saves.find(tier => saveLevel >= tier.minLevel && saveLevel <= tier.maxLevel);
        // Own saving throw rows (PC2 pegataur), by stage or level.
        const ownRow = stage?.saves || classInfo.savesByLevel?.[level];
        if (Array.isArray(ownRow) && ownRow.length === 5) {
            const [death, wands, paralysis, breath, spells] = ownRow;
            saves0 = { death, wands, paralysis, breath, spells };
        }
        // A bonus to every save (PC2 nagpa), by stage or level.
        const allBonus = Number(stage ? stage.saveBonus : classInfo.saveBonus?.[level]) || 0;
        if (saves0 && allBonus) saves0 = { death: saves0.death - allBonus, wands: saves0.wands - allBonus, paralysis: saves0.paralysis - allBonus, breath: saves0.breath - allBonus, spells: saves0.spells - allBonus };
        const wisMod = Number(document.getElementById('wis-mod').value) || 0;
        // Worn magic items (ring of protection...) improve every saving throw.
        const zero = { death: 0, wands: 0, paralysis: 0, breath: 0, spells: 0 };
        const itemSave = (currentCharacter && typeof getEquippedSaveBonuses === 'function') ? getEquippedSaveBonuses(currentCharacter) : zero;
        const saves = saves0 && { death: saves0.death - itemSave.death, wands: saves0.wands - itemSave.wands, paralysis: saves0.paralysis - itemSave.paralysis, breath: saves0.breath - itemSave.breath, spells: saves0.spells - itemSave.spells };
        const note = document.getElementById('save-item-note');
        if (note) {
            const labels = { death: 'death ray/poison', wands: 'wands', paralysis: 'paralysis/turn to stone', breath: 'breath', spells: 'spells' };
            const vals = Object.values(itemSave);
            const same = vals.every(v => v === vals[0]);
            const src = 'items and effects';
            const text = !vals.some(Boolean) ? '' : same ? `Includes ${vals[0] > 0 ? '+' : ''}${vals[0]} from ${src}.`
                : `Includes from ${src}: ${Object.entries(itemSave).filter(([, v]) => v).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${labels[k]}`).join(', ')}.`;
            note.textContent = text; note.style.display = text ? 'block' : 'none';
        }

        if (saves) {
            document.getElementById('save-death').value = Math.max(2, saves.death);
            document.getElementById('save-wands').value = Math.max(2, saves.wands);
            document.getElementById('save-paralysis').value = Math.max(2, saves.paralysis);
            document.getElementById('save-breath').value = Math.max(2, saves.breath);
            document.getElementById('save-spells').value = Math.max(2, saves.spells - wisMod);
            
            if (currentCharacter) {
                if (!currentCharacter.savingThrows) currentCharacter.savingThrows = {};
                currentCharacter.savingThrows.deathRayPoison = Math.max(2, saves.death);
                currentCharacter.savingThrows.magicWands = Math.max(2, saves.wands);
                currentCharacter.savingThrows.paralysisTurnToStone = Math.max(2, saves.paralysis);
                currentCharacter.savingThrows.dragonBreath = Math.max(2, saves.breath);
                currentCharacter.savingThrows.rodStaffSpell = Math.max(2, saves.spells - wisMod);
            }
        }
    }
    
    const thac0Table = (currentCharacter && getThac0TableFor(currentCharacter)) || classInfo.thac0;
    if (thac0Table && thac0Table.length > 0) {
        // Index directly: a THAC0 of 0 (Fighter/Dwarf 30-31) is a real value, not "missing".
        const stage = currentCharacter ? getCreatureStage(currentCharacter) : null;
        const thac0Value = stage ? stage.thac0 : thac0Table[level];
        if (thac0Value !== undefined) {
            document.getElementById('combat-thac0').value = thac0Value;
            if (currentCharacter) currentCharacter.thac0 = thac0Value;
        } else {
            console.warn(`No THAC0 for ${className} level ${level}`);
        }
    }

    renderSheetEffects();
    updateClassFeaturesDisplay();
    renderClassRequirements();
    refreshOrnaments();
    // Natural armour (centaur stages, mystics) depends on class and XP.
    if (typeof syncPaperdollUI === 'function' && currentCharacter) { try { syncPaperdollUI(); } catch (e) { console.error(e); } }

    const headerFormula = document.getElementById('header-hp-formula');
    if (headerFormula && typeof getHpFormula === 'function') {
        headerFormula.innerText = getHpFormula(currentCharacter);
    }

    if (typeof syncWeaponFeatsUI === 'function') syncWeaponFeatsUI();
    if (typeof renderCombatManoeuvres === 'function') renderCombatManoeuvres();
    if (typeof renderArcana === 'function') { try { renderArcana(); } catch (e) { console.error(e); } }
    if (typeof renderStatusStrip === 'function') renderStatusStrip();   // THAC0 is set here
    renderHeaderSummary();
}

export function saveChanges() {
    if (!currentCharacter) return;

    currentCharacter.name = document.getElementById('char-name').value;
    currentCharacter.characterClass = document.getElementById('char-class').value;
    currentCharacter.level = clampInt(document.getElementById('char-level').value, 1, 36, 1);
    currentCharacter.alignment = document.getElementById('char-alignment').value;
    currentCharacter.experiencePoints = readXp('char-xp');

    normalizeCharacter(currentCharacter);
    currentCharacter.abilities.strength.score = clampInt(document.getElementById('str-score').value, 3, 18, 10);
    currentCharacter.abilities.strength.modifier = calculateModifier(currentCharacter.abilities.strength.score);
    currentCharacter.abilities.intelligence.score = clampInt(document.getElementById('int-score').value, 3, 18, 10);
    currentCharacter.abilities.intelligence.modifier = calculateModifier(currentCharacter.abilities.intelligence.score);
    currentCharacter.abilities.wisdom.score = clampInt(document.getElementById('wis-score').value, 3, 18, 10);
    currentCharacter.abilities.wisdom.modifier = calculateModifier(currentCharacter.abilities.wisdom.score);
    currentCharacter.abilities.dexterity.score = clampInt(document.getElementById('dex-score').value, 3, 18, 10);
    currentCharacter.abilities.dexterity.modifier = calculateModifier(currentCharacter.abilities.dexterity.score);
    currentCharacter.abilities.constitution.score = clampInt(document.getElementById('con-score').value, 3, 18, 10);
    currentCharacter.abilities.constitution.modifier = calculateModifier(currentCharacter.abilities.constitution.score);
    currentCharacter.conDrain = clampInt(document.getElementById('con-drain')?.value, 0, 18, 0);
    applyConDrain(currentCharacter);
    currentCharacter.abilities.charisma.score = clampInt(document.getElementById('cha-score').value, 3, 18, 10);
    currentCharacter.abilities.charisma.modifier = calculateModifier(currentCharacter.abilities.charisma.score);
    if (typeof applyItemAbilityEffects === 'function') applyItemAbilityEffects(currentCharacter);   // worn items that change scores

    currentCharacter.armorClass = Number(document.getElementById('combat-ac').value);
    currentCharacter.thac0 = Number(document.getElementById('combat-thac0').value);
    
    if (!currentCharacter.hitPoints) currentCharacter.hitPoints = {};
    currentCharacter.hitPoints.current = Number(document.getElementById('hp-current').value);
    currentCharacter.hitPoints.maximum = Number(document.getElementById('hp-max').value);

    if (!currentCharacter.combatDetails) currentCharacter.combatDetails = {};
    currentCharacter.combatDetails.tempHp = Number(document.getElementById('hp-temp').value) || 0;
    { const raw = document.getElementById('ac-base').value; currentCharacter.combatDetails.baseArmor = (raw === '' || !Number.isFinite(Number(raw))) ? 9 : Number(raw); }
    currentCharacter.combatDetails.initBonus = Number(document.getElementById('init-bonus').value) || 0;
    const loadVal = document.getElementById('movement-load').value;
    currentCharacter.combatDetails.movementBase = loadVal === '' ? 120 : Number(loadVal);

    if (!currentCharacter.savingThrows) currentCharacter.savingThrows = {};
    currentCharacter.savingThrows.deathRayPoison = Math.max(2, Number(document.getElementById('save-death').value));
    currentCharacter.savingThrows.magicWands = Math.max(2, Number(document.getElementById('save-wands').value));
    currentCharacter.savingThrows.paralysisTurnToStone = Math.max(2, Number(document.getElementById('save-paralysis').value));
    currentCharacter.savingThrows.dragonBreath = Math.max(2, Number(document.getElementById('save-breath').value));
    currentCharacter.savingThrows.rodStaffSpell = Math.max(2, Number(document.getElementById('save-spells').value));

    currentCharacter.subClass = document.getElementById('char-subclass').value;
    currentCharacter.subClassLevel = Number(document.getElementById('char-sublevel').value) || 1;
    currentCharacter.subClassXP = readXp('char-subxp');
    if (warriorClass(currentCharacter) && currentCharacter.level>=9) {
        const input=document.getElementById('char-arcane-start');
        currentCharacter.arcaneWarriorStartLevel=clampInt(input.value,9,Math.min(36,currentCharacter.level),9);
        input.value=String(currentCharacter.arcaneWarriorStartLevel);
    }
    currentCharacter.deity = document.getElementById('char-deity').value;

    if (typeof currentCharacter.id !== 'string' || !UUID_RE.test(currentCharacter.id)) {
        currentCharacter.id = newCharacterId();
    }
    if (!sectionAvailable(currentCharacter,document.querySelector('.tab-content.active-tab')?.id)) switchTab('tab-overview');
    syncTabAria();
    renderOverview();
    // Snapshot now, so a later edit or character switch cannot change what this save writes.
    const snapshot = JSON.parse(JSON.stringify(currentCharacter));
    const oldFilename = currentFileName;
    // Ask the main process to keep the version on disk as a restore point first.
    const keepRestorePoint = Boolean(window.__forceRestorePoint);
    window.__forceRestorePoint = false;
    const charRef = currentCharacter;

    // Saves run one at a time, in order, so two writes of the same file never overlap.
    saveQueue = saveQueue
        .then(() => window.api.saveCharacter({ data: snapshot, oldFilename, snapshot: keepRestorePoint }))
        .then(result => {
            if (charRef === currentCharacter) lastSheetSaveFailed = false;
            if (result && result.overwroteNewer && typeof sheetToast === 'function') {
                sheetToast(`${snapshot.name || 'This character'} had been changed elsewhere (another computer?). That version is kept in File > History.`, { ms: 10000 });
            }
            if (result && currentCharacter === charRef && currentFileName !== result.filename) {
                currentFileName = result.filename;
                loadRoster();
            }
        })
        .catch(err => {
            if (charRef === currentCharacter) lastSheetSaveFailed = true;
            console.error('Save failed:', err);
            showSaveError(`Could not save ${snapshot.name || 'character'}: ${err?.message || err}`);
        });
    return saveQueue;
}

export let saveQueue = Promise.resolve();
let lastSheetSaveFailed = false;

export async function flushRosterEdits() {
    debouncedSave.flush();
    await saveQueue;
    if (lastSheetSaveFailed && currentCharacter) await saveChanges();
    return !lastSheetSaveFailed || !currentCharacter;
}


export function showSaveError(message) {
    let el = document.getElementById('save-error-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'save-error-toast';
        el.style.cssText = 'position: fixed; bottom: 16px; right: 16px; max-width: 360px; z-index: 9999; background: var(--danger); color: #FFF8EC; padding: 10px 14px; border-radius: 2px; font-size: var(--fs-sm); cursor: pointer;';
        el.title = 'Click to dismiss';
        el.onclick = () => el.remove();
        document.body.appendChild(el);
    }
    el.textContent = message;
}


// Compendium "Level Drain -> Constitution Drain": drained points lower CON (and so the
// CON modifier used for hit points). CON 0 means death. The hit points lost from a
// lower CON modifier are shown so the player can reduce Max HP.
export function applyConDrain(char) {
    const d = conDrainModifier(char);
    if (!d) return;
    const { drain, effective, baseMod, mod } = d;
    const modEl = document.getElementById('con-mod');
    if (modEl && document.getElementById('con-score')) modEl.value = mod;
    const note = document.getElementById('con-drain-note');
    if (!note) return;
    if (drain <= 0) { note.style.display = 'none'; note.textContent = ''; return; }
    const hitDice = Math.min(clampInt(char.level, 1, 36, 1), 9);
    const hpLoss = Math.max(0, (baseMod - mod) * hitDice);
    note.textContent = effective <= 0
        ? 'Constitution 0: the character dies.'
        : `Effective CON ${effective}${hpLoss ? ` · reduce Max HP by ${hpLoss}` : ''}`;
    note.style.display = 'block';
}


export function loadCharacterToUI(char) {
    currentCharacter = char ? normalizeCharacter(char) : char;
    if (!char) return;
    // The roster shows the character on screen, and the sheet reopens it next time.
    setTimeout(() => {
        const sel = document.getElementById('character-roster');
        if (sel && currentFileName && [...sel.options].some(o => o.value === currentFileName)) sel.value = currentFileName;
        try { if (currentFileName) localStorage.setItem('sheet-last-character', currentFileName); } catch (e) { /* storage unavailable */ }
        if (document.getElementById('tab-map')?.classList.contains('active-tab') && typeof renderAtlas === 'function') renderAtlas();
    }, 0);
    migrateLegacyEquipment(char);

    safeSetVal('char-name', char.name || "Unknown");
    safeSetVal('char-class', char.characterClass || "Fighter");
    safeSetVal('char-level', char.level || 1);
    safeSetVal('char-subclass', char.subClass || "");
    safeSetVal('char-sublevel', char.subClassLevel || 1);
    if (warriorClass(char) && char.level>=9) {
        char.arcaneWarriorStartLevel=clampInt(char.arcaneWarriorStartLevel,9,Math.min(36,char.level),9);
        const m=(char.arcana ||= {}).mentor ||= {};
        m.pactRecorded=true;
        if (m && (m.dead || m.broken) && !m.freed && !m.stoppedAt && !warriorProgress(char).independent) {
            m.stoppedAt=Number(char.level);
            m.estimatedStop=true;
        }
    }
    safeSetVal('char-arcane-start', char.arcaneWarriorStartLevel || 9);
    if (char.deity && GlobalDeitiesDatabase[char.deity]?.noClerics) populateDeitiesDropdown(char.deity);
    safeSetVal('char-deity', char.deity || "");
    safeSetVal('char-alignment', char.alignment || "Neutral");
    writeXp('char-xp', char.experiencePoints || 0);
    writeXp('char-subxp', char.subClassXP || 0);
    const xb = char.xpBonuses || {};
    [['bonus-map', 'map'], ['bonus-married', 'married'], ['sub-bonus-map', 'subMap'], ['sub-bonus-married', 'subMarried']].forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.checked = !!xb[k]; });

    if (char.abilities) {
        safeSetVal('str-score', char.abilities.strength?.score ?? 10);
        safeSetVal('str-mod', char.abilities.strength?.modifier ?? 0);
        safeSetVal('int-score', char.abilities.intelligence?.score ?? 10);
        safeSetVal('int-mod', char.abilities.intelligence?.modifier ?? 0);
        safeSetVal('wis-score', char.abilities.wisdom?.score ?? 10);
        safeSetVal('wis-mod', char.abilities.wisdom?.modifier ?? 0);
        safeSetVal('dex-score', char.abilities.dexterity?.score ?? 10);
        safeSetVal('dex-mod', char.abilities.dexterity?.modifier ?? 0);
        safeSetVal('con-score', char.abilities.constitution?.score ?? 10);
        safeSetVal('con-mod', char.abilities.constitution?.modifier ?? 0);
        safeSetVal('cha-score', char.abilities.charisma?.score ?? 10);
        safeSetVal('cha-mod', char.abilities.charisma?.modifier ?? 0);
        if (typeof applyItemAbilityEffects === 'function') { try { applyItemAbilityEffects(char); } catch (e) { console.error(e); } }
    }
    safeSetVal('con-drain', char.conDrain || 0);
    applyConDrain(char);

    safeSetVal('combat-ac', char.armorClass ?? 9);
    safeSetVal('combat-thac0', char.thac0 ?? 19);
    safeSetVal('hp-current', char.hitPoints?.current ?? 8);
    safeSetVal('hp-max', char.hitPoints?.maximum ?? 8);

    const cd = char.combatDetails || {};
    safeSetVal('hp-temp', cd.tempHp || 0);
    safeSetVal('ac-base', cd.baseArmor ?? 9);
    safeSetVal('init-bonus', cd.initBonus || 0);
    if (typeof syncMovementLoadOptions === 'function') syncMovementLoadOptions(char);
    safeSetVal('movement-load', cd.movementBase ?? 120);

    if (char.savingThrows) {
        safeSetVal('save-death', char.savingThrows.deathRayPoison ?? 12);
        safeSetVal('save-wands', char.savingThrows.magicWands ?? 13);
        safeSetVal('save-paralysis', char.savingThrows.paralysisTurnToStone ?? 14);
        safeSetVal('save-breath', char.savingThrows.dragonBreath ?? 15);
        safeSetVal('save-spells', char.savingThrows.rodStaffSpell ?? 16);
    }

    try { updateSubclassOptions(); } catch (e) { console.error(e); }
    try { updateClassStats(); } catch (e) { console.error(e); }
    try { updateXPDisplay(); } catch (e) { console.error(e); }
    try { updateSubClassDisplay(); } catch (e) { console.error(e); }
    try { updateDeityDisplay(); } catch (e) { console.error(e); }
    try { updateCombatVitals(); } catch (e) { console.error(e); }
    try { updateClassFeaturesDisplay(); } catch (e) { console.error(e); }
    try { renderClassProficiencies(); } catch (e) { console.error(e); }
    try { renderCombatManoeuvres(); } catch (e) { console.error(e); }
    try { renderTurnUndead(); } catch (e) { console.error(e); }
    try { renderSpellbooks(); } catch (e) { console.error(e); }
    try { syncWeaponFeatsUI(); } catch (e) { console.error(e); }
    try { syncSkillsUI(); } catch (e) { console.error(e); }
    try { syncInventoryUI(); } catch (e) { console.error(e); }
    try { if (typeof syncPaperdollUI === 'function') syncPaperdollUI(); } catch (e) { console.error(e); }
    try { syncInventoryUI(); } catch (e) { console.error(e); }
    try { if (typeof syncNotesUI === 'function') syncNotesUI(); } catch (e) { console.error(e); }

    try { if (typeof renderChronicle === 'function') renderChronicle(); } catch (e) { console.error(e); }
    try { if (typeof renderArcana === 'function') renderArcana(); } catch (e) { console.error(e); }
    try { if (typeof renderDominion === 'function') renderDominion(); } catch (e) { console.error(e); }
    try { if (typeof renderCompanions === 'function') renderCompanions(); } catch (e) { console.error(e); }
    try { if (typeof renderHoldings === 'function') renderHoldings(); } catch (e) { console.error(e); }
    try { if (typeof renderGameClock === 'function') renderGameClock(); } catch (e) { console.error(e); }

    safeSetText('xp-message', '');
    safeSetText('xp-preview', '');
    // Class, level and XP start locked once the character has a class (a blank sheet unlocks itself).
    setLevelsLocked(Boolean(char.characterClass));
    if (typeof renderStatusStrip === 'function') renderStatusStrip();
    renderHeaderSummary();
    if (!sheetTabVisible(currentCharacter,document.querySelector('.tab-content.active-tab')?.id)) switchTab('tab-overview');
    syncTabAria();
    renderOverview(true);
}

// The roster
document.getElementById('character-roster').addEventListener('change', async (e) => {
    if (!e.target.value) {
        // "-- Select Character --" while a character is open: keep showing which one it is.
        if (currentCharacter && currentFileName) { e.target.value = currentFileName; return; }
        document.getElementById('delete-char-btn').style.display = 'none';
        return;
    }
    await switchRosterCharacter(e.target.value);
});

export async function switchRosterCharacter(nextFile) {
    if (!await flushRosterEdits()) {
        document.getElementById('character-roster').value = currentFileName || '';
        return false;
    }
    let charData;
    try {
        charData = await window.api.loadCharacterData(nextFile);
    } catch (err) {
        console.error('Load failed:', err);
        showSaveError(`Could not open that character: ${err?.message || err}`);
        document.getElementById('character-roster').value = currentFileName || '';
        return false;
    }
    const leavingArchive = currentCharacter?.roster?.archived;
    rememberTabDepth();
    currentFileName = nextFile;            // switch identity only once the new data is in hand
    // Card folds settle after loading. Prevent Chromium's scroll anchoring from
    // applying their height change a second time to the saved position.
    const root=document.documentElement;
    root.style.overflowAnchor='none';
    try {
        loadCharacterToUI(charData);
        renderTabJumps();
        restoreTabDepth(document.querySelector('.tab-content.active-tab'),false);
    } finally {
        requestAnimationFrame(()=>requestAnimationFrame(()=>root.style.removeProperty('overflow-anchor')));
    }
    if (leavingArchive) await loadRoster();
    document.getElementById('delete-char-btn').style.display = 'inline-flex';
    return true;
}

// "+ New Character" opens the creation guide; it can also make a blank sheet.
document.getElementById('new-char-btn').addEventListener('click', () => {
    if (typeof openCreationGuide === 'function') openCreationGuide();
    else createNewCharacterSheet();
});

export function createNewCharacterSheet() {
    debouncedSave.flush();
    currentFileName = null; 
    document.getElementById('delete-char-btn').style.display = 'none';
    const newChar = {
        name: "New Hero", characterClass: "Fighter", level: 1, alignment: "Neutral", experiencePoints: 0,
        abilities: {
            strength: { score: 10, modifier: 0 }, intelligence: { score: 10, modifier: 0 },
            wisdom: { score: 10, modifier: 0 }, dexterity: { score: 10, modifier: 0 },
            constitution: { score: 10, modifier: 0 }, charisma: { score: 10, modifier: 0 }
        },
        armorClass: 9, thac0: 19, hitPoints: { current: 8, maximum: 8 },
        savingThrows: { deathRayPoison: 12, magicWands: 13, paralysisTurnToStone: 14, dragonBreath: 15, rodStaffSpell: 16 }
    };
    loadCharacterToUI(newChar);
    setLevelsLocked(false);                // a blank sheet: choose class and level freely
    setHeaderFolded(false, false);         // and show the fields to choose them in
    saveChanges();
}

document.getElementById('delete-char-btn').addEventListener('click', async () => {
    if (!currentFileName || !currentCharacter) return;
    const who = currentCharacter.name || 'this character';
    const isConfirmed = await sheetConfirm(`Delete ${who}? The character is removed from the roster.\n\nCopies already made by Backups (weekly, and before each level-up) are kept, so it can be restored from File > Backups. Use "Back up all now" there first if you want a copy of it as it is today.`, 'Delete character');
    if (isConfirmed) {
        debouncedSave.cancel();
        await saveQueue;                   // let any in-flight save finish before deleting
        await window.api.deleteCharacter(currentFileName);
        currentCharacter = null;
        currentFileName = null;
        renderOverview(true);
        document.getElementById('delete-char-btn').style.display = 'none';
        document.getElementById('char-name').value = "";
        document.querySelectorAll('input.stat-input').forEach(input => input.value = '');
        updateXPDisplay(); 
        applyLevelsLock();
        if (typeof renderStatusStrip === 'function') renderStatusStrip();
        loadRoster(); 
    }
});


// The Add XP button
document.getElementById('add-xp-btn').addEventListener('click', () => {
    if (!currentCharacter) return;
    const monsterXP = Number(document.getElementById('calc-xp-monster').value) || 0;
    const treasureXP = Number(document.getElementById('calc-xp-treasure').value) || 0;
    const baseGainedXP = monsterXP + treasureXP;
    if (baseGainedXP <= 0) return;

    const primeBonus = getPrimeRequisiteBonus(getXpBonusClass(currentCharacter), currentCharacter.abilities);
    const mapBonus = document.getElementById('bonus-map').checked ? 5 : 0;
    const marriedBonus = document.getElementById('bonus-married').checked ? 5 : 0;
    const totalBonusPct = primeBonus + mapBonus + marriedBonus;
    const finalAddedXP = Math.floor(baseGainedXP + (baseGainedXP * (totalBonusPct / 100)));

    const xpTableForChar = getXpTableFor(currentCharacter);
    let msg = `Added ${finalAddedXP.toLocaleString('en-US')} XP.`;
    const levelBefore = Number(currentCharacter.level) || 1;
    const stageBefore = typeof getCreatureStage === 'function' ? getCreatureStage(currentCharacter) : null;
    const xpBefore = Number(currentCharacter.experiencePoints) || 0;

    if (xpTableForChar) {
        const xpTable = xpTableForChar;
        const currentLvl = currentCharacter.level || 1;
        const nextLvl = currentLvl + 1;
        const capLvl = currentLvl + 2;

        let newXP = currentCharacter.experiencePoints + finalAddedXP;
        if (currentLvl < 36) {
            // One level per award; a creature hero's stages before 1st level count as levels too.
            const maxAllowedXP = typeof xpAwardCap === 'function' ? xpAwardCap(currentCharacter)
                : (xpTable[capLvl] !== undefined ? xpTable[capLvl] - 1 : Infinity);
            if (newXP > maxAllowedXP) {
                newXP = maxAllowedXP;
                msg += ` (Capped: at most one level per award.)`;
            }
            currentCharacter.experiencePoints = newXP;
            if (currentCharacter.experiencePoints >= xpTable[nextLvl]) {
                currentCharacter.level = nextLvl;
                document.getElementById('char-level').value = currentCharacter.level;
                msg += ` Level up! You are now level ${currentCharacter.level}.`;
                updateClassStats();
                updateClassFeaturesDisplay();
                syncWeaponFeatsUI();
                renderCombatManoeuvres();
            }
        } else {
            currentCharacter.experiencePoints = newXP;
        }
    } else {
        currentCharacter.experiencePoints += finalAddedXP;
    }

    writeXp('char-xp', currentCharacter.experiencePoints);
    updateClassStats();
    updateCombatVitals();
    document.getElementById('xp-message').innerText = msg;

    // Record the award in the adventure log, then the level-up if there was one.
    const sourceEl = document.getElementById('calc-xp-source');
    const source = sourceEl ? sourceEl.value.trim() : '';
    const credited = (Number(currentCharacter.experiencePoints) || 0) - xpBefore;
    const parts = [];
    if (monsterXP) parts.push(`${monsterXP.toLocaleString('en-US')} monsters`);
    if (treasureXP) parts.push(`${treasureXP.toLocaleString('en-US')} treasure`);
    const bonusTxt = totalBonusPct ? ` ${totalBonusPct > 0 ? '+' : ''}${totalBonusPct}% bonus` : '';
    const capTxt = credited < finalAddedXP ? ` (capped at ${credited.toLocaleString('en-US')}: one level or stage per award)` : '';
    addChronicleEntry('xp', `${source ? source + ': ' : ''}+${finalAddedXP.toLocaleString('en-US')} XP (${parts.join(' + ')}${bonusTxt})${capTxt}. Total ${Number(currentCharacter.experiencePoints).toLocaleString('en-US')}.`,
        { source, monster: monsterXP, treasure: treasureXP, bonusPct: totalBonusPct, awarded: finalAddedXP, credited, total: currentCharacter.experiencePoints });
    if (sourceEl) sourceEl.value = '';
    const levelAfter = Number(currentCharacter.level) || 1;
    // Creature heroes also grow through stages before 1st level (new Hit Dice, AC, attacks...).
    const stageAfter = typeof getCreatureStage === 'function' ? getCreatureStage(currentCharacter) : null;
    if (stageBefore && stageAfter !== stageBefore) openLevelUpDialog(levelBefore, levelAfter, { stageFrom: stageBefore, stageTo: stageAfter });
    else if (levelAfter > levelBefore) openLevelUpDialog(levelBefore, levelAfter);
    document.getElementById('calc-xp-monster').value = '';
    document.getElementById('calc-xp-treasure').value = '';
    document.getElementById('xp-preview').innerText = ''; 
    updateXPDisplay(); 
    saveChanges();
});

// The sub-class Add XP button
document.getElementById('sub-add-xp-btn').addEventListener('click', () => {
    if (!currentCharacter || !currentCharacter.subClass) return;
    const monsterXP = Number(document.getElementById('sub-calc-xp-monster').value) || 0;
    const treasureXP = Number(document.getElementById('sub-calc-xp-treasure').value) || 0;
    const baseGainedXP = monsterXP + treasureXP;
    if (baseGainedXP <= 0) return;

    const primeBonus = getPrimeRequisiteBonus(currentCharacter.subClass, currentCharacter.abilities);
    const mapBonus = document.getElementById('sub-bonus-map').checked ? 5 : 0;
    const marriedBonus = document.getElementById('sub-bonus-married').checked ? 5 : 0;
    const totalBonusPct = primeBonus + mapBonus + marriedBonus;
    const finalAddedXP = Math.floor(baseGainedXP + (baseGainedXP * (totalBonusPct / 100)));

    const classInfo = ClassesDatabase[currentCharacter.subClass];
    let msg = `Added ${finalAddedXP.toLocaleString('en-US')} sub-class XP.`;
    const subLevelBefore = Number(currentCharacter.subClassLevel) || 1;
    const subXpBefore = Number(currentCharacter.subClassXP) || 0;

    if (classInfo && classInfo.xpTable) {
        const xpTable = classInfo.xpTable;
        const currentSubLvl = currentCharacter.subClassLevel || 1;
        const nextSubLvl = currentSubLvl + 1;
        const capSubLvl = currentSubLvl + 2;

        let newSubXP = (currentCharacter.subClassXP || 0) + finalAddedXP;
        if (currentSubLvl < 36) {
            if (xpTable[capSubLvl] !== undefined) {
                const maxAllowedSubXP = Math.max(xpTable[capSubLvl] - 1, subXpBefore);
                if (newSubXP > maxAllowedSubXP) {
                    newSubXP = maxAllowedSubXP;
                    msg += ` (Capped: at most one level per award.)`;
                }
            }
            // GAZ13: a shaman's level can never exceed the character's regular level.
            const mainLvl = Number(currentCharacter.level) || 1;
            if (classInfo.maxLevelIsMain && nextSubLvl > mainLvl && xpTable[nextSubLvl] !== undefined && newSubXP >= xpTable[nextSubLvl]) {
                newSubXP = Math.max(xpTable[nextSubLvl] - 1, subXpBefore);
                msg += ` (Capped: ${currentCharacter.subClass} level cannot exceed your ${currentCharacter.characterClass} level)`;
            }
            currentCharacter.subClassXP = newSubXP;
            const blockedByMain = classInfo.maxLevelIsMain && nextSubLvl > mainLvl;
            if (!blockedByMain && currentCharacter.subClassXP >= xpTable[nextSubLvl]) {
                currentCharacter.subClassLevel = nextSubLvl;
                document.getElementById('char-sublevel').value = currentCharacter.subClassLevel;
                msg += ` Sub-class level up! Now level ${currentCharacter.subClassLevel}.`;
                updateSubClassDisplay();
                updateClassFeaturesDisplay();
            }
        } else {
            currentCharacter.subClassXP = newSubXP;
        }
    } else {
        currentCharacter.subClassXP = (currentCharacter.subClassXP || 0) + finalAddedXP;
    }

    writeXp('char-subxp', currentCharacter.subClassXP);
    document.getElementById('sub-xp-message').innerText = msg;
    {
        const credited = (Number(currentCharacter.subClassXP) || 0) - subXpBefore;
        const capTxt = credited < finalAddedXP ? ` (capped at ${credited.toLocaleString('en-US')})` : '';
        const subSourceEl = document.getElementById('sub-calc-xp-source');
        const source = subSourceEl ? subSourceEl.value.trim() : '';
        const parts = [];
        if (monsterXP) parts.push(`${monsterXP.toLocaleString('en-US')} monsters`);
        if (treasureXP) parts.push(`${treasureXP.toLocaleString('en-US')} treasure`);
        const bonusTxt = totalBonusPct ? ` ${totalBonusPct > 0 ? '+' : ''}${totalBonusPct}% bonus` : '';
        addChronicleEntry('subxp', `${source ? source + ': ' : ''}${currentCharacter.subClass} +${finalAddedXP.toLocaleString('en-US')} XP (${parts.join(' + ')}${bonusTxt})${capTxt}. Total ${Number(currentCharacter.subClassXP).toLocaleString('en-US')}.`,
            { source, monster: monsterXP, treasure: treasureXP, awarded: finalAddedXP, credited, bonusPct: totalBonusPct, total: currentCharacter.subClassXP });
        if (subSourceEl) subSourceEl.value = '';
        const subLevelAfter = Number(currentCharacter.subClassLevel) || 1;
        if (subLevelAfter > subLevelBefore) {
            if (typeof openLevelUpDialog === 'function') openLevelUpDialog(subLevelBefore, subLevelAfter, { sub: true });
            else addChronicleEntry('level', `${currentCharacter.subClass} level ${subLevelBefore} → ${subLevelAfter}.`, { subClass: currentCharacter.subClass, from: subLevelBefore, to: subLevelAfter });
        }
    }
    document.getElementById('sub-calc-xp-monster').value = '';
    document.getElementById('sub-calc-xp-treasure').value = '';
    document.getElementById('sub-xp-preview').innerText = ''; 
    updateSubClassDisplay(); 
    updateClassFeaturesDisplay();   // shaman spells unlock at 1,000 shaman XP
    debouncedSave();
});

// Edits anywhere on the sheet
document.addEventListener('input', (e) => {
    if (e.composedPath().some(el => el.id === 'roster-modal' || el.id === 'notes-form-modal')) return;
    if (!currentCharacter || e.target.id === 'character-roster') return;

    if (e.target.id.endsWith('-score')) {
        const statPrefix = e.target.id.split('-')[0];
        // Scores are 3-18; an out-of-range entry is treated as the nearest legal score.
        const newScore = clampInt(e.target.value, 3, 18, 10);
        const newMod = calculateModifier(newScore);
        document.getElementById(`${statPrefix}-mod`).value = newMod;

        const statMap = { 'str': 'strength', 'int': 'intelligence', 'wis': 'wisdom', 'dex': 'dexterity', 'con': 'constitution', 'cha': 'charisma' };
        if (!currentCharacter.abilities) currentCharacter.abilities = /** @type {any} */ ({});
        if (!currentCharacter.abilities[statMap[statPrefix]]) currentCharacter.abilities[statMap[statPrefix]] = {};
        
        currentCharacter.abilities[statMap[statPrefix]].score = newScore;
        currentCharacter.abilities[statMap[statPrefix]].modifier = newMod;
        if (statPrefix === 'con') applyConDrain(currentCharacter);
        if (typeof applyItemAbilityEffects === 'function') applyItemAbilityEffects(currentCharacter);
        refreshOrnaments();

        updateSubclassOptions();
        renderClassRequirements();
        if (statPrefix === 'wis' || statPrefix === 'int') {
                updateClassStats();
                renderSpellbooks();
                if (statPrefix === 'int' && typeof syncSkillsUI === 'function') {
                    syncSkillsUI();
                }
            }
        if (statPrefix === 'dex' || statPrefix === 'con') updateCombatVitals();
        if (statPrefix === 'str' || statPrefix === 'dex') {
                if (typeof syncWeaponFeatsUI === 'function') syncWeaponFeatsUI();
            }
    }

    if (e.target.id === 'con-drain') {
        currentCharacter.conDrain = clampInt(e.target.value, 0, 18, 0);
        applyConDrain(currentCharacter);
        refreshOrnaments();
        updateCombatVitals();
    }

    if (['hp-current', 'hp-max', 'hp-temp', 'ac-base', 'init-bonus'].includes(e.target.id)) {
        updateCombatVitals();
    }

    if (e.target.id === 'char-level') {
        currentCharacter.level = clampInt(e.target.value, 1, 36, 1);
        if (ClassesDatabase[currentCharacter.subClass]?.maxLevelIsMain && (Number(currentCharacter.subClassLevel) || 1) > currentCharacter.level) {
            currentCharacter.subClassLevel = currentCharacter.level;
            safeSetVal('char-sublevel', currentCharacter.level);
            if (typeof updateSubClassDisplay === 'function') updateSubClassDisplay();
        }
        updateSubclassOptions();
        // Never lower the XP the player has earned: only raise it to the new level's
        // minimum if it is below it (typing "12" passes through "1" on the way).
        const xpTable = getXpTableFor(currentCharacter);
        // At 1st level keep whatever XP the character has (creature heroes may be below 1st level).
        const levelMinimum = (xpTable && currentCharacter.level > 1) ? (xpTable[currentCharacter.level] ?? 0) : -Infinity;
        if ((Number(currentCharacter.experiencePoints) || 0) < levelMinimum) {
            currentCharacter.experiencePoints = levelMinimum;
            writeXp('char-xp', levelMinimum);
        }
        updateClassStats();
        updateClassFeaturesDisplay();
        renderCombatManoeuvres();
        if (typeof syncSkillsUI === 'function') {
                syncSkillsUI();
        }
    }

    if (e.target.id === 'char-arcane-start') {
        const previous=currentCharacter.arcaneWarriorStartLevel || 9;
        const start=Number(e.target.value);
        if (!Number.isInteger(start) || start<9 || start>Math.min(36,Number(currentCharacter.level))) {
            e.target.value=String(previous);
            sheetToast('Enter a pact level from 9 to your current Fighter level.');
            return;
        }
        currentCharacter.arcaneWarriorStartLevel=start;
        updateCombatVitals();
        renderArcana();
        updateClassFeaturesDisplay();
    }

    if (e.target.id === 'char-sublevel') {
        const subMax = ClassesDatabase[currentCharacter.subClass]?.maxLevelIsMain ? (Number(currentCharacter.level) || 1) : 36;
        currentCharacter.subClassLevel = clampInt(e.target.value, 1, subMax, 1);
        if (String(currentCharacter.subClassLevel) !== String(e.target.value)) e.target.value = currentCharacter.subClassLevel;
        const subTable = currentCharacter.subClass ? ClassesDatabase[currentCharacter.subClass]?.xpTable : null;
        const subMinimum = subTable ? (subTable[currentCharacter.subClassLevel] ?? 0) : 0;
        if ((Number(currentCharacter.subClassXP) || 0) < subMinimum) {
            currentCharacter.subClassXP = subMinimum;
            writeXp('char-subxp', subMinimum);
        }
        updateSubClassDisplay();
        updateClassFeaturesDisplay();
    }

    if (e.target.id === 'char-subxp') {
        currentCharacter.subClassXP = readXp('char-subxp');
        if (typeof updateSubClassDisplay === 'function') updateSubClassDisplay();
        updateClassFeaturesDisplay();
    }

    if (e.target.id === 'char-xp') {
        currentCharacter.experiencePoints = readXp('char-xp');
        // Not below the first stage (young creature heroes start with negative XP; others at 0).
        const lowest = typeof lowestXpFor === 'function' ? lowestXpFor(currentCharacter) : 0;
        if (currentCharacter.experiencePoints < lowest) { currentCharacter.experiencePoints = lowest; writeXp('char-xp', lowest); }
        const levelTable = getXpTableFor(currentCharacter);
        if (levelTable) {
            while (currentCharacter.level < 36 && currentCharacter.experiencePoints >= levelTable[currentCharacter.level + 1]) {
                currentCharacter.level++;
                document.getElementById('char-level').value = currentCharacter.level;
            }
        }
        updateClassStats();                  // THAC0, HD and AC can change with XP (creature stages)
        updateCombatVitals();
    }

    updateXPDisplay();
    updateXPPreview();

    if (e.target.classList.contains('stat-input') || e.target.type === 'checkbox') {
        debouncedSave();
    }
});

document.addEventListener('change', (e) => {
    if (e.composedPath().some(el => el.id === 'roster-modal' || el.id === 'notes-form-modal')) return;
    if (e.target.id === 'character-roster') return;
    if (!currentCharacter) return;

    if (e.target.id === 'char-class') {
        // A 1st-level character still at its starting XP begins the new class at its own start:
        // a creature hero at its youngest stage (negative XP), anyone else at 0.
        const startXp = cls => lowestXpFor({ characterClass: cls });
        const prevClass = currentCharacter.characterClass;
        const xpNow = Number(currentCharacter.experiencePoints) || 0;
        if ((Number(currentCharacter.level) || 1) === 1 && (xpNow === 0 || xpNow === startXp(prevClass))) {
            currentCharacter.experiencePoints = startXp(e.target.value);
            writeXp('char-xp', currentCharacter.experiencePoints);
        }
        currentCharacter.characterClass = e.target.value;
        // Negative XP belongs only to creature heroes below 1st level.
        if ((Number(currentCharacter.experiencePoints) || 0) < startXp(e.target.value)) {
            currentCharacter.experiencePoints = startXp(e.target.value);
            writeXp('char-xp', currentCharacter.experiencePoints);
        }
        updateSubclassOptions();
        if (!hasDivineCasting(currentCharacter)) {
            currentCharacter.deity = "";
            safeSetVal('char-deity', "");
        }
        updateSubClassDisplay();
        updateClassStats();
        updateXPDisplay();
        updateDeityDisplay();
        updateClassFeaturesDisplay();
        renderClassProficiencies();
        updateCombatVitals();
        renderCombatManoeuvres();
        syncWeaponFeatsUI();
        debouncedSave();
    }

    if (e.target.id === 'char-subclass') {
        const leavingFixed = getClassOption(currentCharacter)?.fixedDeity;
        currentCharacter.subClass = e.target.value;
        if (warriorClass(currentCharacter) && !currentCharacter.arcana?.mentor?.pactRecorded) {
            const a=currentCharacter.arcana ||= {};
            const m=a.mentor ||= {};
            if (!m.name && !m.pact && !m.spells?.length && !currentCharacter.spellbook?.knownSpellIds?.length && !currentCharacter.spellbook?.customSpells?.length) {
                currentCharacter.arcaneWarriorStartLevel=Number(currentCharacter.level);
                safeSetVal('char-arcane-start',currentCharacter.level);
                m.apprentice=true;
                m.days=0;
            }
            m.pactRecorded=true;
        }
        if (leavingFixed && !getClassOption(currentCharacter)?.fixedDeity && currentCharacter.deity === leavingFixed) {
            currentCharacter.deity = "";
            safeSetVal('char-deity', "");
        }
        updateClassStats();
        renderClassRequirements();
        updateXPDisplay();
        if (currentCharacter.subClass && !currentCharacter.subClassLevel) {
            currentCharacter.subClassLevel = 1;
            currentCharacter.subClassXP = 0;
        }
        updateSubClassDisplay();
        updateDeityDisplay();
        updateClassFeaturesDisplay();
        updateCombatVitals();
        renderCombatManoeuvres();
        syncWeaponFeatsUI();
        debouncedSave();
    }

    if (e.target.id === 'char-deity') {
        currentCharacter.deity = e.target.value;
        updateClassFeaturesDisplay();
        renderClassProficiencies();
        renderSpellbooks();
        if (typeof renderWeaponFeatsGrid === 'function') try { renderWeaponFeatsGrid(); } catch (err) { console.error(err); }
        updateDeityDisplay();
        const warn = currentCharacter.deity ? deityAlignmentWarning(currentCharacter.deity, currentCharacter.alignment) : '';
        if (warn && hasDivineCasting(currentCharacter)) sheetAlert(warn + ' (Codex Immortalis)');
    }
    if (e.target.id === 'char-alignment') { currentCharacter.alignment = e.target.value; updateDeityDisplay(); }

    if (e.target.id === 'movement-load') updateCombatVitals();
    if (e.target.id === 'weapon-rank-select') updateWeaponCostPreview();
    if (e.target.classList.contains('stat-input') || e.target.type === 'checkbox') debouncedSave(); 
});

export const levelInput = document.getElementById('char-level');
    if (levelInput) {
        levelInput.addEventListener('input', () => {
            syncWeaponFeatsUI();
            renderCombatManoeuvres();
            if (typeof syncSkillsUI === 'function') {
                syncSkillsUI();
            }
        });
    }

export async function initApp() {
    try {
        const getDbFn = window.api.getClassesDB || window.api.getClassesDb;
        if (typeof getDbFn === 'function') ClassesDatabase = await getDbFn();

        const getSpellsFn = window.api.getSpellsDB || window.api.getSpellsDb;
        if (typeof getSpellsFn === 'function') GlobalSpellsDatabase = await getSpellsFn();

        const getDeitiesFn = window.api.getDeitiesDB || window.api.getDeitiesDb;
        if (typeof getDeitiesFn === 'function') GlobalDeitiesDatabase = await getDeitiesFn();

        const getWeaponsFn = window.api.getWeaponsDB || window.api.getWeaponsDb;
        if (typeof getWeaponsFn === 'function') GlobalWeaponsDatabase = await getWeaponsFn();
        addUnarmedCombatWeapons();
    } catch (e) {
        console.error("Initialization error:", e);
    }

    syncWeaponFeatsUI();
    populateDeitiesDropdown();
    await loadRoster();
    renderOverview();
    showAppVersion();
    showGraphicsSetting();
    // Reopen the character (and tab) used last time.
    try {
        const last = localStorage.getItem('sheet-last-character');
        const sel = document.getElementById('character-roster');
        if (last && !currentCharacter && sel && [...sel.options].some(o => o.value === last)) {
            sel.value = last;
            sel.dispatchEvent(new Event('change'));
            const tab = localStorage.getItem('sheet-last-tab');
            if (tab && document.getElementById(tab)) setTimeout(() => switchTab(sheetTabVisible(currentCharacter,tab) ? tab : 'tab-overview'), 50);
            return;
        }
    } catch (e) { /* storage unavailable */ }
    if (!currentCharacter) document.getElementById('roster-btn')?.click();
}
// "Mystara Character Sheet 1.1" in the title bar, and the version at the foot of the File menu.
export async function showAppVersion() {
    try {
        const v = typeof window.api.appVersion === 'function' ? String(await window.api.appVersion() || '') : '';
        if (!v) return;
        const short = v.replace(/\.0$/, '');
        document.title = `Mystara Character Sheet ${short}`;
        const el = document.getElementById('app-version');
        if (el) el.textContent = `Version ${short}`;
    } catch (e) { /* older app: no version */ }
}


// Graphics acceleration (File menu). Some graphics drivers draw the sheet's text broken or blurred;
// turning acceleration off fixes that. The app saves and restarts to apply it (src/main.ts).
export async function showGraphicsSetting() {
    const btn = document.getElementById('graphics-btn');
    if (!btn || typeof window.api?.getGraphics !== 'function') return;
    try {
        const { on } = await window.api.getGraphics();
        const text = document.getElementById('graphics-btn-text');
        if (text) text.textContent = on ? 'Turn off graphics acceleration' : 'Turn graphics acceleration back on';
        btn.dataset.on = on ? '1' : '0';
        btn.hidden = false;
    } catch (e) { /* older app: no setting */ }
}
export async function toggleGraphicsAcceleration() {
    const btn = document.getElementById('graphics-btn');
    if (!btn || typeof window.api?.setGraphics !== 'function') return;
    const on = btn.dataset.on !== '0';
    const ok = await sheetConfirm(on
        ? 'Turn off graphics acceleration? Do this if the sheet\'s text looks blurred, broken or ragged: some graphics drivers draw it wrongly. Everything is saved and the app restarts. Scrolling may be a little less smooth.'
        : 'Turn graphics acceleration back on? Everything is saved and the app restarts. If the text looks blurred or broken again, turn it off here.', 'Restart now');
    if (!ok) return;
    try { await saveChanges(); } catch (e) { /* the save shows its own error */ }
    try { await saveQueue; } catch (e) { /* as above */ }
    await window.api.setGraphics(!on);
}

// EXPORT TO A JSON FILE
export function exportCharacterJSON() {
    if (!currentCharacter) {
        sheetAlert('Choose a character to export first.');
        return;
    }

    // Save what is in the fields first, so the file is up to date
    if (typeof saveChanges === 'function') saveChanges();

    downloadRosterCharacter(currentCharacter);
}
export function downloadRosterCharacter(character) {
    const safeName = String(character.name || 'Hero').replace(/[^a-z0-9а-яё_-]/gi, '_').toLowerCase();
    const fileName = `${safeName}_lvl${character.level || 1}_becmi.json`;
    const jsonString = JSON.stringify(character, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const downloadUrl = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(downloadUrl);
}

// IMPORT FROM A JSON FILE
export function triggerImportJSON() {
    const fileInput = document.getElementById('import-json-file');
    if (fileInput) {
        fileInput.value = '';
        fileInput.click();
    }
}

export function handleImportFile(event) {
    const file = event.target?.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const text = e.target?.result;
            if (typeof text !== 'string') return;
            const importedData = JSON.parse(text);

            // A basic check that this is a character file
            if (!importedData || typeof importedData !== 'object' || (!importedData.characterClass && !importedData.class)) {
                sheetAlert('That file does not look like a character file from this sheet (it has no class). Nothing was imported.');
                return;
            }

            // Imported sheets always become a NEW character with a new id,
            // so importing can never overwrite an existing sheet.
            debouncedSave.flush();
            delete importedData.id;
            if (importedData.roster) { delete importedData.roster.template; delete importedData.roster.archived; }
            currentFileName = null;
            loadCharacterToUI(importedData);
            await saveChanges();

            sheetToast(`Imported "${importedData.name || 'Hero'}" as a new character.`);
        } catch (err) {
            console.error('Failed to parse JSON file:', err);
            sheetAlert('Could not read that file: it is not a valid character file. Nothing was imported.');
        }
    };
    reader.readAsText(file);
}


// ---------------------------------------------------------------------------
// The header folds to one line: the name, then class, level and alignment as text, and the
// calendar. Folded is the usual state during play; the Details button opens the fields (a new
// character opens them by itself). The choice is remembered on this computer.
const HEADER_FOLD_KEY = 'sheet-header-folded';
export function headerFoldedPreference() {
    try { return localStorage.getItem(HEADER_FOLD_KEY) !== '0'; } catch (e) { return true; }
}
export function setHeaderFolded(folded, remember = true) {
    const btn = document.getElementById('header-toggle');
    document.documentElement.classList.toggle('header-folded', folded);
    if (btn) {
        btn.textContent = folded ? 'Details' : 'Hide details';
        btn.setAttribute('aria-expanded', folded ? 'false' : 'true');
    }
    if (remember) { try { localStorage.setItem(HEADER_FOLD_KEY, folded ? '1' : '0'); } catch (e) { /* not kept */ } }
    renderHeaderSummary();
}
// Text size for the whole sheet: 'normal', 'large' (112.5%) or 'larger' (125%), kept on this
// computer for every character. js/theme-boot.js applies it before the page is drawn.
export const TEXT_SIZES = ['normal', 'large', 'larger'];
export function setTextSize(size, remember = true) {
    const s = TEXT_SIZES.includes(size) ? size : 'normal';
    if (s === 'normal') document.documentElement.removeAttribute('data-text-size');
    else document.documentElement.setAttribute('data-text-size', s);
    document.querySelectorAll('.text-size-btn').forEach(b => b.setAttribute('aria-pressed', b.getAttribute('data-size') === s ? 'true' : 'false'));
    if (remember) { try { localStorage.setItem('sheet-text-size', s); } catch (e) { /* not kept */ } }
}
(function syncTextSize() {
    const run = () => setTextSize(document.documentElement.getAttribute('data-text-size') || 'normal', false);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

export function toggleHeaderDetails() {
    setHeaderFolded(!document.documentElement.classList.contains('header-folded'));
}
// "Battlecaster 16 / Paladin 3 · Chaotic", read from the fields, so it is never behind them.
export function renderHeaderSummary() {
    const box = document.getElementById('header-summary');
    if (!box) return;
    const val = id => document.getElementById(id)?.value || '';
    const shown = id => { const el = document.getElementById(id); return el && el.selectedIndex >= 0 ? el.options[el.selectedIndex].textContent.trim() : ''; };
    if (!currentCharacter) { box.textContent = ''; return; }
    const sub = val('char-subclass');
    patchHtml(box, safeHtml`<span class="hs-class">${shown('char-class')}</span> <span class="hs-level">${val('char-level')}</span>${sub ? safeHtml` / ${shown('char-subclass')} <span class="hs-level">${val('char-sublevel')}</span>` : ''} · ${shown('char-alignment')}`);
}

// The tab bar and status strip stay at the top of the window (style.css .sheet-nav). Bars inside
// a tab that also stay on screen sit below them (--nav-h), and a shadow shows when they are
// over the page.
export function sheetNavHeight() {
    const nav = document.getElementById('sheet-nav');
    return nav ? nav.offsetHeight : 0;
}
(function setupSheetNav() {
    function start() {
        const nav = document.getElementById('sheet-nav');
        if (!nav) return;
        const sync = () => {
            document.documentElement.style.setProperty('--nav-h', `${nav.offsetHeight}px`);
            nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= 0.5 && window.scrollY > 0);
        };
        let pending = false;
        const soon = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; sync(); }); };
        window.addEventListener('scroll', soon, { passive: true });
        window.addEventListener('resize', soon);
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(soon).observe(nav);
        sync();
        setHeaderFolded(headerFoldedPreference(), false);
        document.getElementById('header-details')?.addEventListener('change', renderHeaderSummary);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

setSaveHandler(saveChanges);

// The functions the page's controls may call (js/actions.js).
registerActions({
    toggleHeaderDetails, setHeaderFolded, renderHeaderSummary, sheetNavHeight, setTextSize, showGraphicsSetting, toggleGraphicsAcceleration,
    editSheetSections, switchTab, tabButtonTarget, syncTabAria, fileMenuEl, fileMenuItems, openFileMenu, closeFileMenu,
    toggleFileMenu, applyLevelsLock, setLevelsLocked, toggleLevelsLock, loadRoster,
    populateDeitiesDropdown, openDeityInfo, closeDeityInfo, updateDeityDisplay, updateSubclassOptions,
    renderClassRequirements, updateClassStats, saveChanges, showSaveError, applyConDrain,
    loadCharacterToUI, createNewCharacterSheet, initApp, showAppVersion, exportCharacterJSON,
    triggerImportJSON, handleImportFile
});
