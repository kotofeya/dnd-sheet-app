// js/helpnotes.js — help paragraphs that fold away.
//
// A paragraph that explains how to use part of the sheet is marked with data-help="<name>" (in
// index.html or in the markup a script draws). It ends with a small "Got it" button; once pressed, the
// paragraph is hidden and a small "?" brings it back: beside the card's heading for a paragraph, or in
// the paragraph's place for help that sits inside a line (a <span>). Which help was put away is
// remembered on this computer, for every character. Rules text and the character's own notes are never
// marked: only instructions.
//
// The buttons and the "ui-help-hidden" mark are the page's own additions (data-ui, ui- classes), so
// redrawing (js/morph.js) keeps them; help drawn afresh gets them again straight away (a watcher).

import { registerActions } from './actions.js';

const HELP_KEY = 'sheet-help-hidden';
let hidden = readHidden();

function readHidden() {
    try { const v = JSON.parse(localStorage.getItem(HELP_KEY) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); }
}
function saveHidden() {
    try { localStorage.setItem(HELP_KEY, JSON.stringify([...hidden])); } catch (e) { /* not kept */ }
}

/** Whether the help with this name has been put away. @param {string} key */
export function helpHidden(key) { return hidden.has(key); }

// Help inside a line of other things gets its "?" in its own place; a paragraph gets it in the heading.
const isInline = el => el.tagName === 'SPAN';
/** The heading that carries the "?" for a paragraph of help, if it has one. @param {Element} el */
function helpHeading(el) {
    if (isInline(el)) return null;
    const card = el.closest('.card');
    const h = card && card.querySelector('h2');
    return h && !el.contains(h) ? h : null;
}

function makeButton(cls, text, action, label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('data-ui', '');
    b.setAttribute('data-on-click', action);
    b.setAttribute('aria-label', label);
    b.title = label;
    b.textContent = text;
    return b;
}

// Gives every help paragraph in the root its buttons and its remembered state.
/** @param {ParentNode} [root] */
export function applyHelp(root = document) {
    const headings = new Map();                       // heading → does it hold hidden help?
    for (const el of root.querySelectorAll('[data-help]')) {
        const key = el.getAttribute('data-help') || '';
        const off = hidden.has(key);
        if (el.classList.contains('ui-help-hidden') !== off) el.classList.toggle('ui-help-hidden', off);
        if (!el.querySelector(':scope > .ui-help-got')) {
            el.append(makeButton('ui-help-got link-btn', 'Got it', 'hideHelp(this)', 'Hide this help; a “?” brings it back'));
        }
        const h = helpHeading(el);
        if (h) {
            headings.set(h, (headings.get(h) || false) || off);
        } else {
            let q = /** @type {HTMLElement | null} */ (el.nextElementSibling);
            if (!(q && q.classList.contains('ui-help-show'))) {
                q = makeButton('ui-help-show', '?', 'showHelp(this)', 'Show the help');
                el.after(q);
            }
            if (q.hidden === off) q.hidden = !off;
        }
    }
    // A "?" left behind by help that is no longer drawn (the card now shows something else) goes.
    for (const q of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.ui-help-show'))) {
        if (q.parentElement && q.parentElement.tagName === 'H2') {
            if (!headings.has(q.parentElement) && !q.hidden) q.hidden = true;
        } else if (!(q.previousElementSibling && q.previousElementSibling.hasAttribute('data-help'))) q.remove();
    }
    for (const [h, any] of headings) {
        let q = /** @type {HTMLElement | null} */ (h.querySelector(':scope > .ui-help-show'));
        if (!q) { q = makeButton('ui-help-show', '?', 'showHelp(this)', 'Show the help'); h.append(q); }
        if (q.hidden === any) q.hidden = !any;
    }
}

/** "Got it": the help paragraph the button sits in is put away. @param {Element} btn */
export function hideHelp(btn) {
    const el = btn && btn.closest('[data-help]');
    if (!el) return;
    hidden.add(el.getAttribute('data-help') || '');
    saveHidden();
    applyHelp(el.closest('.card') || el.parentElement || document);
    const q = helpHeading(el)?.querySelector(':scope > .ui-help-show') || el.nextElementSibling;
    if (q && q.classList.contains('ui-help-show') && typeof q.focus === 'function') q.focus();
}

/** "?": the help put away there comes back (every help of the card, for the heading's "?"). @param {Element} btn */
export function showHelp(btn) {
    if (!btn) return;
    const card = btn.parentElement && btn.parentElement.tagName === 'H2' ? btn.closest('.card') : null;
    const els = card
        ? [...card.querySelectorAll('[data-help]')].filter(el => helpHeading(el) === btn.parentElement)
        : [btn.previousElementSibling].filter(el => el && el.hasAttribute('data-help'));
    for (const el of els) hidden.delete(el.getAttribute('data-help') || '');
    saveHidden();
    applyHelp(card || btn.parentElement || document);
    const got = els[0] && els[0].querySelector(':scope > .ui-help-got');
    if (got && typeof got.focus === 'function') got.focus();
}

/** Every help paragraph comes back. */
export function showAllHelp() {
    hidden.clear();
    saveHidden();
    applyHelp(document);
}

// Help is drawn and redrawn all the time: keep the buttons on whatever is on the page.
(function watchPage() {
    function start() {
        const root = document.querySelector('.dashboard') || document.body;
        if (!root || typeof MutationObserver === 'undefined') return;
        let pending = false;
        const run = () => { pending = false; applyHelp(root); };
        new MutationObserver(() => { if (!pending) { pending = true; queueMicrotask(run); } }).observe(root, { childList: true, subtree: true });
        applyHelp(root);
    }
    if (typeof document === 'undefined') return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// The functions the page's controls may call (js/actions.js).
registerActions({ hideHelp, showHelp, showAllHelp, applyHelp, helpHidden });
