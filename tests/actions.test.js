// tests/actions.test.js — the page's controls (js/actions.js) and its security policy.
// Every data-on-* action in the markup must be readable and call only functions the sheet has;
// the action reader must refuse anything that reaches beyond the sheet's own functions; and the
// page must keep no inline scripts, so its Content-Security-Policy can forbid them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadSheet, ROOT } = require('./helpers/sheet');

const SRC = path.join(ROOT, 'src');
const sources = () => ['index.html', ...fs.readdirSync(path.join(SRC, 'js')).filter(f => f.endsWith('.js')).map(f => `js/${f}`)]
    .map(rel => ({ rel, text: fs.readFileSync(path.join(SRC, rel), 'utf8') }));

// The action texts written in the source. Inside a template, ${…} is replaced with a sample value
// ('x' inside quotes, 1 elsewhere) so the text can be read as it will be at run time.
function actionsInSource() {
    const out = [];
    for (const { rel, text } of sources()) {
        const re = /data-on-(click|change|input|keydown)="/g;
        let m;
        while ((m = re.exec(text))) {
            let i = re.lastIndex, depth = 0, buf = '';
            while (i < text.length) {
                if (text.startsWith('${', i)) { depth++; buf += '${'; i += 2; continue; }
                const c = text[i];
                if (depth && c === '}') depth--; else if (depth && c === '{') depth++;
                if (c === '"' && !depth) break;
                buf += c; i++;
            }
            const sample = buf.replace(/'\$\{(?:[^{}]|\{[^{}]*\})*\}'/g, "'x'").replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '1')
                .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\\'/g, "'");
            out.push({ where: `${rel}:${text.slice(0, m.index).split('\n').length}`, src: sample });
        }
    }
    return out;
}

function namesIn(tree, out = new Set()) {
    JSON.stringify(tree, (k, v) => { if (v && v.k === 'name') out.add(v.v); return v; });
    return out;
}

test('no inline event handlers or inline scripts are left in the page', () => {
    for (const { rel, text } of sources()) {
        const inline = text.match(/(?<![\w-])on(?:click|change|input|keydown|keyup|submit|load|error|mouse\w+|pointer\w+|focus|blur)\s*=\s*["']/i);
        assert.equal(inline, null, `${rel} still has an inline handler: ${inline && inline[0]}`);
    }
    const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'index.html has an inline <script>');
});

test('the page has a Content-Security-Policy that forbids inline scripts and eval', () => {
    const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
    assert.ok(m, 'no Content-Security-Policy meta tag');
    const script = (m[1].match(/script-src ([^;]+)/) || [])[1] || '';
    assert.ok(script, 'no script-src');
    assert.equal(/unsafe-inline|unsafe-eval|unsafe-hashes|\*/.test(script), false, `script-src too open: ${script}`);
    assert.match(m[1], /object-src 'none'/);
});

test('every action in the markup can be read and calls only the sheet\'s own functions', () => {
    const sheet = loadSheet();
    assert.deepEqual(sheet.failures, []);
    const actions = actionsInSource();
    assert.ok(actions.length > 700, `only ${actions.length} actions found`);
    const missing = [];
    for (const a of actions) {
        let tree;
        try { tree = sheet.call('actParse', a.src); } catch (e) { assert.fail(`${a.where}: ${e.message}\n  ${a.src}`); }
        for (const n of namesIn(tree)) {
            if (['this', 'event', 'Number', 'String', 'Boolean', 'parseInt', 'parseFloat', 'isNaN'].includes(n)) continue;
            if (!sheet.call('actSheetFunction', n)) missing.push(`${a.where}: ${n}`);
        }
    }
    assert.deepEqual(missing, [], 'actions call functions the sheet does not have');
});

test('actions run like the inline handlers they replace', () => {
    const sheet = loadSheet();
    const calls = [];
    sheet.run('function __testRecord(...a) { __calls.push(a); }; function testRecord(...a) { __calls.push(a); }; registerActions({ __testRecord, testRecord });');
    sheet.context.__calls = calls;
    const errors = [];
    sheet.context.reportError = e => errors.push(e.message);
    const self = { value: '12', checked: true, dataset: { v: 'seven' }, closest: () => null };
    let stopped = false;
    const event = { type: 'click', key: 'Enter', target: self, stopPropagation() { stopped = true; }, preventDefault() {} };
    const run = src => sheet.call('runAction', src, self, event);

    run("testRecord('a', 2, true, null, { k: 'v', n: -1 }, [1, 'b'])");
    run('testRecord(this.value, this.checked, Number(this.value) + 1, this.dataset.v)');
    run("if (event.key === 'Enter') testRecord('enter'); else testRecord('other')");
    run("if (event.key === 'Escape' && this.value) { testRecord('esc') } else { testRecord(event.target === this ? 'self' : 'not') }");
    run("testRecord(this.checked ? 'add' : 'delete', 'it\\'s', \"dq\", '\\u00e9')");
    run("event.stopPropagation(); this.value = ''; testRecord(this.value)");
    assert.deepEqual(errors, []);
    // Through JSON: the values come from the sheet's own context (another realm).
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
        ['a', 2, true, null, { k: 'v', n: -1 }, [1, 'b']],
        ['12', true, 13, 'seven'],
        ['enter'],
        ['self'],
        ['add', "it's", 'dq', 'é'],
        [''],
    ]);
    assert.equal(stopped, true);
});

test('actions cannot reach beyond the sheet\'s functions', () => {
    const sheet = loadSheet();
    const errors = [];
    sheet.context.reportError = e => errors.push(e.message);
    sheet.context.__secret = () => { throw new Error('reached'); };
    const self = { value: '', ownerDocument: { defaultView: sheet.context } };
    const event = { type: 'click', view: sheet.context };
    const refused = [
        "api.deleteCharacter('x')",                 // the bridge to the files is not a sheet function
        "window.api.deleteCharacter('x')",
        "this.ownerDocument.defaultView.api.deleteCharacter('x')",
        'event.view.alert(1)',
        "setTimeout('testRecord()', 0)",            // a browser function
        "eval('1')", 'Function("return 1")()',
        "this.constructor.constructor('return 1')()",
        "testRecord['constructor']",
        '__secret()',
        "document.body.innerHTML = 'x'",
        "x = 1", "this.innerHTML = '<b>'",
        '(() => 1)()', '`template`', '[...this.value]',
    ];
    for (const src of refused) {
        errors.length = 0;
        sheet.call('runAction', src, self, event);
        assert.equal(errors.length, 1, `not refused: ${src}`);
        assert.doesNotMatch(errors[0], /reached/, src);
    }
});
