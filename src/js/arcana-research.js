import { warriorResearchAllowed, warriorProgress } from './warrior-rules.js';
import { warriorTranscription } from './warrior.js';
import { campaignRule } from './campaign-rules.js';
import { deskHtml, projectDeskHtml, recordDiscovery, libraryDeskHtml } from './arcana-desk.js';
import { gameDateText } from './calendar.js';
import { inheritGearUpgrade } from './gear-rules.js';
// js/arcana-research.js — spell research and enchanting (GAZ3, Rules Cyclopedia): projects, the
// days and gold they take, their outcome, what they add to the inventory or spellbook, and the
// wizard's library.

import { findForgeTarget, finishRecharge } from './forge-options.js';
import { afterEquipChange, syncPaperdollUI } from './paperdoll.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { clampInt, debouncedSave, escapeHtml, jsStr, sheetAlert, sheetConfirm, sheetToast } from './state.js';
import { renderSpellbooks } from './magic.js';
import { addCatalogueItemToInventory, buildForgeItem } from './catalogue.js';
import { editInventoryItem, itemForm, renderItemForm } from './item-editor.js';
import { syncInventoryUI } from './inventory.js';
import { GAZ3, RESEARCH_MATERIALS, RESEARCH_RULES, RESEARCH_TIME_LIMITS } from './arcana-data.js';
import {
    arcanaShows, arcanaState, arcaneLevel, arcIntScore, bookStudyDays, bookValue, ENCHANT_RULES,
    enchantRule, fmtDc, isArcaneCharacter, isArcaneWarrior, libraryBooksValue, libraryMinimum,
    libraryTotal, meditationBonus, ordinal, RESEARCH_KINDS, researchableSpells, researchBase,
    researchBaseList, researchCalc, researchGoldFor, researchItemName, schoolHasCourse,
    weaponEnchantStats
} from './arcana-rules.js';
import { arcanaCharge, arcanaLog, arcanaNoMoney, arcanaPayLine, arcanaSave } from './arcana.js';
import { awardRawXp } from './dominion.js';
import { holdingsPay } from './holdings.js';
import { switchTab } from './app.js';
import { notesFormModal } from './notes.js';


// GAZ3's wizard XP is on by default for wizards; arcane warriors earn XP as fighters.
export function wizardXpOn() {
    if (campaignRule('wizardXp')) return campaignRule('wizardXp')==='on';
    const a = arcanaState();
    return a && a.wizardXp !== undefined ? Boolean(a.wizardXp) : !isArcaneWarrior();
}

export function setWizardXp(on) {
    const a = arcanaState(); if (!a) return;
    a.wizardXp = Boolean(on);
    arcanaSave();
}

export function addResearchProject(kind, design = null) {
    if (!warriorResearchAllowed(currentCharacter)) { sheetAlert('Independent research requires MU 9.'); return; }
    const a = arcanaState(); if (!a) return;
    // counting 'auto': the days count by themselves as time passes on the calendar (unless paused).
    const base = { id: `rs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, kind, name: '', status: 'active', material: 3, interruptions: 0, days: 0, gold: 0, counting: campaignRule('research') || 'auto', paused: false, created: new Date().toISOString() };
    if (kind === 'spell') Object.assign(base, { level: 1, source: 'book', spellId: '', isNew: false, radiance: false });
    if (kind === 'item') Object.assign(base, { effects: '', charges: 0, permanent: true, timeLimit: 0, restrictions: 0, madeBefore: false });
    if (kind === 'weapon') Object.assign(base, { price: 10, enc: 60, damage: '1d8', range: 0, plus: 1, material: 3 });
    if (kind === 'armour') Object.assign(base, { price: 60, enc: 500, ac: 3, plus: 1, material: 3 });
    if (design) Object.assign(base, design);
    base.startedOn = gameDateText();
    a.research.push(base);
    arcanaSave();
}

export function updateResearch(id, field, value) {
    const a = arcanaState(); if (!a) return;
    const p = a.research.find(x => x.id === id); if (!p) return;
    if (['isNew', 'radiance', 'permanent', 'madeBefore', 'meditated'].includes(field)) p[field] = Boolean(value);
    else if (field === 'name' || field === 'effects' || field === 'damage') p[field] = String(value || '').slice(0, 120);
    else if (field === 'writingDays') p.writingDays = Math.max(1,Math.round(Number(value)||1));
    else if (field === 'counting') p.counting = value === 'hand' ? 'hand' : 'auto';
    else if (field === 'source') {
        // A spell from the rules (common chance) or one of your own (new spell chance).
        p.source = value === 'new' ? 'new' : 'book';
        p.isNew = p.source === 'new';
        if (p.isNew) { p.spellId = ''; }
        else if (p.spellId) applyResearchSpell(p, p.spellId);
    }
    else if (field === 'spellId') applyResearchSpell(p, value);
    else if (field === 'baseId') {
        // The weapon or armour being enchanted: its price and encumbrance give the cost (GAZ3 p. 65).
        p.baseId = String(value || '');
        const base = researchBase(p);
        if (base) {
            // GAZ3: a dagger is enchanted as a short sword.
            const priced = p.kind === 'weapon' && base.id === 'dagger' ? (researchBaseList('weapon').find(b => b.id === 'sword_short') || base) : base;
            p.price = priced.price; p.enc = priced.enc;
            if (p.kind === 'weapon') { const s = weaponEnchantStats(window.GlobalWeaponsDatabase?.[priced.id]); p.damage = s.damage; p.range = s.range; }
            else if (base.armour) p.ac = base.armour.isShield || base.armour.baseAC === null || base.armour.baseAC === undefined ? 0 : Number(base.armour.baseAC);
        }
    }
    else if (field === 'days') {
        const want = Math.max(0, Math.round(Number(value) || 0));
        const before = Number(p.days) || 0;
        if (!setResearchDays(p, want) && typeof sheetAlert === 'function') {
            const need = researchGoldFor(p, want) - researchGoldFor(p, before);
            sheetAlert(`Not enough money for ${want - before} more day${want - before > 1 ? 's' : ''} of research. ${arcanaNoMoney(need)}`);
        }
    }
    else if (field === 'paused') { p.paused = Boolean(value); if (!p.paused) p.pausedReason = ''; }
    else p[field] = Number(value) || 0;
    arcanaSave();
}

export function applyResearchSpell(p, spellId) {
    const s = (GlobalSpellsDatabase || {})[spellId];
    if (!s) { p.spellId = ''; return; }
    Object.assign(p, { spellId: s.id, name: s.name, level: clampInt(s.level, 1, 9, 1), radiance: s.casterType === 'radiance', isNew: false, source: 'book' });
}

// Moving the days worked pays (or refunds) the difference. Returns false, changing nothing,
// when the money is not there.
export function setResearchDays(p, days) {
    const next = Math.max(0, Math.round(days));
    const before = Math.max(0, Number(p.days) || 0);
    if (!Number.isFinite(next) || next===before) return next===before;
    const paid = Number(p.gold) || 0;
    const difference = researchGoldFor(p,next) - researchGoldFor(p,before);
    const cost = next < before ? Math.max(-paid,difference) : Math.min(difference,Math.max(0,Math.round(researchCalc(p).cost)-paid));
    if (!arcanaCharge(cost)) return false;
    p.gold = Math.max(0, (Number(p.gold) || 0) + cost);
    p.days = next;
    const payments = p.payments ||= [];
    const last = payments.at(-1), date = gameDateText();
    if (last && last.date===date && last.to===before && next>before && last.to>last.from) {
        last.to=next;
        last.cost+=cost;
    } else payments.push({date,from:before,to:next,cost});
    if (cost > 0 && p.pausedReason === 'money') { p.pausedReason = ''; }
    return true;
}

// Work up to n more days, one at a time, until the money runs out. Returns the days worked.
export function researchWorkDays(p, n, cap = Infinity) {
    let done = 0;
    while (done < n && (Number(p.days) || 0) < cap) {
        if (!setResearchDays(p, (Number(p.days) || 0) + 1)) break;
        done++;
    }
    return done;
}

export async function workResearchDay(id, days = 1) {
    const a = arcanaState(); if (!a) return;
    const p = a.research.find(x => x.id === id); if (!p) return;
    const limit = researchCalc(p).days;
    days = Math.max(0,Math.min(days,limit-(Number(p.days)||0)));
    const done = researchWorkDays(p, days, limit);
    arcanaSave();
    if (done < days && typeof sheetAlert === 'function') await sheetAlert(`${done ? `Only ${done} day${done > 1 ? 's' : ''} could be paid for. ` : ''}Not enough money for another day of research (1,000 gp). ${arcanaNoMoney(1000)}`);
}

// Calendar hook (js/calendar.js advanceTime): projects counted automatically gain the days
// that passed, up to the time needed; then they wait for the DM's roll.
// skip: keys of projects the player unticked for this stretch of time.
export function researchTimePassed(days, skip = []) {
    if (!warriorResearchAllowed(currentCharacter)) return [];
    const a = currentCharacter?.arcana;
    const n = Math.floor(Number(days) || 0);
    if (!a || !Array.isArray(a.research) || n <= 0) return [];
    const notes = [];
    a.research.filter(p => p.status === 'active' && p.counting !== 'hand' && !p.paused && !skip.includes(`research:${p.id}`)).forEach(p => {
        const need = researchCalc(p).days;
        const had = Math.max(0, Number(p.days) || 0);
        if (had >= need) return;
        const want = Math.min(n, need - had);
        const add = researchWorkDays(p, want, need);
        const what = p.name || RESEARCH_KINDS[p.kind];
        const paid = Number(p.gold) || 0;
        if (add) notes.push(p.days >= need ? `research on ${what} done (${p.days} days): ask the DM for the roll` : `+${add} day${add > 1 ? 's' : ''} of research on ${what} (${p.days} of ${need})`);
        if (add < want) {
            p.paused = true; p.pausedReason = 'money';
            notes.push(`money ran out: research on ${what} paused at day ${p.days} (${fmtDc(paid)} spent so far)`);
        }
    });
    if (notes.length && typeof debouncedSave === 'function') debouncedSave();
    return notes;
}

export function resolveResearch(id, success) {
    if (!warriorResearchAllowed(currentCharacter)) { sheetAlert('Independent research requires MU 9.'); return; }
    const a = arcanaState(); if (!a) return;
    const p = a.research.find(x => x.id === id); if (!p) return;
    if (p.status !== 'active') return;
    const calc = researchCalc(p);
    if (success && isArcaneWarrior() && p.kind==='spell' && Number(p.level)>warriorProgress(currentCharacter).cap) {
        sheetAlert('The spell exceeds your Intelligence limit.'); return;
    }
    if (success && p.kind==='spell' && !p.name?.trim()) {
        sheetAlert('Choose a spell or give your new spell a name before recording a discovery.');
        return;
    }
    if (!success) delete p.passedChecks;
    if (success && p.forge?.upgrade && !p.itemAdded) {
        const original = findForgeTarget(currentCharacter, p.forge.upgrade);
        if (!original || !currentCharacter.inventory.includes(original) || Number(original.qty ?? 1) !== 1 || p.forge.item.container) {
            sheetAlert('Return the original item to inventory as a single item before completing its upgrade.');
            return;
        }
    }
    if (success && p.forge?.recharge && !p.itemAdded) {
        if (!finishRecharge(currentCharacter, p.forge.recharge)) {
            sheetAlert('The original item or power could not be found. Restore it before finishing this project.');
            return;
        }
        p.itemAdded = p.forge.recharge.key;
        syncInventoryUI();
        syncPaperdollUI();
    }
    p.status = success ? 'success' : 'failed';
    p.resolvedAt = new Date().toISOString();
    const what = p.name || RESEARCH_KINDS[p.kind];
    let extra = '';
    // GAZ3 p. 66: 10% of the gold spent on a discovered spell goes into your own library (once per project).
    if (success && p.kind === 'spell') {
        if (isArcaneWarrior()) {
            warriorTranscription(currentCharacter,p);
            extra+=' Complete transcription in Spell studies.';
        } else extra += addResearchedSpell(p);
    }
    if (success && a.library.own && p.kind === 'spell' && !p.libraryAdded && p.discoveredId && !a.library.countedSpells?.includes(p.discoveredId)) {
        const add = addSpellToLibraryValue(Number(p.gold) || calc.cost);
        p.libraryAdded = add;
        (a.library.countedSpells ||= []).push(p.discoveredId);
        extra += ` Library value +${fmtDc(add)}.`;
    }
    let madeUid = null;
    if (success && p.kind !== 'spell' && !p.itemAdded) {
        const idx = addResearchedItem(p);
        const made = idx >= 0 ? currentCharacter.inventory[idx] : null;
        if (p.forge?.item?.container && idx < 0) {
            p.itemAdded = currentCharacter.bagsOfHolding.at(-1)?.id;
            extra += ' Added to Bags of Holding.';
        }
        if (made) {
            p.itemAdded = made.uid;
            madeUid = made.uid;
            const place = a.facilities?.find(l=>l.id===p.plan?.lab);
            const story = made.story ||= {};
            if (!p.forge?.upgrade) {
                story.creator ||= currentCharacter.name || '';
                story.date ||= gameDateText();
                story.place ||= place?.place || '';
            }
            const outcome = p.passedChecks ? 'Partial enchantment' : 'Enchanted';
            story.history = [story.history,[gameDateText(),outcome,what,place?.name,fmtDc(p.gold),p.plan?.result].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
            extra += ` ${made.name} added to the inventory.`;
        }
    }
    arcanaLog(`Research ${success ? 'succeeded' : 'failed'}: ${what} (${RESEARCH_KINDS[p.kind]}), ${p.days || 0} days, ${fmtDc(p.gold || 0)} spent.${extra}`, { kind: p.kind, success });
    // Award the experience (GAZ3 p. 60), once per project.
    // A reopened project is only topped up to its full value, never paid twice.
    const xp = Math.max(0, (success ? calc.xpSuccess : calc.xpFail) - (Number(p.xpAwarded) || 0));
    if (wizardXpOn() && xp > 0 && typeof awardRawXp === 'function') {
        const why = p.kind === 'spell'
            ? `${p.isNew ? 'Researched a new' : 'Rediscovered a common'} ${ordinal(clampInt(p.level, 1, 9, 1))}-level spell: ${what}`
            : `${success ? 'Enchanted' : 'Failed to enchant'} ${what} (${fmtDc(calc.spentForXp)} spent${success ? '' : ', 1/10'})`;
        p.xpAwarded = (Number(p.xpAwarded) || 0) + (Number(awardRawXp(xp, why)) || 0);
    }
    recordDiscovery(a,p,calc);
    arcanaSave();
    if (typeof renderSpellbooks === 'function') renderSpellbooks();
    if (!success && typeof sheetToast === 'function') sheetToast(`Research on ${what} failed.`, { action: 'Try again', onAction: () => retryResearch(id), ms: 10000 });
    if (madeUid) {
        if (typeof syncInventoryUI === 'function') { try { syncInventoryUI(); } catch (e) { console.error(e); } }
        if (typeof sheetToast === 'function') sheetToast(p.forge?.upgrade ? `${researchItemName(p)} upgraded.` : `${researchItemName(p)} added to your inventory (Backpack).`, { action: p.kind === 'item' ? 'Set it up' : 'Open it', onAction: () => setUpResearchedItem(madeUid), ms: 10000 });
    }
}

// ---- What a finished enchantment puts into the inventory ----------------------------------
export function setEnchantRule(rule) {
    const a = arcanaState(); if (!a) return;
    a.enchantRule = rule === 'gaz3' ? 'gaz3' : 'revised';
    arcanaSave();
}

// Returns the inventory index of the new item, or -1.
export function addResearchedItem(p) {
    if (typeof addCatalogueItemToInventory !== 'function' || p.kind === 'spell') return -1;
    if (p.forge) {
        const { draft, checks } = p.forge;
        const partial = p.passedChecks > 0 && p.passedChecks < checks.length;
        const kept = p.passedChecks - (checks[0]?.base ? 1 : 0);
        const item = partial ? buildForgeItem({ ...draft, powers: draft.powers.slice(0, kept) })
            : JSON.parse(JSON.stringify(p.forge.item));
        if (p.name && (!partial || p.name !== p.forge.item.name)) item.name = p.name;
        if (p.forge.upgrade) {
            const old = findForgeTarget(currentCharacter, p.forge.upgrade);
            const index = currentCharacter.inventory.indexOf(old);
            if (index < 0) return -1;
            const upgraded = { ...item, forgeKey: old.forgeKey, id: old.id, uid: old.uid || old.forgeKey,
                location: old.location, duKey: old.duKey, forTrade: old.forTrade, qty: 1 };
            inheritGearUpgrade(old,upgraded);
            if (old.artifact) upgraded.artifact = old.artifact;
            currentCharacter.inventory[index] = upgraded;
            afterEquipChange();
            return index;
        }
        return addCatalogueItemToInventory(item, { place: 'Backpack' });
    }
    const calc = researchCalc(p);
    const base = researchBase(p);
    const plus = clampInt(p.plus, 1, 5, 1);
    const item = { catalogId: 'research_' + p.kind, name: researchItemName(p), magic: true, enchantCost: calc.cost, cost: calc.cost * 2,
        source: `Made by ${currentCharacter?.name || 'the character'} (research)` };
    if (p.kind === 'weapon') Object.assign(item, { category: 'weapon', magicBonus: plus, weight: Number(p.enc) || 0, ...(base ? { weaponId: base.id } : {}), desc: `Enchanted to +${plus}.` });
    else if (p.kind === 'armour') {
        const a = base?.armour;
        if (a && a.isShield) Object.assign(item, { category: 'equipment', isShield: true, slot: 'offHand', acBonus: a.acBonus || 1 });
        else Object.assign(item, { category: 'equipment', isArmor: true, slot: 'armor', ...(a ? { baseAC: a.baseAC } : {}) });
        Object.assign(item, { magicBonus: plus, weight: Number(p.enc) || 0, desc: `Enchanted to +${plus}.` });
    } else {
        const levels = String(p.effects || '').split(/[,;\s]+/).map(Number).filter(n => n >= 1 && n <= 9);
        const limit = (RESEARCH_TIME_LIMITS[clampInt(p.timeLimit, 0, 4, 0)] || {}).label || '';
        Object.assign(item, { category: 'equipment', weight: 0,
            desc: `${levels.length ? `Effects of spell level ${levels.join(', ')}. ` : ''}${p.permanent ? 'Permanent.' : `${clampInt(p.charges, 0, 999, 0)} charges.`}${p.timeLimit ? ` ${limit}.` : ''}` });
        if (!p.permanent && Number(p.charges) > 0) item.charges = clampInt(p.charges, 1, 999, 1);
    }
    return addCatalogueItemToInventory(item, { quiet: true });
}

// Open the new item in the item window so its powers can be set up.
export function setUpResearchedItem(uid) {
    const inv = currentCharacter?.inventory || [];
    const idx = inv.findIndex(x => x.uid === uid);
    if (idx < 0 || typeof editInventoryItem !== 'function') return;
    if (typeof switchTab === 'function') { try { switchTab('tab-inventory'); } catch (e) { /* stay */ } }
    editInventoryItem(idx);
    if (typeof itemForm !== 'undefined' && itemForm) {
        itemForm.magic = true;
        itemForm.note = 'Made by research and added to your inventory. Choose what it is and where it is worn, and set what it does on the sheet, then save.';
        if (typeof renderItemForm === 'function') renderItemForm();
    }
}

// A failed project stays in the finished list; trying again starts a new attempt with the same
// settings, from day 1 and paying the full cost again (GAZ3 p. 64).
export function retryResearch(id) {
    const a = arcanaState(); if (!a) return;
    const p = a.research.find(x => x.id === id); if (!p) return;
    const keep = ['damage','range','ac','plan','forge', 'kind', 'name', 'material', 'counting', 'level', 'source', 'spellId', 'isNew', 'radiance', 'effects', 'charges', 'permanent', 'timeLimit', 'restrictions', 'madeBefore', 'price', 'enc', 'plus', 'meditated', 'baseId'];
    const next = { id: `rs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, status: 'active', interruptions: 0, days: 0, gold: 0, paused: false, created: new Date().toISOString(), attempt: (Number(p.attempt) || 1) + 1 };
    keep.forEach(k => { if (p[k] !== undefined) next[k] = JSON.parse(JSON.stringify(p[k])); });
    if (!next.counting) next.counting = 'auto';
    if (p.kind === 'spell') next.failures = clampInt(p.failures, 0, 99, 0) + 1;     // +5% per failure (RC)
    if (next.plan) { delete next.plan.result; delete next.plan.checkNotes; }
    next.startedOn = gameDateText();
    next.requirements = (p.requirements || []).map(r=>({...r,used:0}));
    p.retried = true;
    a.research.push(next);
    arcanaLog(`Research: trying again on ${p.name || RESEARCH_KINDS[p.kind]} (attempt ${next.attempt}).`, { kind: p.kind });
    arcanaSave();
}

// A successful spell goes into the spellbook: the compendium spell if it exists, else a custom entry.
export function addResearchedSpell(p) {
    if (!p.name?.trim()) return '';
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!Array.isArray(book.knownSpellIds)) book.knownSpellIds = [];
    if (!Array.isArray(book.customSpells)) book.customSpells = [];
    const want = p.name.trim().toLowerCase();
    const selected = p.spellId && GlobalSpellsDatabase[p.spellId];
    const found = selected || Object.values(GlobalSpellsDatabase).find(s => (s.casterType === 'arcane' || s.casterType === 'radiance') && s.name.toLowerCase() === want);
    if (found) {
        p.discoveredId = found.id;
        if (!book.knownSpellIds.includes(found.id)) { book.knownSpellIds.push(found.id); return ` ${found.name} added to the spellbook.`; }
        return '';
    }
    const existing = book.customSpells.find(s=>s.name.toLowerCase()===want);
    if (existing) { p.discoveredId = existing.id; return ''; }
    const plan = p.plan || {};
    p.discoveredId = 'custom_' + p.id;
    book.customSpells.push({id:p.discoveredId,name:p.name.trim(),level:clampInt(p.level,1,9,1),
        casterType:'arcane',range:plan.range || '',duration:plan.duration || '',effect:plan.effect || '',
        description:plan.description || 'Researched spell (fill in its details).',isCustom:true});
    (book.annotations ||= {})[p.discoveredId] = {source:plan.source || 'Spell research',date:gameDateText(),notes:plan.notes || ''};
    return ` ${p.name.trim()} added to the spellbook as a custom spell.`;
}

export function reopenResearch(id) {
    const a = arcanaState(); if (!a) return;
    const p = a.research.find(x => x.id === id); if (!p) return;
    p.status = 'active';
    arcanaSave();
}

export async function deleteResearch(id) {
    const a = arcanaState(); if (!a) return;
    if (!(await sheetConfirm('Delete this research project?', 'Delete'))) return;
    a.research = a.research.filter(x => x.id !== id);
    arcanaSave();
}

// ---- Books (GAZ3 p. 66, Creating a Library) -------------------------------------------
export async function editLibraryBook(id) {
    const a = arcanaState(); if (!a || typeof notesFormModal !== 'function') return;
    const book = id ? a.library.books.find(b => b.id === id) : null;
    const appraisal = (arcIntScore() + arcaneLevel()) * 2;
    const res = await notesFormModal({
        title: book ? 'Edit book' : 'Add a book to the library',
        canDelete: Boolean(book),
        values: book ? { ...book, trueValue: book.trueValue ?? '', studiedState: book.studied ? 'yes' : 'no' } : { pay: 'no' },
        fields: [
            { key: 'title', label: 'Title', wide: true, max: 120, placeholder: 'e.g. Codex of the Radiant Flame' },
            { key: 'subject', label: 'Subject', max: 80, placeholder: 'e.g. fire magic, necromancy, history' },
            { key: 'source', label: 'Where it came from', max: 80, placeholder: 'Merchant, treasure, abandoned library…' },
            { key: 'value', label: 'Value you believe (gp)', placeholder: '0' },
            { key: 'price', label: 'Price paid (gp)', placeholder: '0' },
            ...(book ? [] : [{ key: 'pay', label: 'Pay the price now', type: 'select', options: [{ value: 'no', label: 'No (already paid / found)' }, { value: 'yes', label: 'Yes, from my purse' }] }]),
            { key: 'trueValue', label: 'True value, once studied (gp)', placeholder: 'the DM reveals it' },
            ...(book && book.studied ? [{ key: 'studiedState', label: 'Studied', type: 'select', options: [{ value: 'yes', label: 'Yes, studied' }, { value: 'no', label: 'Mark as not studied' }] }] : []),
            { key: 'notes', label: 'Notes (wards, appearance, contents…)', type: 'textarea', rows: 3, wide: true },
        ],
        extraHtml: `<p class="sub-caption arc-note">A book found or offered for sale is worth 10 gp × d100. Your Appraisal Score is ${appraisal}% ((Int + level) × 2): the DM rolls it in secret; on a failure your estimate is off by the difference in percent (even: too high, odd: too low). Studying a book takes a day per 100 gp of its true value and reveals that value. GAZ3 p. 66.</p>`,
    });
    if (!res) return;
    if (res === '__delete__') {
        if (!(await sheetConfirm(`Remove “${book.title || 'this book'}” from the library?`, 'Remove'))) return;
        a.library.books = a.library.books.filter(b => b.id !== book.id);
        arcanaSave();
        return;
    }
    const num = v => { const n = Math.round(Number(String(v).replace(/[^0-9.\-]/g, ''))); return Number.isFinite(n) && n > 0 ? n : 0; };
    const data = {
        title: (res.title || '').trim().slice(0, 120) || 'Untitled book',
        subject: (res.subject || '').slice(0, 80), source: (res.source || '').slice(0, 80),
        value: num(res.value), price: num(res.price), notes: (res.notes || '').slice(0, 2000),
        trueValue: String(res.trueValue || '').trim() === '' ? '' : num(res.trueValue),
    };
    if (!book && res.pay === 'yes' && data.price > 0) {
        if (typeof holdingsPay !== 'function' || !(await holdingsPay(data.price))) return;
    }
    if (book && book.studied && res.studiedState === 'no') {
        if (!(await sheetConfirm(`Mark “${data.title}” as not studied? Its value counts as the one you believe again until you study it.`, 'Mark as not studied'))) return;
        data.studied = false;
    }
    if (book) Object.assign(book, data);
    else {
        a.library.books.push({ id: 'bk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...data, studied: false, added: new Date().toISOString() });
        arcanaLog(`Library: added “${data.title}”${data.price ? ` for ${fmtDc(data.price)}` : ''}${data.value ? ` (believed worth ${fmtDc(data.value)})` : ''}.`, { library: true });
    }
    arcanaSave();
}

export async function studyLibraryBook(id) {
    const a = arcanaState(); if (!a) return;
    const book = a.library.books.find(b => b.id === id); if (!book) return;
    if (book.studied) return;          // un-studying is in the book's edit window
    const res = await notesFormModal({
        title: `Studied: ${book.title}`,
        values: { trueValue: book.trueValue !== '' && book.trueValue != null ? book.trueValue : book.value },
        fields: [{ key: 'trueValue', label: 'True value the DM reveals (gp)', wide: true }],
        extraHtml: `<p class="sub-caption arc-note">Studying takes a day per 100 gp of the book's true value (${bookStudyDays(book)} day${bookStudyDays(book) > 1 ? 's' : ''} at the value you believe).</p>`,
        okText: 'Mark studied',
    });
    if (!res || res === '__delete__') return;
    const tv = Math.max(0, Math.round(Number(res.trueValue) || 0));
    book.trueValue = tv; book.studied = true;
    arcanaLog(`Library: studied “${book.title}” (${bookStudyDays(book)} days); true value ${fmtDc(tv)}${book.value && tv !== book.value ? `, not ${fmtDc(book.value)} as believed` : ''}.`, { library: true });
    arcanaSave();
}

export function renderLibraryBooks(lib) {
    const books = lib.books || [];
    const rows = books.map(b => {
        const shown = bookValue(b);
        const unsure = !b.studied;
        return `<div class="lib-book" data-book-state="${b.studied ? 'studied' : 'unread'}" data-book-source="${escapeHtml(b.source || '')}">
            <div class="lib-book-main">
                <button type="button" class="link-btn lib-book-title" data-on-click="editLibraryBook('${jsStr(b.id)}')">${escapeHtml(b.title || 'Untitled book')}</button>
                ${b.subject ? `<span class="sub-caption">${escapeHtml(b.subject)}</span>` : ''}
                ${b.notes ? `<div class="sub-caption lib-book-notes">${escapeHtml(b.notes)}</div>` : ''}
            </div>
            <span class="lib-book-val" title="${unsure ? 'The value you believe; studying the book reveals its true value' : 'True value'}">${fmtDc(shown)}${unsure ? '?' : ''}</span>
            ${b.studied
                ? `<span class="tag lib-studied" title="Studied: its true value is known. To undo, open the book (click its title).">${getIcon('check', 11)} Studied</span>`
                : `<button type="button" class="btn btn-sm btn-accent" data-on-click="studyLibraryBook('${jsStr(b.id)}')" title="Study it: about ${bookStudyDays(b)} day${bookStudyDays(b) > 1 ? 's' : ''}">Study (${bookStudyDays(b)} d)</button>`}
        </div>`;
    }).join('');
    return `<div class="arc-panel lib-books" id="research-books">
        <div class="arc-row-head"><strong>Books (${books.length})</strong><span class="tally"><span>Books <strong>${fmtDc(libraryBooksValue(lib))}</strong></span>${Number(lib.fromResearch) ? `<span title="10% of the cost of each spell discovered (GAZ3 p. 66), included in the other library value">From research <strong>${fmtDc(lib.fromResearch)}</strong></span>` : ''}<span>Library total <strong>${fmtDc(libraryTotal(lib))}</strong></span></span><span class="arc-actions" style="margin: 0;"><button type="button" class="btn btn-sm" data-on-click="countResearchedSpells()" title="Add 10% of the research cost of spells already in your spellbook that you researched yourself (GAZ3 p. 66)">Count researched spells</button><button type="button" class="btn btn-sm" data-on-click="editLibraryBook()">+ Book</button></span></div>
        ${libraryDeskHtml(lib)}
        ${rows || '<div class="ledger-note">No books listed yet. Add the tomes you buy or find; their value counts toward the library.</div>'}
    </div>`;
}

// Adds 10% of a discovered spell's cost to the library (GAZ3 p. 66) and returns the amount.
export function addSpellToLibraryValue(goldSpent) {
    const a = arcanaState(); if (!a || !a.library.own) return 0;
    const add = Math.round((Number(goldSpent) || 0) * 0.1);
    a.library.value = (Number(a.library.value) || 0) + add;
    a.library.fromResearch = (Number(a.library.fromResearch) || 0) + add;
    return add;
}

// For spells researched outside a research project here (entered through + Compendium or + Custom Spell).
export function libraryCanTakeResearch() {
    const a = currentCharacter && currentCharacter.arcana;
    return Boolean(a && a.library && a.library.own && typeof isArcaneCharacter === 'function' && isArcaneCharacter());
}

export function addResearchedSpellToLibrary(name, level, spellId) {
    const lvl = clampInt(level, 1, 9, 1);
    const lib = arcanaState().library;
    if (!Array.isArray(lib.countedSpells)) lib.countedSpells = [];
    if (spellId) { if (lib.countedSpells.includes(spellId)) return 0; lib.countedSpells.push(spellId); }
    const add = addSpellToLibraryValue(1000 * lvl);
    if (add) arcanaLog(`Library: researched ${name} (${ordinal(lvl)} level, ${fmtDc(1000 * lvl)}); library value +${fmtDc(add)}.`, { library: true });
    arcanaSave();
    return add;
}

// Spells already in the spellbook that were researched before this was tracked: pick them once.
export async function countResearchedSpells() {
    const a = arcanaState(); if (!a || !a.library.own) return;
    const lib = a.library;
    if (!Array.isArray(lib.countedSpells)) lib.countedSpells = [];
    const book = currentCharacter.spellbook || {};
    const fromProjects = new Set(a.research.filter(p => p.kind === 'spell' && p.libraryAdded).map(p => String(p.name || '').trim().toLowerCase()));
    const spells = [
        ...(book.knownSpellIds || []).map(id => GlobalSpellsDatabase[id]).filter(Boolean),
        ...(book.customSpells || []).filter(s => (s.casterType || 'arcane') === 'arcane'),
    ].filter(s => !lib.countedSpells.includes(s.id) && !fromProjects.has(String(s.name).toLowerCase()))
     .sort((x, y) => (x.level - y.level) || String(x.name).localeCompare(String(y.name)));
    if (!spells.length) { await sheetAlert('Every spell in your spellbook has already been counted toward the library.'); return; }
    window.__libPick = new Set();
    const rows = spells.map(s => `<label class="arc-check lib-pick"><input type="checkbox" data-on-change="toggleLibPick('${jsStr(s.id)}', this.checked)"> ${escapeHtml(s.name)} <span class="sub-caption">${ordinal(clampInt(s.level, 1, 9, 1))} level · +${fmtDc(100 * clampInt(s.level, 1, 9, 1))}</span></label>`).join('');
    window.__libPickLvl = Object.fromEntries(spells.map(s => [s.id, clampInt(s.level, 1, 9, 1)]));
    const res = await notesFormModal({
        title: 'Spells you researched yourself',
        fields: [],
        okText: 'Add to library',
        extraHtml: `<p class="sub-caption arc-note">Tick the spells your character discovered by research (not ones copied, taught or found). Each adds 10% of its research cost, 1,000 gp × level (GAZ3 p. 66). Each spell can be counted only once.</p>
            <div class="lib-pick-list">${rows}</div>
            <div class="tally" style="margin-top: 8px;"><span>Adds <strong id="lib-pick-sum">0 gp</strong></span></div>`,
    });
    const picked = [...(window.__libPick || [])];
    delete window.__libPick; delete window.__libPickLvl;
    if (!res || !picked.length) return;
    let total = 0;
    spells.filter(s => picked.includes(s.id)).forEach(s => {
        const lvl = clampInt(s.level, 1, 9, 1);
        lib.countedSpells.push(s.id);
        total += addSpellToLibraryValue(1000 * lvl);
    });
    arcanaLog(`Library: ${picked.length} researched spell${picked.length > 1 ? 's' : ''} counted; library value +${fmtDc(total)}.`, { library: true });
    arcanaSave();
}

export function setLibrary(field, value) {
    const a = arcanaState(); if (!a) return;
    if (field === 'own') a.library.own = Boolean(value);
    else a.library.value = Math.max(0, Math.round(Number(value) || 0));
    arcanaSave();
}

export function renderResearchRow(p) {
    const c = researchCalc(p);
    const id = p.id;
    const sel = (field, opts, val) => `<select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', '${jsStr(field)}', this.value)">${opts.map((o, i) => `<option value="${i}" ${Number(val) === i ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select>`;
    const num = (field, label, val, attrs = '') => `<label class="arc-field arc-narrow"><span class="eyebrow">${label}</span><input type="number" class="stat-input arc-input" value="${escapeHtml(val ?? '')}" ${attrs} data-on-change="updateResearch('${jsStr(id)}', '${jsStr(field)}', this.value)"></label>`;
    const chk = (field, label, val, disabled = false) => `<label class="arc-check"><input type="checkbox" ${val ? 'checked' : ''} ${disabled ? 'disabled' : ''} data-on-change="updateResearch('${jsStr(id)}', '${jsStr(field)}', this.checked)"> ${label}</label>`;
    let fields = '';
    if (p.forge?.recharge) fields = '';
    else if (p.forge) {
        fields = `<button type="button" class="btn btn-sm" data-on-click="openForgeProject('${jsStr(id)}')">Edit in Magic forge</button>
            ${chk('madeBefore', 'Made before', p.madeBefore)}`;
    } else if (p.kind === 'spell') {
        const fromBook = p.source !== 'new';
        const known = new Set(currentCharacter?.spellbook?.knownSpellIds || []);
        const spellSel = () => {
            const groups = {};
            researchableSpells().forEach(s => { const g = s.casterType === 'radiance' ? 'Radiance' : `${ordinal(s.level)} level`; (groups[g] = groups[g] || []).push(s); });
            return `<select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', 'spellId', this.value)">
                <option value="" ${p.spellId ? '' : 'selected'}>Choose a spell…</option>
                ${Object.entries(groups).map(([g, list]) => `<optgroup label="${escapeHtml(g)}">${list.map(s => `<option value="${escapeHtml(s.id)}" ${p.spellId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}${known.has(s.id) ? ' (in your spellbook)' : ''}</option>`).join('')}</optgroup>`).join('')}
            </select>`;
        };
        fields = `<label class="arc-field arc-narrow"><span class="eyebrow">Spell</span><select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', 'source', this.value)">
                <option value="book" ${fromBook ? 'selected' : ''} title="Common chance: −3% per spell level">From the rules</option>
                <option value="new" ${fromBook ? '' : 'selected'} title="New spell chance: −5% per spell level">My own new spell</option></select></label>
            ${fromBook
                ? `<label class="arc-field"><span class="eyebrow">Which spell</span>${spellSel()}</label>
                   <div class="arc-field arc-narrow"><span class="eyebrow">Spell level</span><span class="arc-fixed">${p.spellId ? (p.radiance ? `Radiance (${ordinal(clampInt(p.level, 1, 9, 1))})` : ordinal(clampInt(p.level, 1, 9, 1))) : '—'}</span></div>`
                : `${num('level', 'Spell level (the DM decides)', p.level, 'min="1" max="9"')}
                   ${(arcanaShows('radiance') || p.radiance) ? `<div class="arc-checks">${chk('radiance', 'Radiance spell (x2 cost, ½ chance)', p.radiance)}</div>` : ''}`}`;
    } else if (p.kind === 'item') {
        fields = `<label class="arc-field"><span class="eyebrow">Spell level of each effect</span><input type="text" class="stat-input arc-input" value="${escapeHtml(p.effects || '')}" placeholder="e.g. 3 or 4, 4" data-on-change="updateResearch('${jsStr(id)}', 'effects', this.value)"></label>
            <label class="arc-field"><span class="eyebrow">Usage limit</span>${sel('timeLimit', RESEARCH_TIME_LIMITS.map(t => t.cut ? `${t.label} (-${t.cut}%)` : t.label), p.timeLimit)}</label>
            ${num('restrictions', 'Restrictions (-10% each)', p.restrictions, 'min="0" max="9"')}
            ${p.permanent ? '' : num('charges', 'Charges', p.charges, 'min="0"')}
            <div class="arc-checks">${chk('permanent', 'Permanent (= 50 charges)', p.permanent)}${chk('madeBefore', 'Made one before (common chance)', p.madeBefore)}</div>`;
    } else {
        const bases = researchBaseList(p.kind);
        fields = `<label class="arc-field"><span class="eyebrow">${p.kind === 'weapon' ? 'Base weapon' : 'Base armour or shield'}</span><select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', 'baseId', this.value)">
                <option value="" ${p.baseId ? '' : 'selected'}>Other (type its price and weight)</option>
                ${bases.map(b => `<option value="${escapeHtml(b.id)}" ${p.baseId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}</select></label>
            ${num('price', 'Item price (gp)', p.price, 'min="0"')}${num('enc', 'Encumbrance (cn)', p.enc, 'min="0"')}${num('plus', 'Bonus +', p.plus, 'min="1" max="5"')}
            ${enchantRule() === 'revised' ? (p.kind === 'weapon'
                ? `<label class="arc-field arc-narrow"><span class="eyebrow">Damage</span><input type="text" class="stat-input arc-input" value="${escapeHtml(p.damage || '')}" placeholder="e.g. 1d8" data-on-change="updateResearch('${jsStr(id)}', 'damage', this.value)"></label>
                   ${num('range', 'Long range (missile only)', p.range || 0, 'min="0" title="Missile weapons: the long range. 0 for melee and thrown weapons."')}`
                : num('ac', 'Base AC (shield 0)', p.ac ?? 0, 'min="-5" max="9"')) : ''}
            <label class="arc-field arc-narrow"><span class="eyebrow">Prices</span><select class="stat-input arc-input" data-on-change="setEnchantRule(this.value)" title="How enchanting weapons and armour is priced (for all this character's projects)">
                ${Object.entries(ENCHANT_RULES).map(([k, label]) => `<option value="${k}" ${enchantRule() === k ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
    }
    const meditOk = schoolHasCourse('meditation');
    if (p.kind==='spell' && isArcaneWarrior()) fields += num('writingDays','Normal writing days (DM)',p.writingDays || 1,'min="1" step="1"');
    if (p.kind === 'spell') fields += num('failures', 'Earlier failures (+5% each)', p.failures || 0, 'min="0" max="99" title="Rules Cyclopedia: each failed attempt at this spell adds +5% to the next one"');
    const common = `
        <label class="arc-field" style="flex-basis:20rem"><span class="eyebrow">Main material</span>${sel('material', RESEARCH_MATERIALS.map(m => `${m.label} (${m.mod >= 0 ? '+' : ''}${m.mod}%)`), clampInt(p.material, 0, 6, 3))}</label>
        ${num('interruptions', 'Interruptions (-5% each)', p.interruptions, 'min="0"')}
        ${meditOk ? `<div class="arc-checks">${chk('meditated', `Meditated (+${meditationBonus()} Int)`, p.meditated)}</div>` : ''}`;
    const active = p.status === 'active';
    const statusTag = active ? '' : `<span class="tag" style="color: var(--${p.status === 'success' ? 'good' : 'danger'});">${p.status === 'success' ? 'Succeeded' : 'Failed'}</span>`;
    return `
    <div class="arc-project${active ? '' : ' closed'}">
        <div class="arc-row-head">
            <input type="text" class="stat-input arc-input arc-title-input" aria-label="Research project name" value="${escapeHtml(p.name || '')}" placeholder="${escapeHtml(p.kind === 'spell' && p.source !== 'new' ? 'Choose the spell below' : RESEARCH_KINDS[p.kind] + ' name')}" data-on-change="updateResearch('${jsStr(id)}', 'name', this.value)" ${active && !(p.kind === 'spell' && p.source !== 'new') ? '' : 'disabled'}>
            <span class="eyebrow">${escapeHtml(RESEARCH_KINDS[p.kind])}${Number(p.attempt) > 1 ? ` · attempt ${Number(p.attempt)}` : ''}</span>${statusTag}
            <button type="button" class="icon-btn danger" data-on-click="deleteResearch('${jsStr(id)}')" title="Delete project" aria-label="Delete project">${getIcon('close', 14)}</button>
        </div>
        <div class="tally" style="margin: 8px 0;">
            <span>Cost <strong>${fmtDc(c.cost)}</strong></span>
            <span>Research <strong>${c.days} days</strong></span>
            ${p.kind==='spell' && isArcaneWarrior()?`<span>Writing after success <strong>${2*Math.max(1,Math.round(p.writingDays||1))} days</strong> (×2)</span>`:''}
            ${p.kind === 'spell' && arcanaState().library.own ? (p.libraryAdded ? `<span title="GAZ3 p. 66">Added to library <strong>${fmtDc(p.libraryAdded)}</strong></span>` : `<span title="GAZ3 p. 66: 10% of the gold spent on a discovered spell is added to your library">Library on success <strong>+${fmtDc(Math.round((Number(p.gold) || c.cost) * 0.1))}</strong></span>`) : ''}
            ${wizardXpOn() ? `<span title="GAZ3 p. 60${p.kind !== 'spell' ? ': 1 XP per gp spent' + ((Number(p.gold) || 0) > 0 ? '' : ' (uses the full cost until you record gold spent)') : ''}">XP <strong>${c.xpSuccess.toLocaleString('en-US')}</strong>${c.xpFail ? ` / failed ${c.xpFail.toLocaleString('en-US')}` : ''}</span>` : ''}
            ${c.chances.map(ch => `<span>${escapeHtml(ch.label)} <strong>${ch.pct}%</strong></span>`).join('')}
        </div>
        ${p.forge?.item?.desc ? `<details class="arc-rules"><summary>Item properties</summary><p class="sub-caption">${escapeHtml(p.forge.item.desc)}</p></details>` : ''}
        ${active ? `<div class="arc-fields">${fields}${common}</div>` : ''}
        ${(p.kind === 'weapon' || p.kind === 'armour') && !p.forge && p._formula ? `<p class="sub-caption arc-note">${escapeHtml(`${ENCHANT_RULES[enchantRule()]}: ${p._formula}`)}</p>` : ''}
        ${c.warnings.map(w => `<p class="sub-caption arc-note" style="color: var(--danger);">${escapeHtml(w)}</p>`).join('')}
        ${active ? renderResearchProgress(p, c) : ''}
        ${projectDeskHtml(p,c)}
        <div class="arc-actions">
            ${active ? '' : `<span class="eyebrow">Worked <strong>${p.days || 0}</strong> days · spent <strong>${fmtDc(p.gold || 0)}</strong></span>`}
            ${!active && p.itemAdded && (currentCharacter?.inventory || []).some(x => x.uid === p.itemAdded) ? `<button type="button" class="link-btn" data-on-click="setUpResearchedItem('${jsStr(p.itemAdded)}')">In your inventory: open it</button>` : ''}
            ${active && p.forge?.checks.length > 1 ? `<label class="arc-field"><span class="eyebrow">Roll20 results in order</span>
                <select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', 'passedChecks', this.value)">
                <option value="0">All succeeded</option>
                ${p.forge.checks.slice(1).map((ch, i) => `<option value="${i + 1}" ${p.passedChecks === i + 1 ? 'selected' : ''}>First ${i + 1} passed, ${escapeHtml(ch.label)} failed</option>`).join('')}
                </select></label>` : ''}
            ${active ? `<button type="button" class="btn btn-sm btn-accent" data-on-click="resolveResearch('${jsStr(id)}', true)" style="margin-left: auto;">${p.passedChecks ? 'Keep successful powers' : 'Success'}</button>
                <button type="button" class="btn btn-sm" data-on-click="resolveResearch('${jsStr(id)}', false)">${p.forge ? 'First check failed' : 'Failure'}</button>`
            : `${p.status === 'failed' ? `<button type="button" class="btn btn-sm btn-accent" data-on-click="retryResearch('${jsStr(id)}')" style="margin-left: auto;" title="Start a new attempt with the same settings: from day 1, paying the full cost again">${p.retried ? 'Try again once more' : 'Try again'}</button>` : ''}
               <button type="button" class="btn btn-sm" data-on-click="reopenResearch('${jsStr(id)}')" ${p.status === 'failed' ? '' : 'style="margin-left: auto;"'} title="Undo the result and carry on with this attempt">Reopen</button>`}
        </div>
    </div>`;
}

// Days worked: counted by the calendar (the default) or by hand.
export function renderResearchProgress(p, c) {
    const id = p.id;
    const auto = p.counting !== 'hand';
    const worked = Math.max(0, Number(p.days) || 0);
    const pct = Math.min(100, Math.round(worked / Math.max(1, c.days) * 100));
    const done = worked >= c.days;
    const state = done ? '<span class="tag" style="color: var(--good);">Time is up: ask the DM for the roll</span>'
        : auto ? (p.paused ? `<span class="tag" style="color: var(--warn);">${p.pausedReason === 'money' ? 'Paused: the money ran out' : 'Paused: days do not count'}</span>` : '<span class="sub-caption" style="margin: 0;">Each day that passes on the calendar counts</span>')
        : '';
    return `<div class="arc-progress-wrap">
        <div class="arc-actions">
            <label class="arc-field arc-narrow"><span class="eyebrow">Count the days</span><select class="stat-input arc-input" data-on-change="updateResearch('${jsStr(id)}', 'counting', this.value)">
                <option value="auto" ${auto ? 'selected' : ''}>By the calendar</option>
                <option value="hand" ${auto ? '' : 'selected'}>By hand</option></select></label>
            <label class="arc-field arc-narrow" title="Correct the days worked if needed"><span class="eyebrow">Days worked</span><input type="number" min="0" class="stat-input arc-input" value="${worked}" data-on-change="updateResearch('${jsStr(id)}', 'days', this.value)"></label>
            <div class="arc-field arc-narrow"><span class="eyebrow">Spent</span><span class="arc-fixed">${fmtDc(p.gold || 0)}</span></div>
            ${auto ? (done ? '' : `<button type="button" class="btn btn-sm" data-on-click="updateResearch('${jsStr(id)}', 'paused', ${p.paused ? 'false' : 'true'})" title="${p.paused ? 'Back at work: the days count again' : 'Away (adventuring, travelling): the days stop counting'}">${p.paused ? 'Resume' : 'Pause'}</button>`)
                : done ? '' : `<button type="button" class="btn btn-sm" data-on-click="workResearchDay('${jsStr(id)}', 1)">+1 day</button>
                   <button type="button" class="btn btn-sm" data-on-click="workResearchDay('${jsStr(id)}', 7)">+7 days</button>`}
        </div>
        <div class="arc-progress" title="${worked} of ${c.days} days"><span style="width: ${pct}%;"></span></div>
        <div class="arc-progress-text"><span class="eyebrow">Day <strong>${worked}</strong> of ${c.days}</span> <span class="sub-caption" style="margin: 0;">first ${c.firstWeek} days of initial research, then up to 1,000 gp a day with any balance due on the final day</span> ${state}</div>
    </div>`;
}

export function renderResearchCard() {
    const a = arcanaState();
    const level = arcaneLevel();
    if (!warriorResearchAllowed(currentCharacter)) {
        return `
        <div class="card" id="arcana-research-card">
            <div class="panel-head"><h2>Research &amp; Enchanting</h2></div>
            <p class="sub-caption">An arcane warrior can research spells and create magic items only from 9th level as a magic-user (you cast as level ${level}). Until then every spell comes from your mentor.</p>
            <div class="arc-source">Mystara Extra Rules Compendium, Arcane Warrior</div>
        </div>`;
    }
    const lib = a.library;
    const appraisal = (arcIntScore() + level) * 2;
    const active = a.research.filter(p => p.status === 'active');
    const closed = a.research.filter(p => p.status !== 'active');
    const compact = currentCharacter.sheetSections?.empty !== 'show' && !a.research.length && !lib.own &&
        !lib.books?.length && !a.facilities?.length && !a.ingredients?.length && !a.discoveries?.length;
    return `
    <div class="card" id="arcana-research-card">
        <div class="panel-head">
            <h2>Research &amp; Enchanting</h2>
            <div class="panel-head-tools">
                <button type="button" class="btn btn-sm" data-on-click="addResearchProject('spell')">+ Spell</button>
                <button type="button" class="btn btn-sm btn-accent" data-on-click="openForgeProject()">Magic forge</button>
            </div>
        </div>
        ${compact ? '<details class="arc-rules"><summary>Research settings, library &amp; workshops</summary>' : ''}
        <div class="arc-fields">
            <label class="arc-check"><input type="checkbox" ${lib.own ? 'checked' : ''} data-on-change="setLibrary('own', this.checked)"> I own a library</label>
            <label class="arc-check" title="GAZ3 p. 60: XP for discovering spells and enchanting items"><input type="checkbox" ${wizardXpOn() ? 'checked' : ''} ${campaignRule('wizardXp')?'disabled':''} data-on-change="setWizardXp(this.checked)"> Award GAZ3 wizard XP${campaignRule('wizardXp')?' (campaign rule)':''}</label>
            ${arcanaPayLine()}
            ${lib.own ? `<label class="arc-field"><span class="eyebrow">${lib.books.length ? 'Other library value (besides the books below)' : 'Library value'}</span><input type="number" min="0" class="stat-input arc-input" value="${Number(lib.value) || 0}" data-on-change="setLibrary('value', this.value)"></label>` : ''}
        </div>
        ${deskHtml(a,active)}
        ${lib.own ? renderLibraryBooks(lib) : ''}
        <div class="tally" style="margin: 10px 0;">
            ${lib.own ? `<span>Supports research up to <strong>${(() => { let L = 0; for (let i = 1; i <= 9; i++) if (libraryTotal(lib) >= libraryMinimum(i)) L = i; return L ? ordinal(L) + ' level' : 'none yet'; })()}</strong></span>` : '<span>Using a public or princely library (no bonus)</span>'}
            <span>Book appraisal <strong>${appraisal}%</strong></span>
            <span>Base chance <strong>(${arcIntScore()} + ${level}) × 2 = ${(arcIntScore() + level) * 2}%</strong></span>
        </div>
        ${active.map(renderResearchRow).join('')}
        ${closed.length ? `<details class="arc-rules"><summary>Finished projects (${closed.length})</summary>${closed.map(renderResearchRow).join('')}</details>` : ''}
        ${isArcaneWarrior() ? '<p class="sub-caption arc-note">Arcane warrior: writing a researched spell takes double the normal time, and your chances stay low because they use your magic-user level.</p>' : ''}
        <details class="arc-rules"><summary>How research works</summary><ul>${RESEARCH_RULES.map(r => `<li>${escapeHtml(r.replace('max +10%', 'max +'+(campaignRule('library') || 10)+'%'))}</li>`).join('')}</ul></details>
        ${compact ? '</details>' : ''}
        <div class="arc-source">${escapeHtml(GAZ3)}, pp. 64-66</div>
    </div>`;
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    wizardXpOn, setWizardXp, addResearchProject, updateResearch, applyResearchSpell, setResearchDays,
    researchWorkDays, workResearchDay, researchTimePassed, resolveResearch, setEnchantRule,
    addResearchedItem, setUpResearchedItem, retryResearch, addResearchedSpell, reopenResearch,
    deleteResearch, editLibraryBook, studyLibraryBook, renderLibraryBooks, addSpellToLibraryValue,
    libraryCanTakeResearch, addResearchedSpellToLibrary, countResearchedSpells, setLibrary,
    renderResearchRow, renderResearchProgress, renderResearchCard
});
