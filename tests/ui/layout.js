// tests/ui/layout.js — the layout check (npm run test:layout). It opens every character, every tab and
// the sheet's windows, at three window sizes and the three text sizes, and looks for what a player
// would notice: text cut off or running out of its box, controls sticking out of their card or past
// the edge of the window, the page scrolling sideways, text too small to read, and windows that run
// off the screen or whose last button cannot be reached.
//
// sheetLayout() runs inside the sheet's page (so it uses no Node); runLayout() drives it through a
// "driver" that can resize the window and run code in the page: tests/ui/run-layout.js gives one
// for Electron. Nothing is saved: the page gets the read-only window.api of tests/ui/fixture.js.

// Window sizes (the app's smallest window is 700 × 500) and the sheet's text sizes (the A A A buttons).
const SIZES = [[1366, 800], [1000, 700], [700, 500]];
const TEXT_SIZES = ['normal', 'large', 'larger'];
// The windows opened for each character: [module in src/js, function, arguments]. 'ARTIFACT' opens the
// artifact window (an artifact the character has, else a new one on the first item; nothing is saved).
const WINDOWS = [
    ['roster.js','ROSTER_CARDS'], ['roster.js','ROSTER_TABLE'], ['roster.js','ROSTER_PROFILE'], ['roster.js','ROSTER_WORLD'],
    ['backups.js', 'openBackupsModal'], ['chronicle.js', 'openHistoryModal'], ['money.js', 'openMoneyWindow'], ['party.js', 'openPartyView'],
    ['calendar.js', 'openPassTime'], ['calendar.js', 'openCalendar'], ['calendar.js', 'openCalendarSettings'],
    ['companions.js', 'openCompanionEditor'], ['notes.js', 'openContactEditor'], ['notes.js', 'openFactionEditor'], ['notes.js', 'openJournalModal'],
    ['holdings.js', 'openHoldingEditor'], ['vessels.js', 'openVesselEditor'], ['vessels.js', 'openSkyshipDesigner'],
    ['app.js', 'showAppVersion'], ['app.js', 'showGraphicsSetting'], ['app.js', 'openFileMenu'],
    ['item-editor.js', 'openAddItemModal'], ['inventory-containers.js', 'openAddMountModal'], ['skills.js', 'openAddSkillModal'], ['weapons.js', 'openAddWeaponModal'],
    ['inventory-containers.js', 'openCoinTransferModal'], ['catalogue.js', 'openCatalogue'], ['catalogue.js', 'openCatalogue', ['forge']], ['catalogue.js', 'openForgeProject'], ['catalogue.js', 'FORGE_POWERS'], ['catalogue.js', 'MY_ITEMS'], ['catalogue.js', 'ADVANCED_FORGE'], ['summary.js', 'openCharacterSummary'],
    ['magic.js', 'openCompendiumModal'], ['magic.js', 'openSpellModal', [null]], ['creation.js', 'openCreationGuide'], ['datafolder.js', 'openDataFolderModal'],
    ['chronicle.js', 'openLevelUpDialog', [5, 6]], ['xp-loot.js', 'openLootModal'], ['paperdoll.js', 'openPaperdollModal', ['head']], ['paperdoll.js', 'openPaperdollModal', ['armor']],
    ['artifacts.js', 'ARTIFACT'], ['effects.js', 'EFFECT_EDITOR'],
];
// What each kind of problem means, for the report.
const KINDS = {
    'page-hscroll': 'The page scrolls sideways (something is wider than the window)',
    'off-window': 'Goes past the edge of the window',
    'out-of-card': 'Sticks out of its card',
    'clipped': 'Text cut off inside its box',
    'clipped-v': 'Text cut off at the bottom of its box',
    'spills': 'Text runs out of its box',
    'tiny': 'Text smaller than 11.5 px',
    'window-off-screen': 'A window runs off the screen and cannot be scrolled',
    'button-unreachable': "A window's last button is below the screen and cannot be reached",
};

// ---- Runs in the page ----------------------------------------------------------------------------
async function sheetLayout({ only = '', textSize = 'normal', windows = [], waitMs = 250 } = {}) {
    // Script errors while the check runs (listeners are added once, for every pass).
    if (!window.__layoutErrors) {
        const errs = window.__layoutErrors = [];
        window.addEventListener('error', e => errs.push(`Error: ${e.message} (${String(e.filename || '').split('/').pop()}:${e.lineno})`));
        window.addEventListener('unhandledrejection', e => errs.push(`Unhandled promise: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`));
        const consoleError = console.error.bind(console);
        console.error = (...args) => { errs.push(`console.error: ${args.map(a => (a && a.stack) || String(a)).join(' ')}`); consoleError(...args); };
    }
    const errStart = window.__layoutErrors.length;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitFor = async (test, ms = 8000) => {
        const t0 = Date.now();
        while (Date.now() - t0 < ms) { try { if (test()) return true; } catch { /* not yet */ } await sleep(50); }
        return false;
    };
    const { switchTab, setTextSize } = await import('./js/app.js');
    setTextSize(textSize, false);
    await sleep(waitMs);

    // Where a box is: its tag, id and classes, and the heading of its card or window.
    const name = el => {
        let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id;
        const c = [...el.classList].filter(x => !x.startsWith('ui-')).slice(0, 2); if (c.length) s += '.' + c.join('.');
        const card = el.closest('.card, [id$="-modal"], [role="dialog"]');
        const h = card && card.querySelector('h2, h3');
        return s + (h ? ` in “${h.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}”` : '');
    };
    const txt = el => String(el.matches('input, textarea') ? el.value : el.matches('select') ? (el.selectedOptions[0]?.textContent || '') : el.textContent).trim().replace(/\s+/g, ' ').slice(0, 60);
    // The part of a box actually shown: cut by every ancestor that clips (closed details, scrollers).
    const visRect = el => {
        const r = el.getBoundingClientRect(); let L = r.left, T = r.top, R = r.right, B = r.bottom;
        for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
            const o = getComputedStyle(a);
            if (o.display === 'none') return null;
            if (a.tagName === 'DETAILS' && !a.open && !el.closest('summary')) return null;
            if (o.overflowX !== 'visible' || o.overflowY !== 'visible') { const c = a.getBoundingClientRect(); L = Math.max(L, c.left); T = Math.max(T, c.top); R = Math.min(R, c.right); B = Math.min(B, c.bottom); }
        }
        return (R - L > 1 && B - T > 1) ? { left: L, top: T, right: R, bottom: B } : null;
    };
    const visible = el => { const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !!visRect(el); };
    const scrollerOf = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (/(auto|scroll)/.test(o.overflowX + o.overflowY)) return a; } return null; };

    // Problems under the boxes matched by `rootSel`.
    const detect = rootSel => {
        const out = [];
        const W = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > W + 1) out.push({ kind: 'page-hscroll', el: 'the page', text: '', detail: `${document.documentElement.scrollWidth} px wide in a ${W} px window` });
        for (const root of [...document.querySelectorAll(rootSel)].filter(r => r.getClientRects().length)) {
            for (const el of [...root.querySelectorAll('*')].filter(visible)) {
                const cs = getComputedStyle(el);
                const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
                const isField = el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), select, textarea');
                // Text cut off or running out of its own box (a deliberate "…" is fine, so is a scroller).
                if ((hasText || isField) && !/(auto|scroll)/.test(cs.overflowX)) {
                    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && cs.textOverflow !== 'ellipsis') {
                        out.push({ kind: cs.overflowX === 'hidden' || cs.overflowX === 'clip' || isField ? 'clipped' : 'spills', el: name(el), text: txt(el), detail: `needs ${el.scrollWidth} px, has ${el.clientWidth}` });
                    }
                    if (cs.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 3 && !isField && cs.webkitLineClamp === 'none') out.push({ kind: 'clipped-v', el: name(el), text: txt(el), detail: `needs ${el.scrollHeight} px, has ${el.clientHeight}` });
                }
                // Text and controls sticking out of their card or past the window's edge.
                if (hasText || isField || el.tagName === 'BUTTON') {
                    const r = el.getBoundingClientRect();
                    const card = el.parentElement && el.parentElement.closest('.card');
                    const scroller = scrollerOf(el);
                    if (card && !(scroller && card.contains(scroller) && scroller !== card)) {
                        const c = card.getBoundingClientRect();
                        if (r.right > c.right + 1 || r.left < c.left - 1) out.push({ kind: 'out-of-card', el: name(el), text: txt(el), detail: `${Math.round(r.left)}–${Math.round(r.right)} px, card ${Math.round(c.left)}–${Math.round(c.right)}` });
                    }
                    if (!scroller && (r.right > W + 1 || r.left < -1)) out.push({ kind: 'off-window', el: name(el), text: txt(el), detail: `${Math.round(r.left)}–${Math.round(r.right)} px, window ${W}` });
                    if (hasText && parseFloat(cs.fontSize) < 11.5) out.push({ kind: 'tiny', el: name(el), text: txt(el), detail: `${parseFloat(cs.fontSize)} px` });
                }
            }
        }
        return out;
    };
    // An open window: does it fit the screen, and can its last button be reached?
    const overlays = () => [...document.querySelectorAll('body > *, [id$="-modal"]')].filter(el => { const cs = getComputedStyle(el); return cs.position === 'fixed' && cs.display !== 'none' && el.getClientRects().length && +cs.zIndex >= 100 && !el.classList.contains('table-view'); });
    const windowFit = () => {
        const H = innerHeight, W = innerWidth, out = [];
        for (const ov of overlays()) {
            const box = ov.querySelector(':scope > .card, :scope > div') || ov;
            const r = box.getBoundingClientRect();
            const scrolls = el => { for (let a = el; a; a = a.parentElement) { const o = getComputedStyle(a); if (/(auto|scroll)/.test(o.overflowY) && a.scrollHeight > a.clientHeight) return true; if (a === ov) break; } return false; };
            if ((r.bottom > H + 1 || r.top < -1 || r.right > W + 1 || r.left < -1) && !scrolls(box)) out.push({ kind: 'window-off-screen', el: ov.id || ov.className, text: '', detail: `top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)} of ${H}; left ${Math.round(r.left)}, right ${Math.round(r.right)} of ${W}` });
            const btns = [...box.querySelectorAll('button')].filter(b => b.getClientRects().length);
            const last = btns[btns.length - 1];
            if (last && last.getBoundingClientRect().bottom > H && !scrolls(last)) out.push({ kind: 'button-unreachable', el: ov.id || ov.className, text: last.textContent.trim().slice(0, 30), detail: '' });
        }
        return out;
    };
    const closeAll = () => {
        document.getElementById('sheet-dialog')?.remove();
        ['pd-slot-menu', 'inv-row-menu', 'clock-menu'].forEach(id => document.getElementById(id)?.remove());
        for (const el of overlays()) if (el.id.endsWith('-modal') || el.getAttribute('role') === 'dialog' || el.id.includes('menu')) el.style.display = 'none';
    };

    const roster = document.getElementById('character-roster');
    if (!(await waitFor(() => roster && [...roster.options].some(o => o.value)))) return { characters: [], tabs: 0, windows: 0, issues: [], notOpened: [], errors: ['No characters appeared in the roster.'] };
    const tabIds = [...document.querySelectorAll('.tab-btn')].map(b => ((b.getAttribute('data-on-click') || '').match(/switchTab\('([^']+)'\)/) || [])[1]).filter(Boolean);
    const issues = [], notOpened = [], characters = [];
    let tabs = 0, wins = 0;
    for (const id of [...roster.options].map(o => o.value).filter(Boolean)) {
        const who = (roster.querySelector(`option[value="${CSS.escape(id)}"]`)?.textContent || id).replace(/\s*\(.*$/, '');
        if (only && !who.toLowerCase().includes(only.toLowerCase())) continue;
        closeAll();
        roster.value = id;
        roster.dispatchEvent(new Event('change'));
        if (!(await waitFor(() => window.currentFileName === id && window.currentCharacter))) { issues.push({ kind: 'error', where: who, el: '', text: 'did not open', detail: '' }); continue; }
        characters.push(who);
        await sleep(waitMs);
        const nav=document.getElementById('sheet-nav'), picker=document.getElementById('sheet-section');
        const jumpTo=id=>{
            if (!picker.offsetWidth) return switchTab(id);
            picker.value=id;
            picker.dispatchEvent(new Event('change',{bubbles:true}));
        };
        scrollTo(0,0);
        document.getElementById('appearance-btn').click();
        const appearance=document.getElementById('appearance-panel');
        if (!appearance.matches(':popover-open')) throw new Error('Appearance did not open');
        detect('#appearance-panel').forEach(i=>issues.push({...i,where:who+' · Appearance'}));
        appearance.hidePopover();
        switchTab('tab-overview');
        const sheet = window.currentCharacter;
        const originalSections = sheet.sheetSections;
        const guide = await import('./js/creation.js');
        guide.openCreationGuide();
        guide.ccSet('name','Guide test');
        guide.ccGo(1);
        const fillTotal = (field,value) => {
            field.value=value;
            field.dispatchEvent(new Event('input',{bubbles:true}));
        };
        const inputs = document.querySelectorAll('#creation-modal .cc-ab-input');
        if (inputs.length!==6) throw new Error('Ability inputs missing');
        inputs.forEach(field=>fillTotal(field,'12'));
        guide.ccGo(1);
        guide.ccPickClass('Fighter');
        guide.ccGo(1);
        guide.ccGo(1);
        const totals = document.querySelectorAll('#creation-modal input[type=number]');
        if (totals.length !== 2) throw new Error('Missing HP or gold input');
        fillTotal(totals[0],'6');
        fillTotal(totals[1],'0');
        if (guide.ccStepProblem() || guide.cc.gold !== 0 || guide.cc.hp !== 6) throw new Error('Creation totals lost');
        detect('#creation-modal').forEach(i=>issues.push({...i,where:who+' · starting totals'}));
        guide.closeCreationGuide();
        const {requestRollResult} = await import('./js/notes.js');
        const external = requestRollResult('Training check',100);
        const score = document.getElementById('nf-result');
        const enter = () => document.querySelector('#notes-form-modal [data-act=ok]').click();
        for (const val of ['', '0', '101', '4.5']) {
            score.value = val;
            enter();
            if (!score.isConnected) throw new Error('Invalid result accepted ' + val);
        }
        score.value='63';
        enter();
        if (await external !== 63) throw new Error('Manual result lost');
        const cancelled = requestRollResult('Retain Power',20);
        document.querySelector('#notes-form-modal [data-act=cancel]').click();
        if (await cancelled !== null) throw new Error('Cancelled result accepted');
        const configure = async (mode,visit='') => {
            document.getElementById('sheet-sections-btn').click();
            const modal = document.getElementById('notes-form-modal');
            if (!modal) throw new Error('Sheet sections missing');
            detect('#notes-form-modal').forEach(i=>issues.push({...i,where:who+' · Sheet sections'}));
            for (const field of modal.querySelectorAll('select')) field.value = field.id === 'nf-visit' ? visit : mode;
            modal.querySelector('[data-act=ok]').click();
            await sleep(waitMs);
        };
        await configure('auto');
        if (sheet.sheetSections) throw new Error('Auto settings did not reset');
        const {sheetTabVisible} = await import('./js/app.js');
        for (const tab of tabIds) {
            if (sheetTabVisible(sheet,tab) !== !!picker.querySelector('option[value="' + tab + '"]'))
                throw new Error('Section picker visibility mismatch ' + tab);
        }
        await configure('hide','tab-map');
        if (picker.value !== 'tab-map' || document.getElementById('btn-tab-mass').style.display !== 'none')
            throw new Error('One-time visit or tab hiding failed');
        switchTab('tab-overview');
        if (picker.options.length !== 1) throw new Error('Temporary tab remained visible');
        await configure('show');
        switchTab('tab-holdings');
        const subnav = document.getElementById('sheet-subnav');
        if (subnav.children.length !== 3) throw new Error('Missing Estates & Command pages');
        subnav.children[1].click();
        if (picker.value !== 'tab-dominion') throw new Error('Dominion navigation failed');
        switchTab('tab-overview');
        document.getElementById('campaign-btn').click();
        if (!document.getElementById('campaign-menu').matches(':popover-open')) throw new Error('Campaign menu missing');
        detect('#campaign-menu').forEach(i=>issues.push({...i,where:who+' · campaign menu'}));
        document.querySelector('#campaign-menu [data-on-click*=campaignTool][data-on-click*=rules]').click();
        if (!await waitFor(()=>document.getElementById('nf-copy'))) throw new Error('Campaign rules shortcut failed');
        document.querySelector('#notes-form-modal [data-act=cancel]').click();
        if (!await waitFor(()=>!document.getElementById('roster-modal').offsetWidth)) throw new Error('Campaign tools left roster open');
        if (!picker.querySelector('option[value="tab-map"]')) throw new Error('Cannot restore map');
        // Exercise every available tab and all empty panels even for a new character.
        jumpTo('tab-notes');
        scrollTo(0,0);
        jumpTo('tab-inventory');
        await sleep(waitMs);
        if (picker.value!=='tab-inventory') throw new Error('Section picker did not switch tabs');
        document.getElementById('gear-find').click();
        const search=document.getElementById('inv-search');
        await sleep(waitMs);
        if (document.activeElement!==search || search.getBoundingClientRect().top<nav.getBoundingClientRect().bottom-1 ||
            search.getBoundingClientRect().bottom>innerHeight) throw new Error('Find item did not bring search into view');
        search.blur();
        const depth=scrollY;
        jumpTo('tab-notes');
        await sleep(waitMs);
        if (document.getElementById('tab-notes').getBoundingClientRect().top<nav.getBoundingClientRect().bottom-2) throw new Error('Notes opened too far down');
        jumpTo('tab-inventory');
        await sleep(waitMs);
        if (Math.abs(scrollY-depth)>4) throw new Error('Inventory position lost '+depth+' to '+scrollY);
        const jump=document.getElementById('sheet-jump');
        if (jump.offsetWidth) {
            jump.selectedIndex=1;
            jump.dispatchEvent(new Event('change'));
            await sleep(waitMs);
            if (Math.abs(document.getElementById('gear-hub').getBoundingClientRect().top-nav.offsetHeight-10)>3)
                throw new Error('Loadouts jump missed the start of Inventory');
        }
        if (innerHeight===500 && nav.offsetHeight>167) throw new Error('Compact navigation too tall '+nav.offsetHeight);
        scrollTo(0,0);
        for (const tab of tabIds) {
            const button = [...document.querySelectorAll('.tab-btn')].find(b => (b.getAttribute('data-on-click') || '').includes(`'${tab}'`));
            if (!button || button.style.display === 'none') continue;
            switchTab(tab);
            await sleep(waitMs);
            if (['tab-core','tab-notes','tab-arcana'].includes(tab)) {
                const unnamed = [...document.getElementById(tab).querySelectorAll('input,select,textarea')]
                    .filter(e => e.offsetWidth && !e.labels?.length && !e.ariaLabel && !e.title && !e.getAttribute('aria-labelledby'));
                if (unnamed.length) throw new Error('Unnamed fields in ' + tab + ' ' + unnamed.map(e => e.id || e.placeholder));
            }
            if (tab === 'tab-notes') {
                const calModule=await import('./js/calendar.js');
                const cal=calModule.calendarState(), previousPlan=cal.downtime, originalTime=cal.t;
                cal.downtime=[];
                const launch=()=>document.querySelector('[data-on-click="openDowntime()"]').click();
                launch();
                const dt=id=>document.getElementById('dt-'+id);
                dt('add').click();
                dt('kind').value='rest';
                dt('week').click();
                dt('name').value='Quiet week in Glantri';
                detect('#downtime-planner').forEach(i=>issues.push({...i,where:who+' · plan activity'}));
                dt('edit').requestSubmit();
                if (cal.downtime[0]?.days!==7 || cal.t!==originalTime) throw new Error('Planning should leave time unchanged');
                dt('close').click();
                calModule.openCalendar();
                if (!document.querySelector('#calendar-modal .cal-planned')?.title.includes('Quiet week')) throw new Error('Planned calendar marker missing');
                document.querySelector('#calendar-modal [data-on-click*="openDowntime"]').click();
                const op=name=>dt('page').querySelector('[data-op="'+name+'"]').click();
                op('pause');
                if (!cal.downtime[0].paused) throw new Error('Downtime pause failed');
                op('pause');
                op('review');
                dt('count').value='2';
                dt('count').dispatchEvent(new Event('input'));
                if (dt('run').disabled || !dt('preview').textContent.includes('Full rest')) throw new Error('Missing downtime preview');
                detect('#downtime-planner').forEach(i=>issues.push({...i,where:who+' · downtime review'}));
                dt('back').click();
                op('remove');
                op('confirm');
                dt('close').click();
                if (cal.t!==originalTime || cal.downtime.length) throw new Error('Cancelled downtime changed the calendar');
                if (previousPlan) cal.downtime=previousPlan; else delete cal.downtime;
                document.getElementById('rules-btn').click();
                const rules=document.getElementById('rules-library');
                if (!rules?.open) throw new Error('Rules compendium did not open');
                const query=rules.querySelector('#rules-query');
                query.value='fireball';
                query.dispatchEvent(new Event('input',{bubbles:true}));
                const detail=rules.querySelector('#rules-detail');
                if (!detail.textContent.includes('20d6')) throw new Error('Missing Fireball cap');
                const hits=rules.querySelectorAll('#rules-results button');
                hits[1].click();
                if (!detail.textContent.includes('shadow shaman')) throw new Error('Missing shaman variant');
                const source=rules.querySelector('#rules-source');
                source.value='Rules Cyclopedia';
                source.dispatchEvent(new Event('change',{bubbles:true}));
                if (!detail.textContent.includes('arcane')) throw new Error('Rules book filter failed');
                detect('#rules-library').forEach(i=>issues.push({...i,where:who+' · rules compendium'}));
                if (rules.querySelector('#rules-star').getAttribute('aria-pressed')==='false') rules.querySelector('#rules-star').click();
                rules.querySelector('#rules-reset').click();
                rules.querySelector('#rules-more').click();
                if (rules.querySelectorAll('[data-index]').length!==100) throw new Error('Rules pagination failed');
                rules.querySelector('#rules-close').click();
                await sleep(waitMs);
                const ch=window.currentCharacter;
                document.getElementById('rules-btn').click();
                const again=document.getElementById('rules-library');
                again.querySelector('#rules-pins').click();
                if (!again.querySelector('#rules-results').textContent.includes('Fireball')) throw new Error('Rule bookmark lost');
                again.querySelector('#rules-star').click();
                again.querySelector('#rules-reset').click();
                again.querySelector('#rules-personal').click();
                if (!again.querySelector('#rules-detail').textContent.includes('On this sheet')) throw new Error('Character rules missing');
                again.querySelector('#rules-close').click();
                await sleep(waitMs);
                const journal=await import('./js/notes.js');
                const origNotes=ch.campaignNotes;
                const person=journal.newContact({name:'Liora',id:'lia'});
                ch.campaignNotes={journalEntries:[],npcs:[person,journal.newContact({name:'Corin',id:'cor'})],
                    factions:[{name:'Guild of Glass',id:'glass'}],contactsMigrated:true};
                journal.openJournalModal();
                const byId=id=>document.getElementById(id);
                byId('journal-entry-title').value='A broken seal';
                byId('journal-entry-content').value='The seal was blue.';
                document.querySelector('#journal-extra details').open=true;
                byId('jr-place').value='Glantri';
                byId('jr-tags').value='Investigation';
                byId('jr-follow').value='Find the courier';
                document.querySelector('#journal-extra [data-id="lia"]').click();
                document.querySelector('#journal-extra [data-id="glass"]').click();
                detect('#journal-entry-modal').forEach(i=>issues.push({...i,where:who+' · journal links'}));
                journal.saveCurrentJournalEntry();
                const entry=ch.campaignNotes.journalEntries[0];
                if (entry.participants.length!==2 || !entry.followUp) throw new Error('Journal links were not saved');
                byId('jr-mode').value='open';
                byId('jr-query').value='Liora Glantri';
                byId('jr-query').dispatchEvent(new Event('input',{bubbles:true}));
                if (!byId('journal-entries-container').textContent.includes('A broken seal')) throw new Error('Journal search failed');
                const globalSearch = byId('notes-search');
                globalSearch.value='broken seal';
                globalSearch.dispatchEvent(new Event('input',{bubbles:true}));
                byId('jr-query').value='__missing_session__';
                byId('jr-query').dispatchEvent(new Event('input',{bubbles:true}));
                if (!byId('jr-filter-summary').offsetWidth || !byId('jr-result-count').textContent.startsWith('0 of ') ||
                    byId('jr-mode').value!=='open' || byId('jr-query').value!=='__missing_session__')
                    throw new Error('Journal filters lost on empty results');
                byId('jr-filter-summary').querySelector('button').click();
                if (byId('jr-mode').value || byId('jr-query').value || !byId('jr-filter-summary').hidden ||
                    !byId('journal-entries-container').textContent.includes('A broken seal') || globalSearch.value!=='broken seal')
                    throw new Error('Journal reset failed or changed global Notes search');
                globalSearch.value='';
                globalSearch.dispatchEvent(new Event('input',{bubbles:true}));
                byId('jr-mode').value='open';
                byId('jr-mode').dispatchEvent(new Event('change',{bubbles:true}));
                const contact=journal.openContactEditor('lia');
                byId('nf-name').value='Liora Grey';
                byId('nf-bond').value='Mentor';
                byId('nf-attitude').value='friendly';
                byId('nf-owe').value='A letter';
                document.querySelector('#notes-form-modal .jr-ties').open=true;
                document.querySelector('[data-tie="cor"]').value='Teacher of';
                detect('#notes-form-modal').forEach(i=>issues.push({...i,where:who+' · relationship editor'}));
                document.querySelector('#notes-form-modal [data-act=ok]').click();
                await contact;
                if (!person.relationshipHistory?.length || person.connections[0]?.id!=='cor' || entry.participants[0]?.name!=='Liora Grey')
                    throw new Error('Contact connections failed');
                journal.openContactEditor('lia');
                document.querySelector('#notes-form-modal .nf-mentions a').click();
                await sleep(waitMs);
                if (!document.querySelector('#journal-extra [data-id="lia"]:checked')) throw new Error('Journal backlink failed');
                document.querySelector('#journal-extra details').open=true;
                document.querySelector('#journal-extra .link-btn').click();
                await sleep(waitMs);
                if (byId('nf-name')?.value!=='Liora Grey') throw new Error('Journal participant navigation failed');
                journal.notesCloseForm();
                journal.openJournalModal(entry.id);
                byId('jr-resolved').click();
                journal.saveCurrentJournalEntry();
                if (!entry.resolved || byId('journal-entries-container').querySelector('.nj-row')) throw new Error('Follow-up filter failed');
                byId('jr-query').value=byId('jr-mode').value='';
                ch.campaignNotes=origNotes;
                journal.renderContacts();
                journal.renderJournalEntriesList();
                const original={roster:ch.roster,bio:ch.bio};
                ch.roster={nationality:'Boldavian',campaign:'Glantri'};
                ch.bio={...ch.bio,background:{},backstory:'An old story'};
                const bg = await import('./js/background.js');
                bg.renderBackground();
                const root=document.getElementById('mystara-background');
                const ideas=()=>root.querySelector('#origin-ideas-enabled');
                if (!ideas().checked) ideas().click();
                const opener=root.querySelector('[data-on-click="editBackground()"]');
                opener.click();
                if (!await waitFor(()=>document.getElementById('origin-fill'))) throw new Error('Missing background editor '+opener.outerHTML+' '+document.querySelector('.origin-guide')?.innerText+' '+window.__layoutErrors.slice(-2));
                if (!document.querySelector('.origin-guide').textContent.includes('Boldavia')) throw new Error('Missing principality suggestion');
                const page = label => [...document.querySelectorAll('.profile-pages button')].find(b=>b.textContent===label).click();
                page('Roster');
                byId('nf-nickname').value='Sparrow';
                page('Biography');
                byId('nf-bio-homeland').value='Karameikos';
                page('Mystara');
                if (!byId('nf-nationality').offsetWidth) throw new Error('Nationality missing in profile');
                page('Background');
                document.getElementById('nf-occupation').value='Scribe';
                const region=document.getElementById('nf-region');
                region.value='Darokin';
                region.dispatchEvent(new Event('input',{bubbles:true}));
                document.getElementById('origin-fill').click();
                detect('#notes-form-modal').forEach(i=>issues.push({...i,where:who+' · background editor'}));
                document.querySelector('#notes-form-modal [data-act=ok]').click();
                await sleep(waitMs);
                if (ch.roster.nickname!=='Sparrow' || ch.bio.homeland!=='Karameikos' || ch.bio.background?.occupation!=='Scribe' || !ch.bio.background?.upbringing.includes('accounts') ||
                    ch.roster.nationality!=='Boldavian' || ch.bio.backstory!=='An old story') throw new Error('Background fields were lost');
                root.querySelector('details').open=true;
                detect('#mystara-background').forEach(i=>issues.push({...i,where:who+' · background card'}));
                const suggestion=[...root.querySelectorAll('details button')].find(b=>!b.textContent.includes('✓') && b.dataset.onClick.startsWith('originSkill'));
                if (suggestion) {
                    const count=ch.skills?.length || 0;
                    suggestion.click();
                    const selected=document.querySelector('#skill-select option:checked');
                    if (!selected || !selected.textContent.startsWith(suggestion.textContent) || (ch.skills?.length || 0)!==count)
                        throw new Error('Background skill preview failed');
                    (await import('./js/skills.js')).closeAddSkillModal();
                }
                ideas().click();
                bg.renderBackground();
                if (ideas().checked || root.querySelector('.origin-ideas')) throw new Error('Regional ideas still visible');
                root.querySelector('[data-on-click="editBackground()"]').click();
                if (!await waitFor(()=>byId('origin-ideas-toggle')) || byId('origin-fill') || !document.querySelector('.origin-guide').hidden)
                    throw new Error('Disabled ideas shown in editor');
                if (byId('nf-occupation').value!=='Scribe') throw new Error('Hiding ideas changed the saved background');
                byId('nf-occupation').value='Archivist';
                byId('origin-ideas-toggle').click();
                if (!byId('origin-fill') || !ideas().checked || !root.querySelector('.origin-ideas') || byId('nf-occupation').value!=='Archivist')
                    throw new Error('Restoring ideas failed or reset the draft');
                journal.notesCloseForm();
                Object.assign(ch,original);
                bg.renderBackground();
            }
            if (tab === 'tab-arcana') {
                const arc = await import('./js/arcana.js'), research = await import('./js/arcana-research.js');
                const root = document.getElementById('arcana-root'), ch = window.currentCharacter;
                const original = {arcana:ch.arcana,spellbook:ch.spellbook,chronicle:ch.chronicle};
                ch.spellbook = {knownSpellIds:[],customSpells:[],preparedSpells:{}};
                ch.chronicle=[];
                ch.arcana = {sections:{school:true},craft:{order:'alchemy'},wizardXp:false,
                    library:{own:true,value:5000,books:[{id:'ref',title:'Winter',value:200}]}};
                research.addResearchProject('spell',{name:'Frost Petal',source:'new',isNew:true,level:2});
                const clickArc = label=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===label).click();
                const submitArc = async values=>{
                    for (const [k,v] of Object.entries(values)) document.getElementById('nf-'+k).value=v;
                    document.querySelector('#notes-form-modal [data-act=ok]').click();
                    await sleep(waitMs);
                };
                clickArc('Add facility');
                await submitArc({name:'Tower',type:'field',circle:'2'});
                clickArc('Experiment');
                await submitArc({name:'Ice',outcome:'Succeeded'});
                if (ch.arcana.facilities[0].uses!==9) throw new Error('Field lab use failed');
                clickArc('Add ingredient');
                await submitArc({name:'Ice crystal',qty:'3',hd:'2'});
                clickArc('Assign component');
                await submitArc({qty:'2'});
                clickArc('Edit plan');
                await submitArc({book:'ref',lab:ch.arcana.facilities[0].id,description:'An icy flower',notes:'Winter'});
                clickArc('Plan studies');
                await submitArc({goal:'alch_find',notes:'Study minerals'});
                if (!ch.arcana.craft.goal || ch.arcana.research[0].requirements[0].qty!==2) throw new Error('Study or ingredient plan failed');
                root.querySelectorAll('.arc-desk details, details.arc-desk, #research-school').forEach(d=>d.open=true);
                detect('#arcana-root').forEach(i=>issues.push({...i,where:who+' · research plans'}));
                research.resolveResearch(ch.arcana.research[0].id,true);
                if (ch.spellbook.customSpells[0]?.description!=='An icy flower' || !root.querySelector('#research-archive').textContent.includes('Frost Petal'))
                    throw new Error('Discovery journal failed');
                research.addResearchProject('item',{name:'Moon seal',effects:'2, 3'});
                clickArc('Record Roll20 results');
                await submitArc({check0:'Passed',check1:'Failed'});
                if (ch.arcana.research[1].plan.checkNotes[1]!=='Failed') throw new Error('Enchantment check notes failed');
                Object.assign(ch,original);
                arc.renderArcana();
                (await import('./js/magic.js')).renderSpellbooks();
            }
            if (tab === 'tab-spellbook') {
                const magic = await import('./js/magic.js'), ch = window.currentCharacter;
                const root = document.getElementById('spellbook-section');
                const originalBook = ch.spellbook;
                if (magic.getProfileByKey('main')?.type==='arcane' && !magic.getProfileByKey('main').spellList) {
                    ch.spellbook = {knownSpellIds:[],customSpells:[
                        {id:'test_plan',name:'Moonlight',isCustom:true,level:1,casterType:'arcane'},
                        {id:'test_future',name:'Aurora',isCustom:true,level:9,casterType:'arcane'}],preparedSpells:{test_plan:1}};
                    magic.renderSpellbooks();
                    const click = name=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===name).click();
                    if (magic.getProfileByKey('main').slots.length<9 && !root.querySelector('.mag-future')?.textContent.includes('Aurora'))
                        throw new Error('Future spell missing from reference list');
                    root.querySelector('.mag-planner details').open=true;
                    click('Save current');
                    document.getElementById('nf-name').value='Wilderness';
                    const submit = async ()=>{
                        document.querySelector('#notes-form-modal [data-act=ok]').click();
                        await sleep(waitMs);
                    };
                    await submit();
                    click('Clear ready copies');
                    await submit();
                    if (ch.spellbook.preparedSpells.test_plan) throw new Error('Clear preparation failed');
                    click('Preview & apply');
                    await submit();
                    if (ch.spellbook.preparedSpells.test_plan!==1) throw new Error('Applying a preparation failed');
                    const star = root.querySelector('.mag-spell .mag-star');
                    const title = root.querySelector('.mag-spell-name');
                    const centre = el=>el.getBoundingClientRect().top+el.offsetHeight/2;
                    if (Math.abs(centre(star)-centre(title))>2) throw new Error('Favourite and spell title do not share a row');
                    star.click();
                    root.querySelector('.mag-spell-name').click();
                    root.querySelector('.mag-spell .mag-personal button').click();
                    document.getElementById('nf-notes').value='Cross the river';
                    await submit();
                    magic.magNarrow('main','status','favorite');
                    magic.setSpellSearch('main','river');
                    if (!root.querySelector('.mag-spell')) throw new Error('Favourite spell note search failed');
                    detect('#spellbook-section').forEach(i=>issues.push({...i,where:who+' · spell plans'}));
                    magic.magNarrow('main','reset','');
                    magic.openCompendiumModal();
                    const choices = document.querySelectorAll('.mag-comp-choice input');
                    choices[0].click();
                    choices[1].click();
                    document.getElementById('compendium-search').value='no-match-search';
                    magic.renderCompendiumList();
                    document.getElementById('compendium-add').click();
                    if (ch.spellbook.knownSpellIds.length!==2) throw new Error('Bulk spell selection failed');
                    ch.spellbook=originalBook;
                    magic.renderSpellbooks();
                }
            }
            if (tab === 'tab-inventory') {
                const hub = document.getElementById('gear-hub'), ch = window.currentCharacter;
                const saved = ch.loadouts, pd = ch.paperdoll, inv = ch.inventory;
                const gear = await import('./js/gear.js');
                ch.loadouts = [];
                ch.paperdoll = {shirt:{name:'Travel shirt',slot:'shirt',weight:5}};
                ch.inventory = [];
                gear.renderGear();
                hub.querySelector('.gear-line button').click();
                document.getElementById('nf-name').value = 'Road';
                document.querySelector('#notes-form-modal [data-act=ok]').click();
                await sleep(waitMs);
                if (!ch.loadouts[0]?.slots.shirt?.key) throw new Error('Loadout save failed');
                ch.inventory.push({...ch.paperdoll.shirt,qty:1,location:'Backpack'});
                ch.paperdoll = {};
                gear.renderGear();
                const clickGear = label => [...hub.querySelectorAll('button')].find(b=>b.textContent===label).click();
                clickGear('Preview');
                if (!document.querySelector('.gear-compare')?.textContent.includes('Travel shirt')) throw new Error('Missing gear comparison');
                document.querySelector('#notes-form-modal [data-act=ok]').click();
                await sleep(waitMs);
                if (ch.paperdoll.shirt?.name!=='Travel shirt' || ch.inventory.length) throw new Error('Loadout switch failed');
                const sets = ch.gearSets, packs = ch.packs;
                ch.gearSets = [];
                ch.packs = [];
                gear.renderGear();
                hub.querySelectorAll('details').forEach(el=>el.open=true);
                const gearForm = async values => {
                    for (const [key,val] of Object.entries(values)) document.getElementById('nf-'+key).value = val;
                    document.querySelector('#notes-form-modal [data-act=ok]').click();
                    await sleep(waitMs);
                };
                clickGear('Create set');
                await gearForm({name:'Dragon'});
                clickGear('Add threshold');
                await gearForm({count:'1'});
                await gearForm({name:'Guardian'});
                clickGear('History & set');
                await gearForm({gearSet:'Dragon',tags:'Gift',estimate:'75'});
                if (!hub.querySelector('#gear-sets').textContent.includes('1 worn') || !ch.gearSets[0]?.tiers[0]?.sheetEffects.length)
                    throw new Error('Equipment set hook failed');
                clickGear('New container');
                await gearForm({name:'Case',weight:'5',capacity:'60'});
                if (ch.packs[0]?.capacity!==60) throw new Error('Container creation failed');
                hub.querySelectorAll('details').forEach(el=>el.open=true);
                detect('#gear-hub').forEach(i=>issues.push({...i,where:who+' · inventory dashboard'}));
                hub.querySelectorAll('details').forEach(el=>el.open=false);
                ch.gearSets = sets;
                ch.packs = packs;
                ch.paperdoll = pd;
                ch.inventory = inv;
                if (saved) ch.loadouts = saved;
                else delete ch.loadouts;
                (await import('./js/paperdoll.js')).afterEquipChange();
                (await import('./js/inventory.js')).syncInventoryUI();
            }
            if (tab === 'tab-overview') {
                const root = document.getElementById('overview-root');
                const ch = window.currentCharacter;
                const savedLayout = ch.overview;
                const overview = await import('./js/overview.js');
                overview.overviewArrange('', 'reset');
                if (root.querySelectorAll('.ov-panel').length !== 9 || !root.querySelector('#ov-identity h2').textContent.includes(ch.name))
                    throw new Error('Character overview did not render all sections');
                root.querySelector('#ov-customize').click();
                root.querySelector('#ov-control-gear').click();
                if (root.querySelector('#ov-gear') || root.querySelector('#ov-settings').hidden) throw new Error('Overview hide failed');
                root.querySelector('#ov-control-gear').click();
                root.querySelector('#ov-control-stats').parentElement.querySelector('.icon-btn').click();
                if (ch.overview.order[1] !== 'stats') throw new Error('Overview move failed');
                detect('#ov-settings').forEach(i => issues.push({ ...i, where:who + ' · overview settings' }));
                root.querySelector('#ov-settings .ov-heading button').click();
                root.querySelector('#ov-customize').click();
                if (ch.overview || !root.querySelector('#ov-settings').hidden) throw new Error('Overview reset failed');
                const magic = await import('./js/magic.js');
                const books = magic.availableSpellbooks(ch);
                const count = document.getElementById('ss-spells-wrap');
                if (!!count?.getClientRects().length !== !!books.length) throw new Error('Spellbook shortcut visibility');
                for (const [index, book] of books.entries()) {
                    const link = [...root.querySelectorAll('#ov-magic button')].find(b => b.textContent === book.title);
                    for (const shortcut of index ? [link] : [link, count]) {
                        shortcut.click();
                        await sleep(waitMs);
                        const card = document.getElementById(book.anchor);
                        if (!card?.getClientRects().length || card.classList.contains('ui-folded') ||
                            card.getBoundingClientRect().top >= innerHeight) throw new Error('Spellbook shortcut failed ' + shortcut.textContent);
                        switchTab(tab);
                        await sleep(waitMs);
                    }
                }
                root.querySelector('#ov-stats .link-btn').click();
                if (!document.querySelector('#tab-core.active-tab')) throw new Error('Overview tab shortcut failed');
                switchTab(tab);
                await sleep(waitMs);
                if (savedLayout) ch.overview = savedLayout;
                const sidebar = await import('./js/table-view.js');
                const original = ch.sessionSidebar;
                const wasOpen = sidebar.tableViewOpen();
                const get = id => document.getElementById(id);
                const temp = get('hp-temp').value;
                const hp = get('hp-current').value;
                const amount = (id,value,event) => {
                    get(id).value = value;
                    get(id).dispatchEvent(new Event(event,{bubbles:true}));
                };
                const wand = { name:'Sidebar pool', charges:4, pool:{max:6}, magic:true, powers:[{kind:'charges',name:'Light',charges:5,remaining:2}] };
                ch.inventory.push(wand);
                sidebar.toggleTableView(true);
                sidebar.tableArrange('reset');
                if (!get('tv-amount')) throw new Error('Sidebar did not open');
                amount('tv-temp','4','change');
                amount('tv-amount','2','input');
                get('tv-content-hp').querySelector('.hp-dmg-btn').click();
                await sleep(waitMs);
                if (get('hp-temp').value !== '2' || get('hp-current').value !== hp) throw new Error('Temporary HP did not absorb damage');
                amount('tv-temp',temp,'change');
                const charge = [...get('tv-content-charges').querySelectorAll('.tv-row')].find(el => el.textContent.includes('Sidebar pool · Light'));
                charge.querySelector('.tv-step button').click();
                if (wand.powers[0].remaining !== 1 || wand.charges !== 4) throw new Error('Sidebar spent the wrong charge');
                get('tv-fold-hp').click();
                if (!get('tv-content-hp').hidden) throw new Error('Sidebar collapse failed');
                get('tv-settings').click();
                get('tv-set-hp').click();
                get('tv-set-spells').parentElement.querySelector('.icon-btn').click();
                if (ch.sessionSidebar.order[0] !== 'spells') throw new Error('Sidebar reorder failed');
                detect('.table-view').forEach(i => issues.push({...i, where:who + ' · sidebar settings'}));
                get('tv-settings').click();
                switchTab('tab-notes');
                await sleep(waitMs);
                if (get('tv-fold-hp') || get('table-view').hidden) throw new Error('Sidebar preferences lost on tab switch');
                sidebar.tableArrange('reset');
                for (const id of ['attacks','saves','skills','defence']) get('tv-fold-'+id)?.click();
                await sleep(waitMs);
                detect('.table-view').forEach(i => issues.push({...i, where:who + ' · session sidebar'}));
                ch.inventory = ch.inventory.filter(it => it !== wand);
                if (original) ch.sessionSidebar = original;
                else delete ch.sessionSidebar;
                sidebar.toggleTableView(wasOpen);
                switchTab(tab);
                await sleep(waitMs);
            }
            tabs++;
            const label = (button.textContent || tab).trim();
            detect(`#${tab}, .sheet-header, #status-strip, .sheet-nav, .table-view`).forEach(i => issues.push({ ...i, where: `${who} · ${label} tab` }));
        }
        for (const [mod, fn, args] of windows) {
            closeAll();
            const label = `${fn}${args ? `(${args.map(a => JSON.stringify(a)).join(', ')})` : ''}`;
            try {
                const m = await import(`./js/${mod}`);
                if (mod === 'roster.js') {
                    document.getElementById('roster-btn').click();
                    if (!await waitFor(() => document.querySelector('#roster-results .rr-face'))) throw new Error('Roster did not open');
                    const body = document.getElementById('roster-body');
                    const button = label => [...body.querySelectorAll('button')].find(b => b.textContent === label);
                    const manage = body.querySelector('#rr-manage summary');
                    manage.click();
                    if (!button('Import JSON').offsetWidth || !button('Campaign rules').offsetWidth)
                        throw new Error('Roster management actions missing');
                    manage.click();
                    const query = document.getElementById('roster-search');
                    query.value = '___impossible___';
                    query.dispatchEvent(new Event('input', { bubbles:true }));
                    if (body.querySelector('.rr-face')) throw new Error('Roster search failed');
                    button('Reset').click(); await sleep(0);
                    button(fn === 'ROSTER_TABLE' ? 'Table view' : 'Card view')?.click(); await sleep(0);
                    if (!body.querySelector(fn === 'ROSTER_TABLE' ? '.rr-scroll tr td' : '.rr-entry')) throw new Error(fn + ' layout failed ' + body.innerText.slice(0,260) + window.__layoutErrors.slice(-2));
                    if (fn === 'ROSTER_WORLD') {
                        button('Profile').click();
                        if (!await waitFor(() => document.getElementById('nf-birthplace'))) throw new Error('Mystara form failed to open');
                        [...document.querySelectorAll('.profile-pages button')].find(b=>b.textContent==='Mystara').click();
                        const nation = document.getElementById('nf-nationality');
                        const other = document.getElementById('nf-nationality-custom');
                        if (!nation.querySelector('optgroup[label="Glantri"] option[value="Boldavian"]') ||
                            !nation.querySelector('optgroup[label="Karameikos"] option[value="Traladaran"]') ||
                            !document.getElementById('nf-heritage')) throw new Error('Missing regional nationalities');
                        const before = nation.value;
                        nation.value = '__custom__';
                        nation.dispatchEvent(new Event('change'));
                        if (other.hidden) throw new Error('Missing custom nationality field');
                        nation.value = before;
                        nation.dispatchEvent(new Event('change'));
                        if (other.hidden !== (before !== '__custom__')) throw new Error('Incorrect custom field visibility');
                    } else if (fn === 'ROSTER_PROFILE') {
                        const rules = await import('./js/campaign-rules.js');
                        const sheet = window.currentCharacter;
                        const originalProfile = sheet.roster;
                        sheet.roster = {campaign:'Test campaign'};
                        button('Campaign rules').click();
                        document.getElementById('nf-name').value='Test campaign';
                        document.querySelector('#notes-form-modal [data-act=ok]').click();
                        if (!await waitFor(()=>document.getElementById('nf-spells'))) throw new Error('Campaign settings missing');
                        document.getElementById('nf-spells').value='rest';
                        document.getElementById('nf-activeHp').value='0';
                        document.getElementById('nf-rulings').value='A < B';
                        detect('#notes-form-modal').forEach(i=>issues.push({...i,where:who+' · campaign rules'}));
                        document.querySelector('#notes-form-modal [data-act=ok]').click();
                        if (!await waitFor(()=>rules.campaignRule('spells')==='rest')) throw new Error('Campaign rules were not applied');
                        if (rules.campaignHealing(sheet,false)!==0) throw new Error('Campaign healing override failed');
                        sheet.roster=originalProfile;
                        rules.setRuleCampaigns(await window.api.getParties());
                        await sleep(waitMs);
                        button('Profile').click();
                        if (!await waitFor(()=>document.getElementById('nf-ruleMode'))) throw new Error('Missing opt-out');
                        if (!document.getElementById('nf-status')) throw new Error('Roster profile failed to open');
                    } else {
                        body.querySelector('#rr-filters').open = true;
                        const choose = value => {
                            const field = [...body.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === value));
                            field.value = value;
                            field.dispatchEvent(new Event('change',{ bubbles:true }));
                        };
                        choose('Artifacts');
                        choose('Everywhere');
                        choose('Strength');
                        if (!body.querySelector('.rr-score input')) throw new Error('Missing ability filter');
                        button('More').click();
                        if (!button('Archive')) throw new Error('Missing archive action');
                    }
                } else if (fn === 'EFFECT_EDITOR') {
                    switchTab('tab-core');
                    document.querySelector('#sheet-effects button[data-on-click^=editSheetEffect]').click();
                    const form = document.getElementById('notes-form-modal');
                    form.querySelector('#nf-name').value = 'Ward';
                    form.querySelector('#fx-add').click();
                    form.querySelectorAll('.fx-mod select:first-child')[1].value = 'saves';
                    form.querySelector('#fx-add').click();
                    const ability = form.querySelector('.fx-mod:last-child');
                    const stat = ability.querySelector('select');
                    stat.value = 'strength';
                    stat.dispatchEvent(new Event('change'));
                    const mode = ability.querySelector('.fx-mode');
                    mode.value = 'set';
                    mode.dispatchEvent(new Event('change'));
                    ability.querySelector('input').value = '18';
                } else if (fn === 'ADVANCED_FORGE') {
                    m.openForgeProject();
                    m.forgeItemSet('type', 'staff');
                    m.forgePower(0, 'name', 'Moonlight');
                    m.forgePower(0, 'use', 'shared');
                    const options = await import('./js/forge-options.js');
                    options.forgeOption('sentient', true);
                    options.forgeOption('makerLevel', '10');
                    options.forgeOption('recovery', 'day');
                    document.querySelectorAll('.cat-forge details').forEach(el => { el.open = true; });
                } else if (fn === 'MY_ITEMS') {
                    m.openForgeProject();
                    m.forgeItemSet('type', 'ring');
                    m.forgePower(0, 'name', 'Moonlight');
                    document.querySelector('#catalogue-body [data-on-click="saveForgeDesign()"]').click();
                    document.getElementById('nf-tags').value = 'Alfheim';
                    document.querySelector('#notes-form-modal [data-act="ok"]').click();
                    await sleep(waitMs);
                    m.setCatalogueTab('custom');
                    const row = '#catalogue-body .cat-row .arc-name';
                    if (!(await waitFor(() => document.querySelector(row)))) throw new Error('Saved ring missing from My items');
                    document.querySelector(row).click();
                } else if (fn === 'FORGE_POWERS') {
                    m.openForgeProject();
                    m.forgeItemSet('type', 'wand');
                    m.forgePower(0, 'name', 'Moonlight');
                    m.forgePower(0, 'use', 'charges');
                    m.forgePower(0, 'restrict', 2);
                    m.forgePowerAdd();
                    m.forgePower(1, 'name', 'Starlight');
                    m.forgePower(1, 'use', 'perday');
                } else if (fn === 'ARTIFACT') {
                    const ch = window.currentCharacter;
                    const items = [...(ch?.inventory || []), ...Object.values(ch?.paperdoll || {})].filter(Boolean);
                    const it = items.find(i => i.artifact);
                    if (it) m.openArtifactEditor(it.artifact.id || it.id); else if ((ch?.inventory || []).length) m.openArtifactForItem(0); else continue;
                } else if (typeof m[fn] !== 'function') { notOpened.push(`${mod} ${fn}: no such function (update WINDOWS in tests/ui/layout.js)`); continue; }
                else { const r = m[fn](...(args || [])); if (r && r.then) await Promise.race([r, sleep(800)]); }
            } catch (e) { if (mod === 'roster.js' || fn === 'EFFECT_EDITOR' || fn === 'MY_ITEMS' || fn === 'ADVANCED_FORGE') throw e; notOpened.push(`${label}: ${e && e.message}`); continue; }
            await sleep(waitMs);
            wins++;
            [...windowFit(), ...detect('[id$="-modal"], #sheet-dialog, [role="dialog"], [role="menu"]')].forEach(i => issues.push({ ...i, where: `${who} · window ${label}` }));
            if (fn === 'ROSTER_PROFILE' || fn === 'ROSTER_WORLD') {
                document.querySelector('#notes-form-modal [data-act="cancel"]').click();
                await sleep(0);
            }
            if (fn === 'EFFECT_EDITOR') {
                const form = document.getElementById('notes-form-modal');
                if (form) {
                    const ac = document.getElementById('combat-ac');
                    const before = Number(ac.value);
                    form.querySelector('[data-act="ok"]').click();
                    await sleep(waitMs);
                    const ch = window.currentCharacter;
                    const effect = ch.sheetEffects?.at(-1);
                    if (effect?.name !== 'Ward' || effect.mods.length !== 3 || effect.mods[2].mode !== 'set' || effect.mods[2].value !== 18 || Number(ac.value) !== before - 1)
                        issues.push({ kind: 'error', where: who, el: 'Effects', text: 'Effect did not update AC and save all modifiers', detail: '' });
                    if (effect?.name === 'Ward') {
                        ch.sheetEffects.pop();
                        (await import('./js/paperdoll.js')).afterEquipChange();
                    }
                }
            }
        }
        if (originalSections) sheet.sheetSections = originalSections;
        else delete sheet.sheetSections;
        closeAll();
    }
    setTextSize('normal', false);
    return { characters, tabs, windows: wins, issues, notOpened, errors: window.__layoutErrors.slice(errStart) };
}

// ---- Runs in Node: every window size and text size, through a driver -----------------------------
// driver.setSize(width, height): resize the page's window; driver.run(fn, opts): run fn(opts) in the page.
async function runLayout(driver, { only = '', quick = false, windows = true, forgeOnly = false, rosterOnly = false, log = console.log } = {}) {
    const sizes = quick ? [SIZES[0]] : SIZES;
    const texts = quick ? ['normal'] : TEXT_SIZES;
    const found = new Map();
    const errors = [], notOpened = new Set();
    let characters = [];
    for (const [w, h] of sizes) {
        await driver.setSize(w, h);
        for (const textSize of texts) {
            const pass = `${w} × ${h}, ${textSize} text`;
            const t0 = Date.now();
            const selected = rosterOnly ? WINDOWS.filter(([mod]) => mod === 'roster.js' || mod === 'party.js') : forgeOnly ? WINDOWS.filter(([mod]) => mod === 'catalogue.js' || mod === 'effects.js') : WINDOWS;
            const res = await driver.run(sheetLayout, { only, textSize, windows: windows ? selected : [], waitMs: forgeOnly || rosterOnly ? 50 : 250 });
            characters = res.characters.length ? res.characters : characters;
            for (const i of res.issues) {
                const key = `${i.kind}|${i.el}|${i.text}|${i.where.replace(/^[^·]*· /, '')}`;
                if (!found.has(key)) found.set(key, { ...i, passes: [] });
                const f = found.get(key);
                if (!f.passes.includes(pass)) f.passes.push(pass);
            }
            res.errors.forEach(e => errors.push(`${pass}: ${e}`));
            res.notOpened.forEach(x => notOpened.add(x));
            log(`  ${res.issues.length ? 'FAIL' : 'ok  '}  ${pass}: ${res.characters.length} characters, ${res.tabs} tabs, ${res.windows} windows${res.issues.length ? ` — ${res.issues.length} problem${res.issues.length > 1 ? 's' : ''}` : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
        }
    }
    return { ok: found.size === 0 && errors.length === 0 && characters.length > 0, characters, problems: [...found.values()], errors, notOpened: [...notOpened] };
}

// The report: problems grouped by kind, each with where it is and in which passes.
function formatReport(r) {
    const lines = [];
    const byKind = {};
    r.problems.forEach(p => (byKind[p.kind] ||= []).push(p));
    for (const [kind, list] of Object.entries(byKind)) {
        lines.push('', `${KINDS[kind] || kind} (${list.length})`);
        for (const p of list) {
            lines.push(`  - ${p.where}: ${p.el}${p.text ? ` “${p.text}”` : ''}${p.detail ? ` — ${p.detail}` : ''}`);
            lines.push(`      seen at ${p.passes.length > 3 ? `${p.passes.slice(0, 3).join('; ')} and ${p.passes.length - 3} more` : p.passes.join('; ')}`);
        }
    }
    if (r.errors.length) { lines.push('', `Script errors (${r.errors.length})`); r.errors.slice(0, 20).forEach(e => lines.push(`  - ${e.split('\n')[0]}`)); }
    if (r.notOpened.length) { lines.push('', 'Windows that could not be opened (not a failure)'); r.notOpened.forEach(e => lines.push(`  - ${e}`)); }
    return lines.join('\n');
}

module.exports = { SIZES, TEXT_SIZES, WINDOWS, KINDS, sheetLayout, runLayout, formatReport };
