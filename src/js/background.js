import { registerActions } from './actions.js';
import { groupedFacts, safeHtml, sheetConfirm, sheetToast } from './state.js';
import { nationalityInfo, nationalityOptions } from './nationalities.js';
import { atlasGazAll, gazAllPlaces } from './atlas.js';
import { syncNotesUI, notesSave, notesAutoGrow, renderBioExtras, renderNotesSearch } from './notes.js';
import { renderOverview } from './overview.js';
import { GENERAL_SKILLS_DATABASE, openAddSkillModal, onSkillSelectionChange } from './skills.js';
import { patchHtml } from './morph.js';
import { backgroundSeeds } from './background-data.js';

const originLabels = {
    region:'Raised in',standing:'Family standing',house:'House, clan or tribe',occupation:'Former occupation',
    upbringing:'Upbringing',training:'Training',mentor:'Mentor or ally',rival:'Rival',ties:'Guild, order or community',
    turning:'Turning point',obligation:'Unfinished business',drive:'Reason to adventure'
};
const originShared = ['nationality','heritage','birthplace','residence','faith','allegiance'];
export function originSeed(nationality,region='') {
    const place = String(region || '').trim();
    const nation = nationalityInfo(place || nationality);
    const key = [place,nation.name,nation.place,nation.realm].find(k=>Object.hasOwn(backgroundSeeds,k));
    if (!key) return null;
    const [source,language,skills,occupation,upbringing,obligation] = backgroundSeeds[key];
    return {key,source,language,skills:skills.split(' '),occupation,upbringing,obligation};
}
export function backgroundFacts(ch) {
    const bg = ch.bio?.background || {};
    return Object.entries(originLabels).filter(([k])=>typeof bg[k]==='string' && bg[k].trim()).map(([k,label])=>[label,bg[k]]);
}
export function backgroundEntries(ch) {
    const p=ch.roster || {};
    return [['Nationality',nationalityInfo(p.nationality).name],['Heritage',p.heritage],['Birthplace',p.birthplace],
        ['Residence',p.residence],['Allegiance',p.allegiance],['Faith',p.faith],...backgroundFacts(ch)].filter(([,v])=>v);
}
export function saveOrigin(ch,values) {
    ch.roster ||= {};
    ch.bio ||= {};
    const bg = {...ch.bio.background};
    for (const key of originShared) {
        if (typeof values[key]!=='string') continue;
        if (key==='nationality' && nationalityInfo(ch.roster[key]).name===values[key]) continue;
        if (values[key] || ch.roster[key]) ch.roster[key]=values[key];
    }
    for (const key of Object.keys(originLabels)) if (typeof values[key]==='string') {
        if (values[key]) bg[key]=values[key];
        else delete bg[key];
    }
    if (Object.keys(bg).length) ch.bio.background=bg;
    else delete ch.bio.background;
}

const originIdeasKey='sheet-regional-ideas';
let originIdeasOn=true;
try { originIdeasOn=localStorage.getItem(originIdeasKey)!=='0'; } catch { /* use the session preference */ }

function setRegionalIdeas(on) {
    originIdeasOn=on;
    try { localStorage.setItem(originIdeasKey,on?'1':'0'); } catch { /* keep it for this session */ }
    renderBackground();
}

function originGuide(seed) {
    if (!seed) return safeHtml`<p class="ledger-note">Choose a listed region or leave Raised in blank for ideas from your nationality. You can also write your own background.</p>`;
    return safeHtml`<strong>${seed.key} · ${seed.occupation}</strong>
        <p>${seed.upbringing}. ${seed.obligation}</p>
        <div class="sub-caption">Inspiration from ${seed.source} · Possible language · ${seed.language}</div>
        <div class="arc-actions"><button type="button" class="btn btn-sm" id="origin-fill">Fill empty background fields</button>
        <span class="sub-caption">Occupation, upbringing and unfinished business only</span></div>`;
}

export async function editBackground(start = 'Background') {
    const ch=currentCharacter;
    if (!ch) return;
    const {rosterProfileFields,rosterWorldFields,profileForm,refreshRuleDisplays} = await import('./roster.js');
    await atlasGazAll();
    if (ch!==currentCharacter) return;
    const p=ch.roster || {}, bg=ch.bio?.background || {};

    const contacts=(ch.campaignNotes?.npcs || []).map(x=>x.name).filter(Boolean);
    const regions=Object.keys(backgroundSeeds).sort();
    const factions=(ch.campaignNotes?.factions || []).map(x=>x.name).filter(Boolean);
    const field=(key,label,list=[])=>({key,label,list,max:500});
    const prose=key=>({key,label:originLabels[key],type:'textarea',wide:true,rows:2});
    const roster=rosterProfileFields();
    const world=rosterWorldFields({patrons:[ch.deity].filter(Boolean)});
    const biography=Object.entries({
        age:'Age',gender:'Gender',height:'Height',weight:'Weight',homeland:'Homeland / origin',deity:'Deity / philosophy',
        languages:'Languages',family:'Family & relations',appearance:'Appearance',personality:'Personality',backstory:'Backstory'
    }).map(([key,label],i)=>({key:'bio-'+key,label,...(i>=6 ? {type:'textarea',wide:true,rows:3} : {})}));
    const origin=[
        {...field('region','Raised in',regions),wide:true},
        field('standing','Family standing',['Penniless','Struggling','Comfortable','Wealthy, untitled','Wealthy, titled','Very wealthy, untitled','Very wealthy, titled','Royal family']),
        field('house','House, clan or tribe'),field('occupation','Former occupation',Object.values(backgroundSeeds).map(v=>v[3])),
        field('training','Training or apprenticeship'),prose('upbringing'),
        field('mentor','Mentor or ally',contacts),field('rival','Rival',contacts),
        field('ties','Guild, order or community',factions),prose('turning'),prose('obligation'),prose('drive')];
    const values={...p,...bg,nationality:nationalityInfo(p.nationality).name,
        race:p.race || ch.race || ch.bio?.race || '', status:p.status || 'Active',role:p.role || 'PC'};
    for (const {key} of biography) values[key]=ch.bio?.[key.slice(4)] ?? '';
    const promise=profileForm(ch.name,[
        {name:'Roster',fields:roster},{name:'Biography',fields:biography},
        {name:'Mystara',fields:world},{name:'Background',fields:origin}
    ],values,start,'<p class="sub-caption">Profile changes apply to the sheet and roster. Portrait, heraldry and birthday are in Notes.</p>');
    const input = k=>document.getElementById('nf-'+k);
    const guide=document.createElement('div');
    guide.className='nf-wide arc-panel origin-guide';
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='nf-wide link-btn';
    toggle.id='origin-ideas-toggle';
    toggle.title='Applies to all characters on this computer';
    const ideas=document.createElement('div');
    ideas.className='nf-wide';
    ideas.append(toggle,guide);
    input('standing').closest('label').before(ideas);
    const pages=document.querySelector('#notes-form-modal .profile-pages');
    const syncIdeas=()=>{ ideas.hidden=input('standing').closest('label').hidden; };
    pages.addEventListener('click',syncIdeas);
    syncIdeas();
    const update=()=>{
        toggle.textContent=originIdeasOn?'Hide regional ideas':'Show regional ideas';
        input('region').placeholder=originIdeasOn?'Use nationality for ideas':'';
        guide.hidden=!originIdeasOn;
        if (!originIdeasOn) {
            guide.replaceChildren();
            return;
        }
        const nationality=input('nationality').value;
        const seed=originSeed(nationality==='__custom__'?input('nationality-custom').value:nationality,input('region').value.trim());
        guide.innerHTML=String(originGuide(seed));
        guide.querySelector('#origin-fill')?.addEventListener('click',()=>{
            for (const key of ['occupation','upbringing','obligation']) {
                const el=input(key);
                if (!el.value.trim()) {
                    el.value=seed[key];
                    el.dispatchEvent(new Event('input',{bubbles:true}));
                }
            }
        });
    };
    toggle.onclick=()=>{
        setRegionalIdeas(!originIdeasOn);
        update();
    };
    for (const id of ['nationality','nationality-custom','region']) input(id).addEventListener(id==='nationality'?'change':'input',update);
    update();
    const result=await promise;
    if (!result || currentCharacter!==ch) return;
    // Avoid materialising inferred defaults or rewriting untouched long-form biography text.
    const changes=Object.fromEntries(Object.entries(result).filter(([key,val])=>
        val !== String(values[key] ?? '').replace(/\r\n?/g,'\n').trim()));
    saveOrigin(ch,changes);
    for (const {key} of [...roster,...world]) {
        if (!originShared.includes(key) && Object.hasOwn(changes,key)) ch.roster[key]=changes[key];
    }
    for (const {key} of biography) if (Object.hasOwn(changes,key)) ch.bio[key.slice(4)]=changes[key];
    syncNotesUI();
    if (Object.hasOwn(changes,'campaign') || Object.hasOwn(changes,'ruleMode')) refreshRuleDisplays();
    notesSave();
    renderBackground();
    renderOverview(true);
    renderNotesSearch();
    return true;
}

export function renderBackground() {
    const root=document.getElementById('mystara-background'), ch=currentCharacter;
    if (!root || !ch) return;
    const p=ch.roster || {}, bg=ch.bio?.background || {};
    const seed=originIdeasOn && originSeed(p.nationality,bg.region);
    const facts=groupedFacts(backgroundEntries(ch));
    const known = (ch.skills || []).map(s=>s.skillId);
    const contact=name=>(ch.campaignNotes?.npcs || []).find(c=>c.name===name);
    const place = name=>gazAllPlaces().filter(x=>x.p.name===name);
    patchHtml(root,String(safeHtml`<div class="panel-head"><h2>Mystaran background</h2>
        <div class="arc-actions">
        <label class="arc-check" title="Applies to all characters on this computer"><input type="checkbox" id="origin-ideas-enabled" ${originIdeasOn?'checked':''} data-on-change="setRegionalIdeas(this.checked)"> Regional ideas</label>
        <button type="button" class="btn btn-sm" data-on-click="editBackground()">${facts.length?'Edit background':'Create background'}</button></div></div>
        ${facts.length ? safeHtml`<dl class="origin-facts">${facts.map(({labels,value})=>{
            const label=labels.join(' / ');
            const npc=labels.some(k=>['Mentor or ally','Rival'].includes(k)) && contact(value);
            const hits=labels.some(k=>['Birthplace','Residence'].includes(k)) ? place(value) : [];
            return safeHtml`<div><dt class="eyebrow">${label}</dt><dd>${npc ?
                safeHtml`<button type="button" class="link-btn" data-on-click="openContactEditor(${npc.id})">${value}</button>` :
                hits.length===1 ? safeHtml`<button type="button" class="link-btn" data-on-click="gazOpenPlace(${hits[0].mapId},${hits[0].p.key})">${value}</button>` : value}</dd></div>`;
        })}</dl>` : safeHtml`<p class="ledger-note">Record where you grew up, who taught you and what drew you into adventure.</p>`}
        ${seed && safeHtml`<details class="origin-ideas"><summary>Regional ideas · ${seed.key} (${seed.source})</summary>
            <p>${seed.upbringing}. ${seed.obligation}</p>
            <div class="arc-actions">${seed.skills.map(k=>safeHtml`<button type="button" class="btn btn-sm" data-on-click="originSkill(${k})">${GENERAL_SKILLS_DATABASE[k].name}${known.includes(k)?' ✓':''}</button>`)}
            <button type="button" class="btn btn-sm" data-on-click="originLanguage()">Language · ${seed.language}</button></div>
            <p class="ledger-note">Optional suggestions. Choose a skill to review it before spending a slot. A check marks a skill already known.</p></details>`}`));
}

function originSkill(key) {
    const skill=GENERAL_SKILLS_DATABASE[key];
    if (!skill) return;
    if (!skill.hasSpec && currentCharacter.skills?.some(s=>s.skillId===key)) return sheetToast('Already trained in '+skill.name+'.');
    openAddSkillModal();
    document.getElementById('skill-select').value=key;
    onSkillSelectionChange();
}
async function originLanguage() {
    const ch=currentCharacter;
    const language=originSeed(ch.roster?.nationality,ch.bio?.background?.region)?.language;
    if (!language) return;
    const prior=String(ch.bio?.languages || '');
    if (prior.split(/[,;\n]/).some(s=>s.trim().toLowerCase()===language.toLowerCase())) return sheetToast(language+' is already listed.');
    if (!await sheetConfirm('Add '+language+' to the biography? This records a language without spending a skill slot.','Add language') || currentCharacter!==ch) return;
    ch.bio ||= {};
    ch.bio.languages=[prior,language].filter(Boolean).join(', ');
    const el=document.getElementById('bio-languages');
    if (el) {el.value=ch.bio.languages;notesAutoGrow(el);}
    notesSave();
    renderBioExtras();
}
registerActions({setRegionalIdeas,editBackground,originSkill,originLanguage});
