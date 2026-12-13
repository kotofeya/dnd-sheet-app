const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet,makeCharacter} = require('./helpers/sheet');
const sheet = loadSheet();
sheet.run('syncInventoryUI = sheetToast = renderSpellbooks = () => {}');
sheet.context.api = {saveCharacter:async()=>null};
const call = sheet.call;
function wizard() {
    const ch = sheet.setCharacter(makeCharacter({characterClass:'Magic-User',level:12,
        coins:{gp:6000},vaultCoins:{gp:0},inventory:[],arcana:{wizardXp:false,library:{own:true,value:12000}}}));
    call('arcanaState');
    return ch;
}

test('research stops charging at the quoted total, even on partial final days and later corrections',()=>{
    const ch=wizard();
    const p={id:'one',kind:'item',status:'active',days:0,gold:0,forge:{cost:1350,days:9,checks:[]}};
    assert.equal(call('setResearchDays',p,8),true);
    assert.equal(ch.coins.gp,5000);
    assert.equal(call('setResearchDays',p,11),true);
    assert.equal(p.gold,1350);
    assert.equal(ch.coins.gp,4650);
    call('setResearchDays',p,8);
    assert.equal(ch.coins.gp,5000);
    assert.equal(p.payments.reduce((n,e)=>n+e.cost,0),1000);
    const ordinary={kind:'item',effects:'1',permanent:false,charges:1};
    assert.equal(call('researchGoldFor',ordinary,14),1100);
});

test('calendar pauses when funding runs out and resuming clears the stale money warning',()=>{
    const ch=wizard();
    ch.coins.gp=1000;
    call('addResearchProject','spell',{name:'Study',level:4});
    const p=ch.arcana.research[0];
    call('researchTimePassed',15);
    assert.equal(p.days,8);
    assert.equal(p.gold,1000);
    assert.equal(p.pausedReason,'money');
    call('updateResearch',p.id,'paused',false);
    assert.equal(p.pausedReason,'');
    ch.coins.gp=3000;
    call('researchTimePassed',6);
    assert.equal(p.days,11);
    assert.equal(ch.coins.gp,0);
});

test('components are allocated across projects and no partial consumption is possible',()=>{
    const a=wizard().arcana;
    a.ingredients=[{id:'dust',name:'Dust',qty:3},{id:'pearl',name:'Pearl',qty:1}];
    const p={id:'one',status:'active',requirements:[{id:'pearl',qty:1,used:0},{id:'dust',qty:2,used:0}]};
    const q={id:'two',status:'active',requirements:[{id:'dust',qty:2,used:0}]};
    a.research=[p,q];
    assert.equal(call('projectSupplies',a,p)[1].short,1);
    assert.equal(call('consumeSupplies',a,p),false);
    assert.equal(a.ingredients[1].qty,1);
    q.status='failed';
    assert.ok(call('consumeSupplies',a,p));
    assert.equal(a.ingredients[0].qty,1);
    assert.equal(call('consumeSupplies',a,p),false);
});

test('retry keeps plans independent, and discovery, library and spellbook credit survive reopening',()=>{
    const ch=wizard(), a=ch.arcana;
    call('addResearchProject','spell',{name:'Frost Petal',level:2,source:'new',isNew:true,
        plan:{range:'60 feet',description:'A petal of ice.',notes:'First draft',result:'Failed in Roll20'},
        requirements:[{id:'ice',name:'Ice',used:1,qty:1}]});
    const p=a.research[0];
    call('resolveResearch',p.id,false);
    call('retryResearch',p.id);
    const q=a.research[1];
    q.plan.notes='Revised';
    assert.equal(p.plan.notes,'First draft');
    assert.equal(q.requirements[0].used,0);
    assert.equal(q.plan.result,undefined);
    assert.match(a.discoveries[0].details,/Failed in Roll20/);
    call('setResearchDays',q,9);
    call('resolveResearch',q.id,true);
    assert.equal(ch.spellbook.customSpells[0].range,'60 feet');
    assert.equal(ch.spellbook.annotations[q.discoveredId].notes,'Revised');
    assert.equal(a.discoveries.length,2);
    assert.match(a.discoveries[0].details,/First draft/);
    call('resolveResearch',q.id,true);
    assert.equal(a.discoveries.length,2);
    call('reopenResearch',q.id);
    call('resolveResearch',q.id,true);
    assert.equal(a.library.value,12200);
    assert.equal(ch.spellbook.customSpells.length,1);
    assert.equal(call('addResearchedSpellToLibrary',q.name,2,q.discoveredId),0);
});

test('completed enchantment records its maker and the workplace exactly once',()=>{
    const ch=wizard();
    ch.name='Livia';
    ch.arcana.facilities=[{id:'lab',name:'North Tower',place:'Glantri'}];
    call('addResearchProject','item',{name:'Amber Seal',effects:'2',plan:{lab:'lab',checkNotes:['Passed'],result:'Accepted'}});
    const p=ch.arcana.research[0];
    call('resolveResearch',p.id,true);
    const story=ch.inventory[0].story;
    assert.equal(story.creator,'Livia');
    assert.equal(story.place,'Glantri');
    assert.match(story.history,/North Tower/);
    assert.match(ch.arcana.discoveries[0].details,/Passed/);
    call('reopenResearch',p.id);
    call('resolveResearch',p.id,true);
    assert.equal(ch.inventory.length,1);
    assert.equal(story.history.split('North Tower').length,2);
});
