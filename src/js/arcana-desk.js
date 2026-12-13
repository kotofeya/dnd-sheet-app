// Character-owned research plans, stock, facilities and the dated record of discoveries.
import { registerActions } from './actions.js';
import { safeHtml, sheetAlert, sheetConfirm } from './state.js';
import { notesFormModal } from './notes.js';
import { CAL, calendarState, calParts, calDateText, gameDateText } from './calendar.js';
import { arcanaSave, arcanaLog, arcanaCharge, arcanaFunds, arcanaNoMoney } from './arcana.js';
import { arcanaState, libraryTotal, libraryMinimum, bookStudyDays, researchCalc, fmtDc, RESEARCH_KINDS, currentCraft, craftPendingMastery } from './arcana-rules.js';
import { CRAFT_CIRCLES, SCHOOL_COURSES } from './arcana-data.js';
import { craftStudyBlock, startCraftStudy } from './arcana-school.js';
import { newItemId } from './catalogue.js';

const deskField = (key,label,wide=false)=>({key,label,wide});
const deskText = (key,label)=>({key,label,type:'textarea',rows:3,wide:true});
const deskSelect = (key,label,options)=>({key,label,type:'select',options:options.map(([value,label])=>({value,label}))});
const deskButton = (label,action,id='',index=-1)=>safeHtml`<button type="button" class="btn btn-sm" data-on-click="deskAction(${action},${id},${index})">${label}</button>`;
const validCount = n=>Number.isSafeInteger(Number(n)) && Number(n)>=0;
const deskNotes = v=>v ? safeHtml`<p class="arc-desk-note">${v}</p>` : '';
const stationTypes = [['workshop','Workshop'],['full','Full laboratory'],['field','Field laboratory']];
const stationName = lab=>stationTypes.find(([k])=>k===lab.type)?.[1] || 'Workshop';
const stationValue = lab=>lab.type==='workshop'?Number(lab.value)||0:(lab.type==='full'?5000:3000)*lab.circle;

export function projectSupplies(a,p) {
    return (p.requirements || []).map(r=>{
        const stock = a.ingredients?.find(s=>s.id===r.id);
        const reserved = a.research.filter(q=>q.status==='active' && q.id!==p.id)
            .reduce((n,q)=>n+(q.requirements || []).filter(x=>x.id===r.id).reduce((m,x)=>m+Math.max(0,x.qty-x.used),0),0);
        const need = Math.max(0,r.qty-r.used);
        return {stock,need,reserved,short:Math.max(0,need+reserved-(stock?.qty || 0)),name:stock?.name || r.name};
    });
}
export function consumeSupplies(a,p) {
    const list = projectSupplies(a,p);
    if (p.status!=='active' || !list.some(x=>x.need) || list.some(x=>x.need && (!x.stock || x.short))) return false;
    list.forEach(({stock,need},i)=>{
        if (!need) return;
        stock.qty-=need;
        p.requirements[i].used+=need;
    });
    return true;
}
export function recordDiscovery(a,p,c) {
    const plan = p.plan || {};
    const lab = a.facilities?.find(l=>l.id===plan.lab);
    const book = a.library.books.find(b=>b.id===plan.book);
    const results = c.chances.map((ch,i)=>ch.label+' · '+ch.pct+'%'+(plan.checkNotes?.[i]?' · '+plan.checkNotes[i]:'')+(p.passedChecks ?
        (i<p.passedChecks?' passed':i===p.passedChecks?' failed':' unattempted'):''));
    const supplies = (p.requirements || []).map(r=>r.name+' × '+r.used+'/'+r.qty+' used');
    const snapshot = {project:p.id,kind:p.kind,name:p.name || RESEARCH_KINDS[p.kind],status:p.status,
        date:gameDateText(),start:p.startedOn,days:p.days,gold:p.gold,attempt:p.attempt||1,
        extra:(p.expenses || []).reduce((n,e)=>n+e.cost,0),xp:p.xpAwarded || 0,library:p.libraryAdded || 0,
        spell:p.discoveredId,item:p.itemAdded,partial:!!p.passedChecks && p.status==='success',
        details:[lab?.name,book?.title,plan.source,plan.notes,plan.result,plan.description,...results,...supplies].filter(Boolean).join(' · ')};
    (a.discoveries ||= []).push(snapshot);
}
function discoveryHtml(a) {
    const records = [...(a.discoveries || [])].reverse();
    for (const p of a.research) if (p.status!=='active' && !records.some(r=>r.project===p.id))
        records.push({project:p.id,kind:p.kind,status:p.status,date:p.resolvedAt?.slice(0,10),name:p.name,days:p.days,gold:p.gold,xp:p.xpAwarded});
    return safeHtml`<details id="research-archive" class="arc-rules"><summary>Discovery journal (${records.length})</summary>
        <div class="arc-actions"><input class="stat-input arc-input" type="search" aria-label="Search discoveries" placeholder="Name, notes, source…" data-on-input="deskFilter('research-archive')">
        <select class="stat-input arc-input" aria-label="Outcome" data-on-change="deskFilter('research-archive')"><option value="">All outcomes</option><option value="success">Discoveries</option><option value="failed">Failures</option></select></div>
        ${records.map(r=>safeHtml`<details data-record="${r.status}"><summary>${r.name || RESEARCH_KINDS[r.kind]} · ${r.partial?'Partial':r.status==='success'?'Success':'Failed'} · ${r.date}</summary>
            <p>${RESEARCH_KINDS[r.kind]} · Attempt ${r.attempt || 1} · ${r.days || 0} days · ${fmtDc(r.gold)} research · ${fmtDc(r.extra)} extra · ${r.xp || 0} XP · Library +${fmtDc(r.library)}</p>
            ${deskNotes(r.details)}</details>`)}
        <p class="ledger-note" data-empty>No matching records.</p>
    </details>`;
}
export function deskFilter(id) {
    const root = document.getElementById(id);
    if (!root?.querySelector('input[type=search]') || !root.querySelector('select')) return;
    const q = root.querySelector('input[type=search]').value.trim().toLowerCase().split(/\s+/);
    const status = root.querySelector('select').value;
    let count = 0;
    for (const el of root.querySelectorAll('[data-record],[data-book-state]')) {
        const text = (el.textContent+' '+(el.dataset.bookSource || '')).toLowerCase();
        const hide = !!(status && status!==(el.dataset.record || el.dataset.bookState)) || !q.every(w=>text.includes(w));
        el.toggleAttribute('hidden',hide);
        if (!hide) count++;
    }
    const empty = root.querySelector('[data-empty]');
    if (empty) empty.toggleAttribute('hidden',!!count);
}
export function libraryDeskHtml(lib) {
    const unread = lib.books.filter(b=>!b.studied);
    const total = libraryTotal(lib);
    const next = Array.from({length:9},(_,i)=>i+1).find(l=>libraryMinimum(l)>total);
    return safeHtml`<p class="ledger-note">${unread.length} unstudied · about ${unread.reduce((n,b)=>n+bookStudyDays(b),0)} days of reading · ${next ? fmtDc(libraryMinimum(next)-total)+' to support level '+next : 'All nine levels supported'} · ${fmtDc(lib.fromResearch)} from discoveries</p>
        ${lib.books.length>0 && safeHtml`<div class="arc-actions"><input type="search" class="stat-input arc-input" aria-label="Search books" placeholder="Title, subject, source, notes…" data-on-input="deskFilter('research-books')">
        <select class="stat-input arc-input" aria-label="Study status" data-on-change="deskFilter('research-books')"><option value="">All books</option><option value="unread">Unstudied</option><option value="studied">Studied</option></select></div><p class="ledger-note" data-empty hidden>No matching books.</p>`}`;
}

export function deskHtml(a,active) {
    const plans = active.map(p=>({p,c:researchCalc(p)}));
    const left = plans.reduce((n,{p,c})=>n+Math.max(0,c.cost-(p.gold || 0)),0);
    const funds = arcanaFunds();
    const labs = a.facilities || [], stock = a.ingredients || [];
    const need = plans.flatMap(({p})=>projectSupplies(a,p)).filter(x=>x.need && x.short);
    return safeHtml`<div class="arc-panel arc-desk">
        <div class="tally"><span>Active <strong>${active.length}</strong></span><span>Awaiting result <strong>${plans.filter(({p,c})=>p.days>=c.days).length}</strong></span>
        <span>Remaining <strong>${fmtDc(left)}</strong></span><span>${left>funds?'Short '+fmtDc(left-funds):'Funds cover research'}</span></div>
        ${need.length>0 && deskNotes('Components short · '+[...new Set(need.map(s=>s.name+' × '+s.short))].join(', '))}
        <details class="arc-rules" id="research-labs"><summary>Laboratories &amp; workshops (${labs.length})</summary>
        <p class="ledger-note">GAZ3 alchemy · Full laboratory 5,000 gp per circle. Field laboratory 3,000 gp per circle through III, half chance, 10 uses per refill. Recording a facility assumes it is already paid for.</p>
        ${labs.map(l=>safeHtml`<div class="gear-line"><strong>${l.name} · ${stationName(l)} ${l.type==='workshop'?'':' · Circle '+l.circle}</strong>
        ${l.place} · ${fmtDc(stationValue(l))} ${l.type==='field'?l.uses+' / 10 uses':''}
        ${deskButton('Edit','lab',l.id)}${l.type==='field' && deskButton('Refill · 500 gp','refill',l.id)}
        ${l.type!=='workshop' && deskButton('Experiment','experiment',l.id)}
        ${l.type==='full' && deskButton('Monthly supplies · 500 gp','upkeep',l.id)}</div>${deskNotes(l.notes)}`)}
        ${deskButton('Add facility','lab')}
        ${(a.experiments || []).slice().reverse().map(e=>deskNotes(e.date+' · '+e.name+' · '+e.result+' · '+fmtDc(e.cost)))}
        </details>
        <details class="arc-rules" id="research-stock"><summary>Ingredients &amp; rare components (${stock.length})</summary>
        <p class="ledger-note">Keep research stock here separately from Inventory. Assign quantities in a project, then record their use when the DM calls for it. Stock values are estimates.</p>
        ${stock.map(s=>safeHtml`<div class="gear-line"><strong>${s.name} × ${s.qty}</strong>${s.source} ${s.hd?'· '+s.hd+' HD':''} · ${fmtDc(s.value*s.qty)} ${deskButton('Edit stock','stock',s.id)}</div>${deskNotes(s.notes)}`)}
        ${deskButton('Add ingredient','stock')}</details>
        ${discoveryHtml(a)}
    </div>`;
}
export function projectDeskHtml(p,c) {
    const a = arcanaState(), plan = p.plan || {}, active = p.status==='active';
    const lab = a.facilities?.find(l=>l.id===plan.lab);
    const book = a.library.books.find(b=>b.id===plan.book);
    const days = Math.max(0,c.days-(p.days || 0));
    const finish = !p.paused && p.counting!=='hand' && days ? calDateText(calParts(calendarState().t+days*CAL.DAY),false) : '';
    const supplies = projectSupplies(a,p), expenses = p.expenses || [];
    const extra = expenses.reduce((n,e)=>n+e.cost,0);
    const reference = p.kind==='spell' && p.spellId ? GlobalSpellsDatabase[p.spellId] : null;
    const component = p.forge?.item?.forgeOptions?.component;
    return safeHtml`<details class="arc-rules arc-desk" id="desk-${p.id}">
        <summary>Project plan &amp; costs · ${days} days remaining · ${fmtDc(Math.max(0,c.cost-(p.gold || 0)))} left ${finish?' · '+finish:''}</summary>
        <div class="gear-line"><strong>${[plan.source,lab?.name,book?.title].filter(Boolean).join(' · ') || 'Research notes'}</strong>
        ${active && deskButton('Edit plan','plan',p.id)}</div>
        ${reference && deskNotes([reference.range,reference.duration,reference.effect,reference.description].filter(Boolean).join(' · '))}
        ${reference && currentCharacter.spellbook?.knownSpellIds?.includes(reference.id) && deskNotes('Already in your spellbook.')}
        ${p.kind==='spell' && p.isNew && deskNotes([plan.range,plan.duration,plan.effect,plan.description].filter(Boolean).join(' · '))}
        ${deskNotes(plan.notes)}${deskNotes(plan.result)}
        ${p.kind!=='spell' && c.chances.length>0 && safeHtml`<div class="gear-line"><strong>Enchantment checks</strong>
            ${active && deskButton('Record Roll20 results','checks',p.id)}</div>
            ${c.chances.map((check,i)=>deskNotes((i+1)+'. '+check.label+' · '+check.pct+'% · '+(plan.checkNotes?.[i] || 'No result recorded')))}`}
        ${component && deskNotes('Forge component · '+component)}
        <p class="ledger-note">${p.kind==='spell'?'Typical component · creature of at least '+p.level+' HD':'Plan a component for each magical effect.'}</p>
        ${supplies.map((s,i)=>safeHtml`<div class="gear-line"><strong>${s.name} · ${p.requirements[i].used} / ${p.requirements[i].qty} used</strong>
        ${s.need && s.short?'Short '+s.short:s.need?'In stock':'Used'} ${s.stock?.hd && p.kind==='spell' && Number(s.stock.hd)<p.level?'Check HD with DM':''}
        ${active && deskButton('Adjust','require',p.id,i)}</div>`)}
        <div class="arc-actions">${active && deskButton('Assign component','require',p.id)}
        ${active && supplies.some(s=>s.need) && deskButton('Use assigned stock','consume',p.id)}
        ${active && deskButton('Record extra expense','expense',p.id)}</div>
        <details><summary>Ledger · ${fmtDc(p.gold)} research + ${fmtDc(extra)} expenses</summary>
        ${(p.payments || []).map(e=>deskNotes(e.date+' · Day '+e.from+' → '+e.to+' · '+fmtDc(e.cost)))}
        ${expenses.map(e=>deskNotes(e.date+' · '+e.name+' · '+fmtDc(e.cost)+(e.pay==='yes'?' · paid':' · recorded')))}
        </details></details>`;
}

export function schoolDeskHtml(a) {
    const course = SCHOOL_COURSES.find(x=>x.id===a.school.nextCourse);
    const craft = currentCraft(), learned = a.craft.learned;
    const pending = craft && craftPendingMastery(craft,learned);
    const ab = craft?.abilities.find(x=>x.id===(a.craft.study?.id || a.craft.goal));
    const cycle = ab && CRAFT_CIRCLES[ab.circle];
    const days = cycle && Math.max(0,cycle.cycle-(a.craft.study?.days || 0));
    const block = ab && craftStudyBlock(craft,ab);
    return safeHtml`<details class="arc-rules" id="research-school"><summary>Study plan · ${a.school.done.length} courses completed</summary>
        ${deskButton('Plan studies','school')}
        ${course && deskNotes('Next course · '+course.name+' · '+course.text)}
        ${deskNotes(a.school.notes)}
        ${craft && deskNotes(craft.name+' · '+craft.abilities.filter(x=>learned[x.id]).length+' / '+craft.abilities.length+' secrets learned')}
        ${pending && deskNotes(pending.name+' · '+Math.max(0,CRAFT_CIRCLES[pending.circle].xp-(learned[pending.id].xpEarned || 0))+' mastery XP still needed')}
        ${ab && !learned[ab.id] && safeHtml`<div class="gear-line"><strong>${ab.name} · Circle ${ab.circle}</strong>${days} days · ${fmtDc(days*cycle.cost)} remaining
            ${a.craft.study?'In study':block || deskButton('Start study','study',ab.id)}</div>`}
    </details>`;
}

async function editStation(a,id,lab) {
    const list = (lab?a.facilities:a.ingredients) || [];
    const old = list.find(x=>x.id===id);
    const result = await notesFormModal({title:lab?'Laboratory or workshop':'Research ingredient',canDelete:!!old,
        values:old || (lab?{circle:1,uses:10}:{qty:1}),fields:[deskField('name','Name',true),
        ...(lab?[deskSelect('type','Facility',stationTypes),deskField('place','Location'),deskField('circle','Laboratory circle (1–5)'),
            deskField('uses','Field uses left (0–10)'),deskField('value','Workshop value (gp)')]:
            [deskField('qty','Quantity'),deskField('value','Value each (gp)'),deskField('source','Origin / supplier'),deskField('hd','Creature HD')]),
        deskText('notes','Notes & acquisition') ]});
    if (!result) return false;
    if (result==='__delete__') {
        if (a.research.some(p=>p.status==='active' && (lab?p.plan?.lab===id:p.requirements?.some(r=>r.id===id)))) {
            await sheetAlert('An active project still refers to this entry.'); return false;
        }
        list.splice(list.indexOf(old),1);
    } else {
        const numbers = lab?['value','circle','uses']:['value','qty'];
        if (!result.name || numbers.some(k=>!validCount(result[k])) ||
            (lab && result.type!=='workshop' && (result.circle<1 || result.circle>(result.type==='field'?3:5) || result.uses>10))) {
            await sheetAlert('Enter a name and whole amounts. Field laboratories support circles 1–3 and up to 10 uses.'); return false;
        }
        numbers.forEach(k=>result[k]=Number(result[k]));
        if (old) Object.assign(old,result);
        else list.push({...result,id:newItemId()});
    }
    if (lab) a.facilities=list;
    else a.ingredients=list;
    return true;
}

async function facilityUse(a,action,id) {
    const lab = a.facilities.find(l=>l.id===id);
    if (!lab) return false;
    const field = lab.type==='field';
    let cost = 500, result = action==='refill'?'Field laboratory refill':'Monthly laboratory supplies';
    if (action==='experiment') {
        if (field && !lab.uses) { await sheetAlert('Restock this field laboratory first.'); return false; }
        const res = await notesFormModal({title:lab.name,okText:'Record experiment',
            fields:[deskField('name','Experiment or formula'),deskSelect('circle','Circle',Array.from({length:lab.circle},(_,i)=>[i+1,String(i+1)])),
            deskText('outcome','Roll20 result & notes'),deskSelect('pay','Components',[['no','Already paid / supplied'],['yes','Pay 1,000 gp now']])],
            extraHtml:field?'<p>Field laboratory · half normal chance. Uses one supply.</p>':''});
        if (!res || !res.name) return false;
        result = res.name+' · Circle '+res.circle+' · '+res.outcome;
        cost = res.pay==='yes'?1000:0;
    } else if (!await sheetConfirm(result+' for '+lab.name+' · 500 gp from the research payment source?','Pay 500 gp')) return false;
    if (!arcanaCharge(cost)) { await sheetAlert(arcanaNoMoney(cost)); return false; }
    if (action==='refill') lab.uses=10;
    if (action==='experiment' && field) lab.uses--;
    (a.experiments ||= []).push({date:gameDateText(),name:lab.name,result,cost});
    arcanaLog(lab.name+' · '+result+' · '+fmtDc(cost));
    return true;
}
async function deskAction(action,id,index) {
    const a = arcanaState();
    const p = a.research.find(x=>x.id===id);
    if (action==='lab' || action==='stock') {
        if (!await editStation(a,id,action==='lab')) return;
    } else if (['upkeep','refill','experiment'].includes(action)) {
        if (!await facilityUse(a,action,id)) return;
    } else if (action==='study') {
        return startCraftStudy(id);
    } else if (action==='school') {
        const craft = currentCraft();
        const choices = SCHOOL_COURSES.filter(c=>c.repeatable || (!a.school.done.some(d=>d.id===c.id) && c.id!==a.school.current?.id));
        const res = await notesFormModal({title:'Great School study plan',values:{...a.school,goal:a.craft.goal},fields:[
            deskSelect('nextCourse','Next course',[['','Undecided'],...choices.map(c=>[c.id,c.name])]),
            ...(craft?[deskSelect('goal','Secret to study next',[['','Undecided'],...craft.abilities.filter(x=>!a.craft.learned[x.id]).map(x=>[x.id,x.name])])]:[]),
            deskText('notes','Tutors, obligations & study notes')]});
        if (!res) return;
        a.school.nextCourse=res.nextCourse;
        a.school.notes=res.notes;
        if (craft) a.craft.goal=res.goal;
    } else if (!p || p.status!=='active') return;
    else if (action==='plan') {
        const res = await notesFormModal({title:p.name || 'Project plan',values:p.plan || {},fields:[
            deskField('source','Library, mentor or formula',true),
            deskSelect('book','Reference volume',[['','None'],...a.library.books.map(b=>[b.id,b.title])]),
            deskSelect('lab','Workplace',[['','Unassigned'],...(a.facilities || []).map(l=>[l.id,l.name])]),
            ...(p.kind==='spell' && p.isNew?[deskField('range','Range'),deskField('duration','Duration'),deskField('effect','Effect',true),deskText('description','Spellbook description')]:[]),
            deskText('notes','Method, ingredients & quest leads'),deskText('result','Roll20 results and DM rulings')]});
        if (!res) return;
        p.plan={...p.plan,...res};
    } else if (action==='checks') {
        const checks = researchCalc(p).chances;
        const values = Object.fromEntries(checks.map((x,i)=>['check'+i,p.plan?.checkNotes?.[i] || '']));
        const res = await notesFormModal({title:'Enchantment checks',values,
            fields:checks.map((x,i)=>deskField('check'+i,(i+1)+'. '+x.label+' · '+x.pct+'%',true)),
            extraHtml:'<p>Enter the results from Roll20. Use the outcome controls on the project to finish the attempt.</p>'});
        if (!res) return;
        (p.plan ||= {}).checkNotes=checks.map((_,i)=>res['check'+i]);
    } else if (action==='expense') {
        const res = await notesFormModal({title:'Expense outside the research price',fields:[
            deskField('name','Expense'),deskField('cost','Whole gp'),deskSelect('pay','Payment',[['no','Already paid · record only'],['yes','Deduct from research funds']])],
            extraHtml:'<p>Forge materials already included in the price do not need another entry. Extras do not award XP or increase library value.</p>'});
        if (!res) return;
        if (!res.name || !validCount(res.cost) || Number(res.cost)<1) return sheetAlert('Enter a description and positive whole gp.');
        if (res.pay==='yes' && !arcanaCharge(Number(res.cost))) return sheetAlert(arcanaNoMoney(res.cost));
        (p.expenses ||= []).push({...res,date:gameDateText(),cost:Number(res.cost)});
        arcanaLog((p.name || RESEARCH_KINDS[p.kind])+' · '+res.name+' · '+fmtDc(res.cost));
    } else if (action==='require') {
        const req = p.requirements || [], old = req[index];
        const choices = (a.ingredients || []).filter(s=>s.id===old?.id || !req.some(r=>r.id===s.id));
        if (!choices.length) return sheetAlert('Add an ingredient in Ingredients & rare components first, or adjust the quantity already assigned.');
        const res = await notesFormModal({title:'Assign a component',values:old || {qty:1},canDelete:!!old && !old.used,
            fields:[deskSelect('id','Ingredient',choices.filter(s=>!old || s.id===old.id).map(s=>[s.id,s.name+' · '+s.qty+' available'])),
                deskField('qty','Total needed, including used')]});
        if (!res) return;
        if (res==='__delete__') req.splice(index,1);
        else {
            if (!validCount(res.qty) || Number(res.qty)<(old?.used || 1)) return sheetAlert('Enter a positive quantity at least as large as the amount used.');
            if (old) old.qty=Number(res.qty);
            else req.push({id:res.id,name:choices.find(s=>s.id===res.id).name,qty:Number(res.qty),used:0});
        }
        p.requirements=req;
    } else if (action==='consume') {
        if (!await sheetConfirm('Deduct outstanding quantities from research stock? This records actual use even if research later fails.','Use components')) return;
        if (!consumeSupplies(a,p)) return sheetAlert('Insufficient stock after allowing for other active projects. No quantities changed.');
        arcanaLog('Used research components for '+(p.name || RESEARCH_KINDS[p.kind])+'.');
    } else return;
    arcanaSave();
}
registerActions({deskAction,deskFilter});
