// js/search.js — one way of searching for every list in the sheet (spells, skills, inventory,
// catalogue, the pickers).
//
//   - Every word typed must be somewhere in the entry (its name, text, notes…), in any order, at the
//     start of a word there: "fly concentration" finds Fly; "rope silk" finds the silk rope; "light"
//     finds "lighting" but not "alight", "ring" finds rings but not "during".
//   - Entries whose name holds all the words come first.
//   - When the words are not all in the name, a line of the text where they were found is shown,
//     with the words marked (findSnippetHtml).

import { escapeHtml } from './state.js';

/** The words of a search, lower case. @param {unknown} q @returns {string[]} */
export function searchWords(q) { return String(q || '').toLowerCase().split(/\s+/).filter(Boolean); }

// A search word found at the start of a word (not after a letter or digit). Cached per word.
const wordRes = new Map();
/** @param {string} w @param {string} [flags] */
function wordRe(w, flags = 'iu') {
    const key = w + '/' + flags;
    let re = wordRes.get(key);
    if (!re) { re = new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, flags); wordRes.set(key, re); }
    re.lastIndex = 0;
    return re;
}
/** Where the word starts a word in the text, or -1. @param {string} text @param {string} w */
function wordAt(text, w) { const m = wordRe(w).exec(text); return m ? m.index : -1; }

/** Every word of the search is somewhere in these texts. @param {unknown[]} texts @param {unknown} q */
export function matchesWords(texts, q) {
    const words = searchWords(q);
    if (!words.length) return true;
    const hay = texts.map(t => String(t ?? '')).join(' ');
    return words.every(w => wordAt(hay, w) >= 0);
}

/** Every word of the search is in the name. @param {unknown} name @param {unknown} q */
export function nameHasWords(name, q) {
    const n = String(name ?? '');
    return searchWords(q).every(w => wordAt(n, w) >= 0);
}

/**
 * The entries that match, those with every word in the name first (otherwise in the order given).
 * @template T
 * @param {T[]} list
 * @param {(x: T) => unknown} nameOf
 * @param {(x: T) => unknown[]} textsOf  everything searched, the name included
 * @param {unknown} q
 * @returns {T[]}
 */
export function searchList(list, nameOf, textsOf, q) {
    if (!searchWords(q).length) return list;
    const hits = list.filter(x => matchesWords(textsOf(x), q));
    return [...hits.filter(x => nameHasWords(nameOf(x), q)), ...hits.filter(x => !nameHasWords(nameOf(x), q))];
}

/**
 * When the words are not all in the name: the bit of the text where they were found, marked.
 * Empty when the name holds them all or no text does.
 * @param {unknown} name
 * @param {unknown[]} sources  the texts to quote from, in order of preference
 * @param {unknown} q
 * @param {{ cls?: string, title?: string }} [opts]
 */
export function findSnippetHtml(name, sources, q, opts = {}) {
    const words = searchWords(q);
    const missing = words.filter(w => !nameHasWords(name, w));
    if (!missing.length) return '';
    const texts = sources.map(x => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const text = texts.find(t => wordAt(t, missing[0]) >= 0) || '';
    const i = wordAt(text, missing[0]);
    if (i < 0) return '';
    let a = Math.max(0, i - 35); if (a > 0) { const sp = text.indexOf(' ', a); if (sp > 0 && sp < i) a = sp + 1; }
    let b = Math.min(text.length, i + missing[0].length + 45); if (b < text.length) { const sp = text.lastIndexOf(' ', b); if (sp > i + missing[0].length) b = sp; }
    // Mark the words in the plain text first, then make it safe for the page piece by piece.
    const piece = text.slice(a, b);
    const marks = [];
    for (const w of missing) for (const m of piece.matchAll(wordRe(w, 'giu'))) marks.push([m.index, m.index + m[0].length]);
    marks.sort((x, y) => x[0] - y[0]);
    let html = '', at = 0;
    for (const [s0, e0] of marks) { if (s0 < at) continue; html += escapeHtml(piece.slice(at, s0)) + `<mark class="find-hit">${escapeHtml(piece.slice(s0, e0))}</mark>`; at = e0; }
    html += escapeHtml(piece.slice(at));
    const cls = opts.cls ? `find-snip ${opts.cls}` : 'find-snip';
    return `<div class="${cls}" title="${escapeHtml(opts.title || 'Where the search words were found')}">${a > 0 ? '…' : ''}${html}${b < text.length ? '…' : ''}</div>`;
}
