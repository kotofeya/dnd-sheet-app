const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet,makeCharacter} = require('./helpers/sheet');
const s = loadSheet();

test('regional ideas cover the nationality list and use available skills', () => {
    for (const group of s.get('nationalityOptions')) for (const choice of group.choices)
        assert.ok(s.call('originSeed',choice.value),choice.value);
    const skills = s.get('GENERAL_SKILLS_DATABASE');
    for (const key of Object.keys(s.get('backgroundSeeds'))) {
        const seed=s.call('originSeed','',key);
        assert.equal(seed.key,key);
        for (const skill of seed.skills) assert.ok(skills[skill]?.name,skill);
    }
    assert.equal(s.call('originSeed','Boldavian').key,'Boldavia');
    assert.equal(s.call('originSeed','Boldavian','darokin').key,'Darokin');
    assert.equal(s.call('originSeed','Boldavian','Homebrew village'),null);
});

test('background edits preserve aliases, backstory, campaign and training', () => {
    const ch=makeCharacter({roster:{nationality:'Traladara',campaign:'West'},bio:{backstory:'Original',languages:'Hin'}});
    s.call('saveOrigin',ch,{nationality:'Traladaran',region:'Darokin',occupation:'Clerk'});
    assert.deepEqual(ch.roster,{nationality:'Traladara',campaign:'West'});
    assert.equal(ch.bio.background.occupation,'Clerk');
    s.call('saveOrigin',ch,{region:'',occupation:''});
    assert.deepEqual(ch.bio,{backstory:'Original',languages:'Hin'});
    assert.deepEqual(ch.skills,[]);
});

test('custom backgrounds are searchable on the roster and in Notes', () => {
    const ch=s.setCharacter(makeCharacter());
    s.call('saveOrigin',ch,{nationality:'Homebrew',occupation:'Scribe',mentor:'Liora',region:'Hilltown',standing:'Burghers'});
    const row=s.call('rosterIndex',ch);
    assert.equal(row.originRegion,'Hilltown');
    assert.equal(row.standing,'Burghers');
    assert.equal(row.occupation,'Scribe');
    assert.ok(row.areas.Relationships.includes('Liora'));
    for (const term of ['Liora','Homebrew','Scribe']) {
        assert.ok(row.areas.Background.some(x=>x.includes(term)));
        assert.ok(s.call('notesSearchResults',term).some(g=>g.label==='Mystaran background'));
    }
});
