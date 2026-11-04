// js/morph.js — redraw only what changed.
//
//     patchHtml(container, markup)      instead of     container.innerHTML = markup
//
// innerHTML throws the old elements away and builds new ones, so the field you were typing in, the
// button you just pressed, a list scrolled half-way and a section you had opened all go with them:
// the cursor is lost and the page can jump. patchHtml compares the new markup with what is on the
// page and changes only the differences, keeping every element that is still there. On top of that:
//   - a field you are typing in keeps what you typed (and the cursor) unless the new markup gives
//     it a different value than last time;
//   - a <details> section you opened or closed stays that way unless the markup changes its own
//     `open` from what it said before;
//   - elements are matched by id (or data-key) first, then by position and tag;
//   - the page's own controls added on top of the markup are left alone: elements marked
//     data-ui (such as a card's fold button) and classes starting with "ui-" (ui-folded).
// Elements are kept, so code that adds event listeners to the new markup after drawing it must
// not use patchHtml (it would add them twice); the sheet's controls use data-on-* actions instead.

const PATCH_TEMPLATE = document.createElement('template');

export function patchHtml(target, markup) {
    if (!target) return;
    // The new content: markup, or the children of an element drawn elsewhere (drawingFor).
    const isNode = markup && typeof markup === 'object' && 'childNodes' in markup;
    if (!isNode) PATCH_TEMPLATE.innerHTML = String(markup ?? '');
    const fresh = isNode ? markup : PATCH_TEMPLATE.content;
    // Without a real page (the rules tests run in Node), just set the markup.
    if (!fresh || !fresh.childNodes || !target.childNodes) { target.innerHTML = isNode ? markup.innerHTML : String(markup ?? ''); return; }
    const active = document.activeElement;
    const hadFocus = active && active !== document.body && target.contains(active) ? active : null;
    const focusId = hadFocus && hadFocus.id;
    const sel = hadFocus && 'selectionStart' in hadFocus ? safeSelection(hadFocus) : null;
    patchChildren(target, fresh);
    if (!isNode) PATCH_TEMPLATE.innerHTML = '';
    // The focused element was replaced (not just changed): put the cursor back on its successor.
    if (hadFocus && !hadFocus.isConnected && focusId) {
        const again = document.getElementById(focusId);
        if (again && target.contains(again)) { again.focus({ preventScroll: true }); restoreSelection(again, sel); }
    } else if (hadFocus && hadFocus.isConnected && document.activeElement !== hadFocus) {
        hadFocus.focus({ preventScroll: true });
        restoreSelection(hadFocus, sel);
    }
}

// For drawing code that empties a list and then appends rows to it one by one:
//     const list = drawingFor(document.getElementById('skills-grid'));
// hands the code a stand-in to draw into instead of the list on the page; as soon as the code has
// finished (in the same turn, before anything is shown), the page's list is patched to match. If
// the code returns without drawing anything, the page's list is left as it was.
export function drawingFor(el) {
    if (!el) return el;
    const stand = /** @type {HTMLElement} */ (el.cloneNode(false));
    let drawn = false;
    const proto = Element.prototype;
    const html = Object.getOwnPropertyDescriptor(proto, 'innerHTML');
    Object.defineProperty(stand, 'innerHTML', { get() { return html.get.call(this); }, set(v) { drawn = true; html.set.call(this, v); } });
    for (const m of ['appendChild', 'append', 'prepend', 'insertBefore', 'replaceChildren']) {
        const f = stand[m];
        stand[m] = (...args) => { drawn = true; return f.apply(stand, args); };
    }
    queueMicrotask(() => { if (drawn) patchHtml(el, stand); });
    return stand;
}

function safeSelection(el) {
    try { return el.selectionStart === null ? null : [el.selectionStart, el.selectionEnd]; } catch (e) { return null; }
}
function restoreSelection(el, sel) {
    if (!sel) return;
    try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ }
}

const keyOf = n => (n.nodeType === 1 ? (n.id || n.getAttribute('data-key') || null) : null);

// Can `a` (on the page) become `b` (from the new markup) by changing it?
function sameKind(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    if (a.nodeType !== 1) return true;
    if (a.tagName !== b.tagName) return false;
    if (keyOf(a) !== keyOf(b)) return false;
    if (a.tagName === 'INPUT' && (a.getAttribute('type') || 'text') !== (b.getAttribute('type') || 'text')) return false;
    return true;
}

// Controls the page added itself (data-ui) are not part of the markup: they are stepped over.
const isUi = n => n && n.nodeType === 1 && n.hasAttribute('data-ui');
const skipUi = n => { while (isUi(n)) n = n.nextSibling; return n; };

function patchChildren(parent, fresh) {
    const wanted = [...fresh.childNodes];
    // Keyed elements on the page, so they can be found wherever they now stand.
    const keyed = new Map();
    for (const c of parent.childNodes) { const k = keyOf(c); if (k && !keyed.has(k)) keyed.set(k, c); }
    let cursor = skipUi(parent.firstChild);
    for (const want of wanted) {
        const k = keyOf(want);
        let match = null;
        if (k) {
            const found = keyed.get(k);
            if (found && found.parentNode === parent && sameKind(found, want)) match = found;
        } else if (cursor && !keyOf(cursor) && sameKind(cursor, want)) {
            match = cursor;
        }
        if (match) {
            if (match !== cursor) parent.insertBefore(match, cursor);
            else cursor = skipUi(cursor.nextSibling);
            if (k) keyed.delete(k);
            patchNode(match, want);
        } else {
            const node = document.importNode(want, true);
            noteTemplateState(node);
            parent.insertBefore(node, cursor);
        }
    }
    // Whatever is left over is no longer wanted.
    while (cursor) { const next = skipUi(cursor.nextSibling); parent.removeChild(cursor); cursor = next; }
}

// New elements remember what their markup said, so later patches can tell a user's change apart.
function noteTemplateState(node) {
    if (node.nodeType !== 1) return;
    const all = [node, ...node.querySelectorAll('details')];
    for (const d of all) if (d.tagName === 'DETAILS') d.__tplOpen = d.hasAttribute('open');
}

function patchNode(a, b) {
    if (a.nodeType !== 1) {
        if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
        return;
    }
    const tag = a.tagName;
    const focused = a === document.activeElement;
    // A field's value: keep what is being typed when the markup's value is unchanged.
    let newValue = null, keepTyping = false;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
        newValue = tag === 'INPUT' ? (b.getAttribute('value') ?? '') : b.textContent;
        const oldValue = tag === 'INPUT' ? (a.getAttribute('value') ?? '') : a.defaultValue;
        keepTyping = focused && oldValue === newValue;
    }
    // Attributes (the page's own "ui-" classes are kept).
    const uiClasses = [...a.classList].filter(c => c.startsWith('ui-'));
    for (const { name } of [...a.attributes]) {
        if (!b.hasAttribute(name) && !(tag === 'DETAILS' && name === 'open') && !(name === 'class' && uiClasses.length)) a.removeAttribute(name);
    }
    for (const { name, value } of [...b.attributes]) {
        if (tag === 'DETAILS' && name === 'open') continue;
        if (name === 'class') continue;
        if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    }
    const cls = [...new Set([...(b.getAttribute('class') || '').split(/\s+/).filter(Boolean), ...uiClasses])].join(' ');
    if ((a.getAttribute('class') || '') !== cls) { if (cls) a.setAttribute('class', cls); else a.removeAttribute('class'); }
    if (tag === 'DETAILS') {
        const want = b.hasAttribute('open');
        if (a.__tplOpen === undefined || a.__tplOpen !== want) a.open = want;
        a.__tplOpen = want;
    }
    if (tag === 'TEXTAREA') {
        if (a.defaultValue !== newValue) a.defaultValue = newValue;
        if (!keepTyping && a.value !== newValue) a.value = newValue;
        return;
    }
    if (tag === 'INPUT') {
        if (!keepTyping && a.value !== newValue && a.type !== 'file') a.value = newValue;
        if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
        return;
    }
    patchChildren(a, b);
    if (tag === 'SELECT') {
        const opts = [...a.options];
        const chosen = [...b.querySelectorAll('option')].map(o => o.hasAttribute('selected'));
        if (chosen.some(Boolean)) opts.forEach((o, i) => { o.selected = Boolean(chosen[i]); });
        else if (!a.multiple && opts.length) a.selectedIndex = 0;
    }
}
