const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet,makeCharacter} = require('./helpers/sheet');

test('automatic sections ignore empty records and follow the current character', () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter());
    s.call('dominionState');
    const visible = (id,c=ch) => s.call('sheetTabVisible',c,'tab-'+id);
    for (const id of ['companions','holdings','mass','dominion','map','arcana']) assert.equal(visible(id),false,id);
    ch.atlas = {views:{world:{}}, pins:[]};
    assert.equal(visible('map'),false);
    ch.atlas.pins.push({name:'Keep'});
    ch.vessels = [{name:'Ship'}];
    ch.companions.push({kind:'mercenary'});
    ch.dominion.nobility.title = 'Baroness';
    for (const id of ['companions','holdings','mass','dominion','map']) assert.equal(visible(id),true,id);
    ch.sheetSections = {'tab-companions':'hide','tab-overview':'hide','tab-arcana':'show','tab-notes':'hide'};
    assert.equal(visible('overview'),true);
    assert.equal(visible('companions'),false);
    assert.equal(visible('arcana'),false);
    assert.equal(visible('notes'),false);
    const other = makeCharacter({characterClass:'Magic-User',sheetSections:{'tab-map':'show'}});
    for (const id of ['notes','map','arcana']) assert.equal(visible(id,other),true);
    assert.equal(ch.companions.length,1);
});

test('character creation requires six valid external scores, positive HP and explicit gold', () => {
    const s = loadSheet();
    s.call('openCreationGuide');
    assert.equal(s.call('ccHasData'),false);
    for (const k of s.get('ABILITY_LIST')) {
        assert.ok(s.call('ccStepProblem',1));
        s.call('ccSetBase',k,'12');
    }
    assert.equal(s.call('ccStepProblem',1),'');
    for (const v of ['','19','8.5','2']) {
        s.call('ccSetBase','strength',v);
        assert.ok(s.call('ccStepProblem',1));
    }
    s.call('ccSet','gold','0');
    s.call('ccSet','hp','0');
    assert.ok(s.call('ccStepProblem',4));
    s.call('ccSet','hp','6');
    assert.equal(s.call('ccStepProblem',4),'');
    s.call('ccSet','gold','');
    assert.ok(s.call('ccStepProblem',4));
});

test('Retain Power waits for all results before spending HP or changing rads',async () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({characterClass:'Magic-User',level:5,hitPoints:{current:25,maximum:25}}));
    const r = s.call('arcanaState').radiance;
    s.run('arcanaLog = arcanaSave = updateCombatVitals = () => {}; notesFormModal = async () => answers.shift()');
    for (const answers of [[null],[{result:8},null],[{result:8},{result:1},null]]) {
        s.context.answers = answers;
        await s.call('castRetainPower');
        assert.equal(ch.hitPoints.current,25);
        assert.equal(r.rads,0);
        assert.equal(r.rotted.length,0);
    }
    const part = s.get('RADIANCE_BODY_PARTS')[1];
    s.context.answers = [{result:8},{result:1},{part}];
    await s.call('castRetainPower');
    assert.equal(r.rads,8);
    assert.equal(ch.hitPoints.current,19);
    assert.equal(r.rotted[0],part);
});

test('cancelling growth leaves the dominion month and calendar untouched',async () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({dominion:{families:600,month:2,treasury:100,addXp:false}}));
    s.run('notesFormModal = async () => null');
    await s.call('endDominionMonth');
    assert.equal(ch.dominion.month,2);
    assert.equal(ch.dominion.treasury,100);
    assert.equal(ch.dominion.families,600);
    assert.equal(ch.calendar?.dominionMonth,undefined);
    s.run('domSave = domLog = renderGameClock = () => {}; notesFormModal = async () => ({result:3})');
    await s.call('endDominionMonth');
    assert.equal(ch.dominion.families,618);
    assert.equal(ch.dominion.month,3);
    await s.call('rollBaseConfidence');
    assert.equal(ch.dominion.confidence,213);
});

test('external checks preserve training rolls and familiar costs',async () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({experiencePoints:900,hitPoints:{current:10,maximum:10},
        weaponTraining:{active:{target:'E',trainer:'M',weaponId:'sword',weeks:2}}}));
    s.run('notesFormModal = async () => answers.shift(); trainingLog = renderTrainingPanel = updateClassStats = updateCombatVitals = compLog = () => {}; sheetConfirm = async () => true');
    s.context.answers = [null,{result:'27'},null,{result:'3'}];
    await s.call('rollTrainingCheck');
    assert.equal(ch.weaponTraining.active.check,undefined);
    await s.call('rollTrainingCheck');
    assert.equal(ch.weaponTraining.active.roll,27);
    const familiar = {name:'Owl',hd:1};
    assert.equal(await s.call('bindFamiliarCost',familiar),false);
    assert.equal(ch.experiencePoints,900);
    assert.equal(await s.call('bindFamiliarCost',familiar),true);
    assert.equal(familiar.hpTransferred,3);
    assert.equal(ch.hitPoints.maximum,7);
    assert.equal(ch.experiencePoints,600);
});

test('display grouping keeps distinct names and all labels, including case and spacing variants',()=>{
    const s=loadSheet();
    const groups=s.call('groupedFacts',[['Residence','Glantri City'],['Birthplace',' GLANTRI  CITY '],['Allegiance','Glantri']]);
    assert.equal(groups.length,2);
    assert.equal(groups[0].labels.join('/'),'Residence/Birthplace');
    assert.equal(groups[1].value,'Glantri');
    assert.equal(s.call('distinctValues',['Elf','elf','Elder Elf','Tower'],['Tower']).join('/'),'Elf/Elder Elf');
});
