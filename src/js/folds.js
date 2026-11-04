// js/folds.js — cards on the tabs fold away and stay folded.
//
// Every card on a tab that has a heading (h2) gets a small button before the heading; it folds the
// card down to its heading row. Which cards are folded is remembered on this computer, by tab and
// heading, for every character. The buttons and the "ui-folded" mark are the page's own additions
// (data-ui, ui- classes), so redrawing a card (js/morph.js) keeps them; cards drawn afresh get
// them again straight away (a watcher on the tabs).

import { registerActions } from './actions.js';

const FOLD_KEY = 'sheet-folded-cards';
let folded = readFolded();

function readFolded() {
    try { const v = JSON.parse(localStorage.getItem(FOLD_KEY) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); }
}
function saveFolded() {
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch (e) { /* not kept */ }
}

// The cards that can fold: on a tab, not inside another card, with a heading.
/** @param {ParentNode} root */
export function foldableCards(root) {
    return [...root.querySelectorAll('.tab-content .card')].filter(c => !c.parentElement.closest('.card') && c.querySelector('h2'));
}
// A heading's own words: its text, not counts or badges in tags inside it (and not our button).
export function headingWords(h) {
    const own = [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (own) return own;
    return [...h.childNodes].filter(n => !(n.nodeType === 1 && n.hasAttribute('data-ui'))).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
}
// A card's name for remembering: its tab and its heading's words (numbers left out, they change).
export function cardKey(card) {
    const tab = card.closest('.tab-content');
    const words = headingWords(card.querySelector('h2'));
    return `${tab ? tab.id : ''}|${words.replace(/[\d,.]+/g, '#').trim().slice(0, 60).toLowerCase()}`;
}

// The card's top row, which stays when it is folded: the direct child of the card holding the heading.
function headRow(card) {
    const h = card.querySelector('h2');
    let el = h;
    while (el && el.parentElement !== card) el = el.parentElement;
    return el;
}

function setFolded(card, on) {
    const row = headRow(card);
    if (row) row.classList.add('ui-fold-keep');
    card.classList.toggle('ui-folded', on);
    const btn = card.querySelector('h2 > .ui-fold-btn');
    if (btn) {
        btn.setAttribute('aria-expanded', on ? 'false' : 'true');
        btn.title = on ? 'Show this card' : 'Fold this card away';
    }
}

// Gives every foldable card in the root its button and its remembered state.
/** @param {ParentNode} [root] */
export function applyFolds(root = document) {
    for (const card of foldableCards(root)) {
        const h = card.querySelector('h2');
        if (!h.querySelector(':scope > .ui-fold-btn')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ui-fold-btn';
            b.setAttribute('data-ui', '');
            b.setAttribute('data-on-click', 'toggleCardFold(this)');
            b.setAttribute('aria-label', 'Fold or show this card');
            h.insertBefore(b, h.firstChild);
        }
        const want = folded.has(cardKey(card));
        if (card.classList.contains('ui-folded') !== want || !headRow(card)?.classList.contains('ui-fold-keep')) setFolded(card, want);
    }
}

export function toggleCardFold(btn) {
    const card = btn && btn.closest('.card');
    if (!card) return;
    const key = cardKey(card);
    const on = !card.classList.contains('ui-folded');
    if (on) folded.add(key); else folded.delete(key);
    saveFolded();
    setFolded(card, on);
}

// A folded card someone jumps to ("Jump to" links) opens first.
export function unfoldCard(card) {
    if (!card || !card.classList.contains('ui-folded')) return;
    folded.delete(cardKey(card));
    saveFolded();
    setFolded(card, false);
}

// Cards are drawn and redrawn all the time: keep the buttons on whatever is on the tabs.
(function watchTabs() {
    function start() {
        const dash = document.querySelector('.dashboard');
        if (!dash || typeof MutationObserver === 'undefined') return;
        let pending = false;
        const run = () => { pending = false; applyFolds(dash); };
        new MutationObserver(() => { if (!pending) { pending = true; queueMicrotask(run); } }).observe(dash, { childList: true, subtree: true });
        applyFolds(dash);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// The functions the page's controls may call (js/actions.js).
registerActions({ toggleCardFold, unfoldCard, applyFolds, foldableCards, cardKey, headingWords });
