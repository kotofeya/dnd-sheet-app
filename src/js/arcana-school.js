// js/arcana-school.js — the Seven Secret Crafts and the Great School of Magic (GAZ3): studying a
// craft, its abilities and uses, the craft book, school courses and the familiar companion.

import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    calculateModifier, clampInt, debouncedSave, escapeHtml, jsStr, safeSetVal, sheetAlert, sheetConfirm,
    sheetToast, toRoman
} from './state.js';
import { renderSpellbooks } from './magic.js';
import { CRAFT_CIRCLES, CRAFT_RULES, GAZ3, SCHOOL_COURSES, SECRET_CRAFTS } from './arcana-data.js';
import {
    arcanaState, arcaneLevel, arcIntScore, craftCircleComplete, craftCircleReached, craftPendingMastery,
    craftSuccess, currentCraft, fmtDc, meditationBonus, ordinal
} from './arcana-rules.js';
import { arcanaCharge, arcanaLog, arcanaNoMoney, arcanaPayLine, arcanaSave, renderArcana } from './arcana.js';
import {
    GAZ_GRAND_MASTER, gazHighMasterHtml, gazMaybeLinkHtml, gazNameKey, gazPersonLinkHtml
} from './atlas.js';
import { calendarState } from './calendar.js';


export function craftStudyBlock(craft, ability) {
    const a = arcanaState();
    const learned = a.craft.learned;
    const circle = CRAFT_CIRCLES[ability.circle];
    if (learned[ability.id]) return 'Learned';
    if (ability.circle > 1 && !craftCircleComplete(craft, learned, ability.circle - 1)) return `Learn every ${ordinal(ability.circle - 1)}-circle ability first`;
    if (arcaneLevel() < circle.level) return `Needs ${ordinal(circle.level)} level`;
    const pending = craftPendingMastery(craft, learned);
    if (pending) return `Earn the mastery XP for ${pending.name} first`;
    if (a.craft.study) return 'Already studying';
    return '';
}

export async function setCraftOrder(order) {
    const a = arcanaState(); if (!a) return;
    const had = Object.keys(a.craft.learned).length;
    if (order === (a.craft.order || '')) return;
    if (had && !(await sheetConfirm('Leaving an order means losing its secrets (and revealing them is a major crime). Clear this order\'s abilities and switch?', 'Switch order'))) { renderArcana(); return; }
    const before = a.craft.order ? SECRET_CRAFTS[a.craft.order]?.name : '';
    a.craft = { order, learned: {}, uses: {}, book: [], runesToday: 0, sponsor: a.craft.sponsor || '' };
    if (order) arcanaLog(`Joined the secret order: ${SECRET_CRAFTS[order].order}.`, { order });
    else if (before) arcanaLog(`Left the order of ${before}.`);
    arcanaSave();
}

export function setCraftField(field, value) {
    const a = arcanaState(); if (!a) return;
    a.craft[field] = String(value || '').slice(0, 200);
    arcanaSave();
}

export function startCraftStudy(abilityId) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft) return;
    const ab = craft.abilities.find(x => x.id === abilityId); if (!ab || craftStudyBlock(craft, ab)) return;
    a.craft.study = { id: abilityId, days: 0 };
    arcanaSave();
}

export function adjustCraftStudy(days) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft || !a.craft.study) return;
    const ab = craft.abilities.find(x => x.id === a.craft.study.id); if (!ab) return;
    const r = craftStudyAddDays(days);
    if (r.short && typeof sheetAlert === 'function') sheetAlert(`Not enough money for the study fee. ${arcanaNoMoney(r.short)}`);
    arcanaSave();
}

// Add (or take back) study days, paying (or refunding) the daily fee. Stops on the day the money runs out.
export function craftStudyAddDays(days) {
    const a = currentCharacter?.arcana; const craft = currentCraft();
    const out = { added: 0, short: 0 };
    if (!a || !craft || !a.craft.study) return out;
    const ab = craft.abilities.find(x => x.id === a.craft.study.id); if (!ab) return out;
    const circle = CRAFT_CIRCLES[ab.circle];
    const had = Number(a.craft.study.days) || 0;
    const want = Math.max(0, Math.min(circle.cycle, had + Math.round(days)));
    if (want < had) { arcanaCharge(-(had - want) * circle.cost); a.craft.study.days = want; out.added = want - had; return out; }
    let d = had;
    while (d < want) {
        if (!arcanaCharge(circle.cost)) { out.short = circle.cost; break; }
        d++;
    }
    a.craft.study.days = d; out.added = d - had;
    return out;
}

export function cancelCraftStudy() {
    const a = arcanaState(); if (!a) return;
    a.craft.study = null;
    arcanaSave();
}

export function finishCraftStudy(passed) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft || !a.craft.study) return;
    const ab = craft.abilities.find(x => x.id === a.craft.study.id); if (!ab) return;
    const circle = CRAFT_CIRCLES[ab.circle];
    const paid = (Number(a.craft.study.days) || 0) * circle.cost;
    if (!passed) {
        a.craft.study.days = 0;
        arcanaLog(`${craft.name}: failed the Intelligence roll for ${ab.name} after a ${circle.cycle}-day cycle (${fmtDc(paid)}). Studying it again.`, { ability: ab.id });
        return arcanaSave();
    }
    learnCraftAbility(craft, ab, `after ${circle.cycle} days of study (${fmtDc(paid)})`);
}

export async function gainCraftByDuel(abilityId) {
    const craft = currentCraft(); if (!craft) return;
    const ab = craft.abilities.find(x => x.id === abilityId); if (!ab) return;
    if (!(await sheetConfirm(`Record that you defeated the High Master of ${craft.name} in a duel and gained ${ab.name}?`))) return;
    learnCraftAbility(craft, ab, 'by defeating the High Master in a duel');
}

export function learnCraftAbility(craft, ab, how) {
    const a = arcanaState();
    const wasComplete = craftCircleComplete(craft, a.craft.learned, ab.circle);
    a.craft.learned[ab.id] = { xpEarned: 0, at: new Date().toISOString() };
    a.craft.study = null;
    arcanaLog(`${craft.name}: learned ${ab.name} (${ordinal(ab.circle)} circle) ${how}. Earn ${CRAFT_CIRCLES[ab.circle].xp.toLocaleString('en-US')} XP using it before the next cycle.`, { ability: ab.id, circle: ab.circle });
    // Witches lose 2 Charisma on finishing each circle.
    if (craft.chaLoss && !wasComplete && craftCircleComplete(craft, a.craft.learned, ab.circle)) {
        const cha = currentCharacter.abilities.charisma;
        const before = Number(cha.score) || 10;
        const after = Math.max(3, before - craft.chaLoss);
        if (after !== before) {
            cha.score = after; cha.modifier = calculateModifier(after);
            safeSetVal('cha-score', after); safeSetVal('cha-mod', cha.modifier);
            arcanaLog(`Witchcraft: finishing the ${ordinal(ab.circle)} circle lowered Charisma ${before} → ${after}.`, { from: before, to: after });
        }
    }
    arcanaSave();
}

export async function forgetCraftAbility(abilityId) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft) return;
    const ab = craft.abilities.find(x => x.id === abilityId); if (!ab) return;
    if (!(await sheetConfirm(`Remove ${ab.name} from your learned abilities?`, 'Remove'))) return;
    delete a.craft.learned[abilityId];
    delete a.craft.uses[abilityId];
    arcanaSave();
}

export function addCraftMasteryXp() {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft) return;
    const pending = craftPendingMastery(craft, a.craft.learned); if (!pending) return;
    const input = document.getElementById('craft-mastery-xp');
    const amount = Math.max(0, Math.trunc(Number(input?.value) || 0));
    if (!amount) return;
    const rec = a.craft.learned[pending.id];
    const need = CRAFT_CIRCLES[pending.circle].xp;
    const before = Number(rec.xpEarned) || 0;
    rec.xpEarned = Math.min(need, before + amount);
    const used = rec.xpEarned - before;
    arcanaLog(`${craft.name}: +${used.toLocaleString('en-US')} mastery XP for ${pending.name} (${rec.xpEarned.toLocaleString('en-US')} / ${need.toLocaleString('en-US')}). These XP do not count toward your level.${rec.xpEarned >= need ? ' Mastered.' : ''}`, { ability: pending.id, xp: used });
    arcanaSave();
}

export function toggleCraftUse(abilityId, index) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft) return;
    const ab = craft.abilities.find(x => x.id === abilityId); if (!ab) return;
    const max = ab.uses || CRAFT_CIRCLES[ab.circle].uses;
    const used = Math.min(Number(a.craft.uses[abilityId]) || 0, max);
    const next = index < used ? index : Math.min(max, index + 1);
    if (next > 0) a.craft.uses[abilityId] = next; else delete a.craft.uses[abilityId];
    arcanaSave();
}

// New day resets daily abilities (and runes used today); a new week also weekly; a new month all.
export function resetCraftUses(period) {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft) return;
    const resets = { day: ['day'], week: ['day', 'week'], month: ['day', 'week', 'month'] }[period] || ['day'];
    craft.abilities.forEach(ab => { if (resets.includes(CRAFT_CIRCLES[ab.circle].per)) delete a.craft.uses[ab.id]; });
    a.craft.runesToday = 0;
    arcanaSave();
    if (typeof sheetToast === 'function') sheetToast(`${{ day: 'Daily', week: 'Daily and weekly', month: 'All' }[period] || 'Daily'} craft abilities are ready again. The calendar did not move.`);
}

// Called by the calendar when time passes (after the clock has moved): a new day refills the daily
// craft abilities and runes used today; crossing into a new week (7 days) or month (28 days) also
// refills the weekly and monthly ones. Returns the periods reset, e.g. ['day', 'week'].
export function arcanaTimePassed(days) {
    const n = Number(days) || 0;
    if (!currentCharacter || n <= 0) return [];
    const a = arcanaState(); const craft = currentCraft();
    if (!a || !craft) return [];
    const DAY = 86400;
    let nowDay = null;
    try { if (typeof calendarState === 'function') nowDay = Math.floor(Number(calendarState().t) / DAY); } catch (e) { nowDay = null; }
    const crossed = len => n >= len || (Number.isFinite(nowDay) && Math.floor(nowDay / len) !== Math.floor((nowDay - Math.ceil(n)) / len));
    if (n < 1 && !crossed(1)) return [];
    const periods = ['day'];
    if (crossed(7)) periods.push('week');
    if (crossed(28)) periods.push('month');
    const hadUses = Object.keys(a.craft.uses).length || a.craft.runesToday;
    craft.abilities.forEach(ab => { if (periods.includes(CRAFT_CIRCLES[ab.circle].per)) delete a.craft.uses[ab.id]; });
    a.craft.runesToday = 0;
    if (hadUses) arcanaSave(); else if (typeof debouncedSave === 'function') debouncedSave();
    return [];
}

export function adjustRunesToday(delta) {
    const a = arcanaState(); if (!a) return;
    a.craft.runesToday = Math.max(0, (Number(a.craft.runesToday) || 0) + delta);
    arcanaSave();
}

export function addCraftBookEntry() {
    const a = arcanaState(); if (!a) return;
    const input = document.getElementById('craft-book-input');
    const text = (input?.value || '').trim();
    if (!text) return;
    a.craft.book.push({ id: `bk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: text.slice(0, 300) });
    arcanaSave();
}

export function deleteCraftBookEntry(id) {
    const a = arcanaState(); if (!a) return;
    a.craft.book = a.craft.book.filter(e => e.id !== id);
    arcanaSave();
}

// Elementalists and illusionists are taught certain spells: add the ones the compendium has.
export function addTaughtSpells() {
    const a = arcanaState(); const craft = currentCraft(); if (!a || !craft || !craft.taughtSpells) return;
    const names = [...(craft.taughtSpells.all || []), ...((a.craft.detail && craft.taughtSpells[a.craft.detail]) || [])];
    const norm = s => String(s).toLowerCase().replace(/[’'`]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
    const byName = {};
    Object.values(GlobalSpellsDatabase).forEach(s => { if (s.casterType === 'arcane') byName[norm(s.name)] = s; });
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!Array.isArray(book.knownSpellIds)) book.knownSpellIds = [];
    const added = [], missing = [];
    names.forEach(n => {
        const sp = byName[norm(n)];
        if (!sp) { missing.push(n); return; }
        if (!book.knownSpellIds.includes(sp.id)) { book.knownSpellIds.push(sp.id); added.push(sp.name); }
    });
    if (added.length) arcanaLog(`${craft.name}: added taught spells to the spellbook: ${added.join(', ')}.`);
    const msg = document.getElementById('craft-taught-msg');
    if (typeof renderSpellbooks === 'function') renderSpellbooks();
    arcanaSave();
    const msg2 = document.getElementById('craft-taught-msg');
    if (msg2) msg2.textContent = added.length ? `Added: ${added.join(', ')}.` : (missing.length ? `Not in the compendium: ${missing.join(', ')}.` : 'Already in your spellbook.');
    void msg;
}

export function renderCraftCard() {
    const a = arcanaState();
    const craft = currentCraft();
    const c = a.craft;
    const level = arcaneLevel();
    const options = ['<option value="">None (not a disciple)</option>',
        ...Object.entries(SECRET_CRAFTS).map(([k, v]) => `<option value="${k}" ${c.order === k ? 'selected' : ''}>${escapeHtml(v.name)} · ${escapeHtml(v.order)}</option>`)].join('');

    let body = '';
    if (!craft) {
        body = `<p class="sub-caption">Seven secret orders work inside the Great School of Magic: Alchemy, Dracology, Elementalism, Illusionism, Necromancy, Cryptomancy and Witchcraft. Their disciples gain innate powers in five circles, from 5th level. Choose an order once a disciple has sponsored you.</p>`;
    } else {
        const learned = c.learned;
        const reached = craftCircleReached(craft, learned);
        const pending = craftPendingMastery(craft, learned);
        const detailHtml = craft.detail ? `
            <label class="arc-field"><span class="eyebrow">${escapeHtml(craft.detail.label)}</span>
                <select class="stat-input arc-input" data-on-change="setCraftField('detail', this.value)">
                    <option value="">Choose...</option>
                    ${craft.detail.options.map(o => `<option ${c.detail === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
                </select></label>` : '';

        // Study panel or what can be studied next
        let studyHtml = '';
        if (c.study) {
            const ab = craft.abilities.find(x => x.id === c.study.id);
            if (ab) {
                const circle = CRAFT_CIRCLES[ab.circle];
                const days = Number(c.study.days) || 0;
                const done = days >= circle.cycle;
                studyHtml = `
                <div class="arc-panel">
                    <div class="arc-row-head"><strong>Studying ${escapeHtml(ab.name)}</strong><span class="eyebrow">${ordinal(ab.circle)} circle</span></div>
                    <div class="xp-bar" style="margin: 8px 0 4px;"><div class="xp-bar-fill" style="width: ${Math.round(days / circle.cycle * 100)}%;"></div></div>
                    <div class="tally"><span>Day <strong>${days} / ${circle.cycle}</strong></span><span>Fee <strong>${fmtDc(circle.cost)}</strong> a day</span><span>Paid <strong>${fmtDc(days * circle.cost)}</strong> of ${fmtDc(circle.cycle * circle.cost)}</span></div>
                    <div class="arc-actions">${arcanaPayLine()}</div>
                    <div class="arc-actions">
                        ${done ? `<span class="sub-caption" style="margin: 0;">Roll d20 under Intelligence (${arcIntScore()}):</span>
                            <button type="button" class="btn btn-sm btn-accent" data-on-click="finishCraftStudy(true)">Learned</button>
                            <button type="button" class="btn btn-sm" data-on-click="finishCraftStudy(false)">Failed: study again</button>`
                        : `<button type="button" class="btn btn-sm" data-on-click="adjustCraftStudy(1)">+1 day</button>
                            <button type="button" class="btn btn-sm" data-on-click="adjustCraftStudy(7)">+7 days</button>
                            <button type="button" class="btn btn-sm" data-on-click="adjustCraftStudy(-1)">-1 day</button>`}
                        <button type="button" class="btn btn-sm btn-danger" data-on-click="cancelCraftStudy()" style="margin-left: auto;">Stop</button>
                    </div>
                </div>`;
            }
        }

        let masteryHtml = '';
        if (pending) {
            const need = CRAFT_CIRCLES[pending.circle].xp;
            const have = Number(learned[pending.id].xpEarned) || 0;
            masteryHtml = `
            <div class="arc-panel arc-warn">
                <div class="arc-row-head"><strong>Mastering ${escapeHtml(pending.name)}</strong><span class="eyebrow">${have.toLocaleString('en-US')} / ${need.toLocaleString('en-US')} XP</span></div>
                <div class="xp-bar" style="margin: 8px 0 6px;"><div class="xp-bar-fill" style="width: ${Math.round(have / need * 100)}%;"></div></div>
                <p class="sub-caption" style="margin: 0 0 8px;">XP earned using this ability go here instead of to your level (they are then lost). Until it is mastered its success chance is halved and no new study cycle can begin.</p>
                <div class="arc-actions"><input type="number" id="craft-mastery-xp" class="stat-input arc-input" min="0" placeholder="XP earned with it" style="max-width: 180px;" data-on-keydown="if (event.key === 'Enter') addCraftMasteryXp()">
                    <button type="button" class="btn btn-sm btn-accent" data-on-click="addCraftMasteryXp()">Add mastery XP</button></div>
            </div>`;
        }

        const circlesHtml = [1, 2, 3, 4, 5].map(n => {
            const circle = CRAFT_CIRCLES[n];
            const abs = craft.abilities.filter(x => x.circle === n);
            const rows = abs.map(ab => {
                const rec = learned[ab.id];
                const max = ab.uses || circle.uses;
                const used = Math.min(Number(c.uses[ab.id]) || 0, max);
                const block = craftStudyBlock(craft, ab);
                let status;
                if (rec) {
                    const s = craftSuccess(ab);
                    const pips = Array.from({ length: max }, (_, i) =>
                        `<button type="button" class="cast-pip${i < used ? ' spent' : ''}" data-on-click="toggleCraftUse('${jsStr(ab.id)}', ${i})" title="${i < used ? 'Used — click to un-mark' : 'Ready — click when used'}" aria-label="${escapeHtml(ab.name)} use ${i + 1}"></button>`).join('');
                    status = `<span class="arc-pct" title="${escapeHtml(s.notes.join('; ') || `${circle.base}% + 1% per level`)}">${s.pct}%</span>
                        <span class="cast-pips">${pips}</span><span class="eyebrow">${ab.uses ? `${ab.uses} a day` : circle.usesLabel}</span>
                        <button type="button" class="icon-btn danger" data-on-click="forgetCraftAbility('${jsStr(ab.id)}')" title="Remove ${escapeHtml(ab.name)}" aria-label="Remove ${escapeHtml(ab.name)}">${getIcon('close', 13)}</button>`;
                } else if (n === 5) {
                    const ready = craftCircleComplete(craft, learned, 4) && level >= circle.level && !craftPendingMastery(craft, learned);
                    status = ready ? `<button type="button" class="btn btn-sm" data-on-click="gainCraftByDuel('${jsStr(ab.id)}')">Defeated the High Master</button>`
                        : `<span class="eyebrow">By duel with the High Master · ${ordinal(circle.level)} level</span>`;
                } else {
                    status = block ? `<span class="eyebrow">${escapeHtml(block)}</span>`
                        : `<button type="button" class="btn btn-sm" data-on-click="startCraftStudy('${jsStr(ab.id)}')">Begin study</button>`;
                }
                return `
                <div class="arc-ability${rec ? ' learned' : ''}">
                    <div class="arc-row-head">
                        <button type="button" class="arc-name" data-on-click="this.closest('.arc-ability').classList.toggle('open')">${escapeHtml(ab.name)}</button>
                        <div class="arc-status">${status}</div>
                    </div>
                    <div class="arc-text">${escapeHtml(ab.text)}</div>
                </div>`;
            }).join('');
            return `
            <div class="arc-circle${n <= reached ? ' done' : ''}">
                <div class="arc-circle-head"><span class="note-col-title">${ordinal(n)} Circle</span>
                    <span class="eyebrow">From ${ordinal(circle.level)} level · ${circle.cycle} days × ${fmtDc(circle.cost)} · ${circle.xp.toLocaleString('en-US')} XP · ${circle.base}% + 1%/lvl</span></div>
                ${rows}
            </div>`;
        }).join('');

        const runesHtml = craft.runeLimit ? `
            <div class="arc-panel">
                <div class="arc-row-head"><strong>Runes used today</strong>
                    <span class="arc-actions" style="margin: 0;"><button type="button" class="btn btn-sm" data-on-click="adjustRunesToday(-1)">-</button><strong style="min-width: 24px; text-align: center;">${c.runesToday}</strong><button type="button" class="btn btn-sm" data-on-click="adjustRunesToday(1)">+</button></span></div>
                <p class="sub-caption" style="margin: 6px 0 0;">On a 01 now: ${escapeHtml(['a hurricane (24-mile radius, 1d12 hours)', 'a minor earthquake (12-mile radius)', 'a violent earthquake (36-mile radius)'][c.runesToday] || 'storm and earthquake; all magic fails 6d4 hours and the last rune used is forgotten')}.</p>
            </div>` : '';

        const taughtHtml = craft.taughtSpells ? `
            <div class="arc-actions"><button type="button" class="btn btn-sm" data-on-click="addTaughtSpells()">Add taught spells to spellbook</button><span id="craft-taught-msg" class="sub-caption" style="margin: 0;"></span></div>` : '';

        const bookHtml = `
            <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">${escapeHtml(craft.bookName)}</span><span class="eyebrow">formulas, runes, ceremonies, dragons met...</span></div>
            <div class="arc-book">${c.book.map(e => `<div class="arc-book-row"><span>${escapeHtml(e.text)}</span><button type="button" class="icon-btn danger" data-on-click="deleteCraftBookEntry('${jsStr(e.id)}')" aria-label="Delete">${getIcon('close', 13)}</button></div>`).join('') || '<div class="ledger-note">Nothing recorded yet.</div>'}</div>
            <div class="arc-actions"><input type="text" id="craft-book-input" aria-label="Add an entry to ${escapeHtml(craft.bookName)}" class="stat-input arc-input" placeholder="Add an entry" style="flex: 1;" data-on-keydown="if (event.key === 'Enter') addCraftBookEntry()"><button type="button" class="btn btn-sm" data-on-click="addCraftBookEntry()">Add</button></div>`;

        body = `
            <div class="tally" style="margin: 10px 0;">
                <span>Circle <strong>${reached ? ordinal(reached) : '—'}</strong></span>
                <span>Abilities <strong>${Object.keys(learned).filter(id => craft.abilities.some(x => x.id === id)).length} / ${craft.abilities.length}</strong></span>
                <span>Disciple level <strong>${toRoman(level)}</strong></span>
            </div>
            <details class="arc-rules">
                <summary>Order background &amp; study requirements</summary>
                <p class="sub-caption">${escapeHtml(craft.summary)}</p>
                ${craft.notes.map(n => `<p class="sub-caption arc-note">${escapeHtml(n)}</p>`).join('')}
            </details>
            ${typeof gazHighMasterHtml === 'function' ? gazHighMasterHtml(c.order, c.detail) : ''}
            <div class="arc-fields">
                <label class="arc-field"><span class="eyebrow">Sponsor</span><input type="text" class="stat-input arc-input" value="${escapeHtml(c.sponsor || '')}" placeholder="Who vouched for you" data-on-change="setCraftField('sponsor', this.value)"></label>
                ${detailHtml}
            </div>
            <div class="arc-actions">
                <span class="eyebrow">Refill uses (no time passes)</span>
                <button type="button" class="btn btn-sm" data-on-click="resetCraftUses('day')" title="Daily abilities${craft.runeLimit ? ' and runes used today' : ''} are ready again; the calendar does not move">Daily</button>
                <button type="button" class="btn btn-sm" data-on-click="resetCraftUses('week')" title="Daily and weekly abilities are ready again; the calendar does not move">Daily and weekly</button>
                <button type="button" class="btn btn-sm" data-on-click="resetCraftUses('month')" title="Every ability is ready again; the calendar does not move">All</button>
            </div>
            <p class="sub-caption" data-help="craft-refill" style="margin: 4px 0 0;">Moving the calendar (+ Day, Rest a day) refills them by itself: daily each day, weekly at each new week, monthly at each new month.</p>
            ${studyHtml}${masteryHtml}${runesHtml}
            ${circlesHtml}
            ${taughtHtml}
            ${bookHtml}
            <details class="arc-rules"><summary>How the crafts work</summary><ul>${CRAFT_RULES.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul></details>`;
    }

    return `
    <div class="card" id="arcana-craft-card">
        <div class="panel-head">
            <h2>Secret Craft</h2>
            <select class="stat-input arc-input" style="max-width: min(100%, 25rem);" data-on-change="setCraftOrder(this.value)" aria-label="Secret order">${options}</select>
        </div>
        ${body}
        <div class="arc-source">${escapeHtml(GAZ3)}, pp. 69-76${craft ? ` (${escapeHtml(craft.name)} p. ${craft.page})` : ''}</div>
    </div>`;
}

// A course is finished on reaching the next level.
export function checkCourseCompletion() {
    const a = arcanaState(); if (!a || !a.school.current) return false;
    const cur = a.school.current;
    if (Number(currentCharacter.level) > Number(cur.startLevel)) {
        const course = SCHOOL_COURSES.find(x => x.id === cur.id);
        a.school.done.push({ id: cur.id, level: Number(currentCharacter.level) });
        a.school.current = null;
        arcanaLog(`Great School: completed the course ${course ? course.name : cur.id} on reaching level ${currentCharacter.level}.`, { course: cur.id });
        if (typeof debouncedSave === 'function') debouncedSave();
        return true;
    }
    return false;
}

export function setSchoolField(field, value) {
    const a = arcanaState(); if (!a) return;
    const before = a.school[field];
    a.school[field] = String(value || '').slice(0, 200);
    if (field === 'status' && before !== value) {
        const label = { student: 'Enrolled at the Great School of Magic', graduate: 'Graduated from the Great School of Magic', '': 'Left the Great School of Magic' }[value];
        if (label) arcanaLog(`${label}.`);
    }
    arcanaSave();
}

export function startCourse() {
    const a = arcanaState(); if (!a) return;
    const id = document.getElementById('school-course-select')?.value;
    const course = SCHOOL_COURSES.find(x => x.id === id); if (!course || a.school.current) return;
    if (a.school.nextCourse===id) delete a.school.nextCourse;
    a.school.current = { id, startLevel: Number(currentCharacter.level) || 1, at: new Date().toISOString() };
    arcanaLog(`Great School: began the course ${course.name}.`, { course: id });
    arcanaSave();
}

export function finishCourseNow() {
    const a = arcanaState(); if (!a || !a.school.current) return;
    const course = SCHOOL_COURSES.find(x => x.id === a.school.current.id);
    a.school.done.push({ id: a.school.current.id, level: Number(currentCharacter.level) });
    a.school.current = null;
    arcanaLog(`Great School: completed the course ${course ? course.name : ''} (marked by hand).`);
    arcanaSave();
}

export function dropCourse() {
    const a = arcanaState(); if (!a) return;
    a.school.current = null;
    arcanaSave();
}

export async function removeCompletedCourse(index) {
    const a = arcanaState(); if (!a) return;
    if (!(await sheetConfirm('Remove this completed course?', 'Remove'))) return;
    a.school.done.splice(index, 1);
    arcanaSave();
}

export function setCompanionField(field, value) {
    const a = arcanaState(); if (!a) return;
    a.school.companion[field] = String(value ?? '').slice(0, 200);
    arcanaSave();
}

export function toggleSpellCombination(on) {
    const a = arcanaState(); if (!a) return;
    a.school.useCombination = Boolean(on);
    if (typeof renderSpellbooks === 'function') renderSpellbooks();
    arcanaSave();
}

export function renderSchoolCard() {
    const a = arcanaState();
    const s = a.school;
    const level = arcaneLevel();
    const charLevel = Number(currentCharacter.level) || 1;
    const status = s.status || '';
    const tuition = 5 * charLevel;
    const weeks = 3 + charLevel + 1;
    const doneIds = s.done.map(x => x.id);
    const available = SCHOOL_COURSES.filter(c => c.repeatable || !doneIds.includes(c.id));

    const currentHtml = s.current ? (() => {
        const c = SCHOOL_COURSES.find(x => x.id === s.current.id);
        return `
        <div class="arc-panel">
            <div class="arc-row-head"><strong>Taking ${escapeHtml(c ? c.name : s.current.id)}</strong><span class="eyebrow">Finished on reaching level ${Number(s.current.startLevel) + 1}</span></div>
            <p class="sub-caption" style="margin: 6px 0;">${escapeHtml(c ? c.text : '')}</p>
            <div class="arc-actions"><button type="button" class="btn btn-sm" data-on-click="finishCourseNow()">Mark finished</button><button type="button" class="btn btn-sm btn-danger" data-on-click="dropCourse()">Drop course</button></div>
        </div>`;
    })() : (status === 'student' ? `
        <div class="arc-actions">
            <select id="school-course-select" class="stat-input arc-input" style="max-width: 260px;">${available.map(c => `<option value="${c.id}" ${a.school.nextCourse===c.id?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select>
            <button type="button" class="btn btn-sm btn-accent" data-on-click="startCourse()">Begin course</button>
            <span class="sub-caption" style="margin: 0;">One course at a time, learned by your next level.</span>
        </div>` : `<p class="sub-caption">Courses are taught to students of the School alongside their training.</p>`);

    const doneHtml = s.done.length ? s.done.map((d0, i) => {
        const c = SCHOOL_COURSES.find(x => x.id === d0.id);
        if (!c) return '';
        let extra = '';
        if (c.id === 'meditation') extra = `<div class="arc-extra">Current bonus: <strong>+${meditationBonus(level)}</strong> to one Intelligence check after an hour of meditation.</div>`;
        if (c.id === 'agility') extra = `<div class="arc-extra">Cast while walking: roll d20 ≤ <strong>${Number(currentCharacter.abilities?.dexterity?.score) || 10}</strong> (Dexterity).</div>`;
        if (c.id === 'combination') extra = `<label class="arc-extra arc-check"><input type="checkbox" ${s.useCombination !== false ? 'checked' : ''} data-on-change="toggleSpellCombination(this.checked)"> Use Spell Combination in the spellbook (prepare by total spell levels)</label>`;
        if (c.id === 'companion') {
            const comp = s.companion;
            const ast = clampInt(comp.asterisks, 0, 9, 0);
            const chance = Math.max(0, 2 * level - 10 * ast);
            const hd = Math.max(1, Math.floor((arcIntScore() - 10) / 2));
            extra = `
            <div class="arc-extra">Chance at the full moon: <strong>${chance}%</strong> (2% per level, -10% per asterisk). A companion has <strong>${level} hp</strong> and up to <strong>${hd} HD</strong>.</div>
            <div class="arc-fields">
                <label class="arc-field"><span class="eyebrow">Companion</span><input type="text" class="stat-input arc-input" value="${escapeHtml(comp.name || '')}" placeholder="Name" data-on-change="setCompanionField('name', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Creature</span><input type="text" class="stat-input arc-input" value="${escapeHtml(comp.creature || '')}" placeholder="e.g. black cat, gremlin" data-on-change="setCompanionField('creature', this.value)"></label>
                <label class="arc-field arc-narrow"><span class="eyebrow">Asterisks</span><input type="number" min="0" max="9" class="stat-input arc-input" value="${ast}" data-on-change="setCompanionField('asterisks', this.value)"></label>
                <label class="arc-field arc-narrow"><span class="eyebrow">Int</span><input type="number" min="9" max="18" class="stat-input arc-input" value="${escapeHtml(comp.int || '')}" placeholder="9-18" data-on-change="setCompanionField('int', this.value)"></label>
                <label class="arc-field arc-narrow"><span class="eyebrow">HP</span><input type="number" min="0" class="stat-input arc-input" value="${escapeHtml(comp.hp || '')}" placeholder="${level}" data-on-change="setCompanionField('hp', this.value)"></label>
            </div>`;
        }
        return `
        <div class="arc-ability learned">
            <div class="arc-row-head">
                <button type="button" class="arc-name" data-on-click="this.closest('.arc-ability').classList.toggle('open')">${escapeHtml(c.name)}</button>
                <div class="arc-status"><span class="eyebrow">Level ${toRoman(d0.level || 1)}</span><button type="button" class="icon-btn danger" data-on-click="removeCompletedCourse(${i})" aria-label="Remove">${getIcon('close', 13)}</button></div>
            </div>
            <div class="arc-text">${escapeHtml(c.text)}</div>
            ${extra}
        </div>`;
    }).join('') : '<div class="ledger-note">No courses completed yet.</div>';

    return `
    <div class="card" id="arcana-school-card">
        <div class="panel-head">
            <h2>Great School of Magic</h2>
            <select class="stat-input arc-input" style="max-width: 240px;" data-on-change="setSchoolField('status', this.value)" aria-label="School status">
                <option value="" ${!status ? 'selected' : ''}>Not enrolled</option>
                <option value="student" ${status === 'student' ? 'selected' : ''}>Student</option>
                <option value="graduate" ${status === 'graduate' ? 'selected' : ''}>Graduate (licensed wizard)</option>
            </select>
        </div>
        <div class="arc-fields">
            <label class="arc-field"><span class="eyebrow">Master</span><input type="text" class="stat-input arc-input" value="${escapeHtml(s.master || '')}" placeholder="Your teacher" data-on-change="setSchoolField('master', this.value)"></label>
        </div>
        ${typeof gazPersonLinkHtml === 'function' ? `<div class="gaz-arcana-line"><span class="eyebrow">Grand Master</span> ${gazPersonLinkHtml(GAZ_GRAND_MASTER)}</div>${gazNameKey(s.master) === gazNameKey(GAZ_GRAND_MASTER) ? '' : gazMaybeLinkHtml(s.master)}` : ''}
        ${status === 'student' ? `<div class="tally" style="margin: 10px 0;"><span>Tuition <strong>${fmtDc(tuition)}</strong> a day</span><span>Training for level ${charLevel + 1} <strong>${weeks} weeks</strong> at least</span></div>
            <p class="sub-caption">Tuition is 5 gp a day per level and covers teaching, room, board, the laboratory and library. Your master trains you for each new level (three weeks plus one per level gained) and teaches you at least one spell.</p>` : ''}
        ${status === 'graduate' ? `<p class="sub-caption">Graduates pass the final ordeal in the School's dungeons and receive the diploma of wizardry, the key to Glantrian nobility. They study on their own from now on.</p>` : ''}
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Courses</span></div>
        ${currentHtml}
        ${doneHtml}
        <div class="arc-source">${escapeHtml(GAZ3)}, pp. 58-63</div>
    </div>`;
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    craftStudyBlock, setCraftOrder, setCraftField, startCraftStudy, adjustCraftStudy, craftStudyAddDays,
    cancelCraftStudy, finishCraftStudy, gainCraftByDuel, learnCraftAbility, forgetCraftAbility,
    addCraftMasteryXp, toggleCraftUse, resetCraftUses, arcanaTimePassed, adjustRunesToday,
    addCraftBookEntry, deleteCraftBookEntry, addTaughtSpells, renderCraftCard, checkCourseCompletion,
    setSchoolField, startCourse, finishCourseNow, dropCourse, removeCompletedCourse, setCompanionField,
    toggleSpellCombination, renderSchoolCard
});
