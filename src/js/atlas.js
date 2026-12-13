// js/atlas.js — the Map tab: the character's own pins, borders and tokens on map images.
// The images form one library shared by every character (main process: list-maps, add-map...);
// what is drawn on them belongs to the character:
//   currentCharacter.atlas = { mapId, views: { [mapId]: { x, y, z } }, show: { pins, areas, tokens },
//                              pins: [], areas: [], tokens: [] }
// Positions are fractions of the image (0..1), so they hold at any zoom and any screen.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, sheetAlert, sheetConfirm, sheetToast } from './state.js';
import { renderArcana } from './arcana.js';
import { setDominionField } from './dominion.js';
import { openCompanionEditor } from './companions.js';
import { switchTab } from './app.js';
import {
    newContact, notesCloseForm, notesFormModal, notesSave, notesState, openContactEditor,
    openFactionEditor, renderContacts
} from './notes.js';


export const ATLAS_PIN_TYPES = {
    place:    { label: 'Place',               icon: 'pin', colour: '#9A2A1C' },
    city:     { label: 'City or town',        icon: 'castle', colour: '#9A2A1C' },
    domain:   { label: 'Domain or stronghold', icon: 'crown', colour: '#7A5C1E' },
    home:     { label: 'Home or holding',     icon: 'vault', colour: '#3f7d3a' },
    person:   { label: 'Where someone lives', icon: 'portrait', colour: '#2f5d9e' },
    temple:   { label: 'Temple or shrine',    icon: 'temple', colour: '#7a3f8f' },
    dungeon:  { label: 'Dungeon or ruin',     icon: 'cave', colour: '#5a3e22' },
    danger:   { label: 'Danger',              icon: 'skull', colour: '#b3362a' },
    quest:    { label: 'Quest or goal',       icon: 'flag', colour: '#7A5C1E' },
    treasure: { label: 'Treasure',            icon: 'gem', colour: '#2a8582' },
    map:      { label: 'Leads to another map', icon: 'map', colour: '#3f7d3a' },
};
// Tokens: people show their initials, everything else an icon. shape: round or square.
export const ATLAS_TOKEN_KINDS = {
    self:    { label: 'This character',          colour: '#b88a1e', shape: 'round' },
    person:  { label: 'Person',                  colour: '#2f5d9e', shape: 'round' },
    ally:    { label: 'Ally or friend',          colour: '#3f7d3a', shape: 'round' },
    enemy:   { label: 'Enemy or villain',        colour: '#b3362a', shape: 'round' },
    noble:   { label: 'Ruler or noble',          colour: '#b88a1e', shape: 'round', icon: 'crown' },
    wizard:  { label: 'Wizard or sage',          colour: '#7a3f8f', shape: 'round', icon: 'flask' },
    spy:     { label: 'Spy or agent',            colour: '#444444', shape: 'round', icon: 'eye' },
    party:   { label: 'The party',               colour: '#b88a1e', shape: 'round', icon: 'party' },
    holding: { label: 'Holding (home, tower)',   colour: '#3f7d3a', shape: 'square', icon: 'vault' },
    skyship: { label: 'Skyship or flying craft', colour: '#2a8582', shape: 'square', icon: 'ship' },
    ship:    { label: 'Ship or boat',            colour: '#2f5d9e', shape: 'square', icon: 'ship' },
    army:    { label: 'Army or troops',          colour: '#b3362a', shape: 'square', icon: 'sword' },
    caravan: { label: 'Caravan or mounts',       colour: '#6b4b2a', shape: 'square', icon: 'wagon' },
    monster: { label: 'Monster or dragon',       colour: '#222222', shape: 'round', icon: 'skull' },
    treasure:{ label: 'Treasure or artefact',    colour: '#2a8582', shape: 'round', icon: 'gem' },
};
export function atlasTokenKind(t) {
    if (t && t.kind === 'holding' && /^vessel:/.test(t.link || '')) return ATLAS_TOKEN_KINDS.skyship;
    return ATLAS_TOKEN_KINDS[t?.kind] || ATLAS_TOKEN_KINDS.person;
}
// The face of a token: an icon, or the initials of a person.
// Tokens look like the sheet: a parchment seal with the gilt double rule of its panels and one of
// the sheet's engraved icons, tinted by kind. Beings get a round seal, places and craft a square one.
export const ATLAS_TOKEN_ICONS = { self: 'flag', person: 'figure', ally: 'figure', enemy: 'figure', noble: 'crown', wizard: 'flask', spy: 'eye', party: 'party',
    holding: 'castle', skyship: 'ship', ship: 'ship', army: 'shield', caravan: 'wagon', monster: 'dragon', treasure: 'gem' };
// Pins use the same engraved icons as tokens, tinted by kind, so all markers read as one family.
export function atlasPinFace(p, size = 30) {
    const t = ATLAS_PIN_TYPES[p?.type] || ATLAS_PIN_TYPES.place;
    return `<span class="atlas-glyph" style="--tok: ${t.colour};">${getIcon(t.icon, size)}</span>`;
}
export function atlasTokenFace(t, size = 34) {
    const k = atlasTokenKind(t);
    const kind = Object.keys(ATLAS_TOKEN_KINDS).find(key => ATLAS_TOKEN_KINDS[key] === k) || 'person';
    const mark = kind === 'ally' ? '<span class="atlas-seal-mark good">✦</span>' : kind === 'enemy' ? '<span class="atlas-seal-mark bad">✕</span>' : '';
    return `<span class="atlas-glyph" style="--tok: ${k.colour};">${getIcon(ATLAS_TOKEN_ICONS[kind] || 'figure', size)}${mark}</span>`;
}
export const ATLAS_COLOURS = {
    red: '#b3362a', blue: '#2f5d9e', green: '#3f7d3a', gold: '#b88a1e', purple: '#7a3f8f', teal: '#2a8582', grey: '#6b6b6b', black: '#222222',
};
export const ATLAS_COLOUR_NAMES = { red: 'Red', blue: 'Blue', green: 'Green', gold: 'Gold', purple: 'Purple', teal: 'Teal', grey: 'Grey', black: 'Black' };

export let atlasMaps = null;          // the library: [{ id, name, file, url, missing }], null until read
export let atlasImages = {};          // mapId -> { w, h } once the image has loaded
export let atlasMode = 'select';      // 'select' | 'pin' | 'token' | 'area'
export let atlasDraft = null;         // points of a border being drawn
export let atlasPending = null;       // something from the "not on the map yet" list waiting for a click
export let atlasPopup = null;         // { kind, id } shown in the little card
export let atlasBack = [];            // maps visited through "leads to" pins, for the Back button
export let atlasRedraw = null;        // id of a border being redrawn
export let atlasFor = null;           // the character the tab was last drawn for

export function atlasAvailable() { return Boolean(window.api && typeof window.api.listMaps === 'function'); }
export function atlasState() {
    const ch = currentCharacter; if (!ch) return null;
    if (!ch.atlas || typeof ch.atlas !== 'object') ch.atlas = {};
    const a = ch.atlas;
    ['pins', 'areas', 'tokens'].forEach(k => { if (!Array.isArray(a[k])) a[k] = []; });
    if (!a.views || typeof a.views !== 'object') a.views = {};
    if (!a.show || typeof a.show !== 'object') a.show = { pins: true, areas: true, tokens: true };
    return a;
}
export function atlasSave() { if (typeof debouncedSave === 'function') debouncedSave(); }
export function atlasId(prefix) { return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }
export function atlasCurrentMap() {
    const a = atlasState(); if (!a || !atlasMaps || !atlasMaps.length) return null;
    return atlasMaps.find(m => m.id === a.mapId) || atlasMaps[0];
}
export const atlasEsc = s => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));

// ---- What the sheet already knows: offered for placing --------------------------------
// link: 'holding:ID', 'vessel:ID', 'npc:ID', 'companion:ID', 'faction:ID', 'dominion'
export function atlasKnownThings() {
    const ch = currentCharacter || /** @type {Character} */ ({});
    const out = [];
    (ch.holdings || []).filter(h => h && h.status !== 'lost').forEach(h => out.push({ link: `holding:${h.id}`, name: h.name || 'Home', group: 'Holdings', as: 'token', kind: 'holding' }));
    (ch.vessels || []).forEach(v => v && out.push({ link: `vessel:${v.id}`, name: v.name || 'Vessel', group: 'Holdings', as: 'token', kind: 'skyship' }));
    const d = ch.dominion;
    if (d && (d.has || d.name)) out.push({ link: 'dominion', name: d.name || 'Your dominion', group: 'Dominion', as: 'area' });
    const notes = ch.campaignNotes || {};
    const byAttitude = { ally: 'ally', friendly: 'ally', unfriendly: 'enemy', hostile: 'enemy' };
    (notes.npcs || []).forEach(n => n && n.status !== 'dead' && out.push({ link: `npc:${n.id}`, name: n.name || 'Someone', group: 'People', as: 'token', kind: byAttitude[n.attitude] || 'person', note: [n.role, n.location].filter(Boolean).join(' · ') }));
    (ch.companions || []).forEach(c => c && out.push({ link: `companion:${c.id}`, name: c.name || 'Companion', group: 'People', as: 'token', kind: 'ally' }));
    (notes.factions || []).forEach(f => f && out.push({ link: `faction:${f.id}`, name: f.name || 'Faction', group: 'Factions', as: 'pin', type: 'place' }));
    return out;
}
export function atlasLinkName(link) {
    if (!link) return '';
    const k = atlasKnownThings().find(x => x.link === link);
    return k ? k.name : '';
}
export function atlasLinkOptions(current) {
    const opts = [{ value: '', label: 'Nothing' }];
    atlasKnownThings().forEach(k => opts.push({ value: k.link, label: `${k.group}: ${k.name}` }));
    if (current && !opts.some(o => o.value === current)) opts.push({ value: current, label: '(no longer on the sheet)' });
    return opts;
}
// Open what a marker is linked to, on its own tab.
export function atlasOpenLink(link) {
    if (!link) return;
    const kind = link.split(':')[0];
    const tab = { holding: 'tab-holdings', vessel: 'tab-holdings', dominion: 'tab-dominion', npc: 'tab-notes', faction: 'tab-notes', companion: 'tab-companions' }[kind];
    if (!tab) return;
    switchTab(tab);
    window.scrollTo({ top: 0 });
    const id = link.split(':')[1];
    setTimeout(() => {
        try {
            if (kind === 'npc' && typeof openContactEditor === 'function') openContactEditor(id);
            else if (kind === 'faction' && typeof openFactionEditor === 'function') openFactionEditor(id);
            else if (kind === 'companion' && typeof openCompanionEditor === 'function') openCompanionEditor(id);
        } catch (e) { console.error(e); }
    }, 60);
}
// Which of the known things are already on any map.
export function atlasPlacedLinks() {
    const a = atlasState(); if (!a) return new Set();
    const placed = new Set([...a.pins, ...a.areas, ...a.tokens].map(x => x.link).filter(Boolean));
    // Things standing in a gazetteer place count as placed.
    if (typeof gazPlaceOf === 'function') atlasKnownThings().forEach(t => { if (!placed.has(t.link) && gazPlaceOf(t.link)) placed.add(t.link); });
    return placed;
}

// ---- Drawing the tab -----------------------------------------------------------------
export async function renderAtlas(reload = false) {
    const root = document.getElementById('atlas-root');
    if (!root) return;
    if (!currentCharacter) { root.innerHTML = '<div class="card"><div class="ledger-note">Open a character to see their map.</div></div>'; return; }
    // Another character: nothing half-done carries over.
    if (atlasFor !== currentCharacter) { atlasFor = currentCharacter; atlasMode = 'select'; atlasDraft = null; atlasPending = null; atlasPopup = null; atlasBack = []; atlasRedraw = null; atlasGazOpen = null; }
    if (!atlasAvailable()) {
        root.innerHTML = `<div class="card"><div class="panel-head"><h2>Map</h2></div><p class="sub-caption">The map needs the updated app: start it again (npm start), or rebuild it.</p></div>`;
        return;
    }
    if (atlasMaps === null || reload) {
        try { atlasMaps = await window.api.listMaps(); } catch (e) { console.error(e); atlasMaps = []; }
    }
    const a = atlasState();
    const map = atlasCurrentMap();
    if (map && a.mapId !== map.id) a.mapId = map.id;
    if (map) await atlasLoadGaz(map);
    if (atlasCurrentMap() !== map) return;
    root.innerHTML = map ? atlasHtml(map) : atlasEmptyHtml();
    if (map) atlasWire(map);
}
export function atlasEmptyHtml() {
    return `<div class="card atlas-card">
        <div class="panel-head"><h2>Map</h2></div>
        <div class="atlas-empty">
            <p>Add a map picture (the Known World, a Gazetteer region, a city plan…) and mark the places that matter to ${atlasEsc(currentCharacter.name || 'this character')}: domains and their borders, homes, where friends and enemies live, dungeons, goals.</p>
            <p class="sub-caption" data-help="map-files">Any picture file works (JPG, PNG, WebP). The maps are kept beside your characters, so every character can use them; each character has their own pins.</p>
            <button type="button" class="btn btn-accent" data-on-click="atlasAddMap()">+ Add a map picture</button>
        </div>
    </div>`;
}
export function atlasHtml(map) {
    const a = atlasState();
    const modes = [['select', 'Move & look', 'Click a marker to see it; drag markers to move them; drag the map to pan'], ['pin', '+ Pin', 'Click the map to add a pin'],
        ['token', '+ Token', 'Click the map to place a token for a person or a holding'], ['area', 'Draw a border', 'Click around the area, then Finish (or double-click)']];
    // On a hex map, regions are painted hex by hex: no free-hand borders.
    const hexMap = Boolean(atlasHexGrid(map));
    if (hexMap) modes.splice(modes.findIndex(m => m[0] === 'area'), 1);
    if (hexMap && atlasMode === 'area') atlasMode = 'select';
    if (hexMap) modes.push(['hex', 'Hexes', 'Click a hex to see it, name it or write a note'], ['paint', 'Paint hexes', 'Click or drag across hexes to add them to a region']);
    const placed = atlasPlacedLinks();
    const offer = atlasKnownThings().filter(k => !placed.has(k.link));
    const groups = {};
    offer.forEach(k => { (groups[k.group] = groups[k.group] || []).push(k); });
    const here = id => x => x.mapId === id;
    const pins = a.pins.filter(here(map.id)), areas = a.areas.filter(here(map.id)), tokens = a.tokens.filter(here(map.id));
    const other = atlasMaps.filter(m => m.id !== map.id);
    const listRow = (kind, x, icon, extra = '') => `<button type="button" class="atlas-list-row" data-on-click="atlasFocus('${jsStr(kind)}', '${jsStr(x.id)}')">${icon}<span>${atlasEsc(x.name || 'Unnamed')}</span>${extra}</button>`;
    return `<div class="card atlas-card">
        <div class="panel-head atlas-head">
            <h2>Map</h2>
            <div class="atlas-maps">
                ${atlasBack.length ? `<button type="button" class="btn btn-sm" data-on-click="atlasGoBack()" title="Back to the map you came from">${getIcon('arrowLeft', 14)} Back</button>` : ''}
                <select class="stat-input arc-input" aria-label="Map" data-on-change="atlasShowMap(this.value)">${atlasMaps.map(m => `<option value="${atlasEsc(m.id)}" ${m.id === map.id ? 'selected' : ''}>${atlasEsc(m.name)}</option>`).join('')}</select>
                <button type="button" class="btn btn-sm" data-on-click="atlasRenameMap()" title="Rename this map">${getIcon('edit', 14)}</button>
                <button type="button" class="btn btn-sm" data-on-click="atlasAddMap()">+ Map</button>
                <button type="button" class="icon-btn danger" data-on-click="atlasRemoveMap()" title="Remove this map from the library" aria-label="Remove this map">${getIcon('close', 14)}</button>
            </div>
        </div>
        <div class="atlas-toolbar">
            <div class="atlas-modes" role="radiogroup" aria-label="What a click on the map does">
                ${modes.map(([m, label, tip]) => `<button type="button" role="radio" aria-checked="${atlasMode === m}" class="atlas-mode${atlasMode === m ? ' active' : ''}" title="${atlasEsc(tip)}" data-on-click="atlasSetMode('${jsStr(m)}')">${label}</button>`).join('')}
            </div>
            <div class="atlas-zoom">
                <button type="button" class="btn btn-sm" data-on-click="atlasZoomBy(1/1.25)" aria-label="Zoom out">−</button>
                <button type="button" class="btn btn-sm" data-on-click="atlasFit()" title="Show the whole map">Fit</button>
                <button type="button" class="btn btn-sm" data-on-click="atlasZoomBy(1.25)" aria-label="Zoom in">+</button>
            </div>
            <div class="atlas-show">
                <label class="arc-check"><input type="checkbox" ${a.show.pins !== false ? 'checked' : ''} data-on-change="atlasToggleShow('pins', this.checked)"> Pins</label>
                <label class="arc-check"><input type="checkbox" ${a.show.areas !== false ? 'checked' : ''} data-on-change="atlasToggleShow('areas', this.checked)"> ${hexMap ? 'Regions' : 'Borders'}</label>
                <label class="arc-check"><input type="checkbox" ${a.show.tokens !== false ? 'checked' : ''} data-on-change="atlasToggleShow('tokens', this.checked)"> Tokens</label>
                ${atlasGazPlaces(map).length ? `<label class="arc-check" title="Places described in the books"><input type="checkbox" ${a.show.gaz !== false ? 'checked' : ''} data-on-change="atlasToggleShow('gaz', this.checked)"> Gazetteer</label>` : ''}
            </div>
        </div>
        <div class="atlas-hint" id="atlas-hint">${atlasHintText()}</div>
        <div class="atlas-layout">
            <div class="atlas-view${atlasMode !== 'select' || atlasPending ? ' placing' : ''}" id="atlas-view" tabindex="0" aria-label="Map of ${atlasEsc(map.name)}">
                ${map.missing ? `<div class="atlas-missing">The picture for “${atlasEsc(map.name)}” is not in the maps folder on this computer${''}. If you use a cloud folder, wait for it to finish syncing.</div>` : ''}
                <div class="atlas-stage" id="atlas-stage">
                    <img id="atlas-img" src="${atlasEsc(map.url)}" alt="${atlasEsc(map.name)}" draggable="false" decoding="async">
                    <div class="atlas-tiles" id="atlas-tiles"></div>
                    <svg class="atlas-areas" id="atlas-areas" preserveAspectRatio="none"></svg>
                </div>
                <div class="atlas-markers" id="atlas-markers"></div>
                <div class="atlas-popup" id="atlas-popup" hidden></div>
                <aside class="atlas-gaz-card" id="atlas-gaz-card" aria-label="Gazetteer entry" hidden></aside>
            </div>
            <aside class="atlas-side">
                ${atlasGazSideHtml()}
                ${atlasRegionsSideHtml()}
                <div class="atlas-side-block">
                    <span class="eyebrow eyebrow-strong">On this map</span>
                    ${gazYoursSideRows(map.id)}
                    ${pins.length + areas.length + tokens.length || gazYoursSideRows(map.id) ? '' : `<div class="ledger-note">Nothing yet. Choose “+ Pin”, “+ Token” or “${hexMap ? 'Paint hexes' : 'Draw a border'}”, then click the map.</div>`}
                    ${areas.map(x => listRow('area', x, `<span class="atlas-swatch" style="background: ${ATLAS_COLOURS[x.color] || ATLAS_COLOURS.red};"></span>`)).join('')}
                    ${pins.map(x => listRow('pin', x, atlasPinFace(x, 18))).join('')}
                    ${tokens.map(x => listRow('token', x, atlasTokenFace(x, 18))).join('')}
                </div>
                ${offer.length ? `<div class="atlas-side-block">
                    <span class="eyebrow eyebrow-strong">Not on the map yet</span>
                    ${Object.entries(groups).map(([g, list]) => `<div class="atlas-offer-group"><span class="eyebrow">${atlasEsc(g)}</span>
                        ${list.map(k => `<div class="atlas-offer"><span title="${atlasEsc(k.note || '')}">${atlasEsc(k.name)}</span>
                            <button type="button" class="link-btn atlas-place-link${atlasPending && atlasPending.link === k.link ? ' active' : ''}" data-on-click="atlasPlaceKnown('${jsStr(atlasEsc(k.link))}')" title="${k.as === 'area' ? (atlasHexGrid(map) ? 'Paint its hexes on the map' : 'Draw its border on the map') : 'Then click the map where it is'}">${k.as === 'area' ? (atlasHexGrid(map) ? 'Paint' : 'Draw') : 'Place'}</button>${k.as !== 'area' && atlasGazPlaces(map).length ? `<button type="button" class="link-btn atlas-place-link" data-on-click="gazPickPlace('${jsStr(atlasEsc(k.link))}')" title="It is in a town or castle of the gazetteer">In\u2026</button>` : ''}</div>`).join('')}</div>`).join('')}
                </div>` : ''}
                ${other.length ? `<div class="atlas-side-block"><span class="eyebrow eyebrow-strong">Other maps</span>${other.map(m => `<button type="button" class="atlas-list-row" data-on-click="atlasShowMap('${jsStr(atlasEsc(m.id))}')">${getIcon('map', 14)}<span>${atlasEsc(m.name)}</span></button>`).join('')}</div>` : ''}
                <p class="sub-caption atlas-foot">Mouse wheel zooms; drag the map to move around. The pictures are kept in the maps folder beside your characters. <button type="button" class="link-btn" data-on-click="openMapsFolder()">Open the folder</button></p>
            </aside>
        </div>
    </div>`;
}
export function atlasHintText() {
    if (atlasPending) return `Click the map where <strong>${atlasEsc(atlasPending.name)}</strong> is. <button type="button" class="link-btn" data-on-click="atlasCancel()">Cancel</button>`;
    if (atlasMode === 'area') {
        const n = atlasDraft ? atlasDraft.length : 0;
        return `${atlasRedraw ? 'Redrawing a border. ' : ''}Click around the area${n ? ` (${n} point${n === 1 ? '' : 's'})` : ''}. ${n >= 3 ? '<button type="button" class="btn btn-sm btn-accent" data-on-click="atlasFinishArea()">Finish</button> ' : ''}${n ? '<button type="button" class="btn btn-sm" data-on-click="atlasUndoPoint()">Undo point</button> ' : ''}<button type="button" class="link-btn" data-on-click="atlasCancel()">Cancel</button>`;
    }
    if (atlasMode === 'paint') {
        const regions = atlasRegionsHere();
        if (!regions.length) return 'Create a region first. <button type="button" class="btn btn-sm btn-accent" data-on-click="atlasNewRegion()">+ Region</button> <button type="button" class="link-btn" data-on-click="atlasCancel()">Cancel</button>';
        if (!regions.some(r => r.id === atlasPaintRegion)) atlasPaintRegion = regions[0].id;
        const rg = regions.find(r => r.id === atlasPaintRegion);
        return `Painting <select class="stat-input arc-input atlas-paint-select" aria-label="Region to paint" data-on-change="atlasSetPaintRegion(this.value)">${regions.map(r => `<option value="${atlasEsc(r.id)}" ${r.id === atlasPaintRegion ? 'selected' : ''}>${atlasEsc(r.name)}</option>`).join('')}</select>
            <span class="atlas-swatch" style="background: ${ATLAS_COLOURS[rg.color] || ATLAS_COLOURS.gold};"></span> <strong>${rg.hexes.length}</strong> hex${rg.hexes.length === 1 ? '' : 'es'}.
            Click or drag across hexes; start on a painted hex to rub out. Right-drag moves the map. <button type="button" class="link-btn" data-on-click="atlasNewRegion()">New region</button> · <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>`;
    }
    if (atlasMode === 'measure') {
        if (atlasMeasure.length === 2) return `${atlasMeasureText()}. Click another hex to measure again. <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>`;
        return `${atlasMeasure.length ? `From ${atlasHexName(atlasMeasure[0])}: click where to.` : 'Click the hex to measure from.'} <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>`;
    }
    if (atlasMode === 'hex') return 'Click a hex to see it, give it a name or write a note. <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>';
    if (atlasMode === 'pin') return 'Click the map to add a pin. <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>';
    if (atlasMode === 'token') return 'Click the map to place a token. <button type="button" class="link-btn" data-on-click="atlasCancel()">Done</button>';
    return 'Click a marker to see it; drag markers to move them.';
}
export function atlasInitials(name) {
    const w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : (w[0] || '')[1] || '')).toUpperCase();
}

// ---- The view: pan and zoom ------------------------------------------------------------
export function atlasView() { const a = atlasState(); const m = atlasCurrentMap(); if (!a || !m) return null; return a.views[m.id] || (a.views[m.id] = { x: 0, y: 0, z: 0 }); }
export function atlasApplyView() {
    const v = atlasView(); const stage = document.getElementById('atlas-stage'); if (!v || !stage) return;
    stage.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    stage.style.setProperty('--inv', String(1 / v.z));
    atlasPlaceMarkers();
    atlasGazZoomClass();
    atlasTilesSoon();
}
// Markers live on their own layer at screen size (never scaled with the map), placed where
// their spot on the picture is shown now.
export function atlasPlaceMarker(el, v = atlasView(), img = atlasImages[atlasCurrentMap()?.id], width=el?.parentElement?.clientWidth) {
    if (!el || !v || !img) return;
    const x=Math.round(v.x + Number(el.dataset.x) * img.w * v.z + (Number(el.dataset.off) || 0));
    el.style.left = x+'px';
    // Keep the label inside the viewport without moving the pin or changing its map coordinates.
    if (el.dataset.kind==='pin' || el.dataset.kind==='token') {
        const label=el.querySelector('.atlas-pin-name');
        if (label) label.style.translate=x>=0 && x<=width
            ? `clamp(calc(50% - ${x}px), 0px, calc(${width-x}px - 50%))` : '';
    }
    el.style.top = `${Math.round(v.y + Number(el.dataset.y) * img.h * v.z)}px`;
}
export function atlasPlaceMarkers() {
    const box = document.getElementById('atlas-markers'); if (!box) return;
    const v = atlasView(); const img = atlasImages[atlasCurrentMap()?.id];
    const width=box.clientWidth;
    for (const el of box.children) atlasPlaceMarker(el, v, img,width);
}
// ---- Tiled maps: the sharp pieces for what is on screen --------------------------------
// The base picture (a quarter of the full size) is always shown; zoomed in, tiles of level 1
// (half size) or 0 (full size) are laid over it, only those in view.
export let atlasTileTimer = null;
export const atlasTileEls = new Map();      // 'L/c_r' -> <img>
export function atlasTilesSoon() { clearTimeout(atlasTileTimer); atlasTileTimer = setTimeout(atlasUpdateTiles, 90); }
export function atlasUpdateTiles() {
    const m = atlasCurrentMap(); const layer = document.getElementById('atlas-tiles'); const view = document.getElementById('atlas-view'); const v = atlasView();
    if (!m || !m.tiles || !m.tilesUrl || !layer || !view || !v || !v.z) { if (layer) layer.innerHTML = ''; atlasTileEls.clear(); return; }
    const t = m.tiles; const T = Number(t.size) || 512; const levels = Number(t.levels) || 0;
    // The level whose pixels are at least as fine as the screen's.
    let L = Math.floor(Math.log2(1 / v.z));
    const want = new Set();
    if (L < levels) {
        L = Math.max(0, L);
        const k = 2 ** L, S = T * k;
        const lw = Math.floor(t.w / k), lh = Math.floor(t.h / k);
        const cols = Math.ceil(lw / T), rows = Math.ceil(lh / T);
        const x0 = -v.x / v.z, y0 = -v.y / v.z, x1 = (view.clientWidth - v.x) / v.z, y1 = (view.clientHeight - v.y) / v.z;
        const c0 = Math.max(0, Math.floor(x0 / S)), c1 = Math.min(cols - 1, Math.floor(x1 / S));
        const r0 = Math.max(0, Math.floor(y0 / S)), r1 = Math.min(rows - 1, Math.floor(y1 / S));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
            const key = `${L}/${c}_${r}`; want.add(key);
            if (atlasTileEls.has(key)) continue;
            const img = new Image();
            img.decoding = 'async'; img.draggable = false; img.className = 'atlas-tile';
            const tw = Math.min(T, lw - c * T) * k, th = Math.min(T, lh - r * T) * k;
            img.style.cssText = `left: ${c * S}px; top: ${r * S}px; width: ${tw}px; height: ${th}px; z-index: ${10 - L};`;
            img.onload = () => img.classList.add('in');
            img.src = `${m.tilesUrl}L${L}/${c}_${r}.${t.ext || 'jpg'}`;
            layer.appendChild(img); atlasTileEls.set(key, img);
        }
    }
    // Tiles no longer needed go once the new ones are in (no flicker), and never more than a few hundred.
    const stale = [...atlasTileEls.keys()].filter(k => !want.has(k));
    setTimeout(() => stale.forEach(k => { if (!want.has(k)) { atlasTileEls.get(k)?.remove(); atlasTileEls.delete(k); } }), want.size ? 400 : 0);
}
export function atlasFit() {
    const m = atlasCurrentMap(); const view = document.getElementById('atlas-view'); const img = m && atlasImages[m.id];
    if (!view || !img || view.clientWidth < 20) return;
    const v = atlasView();
    v.z = Math.min(view.clientWidth / img.w, view.clientHeight / img.h);
    v.x = (view.clientWidth - img.w * v.z) / 2; v.y = (view.clientHeight - img.h * v.z) / 2;
    atlasApplyView(); atlasSave();
}
export function atlasZoomAt(factor, cx, cy) {
    const v = atlasView(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; const view = document.getElementById('atlas-view');
    if (!v || !img || !view) return;
    const fit = Math.min(view.clientWidth / img.w, view.clientHeight / img.h);
    const z = Math.max(fit * 0.5, Math.min(m.tiles ? 3 : 8, v.z * factor));
    // keep the point under the cursor in place
    v.x = cx - (cx - v.x) * (z / v.z); v.y = cy - (cy - v.y) * (z / v.z); v.z = z;
    atlasApplyView(); atlasSave();
}
export function atlasZoomBy(f) { const view = document.getElementById('atlas-view'); if (view) atlasZoomAt(f, view.clientWidth / 2, view.clientHeight / 2); }
// Where on the image (0..1) a mouse event is.
export function atlasPoint(e) {
    const stage = document.getElementById('atlas-stage'); if (!stage) return null;
    const r = stage.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
}
export function atlasFocus(kind, id) {
    const a = atlasState(); const list = { pin: a.pins, area: a.areas, token: a.tokens }[kind] || [];
    const x = list.find(o => o.id === id); if (!x) return;
    const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; const view = document.getElementById('atlas-view'); const v = atlasView();
    if (!img || !view || !v) return;
    let px = x.x, py = x.y;
    if (kind === 'area' && x.points?.length) { px = x.points.reduce((s, p) => s + p[0], 0) / x.points.length; py = x.points.reduce((s, p) => s + p[1], 0) / x.points.length; }
    const fit = Math.min(view.clientWidth / img.w, view.clientHeight / img.h);
    if (v.z < fit * 1.5) v.z = fit * 2;
    v.x = view.clientWidth / 2 - px * img.w * v.z; v.y = view.clientHeight / 2 - py * img.h * v.z;
    atlasApplyView(); atlasSave();
    atlasShowPopup(kind, id);
}

// ---- Markers ---------------------------------------------------------------------------
export function atlasDrawMarkers() {
    const a = atlasState(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id];
    const box = document.getElementById('atlas-markers'), svg = document.getElementById('atlas-areas');
    if (!a || !box || !svg || !img) return;
    svg.setAttribute('viewBox', `0 0 ${img.w} ${img.h}`);
    svg.setAttribute('width', img.w); svg.setAttribute('height', img.h);
    const here = x => x.mapId === m.id;
    let svgHtml = '';
    if (a.show.areas !== false) a.areas.filter(here).forEach(ar => {
        const c = ATLAS_COLOURS[ar.color] || ATLAS_COLOURS.red;
        const pts = (ar.points || []).map(p => `${(p[0] * img.w).toFixed(1)},${(p[1] * img.h).toFixed(1)}`).join(' ');
        svgHtml += `<polygon class="atlas-area" data-kind="area" data-id="${atlasEsc(ar.id)}" points="${pts}" style="fill: ${c}; stroke: ${c};"/>`;
    });
    if (atlasDraft && atlasDraft.length) {
        const pts = atlasDraft.map(p => `${(p[0] * img.w).toFixed(1)},${(p[1] * img.h).toFixed(1)}`).join(' ');
        svgHtml += `<polyline class="atlas-draft" points="${pts}"/>` + atlasDraft.map(p => `<circle class="atlas-draft-dot" cx="${(p[0] * img.w).toFixed(1)}" cy="${(p[1] * img.h).toFixed(1)}" r="5"/>`).join('');
    }
    svgHtml = atlasHexSvg(img) + svgHtml;
    svg.innerHTML = svgHtml;
    let html = atlasRegionLabels() + atlasGazMarkersHtml();
    if (a.show.areas !== false) a.areas.filter(here).forEach(ar => {
        if (!ar.points?.length) return;
        const cx = ar.points.reduce((s, p) => s + p[0], 0) / ar.points.length, cy = ar.points.reduce((s, p) => s + p[1], 0) / ar.points.length;
        html += `<div class="atlas-area-label" data-kind="area" data-id="${atlasEsc(ar.id)}" data-x="${cx}" data-y="${cy}" style="color: ${ATLAS_COLOURS[ar.color] || ATLAS_COLOURS.red};">${atlasEsc(ar.name || '')}</div>`;
    });
    // On a hex map pins and tokens stand in the middle of their hex (older ones are moved in);
    // several in one hex sit side by side.
    const g = atlasHexGrid();
    const shared = {};
    const keyOf = o => `${o.x.toFixed(6)},${o.y.toFixed(6)}`;
    if (g) {
        let moved = false;
        [...a.pins.filter(here), ...a.tokens.filter(here)].forEach(o => {
            const s = atlasSnap({ x: o.x, y: o.y });
            if (Math.abs(s.x - o.x) > 1e-6 || Math.abs(s.y - o.y) > 1e-6) { o.x = s.x; o.y = s.y; moved = true; }
        });
        if (moved) atlasSave();
        if (a.show.pins !== false) a.pins.filter(here).forEach(o => (shared[keyOf(o)] = shared[keyOf(o)] || []).push(o.id));
        if (a.show.tokens !== false) a.tokens.filter(here).forEach(o => (shared[keyOf(o)] = shared[keyOf(o)] || []).push(o.id));
    }
    const offsetOf = o => {
        const list = shared[keyOf(o)];
        return list && list.length > 1 ? (list.indexOf(o.id) - (list.length - 1) / 2) * 62 : 0;
    };
    if (a.show.pins !== false) a.pins.filter(here).forEach(p => {
        const t = ATLAS_PIN_TYPES[p.type] || ATLAS_PIN_TYPES.place;
        html += `<div class="atlas-pin type-${atlasEsc(p.type || 'place')}" data-kind="pin" data-id="${atlasEsc(p.id)}" data-x="${p.x}" data-y="${p.y}" data-off="${offsetOf(p)}" title="${atlasEsc(p.name)}">
            ${atlasPinFace(p)}<span class="atlas-pin-name">${atlasEsc(p.name || '')}</span></div>`;
    });
    if (a.show.tokens !== false) a.tokens.filter(here).forEach(t => {
        const k = atlasTokenKind(t);
        html += `<div class="atlas-token" data-kind="token" data-id="${atlasEsc(t.id)}" data-x="${t.x}" data-y="${t.y}" data-off="${offsetOf(t)}" style="--tok: ${k.colour};" title="${atlasEsc(t.name)} (${atlasEsc(k.label)})">
            ${atlasTokenFace(t)}<span class="atlas-pin-name">${atlasEsc(t.name || '')}</span></div>`;
    });
    box.innerHTML = html;
    atlasPlaceMarkers();
    atlasGazZoomClass();
}

// ---- The little card for a clicked marker --------------------------------------------
export function atlasFind(kind, id) {
    const a = atlasState(); if (!a) return null;
    return ({ pin: a.pins, area: a.areas, token: a.tokens }[kind] || []).find(x => x.id === id) || null;
}
export function atlasShowPopup(kind, id) {
    const x = atlasFind(kind, id); const box = document.getElementById('atlas-popup'); const view = document.getElementById('atlas-view');
    if (!x || !box || !view) return;
    atlasPopup = { kind, id };
    const what = kind === 'pin' ? (ATLAS_PIN_TYPES[x.type] || ATLAS_PIN_TYPES.place).label : kind === 'area' ? 'Border' : atlasTokenKind(x).label;
    const target = x.opensMap ? atlasMaps.find(m => m.id === x.opensMap) : null;
    const linkName = atlasLinkName(x.link);
    box.innerHTML = `<div class="atlas-popup-head"><span class="eyebrow">${atlasEsc(what)}</span>
            <button type="button" class="icon-btn" data-on-click="atlasHidePopup()" aria-label="Close">${getIcon('close', 12)}</button></div>
        <strong class="atlas-popup-name">${atlasEsc(x.name || 'Unnamed')}</strong>
        ${x.note ? `<div class="atlas-popup-note">${atlasEsc(x.note)}</div>` : ''}
        <div class="atlas-popup-actions">
            ${target ? `<button type="button" class="btn btn-sm btn-accent" data-on-click="atlasShowMap('${jsStr(atlasEsc(target.id))}', true)">${getIcon('map', 13)} Open ${atlasEsc(target.name)}</button>` : ''}
            ${linkName ? `<button type="button" class="btn btn-sm" data-on-click="atlasOpenLink('${jsStr(atlasEsc(x.link))}')" title="Open it on its own tab">Open ${atlasEsc(linkName)}</button>` : ''}
            <button type="button" class="btn btn-sm" data-on-click="atlasEdit('${jsStr(kind)}', '${jsStr(atlasEsc(x.id))}')">${getIcon('edit', 13)} Edit</button>
            ${kind === 'area' && !atlasHexGrid() ? `<button type="button" class="btn btn-sm" data-on-click="atlasStartRedraw('${jsStr(atlasEsc(x.id))}')">Redraw</button>` : ''}
        </div>`;
    box.hidden = false;
    // Place it next to the marker, inside the view.
    const el = document.querySelector(`#atlas-markers [data-kind="${kind}"][data-id="${CSS.escape(id)}"]`);
    const vr = view.getBoundingClientRect();
    let left = vr.width / 2, top = 12;
    if (el) { const r = el.getBoundingClientRect(); left = r.left + r.width / 2 - vr.left; top = r.bottom - vr.top + 8; }
    const w = 260;
    box.style.left = `${Math.max(8, Math.min(vr.width - w - 8, left - w / 2))}px`;
    box.style.top = `${Math.max(8, Math.min(vr.height - 140, top))}px`;
}
export function atlasHidePopup() {
    const box = document.getElementById('atlas-popup'); if (box) box.hidden = true; atlasPopup = null;
    if (atlasHex) { atlasHex = null; atlasDrawMarkers(); }
}

// ---- Mouse and keys on the map ----------------------------------------------------------
export function atlasWire(map) {
    const view = document.getElementById('atlas-view'), img = document.getElementById('atlas-img'), stage = document.getElementById('atlas-stage');
    if (!view || !img || !stage) return;
    atlasTileEls.clear();
    const ready = () => {
        // A tiled map is laid out at its full size; its base picture is a smaller copy.
        atlasImages[map.id] = map.tiles ? { w: Number(map.tiles.w), h: Number(map.tiles.h) } : { w: img.naturalWidth || 1000, h: img.naturalHeight || 700 };
        stage.style.width = `${atlasImages[map.id].w}px`; stage.style.height = `${atlasImages[map.id].h}px`;
        const v = atlasView();
        if (!v.z || !Number.isFinite(v.z)) atlasFit(); else atlasApplyView();
        atlasDrawMarkers();
        if (atlasGazFocusNext) { const k = atlasGazFocusNext; atlasGazFocusNext = null; if (atlasGazFind(k)) atlasOpenGaz(k, true); }
        else if (atlasGazOpen) {
            const b = document.getElementById('atlas-gaz-card'); const p = atlasGazFind(atlasGazOpen);
            if (b && p) { b.innerHTML = atlasGazCardHtml(p); b.hidden = false; } else atlasGazOpen = null;
        }
        if (atlasPopup) atlasShowPopup(atlasPopup.kind, atlasPopup.id);
    };
    if (img.complete && img.naturalWidth) ready(); else { img.addEventListener('load', ready, { once: true }); img.addEventListener('error', () => { view.classList.add('broken'); }, { once: true }); }

    let drag = null;   // { type: 'pan'|'marker', ... }
    view.addEventListener('contextmenu', e => e.preventDefault());
    view.addEventListener('pointerdown', e => {
        if (e.target.closest('.atlas-popup, .atlas-gaz-card')) return;
        const v = atlasView(); if (!v) return;
        // The right (or middle) button always moves the map.
        if (e.button === 1 || e.button === 2) { drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: true, right: true }; view.setPointerCapture(e.pointerId); return; }
        if (e.button !== 0) return;
        const mk = e.target.closest('[data-kind]');
        if (atlasMode === 'paint' && atlasPaintRegion && !atlasPending) {
            const h = atlasHexOfEvent(e); if (!h) return;
            const rg = atlasHexState().hexRegions.find(x => x.id === atlasPaintRegion);
            drag = { type: 'paint', erase: Boolean(rg && rg.hexes.includes(atlasHexKey(h))), last: atlasHexKey(h), moved: true };
            if (atlasPaintHex(h, drag.erase)) { atlasDrawMarkers(); atlasRefreshHint(); }
            view.setPointerCapture(e.pointerId);
            return;
        }
        if (mk && atlasMode === 'select' && !atlasPending && mk.dataset.kind !== 'area' && mk.dataset.kind !== 'region' && mk.dataset.kind !== 'gaz') {
            drag = { type: 'marker', kind: mk.dataset.kind, id: mk.dataset.id, el: mk, sx: e.clientX, sy: e.clientY, moved: false };
        } else {
            drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false, mk };
        }
        view.setPointerCapture(e.pointerId);
    });
    view.addEventListener('pointermove', e => {
        if (!drag) { atlasHoverHex(e); return; }
        if (drag.type === 'paint') {
            const h = atlasHexOfEvent(e); if (!h || atlasHexKey(h) === drag.last) return;
            drag.last = atlasHexKey(h);
            if (atlasPaintHex(h, drag.erase) && !drag.raf) drag.raf = requestAnimationFrame(() => { if (drag) drag.raf = 0; atlasDrawMarkers(); atlasRefreshHint(); });
            return;
        }
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        if (drag.type === 'pan') { const v = atlasView(); v.x = drag.vx + dx; v.y = drag.vy + dy; atlasApplyView(); atlasHidePopup(); }
        else {
            const p = atlasPoint(e);
            if (p) { drag.el.dataset.x = p.x; drag.el.dataset.y = p.y; drag.el.dataset.off = 0; atlasPlaceMarker(drag.el); drag.p = p; atlasHoverHex(e, true); }
            atlasHidePopup();
        }
    });
    view.addEventListener('pointerup', e => {
        const d = drag; drag = null;
        if (!d) return;
        if (d.type === 'marker') {
            if (d.moved && d.p) {
                const x = atlasFind(d.kind, d.id);
                if (x) { const s = atlasSnap(d.p); x.x = s.x; x.y = s.y; atlasSave(); }
                atlasDrawMarkers();
            }
            else atlasShowPopup(d.kind, d.id);
            return;
        }
        if (d.type === 'paint') { atlasSave(); atlasDrawMarkers(); atlasRefreshHint(); const side = document.querySelector('.atlas-side'); if (side) { const keep = side.scrollTop; renderAtlasSide(); side.scrollTop = keep; } return; }
        if (d.moved) { atlasSave(); return; }
        // A click (no drag) on the map.
        atlasMapClick(e, d.mk);
    });
    view.addEventListener('pointerleave', () => { const el = document.getElementById('atlas-hex-hover'); if (el) el.setAttribute('points', ''); });
    view.addEventListener('dblclick', e => { if (atlasMode === 'area' && atlasDraft && atlasDraft.length >= 3) { e.preventDefault(); atlasFinishArea(); } });
    view.addEventListener('wheel', e => {
        if (e.target.closest('.atlas-gaz-card, .atlas-popup')) return;
        e.preventDefault();
        const r = view.getBoundingClientRect();
        atlasZoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
}
export async function atlasMapClick(e, mk) {
    const p = atlasPoint(e); const m = atlasCurrentMap(); if (!p || !m) return;
    if (atlasPending) {
        const k = atlasPending; atlasPending = null;
        const a = atlasState();
        if (k.as === 'token') { const s = atlasSnap(p); a.tokens.push({ id: atlasId('tok'), mapId: m.id, x: s.x, y: s.y, kind: k.kind || 'person', name: k.name, note: k.note || '', link: k.link }); }
        else { const s = atlasSnap(p); a.pins.push({ id: atlasId('pin'), mapId: m.id, x: s.x, y: s.y, type: k.type || 'place', name: k.name, note: k.note || '', link: k.link }); }
        atlasSave(); atlasRerender();
        return;
    }
    if (atlasMode === 'area') {
        if (!atlasDraft) atlasDraft = [];
        atlasDraft.push([p.x, p.y]);
        atlasDrawMarkers(); atlasRefreshHint();
        return;
    }
    if (atlasMode === 'pin') return atlasNewPin(p);
    if (atlasMode === 'token') return atlasNewToken(p);
    const h = atlasHexGrid() ? atlasHexOfEvent(e) : null;
    if (mk && mk.dataset.kind === 'gaz' && (atlasMode === 'select' || atlasMode === 'hex')) return atlasOpenGaz(mk.dataset.id);
    if (atlasMode === 'hex' && h) return atlasShowHexPopup(h);
    if (atlasMode === 'measure' && h) {
        atlasMeasure = atlasMeasure.length >= 2 ? [h] : [...atlasMeasure, h];
        atlasDrawMarkers(); atlasRefreshHint();
        return;
    }
    // Select mode: a click on a border opens it; a hex with a note or in a region shows its card.
    if (mk && mk.dataset.kind === 'area') atlasShowPopup('area', mk.dataset.id);
    else if (h && (atlasHexNote(h) || atlasRegionsOf(h).length)) atlasShowHexPopup(h);
    else atlasHidePopup();
}
export function atlasRefreshHint() { const h = document.getElementById('atlas-hint'); if (h) h.innerHTML = atlasHintText(); }
export function atlasRerender() { renderAtlas(); }
document.addEventListener('keydown', e => {
    if (!document.getElementById('atlas-view') || !document.getElementById('tab-map')?.classList.contains('active-tab')) return;
    if (document.querySelector('.notes-form-wrap, #sheet-dialog')) return;
    if (e.key === 'Escape' && atlasGazOpen && !(atlasDraft || atlasPending || atlasPopup)) { e.preventDefault(); e.stopPropagation(); atlasCloseGaz(); }
    else if (e.key === 'Escape' && (atlasDraft || atlasPending || atlasMode !== 'select' || atlasPopup)) { e.preventDefault(); e.stopPropagation(); atlasCancel(); }
    else if (e.key === 'Enter' && atlasMode === 'area' && atlasDraft && atlasDraft.length >= 3) { e.preventDefault(); atlasFinishArea(); }
}, true);

// ---- Modes and actions -------------------------------------------------------------------
export function atlasSetMode(mode) {
    atlasMode = mode; atlasPending = null; atlasHex = null;
    if (mode !== 'measure') atlasMeasure = [];
    if (mode !== 'area') { atlasDraft = null; atlasRedraw = null; }
    atlasHidePopup(); atlasRerender();
}
export function atlasCancel() {
    atlasMode = 'select'; atlasPending = null; atlasDraft = null; atlasRedraw = null; atlasMeasure = []; atlasHex = null;
    atlasHidePopup(); atlasRerender();
}
export function atlasUndoPoint() { if (atlasDraft && atlasDraft.length) { atlasDraft.pop(); atlasDrawMarkers(); atlasRefreshHint(); } }
export function atlasPlaceKnown(link) {
    const k = atlasKnownThings().find(x => x.link === link); if (!k) return;
    if (k.as === 'area' && atlasHexGrid()) { atlasPending = null; atlasNewRegion(k); return; }
    if (k.as === 'area') { atlasMode = 'area'; atlasDraft = []; atlasPending = null; atlasRedraw = null; window.__atlasAreaFor = k; }
    else { atlasMode = 'select'; atlasPending = k; }
    atlasHidePopup(); atlasRerender();
}
export function atlasStartRedraw(id) {
    atlasMode = 'area'; atlasDraft = []; atlasRedraw = id; atlasPending = null;
    atlasHidePopup(); atlasRerender();
}
export async function atlasFinishArea() {
    const m = atlasCurrentMap(); if (!m || !atlasDraft || atlasDraft.length < 3) return;
    const a = atlasState();
    const points = atlasDraft.map(p => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]);
    if (atlasRedraw) {
        const ar = a.areas.find(x => x.id === atlasRedraw);
        if (ar) ar.points = points;
        atlasDraft = null; atlasRedraw = null; atlasMode = 'select';
        atlasSave(); atlasRerender();
        return;
    }
    const known = window.__atlasAreaFor || null; window.__atlasAreaFor = null;
    const res = await atlasForm('area', { name: known?.name || '', color: 'red', note: '', link: known?.link || '' });
    if (res === null) { atlasRerender(); return; }        // keep the points: Finish again to name it
    a.areas.push({ id: atlasId('area'), mapId: m.id, points, ...res });
    atlasDraft = null; atlasMode = 'select';
    atlasSave(); atlasRerender();
}
export async function atlasNewPin(p, name = '') {
    const m = atlasCurrentMap(); if (!m) return;
    const res = await atlasForm('pin', { name, type: 'place', note: '', link: '', opensMap: '' });
    if (!res) return;
    const s = atlasSnap(p);
    atlasState().pins.push({ id: atlasId('pin'), mapId: m.id, x: s.x, y: s.y, ...res });
    atlasSave(); atlasRerender();
}
export async function atlasNewToken(p) {
    const m = atlasCurrentMap(); if (!m) return;
    const res = await atlasForm('token', { name: '', kind: 'person', note: '', link: '' });
    if (!res) return;
    const s = atlasSnap(p);
    atlasState().tokens.push({ id: atlasId('tok'), mapId: m.id, x: s.x, y: s.y, ...res });
    atlasSave(); atlasRerender();
}
// One form for all three; returns the fields, '__delete__', or null.
export async function atlasForm(kind, values, canDelete = false) {
    if (typeof notesFormModal !== 'function') return null;
    const link = { key: 'link', label: 'Linked to', type: 'select', options: atlasLinkOptions(values.link), wide: true, hint: 'Its card on the map can then open it (a holding, a contact, a companion...).' };
    const fields = kind === 'pin' ? [
        { key: 'name', label: 'Name', wide: true, placeholder: 'e.g. Specularum' },
        { key: 'type', label: 'Kind', type: 'select', options: Object.entries(ATLAS_PIN_TYPES).map(([v, t]) => ({ value: v, label: t.label })) },
        { key: 'opensMap', label: 'Opens a map', type: 'select', options: [{ value: '', label: 'No' }, ...atlasMaps.filter(m => m.id !== atlasState().mapId).map(m => ({ value: m.id, label: m.name }))], hint: 'For a city with its own plan, say.' },
        { key: 'note', label: 'Note', type: 'textarea', rows: 3, wide: true },
        link,
    ] : kind === 'area' ? [
        { key: 'name', label: 'Name', wide: true, placeholder: 'e.g. Barony of Lazuria' },
        { key: 'color', label: 'Colour', type: 'select', options: Object.keys(ATLAS_COLOURS).map(c => ({ value: c, label: ATLAS_COLOUR_NAMES[c] })) },
        { key: 'note', label: 'Note', type: 'textarea', rows: 3, wide: true },
        link,
    ] : [
        { key: 'name', label: 'Name', wide: true, placeholder: 'e.g. Prince Étienne' },
        { key: 'kind', label: 'Token for', type: 'select', options: Object.entries(ATLAS_TOKEN_KINDS).filter(([v]) => !['self', 'party'].includes(v) || v === values.kind).map(([v, k]) => ({ value: v, label: k.label })) },
        { key: 'note', label: 'Note', type: 'textarea', rows: 3, wide: true },
        link,
    ];
    const title = { pin: 'Pin', area: 'Border', token: 'Token' }[kind];
    const res = await notesFormModal({ title: canDelete ? `Edit ${title.toLowerCase()}` : `New ${title.toLowerCase()}`, fields, values, okText: canDelete ? 'Save' : 'Add', canDelete });
    if (!res || res === '__delete__') return res || null;
    if (!res.name && res.link) res.name = atlasLinkName(res.link);
    if (!res.name) res.name = kind === 'area' ? 'Border' : 'Unnamed';
    return res;
}
export async function atlasEdit(kind, id) {
    const x = atlasFind(kind, id); if (!x) return;
    const res = await atlasForm(kind, { ...x }, true);
    if (!res) return;
    const a = atlasState();
    if (res === '__delete__') {
        if (!(await sheetConfirm(`Remove “${x.name || 'this'}” from the map?`, 'Remove'))) return;
        const key = { pin: 'pins', area: 'areas', token: 'tokens' }[kind];
        a[key] = a[key].filter(o => o.id !== id);
        atlasHidePopup();
    } else Object.assign(x, res);
    atlasSave(); atlasRerender();
}
export function atlasToggleShow(what, on) { const a = atlasState(); a.show[what] = Boolean(on); atlasSave(); atlasDrawMarkers(); }

// ---- The map library ----------------------------------------------------------------------
export function atlasShowMap(id, remember = false) {
    const a = atlasState(); if (!a || !atlasMaps.some(m => m.id === id)) return;
    if (remember && a.mapId && a.mapId !== id) atlasBack.push(a.mapId);
    if (!remember) atlasBack = [];
    a.mapId = id; atlasDraft = null; atlasPending = null; atlasRedraw = null; atlasMode = 'select'; atlasPopup = null; atlasHex = null; atlasMeasure = [];
    atlasSave(); atlasRerender();
}
export function atlasGoBack() {
    const id = atlasBack.pop(); const a = atlasState();
    if (!id || !a) return;
    a.mapId = id; atlasPopup = null; atlasSave(); atlasRerender();
}
export async function atlasAddMap() {
    if (!atlasAvailable()) return;
    let m;
    try { m = await window.api.addMap(); } catch (e) { await sheetAlert(`Could not add that picture: ${String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); return; }
    if (!m) return;
    atlasMaps = await window.api.listMaps();
    const a = atlasState(); a.mapId = m.id; atlasBack = [];
    atlasSave(); renderAtlas();
    if (typeof sheetToast === 'function') sheetToast(`Added the map “${m.name}”. Rename it with the pencil if you like.`);
}
export async function atlasRenameMap() {
    const m = atlasCurrentMap(); if (!m || typeof notesFormModal !== 'function') return;
    const res = await notesFormModal({ title: 'Rename the map', fields: [{ key: 'name', label: 'Name', wide: true, max: 80 }], values: { name: m.name } });
    if (!res || !res.name) return;
    try { await window.api.renameMap(m.id, res.name); } catch (e) { console.error(e); }
    renderAtlas(true);
}
export async function atlasRemoveMap() {
    const m = atlasCurrentMap(); if (!m) return;
    const a = atlasState();
    const mine = [...a.pins, ...a.areas, ...a.tokens].filter(x => x.mapId === m.id).length;
    const ok = await sheetConfirm(`Remove the map “${m.name}” from the library?\n\nIts picture is deleted from the maps folder, for every character.${mine ? ` ${currentCharacter.name || 'This character'}'s ${mine} marker${mine === 1 ? '' : 's'} on it ${mine === 1 ? 'is' : 'are'} removed too.` : ''}`, 'Remove map');
    if (!ok) return;
    try { await window.api.removeMap(m.id); } catch (e) { console.error(e); }
    ['pins', 'areas', 'tokens'].forEach(k => { a[k] = a[k].filter(x => x.mapId !== m.id); });
    delete a.views[m.id];
    a.mapId = ''; atlasBack = [];
    atlasSave(); renderAtlas(true);
}


// ---- Hexes ----------------------------------------------------------------------------------
// A map whose hex grid is known (map.hex = { r, x0, y0, miles }) can be used hex by hex: flat-topped
// hexes, columns 1.5 r apart, even columns half a hex lower. Nothing is cut out of the picture:
// the sheet works out which hex is under the mouse. The character keeps
//   atlas.hexRegions: [{ id, mapId, name, color, hexes: ['q,r', ...], note, link }]
//   atlas.hexNotes:   { 'mapId|q,r': { name, note } }
export let atlasHex = null;            // the hex shown in the card: { q, r }
export let atlasMeasure = [];          // measuring: up to two hexes
export let atlasPaintRegion = null;    // id of the region being painted
export const ATLAS_HEX_AREA = h => Math.sqrt(3) / 2 * h * h;      // square miles of a hex h miles across
export function atlasHexGrid(m = atlasCurrentMap()) {
    const h = m && m.hex; const R = Number(h?.r);
    return R > 0 ? { R, x0: Number(h.x0) || 0, y0: Number(h.y0) || 0, miles: Number(h.miles) || 8, ch: Math.sqrt(3) * R } : null;
}
export const atlasEven = q => ((q % 2) + 2) % 2 === 0;
export function atlasHexCenter(g, q, r) { return { x: g.x0 + q * 1.5 * g.R, y: g.y0 + r * g.ch + (atlasEven(q) ? g.ch / 2 : 0) }; }
export function atlasHexAt(g, px, py) {
    const qa = Math.round((px - g.x0) / (1.5 * g.R)); let best = null, bd = Infinity;
    for (let q = qa - 1; q <= qa + 1; q++) {
        const ra = Math.round((py - g.y0 - (atlasEven(q) ? g.ch / 2 : 0)) / g.ch);
        for (let r = ra - 1; r <= ra + 1; r++) { const c = atlasHexCenter(g, q, r); const d = (c.x - px) ** 2 + (c.y - py) ** 2; if (d < bd) { bd = d; best = { q, r }; } }
    }
    return best;
}
export function atlasHexPoints(g, q, r) {
    const c = atlasHexCenter(g, q, r);
    return [0, 60, 120, 180, 240, 300].map(a => `${(c.x + g.R * Math.cos(a * Math.PI / 180)).toFixed(1)},${(c.y + g.R * Math.sin(a * Math.PI / 180)).toFixed(1)}`).join(' ');
}
export function atlasHexDistance(a, b) {
    const cube = h => { const x = h.q, z = h.r - (h.q + (h.q & 1)) / 2; return [x, -x - z, z]; };
    const A = cube(a), B = cube(b);
    return Math.max(...A.map((v, i) => Math.abs(v - B[i])));
}
export const atlasHexKey = h => `${h.q},${h.r}`;
// On a hex map a token stands in the middle of its hex: the point (0..1) of that centre.
export function atlasSnap(p) {
    const g = atlasHexGrid(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id];
    if (!g || !img || !p) return p;
    const h = atlasHexAt(g, p.x * img.w, p.y * img.h); const c = atlasHexCenter(g, h.q, h.r);
    return { x: c.x / img.w, y: c.y / img.h };
}
export const atlasHexFromKey = k => { const [q, r] = String(k).split(',').map(Number); return { q, r }; };
export const atlasHexName = h => `Hex ${h.q}.${h.r}`;
export function atlasHexOfEvent(e) {
    const g = atlasHexGrid(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; const p = atlasPoint(e);
    return g && img && p ? atlasHexAt(g, p.x * img.w, p.y * img.h) : null;
}
export function atlasHexState() {
    const a = atlasState(); if (!a) return null;
    if (!Array.isArray(a.hexRegions)) a.hexRegions = [];
    if (!a.hexNotes || typeof a.hexNotes !== 'object') a.hexNotes = {};
    return a;
}
export function atlasRegionsHere() { const a = atlasHexState(); const m = atlasCurrentMap(); return a && m ? a.hexRegions.filter(x => x.mapId === m.id) : []; }
export function atlasHexNote(h) { const a = atlasHexState(); const m = atlasCurrentMap(); return a && m ? a.hexNotes[`${m.id}|${atlasHexKey(h)}`] || null : null; }
export function atlasRegionsOf(h) { const k = atlasHexKey(h); return atlasRegionsHere().filter(rg => rg.hexes.includes(k)); }

// Hex layers in the map's SVG: painted regions, hexes with notes, the selected and hovered hex, a measure line.
export function atlasHexSvg(img) {
    const g = atlasHexGrid(); if (!g) return '';
    const a = atlasHexState(); const m = atlasCurrentMap();
    let s = '';
    if (a.show.areas !== false) atlasRegionsHere().forEach(rg => {
        const c = ATLAS_COLOURS[rg.color] || ATLAS_COLOURS.gold;
        s += `<g class="atlas-region" data-region="${atlasEsc(rg.id)}" style="fill: ${c}; stroke: ${c};">${rg.hexes.map(k => { const h = atlasHexFromKey(k); return `<polygon points="${atlasHexPoints(g, h.q, h.r)}"/>`; }).join('')}</g>`;
    });
    Object.keys(a.hexNotes).filter(k => k.startsWith(m.id + '|')).forEach(k => {
        const h = atlasHexFromKey(k.split('|')[1]);
        s += `<polygon class="atlas-hex-noted" points="${atlasHexPoints(g, h.q, h.r)}"/>`;
    });
    if (atlasMeasure.length) {
        atlasMeasure.forEach(h => { s += `<polygon class="atlas-hex-measure" points="${atlasHexPoints(g, h.q, h.r)}"/>`; });
        if (atlasMeasure.length === 2) { const A = atlasHexCenter(g, atlasMeasure[0].q, atlasMeasure[0].r), B = atlasHexCenter(g, atlasMeasure[1].q, atlasMeasure[1].r); s += `<line class="atlas-measure-line" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>`; }
    }
    if (atlasHex) s += `<polygon class="atlas-hex-selected" points="${atlasHexPoints(g, atlasHex.q, atlasHex.r)}"/>`;
    s += `<polygon class="atlas-hex-hover" id="atlas-hex-hover" points=""/>`;
    return s;
}
// Names of regions, at the middle of their hexes, on the marker layer.
export function atlasRegionLabels() {
    const g = atlasHexGrid(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id];
    if (!g || !img || atlasState().show.areas === false) return '';
    return atlasRegionsHere().filter(rg => rg.hexes.length && rg.name).map(rg => {
        let sx = 0, sy = 0; rg.hexes.forEach(k => { const h = atlasHexFromKey(k); const c = atlasHexCenter(g, h.q, h.r); sx += c.x; sy += c.y; });
        const n = rg.hexes.length;
        return `<div class="atlas-area-label" data-kind="region" data-id="${atlasEsc(rg.id)}" data-x="${sx / n / img.w}" data-y="${sy / n / img.h}" style="color: ${ATLAS_COLOURS[rg.color] || ATLAS_COLOURS.gold};">${atlasEsc(rg.name)}</div>`;
    }).join('');
}
export function atlasHoverHex(e, dragging = false) {
    const el = document.getElementById('atlas-hex-hover'); if (!el) return;
    const g = atlasHexGrid(); const v = atlasView();
    // Only once hexes are big enough to aim at.
    if (!g || !v || g.R * v.z < 6 || !(dragging || ['hex', 'paint', 'measure'].includes(atlasMode))) { el.setAttribute('points', ''); return; }
    const h = atlasHexOfEvent(e);
    el.setAttribute('points', h ? atlasHexPoints(g, h.q, h.r) : '');
}

// The card for a hex.
export function atlasShowHexPopup(h) {
    const box = document.getElementById('atlas-popup'); const view = document.getElementById('atlas-view'); const g = atlasHexGrid();
    if (!box || !view || !g || !h) return;
    atlasHex = h; atlasPopup = null;
    const note = atlasHexNote(h); const regions = atlasRegionsOf(h);
    const a = atlasState(); const m = atlasCurrentMap(); const img = atlasImages[m.id];
    // Distance from where the character (or the party) is, when that token is on this map.
    const from = '';
    box.innerHTML = `<div class="atlas-popup-head"><span class="eyebrow">${atlasHexName(h)} · ${g.miles}-mile hex</span>
            <button type="button" class="icon-btn" data-on-click="atlasHidePopup()" aria-label="Close">${getIcon('close', 12)}</button></div>
        ${note?.name ? `<strong class="atlas-popup-name">${atlasEsc(note.name)}</strong>` : ''}
        ${note?.note ? `<div class="atlas-popup-note">${atlasEsc(note.note)}</div>` : ''}
        ${regions.length ? `<div class="atlas-popup-note">Part of ${regions.map(rg => `<button type="button" class="link-btn" data-on-click="atlasEditRegion('${jsStr(atlasEsc(rg.id))}')" style="color: ${ATLAS_COLOURS[rg.color] || ATLAS_COLOURS.gold};">${atlasEsc(rg.name)}</button>`).join(', ')}</div>` : ''}
        ${atlasGazInHex(h).map(p => `<div class="atlas-popup-note">${getIcon('book', 12)} <button type="button" class="link-btn" data-on-click="atlasOpenGaz('${jsStr(atlasEsc(p.key))}')">${atlasEsc(p.name)}</button> <span class="sub-caption">in the gazetteer</span></div>`).join('')}
        ${from ? `<div class="sub-caption" style="margin: 0;">${from}</div>` : ''}
        <div class="atlas-popup-actions">
            <button type="button" class="btn btn-sm" data-on-click="atlasEditHex()">${getIcon('edit', 13)} ${note ? 'Edit' : 'Name / note'}</button>
            <button type="button" class="btn btn-sm" data-on-click="atlasPinOnHex()">+ Pin here</button>
        </div>`;
    box.hidden = false;
    const v = atlasView(); const c = atlasHexCenter(g, h.q, h.r);
    const sx = v.x + c.x * v.z, sy = v.y + (c.y + g.R) * v.z;
    const vr = view.getBoundingClientRect(); const w = 260;
    box.style.left = `${Math.max(8, Math.min(vr.width - w - 8, sx - w / 2))}px`;
    box.style.top = `${Math.max(8, Math.min(vr.height - 160, sy + 6))}px`;
    atlasDrawMarkers();
}
// Overland travel: 24 miles a day for a normal pace (Rules Cyclopedia, 120' movement).
export function atlasTravelDays(miles) {
    const mv = Number(String(document.getElementById('combat-movement')?.value || document.getElementById('speed-base')?.value || '').replace(/[^\d]/g, '')) || 120;
    const perDay = Math.max(6, Math.round(mv / 5));
    const days = miles / perDay;
    return `${days < 1 ? 'less than a day' : `${Math.round(days * 10) / 10} day${days === 1 ? '' : 's'}`} at ${perDay} miles a day`;
}
export async function atlasEditHex() {
    const h = atlasHex; const a = atlasHexState(); const m = atlasCurrentMap(); if (!h || !a || !m) return;
    const key = `${m.id}|${atlasHexKey(h)}`; const cur = a.hexNotes[key] || {};
    const res = await notesFormModal({ title: atlasHexName(h), canDelete: Boolean(a.hexNotes[key]), values: cur, okText: 'Save', fields: [
        { key: 'name', label: 'Name', wide: true, placeholder: 'e.g. The ruined watchtower' },
        { key: 'note', label: 'Note', type: 'textarea', rows: 4, wide: true, placeholder: 'What is here, who lives here, what happened here' },
    ] });
    if (!res) return;
    if (res === '__delete__' || (!res.name && !res.note)) delete a.hexNotes[key]; else a.hexNotes[key] = { name: res.name, note: res.note };
    atlasSave(); atlasShowHexPopup(h);
}
export function atlasMeasureFrom() { if (!atlasHex) return; atlasMeasure = [atlasHex]; atlasMode = 'measure'; atlasHidePopup(); atlasRerender(); }
export function atlasPinOnHex() {
    const g = atlasHexGrid(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; if (!atlasHex || !g || !img) return;
    const c = atlasHexCenter(g, atlasHex.q, atlasHex.r); const note = atlasHexNote(atlasHex);
    atlasHidePopup();
    atlasNewPin({ x: c.x / img.w, y: c.y / img.h }, note?.name || '');
}
export function atlasMeasureText() {
    const g = atlasHexGrid(); if (!g || atlasMeasure.length < 2) return '';
    const d = atlasHexDistance(atlasMeasure[0], atlasMeasure[1]);
    return `<strong>${d} hex${d === 1 ? '' : 'es'}</strong> · ${d * g.miles} miles · about ${atlasTravelDays(d * g.miles)}`;
}

// Regions: a name and colour for a set of hexes (a dominion, a forest claimed, a war front).
export async function atlasRegionForm(values, canDelete) {
    return notesFormModal({ title: canDelete ? 'Edit region' : 'New region', canDelete, values, okText: canDelete ? 'Save' : 'Create', fields: [
        { key: 'name', label: 'Name', wide: true, placeholder: 'e.g. Barony of Lazuria' },
        { key: 'color', label: 'Colour', type: 'select', options: Object.keys(ATLAS_COLOURS).map(c => ({ value: c, label: ATLAS_COLOUR_NAMES[c] })) },
        { key: 'note', label: 'Note', type: 'textarea', rows: 3, wide: true },
        { key: 'link', label: 'Linked to', type: 'select', options: atlasLinkOptions(values.link), wide: true },
    ] });
}
export async function atlasNewRegion(known = null) {
    const m = atlasCurrentMap(); const a = atlasHexState(); if (!m || !a) return null;
    const used = new Set(atlasRegionsHere().map(r => r.color));
    const colour = Object.keys(ATLAS_COLOURS).find(c => !used.has(c)) || 'gold';
    const res = await atlasRegionForm({ name: known?.name || '', color: known?.link === 'dominion' ? 'gold' : colour, note: '', link: known?.link || '' }, false);
    if (!res || res === '__delete__') return null;
    const rg = { id: atlasId('reg'), mapId: m.id, name: res.name || 'Region', color: res.color, note: res.note, link: res.link, hexes: [] };
    a.hexRegions.push(rg);
    atlasPaintRegion = rg.id; atlasMode = 'paint';
    atlasSave(); atlasRerender();
    return rg;
}
export async function atlasEditRegion(id) {
    const a = atlasHexState(); const rg = a?.hexRegions.find(x => x.id === id); if (!rg) return;
    const res = await atlasRegionForm({ ...rg }, true);
    if (!res) return;
    if (res === '__delete__') {
        if (!(await sheetConfirm(`Remove the region “${rg.name}” (${rg.hexes.length} hexes)?`, 'Remove'))) return;
        a.hexRegions = a.hexRegions.filter(x => x.id !== id);
        if (atlasPaintRegion === id) atlasPaintRegion = null;
    } else Object.assign(rg, { name: res.name || rg.name, color: res.color, note: res.note, link: res.link });
    atlasHidePopup(); atlasSave(); atlasRerender();
}
// Refresh just the region list (hex counts) after painting.
export function renderAtlasSide() { const el = document.getElementById('atlas-regions'); if (el) el.outerHTML = atlasRegionsSideHtml(); }
export function atlasSetPaintRegion(id) { atlasPaintRegion = id; atlasRefreshHint(); renderAtlasSide(); }
export function atlasPaintWith(id) { atlasPaintRegion = id; atlasMode = 'paint'; atlasHidePopup(); atlasRerender(); }
export function atlasFocusRegion(id) {
    const g = atlasHexGrid(); const rg = atlasHexState()?.hexRegions.find(x => x.id === id); const m = atlasCurrentMap(); const img = m && atlasImages[m.id];
    const view = document.getElementById('atlas-view'); const v = atlasView();
    if (!g || !rg || !rg.hexes.length || !img || !view || !v) return;
    const cs = rg.hexes.map(k => { const h = atlasHexFromKey(k); return atlasHexCenter(g, h.q, h.r); });
    const x0 = Math.min(...cs.map(c => c.x)) - g.R, x1 = Math.max(...cs.map(c => c.x)) + g.R, y0 = Math.min(...cs.map(c => c.y)) - g.R, y1 = Math.max(...cs.map(c => c.y)) + g.R;
    v.z = Math.min(3, Math.min(view.clientWidth / (x1 - x0), view.clientHeight / (y1 - y0)) * 0.85);
    v.x = view.clientWidth / 2 - (x0 + x1) / 2 * v.z; v.y = view.clientHeight / 2 - (y0 + y1) / 2 * v.z;
    atlasApplyView(); atlasSave();
}
// Paint (or, when the stroke starts on a hex already in the region, erase) one hex.
export function atlasPaintHex(h, erase) {
    const rg = atlasHexState()?.hexRegions.find(x => x.id === atlasPaintRegion); if (!rg || !h) return false;
    const k = atlasHexKey(h); const has = rg.hexes.includes(k);
    if (erase && has) rg.hexes = rg.hexes.filter(x => x !== k);
    else if (!erase && !has) {
        rg.hexes.push(k);
        // A hex belongs to one region at a time.
        atlasRegionsHere().forEach(o => { if (o !== rg && o.hexes.includes(k)) o.hexes = o.hexes.filter(x => x !== k); });
    } else return false;
    return true;
}
// The Dominion tab measures land in 24-mile hexes: nine 8-mile hexes each.
export function atlasDominionHexes(rg) {
    const g = atlasHexGrid(); if (!g || !rg) return 0;
    return Math.max(1, Math.round(rg.hexes.length * ATLAS_HEX_AREA(g.miles) / ATLAS_HEX_AREA(24)));
}
export function atlasSetDominionSize(id) {
    const rg = atlasHexState()?.hexRegions.find(x => x.id === id); if (!rg) return;
    const n = atlasDominionHexes(rg);
    if (typeof setDominionField === 'function') setDominionField('hexes', n);
    else if (currentCharacter.dominion) { currentCharacter.dominion.hexes = n; atlasSave(); }
    if (typeof sheetToast === 'function') sheetToast(`Dominion size set to ${n} hex${n === 1 ? '' : 'es'} of 24 miles (from ${rg.hexes.length} map hexes).`);
}
export function atlasRegionsSideHtml() {
    const g = atlasHexGrid(); if (!g) return '';
    const regions = atlasRegionsHere();
    return `<div class="atlas-side-block" id="atlas-regions">
        <div class="atlas-side-head"><span class="eyebrow eyebrow-strong">Regions (hexes)</span><button type="button" class="btn btn-sm" data-on-click="atlasNewRegion()">+ Region</button></div>
        ${regions.length ? '' : '<div class="ledger-note">Paint hexes to mark a dominion, a claimed forest, a war front…</div>'}
        ${regions.map(rg => `<div class="atlas-region-row${atlasPaintRegion === rg.id && atlasMode === 'paint' ? ' painting' : ''}">
            <button type="button" class="atlas-list-row" data-on-click="atlasFocusRegion('${jsStr(atlasEsc(rg.id))}')"><span class="atlas-swatch" style="background: ${ATLAS_COLOURS[rg.color] || ATLAS_COLOURS.gold};"></span><span>${atlasEsc(rg.name)}</span></button>
            <span class="sub-caption" title="${Math.round(rg.hexes.length * ATLAS_HEX_AREA(g.miles)).toLocaleString('en-US')} square miles">${rg.hexes.length} hex${rg.hexes.length === 1 ? '' : 'es'}</span>
            <button type="button" class="icon-btn" data-on-click="atlasPaintWith('${jsStr(atlasEsc(rg.id))}')" title="Paint hexes into it" aria-label="Paint ${atlasEsc(rg.name)}">${getIcon('edit', 13)}</button>
            <button type="button" class="icon-btn" data-on-click="atlasEditRegion('${jsStr(atlasEsc(rg.id))}')" title="Name, colour, note" aria-label="Edit ${atlasEsc(rg.name)}">${getIcon('info', 13)}</button>
            ${rg.link === 'dominion' && rg.hexes.length ? `<button type="button" class="link-btn atlas-dom-size" data-on-click="atlasSetDominionSize('${jsStr(atlasEsc(rg.id))}')" title="The Dominion tab counts 24-mile hexes">Use as dominion size: ${atlasDominionHexes(rg)} × 24-mile hex</button>` : ''}
        </div>`).join('')}
    </div>`;
}


// ---- Gazetteer: places and people described in the books ---------------------------------------
// Read-only entries kept beside the map (<map dir>/gazetteer/*.json, one file per region, read by
// the main process). The summaries are short and in our own words, with the book's pages. Each
// character keeps its own notes about them: atlas.gazNotes = { 'mapId|region|placeId': text }.
// Secrets from the DM's chapters stay hidden unless atlas.gazSecrets is on.
export let atlasGaz = {};             // mapId -> [region, ...] once read
export let atlasGazOpen = null;       // 'region|placeId' shown in the reading card
export let atlasGazQuery = '';
export const ATLAS_GAZ_KINDS = {
    principality: 'Principality', capital: 'Capital', castle: 'Seat of a ruler', town: 'Town', village: 'Village',
    fort: 'Fortress', camp: 'Army camp', barony: 'Barony', viscounty: 'Viscounty', county: 'County',
    marquisate: 'Marquisate', duchy: 'Duchy', archduchy: 'Archduchy', mountains: 'Mountains',
    republic: 'Nation', city: 'City', lake: 'Lake', plain: 'Plain', swamp: 'Swamp', ruins: 'Ruins',
    kingdom: 'Kingdom', forest: 'Forest', landmark: 'Landmark', clanhold: 'Clan seat', magic: 'Magic point',
    region: 'Region', keep: 'Stronghold', island: 'Island', desert: 'Desert', hills: 'Hills', river: 'River', sea: 'Sea', tribe: 'Tribe', estate: 'Estate', dominion: 'Dominion', monastery: 'Monastery', temple: 'Temple', mine: 'Mine', battlefield: 'Battlefield', lair: 'Lair', shire: 'Shire', clan: 'Clan', emirate: 'Emirate',
};
export const ATLAS_GAZ_AREAS = ['principality', 'mountains', 'republic', 'lake', 'plain', 'swamp', 'kingdom', 'forest', 'region', 'desert', 'hills', 'sea', 'shire', 'clan', 'tribe', 'river', 'emirate', 'island'];
export async function atlasLoadGaz(m) {
    if (!m || atlasGaz[m.id] !== undefined) return;
    if (!window.api || typeof window.api.getGazetteer !== 'function') { atlasGaz[m.id] = []; return; }
    try { atlasGaz[m.id] = (await window.api.getGazetteer(m.id)) || []; } catch (e) { console.error(e); atlasGaz[m.id] = []; }
}
export function atlasGazPlaces(m = atlasCurrentMap()) {
    const regions = (m && atlasGaz[m.id]) || [];
    const out = [];
    regions.forEach(rg => (rg.places || []).forEach(p => { if (p && p.id && Number.isFinite(p.x) && Number.isFinite(p.y)) out.push({ ...p, key: `${rg.id}|${p.id}`, region: rg }); }));
    return out;
}
export function atlasGazFind(key) { return atlasGazPlaces().find(p => p.key === key) || null; }
export function atlasGazNotes() { const a = atlasState(); if (!a) return {}; if (!a.gazNotes || typeof a.gazNotes !== 'object') a.gazNotes = {}; return a.gazNotes; }
export function atlasGazNote(key) { const m = atlasCurrentMap(); return (m && atlasGazNotes()[`${m.id}|${key}`]) || ''; }
// Where a place's marker stands: settlements in the middle of their hex, regions on their name.
export function atlasGazSpot(p) { return ATLAS_GAZ_AREAS.includes(p.kind) ? { x: p.x, y: p.y } : atlasSnap({ x: p.x, y: p.y }); }
export function atlasGazMarkersHtml() {
    const a = atlasState(); if (!a || a.show.gaz === false) return '';
    const m = atlasCurrentMap(); const yours = gazYoursIndex();
    return atlasGazPlaces().map(p => {
        const s = atlasGazSpot(p); const area = ATLAS_GAZ_AREAS.includes(p.kind);
        const mine = (m && yours.get(`${m.id}::${p.key}`)) || [];
        const cls = `atlas-gaz ${area ? 'is-area' : 'is-place'}${atlasGazNote(p.key) ? ' noted' : ''}${mine.length ? ' mine' : ''}${atlasGazOpen === p.key ? ' open' : ''}`;
        const tip = `${p.name} — ${ATLAS_GAZ_KINDS[p.kind] || 'Place'}${mine.length ? `\nYours here: ${mine.map(t => t.name).join(', ')}` : ''}${atlasGazNote(p.key) ? '\n(you have notes)' : ''}`;
        return `<div class="${cls}" data-kind="gaz" data-id="${atlasEsc(p.key)}" data-x="${s.x}" data-y="${s.y}" title="${atlasEsc(tip)}">${area ? getIcon('book', 16) : '<span class="atlas-gaz-ring"></span>'}</div>`;
    }).join('');
}
// Settlement rings only once hexes are big enough to tell apart; the region books always.
export function atlasGazZoomClass() {
    const box = document.getElementById('atlas-markers'); const g = atlasHexGrid(); const v = atlasView();
    if (!box) return;
    const r = g && v ? g.R * v.z : 99;
    box.classList.toggle('gaz-far', r < 6.5);
    // A ring about the size of the town's symbol, so it does not cover the names around it.
    box.style.setProperty('--gaz-ring', `${Math.round(Math.max(14, Math.min(34, r * 1.45)))}px`);
}
export function atlasGazSecretHtml(text) {
    return text && atlasState()?.gazSecrets ? `<div class="atlas-gaz-secret">${getIcon('eye', 12)} <span><b>Secret.</b> ${atlasEsc(text)}</span></div>` : '';
}
export function atlasGazCardHtml(p) {
    const a = atlasState();
    const secrets = (p.secret ? 1 : 0) + (p.later ? 1 : 0) + (p.people || []).filter(x => x.secret).length + (p.fan || []).filter(f => f.later).length;
    const kind = ATLAS_GAZ_KINDS[p.kind] || 'Place';
    return `<div class="atlas-gaz-head"><span class="eyebrow">${atlasEsc(kind)}${p.area ? ` · ${atlasEsc(p.area)}` : ''}</span>
            <button type="button" class="icon-btn" data-on-click="atlasCloseGaz()" aria-label="Close">${getIcon('close', 12)}</button></div>
        <h3 class="atlas-gaz-name">${atlasEsc(p.name)}</h3>
        <p class="atlas-gaz-summary">${atlasEsc(p.summary || '')}</p>
        ${atlasGazSecretHtml(p.secret)}
        ${p.later && atlasState()?.gazSecrets ? `<div class="atlas-gaz-secret atlas-gaz-later">${getIcon('hourglass', 12)} <span><b>Later.</b> ${atlasEsc(p.later)}</span></div>` : ''}
        ${p.facts?.length ? `<dl class="atlas-gaz-facts">${p.facts.map(f => `<dt>${atlasEsc(f[0])}</dt><dd>${atlasEsc(f[1])}</dd>`).join('')}</dl>` : ''}
        ${gazYoursHtml(p)}
        ${p.sites?.length ? `<div class="atlas-gaz-sec"><span class="eyebrow eyebrow-strong">${p.kind === 'capital' || p.kind === 'city' ? 'In the city' : p.kind === 'town' ? 'In the town' : 'Places'}</span>
            <ul class="atlas-gaz-sites">${p.sites.map(s => `<li><strong>${atlasEsc(s[0])}</strong> ${atlasEsc(s[1])}</li>`).join('')}</ul></div>` : ''}
        ${p.people?.length ? `<div class="atlas-gaz-sec"><span class="eyebrow eyebrow-strong">People</span>
            ${p.people.map((x, i) => `<div class="atlas-gaz-person"><div class="atlas-gaz-person-head"><strong>${atlasEsc(x.name)}</strong>${gazContactLinkHtml(x, p, i)}</div>${x.role ? `<div class="atlas-gaz-role">${atlasEsc(x.role)}</div>` : ''}
                <p>${atlasEsc(x.text || '')}</p>${atlasGazSecretHtml(x.secret)}</div>`).join('')}</div>` : ''}
        ${p.pages ? `<div class="atlas-gaz-src">${getIcon('book', 13)} ${atlasEsc(p.region.source || p.region.title || '')}, ${atlasEsc(p.pages)}</div>` : ''}
        ${p.fan?.length ? `<div class="atlas-gaz-sec atlas-gaz-fan"><span class="eyebrow eyebrow-strong">From the Vaults of Pandius</span><span class="atlas-gaz-fan-note">Fan material, not from the books; set around AC 1000.</span>
            ${p.fan.map(f => `<div class="atlas-gaz-fan-item"><p>${atlasEsc(f.text)}</p>${f.later && atlasState()?.gazSecrets ? `<div class="atlas-gaz-secret atlas-gaz-later">${getIcon('hourglass', 12)} <span><b>Later (fan timeline).</b> ${atlasEsc(f.later)}</span></div>` : ''}
                <div class="atlas-gaz-src">${getIcon('book', 13)} <a href="${atlasEsc(f.url)}" target="_blank" rel="noopener">${atlasEsc(f.title)}</a>${f.author ? `, by ${atlasEsc(f.author)}` : ''}</div></div>`).join('')}</div>` : ''}
        <div class="atlas-gaz-sec">
            <label class="eyebrow eyebrow-strong" for="atlas-gaz-notes">Your notes</label>
            <textarea id="atlas-gaz-notes" class="stat-input atlas-gaz-notes" rows="4" placeholder="What ${atlasEsc(currentCharacter?.name || 'your character')} knows, saw or heard here" data-on-input="atlasGazSetNote('${jsStr(atlasEsc(p.key))}', this.value)" data-on-change="renderAtlasGazSide()">${atlasEsc(atlasGazNote(p.key))}</textarea>
        </div>
        ${secrets ? `<label class="arc-check atlas-gaz-dm"><input type="checkbox" ${a?.gazSecrets ? 'checked' : ''} data-on-change="atlasGazSetSecrets(this.checked)"> Show DM secrets and later events (${secrets} here)</label>` : ''}`;
}
export function atlasOpenGaz(key, focus = false) {
    const p = atlasGazFind(key); const box = document.getElementById('atlas-gaz-card'); if (!p || !box) return;
    atlasHidePopup();
    atlasGazOpen = key;
    box.innerHTML = atlasGazCardHtml(p);
    box.hidden = false; box.scrollTop = 0;
    if (!focus) {
        // Keep the place in sight beside the card.
        const el = document.querySelector(`#atlas-markers [data-kind="gaz"][data-id="${CSS.escape(key)}"]`); const view = document.getElementById('atlas-view'); const v = atlasView();
        if (el && view && v) {
            const vr = view.getBoundingClientRect(), r = el.getBoundingClientRect();
            const free = vr.width - box.offsetWidth - 20;
            const cx = r.left + r.width / 2 - vr.left;
            if (cx > free - 30 && free > 150) { v.x -= cx - free / 2; atlasApplyView(); atlasSave(); }
        }
    } else {
        // Bring it into view to the left of the card, close enough to see the towns.
        const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; const view = document.getElementById('atlas-view'); const v = atlasView(); const g = atlasHexGrid();
        if (img && view && v) {
            if (g && g.R * v.z < 10) v.z = 10 / g.R;
            const s = atlasGazSpot(p); const free = Math.max(200, view.clientWidth - box.offsetWidth - 16);
            v.x = free / 2 - s.x * img.w * v.z; v.y = view.clientHeight / 2 - s.y * img.h * v.z;
            atlasApplyView(); atlasSave();
        }
    }
    atlasDrawMarkers();
}
export function atlasCloseGaz() {
    const box = document.getElementById('atlas-gaz-card'); if (box) { box.hidden = true; box.innerHTML = ''; }
    if (atlasGazOpen) { atlasGazOpen = null; atlasDrawMarkers(); }
}
export function atlasGazSetNote(key, text) {
    const m = atlasCurrentMap(); if (!m) return;
    const notes = atlasGazNotes(); const k = `${m.id}|${key}`;
    const had = Boolean(notes[k]);
    if (String(text).trim()) notes[k] = String(text); else delete notes[k];
    atlasSave();
    if (had !== Boolean(notes[k])) { atlasDrawMarkers(); renderAtlasGazSide(); }
}
export function atlasGazSetSecrets(on) {
    const a = atlasState(); if (!a) return;
    a.gazSecrets = Boolean(on); atlasSave();
    if (atlasGazOpen) { const box = document.getElementById('atlas-gaz-card'); const keep = box ? box.scrollTop : 0; atlasOpenGaz(atlasGazOpen); if (box) box.scrollTop = keep; }
}
// The side panel: find a place or a person; otherwise the places this character has notes on.
export function atlasGazMatches(q) {
    const s = q.trim().toLowerCase(); if (!s) return [];
    const out = [];
    atlasGazPlaces().forEach(p => {
        if (p.name.toLowerCase().includes(s) || (p.area || '').toLowerCase().includes(s)) out.push({ p, sub: ATLAS_GAZ_KINDS[p.kind] || '' });
        else {
            const who = (p.people || []).find(x => x.name.toLowerCase().includes(s) || (x.role || '').toLowerCase().includes(s));
            if (who) out.push({ p, sub: who.name });
        }
    });
    return out.slice(0, 40);
}
export function atlasGazResultsHtml() {
    const row = (p, sub) => `<button type="button" class="atlas-list-row atlas-gaz-row" data-on-click="atlasOpenGaz('${jsStr(atlasEsc(p.key))}', true)">${getIcon(ATLAS_GAZ_AREAS.includes(p.kind) ? 'book' : 'castle', 14)}<span>${atlasEsc(p.name)}${sub ? ` <small>${atlasEsc(sub)}</small>` : ''}</span></button>`;
    if (atlasGazQuery.trim()) {
        const found = atlasGazMatches(atlasGazQuery);
        return found.length ? found.map(f => row(f.p, f.sub)).join('') : '<div class="ledger-note">Nothing by that name.</div>';
    }
    const m = atlasCurrentMap(); const notes = atlasGazNotes();
    const noted = atlasGazPlaces().filter(p => m && notes[`${m.id}|${p.key}`]);
    return noted.length ? `<span class="eyebrow">Your notes</span>${noted.map(p => row(p, '')).join('')}`
        : '<div class="ledger-note">Ringed towns and castles have book entries: click one to read about it and keep your own notes.</div>';
}
export function atlasGazSideHtml() {
    const regions = (atlasCurrentMap() && atlasGaz[atlasCurrentMap().id]) || [];
    if (!regions.length) return '';
    return `<div class="atlas-side-block" id="atlas-gaz-side">
        <span class="eyebrow eyebrow-strong">Gazetteer</span>
        <input type="search" class="stat-input atlas-gaz-search" placeholder="Find a place or person" aria-label="Find a place or person in the gazetteer" value="${atlasEsc(atlasGazQuery)}" data-on-input="atlasGazSearch(this.value)">
        <div id="atlas-gaz-results">${atlasGazResultsHtml()}</div>
        <div class="sub-caption atlas-gaz-books">${regions.map(rg => atlasEsc(rg.title)).join(', ')}</div>
    </div>`;
}
export function atlasGazSearch(q) { atlasGazQuery = String(q || ''); const el = document.getElementById('atlas-gaz-results'); if (el) el.innerHTML = atlasGazResultsHtml(); }
export function renderAtlasGazSide() { const el = document.getElementById('atlas-gaz-results'); if (el) el.innerHTML = atlasGazResultsHtml(); }
// The book places standing in one hex (for the hex card).
export function atlasGazInHex(h) {
    const g = atlasHexGrid(); const m = atlasCurrentMap(); const img = m && atlasImages[m.id]; if (!g || !img || !h) return [];
    return atlasGazPlaces().filter(p => !ATLAS_GAZ_AREAS.includes(p.kind)).filter(p => { const k = atlasHexAt(g, p.x * img.w, p.y * img.h); return k && k.q === h.q && k.r === h.r; });
}

// ---- Gazetteer people: linked to the Notes tab's contacts and the Arcane tab ----------------------
export let atlasGazFocusNext = null;   // a place to open once the Map tab has drawn
export let atlasGazAllLoading = null;
// Every map's gazetteer, read once (the Notes and Arcane tabs need it before the map is opened).
export function atlasGazAll() {
    if (atlasGazAllLoading) return atlasGazAllLoading;
    atlasGazAllLoading = (async () => {
        if (!atlasAvailable()) return;
        if (atlasMaps === null) { try { atlasMaps = await window.api.listMaps(); } catch (e) { atlasMaps = []; } }
        for (const m of atlasMaps || []) await atlasLoadGaz(m);
        // The tabs that link to it can show their links now.
        if (!currentCharacter) return;
        if (typeof renderContacts === 'function') renderContacts();
        if (typeof renderArcana === 'function' && document.getElementById('tab-arcana')?.classList.contains('active-tab')) renderArcana();
    })();
    return atlasGazAllLoading;
}
// Names compared without titles, accents, nicknames or curly quotes: "Prince Étienne d'Ambreville" = "Etienne d’Ambreville".
export const GAZ_TITLES = new Set(['prince', 'princess', 'prinz', 'lady', 'lord', 'sir', 'sire', 'dame', 'don', 'dona', 'herr', 'frau', 'fraulein', 'signor', 'signora', 'signorina', 'meister', 'master', 'the', 'king', 'queen', 'count', 'countess', 'baron', 'baroness', 'duke', 'duchess', 'el', 'la', 'il']);
export function gazNameKey(name) {
    return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[“”"][^“”"]*[“”"]/g, ' ').replace(/[’‘`]/g, "'").replace(/\([^)]*\)/g, ' ')
        .replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(w => w && !GAZ_TITLES.has(w)).join(' ');
}
export const gazIsGroup = name => /,| and /.test(name);
// All the people in every gazetteer: [{ person, place, mapId }]
export function gazPeople() {
    const out = [];
    (atlasMaps || []).forEach(m => atlasGazPlaces(m).forEach(p => (p.people || []).forEach(x => { if (!gazIsGroup(x.name)) out.push({ person: x, place: p, mapId: m.id }); })));
    return out;
}
export function gazFindPerson(name) {
    const k = gazNameKey(name); if (!k || k.length < 3) return null;
    return gazPeople().find(e => gazNameKey(e.person.name) === k) || null;
}
export function gazContactFor(person) {
    const n = typeof notesState === 'function' ? notesState() : null; if (!n || gazIsGroup(person.name)) return null;
    const k = gazNameKey(person.name);
    return n.npcs.find(c => gazNameKey(c.name) === k) || null;
}
export function gazContactLinkHtml(person, place, i) {
    if (gazIsGroup(person.name) || typeof notesState !== 'function') return '';
    const c = gazContactFor(person);
    return c ? `<button type="button" class="link-btn atlas-gaz-contact on" data-on-click="openContactEditor('${jsStr(atlasEsc(c.id))}')" title="Open ${atlasEsc(c.name)} in your contacts (Notes tab)">${getIcon('portrait', 12)} In your contacts</button>`
        : `<button type="button" class="link-btn atlas-gaz-contact" data-on-click="gazAddContact('${jsStr(atlasEsc(place.key))}', ${i})" title="Add to your contacts on the Notes tab">+ Contacts</button>`;
}
export async function gazAddContact(key, i) {
    const p = atlasGazFind(key); const x = p && p.people && p.people[i];
    if (!x || typeof notesState !== 'function' || typeof newContact !== 'function') return;
    const n = notesState(); if (!n) return;
    if (gazContactFor(x)) return;
    const c = newContact({ name: x.name, role: x.role || '', location: p.name, notes: [x.text, `From the gazetteer: ${p.name}${p.pages ? ` (${p.region.source || ''}, ${p.pages})` : ''}.`].filter(Boolean).join('\n\n') });
    n.npcs.push(c);
    if (typeof notesSave === 'function') notesSave(); else atlasSave();
    if (typeof renderContacts === 'function') renderContacts();
    if (atlasGazOpen === key) { const box = document.getElementById('atlas-gaz-card'); const keep = box ? box.scrollTop : 0; atlasOpenGaz(key); if (box) box.scrollTop = keep; }
    if (typeof sheetToast === 'function') sheetToast(`${x.name} added to your contacts.`, { action: 'Open', onAction: () => openContactEditor(c.id) });
}
// Open a gazetteer place on the Map tab, from any tab.
export async function gazOpenPlace(mapId, key) {
    await atlasGazAll();
    const a = atlasState(); if (!a) return;
    if (typeof notesCloseForm === 'function') { try { notesCloseForm(); } catch (e) { /* none open */ } }
    if (mapId && a.mapId !== mapId) a.mapId = mapId;
    atlasGazFocusNext = key;
    if (document.getElementById('tab-map')?.classList.contains('active-tab')) renderAtlas(); else switchTab('tab-map');
}
export async function gazOpenPerson(name) {
    await atlasGazAll();
    const e = gazFindPerson(name);
    if (e) gazOpenPlace(e.mapId, e.place.key);
    else if (typeof sheetToast === 'function') sheetToast(`${name} is not in the gazetteer.`);
}
// A name as a link to its gazetteer entry (Arcane and Notes tabs). Plain text when unknown.
export function gazPersonLinkHtml(name, label = name) {
    if (!name) return '';
    return `<button type="button" class="link-btn gaz-person-link" data-gaz-name="${escapeHtml(String(name))}" data-on-click="gazOpenPerson(this.dataset.gazName)" title="Read about ${escapeHtml(name)} in the gazetteer (Map tab)">${getIcon('book', 12)} ${escapeHtml(label)}</button>`;
}
// The High Masters of the secret crafts and the Grand Master of the School (GAZ3, AC 1000).
export const GAZ_HIGH_MASTERS = {
    alchemy: 'Dame Geneviève de Sephora', dracology: 'Prince Jaggar von Drachenfels', illusionism: 'Prince Jherek Virayana IV',
    necromancy: 'Prince Morphail Gorevitch-Woszlany', cryptomancy: 'Princess Carlotina Erewan', witchcraft: 'Princess Carnelia de Fedorias y Belcadiz',
    elementalism: { Air: 'Prince Volospin Aendyr', Earth: 'Prince Innocenti di Malapietra', Fire: 'Prince Vanserie Vlaardoen XI', Water: 'Lord Harald of Haaskinz' },
};
export const GAZ_GRAND_MASTER = 'Prince Etienne d’Ambreville';
export function gazHighMasterHtml(order, detail) {
    const hm = GAZ_HIGH_MASTERS[order]; if (!hm) return '';
    if (typeof hm === 'string') return `<div class="gaz-arcana-line"><span class="eyebrow">High Master</span> ${gazPersonLinkHtml(hm)}</div>`;
    const list = detail && hm[detail] ? [[detail, hm[detail]]] : Object.entries(hm);
    return `<div class="gaz-arcana-line"><span class="eyebrow">High Master${list.length > 1 ? 's' : ''}</span> ${list.map(([el, n]) => `${gazPersonLinkHtml(n)}${list.length > 1 ? ` <span class="sub-caption">(${el})</span>` : ''}`).join(' ')}</div>`;
}
// A typed name (master, mentor) that matches someone in the gazetteer gets a link beside it.
export function gazMaybeLinkHtml(name) {
    const e = name && gazFindPerson(name);
    return e ? `<div class="gaz-arcana-line">${gazPersonLinkHtml(e.person.name, `${e.person.name} in the gazetteer`)}</div>` : '';
}
// The gazetteer entry of a contact (for the contact editor).
export function gazContactHtml(c) {
    const e = c && gazFindPerson(c.name);
    return e ? `<div class="gaz-contact-ref">${getIcon('book', 13)} In the gazetteer: <button type="button" class="link-btn" data-on-click="gazOpenPlace('${jsStr(e.mapId)}', '${jsStr(e.place.key)}')">${escapeHtml(e.place.name)}</button> <span class="sub-caption">${escapeHtml(e.person.role || '')}</span></div>` : '';
}
document.addEventListener('DOMContentLoaded', () => setTimeout(() => { atlasGazAll(); }, 1200));

// ---- Your things in gazetteer places --------------------------------------------------------------
// A home in Glantri City, a contact who lives at Château Sylaire, a faction based at the Great School:
// they stand at the book's place instead of needing their own marker. Found by name (contacts who are
// people in the gazetteer, a home's or contact's "where", a faction named like a place or a site in it),
// or set by hand: atlas.gazLinks = { 'holding:ID': 'mapId::region|place' | '-' (not in any) }.
export function gazLinkState() { const a = atlasState(); if (!a) return {}; if (!a.gazLinks || typeof a.gazLinks !== 'object') a.gazLinks = {}; return a.gazLinks; }
export function gazAllPlaces() { const out = []; (atlasMaps || []).forEach(m => atlasGazPlaces(m).forEach(p => out.push({ p, mapId: m.id }))); return out; }
export function gazPlaceAliases(p) {
    const n = String(p.name || '');
    return [n, n.replace(/^(Principality|Principauté|Republic|Kingdom|Barony|County|Duchy) of (the )?/i, ''), n.replace(/^(Castle|Château|Chateau|Fort|Forteresse|Tower of) /i, '')].map(gazNameKey).filter(Boolean);
}
export function gazPlaceByName(name) {
    const k = gazNameKey(String(name || '').replace(/^(the )?(house|clan) of /i, '').replace(/^(house|clan) /i, ''));
    if (!k || k.length < 3) return null;
    const all = gazAllPlaces();
    return all.find(e => gazPlaceAliases(e.p).includes(k))
        || all.find(e => (e.p.sites || []).some(s => gazNameKey(s[0]) === k)) || null;
}
export function gazAutoPlace(link) {
    const ch = currentCharacter || /** @type {Character} */ ({}); const [kind, id] = String(link).split(':');
    const notes = ch.campaignNotes || {};
    if (kind === 'npc') {
        const n = (notes.npcs || []).find(x => x && x.id === id); if (!n) return null;
        const who = gazFindPerson(n.name);
        if (who) return { mapId: who.mapId, key: who.place.key, why: 'person' };
        const at = n.location && gazPlaceByName(n.location);
        return at ? { mapId: at.mapId, key: at.p.key, why: 'where' } : null;
    }
    if (kind === 'holding') {
        const h = (ch.holdings || []).find(x => x && x.id === id); const at = h && h.location && gazPlaceByName(h.location);
        return at ? { mapId: at.mapId, key: at.p.key, why: 'where' } : null;
    }
    if (kind === 'faction') {
        const f = (notes.factions || []).find(x => x && x.id === id); const at = f && gazPlaceByName(f.name);
        return at ? { mapId: at.mapId, key: at.p.key, why: 'name' } : null;
    }
    return null;
}
// Where a known thing stands in the gazetteer: { mapId, key, manual } or null.
export function gazPlaceOf(link) {
    const set = gazLinkState()[link];
    if (set === '-') return null;
    if (set) { const [mapId, key] = set.split('::'); return { mapId, key, manual: true }; }
    return gazAutoPlace(link);
}
// mapId::key -> [known thing], for the markers and cards.
export function gazYoursIndex() {
    const idx = new Map();
    atlasKnownThings().forEach(t => { const at = gazPlaceOf(t.link); if (at) { const k = `${at.mapId}::${at.key}`; if (!idx.has(k)) idx.set(k, []); idx.get(k).push({ ...t, at }); } });
    return idx;
}
export function gazYoursAt(mapId, key) { return gazYoursIndex().get(`${mapId}::${key}`) || []; }
export const GAZ_GROUP_ICON = { Holdings: 'vault', Dominion: 'crown', People: 'figure', Factions: 'flag' };
export function gazYoursHtml(p) {
    const m = atlasCurrentMap(); if (!m) return '';
    const shownPeople = new Set((p.people || []).map(x => gazNameKey(x.name)));
    const list = gazYoursAt(m.id, p.key).filter(t => !(t.link.startsWith('npc:') && shownPeople.has(gazNameKey(t.name))));
    if (!list.length) return '';
    return `<div class="atlas-gaz-sec atlas-gaz-yours"><span class="eyebrow eyebrow-strong">Yours here</span>
        ${list.map(t => `<div class="atlas-gaz-your">${getIcon(GAZ_GROUP_ICON[t.group] || 'pin', 13)}
            <button type="button" class="link-btn" data-on-click="atlasOpenLink('${jsStr(atlasEsc(t.link))}')" title="Open it on its own tab">${atlasEsc(t.name)}</button>
            <span class="sub-caption">${atlasEsc(t.group === 'People' ? 'contact' : t.group === 'Factions' ? 'faction' : 'holding')}</span>
            <button type="button" class="link-btn atlas-gaz-unlink" data-on-click="gazUnlink('${jsStr(atlasEsc(t.link))}')" title="It is not here">not here</button></div>`).join('')}</div>`;
}
export function gazUnlink(link) { gazLinkState()[link] = '-'; atlasSave(); atlasRerender(); }
export async function gazPickPlace(link) {
    await atlasGazAll();
    const thing = atlasKnownThings().find(t => t.link === link); if (!thing) return;
    const all = gazAllPlaces();
    const cur = gazPlaceOf(link); const curName = cur ? (all.find(e => e.mapId === cur.mapId && e.p.key === cur.key)?.p.name || '') : '';
    const res = await notesFormModal({ title: `Where is ${thing.name}?`, okText: 'Save', values: { place: curName },
        fields: [{ key: 'place', label: 'Town, castle or region in the gazetteer', wide: true, placeholder: 'e.g. Glantri City', list: [...new Set(all.map(e => e.p.name))].sort() }],
        extraHtml: '<p class="sub-caption" style="margin: 6px 0 0;">It will stand there on the map and be listed in that place’s card. Leave empty if it is in none of them.</p>' });
    if (!res) return;
    const name = String(res.place || '').trim();
    if (!name) { gazLinkState()[link] = '-'; atlasSave(); atlasRerender(); return; }
    const hit = all.find(e => e.p.name.toLowerCase() === name.toLowerCase()) || gazPlaceByName(name);
    if (!hit) { if (typeof sheetAlert === 'function') sheetAlert(`“${name}” is not in the gazetteer. Choose a name from the list, or place it on the map yourself.`); return; }
    gazLinkState()[link] = `${hit.mapId}::${hit.p.key}`; atlasSave();
    if (hit.mapId !== atlasCurrentMap()?.id) { atlasRerender(); return; }
    atlasGazFocusNext = hit.p.key; atlasRerender();
}
// Rows for the side list: your things standing in gazetteer places of this map.
export function gazYoursSideRows(mapId) {
    const rows = [];
    gazYoursIndex().forEach((list, k) => {
        const [mid, key] = k.split('::'); if (mid !== mapId) return;
        const p = atlasGazFind(key); if (!p) return;
        list.forEach(t => rows.push(`<button type="button" class="atlas-list-row atlas-gaz-row" data-on-click="atlasOpenGaz('${jsStr(atlasEsc(key))}', true)">${getIcon(GAZ_GROUP_ICON[t.group] || 'pin', 14)}<span>${atlasEsc(t.name)} <small>in ${atlasEsc(p.name)}</small></span></button>`));
    });
    return rows.join('');
}

// The folder the map pictures are kept in, opened in Explorer.
export function openMapsFolder() {
    if (window.api && window.api.openMapsFolder) window.api.openMapsFolder();
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    atlasTokenKind, atlasPinFace, atlasTokenFace, atlasAvailable, atlasState, atlasSave, atlasId,
    atlasCurrentMap, atlasKnownThings, atlasLinkName, atlasLinkOptions, atlasOpenLink, atlasPlacedLinks,
    renderAtlas, atlasEmptyHtml, atlasHtml, atlasHintText, atlasInitials, atlasView, atlasApplyView,
    atlasPlaceMarker, atlasPlaceMarkers, atlasTilesSoon, atlasUpdateTiles, atlasFit, atlasZoomAt,
    atlasZoomBy, atlasPoint, atlasFocus, atlasDrawMarkers, atlasFind, atlasShowPopup, atlasHidePopup,
    atlasWire, atlasMapClick, atlasRefreshHint, atlasRerender, atlasSetMode, atlasCancel,
    atlasUndoPoint, atlasPlaceKnown, atlasStartRedraw, atlasFinishArea, atlasNewPin, atlasNewToken,
    atlasForm, atlasEdit, atlasToggleShow, atlasShowMap, atlasGoBack, atlasAddMap, atlasRenameMap,
    atlasRemoveMap, atlasHexGrid, atlasHexCenter, atlasHexAt, atlasHexPoints, atlasHexDistance,
    atlasSnap, atlasHexOfEvent, atlasHexState, atlasRegionsHere, atlasHexNote, atlasRegionsOf,
    atlasHexSvg, atlasRegionLabels, atlasHoverHex, atlasShowHexPopup, atlasTravelDays, atlasEditHex,
    atlasMeasureFrom, atlasPinOnHex, atlasMeasureText, atlasRegionForm, atlasNewRegion, atlasEditRegion,
    renderAtlasSide, atlasSetPaintRegion, atlasPaintWith, atlasFocusRegion, atlasPaintHex,
    atlasDominionHexes, atlasSetDominionSize, atlasRegionsSideHtml, atlasLoadGaz, atlasGazPlaces,
    atlasGazFind, atlasGazNotes, atlasGazNote, atlasGazSpot, atlasGazMarkersHtml, atlasGazZoomClass,
    atlasGazSecretHtml, atlasGazCardHtml, atlasOpenGaz, atlasCloseGaz, atlasGazSetNote,
    atlasGazSetSecrets, atlasGazMatches, atlasGazResultsHtml, atlasGazSideHtml, atlasGazSearch,
    renderAtlasGazSide, atlasGazInHex, atlasGazAll, gazNameKey, gazPeople, gazFindPerson, gazContactFor,
    gazContactLinkHtml, gazAddContact, gazOpenPlace, gazOpenPerson, gazPersonLinkHtml,
    gazHighMasterHtml, gazMaybeLinkHtml, gazContactHtml, gazLinkState, gazAllPlaces, gazPlaceAliases,
    gazPlaceByName, gazAutoPlace, gazPlaceOf, gazYoursIndex, gazYoursAt, gazYoursHtml, gazUnlink,
    gazPickPlace, gazYoursSideRows, openMapsFolder
});
