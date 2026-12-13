// A single editor for character effects and the item / forge drafts.
import { registerActions } from './actions.js';
import { jsStr, escapeHtml, debouncedSave, sheetConfirm, sheetAlert } from './state.js';
import { patchHtml } from './morph.js';
import { effectSources, effectRows, EFFECT_STATS } from './effect-rules.js';
import { notesFormModal } from './notes.js';
import { afterEquipChange, armourBreakdown, abilityEffectsFor } from './paperdoll.js';
import { ABILITY_KEYS } from './character-rules.js';
import { itemForm, renderItemForm } from './item-editor.js';
import { forgeState, renderCatalogueBody } from './catalogue.js';
import { calendarState, CAL, formatDuration } from './calendar.js';

const fxSigned = n => n > 0 ? '+' + n : String(n);
export function modText(m) {
    if (m.mode === 'set' && ABILITY_KEYS.includes(m.stat)) return [EFFECT_STATS[m.stat] + ' set to ' + m.value, m.detail].filter(Boolean).join(' · ');
    const value = ['note','immunity'].includes(m.stat) ? '' : ' ' + fxSigned(m.value);
    return [EFFECT_STATS[m.stat] + value, m.detail].filter(Boolean).join(' · ');
}

function sourceFor(scope, i) {
    if (scope === 'forge' || scope === 'item') {
        const owner = scope === 'forge' ? forgeState : itemForm;
        return { owner, index: i, effect: owner?.sheetEffects?.[i] };
    }
    if (i < 0) return { owner: currentCharacter, index: i, effect: null };
    return effectSources(currentCharacter)[i];
}

function updateEffectView(scope) {
    if (scope === 'forge') renderCatalogueBody();
    else if (scope === 'item') renderItemForm();
    else {
        afterEquipChange();
        debouncedSave();
    }
}

function fxLine(scope, i, row, modifiers) {
    const { effect, name, active, expired, how } = row;
    const days = effect.until == null ? '' : expired ? 'Expired' : Math.ceil((effect.until - Number(currentCharacter.calendar?.t || 0)) / CAL.DAY) + ' days left';
    const hint = [how, effect.condition, days, effect.group && 'Group · ' + effect.group].filter(Boolean).join(' · ');
    const description = modifiers.map(m => modText(m) + (m.reason ? ' (' + m.reason + ')' : '')).join(' · ');
    return `<div class="fx-line">
        <label class="arc-check"><input type="checkbox" aria-label="Enable ${escapeHtml(name)}" ${active ? 'checked' : ''} ${expired ? 'disabled' : ''} data-on-change="toggleSheetEffect('${jsStr(scope)}', ${i}, this.checked)"></label>
        <div class="fx-copy"><strong>${escapeHtml(name)}</strong> <span class="sub-caption">${escapeHtml(hint)}</span>
            <div class="${active ? '' : 'sub-caption'}">${escapeHtml(description)}</div></div>
        <button type="button" class="btn btn-sm" data-on-click="editSheetEffect('${jsStr(scope)}', ${i})">Edit</button>
    </div>`;
}

export function itemEffectsHtml(scope, owner) {
    const list = Array.isArray(owner.sheetEffects) ? owner.sheetEffects : [];
    return `<div class="fx-box"><div class="arc-row-head"><strong>Sheet effects</strong>
        <div class="arc-actions">
            <button type="button" class="btn btn-sm" data-on-click="editSheetEffect('${jsStr(scope)}', -1, 'strength')">+ Ability score</button>
            <button type="button" class="btn btn-sm" data-on-click="editSheetEffect('${jsStr(scope)}', -1)">+ Effect</button>
        </div></div>
        <p class="sub-caption">Applies while equipped or marked as working while carried. Enter only bonuses not already included above.</p>
        ${list.map((effect, i) => fxLine(scope, i, { effect, name: effect.name, active: effect.enabled !== false }, effect.mods)).join('')}</div>`;
}

export function tableEffectsHtml(ch) {
    const mods = effectRows(ch);
    const now = Number(ch.calendar?.t || 0);
    return effectSources(ch).map((s,i) => {
        if (s.expired) return '';
        const rules = mods.filter(m => m.effect === s.effect && !m.reason).map(modText);
        const time = s.effect.until == null ? '' : formatDuration(s.effect.until - now) + ' left';
        const hint = [...rules, s.effect.condition, time].filter(Boolean).join(' · ');
        return `<div class="tv-row">
            <span class="tv-row-name">${escapeHtml(s.name)}<span class="tv-meta">${escapeHtml(hint)}</span></span>
            <button type="button" class="btn btn-sm" aria-label="Toggle ${escapeHtml(s.name)}" aria-pressed="${s.active}" data-on-click="toggleSheetEffect('core', ${i}, ${!s.active})">${s.active ? 'On' : 'Off'}</button>
        </div>`;
    }).join('');
}

export function renderSheetEffects() {
    const box = document.getElementById('sheet-effects');
    const ch = currentCharacter;
    if (!box || !ch) return;
    const sources = effectSources(ch);
    const rows = effectRows(ch);
    const ac = armourBreakdown(ch);
    const dex = Number(ch.abilities?.dexterity?.modifier) || 0;
    const abilities = ABILITY_KEYS.flatMap(k => abilityEffectsFor(ch, k).map(m =>
        `<div>${EFFECT_STATS[k]} · ${escapeHtml(m.name)} · ${m.mode === 'set' ? 'set to ' + m.value : fxSigned(m.value)}</div>`));
    const active = sources.filter(s => s.active).length;
    patchHtml(box, `<div class="panel-head"><h2>Effects &amp; modifiers</h2>
        <div class="panel-head-tools"><span class="eyebrow">${active} active</span>
        <button type="button" class="btn btn-sm btn-accent" data-on-click="editSheetEffect('core', -1)">+ Effect</button></div></div>
        ${sources.map((source, i) => fxLine('core', i, source, source.active ? rows.filter(r => r.effect === source.effect) : source.effect.mods)).join('')
            || '<p class="sub-caption">Add a spell, blessing, curse or condition. Item effects appear here when equipped or carried.</p>'}
        <details class="arc-rules"><summary>Armour class ${ac.total - dex} · Show calculation</summary>
            ${ac.lines.map(line => `<div class="fx-line"><span class="fx-copy">${escapeHtml(line.name)}</span><strong>${line.value}</strong></div>`).join('')}
            <div class="fx-line"><span class="fx-copy">Dexterity</span><strong>${fxSigned(-dex)}</strong></div></details>
        ${abilities.length ? `<details class="arc-rules"><summary>Ability score modifiers</summary>${abilities.join('')}</details>` : ''}`);
}

export function toggleSheetEffect(scope, i, enabled) {
    const source = sourceFor(scope, i);
    if (!source?.effect) return;
    source.effect.enabled = enabled;
    updateEffectView(scope);
}

function appendModifier(list, mod) {
    const row = document.createElement('div');
    row.className = 'fx-mod';
    row.innerHTML = `<select class="stat-input arc-input" aria-label="Statistic">${Object.entries(EFFECT_STATS).map(([k, label]) =>
        `<option value="${k}" ${mod.stat === k ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <select class="stat-input arc-input fx-mode" aria-label="Ability adjustment">
            <option value="add">Add / subtract</option>
            <option value="set" ${mod.mode === 'set' ? 'selected' : ''}>Set to</option>
        </select>
        <input type="number" class="stat-input arc-input" aria-label="Modifier" value="${Number(mod.value) || 0}">
        <input class="stat-input arc-input" aria-label="Details" maxlength="120" value="${escapeHtml(mod.detail || '')}">
        <button type="button" class="btn btn-sm" aria-label="Remove modifier">Remove</button>`;
    const select = row.querySelector('select');
    const mode = /** @type {HTMLSelectElement} */ (row.querySelector('.fx-mode'));
    const [amount, detail] = row.querySelectorAll('input');
    const update = () => {
        const ability = ABILITY_KEYS.includes(select.value);
        mode.hidden = !ability;
        row.classList.toggle('fx-ability', ability);
        const fixed = ability && mode.value === 'set';
        amount.min = fixed ? '1' : '';
        amount.required = fixed;
        amount.setAttribute('aria-label', fixed ? 'Fixed ability score' : 'Modifier');
        amount.disabled = ['immunity', 'note'].includes(select.value);
        detail.placeholder = select.value === 'skill' ? 'Skill name or all' : ['immunity','resistance','vulnerability'].includes(select.value) ? 'e.g. fire' : 'Details';
    };
    update();
    select.addEventListener('change', update);
    mode.addEventListener('change', update);
    row.querySelector('button').addEventListener('click', () => row.remove());
    list.appendChild(row);
}

export async function editSheetEffect(scope, i, initialStat = 'ac', tier = null) {
    const source = tier ? { owner:tier, index:i, effect:tier.sheetEffects?.[i] } : sourceFor(scope, i);
    if (!source?.owner) return;
    const { owner, index, effect } = source;
    const ch = currentCharacter;
    const character = owner === ch;
    const today = character ? calendarState().t : 0;
    const days = effect?.until == null ? '' : Math.max(0, Math.ceil((effect.until - today) / CAL.DAY));
    const fields = [
        { key: 'name', label: 'Effect name', placeholder: 'e.g. Bless, protection from fire' },
        { key: 'enabled', label: 'Status', type: 'select', options: [{ value: 'on', label: 'Active' }, { value: 'off', label: 'Off' }] },
        { key: 'condition', label: 'Condition (switch manually)', placeholder: 'e.g. against undead' },
        { key: 'group', label: 'Stacking group (optional)', placeholder: 'e.g. Protection' },
    ];
    if (character) fields.push({ key: 'days', label: 'Days left', placeholder: 'Blank for permanent' });
    const result = notesFormModal({
        title: character ? 'Character effect' : tier ? 'Set bonus' : 'Item effect', fields, canDelete: !!effect,
        values: { ...effect, days, enabled: effect?.enabled === false ? 'off' : 'on' },
        extraHtml: `<div class="arc-row-head"><strong>Modifiers</strong><button type="button" class="btn btn-sm" id="fx-add">+ Modifier</button></div>
            <div id="fx-list"></div>
            <p class="sub-caption">For abilities, choose <strong>Set to</strong> for a fixed score or <strong>Add / subtract</strong> for a bonus or penalty. The highest fixed score applies first, then adjustments.</p>
            <p class="sub-caption">Positive bonuses improve AC and saves. Use negative numbers for penalties. In one group, only the strongest bonus and penalty per stat apply. Leave the group blank to stack.</p>
            <p class="sub-caption">Spell slots affect unlocked levels. Resistances, immunities, vulnerabilities and other rules are reminders for Roll20.</p>`
    });
    const list = document.getElementById('fx-list');
    const daysInput = /** @type {HTMLInputElement} */ (document.getElementById('nf-days'));
    if (daysInput) {
        daysInput.type = 'number';
        daysInput.min = '0';
        daysInput.step = '1';
    }
    const add = () => appendModifier(list, { stat: list.children.length ? 'ac' : initialStat, value: 1 });
    if (effect?.mods?.length) effect.mods.forEach(m => appendModifier(list, m));
    else add();
    document.getElementById('fx-add').addEventListener('click', add);
    const form = list.closest('.notes-form-wrap');
    const validate = event => {
        const target = event.target;
        if (event.type === 'click' ? !target.closest('[data-act="ok"]') : event.key !== 'Enter' || target.tagName !== 'INPUT') return;
        const invalid = /** @type {HTMLInputElement} */ (form.querySelector('input:invalid'));
        if (invalid || !list.children.length) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (invalid) invalid.reportValidity();
            else add();
        }
    };
    form.addEventListener('click', validate, true);
    form.addEventListener('keydown', validate, true);
    const res = await result;
    if (!res || ch !== currentCharacter) return;
    if (res === '__delete__') {
        if (!(await sheetConfirm('Remove this effect from its source?', 'Remove'))) return;
        owner.sheetEffects.splice(index, 1);
    } else {
        const mods = Array.from(list.querySelectorAll('.fx-mod'), row => {
            const [amount, detail] = row.querySelectorAll('input');
            const stat = row.querySelector('select').value;
            const fixed = ABILITY_KEYS.includes(stat) && row.querySelector('.fx-mode').value === 'set';
            return { stat, ...(fixed ? { mode: 'set' } : {}), value: amount.disabled ? 0 : Math.trunc(Number(amount.value) || 0), detail: detail.value.trim() };
        });
        if (!mods.length) { await sheetAlert('No modifiers left. The effect was not saved.'); return; }
        const entry = { name: res.name || EFFECT_STATS[mods[0].stat], enabled: res.enabled === 'on',
            group: res.group, condition: res.condition, mods,
            until: character && res.days !== '' ? today + Math.max(0, Math.floor(Number(res.days) || 0)) * CAL.DAY : null };
        if (!Array.isArray(owner.sheetEffects)) owner.sheetEffects = [];
        if (scope === 'forge' && owner.kind === 'item' && owner.powers.length === 1 && !owner.powers[0].name.trim()
            && mods.some(m => ABILITY_KEYS.includes(m.stat))) {
            // A single ability enchantment can use the empty first power for its pricing.
            owner.powers[0].name = entry.name;
        }
        if (index < 0) owner.sheetEffects.push(entry);
        else owner.sheetEffects[index] = entry;
    }
    updateEffectView(scope);
}

registerActions({ editSheetEffect, toggleSheetEffect });
