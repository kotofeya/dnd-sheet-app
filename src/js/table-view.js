// js/table-view.js — "At the table": what a player looks up during a session, in one panel docked
// at the right of the sheet, open beside whatever tab is showing. Attacks with each weapon, saving
// throws, spells to cast, daily uses, charges, ammunition and potions, skill targets, turning and
// thief abilities. Nothing is worked out here that the tabs do not already work out: the figures come
// from the same functions, and ticking a spell, a use or an arrow here is the same as on the tab.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { escapeHtml, jsStr } from './state.js';
import { getAttacksPerRound } from './combat.js';
import { weaponAttackFigures, weaponNameMatches } from './weapons.js';
import { getCasterProfiles, getSpellsForProfile, getThiefAbilities, getTurningLevel } from './magic.js';
import {
    DU_PERIODS, dailyUsesList, inventoryItems, isLantern, isOilFlask, isRation, isSupply, isTorch, itemQty,
    suppliesChanged, suppliesState
} from './everyday.js';
import { invIsWithCharacter } from './inventory-rules.js';
import { getEffectiveScore } from './paperdoll.js';
import { GENERAL_SKILLS_DATABASE, skillDisplayName, thiefSkillChance } from './skills.js';
import { patchHtml } from './morph.js';
import { switchTab } from './app.js';
import { artifactsTableHtml } from './artifacts.js';
import { perLevelText, spellFactsCached, spellGlanceHtml, spellTextHtml } from './spell-facts.js';

const OPEN_KEY = 'sheet-table-view';
const E = v => escapeHtml(String(v ?? ''));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const RANKS = { N: 'Unskilled', B: 'Basic', S: 'Skilled', E: 'Expert', M: 'Master', G: 'Grand Master' };

export function tableViewOpen() { return document.documentElement.classList.contains('table-open'); }

// ---- Attacks ------------------------------------------------------------------------------------
// One row per trained weapon (the one in hand first), and the weapon in hand even without a feat.
// Weapon mastery gives each weapon figures against armed and against unarmed opponents (Rules
// Cyclopedia Chapter 5); each row has both, in vs.armed and vs.unarmed.
const VS_MODES = ['armed', 'unarmed'];
const tierNotes = t => [t.range ? `range ${t.range}` : '', t.acBonus ? `${t.acBonus} AC` : '', t.deflect ? `deflect ${t.deflect}` : '', t.special || ''].filter(Boolean);
export function tableAttackRows(ch) {
    const db = window.GlobalWeaponsDatabase || {};
    const feats = (ch.weaponFeats || []).filter(w => db[w.weaponId]);
    const held = ch.paperdoll?.mainHand;
    const rows = [];
    const add = (item, unskilled) => {
        /** @type {Record<string, any>} */
        const vs = {};
        let f0 = null;
        VS_MODES.forEach(m => {
            const f = weaponAttackFigures(item, ch, m);
            if (!f) return;
            if (!f0) f0 = f;
            const t = f.tierData || {};
            vs[m] = { toHit: f.toHit, thac0: f.thac0, damage: f.damage, notes: tierNotes(t), acBonus: t.acBonus || '', tier: t, f };
        });
        if (!f0 || !vs.armed) return;
        const f = f0;
        const name = f.isHoldingThisWeapon && held?.name && held.name !== f.weaponData.name ? `${held.name}` : f.weaponData.name;
        const base = { weaponId: item.weaponId, name, weapon: f.weaponData.name, rank: item.rank, unskilled, held: f.isHoldingThisWeapon, wrestling: f.isWrestling };
        rows.push({ ...base, vs, toHit: vs.armed.toHit, thac0: vs.armed.thac0, damage: vs.armed.damage, notes: vs.armed.notes, acBonus: vs.armed.acBonus });
        // A bastard sword is also used two-handed, unless a shield is held or the class never does.
        if (f.weaponData.type === 'versatile' && f.weaponData.twoHandedArmed) {
            const cls = ch.characterClass || '';
            const oneHandOnly = /one[- ]handed (melee )?weapons?|no two-handed melee/i.test(window.ClassesDatabase?.[cls]?.allowedWeapons || '')
                || ['Assassin', 'Woodrake', 'Sidhe (Rogue)'].includes(cls);
            if (!oneHandOnly && !ch.paperdoll?.offHand?.isShield) {
                /** @type {Record<string, any>} */
                const vs2 = {};
                VS_MODES.forEach(m => {
                    const one = vs[m]; if (!one) return;
                    const key = m === 'unarmed' ? 'twoHandedUnarmed' : 'twoHandedArmed';
                    const table = f.weaponData[key] || f.weaponData.twoHandedArmed;
                    const t = one.tier, t2 = table[item.rank] || table.B;
                    const toHit2 = one.toHit - (Number(t.toHit) || 0) + (Number(t2.toHit) || 0);
                    vs2[m] = { toHit: toHit2, thac0: one.f.baseThac0 - toHit2, damage: String(t2.damage) + String(one.damage).substring(String(t.damage).length), notes: tierNotes(t2), acBonus: t2.acBonus || '' };
                });
                rows.push({ ...base, weaponId: '', grip: 'two-handed', vs: vs2, toHit: vs2.armed.toHit, thac0: vs2.armed.thac0, damage: vs2.armed.damage, notes: vs2.armed.notes, acBonus: '' });
            }
        }
    };
    feats.forEach(w => add(w, false));
    if (held && held.name && !rows.some(r => r.held)) {
        const id = held.weaponId && db[held.weaponId] ? held.weaponId : Object.keys(db).find(k => weaponNameMatches(held.name, db[k].name));
        if (id && !feats.some(w => w.weaponId === id)) add({ weaponId: id, rank: 'N' }, true);
    }
    return rows.sort((a, b) => Number(b.held) - Number(a.held));
}

function attacksHtml(ch) {
    const atk = getAttacksPerRound(ch.characterClass, Number(ch.level) || 1, ch);
    const rows = tableAttackRows(ch);
    const same = (x, y) => x && y && x.toHit === y.toHit && x.damage === y.damage && x.notes.join() === y.notes.join();
    const nums = (v, r) => `<span class="tv-stat" title="Bonus to the hit roll"><b>${r.wrestling ? '—' : E(signed(v.toHit))}</b> hit</span>
            <span class="tv-stat" title="THAC0 with this weapon: roll this minus the target's AC"><b class="tv-rubric">${r.wrestling ? 'WR' : E(v.thac0)}</b> THAC0</span>
            <span class="tv-stat tv-dmg" title="Damage"><b>${E(v.damage)}</b> damage</span>`;
    const list = rows.map(r => {
        const meta = [r.grip, r.unskilled ? 'no weapon feat' : RANKS[r.rank] || r.rank, r.name !== r.weapon ? r.weapon : ''].filter(Boolean).join(' · ');
        const armed = r.vs.armed, unarmed = r.vs.unarmed;
        // Basic rank (and many weapons at higher ranks) are the same against both: one line then.
        const lines = !unarmed || same(armed, unarmed)
            ? [['vs armed or unarmed', armed]]
            : [['vs armed', armed], ['vs unarmed', unarmed]];
        return `<div class="tv-atk${r.held ? ' tv-held' : ''}">
        <div class="tv-atk-name"><strong>${E(r.name)}</strong><span class="tv-meta">${E(meta)}${r.held ? ' · <em>in hand</em>' : ''}</span></div>
        ${lines.map(([label, v]) => `<div class="tv-vs"><span class="tv-vs-l">${label}</span><div class="tv-atk-nums">${nums(v, r)}</div>${v.notes.length ? `<div class="tv-note">${E(v.notes.join(' · '))}</div>` : ''}</div>`).join('')}
    </div>`;
    }).join('');
    return `<section class="tv-sec" aria-labelledby="tv-h-atk">
        <h3 id="tv-h-atk">Attacks <span class="tv-h-aside">${atk ? `${atk.count} a round${atk.note && atk.note !== 'Standard' ? ` · ${E(atk.note)}` : ''}` : ''}</span></h3>
        ${list || '<p class="tv-empty">No weapons trained. Weapon feats are on the Combat Stats tab.</p>'}
    </section>`;
}

// ---- Armour class -----------------------------------------------------------------------------------
// The figure the Combat Stats tab works out (armour worn, Dexterity), with what makes it up, and the
// defence the weapon in hand gives at its mastery rank ("-2 vs 1": AC 2 better against one attack a round).
function acHtml(ch) {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById('combat-ac'));
    const ac = el && el.value !== '' ? el.value : (ch.armorClass ?? '');
    if (ac === '') return '';
    const base = /** @type {HTMLInputElement|null} */ (document.getElementById('ac-base'))?.value;
    const dex = (document.getElementById('ac-dex-hint')?.textContent || '').trim();
    const armour = ch.paperdoll?.armor?.name, shield = ch.paperdoll?.offHand?.isShield ? ch.paperdoll.offHand.name : '';
    let held = null;
    try { held = tableAttackRows(ch).find(r => r.held && !r.grip && r.acBonus) || null; } catch (e) { held = null; }
    const parts = [[armour, shield].filter(Boolean).join(' and '), base !== undefined && base !== '' ? `base armour ${base}` : '', dex].filter(Boolean);
    // "-2 vs 1": two better against one attack a round (Rules Cyclopedia weapon mastery).
    const vs = held ? /^-(\d+)\s*vs\s*(\d+)/.exec(String(held.acBonus)) : null;
    const defence = !held ? '' : vs ? `AC ${vs[1]} better against ${vs[2]} attack${vs[2] === '1' ? '' : 's'} a round` : `${held.acBonus} AC`;
    if (parts.length) parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    return `<section class="tv-sec tv-ac-sec" aria-labelledby="tv-h-ac">
        <div class="tv-ac">
            <div class="tv-save tv-ac-tile"><span class="tv-save-n" id="tv-h-ac-n">${E(ac)}</span><span class="tv-save-l" id="tv-h-ac">Armour class</span></div>
            <div class="tv-ac-what">
                <span>${E(parts.join(' · '))}</span>
                ${held ? `<span class="tv-meta">With ${E(held.name)} in hand: <strong>${E(defence)}</strong> (${E(RANKS[held.rank] || held.rank)} mastery)</span>` : ''}
            </div>
        </div>
    </section>`;
}

// ---- Saving throws ------------------------------------------------------------------------------
function savesHtml(ch) {
    const st = ch.savingThrows || {};
    const field = (id, v) => { const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id)); return el && el.value !== '' ? el.value : (v ?? '—'); };
    const saves = [['Death ray, poison', field('save-death', st.deathRayPoison)], ['Wands', field('save-wands', st.magicWands)],
        ['Paralysis, stone', field('save-paralysis', st.paralysisTurnToStone)], ['Dragon breath', field('save-breath', st.dragonBreath)],
        ['Rod, staff, spell', field('save-spells', st.rodStaffSpell)]];
    const note = document.getElementById('save-item-note');
    return `<section class="tv-sec" aria-labelledby="tv-h-saves">
        <h3 id="tv-h-saves">Saving throws <span class="tv-h-aside">roll this or more</span></h3>
        <div class="tv-saves">${saves.map(([l, v]) => `<div class="tv-save"><span class="tv-save-n">${E(v)}</span><span class="tv-save-l">${E(l)}</span></div>`).join('')}</div>
        ${note && note.textContent ? `<p class="tv-foot">${E(note.textContent)}</p>` : ''}
    </section>`;
}

// ---- Movement -------------------------------------------------------------------------------------
// As the Combat Stats tab works it out from the load the Inventory gives (and the mystic's table):
// a round in an encounter, a turn exploring, and running (the turn's distance each round).
function movementHtml() {
    const text = id => (document.getElementById(id)?.textContent || '').trim();
    const turn = text('speed-explore'), round = text('speed-encounter'), run = text('speed-running');
    if (!turn) return '';
    const fly = document.getElementById('speed-fly');
    const flyText = fly && fly.style.display !== 'none' ? fly.textContent.trim() : '';
    const load = text('movement-load-text');
    const tile = (n, l) => `<div class="tv-save"><span class="tv-save-n">${E(n)}</span><span class="tv-save-l">${E(l)}</span></div>`;
    return `<section class="tv-sec" aria-labelledby="tv-h-move">
        <h3 id="tv-h-move">Movement <span class="tv-h-aside">${E(load)}</span></h3>
        <div class="tv-saves tv-move">${tile(round, 'a round, in an encounter')}${tile(turn, 'a turn, exploring')}${tile(run, 'a round, running')}</div>
        ${flyText ? `<p class="tv-foot">${E(flyText)}</p>` : ''}
    </section>`;
}

// ---- Spells ---------------------------------------------------------------------------------------
// Spells whose text is open in the panel (kept while the panel redraws).
const tvOpenSpells = new Set();
export function tableToggleSpellText(id) {
    if (tvOpenSpells.has(id)) tvOpenSpells.delete(id); else tvOpenSpells.add(id);
    renderTableView();
}
function spellsHtml(ch) {
    const profiles = getCasterProfiles(ch).filter(p => p.type && Array.isArray(p.slots) && p.slots.length && Number(p.effectiveLevel) > 0 && !p.notReadyNote);
    if (!profiles.length) return '';
    const book = ch.spellbook || {};
    const prep = book.preparedSpells || {}, cast = book.castSpells || {};
    const seen = new Set();
    let total = 0, left = 0;
    const blocks = profiles.map(p => {
        const spells = getSpellsForProfile(p, book, ch.deity).filter(s => s.level <= p.slots.length && (Number(prep[s.id]) || 0) > 0 && !seen.has(s.id));
        spells.forEach(s => seen.add(s.id));
        const levels = [];
        for (let lv = 1; lv <= p.slots.length; lv++) {
            const of = spells.filter(s => s.level === lv).sort((a, b) => a.name.localeCompare(b.name));
            if (!of.length) continue;
            levels.push(`<div class="tv-spell-lvl"><span class="tv-lvl">${lv}</span><div class="tv-spell-list">${of.map(s => {
                const n = Number(prep[s.id]) || 0, c = Math.min(Number(cast[s.id]) || 0, n);
                total += n; left += n - c;
                const lvl = Number(p.effectiveLevel) || 0;
                const revName = spellFactsCached(s).reverse;
                const isRev = Boolean(revName && book.reversedSpells && book.reversedSpells[s.id]);
                const open = tvOpenSpells.has(s.id);
                const textId = `tv-spell-text-${s.id}`;
                // Clicking the name opens the spell right here: range, duration, effect and its text.
                const meta = [['Range', s.range], ['Duration', s.duration], ['Effect', s.effect]].filter(([, v]) => v)
                    .map(([k, v]) => { const w = perLevelText(v, lvl); return `<div><span class="mag-meta-label">${k}</span> ${E(v)}${w !== v ? ` <span class="sf-lv" title="At caster level ${lvl}">= ${E(w)}</span>` : ''}</div>`; }).join('');
                const textHtml = open ? `<div class="tv-spell-text" id="${textId}">${meta ? `<div class="mag-meta-block">${meta}</div>` : ''}<div class="mag-spell-text">${spellTextHtml(s.description, lvl)}</div></div>` : '';
                return `<div class="tv-spell${c >= n ? ' tv-done' : ''}${open ? ' tv-open' : ''}"><div class="tv-spell-main"><button type="button" class="tv-spell-name link-btn" data-on-click="tableToggleSpellText('${jsStr(s.id)}')" aria-expanded="${open}" aria-controls="${textId}" title="${open ? 'Hide' : 'Show'} the spell's text">${isRev ? `${E(revName)} <span class="mag-rev-of">(reversed)</span>` : E(s.name)}</button>${spellGlanceHtml(s, { compact: true, level: lvl, reversed: isRev })}</div>
                    <span class="du-pips" role="group" aria-label="${E(s.name)}: ${n - c} of ${n} ready">${Array.from({ length: n }, (_, i) =>
                        `<button type="button" class="du-pip${i < c ? ' spent' : ''}" data-on-click="toggleSpellCast('${jsStr(s.id)}', ${i})" title="${i < c ? 'Cast: click to un-mark' : 'Ready: click when cast'}" aria-label="${i < c ? 'Un-mark' : 'Mark'} one ${E(s.name)} cast"></button>`).join('')}</span></div>${textHtml}`;
            }).join('')}</div></div>`);
        }
        const title = profiles.length > 1 ? `<div class="eyebrow tv-sub">${E(p.title || (p.type === 'arcane' ? 'Spellbook' : 'Prayers'))}</div>` : '';
        return levels.length ? title + levels.join('') : '';
    }).join('');
    return `<section class="tv-sec" aria-labelledby="tv-h-spells">
        <h3 id="tv-h-spells">Spells <span class="tv-h-aside">${total ? `${left} of ${total} left today` : ''}</span></h3>
        ${blocks || `<p class="tv-empty">No spells prepared. <button type="button" class="link-btn" data-on-click="tableGoTo('tab-features')">Prepare them on Class Abilities</button></p>`}
    </section>`;
}

// ---- Daily uses -----------------------------------------------------------------------------------
function usesHtml() {
    const list = dailyUsesList().filter(u => !u.away);
    if (!list.length) return '';
    return `<section class="tv-sec" aria-labelledby="tv-h-uses">
        <h3 id="tv-h-uses">Daily uses</h3>
        ${list.map(u => {
            const max = Math.max(0, Number(u.max) || 0), used = Math.min(max, Math.max(0, Number(u.used) || 0)), left = max - used;
            const ctl = max <= 12
                ? `<span class="du-pips">${Array.from({ length: max }, (_, i) => `<button type="button" class="du-pip${i < used ? ' spent' : ''}" data-on-click="toggleDailyUse('${jsStr(u.id)}', ${i})" title="${i < used ? 'Used: click to give it back' : 'Click when used'}" aria-label="${E(u.name)} use ${i + 1}: ${i < used ? 'used' : 'ready'}"></button>`).join('')}</span>`
                : `<span class="tv-step"><button type="button" class="icon-btn" data-on-click="stepDailyUse('${jsStr(u.id)}', 1)" aria-label="Use one ${E(u.name)}">−</button><strong>${left}</strong><button type="button" class="icon-btn" data-on-click="stepDailyUse('${jsStr(u.id)}', -1)" aria-label="Give back one ${E(u.name)}">+</button></span>`;
            return `<div class="tv-row${left === 0 && max ? ' tv-done' : ''}"><span class="tv-row-name">${E(u.name)}<span class="tv-meta">${left} of ${max} left · ${E(DU_PERIODS[u.per] || 'a day')}</span></span>${ctl}</div>`;
        }).join('')}
    </section>`;
}

// ---- Charges, ammunition and potions ----------------------------------------------------------------
const hasCharges = it => it.charges !== undefined && it.charges !== null && it.charges !== '' && Number.isFinite(Number(it.charges));
const KIND_ORDER = it => (it.category === 'ammo' || /arrow|bolt|quarrel|pellet|bullet|dart|stone/i.test(it.name || '') ? 0 : /potion|elixir|oil of/i.test(it.name || '') ? 1 : /scroll/i.test(it.name || '') ? 2 : 3);

function itemsHtml() {
    const ch = window.currentCharacter;
    const hidden = new Set(suppliesState().hidden || []);
    const withYou = inventoryItems().map((it, i) => ({ it, i })).filter(({ it }) => it && invIsWithCharacter(it, ch));
    const charged = withYou.filter(({ it }) => hasCharges(it)).sort((a, b) => a.it.name.localeCompare(b.it.name));
    const used = withYou.filter(({ it }) => !hasCharges(it) && isSupply(it) && !hidden.has(it.id)
        && !isRation(it) && !isTorch(it) && !isOilFlask(it) && !isLantern(it) && !/waterskin|candle/i.test(it.name || ''))
        .sort((a, b) => KIND_ORDER(a.it) - KIND_ORDER(b.it) || a.it.name.localeCompare(b.it.name));
    if (!charged.length && !used.length) return '';
    const row = (name, n, minus, plus, what) => `<div class="tv-row${n === 0 ? ' tv-done' : ''}"><span class="tv-row-name">${E(name)}</span>
        <span class="tv-step"><button type="button" class="icon-btn" data-on-click="${minus}" aria-label="Use one ${what} of ${E(name)}" ${n <= 0 ? 'disabled' : ''}>−</button><strong>${n}</strong><button type="button" class="icon-btn" data-on-click="${plus}" aria-label="Add one ${what} to ${E(name)}">+</button></span></div>`;
    return `${charged.length ? `<section class="tv-sec" aria-labelledby="tv-h-charges">
        <h3 id="tv-h-charges">Charges</h3>
        ${charged.map(({ it, i }) => row(it.name, Math.max(0, Number(it.charges) || 0), `tableStepCharge(${i}, -1)`, `tableStepCharge(${i}, 1)`, 'charge')).join('')}
    </section>` : ''}${used.length ? `<section class="tv-sec" aria-labelledby="tv-h-items">
        <h3 id="tv-h-items">Ammunition &amp; potions</h3>
        ${used.map(({ it, i }) => row(it.name, itemQty(it), `stepSupply(${i}, -1)`, `stepSupply(${i}, 1)`, '')).join('')}
    </section>` : ''}`;
}

export function tableStepCharge(index, delta) {
    const it = inventoryItems()[index];
    if (!it || !hasCharges(it)) return;
    it.charges = Math.max(0, (Number(it.charges) || 0) + delta);
    suppliesChanged();
    renderTableView();
}

// ---- Skills, turning, thief abilities -------------------------------------------------------------
function skillsHtml(ch) {
    const skills = (ch.skills || []).map(s => {
        const thiefDef = !s.isCustom && GENERAL_SKILLS_DATABASE[s.skillId]?.thief;
        const thief = thiefDef ? thiefSkillChance(ch, thiefDef, Number(s.slots) || 1) : null;
        if (thief) return { name: skillDisplayName(s), target: `${thief.value}%`, title: 'Roll this or less on d100' };
        const ab = s.ability || 'intelligence';
        const t = Math.max(1, Math.min(19, getEffectiveScore(ch, ab) + (Number(s.slots) || 1) - 1));
        return { name: skillDisplayName(s), target: `${ab.slice(0, 3).toUpperCase()} ${t}`, title: `Roll ${t} or less on d20 (a 20 always fails)` };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const thief = getThiefAbilities(ch);
    let turning = '';
    const tl = getTurningLevel(ch);
    const cleric = window.ClassesDatabase?.Cleric;
    if (tl > 0 && cleric?.turnMatrix) {
        const row = cleric.turnMatrix[Math.min(36, Math.max(1, tl))] || [];
        const cells = (cleric.undeadTypes || []).map((u, i) => [u, row[i]]).filter(([, r]) => r && r !== '-')
            .map(([u, r]) => `<span class="tv-chip"><span>${E(u)}</span><strong>${E(!isNaN(Number(r)) ? `${r}+` : r === 't' ? 'T' : 'D')}</strong></span>`).join('');
        if (cells) turning = `<section class="tv-sec" aria-labelledby="tv-h-turn"><h3 id="tv-h-turn">Turn undead <span class="tv-h-aside">as level ${tl} · 2d6, T turns, D destroys</span></h3><div class="tv-chips">${cells}</div></section>`;
    }
    return `${turning}${thief.length ? `<section class="tv-sec" aria-labelledby="tv-h-thief">
        <h3 id="tv-h-thief">Thief abilities <span class="tv-h-aside">d100, this or less</span></h3>
        <div class="tv-cols">${thief.map(a => `<div class="tv-kv"><span>${E(a.name)}</span><strong>${E(a.value)}%</strong></div>`).join('')}</div>
    </section>` : ''}${skills.length ? `<section class="tv-sec" aria-labelledby="tv-h-skills">
        <h3 id="tv-h-skills">Skills <span class="tv-h-aside">d20, this or less</span></h3>
        <div class="tv-cols tv-one">${skills.map(s => `<div class="tv-kv" title="${E(s.title)}"><span>${E(s.name)}</span><strong>${E(s.target)}</strong></div>`).join('')}</div>
    </section>` : ''}`;
}

// ---- The panel ----------------------------------------------------------------------------------------
function panel() {
    let p = document.getElementById('table-view');
    if (!p) {
        p = document.createElement('aside');
        p.id = 'table-view';
        p.className = 'table-view';
        p.setAttribute('aria-labelledby', 'tv-title');
        p.hidden = true;
        p.innerHTML = `<div class="tv-head"><h2 id="tv-title">At the table</h2><span class="tv-who" id="tv-who"></span>
            <button type="button" class="icon-btn" data-on-click="toggleTableView(false)" aria-label="Close the at-the-table view" title="Close">${getIcon('close', 15)}</button></div>
            <div class="tv-body" id="tv-body"></div>`;
        p.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); toggleTableView(false); document.getElementById('ss-table-btn')?.focus(); } });
        document.body.appendChild(p);
    }
    return p;
}

export function renderTableView() {
    if (!tableViewOpen()) return;
    const p = panel();
    const ch = window.currentCharacter;
    const body = document.getElementById('tv-body');
    if (!body) return;
    if (!ch) { patchHtml(body, '<p class="tv-empty">Choose a character.</p>'); return; }
    const who = document.getElementById('tv-who');
    if (who) who.textContent = ch.name || '';
    let html = '';
    for (const part of [() => acHtml(ch), () => attacksHtml(ch), () => savesHtml(ch), () => movementHtml(), () => spellsHtml(ch), () => usesHtml(), () => artifactsTableHtml(), () => itemsHtml(), () => skillsHtml(ch)]) {
        try { html += part(); } catch (e) { console.error(e); }
    }
    patchHtml(body, html);
    p.hidden = false;
}

export function toggleTableView(open) {
    const on = typeof open === 'boolean' ? open : !tableViewOpen();
    document.documentElement.classList.toggle('table-open', on);
    try { localStorage.setItem(OPEN_KEY, on ? '1' : '0'); } catch (e) { /* not kept */ }
    const btn = document.getElementById('ss-table-btn');
    if (btn) btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    const p = panel();
    if (on) renderTableView(); else p.hidden = true;
}

// A link in the panel to the tab where something is set up.
export function tableGoTo(tabId) {
    switchTab(tabId);
}

// The panel follows the sheet: whenever a tab redraws (a spell cast, a use ticked, HP changed,
// another character opened) it is drawn again, at most once a frame.
(function followSheet() {
    let queued = false;
    const later = () => {
        if (queued || !tableViewOpen()) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; renderTableView(); });
    };
    function start() {
        const dash = document.querySelector('.dashboard');
        if (dash && typeof MutationObserver !== 'undefined') new MutationObserver(later).observe(dash, { childList: true, subtree: true, characterData: true });
        document.addEventListener('change', later, true);
        document.addEventListener('sheet:spells-changed', later);
        let want = false;
        try { want = localStorage.getItem(OPEN_KEY) === '1'; } catch (e) { /* storage unavailable */ }
        if (want) toggleTableView(true);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// The functions the page's controls may call (js/actions.js).
registerActions({ toggleTableView, renderTableView, tableStepCharge, tableGoTo, tableAttackRows, tableToggleSpellText });
