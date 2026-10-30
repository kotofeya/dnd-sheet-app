// js/actions.js — what happens when a button is clicked or a field changes, without inline scripts.
//
// The sheet's markup says what a control does in a data attribute:
//     <button data-on-click="openCompanionEditor('c12')">          (also data-on-change, -input, -keydown)
// and this file carries it out. The text is read by a small parser here, never run with eval or
// new Function, so the page can forbid inline scripts altogether (the Content-Security-Policy in
// index.html). What the text may do is deliberately narrow:
//   - call the sheet's own functions (the ones its scripts define; not the browser's), with
//     plain values: 'text', 12, true, null, { key: value }, [a, b];
//   - use `this` (the control) and `event`, reading only the few fields listed in ACT_MEMBERS;
//   - set the control's own value or tick (this.value = '');
//   - choose with if / else, ? :, ===, !==, &&, ||, ! and do simple sums.
// So even if someone's character file managed to slip markup into the page, it could do no more
// than press one of the sheet's own buttons.
//
// Each of the sheet's modules registers its functions (registerActions, at the end of the file);
// an action can call those and nothing else.


export const ACT_FUNCTIONS = new Map();
export function registerActions(functions) {
    for (const [name, f] of Object.entries(functions)) if (typeof f === 'function' && !name.startsWith('__')) ACT_FUNCTIONS.set(name, f);
}
export const ACT_EVENTS = ['click', 'change', 'input', 'keydown'];
// The only fields of `this` and `event` (and what they lead to) the markup may read or call.
export const ACT_MEMBERS = new Set(['value', 'checked', 'key', 'target', 'currentTarget', 'dataset', 'closest',
    'classList', 'toggle', 'contains', 'stopPropagation', 'preventDefault', 'length', 'trim',
    'toLowerCase', 'shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'id']);
export const ACT_ASSIGNABLE = new Set(['value', 'checked']);
// Plain functions of the language that are harmless to call.
export const ACT_BUILTINS = { Number, String, Boolean, parseInt, parseFloat, isNaN };

// ---- Reading the text ---------------------------------------------------------------------------
export function actTokens(src) {
    const out = [];
    let i = 0;
    const isId = c => /[A-Za-z0-9_$]/.test(c);
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) { i++; continue; }
        if (c === "'" || c === '"') {
            let s = '', j = i + 1;
            while (j < src.length && src[j] !== c) {
                if (src[j] === '\\') {
                    const n = src[j + 1];
                    if (n === 'u') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 6; continue; }
                    s += ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', 0: '\0' })[n] ?? n; j += 2; continue;
                }
                s += src[j++];
            }
            if (j >= src.length) throw new SyntaxError('unclosed text');
            out.push({ t: 'str', v: s }); i = j + 1; continue;
        }
        if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
            const m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
            out.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue;
        }
        if (isId(c)) {
            let j = i; while (j < src.length && isId(src[j])) j++;
            out.push({ t: 'id', v: src.slice(i, j) }); i = j; continue;
        }
        const op = ['===', '!==', '...', '==', '!=', '<=', '>=', '&&', '||', '=>']
            .find(o => src.startsWith(o, i)) || c;
        if (op === '...' || op === '=>' || op === '`') throw new SyntaxError(`"${op}" is not allowed`);
        if (op.length === 1 && !'()[]{},.;:?!+-*/%<>='.includes(op)) throw new SyntaxError(`unexpected "${op}"`);
        out.push({ t: 'op', v: op }); i += op.length;
    }
    return out;
}

// Builds a small tree: statements and expressions.
export function actParse(src) {
    const tk = actTokens(src);
    let p = 0;
    const peek = (v) => tk[p] && tk[p].t === 'op' && tk[p].v === v;
    const word = (v) => tk[p] && tk[p].t === 'id' && tk[p].v === v;
    const take = (v) => { if (!peek(v)) throw new SyntaxError(`expected "${v}"`); p++; };
    const stmts = (end) => {
        const list = [];
        while (p < tk.length && !(end && peek(end))) {
            if (peek(';')) { p++; continue; }
            list.push(stmt());
        }
        return list;
    };
    const stmt = () => {
        if (word('if')) {
            p++; take('('); const test = expr(); take(')');
            const then = stmt();
            if (peek(';') && tk[p + 1] && tk[p + 1].t === 'id' && tk[p + 1].v === 'else') p++;
            let other = null;
            if (word('else')) { p++; other = stmt(); }
            return { k: 'if', test, then, other };
        }
        if (peek('{') && !looksLikeObject()) { p++; const body = stmts('}'); take('}'); return { k: 'block', body }; }
        const e = expr();
        if (peek('=')) {
            // The one assignment allowed: clearing or setting the control itself (this.value = '').
            if (!(e.k === 'get' && e.obj.k === 'name' && e.obj.v === 'this' && e.name.k === 'lit' && ACT_ASSIGNABLE.has(e.name.v)))
                throw new SyntaxError('"=" is only allowed for this.value and this.checked');
            p++; const v = expr();
            if (p < tk.length && !peek(';') && !peek('}')) throw new SyntaxError('expected ";"');
            return { k: 'set', name: e.name.v, e: v };
        }
        if (p < tk.length && !peek(';') && !peek('}')) throw new SyntaxError('expected ";"');
        return { k: 'expr', e };
    };
    const looksLikeObject = () => {           // { key: …  or  {} at the start of a statement
        const a = tk[p + 1], b = tk[p + 2];
        return (a && a.t === 'op' && a.v === '}') || (a && (a.t === 'id' || a.t === 'str') && b && b.t === 'op' && b.v === ':');
    };
    const expr = () => {
        const test = binary(0);
        if (peek('?')) { p++; const a = expr(); take(':'); const b = expr(); return { k: 'cond', test, a, b }; }
        return test;
    };
    const LEVELS = [['||'], ['&&'], ['===', '!==', '==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
    const binary = (lvl) => {
        if (lvl === LEVELS.length) return unary();
        let left = binary(lvl + 1);
        while (tk[p] && tk[p].t === 'op' && LEVELS[lvl].includes(tk[p].v)) {
            const op = tk[p++].v; left = { k: 'bin', op, left, right: binary(lvl + 1) };
        }
        return left;
    };
    const unary = () => {
        if (peek('!') || peek('-') || peek('+')) { const op = tk[p++].v; return { k: 'un', op, e: unary() }; }
        return postfix();
    };
    const args = (close) => {
        const list = [];
        while (!peek(close)) { list.push(expr()); if (!peek(close)) take(','); }
        take(close);
        return list;
    };
    const postfix = () => {
        let e = primary();
        for (;;) {
            if (peek('.')) {
                p++; const n = tk[p++];
                if (!n || n.t !== 'id') throw new SyntaxError('expected a name after "."');
                e = { k: 'get', obj: e, name: { k: 'lit', v: n.v } };
            } else if (peek('[')) { p++; const name = expr(); take(']'); e = { k: 'get', obj: e, name }; }
            else if (peek('(')) { p++; e = { k: 'call', fn: e, args: args(')') }; }
            else return e;
        }
    };
    const primary = () => {
        const t = tk[p++];
        if (!t) throw new SyntaxError('unexpected end');
        if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
        if (t.t === 'id') {
            if (t.v === 'true') return { k: 'lit', v: true };
            if (t.v === 'false') return { k: 'lit', v: false };
            if (t.v === 'null') return { k: 'lit', v: null };
            if (t.v === 'undefined') return { k: 'lit', v: undefined };
            return { k: 'name', v: t.v };
        }
        if (t.v === '(') { const e = expr(); take(')'); return e; }
        if (t.v === '[') return { k: 'arr', items: args(']') };
        if (t.v === '{') {
            const props = [];
            while (!peek('}')) {
                const key = tk[p++];
                if (!key || (key.t !== 'id' && key.t !== 'str' && key.t !== 'num')) throw new SyntaxError('expected a key');
                take(':'); props.push([String(key.v), expr()]);
                if (!peek('}')) take(',');
            }
            take('}');
            return { k: 'obj', props };
        }
        throw new SyntaxError(`unexpected "${t.v}"`);
    };
    const body = stmts(null);
    return body;
}

// ---- Carrying it out ----------------------------------------------------------------------------
// A sheet function: one a module registered (not one of the browser's own).
export function actSheetFunction(name) {
    return ACT_FUNCTIONS.get(name) || null;
}
export function actName(name, scope) {
    if (name === 'this') return scope.self;
    if (name === 'event') return scope.event;
    if (Object.prototype.hasOwnProperty.call(ACT_BUILTINS, name)) return ACT_BUILTINS[name];
    const f = actSheetFunction(name);
    if (!f) throw new ReferenceError(`${name} is not one of the sheet's functions`);
    return f;
}
// isDataset: obj is a control's dataset (this.dataset), whose data-* fields are all plain text.
export function actMember(obj, name, isDataset = false) {
    if (obj === null || obj === undefined) throw new TypeError(`cannot read "${name}" of ${obj}`);
    const key = String(name);
    if (isDataset) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) return undefined;
        const v = obj[key];
        return typeof v === 'string' ? v : undefined;
    }
    if (!ACT_MEMBERS.has(key) || (typeof obj !== 'object' && typeof obj !== 'string'))
        throw new TypeError(`"${key}" cannot be used here`);
    return obj[key];
}
export const actIsDataset = n => n.k === 'get' && n.name.k === 'lit' && n.name.v === 'dataset';
export function actEval(n, scope) {
    switch (n.k) {
        case 'lit': return n.v;
        case 'name': return actName(n.v, scope);
        case 'arr': return n.items.map(x => actEval(x, scope));
        case 'obj': { const o = {}; n.props.forEach(([k, v]) => { o[k] = actEval(v, scope); }); return o; }
        case 'get': return actMember(actEval(n.obj, scope), actEval(n.name, scope), actIsDataset(n.obj));
        case 'un': { const v = actEval(n.e, scope); return n.op === '!' ? !v : n.op === '-' ? -v : +v; }
        case 'cond': return actEval(n.test, scope) ? actEval(n.a, scope) : actEval(n.b, scope);
        case 'bin': {
            if (n.op === '&&') return actEval(n.left, scope) && actEval(n.right, scope);
            if (n.op === '||') return actEval(n.left, scope) || actEval(n.right, scope);
            const a = actEval(n.left, scope), b = actEval(n.right, scope);
            switch (n.op) {
                case '===': return a === b; case '!==': return a !== b;
                case '==': return a == b; case '!=': return a != b;      // eslint-disable-line eqeqeq
                case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
                case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '%': return a % b;
            }
            throw new SyntaxError(n.op);
        }
        case 'call': {
            const args = n.args.map(x => actEval(x, scope));
            if (n.fn.k === 'get') {
                const obj = actEval(n.fn.obj, scope);
                const f = actMember(obj, actEval(n.fn.name, scope), actIsDataset(n.fn.obj));
                if (typeof f !== 'function') throw new TypeError('not a function');
                return f.apply(obj, args);
            }
            const f = actEval(n.fn, scope);
            if (typeof f !== 'function') throw new TypeError('not a function');
            return f.apply(window, args);
        }
    }
    throw new SyntaxError(n.k);
}
export function actRun(list, scope) {
    for (const s of list) {
        if (s.k === 'if') { const b = actEval(s.test, scope) ? s.then : s.other; if (b) actRun([b], scope); }
        else if (s.k === 'block') actRun(s.body, scope);
        else if (s.k === 'set') scope.self[s.name] = actEval(s.e, scope);
        else actEval(s.e, scope);
    }
}

export const ACT_CACHE = new Map();
export function actCompile(src) {
    let c = ACT_CACHE.get(src);
    if (!c) { c = actParse(src); if (ACT_CACHE.size > 5000) ACT_CACHE.clear(); ACT_CACHE.set(src, c); }
    return c;
}
// Runs one control's action text for an event, as an inline handler used to.
export function runAction(src, self, event) {
    try {
        actRun(actCompile(src), { self, event });
    } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        e.message = `${e.message} (in ${event && event.type} action "${String(src).slice(0, 120)}")`;
        if (typeof window.reportError === 'function') window.reportError(e); else console.error(e);
    }
}

// One listener per kind of event, on the whole page. Like inline handlers, every control from the
// one clicked up to the page gets its turn, until one stops the event (event.stopPropagation());
// then the page's other listeners (registered later) are skipped too, as they used to be.
ACT_EVENTS.forEach(type => {
    const attr = `data-on-${type}`;
    document.addEventListener(type, event => {
        // The path as it was when the event started, so a control that redraws its own part of
        // the page still lets the controls around it have their turn.
        for (const el of /** @type {any[]} */ (event.composedPath())) {
            if (!el || el.nodeType !== 1) continue;
            const src = el.getAttribute(attr);
            if (src) runAction(src, el, event);
            if (event.cancelBubble) { event.stopImmediatePropagation(); break; }
        }
    });
});


// The functions the page's controls may call (js/actions.js).
registerActions({
    registerActions, actTokens, actParse, actSheetFunction, actName, actMember, actEval, actRun,
    actCompile, runAction
});
