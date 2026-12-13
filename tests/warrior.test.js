const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet,makeCharacter} = require('./helpers/sheet');
const s=loadSheet(), {call}=s;
function fighter(level,start=9) {
    const ch=s.setCharacter(makeCharacter({level,characterClass:'Fighter',subClass:'Arcane Warrior',arcaneWarriorStartLevel:start}));
    ch.abilities.intelligence.score=13;
    call('arcanaState');
    return ch;
}
const progress=ch=>call('warriorProgress',ch);

test('Arcane Warrior levels start at the pact and increase every two Fighter levels',()=>{
    for(const [level,start,mu] of [[8,9,0],[11,8,0],[10,11,0],[9,9,1],[11,9,2],[12,9,2],[36,9,14],[22,20,2],[36,20,9]]) {
        const ch=fighter(level,start);
        assert.equal(progress(ch).level,mu);
    }
});
test('only new apprentices wait two weeks per level for casting',()=>{
    const ch=fighter(20,20);
    assert.equal(progress(ch).level,1);
    ch.arcana.mentor.apprentice=true;
    assert.equal(progress(ch).required,280);
    assert.equal(call('getCasterProfile',ch).effectiveLevel,0);
});
test('mentor interruption permanently excludes levels and stops instruction',()=>{
    const ch=fighter(12);
    assert.equal(call('warriorMentorChange',ch,'release'),false);
    call('warriorMentorChange',ch,'death');
    ch.level=26;
    assert.equal(progress(ch).level,2);
    assert.equal(call('warriorResearchAllowed',ch),false);
    assert.equal(call('warriorStudyActive',ch,{method:'mentor'}),false);
    call('warriorMentorChange',ch,'replace');
    ch.level=27;
    assert.equal(progress(ch).level,3);
    assert.equal(progress(ch).lost,14);
});
test('independent writing continues after release, supervised lessons stop',()=>{
    const ch=fighter(25);
    assert.equal(call('warriorMentorChange',ch,'release'),true);
    for(const method of ['solo','research','supervised']) {
        assert.equal(call('warriorStudyActive',ch,{method}),method!=='supervised');
    }
    assert.equal(call('warriorStudyDays',{method:'research',writingDays:3}),6);
    assert.equal(call('warriorStudyDays',{method:'mentor',level:4}),11);
});
test('effective Intelligence limits spell tiers without changing earned MU rank',()=>{
    const ch=fighter(25);
    assert.equal(call('getCasterProfile',ch).slots.length,3);
    (ch.paperdoll ||= {}).ringLeft={name:'Ring',abilityMods:[{ability:'intelligence',mode:'set',value:18}]};
    assert.equal(progress(ch).cap,8);
    assert.ok(call('getCasterProfile',ch).slots[4]>0);
    assert.equal(progress(ch).level,9);
});
test('compulsory Strength training is distinct from Fighting Instinct',()=>{
    const ch=fighter(11);
    ch.skills=[{skillId:'fighting_instinct',ability:'strength'},{skillId:'arcane_magic',ability:'intelligence'}];
    assert.equal(call('warriorRequirements',ch).strength,undefined);
    ch.skills.push({name:'Muscle',ability:'strength'});
    assert.equal(call('warriorRequirements',ch).strength.name,'Muscle');
});
test('arcane item reminders distinguish spell scrolls from catching scrolls',()=>{
    const ch=fighter(11);
    assert.match(call('warriorItemNote',ch,{catalogId:'scroll_spell_1'}),/Read Magic.*10%/);
    assert.equal(call('warriorItemNote',ch,{catalogId:'scroll_spell_catching'}),'');
    assert.match(call('warriorItemNote',ch,{usableBy:'Magic-users'}),/10% malfunction/);
});

test('mentor learning uses caster level, INT, spell tier and a capped retry bonus',()=>{
    const ch=fighter(15);
    assert.equal(call('warriorLearningLabel',2),'Learn 28%');
    assert.equal(call('warriorLearningLabel',4),'Above INT limit');
    assert.match(call('warriorLearningLabel',1,20),/Learn 94%/);
    ch.arcana.mentor.apprentice=true;
    assert.equal(call('warriorLearningLabel',1),'Training required');
});
