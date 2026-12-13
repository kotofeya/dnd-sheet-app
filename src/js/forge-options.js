import { warriorResearchAllowed } from './warrior-rules.js';
// Optional properties on Forge drafts, including the use of a shared charge pool.
import { registerActions } from './actions.js';
import { debouncedSave, escapeHtml, jsStr, sheetAlert, sheetToast } from './state.js';
import { forgeState, renderCatalogueBody, newItemId } from './catalogue.js';
import { syncInventoryUI } from './inventory.js';
import { syncPaperdollUI } from './paperdoll.js';
import { notesFormModal } from './notes.js';
import { blankArtifact } from './artifacts.js';
import { wornSlotChoices } from './inventory-rules.js';
import { addResearchProject } from './arcana-research.js';
import { isArcaneCharacter, arcaneLevel, isArcaneWarrior } from './arcana-rules.js';

const whole = n => Math.max(0, Math.trunc(Number(n) || 0));
export const poolSize = f => Math.max(1, whole(f.options?.maximum ?? 30));
export const hasPool = f => f.powers.some(p => p.use === 'shared') || f.options?.pool;
const headings = ['material','appearance','activation','requirements','curse','remedy','mind','movement','shape','rechargeNote','component','maker'];
const labels = ['Material','Appearance','Activation / command word','Who can use it','Curse & progression','Breaking the curse','Personality & purpose','Special movement','Transformation','Recharge condition','Rare components','Commissioned from'];

export function forgeOption(key, value) {
    const f = forgeState;
    if (!f) return;
    const o = f.options ||= {};
    o[key] = value;
    if (key === 'container' && value && !f.name && !f.object) f.object = 'Magical container';
    if (['artifact','container','spellCapacity','stored'].includes(key) && value && f.powers.length === 1 && !f.powers[0].name && !f.powers[0].text) f.powers = [];
    if (key === 'maximum') {
        o.maximum = poolSize(f);
        f.powers.forEach(p => { if (p.use === 'shared') p.capacity = o.maximum; });
    }
    if (key === 'pool' && !value) f.powers.forEach(p => { if (p.use === 'shared') p.use = 'charges'; });
    renderCatalogueBody();
}

export function forgeFields(f, section) {
    const o = f.options || {};
    const input = (key, label, placeholder = '', type = 'text', fallback = '') => `<label class="arc-field"><span class="eyebrow">${label}</span><input class="stat-input arc-input" type="${type}" ${type === 'number' ? 'min="0"' : ''} placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(o[key] ?? fallback)}" data-on-change="forgeOption('${jsStr(key)}', this.value)"></label>`;
    const num = (key, label, fallback = /** @type {any} */ ('')) => input(key, label, '', 'number', fallback);
    const check = (key, label, checked = o[key]) => `<label class="arc-check"><input type="checkbox" ${checked ? 'checked' : ''} data-on-change="forgeOption('${jsStr(key)}', this.checked)"> ${label}</label>`;
    const select = (key, label, opts) => `<label class="arc-field"><span class="eyebrow">${label}</span><select class="stat-input arc-input" data-on-change="forgeOption('${jsStr(key)}', this.value)">${opts.map(([v,l]) => `<option value="${escapeHtml(v)}" ${o[key] === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label>`;
    const panel = (title, content, open = false) => `<details class="arc-rules" ${open ? 'open' : ''}><summary>${title}</summary><div class="arc-fields">${content}</div></details>`;
    const misc = f.kind === 'item' && !['potion','scroll'].includes(f.type);
    if (section === 'base') return panel('Material, appearance & equipment', input('material','Material','Silver, oak…') + input('appearance','Appearance') +
        select('gearSet','Equipment set',[['','None'], ...(currentCharacter?.gearSets || []).map(set => [set.name,set.name])]) +
        (misc ? select('slot','Equipment slot',[['','Default'], ...wornSlotChoices(), ['ring','Ring'],['carried','Works while carried']]) : ''));
    if (section === 'creation') return panel('6. Creation & commissioning',
        input('component','Rare components') + num('materials','Additional materials (gp)') + input('maker','Commissioned from') +
        num('makerLevel','Hired caster level') + num('days','Days override') + num('price','Total gp override') +
        '<p class="sub-caption">Labour uses 500 gp per caster level per 28 days, prorated. A total override includes materials and labour. Record commissioned items directly when received.</p>');
    const pool = hasPool(f);
    const charges = panel('4. Charges & usage', (misc || f.kind !== 'item' ? check('pool','Shared pool',pool) : '') +
        (pool ? num('maximum','Maximum charges',30) + num('current','Starting charges',poolSize(f)) +
            select('recovery','Recharge',[['manual','Manual'],['day','Each morning'],['none','Never']]) +
            (o.recovery === 'none' ? '' : num('restore','Charges restored',1) + input('rechargeNote','Recharge condition','e.g. under a full moon')) +
            '<p class="sub-caption">Select Shared pool on each power that draws from it. Each power is priced using the full capacity unless you enter a DM cost. Special conditions are tracked manually.</p>'
            : '<span class="sub-caption">Individual charges and limited uses are set on each power.</span>'), Boolean(pool));
    return charges + panel('5. Special properties', input('activation','Activation / command word') +
        input('requirements','Requirements','Class, race, alignment, ability…') +
        input('curse','Curse & progression') + input('remedy','Breaking the curse') +
        input('movement','Special movement','Flight, swimming, teleport…') + input('shape','Transformation') +
        input('stored','Stored spells','One spell per line or comma separated') + num('spellCapacity','Spell storage slots') +
        (f.intelligent ? '' : check('sentient','Sentient') + (o.sentient ? num('int','Intelligence',10) + num('ego','Ego',5) + input('alignment','Alignment') + input('speech','Communication') + input('mind','Personality & purpose') : '')) +
        check('artifact','Artifact') + (o.artifact ? '<span class="sub-caption">Open the artifact editor after adding to configure its powers, handicaps and costs.</span>' : '') +
        (misc ? check('container','Magical container') + (o.container ? num('capacity','Capacity (cn)',10000) + num('fullWeight','Weight when full (cn)',600) + '<span class="sub-caption">Added under Bags of Holding. Base weight is the empty weight.</span>' : '') : ''));
}

export function creationQuote(f, base) {
    const o = f.options || {};
    const materials = whole(o.materials);
    const days = whole(o.days) || 7 + Math.ceil((o.price != null && o.price !== '' ? whole(o.price) : base + materials) / 1000);
    const labour = Math.ceil(whole(o.makerLevel) * 500 * days / 28);
    const cost = o.price != null && o.price !== '' ? whole(o.price) : base + materials + labour;
    return { days, labour, materials, cost };
}

export function finishForgeItem(f, built) {
    if (!built) return null;
    const o = f.options || {};
    const source = f.original ? JSON.parse(JSON.stringify(f.original)) : {};
    const item = { ...source, ...built };
    if (o.gearSet != null) item.gearSet = o.gearSet;
    if (source.sheetEffects && !built.sheetEffects) delete item.sheetEffects;
    if (source.group === 'tech') {
        item.group = source.group;
        item.category = source.category;
        if (source.weaponId) item.weaponId = source.weaponId;
    }
    if (source.catalogId) item.catalogId = source.catalogId;
    if (source.source) item.source = source.source;
    if (source.powers?.length) {
        item.powers = [...source.powers, ...(built.powers || [])];
        const old = source.powers.filter(p => p.kind === 'charges');
        const charged = item.powers.filter(p => p.kind === 'charges');
        // A lone power uses the item's counter until it gains a second counter.
        if (old.length === 1 && !source.pool) old[0].remaining = source.charges ?? old[0].charges;
        if (!hasPool(f) && !source.pool && charged.length > 1) delete item.charges;
        else if (!hasPool(f) && !source.pool && charged.length === 1)
            item.charges = charged[0].remaining ?? charged[0].charges;
    }
    if (source.slot && !built.slot && f.kind === 'item') item.slot = source.slot;
    if (o.slot && f.kind === 'item' && !['potion','scroll'].includes(f.type)) {
        item.activeWhileCarried = o.slot === 'carried';
        if (item.activeWhileCarried) delete item.slot;
        else item.slot = o.slot;
    }
    const notes = headings.map((k,i) => o[k] ? labels[i] + ': ' + o[k] : '').filter(Boolean);
    item.desc = [built.desc, ...notes].filter(Boolean).join(' ');
    if (o.curse || (source.isCursed && f.kind !== 'item')) item.isCursed = true;
    if (o.sentient && !f.intelligent) item.intelligence = { int: whole(o.int ?? 10), ego: whole(o.ego ?? 5), alignment: o.alignment || 'Neutral', communication: o.speech || 'empathy', purpose: o.mind || '' };
    if (o.spellCapacity || o.stored) {
        const spells = String(o.stored || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
        item.spellStorage = { max: Math.max(whole(o.spellCapacity), spells.length), spells };
    }
    if (o.artifact && !item.artifact) item.artifact = blankArtifact();
    if (o.container && f.kind === 'item' && !['potion','scroll'].includes(f.type)) item.container = { capacity: Math.max(1, whole(o.capacity ?? 10000)), fullWeight: whole(o.fullWeight ?? 600) };
    if (hasPool(f)) {
        item.pool = { max: poolSize(f), restore: whole(o.restore ?? 1), recovery: o.recovery || 'manual', condition: o.rechargeNote || '' };
        item.charges = Math.min(item.pool.max, whole(o.current === '' ? item.pool.max : o.current ?? item.pool.max));
    }
    const quote = creationQuote(f, built.enchantCost * (built.qty || 1));
    if (f.options) item.creation = quote;
    item.enchantCost = quote.cost / (built.qty || 1);
    item.cost = item.enchantCost * 2;
    if (f.original && !quote.cost && o.price == null) item.cost = source.cost || 0;
    if (f.options) item.forgeOptions = { ...o };
    return item;
}

export function restoreForgePools(ch, mornings) {
    if (!(mornings > 0)) return;
    for (const item of [...(ch.inventory || []), ...Object.values(ch.paperdoll || {})]) {
        if (item?.pool?.recovery === 'day') item.charges = Math.min(item.pool.max, whole(item.charges) + mornings * item.pool.restore);
    }
}

export function storageButton(index, slot = '') {
    return `<button type="button" class="btn btn-sm" data-on-click="manageStoredSpells(${index}, '${jsStr(slot)}')">Stored spells</button>`;
}

export async function manageStoredSpells(index, slot = '') {
    const item = slot ? currentCharacter.paperdoll[slot] : currentCharacter.inventory[index];
    const storage = item?.spellStorage;
    if (!storage) return;
    let spells = storage.spells.join('\n');
    while (true) {
        const res = await notesFormModal({ title: item.name, values: { spells },
            fields: [{ key: 'spells', type: 'textarea', wide: true, label: `Stored spells · ${storage.max} slots`,
                hint: 'One spell per line. Remove the line when you use the spell in Roll20.' }] });
        if (!res || res === '__delete__') return;
        spells = res.spells;
        const list = spells.split('\n').map(s => s.trim()).filter(Boolean);
        if (list.length > storage.max) { await sheetAlert('Too many spells for this item.'); continue; }
        storage.spells = list;
        syncInventoryUI();
        syncPaperdollUI();
        debouncedSave();
        break;
    }
}

export function poolButton(index, slot = '') {
    return `<button type="button" class="btn btn-sm" data-on-click="manageForgePool(${index}, '${jsStr(slot)}')">Use / recharge</button>`;
}

export async function manageForgePool(index, slot = '') {
    const ch = currentCharacter;
    const item = slot ? ch.paperdoll[slot] : ch.inventory[index];
    const pool = item?.pool;
    if (!pool) return;
    const powers = (item.powers || []).filter(p => p.kind === 'shared');
    const options = powers.map((p,i) => ({ value: String(i), label: p.name + ' (−' + p.spend + ')' }));
    options.push({ value: 'set', label: 'Record current charges' });
    if (pool.recovery !== 'none') options.push({ value: 'restore', label: 'Restore ' + pool.restore });
    const res = await notesFormModal({ title: item.name, fields: [
        { key: 'action', type: 'select', label: `Charges · ${item.charges} / ${pool.max}`, wide: true, options },
        { key: 'amount', label: 'Current charges for manual entry', default: String(item.charges) }
    ], extraHtml: `<p class="sub-caption">${escapeHtml(pool.condition || '')}</p>` });
    if (!res || ch !== currentCharacter) return;
    if (res.action === 'set') {
        if (!/^\d+$/.test(res.amount) || Number(res.amount) > pool.max) return sheetAlert('Enter a whole number within the pool capacity.');
        item.charges = Number(res.amount);
    } else if (res.action === 'restore') item.charges = Math.min(pool.max, item.charges + pool.restore);
    else {
        const n = powers[Number(res.action)].spend;
        if (item.charges < n) return sheetAlert('Not enough charges for this power.');
        item.charges -= n;
    }
    syncInventoryUI();
    syncPaperdollUI();
    debouncedSave();
}

// Links are kept when an item is equipped, but stripped from reusable designs.
export function forgeTarget(item) {
    if (!item.forgeKey) item.forgeKey = newItemId();
    return item.forgeKey;
}
export function findForgeTarget(ch, key) {
    if (!key) return null;
    const matches = [...(ch.inventory || []), ...Object.values(ch.paperdoll || {})].filter(it => it?.forgeKey === key);
    return matches.length === 1 ? matches[0] : null;
}
export function rechargeChoices(item) {
    const powers = item.powers || [];
    const choices = [];
    if (item.pool && item.pool.recovery !== 'none') {
        const level = powers.filter(p => p.kind === 'shared').reduce((n,p) => n + Number(p.level || 1), 0);
        choices.push({ name: 'Shared pool', index: -1, max: item.pool.max, current: item.charges, level });
    }
    const charged = powers.filter(p => p.kind === 'charges');
    if (!item.pool && !charged.length && item.charges != null && !['potion','scroll'].includes(item.group))
        return [{ name: item.name, index: -1, max: item.maxCharges || 0, current: item.charges, level: 0 }];
    const single = charged.length === 1 && !item.pool;
    return choices.concat(charged.filter(p => !p.nonRecharge).map(p => ({ name: p.name, index: single ? -1 : powers.indexOf(p),
        max: p.charges, current: single ? item.charges : p.remaining ?? p.charges, level: p.level })));
}

export function rechargeAvailable(item) {
    return isArcaneCharacter() && warriorResearchAllowed(currentCharacter) &&
        rechargeChoices(item).some(c => !c.max || c.current < c.max);
}
export async function startRecharge(index) {
    const ch = currentCharacter;
    const item = ch.inventory[index];
    const choices = rechargeChoices(item).filter(c => !c.max || c.current < c.max);
    if (!choices.length) return;
    let choice = choices[0];
    if (choices.length > 1) {
        const result = await notesFormModal({ title: 'Which power?', fields: [{ key: 'i', type: 'select', label: 'Power', wide: true,
            options: choices.map((c,i) => ({ value: String(i), label: c.name })) }] });
        if (!result || result === '__delete__') return;
        choice = choices[Number(result.i)];
    }
    const res = await notesFormModal({ title: 'Recharge ' + item.name, okText: 'Start Arcana project',
        fields: [
            ...(!choice.max ? [{ key: 'max', label: 'Original capacity' }] : []),
            { key: 'amount', label: 'Charges to restore', default: String(choice.max ? choice.max - choice.current : 1) },
            { key: 'level', label: 'Total spell levels', default: String(choice.level || 1) },
            { key: 'cost', label: 'DM total (gp)', placeholder: 'Automatic' },
            { key: 'days', label: 'Days override', placeholder: 'Automatic' }
        ], extraHtml: `<p class="sub-caption">${escapeHtml(choice.name)} · ${Number(choice.current)} charges left. Automatic cost is 100 gp per spell level per charge. The item gains charges only on success.</p>` });
    if (!res || res === '__delete__' || currentCharacter !== ch || !ch.inventory.includes(item)) return;
    const max = choice.max || whole(res.max);
    const amount = whole(res.amount);
    const level = whole(res.level);
    if (!amount || !level || amount + choice.current > max) return sheetAlert('Enter a positive level and an amount within the original capacity.');
    const cost = res.cost === '' ? amount * level * 100 : whole(res.cost);
    const days = whole(res.days) || 7 + Math.ceil(cost / 1000);
    const recharge = { key: forgeTarget(item), amount, max, index: choice.index, name: choice.name };
    addResearchProject('item', { kind: 'item', name: 'Recharge ' + item.name, madeBefore: true,
        forge: { recharge, cost, days, checks: [{ label: choice.name, level }],
            item: { desc: `Restore ${amount} charges to ${choice.name} (maximum ${max}).` } } });
    sheetToast('Recharge project started in Arcana.');
}

export function finishRecharge(ch, job) {
    const item = findForgeTarget(ch, job.key);
    if (!item) return false;
    const target = rechargeChoices(item).find(c => c.index === job.index && (c.index < 0 || c.name === job.name));
    if (!target || (target.max && target.max !== job.max)) return false;
    const next = Math.min(job.max, Number(target.current) + job.amount);
    if (job.index < 0) {
        item.charges = next;
        if (!target.max) item.maxCharges = job.max;
    } else item.powers[job.index].remaining = next;
    return true;
}

registerActions({ forgeOption, manageStoredSpells, manageForgePool, startRecharge });
