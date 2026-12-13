import { warriorProgress, warriorStudyDays } from './warrior-rules.js';
// The queue floats with the calendar. Only explicit planner advances consume a block.
import { registerActions } from './actions.js';
import { safeHtml, debouncedSave } from './state.js';
import { CAL, calendarState, calParts, calDateText, holidaysOn, activeStudies, advanceTime, downtimeSchedule } from './calendar.js';
import { campaignHealing, campaignRecovery } from './campaign-rules.js';
import { artifactsBlocking } from './artifacts.js';
import { campaignRations, foodDaysLeft } from './everyday.js';
import { monthlyBillsInfo } from './holdings.js';
import { researchCalc, researchGoldFor } from './arcana-rules.js';
import { SECRET_CRAFTS, CRAFT_CIRCLES } from './arcana-data.js';
import { arcanaFunds } from './arcana.js';
import { TRAINER_FEE, TRAINING_WEEKS, weaponNameOf } from './training.js';
import { renderOverview } from './overview.js';

const dtDate=t=>calDateText(calParts(t),false);
const dtDays=n=>n+' day'+(n===1?'':'s');
const dtMoney=n=>n.toLocaleString('en-US',{maximumFractionDigits:2})+' gp';
const dtBasic=['Custom activity','Full rest','Travel','Paid work','Crafting','Training','Social & faction business','Estate management'];

// Keep stable links to the specific project so a replacement never inherits its time.
export function downtimeActivities() {
    const ch=currentCharacter, arc=ch.arcana;
    const options=dtBasic.map((label,i)=>({key:i===1?'rest':'basic:'+i,label}));
    const linked=[];
    for (const s of activeStudies()) {
        let target, limit, fee, label=s.label, key=s.key, hint='';
        if (key==='craft') {
            target=arc.craft.study;
            const ability=SECRET_CRAFTS[arc.craft.order]?.abilities.find(x=>x.id===target.id);
            if (!ability) continue;
            key+=':'+arc.craft.order+':'+target.id;
            label+=' · '+ability.name;
            const circle=CRAFT_CIRCLES[ability.circle];
            limit=circle.cycle;
            fee=n=>n*circle.cost;
        } else if (key.startsWith('research:')) {
            target=arc.research.find(p=>'research:'+p.id===key);
            const calc=researchCalc(target);
            limit=calc.days;
            const done=Number(target.days)||0;
            fee=n=>Math.max(0,Math.min(Math.round(calc.cost)-(Number(target.gold)||0),
                researchGoldFor(target,done+n)-researchGoldFor(target,done)));
        } else if (key==='apprenticeship') {
            target=arc.mentor;
            limit=warriorProgress(ch).required;
            hint='Finish the pact in Arcana after the last study day.';
        } else {
            target=arc.mentor.spells.find(p=>'mentor:'+p.id===key);
            limit=warriorStudyDays(target);
            hint=target.method==='research'?'Double writing time':target.terms || (target.method==='solo'?'Check formula on first use':'Mentor gift · '+dtMoney(1000*target.level)+' handled separately.');
        }
        const remaining=limit-(Number(target.days)||0);
        if (remaining>0) linked.push({key,label,remaining,fee,hint,target,study:s.key});
    }
    const tr=ch.weaponTraining?.active;
    if (tr && tr.weeks<TRAINING_WEEKS[tr.target]) {
        const week=Number(tr.weeks)||0;
        linked.push({key:['week',tr.started,tr.weaponId,tr.target,week].join(':'),remaining:7,
            label:'Training week '+(week+1)+' · '+weaponNameOf(tr.weaponId),
            hint:'Time reservation only. Record the week, fee'+(tr.npc?' ('+dtMoney(TRAINER_FEE[tr.trainer]||0)+')':'')+' and any Roll20 check in Combat Stats.'});
    }
    return [...options,...linked];
}

export function downtimePreview(block,days,activities=downtimeActivities()) {
    const ch=currentCharacter, cal=calendarState();
    const activity=activities.find(a=>a.key===block.key);
    if (!activity) return {error:'Activity no longer available. Check the project or edit this block.'};
    if (!Number.isInteger(days)||days<1||days>block.days||days>3360) return {error:'Choose a whole number of days within this block.'};
    if (activity.remaining && days>activity.remaining) return {error:'Only '+dtDays(activity.remaining)+' left. Shorten this block before continuing.'};
    const end=cal.t+days*CAL.DAY, rest=block.key==='rest';
    const cost=activity.fee?.(days)||0;
    const hp=ch.hitPoints, healing=cal.settings.heal && hp?.current>0 && !artifactsBlocking('noNaturalHeal').length
        ? Math.max(0,Math.min(hp.maximum-hp.current,days*campaignHealing(ch,rest))) : 0;
    const bills=monthlyBillsInfo().parts.reduce((sum,p)=>sum+Math.max(0,calParts(end).monthAbs-p.paidTo)*p.perMonth,0);
    const supplies=ch.supplies||{};
    const meals=campaignRations(supplies)?days*Math.max(1,Number(supplies.eaters)||1):0;
    const short=meals?Math.max(0,meals-foodDaysLeft().portions):0;
    const events=cal.timers.filter(x=>x.ends>cal.t && x.ends<=end).map(x=>dtDate(x.ends)+' · Timer · '+x.name);
    for (let t=cal.t+CAL.DAY;t<=end;t+=CAL.DAY) {
        const p=calParts(t);
        for (const h of holidaysOn(p.month,p.day,p.year)) events.push(dtDate(t)+' · '+h.name);
    }
    const studies=activeStudies();
    const before=Number(activity.target?.days)||0;
    const options={
        rest, label:'Downtime · '+block.title+' ('+dtDays(days)+')',
        downtimeRecord:{activity:activity.label,notes:block.notes||'',estimatedGp:block.rate*days||0},
        studies:activity.study?[activity.study]:[],
        skipStudies:studies.filter(s=>s.auto && s.key!==activity.study).map(s=>s.key),
        // Runs inside the calendar undo snapshot, including any shortfall in paid study.
        onDaysApplied:()=>{
            const worked=activity.target?Math.max(0,(Number(activity.target.days)||0)-before):days;
            block.days-=Math.min(days,worked);
            if (!block.days) cal.downtime=cal.downtime.filter(b=>b!==block);
            if (worked<days) return 'Only '+dtDays(worked)+' of study credited. Unfinished days remain in the planner.';
        }
    };
    const shortage=cost>0 && cost>arcanaFunds();
    return {end,healing,bills,meals,short,events,cost,options,hint:activity.hint,recovers:campaignRecovery(ch,rest),
        error:shortage?'Insufficient Arcana funds for '+dtMoney(cost)+'. Choose fewer days or change the payment source.':''};
}

export function openDowntime() {
    const ch=currentCharacter;
    if (!ch || document.getElementById('downtime-planner')) return;
    const cal=calendarState(), queue=(cal.downtime||[]).slice();
    const dialog=document.createElement('dialog');
    dialog.id='downtime-planner';
    dialog.setAttribute('aria-labelledby','dt-title');
    dialog.innerHTML=String(safeHtml`<header><h2 id="dt-title">Downtime planner</h2>
        <button type="button" class="btn btn-sm" id="dt-close">Close</button></header>
        <div class="sub-caption">${ch.name} · ${dtDate(cal.t)}</div><div id="dt-page"></div>`);
    const el=id=>/** @type {HTMLElement} */ (dialog.querySelector('#dt-'+id));
    const page=el('page');
    const write=html=>{page.innerHTML=String(html);dialog.scrollTop=0;};
    const close=()=>{dialog.close();dialog.remove();};
    dialog.oncancel=()=>dialog.remove();
    el('close').onclick=close;
    function save() {
        if (ch!==currentCharacter) return close();
        cal.downtime=queue.slice();
        debouncedSave();
        renderOverview();
        show();
    }
    function show() {
        const schedule=downtimeSchedule(queue,cal.t);
        const next=queue.findIndex(b=>!b.paused);
        const end=schedule.at(-1)?.end??cal.t;
        const budget=queue.reduce((n,b)=>n+(b.paused?0:b.days*b.rate),0);
        const activities=downtimeActivities();
        write(safeHtml`
        <div class="dt-row"><strong>${dtDays((end-cal.t)/CAL.DAY)} planned · Until ${dtDate(end)}</strong>
        <button type="button" id="dt-add" class="btn btn-primary btn-sm">+ Add activity</button></div>
        ${budget>0 && safeHtml`<div>Estimated expenses · ${dtMoney(budget)} excluding Arcana fees and monthly bills</div>`}
        <p class="ledger-note">Activities run in order. Passing time elsewhere shifts the plan forward. Only “Review &amp; advance” spends planned days.</p>
        ${!queue.length && safeHtml`<p>Plan rest, travel, study or a custom project. Adding an activity leaves the calendar unchanged.</p>`}
        ${schedule.map(({block:b,start,end},i)=>{
            const a=activities.find(x=>x.key===b.key);
            const warning=!a?'Unavailable · edit or pause':b.days>a.remaining?'Only '+dtDays(a.remaining)+' needed · edit duration':'';
            return safeHtml`<section class="dt-block" data-row="${i}">
                <div class="dt-row"><strong>${b.title}</strong><span>${dtDays(b.days)}</span></div>
                <div>${b.paused?'Paused':dtDate(start)+' → '+dtDate(end)}</div>
                <div class="sub-caption">${a && a.label!==b.title?a.label:''} ${b.rate?' · Estimate '+dtMoney(b.days*b.rate):''}
                    ${!warning && a.fee?' · Arcana '+dtMoney(a.fee(b.days)):''}</div>
                ${b.notes && safeHtml`<p class="dt-note">${b.notes}</p>`}
                ${warning && safeHtml`<div class="dt-error">${warning}</div>`}
                <div class="arc-actions">
                ${i===next && !warning && safeHtml`<button type="button" class="btn btn-sm btn-primary" data-op="review">Review &amp; advance</button>`}
                <button type="button" class="btn btn-sm" data-op="edit">Edit</button>
                <button type="button" class="btn btn-sm" data-op="pause">${b.paused?'Resume':'Pause'}</button>
                ${i>0 && safeHtml`<button type="button" class="btn btn-sm" data-op="up" aria-label="Move earlier">↑</button>`}
                ${i<queue.length-1 && safeHtml`<button type="button" class="btn btn-sm" data-op="down" aria-label="Move later">↓</button>`}
                <button type="button" class="link-btn" data-op="remove">Remove</button></div></section>`;
        })}`);
        el('add').onclick=()=>edit(-1);
    }
    page.addEventListener('click',e=>{
        const button=/** @type {HTMLElement} */ (e.target).closest('[data-op]');
        if (!button) return;
        const i=Number(button.closest('[data-row]').getAttribute('data-row')), op=button.getAttribute('data-op');
        if (op==='edit') return edit(i);
        if (op==='review') return review(queue[i]);
        if (op==='remove') {button.textContent='Confirm removal';button.setAttribute('data-op','confirm');return;}
        if (op==='confirm') queue.splice(i,1);
        else if (op==='pause') queue[i]={...queue[i],paused:!queue[i].paused};
        else queue.splice(i+(op==='up'?-1:1),0,queue.splice(i,1)[0]);
        save();
    });
    function edit(index) {
        const old=queue[index], choices=downtimeActivities();
        const missing=old && !choices.some(x=>x.key===old.key);
        write(safeHtml`<form id="dt-edit">
            <label>Activity<select id="dt-kind" required class="stat-input">
                ${missing && safeHtml`<option value="">Choose a replacement activity</option>`}
                ${choices.map(x=>safeHtml`<option value="${x.key}">${x.label}</option>`)}</select></label>
            <div id="dt-help" class="ledger-note"></div>
            <label>Title<input class="stat-input" id="dt-name" maxlength="120" value="${old?.title||''}" placeholder="Defaults to activity name"></label>
            <div class="dt-fields">
                <label>Days<input class="stat-input" id="dt-days" type="number" required min="1" max="3360" value="${old?.days||1}"></label>
                <label>Extra gp per day<input class="stat-input" id="dt-rate" type="number" min="0" step="0.01" max="100000000" value="${old?.rate||0}"></label>
            </div>
            <div class="arc-actions"><button type="button" class="btn btn-sm" id="dt-week">1 week</button>
            <button type="button" class="btn btn-sm" id="dt-month">1 month · 28 days</button></div>
            <label>Notes<textarea class="stat-input" rows="3" id="dt-notes" placeholder="Location, contacts, requirements or expected outcome">${old?.notes||''}</textarea></label>
            <p class="ledger-note">Extra costs are estimates only. Linked studies use the usual Arcana payment rules. Other activities record time without granting money, items or skills.</p>
            <div id="dt-error" class="dt-error" role="alert"></div>
            <div class="arc-actions"><button class="btn btn-primary btn-sm" type="submit">Save activity</button><button class="btn btn-sm" type="button" id="dt-back">Cancel</button></div>
        </form>`);
        const kind=el('kind'), days=el('days');
        if (old && !missing) kind.value=old.key;
        const chosen=()=>choices.find(a=>a.key===kind.value);
        const help=()=>{
            const a=chosen();
            el('help').textContent=[a?.remaining && dtDays(a.remaining)+' available.',a?.hint].filter(Boolean).join(' ');
        };
        help();
        kind.onchange=()=>{
            const a=chosen();
            if (old && el('name').value===old.title && old.key!==kind.value) el('name').value='';
            days.value=String(a?.remaining||1);
            help();
        };
        el('week').onclick=()=>days.value='7';
        el('month').onclick=()=>days.value='28';
        el('back').onclick=show;
        el('edit').onsubmit=e=>{
            e.preventDefault();
            const a=chosen(), n=Number(days.value);
            if (!a) return;
            if (a.remaining && queue.some((b,i)=>i!==index && b.key===a.key)) {
                el('error').textContent='Already planned. Edit the existing block to change its duration.';
                return;
            }
            if (a.remaining && n>a.remaining) {el('error').textContent='Only '+dtDays(a.remaining)+' remaining.';return;}
            const block={key:a.key,title:el('name').value.trim()||a.label,days:n,rate:Number(el('rate').value),
                notes:el('notes').value.trim(),paused:!!old?.paused};
            if (old) queue[index]=block; else queue.push(block);
            save();
        };
        kind.focus();
    }
    function review(block) {
        write(safeHtml`<h3>${block.title}</h3>
            <label>Days to advance · ${block.days} remaining<input class="stat-input" type="number" min="1" max="${block.days}" value="${block.days}" id="dt-count"></label>
            <div id="dt-preview" aria-live="polite"></div>
            <p class="ledger-note">The usual calendar rules apply, including supplies, timers and automatic payments. Only the selected study receives progress. Resolve checks in Roll20.</p>
            <div class="arc-actions"><button type="button" class="btn btn-primary" id="dt-run">Advance</button>
            <button type="button" class="btn" id="dt-back">Back</button></div>`);
        const count=el('count'), run=/** @type {HTMLButtonElement} */ (el('run'));
        function preview() {
            const n=Number(count.value);
            const p=downtimePreview(block,n);
            run.disabled=!!p.error;
            run.textContent=run.disabled?'Advance':'Advance '+dtDays(n);
            el('preview').innerHTML=String(p.error?safeHtml`<p class="dt-error">${p.error}</p>`:safeHtml`
                <p><strong>${dtDate(cal.t)} → ${dtDate(p.end)}</strong></p>
                <p>${block.key==='rest'?'Full rest':'Active days'} · +${p.healing} HP · ${p.recovers?'Spell recovery enabled':'No automatic spell recovery'}</p>
                ${p.meals>0 && safeHtml`<p>Rations · ${p.meals} portions needed ${p.short?safeHtml`<span class="dt-error"> · Short by ${p.short}</span>`:''}</p>`}
                ${p.cost>0 && safeHtml`<p>Arcana payment · ${dtMoney(p.cost)}</p>`}
                ${p.bills>0 && safeHtml`<p>Wages and household bills through this date · ${dtMoney(p.bills)}</p>`}
                ${block.rate>0 && safeHtml`<p>Extra expenses · ${dtMoney(n*block.rate)} (estimate only)</p>`}
                ${p.hint && safeHtml`<p>${p.hint}</p>`}
                ${p.events?.length>0 && safeHtml`<details open><summary>Dates crossed · ${p.events.length}</summary><div class="dt-events">${p.events.map(x=>safeHtml`<div>${x}</div>`)}</div></details>`}`);
            return p;
        }
        count.oninput=preview;
        preview();
        el('back').onclick=show;
        run.onclick=async()=>{
            if (ch!==currentCharacter) return close();
            const p=preview();
            if (p.error) return;
            run.disabled=true;
            close();
            await advanceTime(Number(count.value)*CAL.DAY,p.options);
            renderOverview();
        };
    }
    document.body.appendChild(dialog);
    show();
    dialog.showModal();
}
registerActions({openDowntime});
