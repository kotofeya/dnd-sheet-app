// tests/ui/smoke.js — the checks the UI test runs inside the sheet's page. sheetSmoke() opens every
// character, visits every tab and a few key panels, and returns what went wrong: script errors,
// rejected promises, console errors and empty panels. It runs in the page, so it uses no Node.

async function sheetSmoke({ tabWaitMs = 300, only = '' } = {}) {
    const errors = [];
    const note = text => errors.push(text);
    window.addEventListener('error', e => note(`Error: ${e.message} (${String(e.filename || '').split('/').pop()}:${e.lineno})`));
    window.addEventListener('unhandledrejection', e => note(`Unhandled promise: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`));
    const consoleError = console.error.bind(console);
    console.error = (...args) => { note(`console.error: ${args.map(a => (a && a.stack) || String(a)).join(' ')}`); consoleError(...args); };

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitFor = async (test, ms = 8000) => {
        const t0 = Date.now();
        while (Date.now() - t0 < ms) { try { if (test()) return true; } catch { /* not yet */ } await sleep(50); }
        return false;
    };
    const textOf = id => (document.getElementById(id)?.innerText || '').trim();

    // The sheet's modules, as the page loaded them (the same copies, not new ones).
    const { switchTab } = await import('./js/app.js');
    const morphProblems = await morphChecks();
    const roster = document.getElementById('character-roster');
    if (!(await waitFor(() => roster && [...roster.options].some(o => o.value)))) {
        return { ok: false, characters: [], errors: ['No characters appeared in the roster.'] };
    }
    const ids = [...roster.options].map(o => o.value).filter(Boolean);
    const tabIds = [...document.querySelectorAll('.tab-btn')]
        .map(b => ((b.getAttribute('data-on-click') || '').match(/switchTab\('([^']+)'\)/) || [])[1]).filter(Boolean);

    // Panels that must have something in them once their tab is open.
    const panels = {
        'tab-combat': ['combat-unarmed', 'combat-manoeuvres-list'],
        'tab-mass': ['combat-mass', 'army-units'],
    };

    const characters = [];
    for (const id of ids) {
        const name = roster.querySelector(`option[value="${CSS.escape(id)}"]`)?.textContent || id;
        if (only && !name.toLowerCase().includes(only.toLowerCase())) continue;
        const start = errors.length;
        const problems = [];
        roster.value = id;
        roster.dispatchEvent(new Event('change'));
        if (!(await waitFor(() => window.currentFileName === id && window.currentCharacter))) {
            problems.push('did not open');
            characters.push({ name, tabs: 0, problems, errors: errors.slice(start) });
            continue;
        }
        await sleep(tabWaitMs);
        let visited = 0;
        for (const tab of tabIds) {
            const button = [...document.querySelectorAll('.tab-btn')].find(b => (b.getAttribute('data-on-click') || '').includes(`'${tab}'`));
            if (!button || button.style.display === 'none') continue;     // a tab this character does not have
            switchTab(tab);
            await sleep(tabWaitMs);
            visited++;
            const panel = document.getElementById(tab);
            if (!panel || !panel.classList.contains('active-tab')) problems.push(`${tab} did not open`);
            else if (!panel.innerText.trim()) problems.push(`${tab} is empty`);
            for (const p of panels[tab] || []) if (!textOf(p)) problems.push(`${tab}: #${p} is empty`);
        }
        characters.push({ name, tabs: visited, problems, errors: errors.slice(start) });
    }
    const failed = characters.filter(c => c.problems.length || c.errors.length);
    return { ok: failed.length === 0 && characters.length > 0 && !morphProblems.length, characters, tabs: tabIds.length, errors: morphProblems };

    // js/morph.js redraws only what changed: what it must keep, checked on a scratch box.
    async function morphChecks() {
        const { patchHtml, drawingFor } = await import('./js/morph.js');
        const out = [];
        const check = (ok, what) => { if (!ok) out.push(`Redrawing: ${what}`); };
        const box = document.createElement('div');
        document.body.appendChild(box);
        try {
            patchHtml(box, '<label>A <input id="m-a" value="1"></label><input id="m-b" value="2"><details><summary>S</summary>x</details><ul><li>1</li><li>2</li></ul>');
            const a = box.querySelector('#m-a'), b = box.querySelector('#m-b'), d = box.querySelector('details');
            a.focus(); a.value = '1x'; a.setSelectionRange(1, 1); d.open = true;
            patchHtml(box, '<label>A! <input id="m-a" value="1"></label><input id="m-b" value="3"><details><summary>S</summary>y</details><ul><li>1</li></ul>');
            check(box.querySelector('#m-a') === a, 'a field that is still there is kept');
            check(document.activeElement === a && a.value === '1x' && a.selectionStart === 1, 'the field being typed in keeps its text and cursor');
            check(b.value === '3', 'other fields take the new value');
            check(box.querySelector('details') === d && d.open, 'an opened section stays open');
            check(box.querySelectorAll('li').length === 1 && box.textContent.includes('A!'), 'the rest changes as asked');
            patchHtml(box, '<label>A <input id="m-a" value="5"></label>');
            check(a.value === '5', 'a new value from the sheet replaces what was typed');
            const stand = drawingFor(box);
            stand.innerHTML = '';
            stand.appendChild(document.createElement('p')).textContent = 'drawn';
            await Promise.resolve();
            check(box.textContent === 'drawn', 'drawingFor puts what was drawn on the page');
        } catch (e) {
            out.push(`Redrawing: ${e && e.message}`);
        } finally {
            box.remove();
        }
        return out;
    }
}

module.exports = { sheetSmoke };
