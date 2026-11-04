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
    ['backups.js', 'openBackupsModal'], ['chronicle.js', 'openHistoryModal'], ['money.js', 'openMoneyWindow'], ['party.js', 'openPartyView'],
    ['calendar.js', 'openPassTime'], ['calendar.js', 'openCalendar'], ['calendar.js', 'openCalendarSettings'],
    ['companions.js', 'openCompanionEditor'], ['notes.js', 'openContactEditor'], ['notes.js', 'openFactionEditor'], ['notes.js', 'openJournalModal'],
    ['holdings.js', 'openHoldingEditor'], ['vessels.js', 'openVesselEditor'], ['vessels.js', 'openSkyshipDesigner'],
    ['app.js', 'showAppVersion'], ['app.js', 'showGraphicsSetting'], ['app.js', 'openFileMenu'],
    ['item-editor.js', 'openAddItemModal'], ['inventory-containers.js', 'openAddMountModal'], ['skills.js', 'openAddSkillModal'], ['weapons.js', 'openAddWeaponModal'],
    ['inventory-containers.js', 'openCoinTransferModal'], ['catalogue.js', 'openCatalogue'], ['catalogue.js', 'openCatalogue', ['forge']], ['summary.js', 'openCharacterSummary'],
    ['magic.js', 'openCompendiumModal'], ['magic.js', 'openSpellModal', [null]], ['creation.js', 'openCreationGuide'], ['datafolder.js', 'openDataFolderModal'],
    ['chronicle.js', 'openLevelUpDialog', [5, 6]], ['xp-loot.js', 'openLootModal'], ['paperdoll.js', 'openPaperdollModal', ['head']], ['paperdoll.js', 'openPaperdollModal', ['armor']],
    ['artifacts.js', 'ARTIFACT'],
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
        for (const tab of tabIds) {
            const button = [...document.querySelectorAll('.tab-btn')].find(b => (b.getAttribute('data-on-click') || '').includes(`'${tab}'`));
            if (!button || button.style.display === 'none') continue;
            switchTab(tab);
            await sleep(waitMs);
            tabs++;
            const label = (button.textContent || tab).trim();
            detect(`#${tab}, .sheet-header, #status-strip, .sheet-nav, .table-view`).forEach(i => issues.push({ ...i, where: `${who} · ${label} tab` }));
        }
        for (const [mod, fn, args] of windows) {
            closeAll();
            const label = `${fn}${args ? `(${args.map(a => JSON.stringify(a)).join(', ')})` : ''}`;
            try {
                const m = await import(`./js/${mod}`);
                if (fn === 'ARTIFACT') {
                    const ch = window.currentCharacter;
                    const items = [...(ch?.inventory || []), ...Object.values(ch?.paperdoll || {})].filter(Boolean);
                    const it = items.find(i => i.artifact);
                    if (it) m.openArtifactEditor(it.artifact.id || it.id); else if ((ch?.inventory || []).length) m.openArtifactForItem(0); else continue;
                } else if (typeof m[fn] !== 'function') { notOpened.push(`${mod} ${fn}: no such function (update WINDOWS in tests/ui/layout.js)`); continue; }
                else { const r = m[fn](...(args || [])); if (r && r.then) await Promise.race([r, sleep(800)]); }
            } catch (e) { notOpened.push(`${label}: ${e && e.message}`); continue; }
            await sleep(waitMs);
            wins++;
            [...windowFit(), ...detect('[id$="-modal"], #sheet-dialog, [role="dialog"], [role="menu"]')].forEach(i => issues.push({ ...i, where: `${who} · window ${label}` }));
        }
        closeAll();
    }
    setTextSize('normal', false);
    return { characters, tabs, windows: wins, issues, notOpened, errors: window.__layoutErrors.slice(errStart) };
}

// ---- Runs in Node: every window size and text size, through a driver -----------------------------
// driver.setSize(width, height): resize the page's window; driver.run(fn, opts): run fn(opts) in the page.
async function runLayout(driver, { only = '', quick = false, windows = true, log = console.log } = {}) {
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
            const res = await driver.run(sheetLayout, { only, textSize, windows: windows ? WINDOWS : [] });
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
