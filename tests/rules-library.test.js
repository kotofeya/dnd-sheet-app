const test=require('node:test');
const assert=require('node:assert/strict');
const {loadSheet,makeCharacter}=require('./helpers/sheet');
const {call}=loadSheet();
const rows=call('buildRulesLibrary',null);

test('rules index works without a character and has stable, distinct bookmarks',()=>{
    assert.ok(rows.length>1700);
    assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);
    for (const r of rows) {
        assert.ok(r.name && r.body && r.source && r.books.length,r.key);
        assert.doesNotMatch(r.body,/undefined|\[object Object\]/);
    }
    const versions=call('libraryMatches',rows,'fireball','Spells','','',false).filter(r=>r.name==='Fireball');
    assert.equal(versions.length,2);
    for (const r of versions) assert.match(r.body,/20d6/);
    const hits=call('libraryMatches',rows,'fireball','','Rules Cyclopedia',new Set([versions[0].key]));
    assert.equal(hits.length,1);
    assert.match(hits[0].summary,/arcane/);
    const riding=call('libraryMatches',rows,'horsemanship','Skills','GAZ13').find(r=>r.name==='Riding');
    assert.match(riding.source,/Shadow Elves, p. 19/);
});

test('character filter respects class lists, custom spells, gear and combat eligibility',()=>{
    const ch=makeCharacter({characterClass:'Cleric',level:5,inventory:[{catalogId:'dd_shield'}],
        skills:[{skillId:'riding'}],spellbook:{customSpells:[{name:'Silver rain',level:2,id:'rain',description:'A shower of stars'}]}});
    const before=JSON.stringify(ch);
    const personal=call('libraryMatches',call('buildRulesLibrary',ch),'','','',null,true);
    for (const name of ['Cure Light Wounds','Silver rain','Shield','Riding','Cleric','Retreat'])
        assert.ok(personal.some(x=>x.name===name),name);
    assert.ok(!personal.some(x=>x.name==='Smash'||x.name==='Fireball'));
    assert.equal(JSON.stringify(ch),before);
    ch.characterClass='Fighter';
    ch.level=9;
    assert.ok(call('buildRulesLibrary',ch).some(x=>x.personal && x.name==='Smash'));
});

test('campaign rulings, restricted catalogue and personal opt-out follow current sheet',()=>{
    call('setRuleCampaigns',{campaigns:[{name:'West',rules:{houseItems:'off',spells:'manual',rulings:'Consult the council'}}]});
    const ch=makeCharacter({roster:{campaign:'West'}});
    const campaign=call('buildRulesLibrary',ch);
    const entry=campaign.find(x=>x.category==='Campaign');
    assert.match(entry.body,/Manual refill only/);
    assert.match(entry.body,/Consult the council/);
    assert.ok(!campaign.some(r=>r.name==='Bracers of Defense'));
    ch.roster.ruleMode='personal';
    const personal=call('buildRulesLibrary',ch);
    assert.ok(!personal.some(r=>r.category==='Campaign'));
    assert.ok(personal.some(r=>r.name==='Bracers of Defense'));
});
