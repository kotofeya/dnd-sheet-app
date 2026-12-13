// The shared catalogue stores finished items and, where available, editable Forge drafts.
import { registerActions } from './actions.js';
import { escapeHtml, jsStr, sheetAlert, sheetConfirm } from './state.js';
import { notesFormModal } from './notes.js';
import { afterEquipChange } from './paperdoll.js';
import { EFFECT_STATS } from './effect-rules.js';
import {
    addCatalogueItemToInventory, catPlace, catRow, catSearch, catalogueState, catalogueToast,
    fmtCost, fmtWeight, newItemId, openTemplateForge, openSavedForge, renderCatalogueBody, setCatalogueTab, setUpForgeCopy
} from './catalogue.js';

let designs = [];
let loadState = '';
let request = 0;
const copyDesign = value => JSON.parse(JSON.stringify(value));

export function designTemplate(original) {
    const item = copyDesign(original);
    for (const key of ['id','uid','forgeKey','gearKey','lastGearSlot','story','pinned','duKey','location','forTrade','__gone','remaining']) delete item[key];
    item.magic = true;
    if (item.category !== 'ammo') item.qty = 1;
    const powers = Array.isArray(item.powers) ? item.powers : [];
    for (const p of powers) delete p.remaining;
    const charged = powers.filter(p => p.kind === 'charges');
    if (item.pool) item.charges = item.pool.max;
    else if (charged.length === 1 && charged[0].charges) item.charges = charged[0].charges;
    if (item.artifact) {
        delete item.artifact.id;
        for (const power of item.artifact.powers || []) if (power.cost) power.cost.used = 0;
        if (item.artifact.pool?.max != null) item.artifact.pool.current = item.artifact.pool.max;
    }
    return item;
}

export async function loadDesigns() {
    const token = ++request;
    designs = [];
    loadState = 'Loading designs…';
    try {
        const result = await window.api.getDesigns();
        if (token !== request) return;
        designs = result;
        loadState = '';
    } catch (err) {
        if (token !== request) return;
        loadState = 'Could not load My items. ' + err.message;
    }
    if (catalogueState.tab === 'custom') renderCatalogueBody();
}

async function writeDesign(action, design) {
    try {
        const result = await window.api.changeDesign({ action, design });
        ++request;
        designs = result;
        loadState = '';
        if (catalogueState.tab === 'custom') renderCatalogueBody();
        return true;
    } catch (err) {
        await sheetAlert('Could not save the catalogue change. ' + err.message);
        return false;
    }
}

export async function saveDesign(item, draft = null, previous = null) {
    const template = designTemplate(item);
    const savedDraft = draft && copyDesign(draft);
    const chargeField = !draft && template.charges != null && !(template.powers || []).some(p => p.kind === 'charges');
    const res = await notesFormModal({
        title: previous ? 'Update design' : 'Save to My items',
        values: { name: template.name, tags: previous?.tags || '', charges: template.charges },
        fields: [
            { key: 'name', label: 'Item name', wide: true },
            { key: 'tags', label: 'Tags', placeholder: 'e.g. Glantri, family relic, rare', wide: true },
            ...(chargeField ? [{ key: 'charges', label: 'Starting charges per copy', wide: true }] : [])
        ],
        extraHtml: '<p class="sub-caption">Shared with every character in this data folder. Existing inventory copies stay unchanged.</p>',
        okText: previous ? 'Update design' : 'Save design'
    });
    if (!res || res === '__delete__') return;
    if (!res.name) return sheetAlert('Enter an item name to save this design.');
    if (chargeField) {
        if (!/^\d+$/.test(res.charges) || !Number.isSafeInteger(Number(res.charges))) return sheetAlert('Enter a whole number of charges.');
        template.charges = Number(res.charges);
    }
    template.name = res.name;
    if (savedDraft) savedDraft.name = res.name;
    const design = { ...previous, item: template, draft: savedDraft, tags: res.tags, favourite: previous?.favourite || false };
    if (await writeDesign(previous ? 'update' : 'create', design)) {
        catalogueToast(`${template.name} saved to My items`);
        if (previous && catalogueState.tab === 'forge') setCatalogueTab('custom');
    }
}

export function saveInventoryDesign(index) {
    const item = currentCharacter?.inventory?.[index];
    if (item) return saveDesign(item);
}

export async function designAction(id, action) {
    const d = designs.find(x => x.id === id);
    if (!d) return;
    if (action === 'add' || action === 'setup') {
        const item = copyDesign(d.item);
        if (item.artifact) item.artifact.id = newItemId();
        const index = addCatalogueItemToInventory(item, { place: catPlace(), separate: true });
        if (index >= 0 && item.activeWhileCarried) afterEquipChange();
        if (action === 'setup') setUpForgeCopy(index, d.draft?.type);
    } else if (action === 'template') {
        if (d.draft) openSavedForge({ ...copyDesign(d), id: null });
        else openTemplateForge(d.item);
    } else if (action === 'forge' && d.draft) {
        openSavedForge(copyDesign(d));
    } else if (action === 'rename') {
        await saveDesign(d.item, d.draft, d);
    } else if (action === 'star') {
        await writeDesign('update', { ...d, favourite: !d.favourite });
    } else if (action === 'delete' && await sheetConfirm(`Delete “${d.item.name}” from My items? Existing copies on characters will be kept.`, 'Delete design')) {
        await writeDesign('delete', d);
    }
}

function designKind(item) {
    if (item.isArmor) return 'Armour';
    if (item.isShield) return 'Shield';
    if (item.category === 'weapon') return 'Weapon';
    if (item.category === 'ammo') return 'Missiles';
    return item.group || 'Other';
}

function designEffects(item) {
    const effects = (item.sheetEffects || []).flatMap(e => e.mods.map(m => {
        const value = ['immunity','note'].includes(m.stat) ? '' : m.mode === 'set' ? 'set to ' + m.value : (m.value > 0 ? '+' : '') + m.value;
        return [e.name, EFFECT_STATS[m.stat], value, m.detail, e.condition].filter(Boolean).join(' · ');
    }));
    for (const m of item.abilityMods || []) effects.push([EFFECT_STATS[m.ability], m.mode === 'set' ? 'set to' : 'adjust by', m.value].join(' '));
    if (item.acBonus) effects.push('AC bonus ' + item.acBonus);
    if (item.saveBonus) effects.push('Save bonus ' + item.saveBonus);
    return effects;
}

export function renderDesigns() {
    if (loadState) return `<p class="ledger-note">${escapeHtml(loadState)}</p>`;
    if (!designs.length) return `<div class="ledger-note">Save a design in the Magic forge or use “Save to My items” in a magic item's inventory menu. Your designs will appear here for all characters.</div>
        <button type="button" class="btn btn-sm btn-accent" data-on-click="openForgeProject()">Open Magic forge</button>`;
    const sorted = designs.slice().sort((a,b) => Number(b.favourite) - Number(a.favourite) || a.item.name.localeCompare(b.item.name));
    const matches = catSearch(sorted, d => [d.item.name, designKind(d.item), d.tags, d.item.desc, ...designEffects(d.item),
        ...(d.item.powers || []).map(p => p.name)], d => d.item.name);
    const head = `<p class="sub-caption">${matches.length} of ${designs.length} designs · Shared across characters. Select a name for details and editing.</p>`;
    return head + matches.map(d => {
        const item = d.item;
        const button = (action, label) => `<button type="button" class="btn btn-sm" data-on-click="designAction('${jsStr(d.id)}', '${jsStr(action)}')">${label}</button>`;
        const facts = [designKind(item), item.qty > 1 && '×' + item.qty, fmtWeight(item.weight), item.charges != null && item.charges + ' charges', item.cost && fmtCost(item.cost)].filter(Boolean);
        const details = [item.desc, ...designEffects(item), item.enchantCost != null && 'Creation cost ' + fmtCost(item.enchantCost)].filter(Boolean);
        return catRow({
            id: d.id, name: (d.favourite ? '★ ' : '') + item.name,
            meta: escapeHtml(facts.join(' · ')), tagHtml: d.tags ? `<span class="sub-caption">${escapeHtml(d.tags)}</span>` : '',
            actions: button('add', 'Add copy'),
            desc: details.map(t => `<div>${escapeHtml(t)}</div>`).join('') +
                `<div class="arc-actions">${item.container ? '' : button('setup','Add &amp; set up')}${button('template','Use as template')}${d.draft ? button('forge','Edit in Forge') : ''}${button('rename','Name &amp; tags')}${button('star',d.favourite ? 'Unfavourite' : 'Favourite')}${button('delete','Delete design')}</div>`
        });
    }).join('');
}

registerActions({ saveInventoryDesign, designAction });
