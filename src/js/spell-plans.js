// Named preparation plans refer to known spells. Cast counters stay with the character.
import { registerActions } from './actions.js';
import { safeHtml, debouncedSave, sheetAlert, sheetConfirm, sheetToast } from './state.js';
import { notesFormModal } from './notes.js';
import { getProfileByKey, getSpellsForProfile, renderSpellbooks, magSpellsChanged, spellCombinationActive } from './magic.js';
import { spellFactsCached } from './spell-facts.js';

export function spellBudget(profile,spells,prepared,combo) {
    const groups = new Map();
    const slots = profile.slots;
    for (let level=1; level<=slots.length; level++) {
        const pair = profile.slotPools?.find(([a,b])=>level>=a && level<=b);
        const [lo,hi] = combo ? [1,slots.length] : pair || [level,level];
        if (groups.has(lo)) continue;
        const label = combo ? 'Spell levels' : lo===hi ? 'Level '+lo : 'Levels '+lo+'–'+hi;
        const max = combo ? slots.reduce((n,v,i)=>n+Number(v)*(i+1),0) : Number(slots[lo-1]) || 0;
        const used = spells.filter(s=>s.level>=lo && s.level<=hi && s.level<=slots.length)
            .reduce((n,s)=>n+(Number(prepared[s.id])||0)*(combo?s.level:1),0);
        groups.set(lo,{lo,hi,label,max,used});
    }
    return [...groups.values()];
}

export function capturePreparation(book,spells) {
    return spells.filter(s=>book.preparedSpells?.[s.id]>0).map(s=>({
        id:s.id,name:s.name,count:Number(book.preparedSpells[s.id]),reverse:!!book.reversedSpells?.[s.id]
    }));
}

export function checkPreparation(book,profile,spells,entries,combo) {
    const errors = [], changes = [];
    const prepared = {...book.preparedSpells}, reversed = {...book.reversedSpells};
    const planned = new Map(entries.map(e=>[e.id,e]));
    const accessible = spells.filter(s=>s.level<=profile.slots.length);
    for (const entry of entries) {
        if (book.warriorSources?.[entry.id]?.formula==='flawed') errors.push(entry.name+' needs a new formula.');
        if (!accessible.some(s=>s.id===entry.id)) errors.push(entry.name+' is no longer available at this level or in this book.');
        if (!Number.isSafeInteger(entry.count) || entry.count<1) errors.push('Invalid copy count for '+entry.name+'.');
    }
    for (const s of accessible) {
        const entry = planned.get(s.id), count = entry?.count || 0;
        const old = Number(prepared[s.id]) || 0, spent = Number(book.castSpells?.[s.id]) || 0;
        const reverse = !!entry?.reverse, wasReverse = !!reversed[s.id];
        const opposite = spellFactsCached(s).reverse;
        if (reverse && !opposite) errors.push(s.name+' no longer has a reverse.');
        if (spent>count || (spent && reverse!==wasReverse))
            errors.push(s.name+' has spent copies. Keep them in the plan or apply after resting.');
        if (old!==count || (count && reverse!==wasReverse)) {
            const describe = (n,r)=>n ? (r?opposite:s.name)+' × '+n : '—';
            changes.push({level:s.level,from:describe(old,wasReverse),to:describe(count,reverse)});
        }
        if (count) {
            prepared[s.id]=count;
            if (reverse) reversed[s.id]=true;
            else delete reversed[s.id];
        } else delete prepared[s.id];
    }
    const budget = spellBudget(profile,accessible,prepared,combo);
    for (const b of budget) if (b.used>b.max) errors.push(b.label+' exceeds capacity ('+b.used+' / '+b.max+').');
    return {errors,changes,prepared,reversed,budget};
}

function updateBook() {
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}
function writableBook(ch) {
    return ch.spellbook ||= {knownSpellIds:[],customSpells:[],preparedSpells:{}};
}

export async function spellPlanAction(key,action,index=-1) {
    const ch = currentCharacter, profile = getProfileByKey(key);
    if (!ch || !profile) return;
    const book = writableBook(ch);
    const plans = book.plans?.[key] || [], plan = plans[index];
    const spells = getSpellsForProfile(profile,book,ch.deity).filter(s=>s.level<=profile.slots.length);
    const entries = capturePreparation(book,spells);
    if (action==='save' || action==='rename') {
        if (action==='save' && !entries.length) return sheetAlert('Prepare at least one spell before saving a plan.');
        const res = await notesFormModal({title:plan?'Rename plan':'Save preparation',fields:[
            {key:'name',label:'Plan name',wide:true,placeholder:'Travel, dungeon, court…'}],values:{name:plan?.name || ''}});
        if (!res || ch!==currentCharacter) return;
        if (!res.name || plans.some(p=>p!==plan && p.name.toLowerCase()===res.name.toLowerCase()))
            return sheetAlert('Choose a unique plan name.');
        if (plan) plan.name=res.name;
        else {
            (book.plans ||= {})[key]=plans;
            plans.push({name:res.name,entries});
        }
    } else if (action==='delete' || action==='update') {
        if (!plan) return;
        if (action==='update' && !entries.length) return sheetAlert('There are no prepared spells to save.');
        if (!await sheetConfirm(action==='delete'?'Delete the plan “'+plan.name+'”?':'Replace “'+plan.name+'” with your current preparation?',action==='delete'?'Delete':'Replace')) return;
        if (action==='delete') plans.splice(index,1);
        else plan.entries=entries;
    } else if (action==='apply' || action==='clear') {
        if (!plan && action==='apply') return;
        const target = plan?.entries || entries.map(e=>({...e,count:Number(book.castSpells?.[e.id]) || 0})).filter(e=>e.count);
        const check = checkPreparation(book,profile,spells,target,spellCombinationActive(profile));
        if (check.errors.length) return sheetAlert(check.errors.join('\n'));
        if (!check.changes.length) return sheetToast(plan?'This plan is already prepared.':'No ready copies to clear.');
        const extraHtml = String(safeHtml`<p class="ledger-note">All levels are included, even hidden spells. Spent copies stay spent. No time passes.</p>
            <table class="gear-compare"><thead><tr><th>Level</th><th>Now</th><th>After</th></tr></thead><tbody>
            ${check.changes.map(c=>safeHtml`<tr><td>${c.level}</td><td>${c.from}</td><td>${c.to}</td></tr>`)}</tbody></table>
            <p>${check.budget.map(b=>b.label+' · '+b.used+'/'+b.max).join('   |   ')}</p>`);
        if (!await notesFormModal({title:plan?.name || 'Clear ready copies',fields:[],extraHtml,okText:plan?'Apply plan':'Clear ready copies'}) || ch!==currentCharacter) return;
        book.preparedSpells=check.prepared;
        book.reversedSpells=check.reversed;
    } else return;
    updateBook();
}

export function spellPlanPanel(key,profile,book,spells,combo) {
    const plans = book.plans?.[key] || [];
    const budget = spellBudget(profile,spells,book.preparedSpells || {},combo);
    const button = (name,action,i=-1)=>safeHtml`<button type="button" class="btn btn-sm" data-on-click="spellPlanAction(${key},${action},${i})">${name}</button>`;
    return safeHtml`<section class="mag-planner">
        <div class="mag-budget"><strong>Prepared</strong>${budget.map(b=>safeHtml`<span class="${b.used>b.max?'mag-over':''}">${b.label} <b>${b.used}/${b.max}</b>${b.used>b.max?' · over limit':''}</span>`)}</div>
        <details id="mag-plans-${key}"><summary>Preparation plans (${plans.length})</summary>
        <p class="ledger-note">Save copies and reversed forms for another day. Applying a plan keeps spent marks. Allow one quiet hour after sleep for preparation.</p>
        <div class="mag-book-tools">${button('Save current','save')}${button('Clear ready copies','clear')}</div>
        ${plans.map((p,i)=>safeHtml`<div class="gear-line"><strong>${p.name} · ${p.entries.reduce((n,e)=>n+e.count,0)} copies</strong>
            ${button('Preview & apply','apply',i)}${button('Update','update',i)}${button('Rename','rename',i)}${button('Delete','delete',i)}</div>
            <div class="ledger-note">${p.entries.map(e=>e.name+(e.reverse?' (reversed)':'')+' × '+e.count).join(' · ')}</div>`)}
        </details></section>`;
}

export async function spellJournal(id,star=false) {
    const ch = currentCharacter, book = writableBook(ch);
    const record = book.annotations?.[id] || {};
    const spell = book.customSpells?.find(s=>s.id===id) || GlobalSpellsDatabase[id];
    if (star) record.favorite = !record.favorite;
    else {
        const result = await notesFormModal({title:spell?.name || 'Spell notes',values:record,fields:[
            {key:'tags',label:'Tags',placeholder:'Travel, escape, siege'},
            {key:'source',label:'Teacher, scroll or source'},
            {key:'date',label:'Learned on'},{key:'cost',label:'Cost or favour owed'},
            {key:'notes',label:'Personal notes and rulings',type:'textarea',wide:true}]});
        if (!result || ch!==currentCharacter) return;
        Object.assign(record,result);
    }
    (book.annotations ||= {})[id]=record;
    updateBook();
}
export function spellJournalHtml(book,s,star=false) {
    const note = book.annotations?.[s.id] || {};
    if (star) return safeHtml`<button type="button" class="mag-star" title="Favourite spell" aria-label="Favourite ${s.name}" aria-pressed="${!!note.favorite}" data-on-click="spellJournal(${s.id},true)">${note.favorite?'★':'☆'}</button>`;
    return safeHtml`<div class="mag-personal"><button type="button" class="btn btn-sm" data-on-click="spellJournal(${s.id})">Notes & source</button>
        ${[note.tags,note.source,note.date,note.cost].filter(Boolean).join(' · ')}
        ${note.notes && safeHtml`<p>${note.notes}</p>`}</div>`;
}
export function futureSpellsHtml(book,spells,locked=true) {
    if (!spells.length) return '';
    return safeHtml`<details class="mag-future"><summary>Learned above your casting level (${spells.length})</summary>
        ${spells.map(s=>safeHtml`<details><summary>Level ${s.level} · ${s.name}</summary>
            ${spellJournalHtml(book,s,true)} ${[s.range,s.duration,s.effect].filter(Boolean).join(' · ')}
            <p>${s.description}</p>${spellJournalHtml(book,s)}
            ${!locked && safeHtml`<div class="mag-book-tools">
                ${s.isCustom && safeHtml`<button type="button" class="btn btn-sm" data-on-click="openSpellModal(${s.id})">Edit spell</button>`}
                <button type="button" class="btn btn-sm btn-danger" data-on-click="deleteSpell(${s.id},${!!s.isCustom})">Remove ${s.name}</button>
            </div>`}</details>`)}
        </details>`;
}

registerActions({spellPlanAction,spellJournal});
