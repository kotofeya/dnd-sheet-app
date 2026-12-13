import { registerActions } from './actions.js';
import { safeHtml, sheetConfirm, sheetAlert, sheetToast, safeSetVal, calculateModifier, debouncedSave } from './state.js';
import { warriorClass, warriorProgress, warriorMentorChange, warriorRequirements, warriorCanStudy, warriorStudyDays, warriorStudyActive } from './warrior-rules.js';
import { arcanaState, arcaneSpellChance, arcIntScore, arcaneLevel } from './arcana-rules.js';
import { arcanaLog, arcanaSave } from './arcana.js';
import { notesFormModal, openContactEditor } from './notes.js';
import { gameDateText, renderGameClock } from './calendar.js';
import { addResearchedSpell } from './arcana-research.js';
import { updateClassFeaturesDisplay, renderSpellbooks, magSpellsChanged } from './magic.js';
import { syncSkillsUI, getSpentSkillSlots, getTotalSkillSlots } from './skills.js';
import { switchRosterCharacter, renderClassRequirements, updateClassStats, switchTab } from './app.js';
import { openDowntime } from './downtime.js';
import { renderOverview } from './overview.js';

const awMethods = {mentor:'Mentor instruction',supervised:'Supervised writing',solo:'Unsupervised writing',
    research:'Independent research',dm:'DM grant',existing:'Existing spell'};
const awSelect = (key,label,options) => ({key,label,type:'select',options:options.map(([value,label])=>({value,label}))});
const awBtn = (label,action,index=-1) => safeHtml`<button type="button" class="btn btn-sm" data-on-click="warriorAction(${action}, ${index})">${label}</button>`;
const awNum = v=>Number.isSafeInteger(Number(v)) && Number(v)>=0;
function awRecord(text) {
    const m=arcanaState().mentor;
    (m.history ||= []).push({date:gameDateText(),level:currentCharacter.level,text});
    arcanaLog(text);
}
function awRefresh() {
    renderClassRequirements();
    updateClassFeaturesDisplay();
    magSpellsChanged();
    renderGameClock();
    renderOverview();
    arcanaSave();
}
function awKnown(ch,spell) {
    return (ch.spellbook?.knownSpellIds || []).includes(spell.id) ||
        ch.spellbook?.customSpells?.some(s=>s.id===spell.id || s.name.toLowerCase()===spell.name.toLowerCase());
}
function awWrite(ch,sp) {
    const book=ch.spellbook ||= {knownSpellIds:[],customSpells:[],preparedSpells:{}};
    if (sp.custom) {
        sp.discoveredId=sp.custom.id;
        if (!(book.customSpells ||= []).some(s=>s.id===sp.custom.id)) book.customSpells.push(sp.custom);
    } else addResearchedSpell(sp);
    if (!sp.discoveredId) return;
    const source={method:sp.method || 'mentor',mentor:sp.teacher,level:sp.level,date:gameDateText(),terms:sp.terms};
    if (sp.method==='solo' && sp.risk) Object.assign(source,{formula:'unverified',risk:sp.risk});
    (book.warriorSources ||= {})[sp.discoveredId]=source;
    sp.status='learned';
}
export function warriorTranscription(ch,p) {
    const m=ch.arcana.mentor;
    const prior=m.spells.find(s=>s.project===p.id);
    if (prior) { p.discoveredId=prior.discoveredId || prior.spellId || prior.id; return; }
    const id='writing_'+p.id;
    p.discoveredId=p.spellId || 'custom_'+id;
    m.spells.push({id,project:p.id,method:'research',status:'studying',days:0,writingDays:Math.max(1,Math.round(Number(p.writingDays)||1)),
        name:p.name,level:p.level,plan:{...p.plan},spellId:p.spellId});
}
export async function warriorAcquire(spells) {
    const ch=currentCharacter, p=warriorProgress(ch), m=arcanaState().mentor;
    const methods=['mentor','supervised','solo','dm','existing'];
    const values=await notesFormModal({title:spells.length===1 ? 'Learn '+spells[0].name : 'Learn '+spells.length+' spells',okText:'Record',
        fields:[awSelect('method','Acquisition',methods.map(k=>[k,awMethods[k]])),
            {key:'terms',label:'Gift, quest, oath or DM ruling',wide:true,hint:'Usual gift · 1,000 gp per spell level. Record payments separately.'}],
        extraHtml:String(safeHtml`<p class="ledger-note">Instruction and copying start a study in Arcana. Use Research &amp; Enchanting for independent discoveries at MU 9. DM grants and existing spells go straight into the book.</p>`)});
    if (!values || currentCharacter!==ch) return false;
    const {method,terms}=values;
    const direct=['dm','existing'].includes(method);
    if (!direct) {
        if (!p.level || p.paused) { await sheetAlert('Finish your apprenticeship or replace the lost mentor in Arcana first.'); return false; }
        if ((!p.independent || method!=='solo') && (!m.name || !warriorCanStudy(ch))) { await sheetAlert('Record an active mentor in Arcana first.'); return false; }
        if (spells.some(s=>s.level>p.cap)) { await sheetAlert('One or more spells exceed the Intelligence limit of '+p.cap+'.'); return false; }
        if (method==='solo' && !p.independent && !await sheetConfirm('Writing unsupervised risks a flawed formula and may break the pact. Record only a spell your mentor taught or the DM authorised.','Record study')) return false;
    }
    for (const spell of spells) {
        if (m.spells.some(s=>s.status==='studying' && s.name.toLowerCase()===spell.name.toLowerCase()) || awKnown(ch,spell)) {
            await sheetAlert(spell.name+' is already in the book or under study.'); return false;
        }
    }
    if (currentCharacter!==ch) return false;
    for (const spell of spells) {
        const sp={id:'study_'+crypto.randomUUID(),name:spell.name,level:Number(spell.level),days:0,status:'studying',method,terms,
            teacher:direct || method==='solo' ? '' : m.name,spellId:spell.isCustom ? '' : spell.id,
            custom:spell.isCustom ? spell : undefined,risk:method==='solo' && !p.independent ? 5*spell.level : 0};
        if (direct) awWrite(ch,sp);
        m.spells.push(sp);
        awRecord(awMethods[method]+' · '+sp.name+(terms?' · '+terms:''));
    }
    awRefresh();
    sheetToast(direct?'Added to spellbook.':'Study added to Arcana and Downtime.');
    return true;
}
export async function warriorCheckCast(book,id) {
    const record=book.warriorSources[id];
    if (record.formula==='flawed') { sheetToast('Rewrite the flawed spell in Arcana.'); return false; }
    if (record.formula!=='unverified') return true;
    const result=await notesFormModal({title:'First attempt · check formula',okText:'Record outcome',
        fields:[awSelect('outcome','Roll20 or DM result · '+record.risk+'% error',[['','Choose outcome'],['verified','Correct formula'],['flawed','Flawed formula']])]});
    if (!result?.outcome || currentCharacter?.spellbook!==book) return false;
    record.formula=result.outcome;
    const sp=arcanaState().mentor.spells.findLast(s=>s.discoveredId===id);
    awRecord((sp?.name || 'Spell')+' · formula '+result.outcome);
    if (result.outcome==='flawed') {
        if (book.preparedSpells) delete book.preparedSpells[id];
        if (book.castSpells) delete book.castSpells[id];
        if (sp) sp.status='flawed';
        awRefresh();
        return false;
    }
    debouncedSave();
    return true;
}
export function warriorSourceHtml(book,s) {
    const r=book.warriorSources?.[s.id];
    return safeHtml`<p class="sub-caption">${[awMethods[r?.method] || 'Existing spell',r?.mentor,r?.date,r?.terms,r?.formula==='unverified' ? 'Check on first use · '+r.risk+'% error' : r?.formula].filter(Boolean).join(' · ')}</p>`;
}
async function awEditMentor(ch,replace) {
    const m=arcanaState().mentor, p=warriorProgress(ch);
    const contacts=(ch.campaignNotes?.npcs || []).map(n=>['npc:'+n.id,n.name+' · contact']);
    const rows=await window.api.getCharactersList();
    if (currentCharacter!==ch) return;
    const links=[['','Enter by name'],...contacts,...rows.filter(r=>r.id!==currentFileName).map(r=>['sheet:'+r.id,r.name+' · roster'])];
    if (m.link && !links.some(([id])=>id===m.link)) links.push([m.link,m.name+' · unavailable']);
    const result=await notesFormModal({title:replace?'Swear a new pact':'Mentor & pact',okText:'Save pact',
        values:replace?{}:m,fields:[awSelect('link','Linked person',links),{key:'name',label:'Name if unlinked'},
            {key:'rank',label:'Mage level at pact',hint:'Must exceed Fighter level '+(replace?p.fighter:m.joined || p.start)},
            {key:'pact',label:'Service, geas and obligations',type:'textarea',wide:true},
            ...(!replace && m.estimatedStop ? [{key:'stop',label:'Fighter level when mentor was lost',hint:'Old sheet. Enter the level if known, otherwise the current level is used.'}] : []),
            {key:'ruling',label:'DM exception, if applicable',wide:true}]});
    if (!result || currentCharacter!==ch) return;
    const linked=links.find(([id])=>id===result.link);
    const name=result.link ? linked[1].replace(/ · (contact|roster|unavailable)$/,'') : result.name;
    const joined=replace?p.fighter:m.joined || p.start;
    if (!name || (!result.ruling && (!awNum(result.rank) || Number(result.rank)<=joined))) return sheetAlert('Choose a mentor and record a mage level higher than '+joined+', or enter the DM ruling.');
    if (result.stop && (!awNum(result.stop) || +result.stop<p.start || +result.stop>p.fighter)) return sheetAlert('The interruption must fall between pact level and current Fighter level.');
    if (result.stop) {m.stoppedAt=Number(result.stop); delete m.estimatedStop;}
    if (replace) {
        awRecord('Previous mentor · '+(m.name || 'unknown')+' · '+(m.pact || '')+' · '+p.gap+' missed Fighter levels');
        warriorMentorChange(ch,'replace');
        delete m.estimatedStop;
    }
    Object.assign(m,{name,joined,rank:result.rank,link:result.link,pact:result.pact,ruling:result.ruling,pactRecorded:true});
    awRecord([replace?'New pact':'Pact recorded',name,m.pact,m.ruling].filter(Boolean).join(' · '));
    awRefresh();
}
async function awSkills(ch) {
    const {instinct,arcane}=warriorRequirements(ch);
    const fields=[];
    if (!instinct) fields.push(awSelect('ability','Fighting Instinct · table ability',
        ['', 'strength','intelligence','wisdom','dexterity','constitution','charisma'].map(a=>[a,a || 'Choose with DM'])));
    if (!arcane) fields.push({key:'tradition',label:'Arcane Magic · tradition or school',hint:'Intelligence 12, one tradition and 12 months of study. Confirm mentor training with the DM.'});
    if (!fields.length && instinct?.freeSlots) return switchTab('tab-skills');
    const res=await notesFormModal({title:'Compulsory training',fields,okText:'Record skills',
        extraHtml:'<p class="ledger-note">Fighting Instinct grants one free rank. Enter a tradition to spend one slot on Arcane Magic. Choose a separate Strength skill under General Skills.</p>'});
    if (!res || ch!==currentCharacter) return;
    if (res.tradition && getSpentSkillSlots(ch)>=getTotalSkillSlots(ch)) return sheetAlert('No free skill slot. Use General Skills to record a DM grant.');
    const list=ch.skills ||= [];
    if (instinct && !instinct.freeSlots) Object.assign(instinct,{freeSlots:1,freeSource:'Arcane Warrior'});
    if (res.ability) list.push({skillId:'fighting_instinct',name:'Fighting Instinct',ability:res.ability,slots:1,freeSlots:1,freeSource:'Arcane Warrior',isCustom:true});
    if (res.tradition) list.push({skillId:'arcane_magic',name:'Arcane Magic',ability:'intelligence',subType:res.tradition,slots:1});
    syncSkillsUI();
    awRefresh();
}
async function awAdjust(ch) {
    const a=ch.abilities;
    const res=await notesFormModal({title:'Adjust abilities',okText:'Apply adjustment',
        fields:['strength','intelligence'].map(key=>({key,label:key+' · '+a[key].score+' · points to add',default:'0'})),
        extraHtml:String(safeHtml`<p>Each point costs 2 Wisdom. Wisdom ${a.wisdom.score} must stay at 9 or higher. Maximum raised score is 18. Confirm this adjustment with your DM.</p>`)});
    if (!res || ch!==currentCharacter) return;
    const cost=2*(+res.strength + +res.intelligence);
    if (!cost) return;
    if (!awNum(res.strength)||!awNum(res.intelligence)||a.wisdom.score-cost<9 ||
        +a.strength.score + +res.strength>18 || +a.intelligence.score + +res.intelligence>18) return sheetAlert('Enter whole increases within the ability limits.');
    for (const [key,change] of [['wisdom',-cost],['strength',+res.strength],['intelligence',+res.intelligence]]) {
        const score=Number(a[key].score)+Number(change);
        Object.assign(a[key],{score,modifier:calculateModifier(score)});
        safeSetVal(String(key).slice(0,3)+'-score',score);
    }
    awRecord(`Adjusted Wisdom −${cost}, Strength +${res.strength}, Intelligence +${res.intelligence}`);
    updateClassStats();
    syncSkillsUI();
    awRefresh();
}
async function warriorAction(action,index=-1) {
    const ch=currentCharacter;
    if (!warriorClass(ch)) return;
    const m=arcanaState().mentor, p=warriorProgress(ch);
    const sp=m.spells[index];
    if (action==='pact'||action==='replace') return awEditMentor(ch,action==='replace');
    if (action==='adjust') return awAdjust(ch);
    if (action==='skills') return awSkills(ch);
    if (action==='plan') return openDowntime();
    if (action==='link') {
        const id=m.link.slice(m.link.indexOf(':')+1);
        if (m.link.startsWith('sheet:')) return switchRosterCharacter(id);
        if (ch.campaignNotes?.npcs?.some(n=>n.id===id)) return openContactEditor(id);
        return sheetAlert('That contact is missing. Edit the pact to choose another.');
    }
    if (action==='complete' || action==='waive') {
        if (!p.valid || p.paused) return;
        if (action==='complete' && (!m.name || p.days<p.required)) return;
        if (action==='waive' && !await sheetConfirm('Record earlier training or a DM exemption without advancing the calendar?','Record exemption')) return;
        if (ch!==currentCharacter) return;
        m.apprentice=false;
        awRecord(action==='waive'?'Apprenticeship credited by DM':'Completed apprenticeship');
    } else if (['death','break','release'].includes(action)) {
        const text={death:'Death of mentor',break:'Pact broken · mentor becomes a sworn enemy',release:'Release from service'}[action];
        const result=await notesFormModal({title:text,okText:'Record event',fields:[{key:'note',label:action==='release'?'Final gift · normally 30,000 gp or more':'Circumstances or ruling',wide:true}],
            extraHtml:'<p class="ledger-note">Record any payment separately. Before MU 9, lost Fighter levels do not contribute to magic.</p>'});
        if (!result || ch!==currentCharacter || !warriorMentorChange(ch,action)) return;
        awRecord([text,m.name,result.note].filter(Boolean).join(' · '));
    } else if (action==='new') {
        const result=await notesFormModal({title:'Spell study',fields:[{key:'name',label:'Spell name'},{key:'level',label:'Spell level · 1–9'}]});
        if (!result || ch!==currentCharacter) return;
        const found=Object.values(GlobalSpellsDatabase).find(s=>s.casterType==='arcane' && s.name.toLowerCase()===result.name.toLowerCase());
        if (!result.name || (!found && (!awNum(result.level)||+result.level<1||+result.level>9))) return sheetAlert('Enter a spell and level, or choose a known title from the compendium.');
        return warriorAcquire([found || {name:result.name,level:+result.level}]);
    } else if (sp && action==='remove') {
        if (!await sheetConfirm('Remove this study record? Learned spells stay in the spellbook.','Remove') || currentCharacter!==ch) return;
        if (['unverified','flawed'].includes(ch.spellbook?.warriorSources?.[sp.discoveredId]?.formula))
            return sheetAlert('Resolve the formula in your spellbook before removing this record.');
        m.spells.splice(index,1);
    } else if (sp && action==='retry') {
        if (!warriorStudyActive(ch,sp)) return sheetAlert('Resume your training first.');
        sp.days=0;
        sp.status='studying';
        if (p.independent) sp.risk=0;
        awRecord('Restarted · '+sp.name);
    } else if (sp && ['pass','fail','override'].includes(action) && sp.status==='studying') {
        if (action==='override') {
            if (!await sheetConfirm('Record a DM-approved spell without further study or checks?','Grant spell') || ch!==currentCharacter) return;
            sp.method='dm'; sp.risk=0;
        } else if (sp.days<warriorStudyDays(sp) || !warriorStudyActive(ch,sp) || sp.level>p.cap) {
            return sheetAlert('Check study time, pact and Intelligence before completing this spell.');
        }
        if (action==='fail') { sp.status='failed'; sp.failures=(Number(sp.failures)||0)+1; }
        else awWrite(ch,sp);
        awRecord(sp.name+' · '+sp.status+' · '+awMethods[sp.method || 'mentor']);
    } else return;
    awRefresh();
}

export function warriorLearningLabel(tier, failures=0) {
    const p=warriorProgress(currentCharacter);
    if (tier>p.cap) return 'Above INT limit';
    if (!p.level) return 'Training required';
    const bonus=5*failures;
    return 'Learn '+arcaneSpellChance(tier,{bonus})+'%'+(bonus ? ' (+'+bonus+'% retry)' : '');
}

export function renderMentorCard() {
    const ch=currentCharacter, m=arcanaState().mentor, p=warriorProgress(ch);
    const {instinct,arcane,strength}=warriorRequirements(ch);
    const available=warriorCanStudy(ch);
    const status=m.freed?'Released':m.broken?'Broken pact · sworn enemy':m.dead?'Mentor deceased':m.name?'In service':'Mentor unrecorded';
    const row=(sp,i)=>{
        const need=warriorStudyDays(sp), writing=sp.method==='research';
        const active=sp.status==='studying';
        const ready=active && warriorStudyActive(ch,sp) && Number(sp.days)>=need && sp.level<=p.cap;
        const gift=['mentor','supervised'].includes(sp.method || 'mentor') ? (1000*sp.level).toLocaleString('en-US')+' gp customary gift' : '';
        return safeHtml`<div class="arc-panel"><div class="arc-row-head"><strong>${sp.name} · ${sp.level}</strong>
            ${active && !writing ? safeHtml`<strong>${warriorLearningLabel(sp.level,sp.failures)}</strong>` : ''}
            <span>${active ? (sp.days||0)+' / '+need+' days' : sp.status}</span></div>
            <p class="sub-caption">${[awMethods[sp.method || 'mentor'],sp.teacher,sp.terms || gift,sp.risk && active ? sp.risk+'% error on first use':''].filter(Boolean).join(' · ')}</p>
            <div class="arc-actions">${ready ? awBtn(writing?'Finish writing':'Learned','pass',i) : ''}
            ${ready && !writing ? awBtn('Failed','fail',i) : ''}
            ${active && !ready ? awBtn('DM grant','override',i) : ''}
            ${['flawed','failed'].includes(sp.status)?awBtn('Retry','retry',i):''}
            ${awBtn('Remove','remove',i)}</div></div>`;
    };
    return String(safeHtml`<div class="card" id="arcana-mentor-card">
        <div class="panel-head"><h2>Arcane apprenticeship</h2><strong>Fighter ${p.fighter} · MU ${p.level}</strong></div>
        <div class="tally"><span>Pact level <strong>${p.start}</strong></span><span>Intelligence limit <strong>${p.cap}</strong></span>
        <span>Missed levels <strong>${p.lost+p.gap}</strong></span>
        ${p.level && p.next<=36 ? safeHtml`<span>Next MU level at Fighter <strong>${p.next}</strong></span>`:''}
        <span>Independence <strong>${p.independent?'Reached':p.unlock<=36?'Fighter '+p.unlock:'Beyond level 36'}</strong></span></div>
        ${!p.valid ? safeHtml`<p class="ledger-note">Correct the pact level in the character header.</p>`:''}
        ${p.pending ? safeHtml`<p>Initial study · ${p.days} / ${p.required} days (${2*p.start} weeks)</p>`:''}
        <div class="arc-row-head"><strong>${m.name || 'Mentor'} ${m.rank?'· level '+m.rank:''}</strong><span>${status}</span></div>
        ${m.pact ? safeHtml`<p>${m.pact}</p>`:''}
        ${m.ruling ? safeHtml`<p>DM · ${m.ruling}</p>`:''}
        ${p.paused ? safeHtml`<p class="ledger-note">Progress suspended at Fighter ${m.stoppedAt || p.fighter}. ${m.estimatedStop?'Estimated from the old sheet. Check the level under Edit pact before replacing the mentor.':''}</p>`:''}
        <div class="arc-actions">${awBtn('Edit pact','pact')}${m.link?awBtn('Open mentor','link'):''}
        ${m.dead || m.broken ? awBtn('New mentor','replace'):''}
        ${p.pending && !p.paused ? (m.name && p.days>=p.required ? awBtn('Complete training','complete'):awBtn('Credit prior study','waive')):''}
        ${awBtn('Downtime','plan')}</div>
        <details class="arc-rules"><summary>Requirements &amp; pact events</summary>
        <p>Fighter 9 · STR 10 · INT 13. The mentor teaches Arcane Magic and receives knightly service in return.</p>
        <p>${instinct?.freeSlots?'✓':'○'} Fighting Instinct (bonus) · ${arcane?'✓':'○'} Arcane Magic · ${strength?'✓ '+strength.name:'○ Strength skill'}</p>
        <div class="arc-actions">${awBtn('Record skills','skills')}${awBtn('Adjust abilities','adjust')}
        ${available && m.name ? [awBtn('Mentor died','death'),awBtn('Break pact','break'),p.independent?awBtn('Release','release'):'']:''}</div></details>
        <div class="arc-row-head"><h3>Spell studies</h3>${p.level ? awBtn('Add spell','new'):''}</div>
        ${p.level && p.cap ? safeHtml`<div class="tally" aria-label="Spell learning chances">
            ${Array.from({length:p.cap},(_,i)=>safeHtml`<span>Level ${i+1} <strong>${arcaneSpellChance(i+1)}%</strong></span>`)}
        </div>
        <p class="sub-caption">Learning chance · GAZ3 common spell · (INT ${arcIntScore()} + MU ${arcaneLevel()}) × 2 − 3 per spell level. Each failed learning check adds 5 percentage points on retry. Maximum 94%.</p>` : ''}
        ${m.spells.map((s,i)=>s.status!=='learned'?row(s,i):'')}
        ${m.spells.some(s=>s.status==='learned')?safeHtml`<details class="arc-rules"><summary>Completed studies</summary>${m.spells.map((s,i)=>s.status==='learned'?row(s,i):'')}</details>`:''}
        ${m.history?.length?safeHtml`<details class="arc-rules"><summary>Pact history</summary>${[...m.history].reverse().map(e=>safeHtml`<p>${e.date} · Fighter ${e.level} · ${e.text}</p>`)}</details>`:''}
        <p class="ledger-note">Arcane scrolls require Read Magic. Check the 10% malfunction chance for scrolls and arcane-only items in Roll20.</p>
        <div class="arc-source">Mystara Extra Rules Compendium · Arcane Warrior</div></div>`);
}
registerActions({warriorAction});
