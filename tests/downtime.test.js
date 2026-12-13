const test=require('node:test');
const assert=require('node:assert/strict');
const {loadSheet,makeCharacter}=require('./helpers/sheet');
const sheet=loadSheet(), call=sheet.call, day=sheet.get('CAL.DAY');
sheet.run(`
setSaveHandler(null); // No live input fields in the headless sheet.
renderCalendarModal=renderGameClock=renderArcana=renderBirthday=syncInventoryUI=renderSpellbooks=saveChanges=()=>{};
loadCharacterToUI=data=>{currentCharacter=data;};
sheetToast=(text,options)=>{window.lastUndo=options.onAction};
sheetAlert=async()=>{};
`);
function setup(key='rest') {
    const ch=sheet.setCharacter(makeCharacter({characterClass:'Magic-User',level:12,coins:{gp:5000},
        hitPoints:{current:3,maximum:20},vaultCoins:{gp:0},arcana:{wizardXp:false,library:{own:true,value:12000}}}));
    const arc=call('arcanaState');
    arc.research=['one','two'].map(id=>({id,name:id,kind:'item',status:'active',days:7,gold:0,forge:{cost:1350,days:9,checks:[]}}));
    const cal=call('calendarState');
    cal.t+=27*day;
    const block={key,title:'At the school',days:2,rate:4};
    cal.downtime=[block];
    return {ch,arc,cal,block};
}

test('queue skips paused activities and crosses a Thyatian month without advancing time',()=>{
    const {cal,block}=setup();
    const start=cal.t;
    const rows=call('downtimeSchedule',[block,{days:28,paused:true},{days:7}],start);
    assert.equal(rows[2].start,start+2*day);
    assert.equal(rows[2].end,start+9*day);
    assert.equal(cal.t,start);
    assert.equal(call('calParts',rows[0].end).day,2);
});

test('partial rest respects campaign rules, timers and undo, without advancing research',async()=>{
    const {ch,cal,block,arc}=setup();
    const start=cal.t;
    ch.roster={campaign:'West'};
    call('setRuleCampaigns',{campaigns:[{name:'West',rules:{restHp:'4',spells:'manual'}}]});
    cal.timers=[{id:'t',name:'Meet the prince',ends:start+day}];
    const p=call('downtimePreview',block,1);
    assert.equal(p.healing,4);
    assert.equal(p.recovers,false);
    assert.ok(p.events.some(x=>x.includes('Meet the prince')));
    await call('advanceTime',day,p.options);
    assert.equal(ch.hitPoints.current,7);
    assert.equal(cal.t,start+day);
    assert.equal(block.days,1);
    assert.equal(arc.research[0].days,7);
    assert.equal(ch.coins.gp,5000);
    await sheet.context.lastUndo();
    const restored=sheet.get('currentCharacter');
    assert.equal(restored.calendar.t,start);
    assert.equal(restored.calendar.downtime[0].days,2);
    assert.equal(restored.hitPoints.current,3);
});

for (const counting of ['auto','hand']) test('only selected '+counting+' research advances, and charges once',async()=>{
    const {ch,cal,block,arc}=setup('research:one');
    arc.research[0].counting=counting;
    const p=call('downtimePreview',block,2);
    assert.equal(p.cost,1350);
    assert.equal(p.error,'');
    await call('advanceTime',2*day,p.options);
    assert.equal(arc.research[0].days,9);
    assert.equal(arc.research[1].days,7);
    assert.equal(ch.coins.gp,3650);
    assert.equal(cal.downtime.length,0);
    await sheet.context.lastUndo();
    assert.equal(sheet.get('currentCharacter').coins.gp,5000);
    assert.equal(sheet.get('currentCharacter').arcana.research[0].days,7);
});

test('invalid, overlong, unfunded and stale projects cannot advance',()=>{
    const {block,ch,arc}=setup('research:one');
    ch.coins.gp=1000;
    assert.match(call('downtimePreview',block,2).error,/Insufficient/);
    assert.equal(call('downtimePreview',block,1).error,'');
    for (const n of [0,0.5,3]) assert.ok(call('downtimePreview',block,n).error);
    arc.research[0].paused=true;
    assert.ok(call('downtimePreview',block,1).error);
    assert.equal(ch.coins.gp,1000);
});

test('craft study, mentor lessons and planned rations use existing records',async()=>{
    const {ch,arc,block,cal}=setup('craft:alchemy:alch_find');
    arc.craft.order='alchemy';
    arc.craft.study={id:'alch_find',days:0};
    arc.mentor.spells=[{id:'ice',level:2,name:'Frost',status:'studying',days:0}];
    ch.supplies={eatRations:true,eaters:2,openPortions:3};
    const p=call('downtimePreview',block,2);
    assert.equal(p.meals,4);
    assert.equal(p.short,1);
    assert.equal(ch.supplies.openPortions,3);
    assert.ok(p.cost>0);
    await call('advanceTime',2*day,p.options);
    assert.equal(arc.craft.study.days,2);
    assert.equal(ch.coins.gp,5000-p.cost);
    assert.equal(arc.mentor.spells[0].days,0);
    assert.equal(ch.supplies.openPortions,0);
    assert.equal(ch.chronicle.at(-1).data.downtime.estimatedGp,8);
    const lesson={key:'mentor:ice',days:2,title:'Lesson'};
    cal.downtime=[lesson];
    await call('advanceTime',day,call('downtimePreview',lesson,1).options);
    assert.equal(arc.mentor.spells[0].days,1);
    assert.equal(arc.craft.study.days,2);
    assert.equal(lesson.days,1);
});

test('reserving a training week leaves fees and checks to Combat Stats',async()=>{
    const {ch,cal}=setup();
    const training={weaponId:'axe_battle',target:'B',trainer:'S',started:'today',npc:true,weeks:0,paid:0};
    ch.weaponTraining={active:training};
    const act=call('downtimeActivities').find(a=>a.key.startsWith('week:'));
    const block={key:act.key,days:7,title:act.label};
    cal.downtime=[block];
    const p=call('downtimePreview',block,7);
    assert.match(p.hint,/250 gp/);
    await call('advanceTime',7*day,p.options);
    assert.equal(training.weeks,0);
    assert.equal(ch.coins.gp,5000);
    assert.equal(cal.downtime.length,0);
});
