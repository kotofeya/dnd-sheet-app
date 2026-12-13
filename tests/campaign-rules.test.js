const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet,makeCharacter} = require('./helpers/sheet');
function campaignFixture(){
    const s=loadSheet();
    const ch=s.setCharacter(makeCharacter({characterClass:'Magic-User',level:10,roster:{campaign:'Glantri'},
        arcana:{wizardXp:true,enchantRule:'revised',library:{own:true,value:50000}},
        hitPoints:{current:2,maximum:15},spellbook:{knownSpellIds:['arcane_sleep'],customSpells:[],preparedSpells:{arcane_sleep:1},castSpells:{arcane_sleep:1}}}));
    s.call('setRuleCampaigns',{campaigns:[{name:'Glantri',rules:{activeHp:'0',restHp:'4',spells:'rest',food:'on',
        pricing:'gaz3',wizardXp:'off',research:'hand',library:'0',houseItems:'off',blackmoor:'off'}}]});
    return {s,ch,call:s.call};
}

test('campaign policies follow membership without changing personal settings',()=>{
    const {ch,call}=campaignFixture();
    assert.equal(call('wizardXpOn'),false);
    assert.equal(call('libraryBonus',1),0);
    assert.equal(call('campaignRations',{eatRations:false}),true);
    assert.equal(call('defaultForge').rule,'gaz3');
    call('addResearchProject','spell');
    assert.equal(ch.arcana.research[0].counting,'hand');
    ch.roster.ruleMode='personal';
    assert.equal(call('defaultForge').rule,'revised');
    assert.equal(call('wizardXpOn'),true);
    assert.equal(call('libraryBonus',1),10);
    assert.equal(call('campaignRations',{eatRations:false}),false);
    delete ch.roster.ruleMode;
    ch.roster.campaign='Karameikos';
    assert.equal(call('campaignHealing',ch,true),2);
    assert.equal(call('campaignRecovery',ch,false),true);
    assert.equal(ch.arcana.research[0].counting,'hand');
});

test('calendar honours active days, full rest and manual spell recovery',async()=>{
    const {s,ch,call}=campaignFixture();
    s.run('renderArcana = renderSpellbooks = syncInventoryUI = renderSupplies = () => {}');
    await call('advanceTime',86400,{quiet:true});
    assert.equal(ch.hitPoints.current,2);
    assert.equal(ch.spellbook.castSpells.arcane_sleep,1);
    await call('advanceTime',86400,{quiet:true,rest:true});
    assert.equal(ch.hitPoints.current,6);
    assert.equal(ch.spellbook.castSpells.arcane_sleep,undefined);
    call('setRuleCampaigns',{campaigns:[{name:'Glantri',rules:{spells:'manual'}}]});
    ch.spellbook.castSpells.arcane_sleep=1;
    await call('advanceTime',86400,{quiet:true,rest:true});
    assert.equal(ch.spellbook.castSpells.arcane_sleep,1);
});

test('rules and campaign notes can be updated independently, copied and reset',()=>{
    const {call}=campaignFixture();
    const first=call('changeCampaign',[],'A',{notes:'Old'});
    const second=call('changeCampaign',first,'A',{rules:{activeHp:0,restHp:-2,wizardXp:'unknown',rulings:'Keep me'}});
    const third=call('changeCampaign',second,'A',{notes:'New'});
    assert.equal(third[0].rules.activeHp,'0');
    assert.equal(third[0].rules.restHp,undefined);
    assert.equal(third[0].rules.wizardXp,undefined);
    const copy=call('changeCampaign',third,'B',{rules:third[0].rules});
    const reset=call('changeCampaign',copy,'A',{rules:{}});
    assert.equal(reset[0].notes,'New');
    assert.equal(reset[0].rules,undefined);
    assert.equal(reset[1].rules.rulings,'Keep me');
    assert.equal(first[0].notes,'Old');
});

test('catalogue filters leave the source database and other campaigns untouched',()=>{
    const {s,ch,call}=campaignFixture();
    const db=s.get('RC_MAGIC_ITEMS');
    const list=call('campaignCatalogue',db);
    assert.ok(!list.some(x=>x.houseRule || x.group==='tech'));
    const plusFive=arr=>arr.find(x=>x.id==='ring_protection').variants.some(v=>v.suffix==='+5');
    assert.ok(!plusFive(list));
    assert.ok(plusFive(db));
    assert.ok(!call('catalogueChoicesForSlot','ringLeft').some(x=>x.name.includes('+5')));
    ch.roster.campaign='Other';
    assert.ok(plusFive(call('campaignCatalogue',db)));
});
