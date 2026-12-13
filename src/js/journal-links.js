// Journal links use record IDs. Keep the last name for historical entries when a record goes away.
import { safeHtml } from './state.js';
import { matchesWords } from './search.js';

const jrList=value=>Array.isArray(value)?value.filter(Boolean):[];
const jrSame=(a,b)=>a.kind===b.kind && a.id===b.id;
export function journalChoices(ch) {
    const n=ch.campaignNotes || {};
    const out=[];
    for (const [kind,records] of [['Contact',n.npcs],['Faction',n.factions],['Roster',ch.roster?.links]]) {
        for (const r of jrList(records)) {
            const ref={kind,id:kind==='Roster'?r.file:r.id,name:r.name||r.file||'Unnamed',role:r.role||r.type||''};
            if (ref.id && !out.some(x=>jrSame(ref,x))) out.push(ref);
        }
    }
    return out;
}
export function journalLinks(entry,choices) {
    return jrList(entry?.participants).map(ref=>choices.find(x=>jrSame(x,ref))||{...ref,missing:true});
}
export function refreshJournalNames(notes,kind,record) {
    for (const e of jrList(notes.journalEntries)) for (const ref of jrList(e.participants))
        if (ref.kind===kind && ref.id===record.id) ref.name=record.name;
}
export function journalDetails(entry,choices) {
    return [entry.place,entry.tags,...journalLinks(entry,choices).map(x=>x.name),
        entry.followUp && (entry.resolved?'Resolved · ':'Open · ')+entry.followUp].filter(Boolean).join(' · ');
}
export function journalFilter(entries,choices,mode,query) {
    return entries.filter(e=>{
        if (mode==='pinned' && !e.pinned) return false;
        if (mode==='open' && (!e.followUp || e.resolved)) return false;
        if (mode==='resolved' && (!e.followUp || !e.resolved)) return false;
        return matchesWords([e.title,e.date,e.content,e.session && 'Session '+e.session,journalDetails(e,choices)],query);
    });
}
export function journalReferences(e,name,kind,id) {
    if (id && jrList(e.participants).some(x=>x.kind===kind && x.id===id)) return true;
    const key=String(name||'').trim().toLowerCase();
    if (key.length<2) return false;
    const text=[e.title,e.content,e.followUp].join('\n').toLowerCase();
    const escaped=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp('(?<![\\p{L}\\p{N}])'+escaped+'(?![\\p{L}\\p{N}])','u').test(text);
}
export function prepareJournalDetails(entry,ch) {
    const root=document.getElementById('journal-extra');
    if (!root) return;
    const choices=journalChoices(ch);
    const linked=journalLinks(entry,choices);
    const all=[...choices,...linked.filter(x=>x.missing)];
    const caption=entry && journalDetails(entry,choices);
    root.innerHTML=String(safeHtml`<details>
        <summary>People, places &amp; follow-up${caption?' · '+caption:''}</summary>
        <div class="arc-actions">${linked.filter(x=>!x.missing && x.kind!=='Roster').map(ref=>safeHtml`
            <button type="button" class="link-btn" data-on-click="followRecordLink(${ref.kind.toLowerCase()},${ref.id})">Open ${ref.name}</button>`)}</div>
        <div class="jr-grid">
            <label>Location<input class="stat-input" id="jr-place" value="${entry?.place||''}" placeholder="Glantri City"></label>
            <label>Tags<input class="stat-input" id="jr-tags" value="${entry?.tags||''}" placeholder="Court, investigation"></label>
        </div>
        <label>Follow-up<input class="stat-input" id="jr-follow" value="${entry?.followUp||''}" placeholder="What still needs attention?"></label>
        <label><input type="checkbox" id="jr-resolved" ${entry?.resolved?'checked':''}> Resolved</label>
        ${all.length?safeHtml`<div class="eyebrow">People &amp; factions in this entry</div>
            ${all.length>6 && safeHtml`<input type="search" class="stat-input" aria-label="Find a person or faction" placeholder="Find a person or faction" id="jr-find">`}
            <div class="jr-choices">${all.map(ref=>safeHtml`<label>
            <input type="checkbox" data-kind="${ref.kind}" data-id="${ref.id}" data-name="${ref.name}" ${linked.some(x=>jrSame(x,ref))?'checked':''}>
            ${ref.name} <small>${ref.kind}${ref.role?' · '+ref.role:''}${ref.missing?' · no longer linked':''}</small></label>`)}</div>`:
            safeHtml`<div class="ledger-note">Add contacts, factions or roster relationships to link them here.</div>`}
    </details>`);
    const search=root.querySelector('#jr-find');
    if (search) search.addEventListener('input',()=>{
        root.querySelectorAll('.jr-choices label').forEach(label=>{label.toggleAttribute('hidden',!matchesWords([label.textContent],search.value));});
    });
}
export function readJournalDetails() {
    const value=id=>document.getElementById('jr-'+id)?.value?.trim()||'';
    const followUp=value('follow');
    const participants=Array.from(document.querySelectorAll('#journal-extra [data-kind]:checked'),input=>{
        const {kind,id,name}=input.dataset;
        return {kind,id,name};
    });
    return {place:value('place'),tags:value('tags'),followUp,resolved:!!followUp && !!document.getElementById('jr-resolved')?.checked,participants};
}

const tieFields=[['bond','Relationship'],['attitude','Attitude'],['status','Status'],['owe','You owe'],['owed','They owe']];
export function changeContact(c,values,when) {
    const {changeReason,...fields}=values;
    const changes=tieFields.filter(([key])=>key in fields && (c[key]||'')!==fields[key])
        .map(([key,label])=>label+' · '+(c[key]||'—')+' → '+(fields[key]||'—'));
    if (changes.length || changeReason) {
        c.relationshipHistory=[...jrList(c.relationshipHistory),{when,changes,reason:changeReason||''}];
    }
    Object.assign(c,fields);
}
export function contactConnections(c,people) {
    const result=[];
    for (const tie of jrList(c.connections)) {
        const target=people.find(p=>p.id===tie.id);
        result.push([c.name,tie.role,target?.name||tie.name].join(' → '));
    }
    for (const p of people) for (const tie of jrList(p.connections)) {
        if (tie.id===c.id) result.push([p.name,tie.role,c.name].join(' → '));
    }
    return result;
}
export function contactExtras(c,people) {
    const history=jrList(c?.relationshipHistory).slice().reverse();
    const targets=people.filter(p=>p.id!==c?.id);
    const incoming=targets.flatMap(p=>jrList(p.connections).filter(x=>x.id===c?.id).map(x=>p.name+' → '+x.role+' → '+c.name));
    return String(safeHtml`
        ${targets.length>0 && safeHtml`<details class="jr-ties"><summary>Connections with other contacts</summary>
            <p class="ledger-note">Describe this person’s relationship to each contact. Leave unrelated names blank.</p>
            ${incoming.map(text=>safeHtml`<p>${text}</p>`)}
            <div class="jr-grid">${targets.map(p=>safeHtml`<label>${p.name}${p.role?' · '+p.role:''}
                <input class="stat-input" data-tie="${p.id}" data-name="${p.name}" value="${jrList(c?.connections).find(x=>x.id===p.id)?.role||''}" placeholder="e.g. sister of, works for"></label>`)}</div>
        </details>`}
        ${history.length>0 && safeHtml`<details class="jr-ties"><summary>Relationship history · ${history.length}</summary>
            ${history.map(h=>safeHtml`<p><strong>${h.when}</strong> ${h.reason}
            ${jrList(h.changes).map(change=>safeHtml`<br>${change}`)}</p>`)}
        </details>`}`);
}
export function readConnections(wrap) {
    return Array.from(wrap.querySelectorAll('[data-tie]'),input=>({
        id:input.dataset.tie,name:input.dataset.name,role:input.value.trim()
    })).filter(x=>x.role);
}
