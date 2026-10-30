// tests/escaping.test.js — text from character and party files must reach the page only as text.
// safeHtml`…` (js/state.js) escapes every ${…} by itself; jsStr() makes text safe inside a quoted
// argument of a control's action; the party view (other players' characters) uses safeHtml.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadSheet, ROOT } = require('./helpers/sheet');

const EVIL = `"><img src=x data-on-click="deleteParty()">'); deleteParty('\\`;
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// The data-on-* actions in a piece of markup, as the page would read them.
const actionsOf = html => [...html.matchAll(/data-on-[a-z]+="([^"]*)"/g)].map(m => decode(m[1]));

// Runs the actions of some markup and returns the calls they make to the recorder.
function callsOf(sheet, markup) {
    const calls = [];
    sheet.context.__calls = calls;
    sheet.run('function rec(...a) { __calls.push(a); }; registerActions({ rec });');
    const errors = [];
    sheet.context.reportError = e => errors.push(e.message);
    for (const a of actionsOf(markup)) sheet.call('runAction', a, { value: '' }, { type: 'click' });
    assert.deepEqual(errors, []);
    return JSON.parse(JSON.stringify(calls));
}

test('safeHtml escapes text, attributes and action arguments by itself', () => {
    const sheet = loadSheet();
    const safeHtml = sheet.get('safeHtml'), trustedHtml = sheet.get('trustedHtml');
    const out = String(safeHtml`<p title="${EVIL}">${EVIL}</p><button data-on-click="rec('${EVIL}', ${7}, ${EVIL})">x</button>`);
    assert.equal(out.includes('<img'), false);
    assert.equal(actionsOf(out).length, 1, 'the text added a control');
    assert.deepEqual(callsOf(sheet, out), [[EVIL, 7, EVIL]]);

    // Lists, nesting, nothing, and markup the sheet made itself.
    const items = ['<a>', 'b'].map(x => safeHtml`<li>${x}</li>`);
    assert.equal(String(safeHtml`<ul>${items}</ul>${null}${undefined}${false}${0}`), '<ul><li>&lt;a&gt;</li><li>b</li></ul>0');
    assert.equal(String(safeHtml`<i>${trustedHtml('<svg></svg>')}</i>`), '<i><svg></svg></i>');
    // Between attributes only attribute names get in.
    assert.equal(String(safeHtml`<input ${'checked'}>`), '<input checked>');
    assert.equal(String(safeHtml`<input ${'x onfocus=y'}>`), '<input >');
    assert.equal(String(safeHtml`<input value=${'a b'}>`), '<input value="a b">');
});

test('jsStr keeps any text inside a quoted action argument', () => {
    const sheet = loadSheet();
    const jsStr = sheet.get('jsStr');
    for (const text of [EVIL, "it's", 'back\\slash', 'line\nbreak', '"double"', '&amp; &lt;']) {
        const markup = `<button data-on-click="rec('${jsStr(text)}')">x</button>`;
        assert.deepEqual(callsOf(sheet, markup), [[text]], text);
    }
});

test('every quoted action argument in the sheet goes through jsStr (or safeHtml)', () => {
    const SAFE_HTML_FILES = ['party.js'];
    const dir = path.join(ROOT, 'src', 'js');
    const bad = [];
    for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.js') && !SAFE_HTML_FILES.includes(n))) {
        const t = fs.readFileSync(path.join(dir, f), 'utf8');
        const re = /data-on-(?:click|change|input|keydown)="/g;
        let m;
        while ((m = re.exec(t))) {
            let i = re.lastIndex, quoted = false;
            while (i < t.length && t[i] !== '"') {
                if (t.startsWith('${', i)) {
                    let d = 1, j = i + 2;
                    while (j < t.length && d) { if (t[j] === '{') d++; else if (t[j] === '}') d--; j++; }
                    if (quoted && !t.startsWith('${jsStr(', i)) bad.push(`${f}:${t.slice(0, i).split('\n').length}: ${t.slice(i, j)}`);
                    i = j; continue;
                }
                if (t[i] === '\\' && t[i + 1] === "'") { quoted = !quoted; i += 2; continue; }
                if (t[i] === "'") quoted = !quoted;
                i++;
            }
        }
    }
    assert.deepEqual(bad, []);
});

test('the party view shows other players\' names and files only as text', async () => {
    const sheet = loadSheet();
    const body = { innerHTML: '' };
    const preview = { innerHTML: '' };
    const stub = sheet.context.document.getElementById;
    sheet.context.document.getElementById = id => (id === 'party-body' ? body : id === 'party-split-preview' ? preview : stub(id));
    const member = { name: EVIL, characterClass: EVIL, level: 3, hitPoints: { current: 5, maximum: 10 }, armorClass: EVIL, coins: {} };
    sheet.context.api.getCharactersList = async () => [{ id: EVIL, name: EVIL, class: EVIL, level: EVIL }];
    sheet.run(`partyData = { activeId: 'p1', parties: [{ id: 'p1', name: ${JSON.stringify(EVIL)}, members: [${JSON.stringify(EVIL)}],
        treasury: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, items: [{ id: ${JSON.stringify(EVIL)}, text: ${JSON.stringify(EVIL)}, value: 5 }],
        shares: {}, notes: ${JSON.stringify(EVIL)}, log: [{ text: ${JSON.stringify(EVIL)}, at: '2026-10-28T00:00:00Z' }] }] };`);
    sheet.context.partyMembers = [{ file: EVIL, data: member, missing: false, current: false }];
    sheet.run('partyMembers = globalThis.partyMembers');
    await sheet.call('renderPartyView');
    const html = String(body.innerHTML);      // a real page turns the safeHtml result into text the same way
    assert.ok(html.length > 1000, 'the party view did not draw');
    assert.equal(html.includes('<img'), false, 'a name became markup');
    // Each action names the file exactly, and only the sheet's own party functions.
    const opens = actionsOf(html).filter(a => a.startsWith('openPartyMember') || a.startsWith('setPartyShare') || a.startsWith('togglePartyMember') || a.startsWith('removeTreasuryItem'));
    assert.ok(opens.length >= 4);
    for (const a of opens) {
        const tree = sheet.call('actParse', a);
        assert.equal(tree.length, 1, `the text split the action: ${a}`);
        assert.equal(JSON.parse(JSON.stringify(tree))[0].e.args[0].v, EVIL);
    }
});
