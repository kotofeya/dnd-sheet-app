const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSheet} = require('./helpers/sheet');
const {call} = loadSheet();
const spells = [
    {id:'moon',name:'Moon',level:1,facts:{reverse:'Eclipse'}},
    {id:'sun',name:'Sun',level:2},
    {id:'star',name:'Star',level:3}
];
const profile = {slots:[2,1,1]};
const entry = (i,count,reverse=false)=>({...spells[i],count,reverse});

test('preparation captures reversed copies without refilling spent spells or touching another book',()=>{
    const book = {preparedSpells:{moon:2,other:1},reversedSpells:{moon:true,other:true},castSpells:{moon:1}};
    const original = JSON.stringify(book);
    const entries = JSON.parse(JSON.stringify(call('capturePreparation',book,spells)));
    assert.equal(entries.length,1);
    assert.equal(entries[0].reverse,true);
    const preview = call('checkPreparation',book,profile,spells,[...entries,entry(1,1)],false);
    assert.equal(preview.errors.length,0);
    assert.equal(preview.prepared.sun,1);
    assert.equal(preview.prepared.other,1);
    assert.equal(preview.reversed.other,true);
    assert.equal(JSON.stringify(book),original);
});

test('preparation refuses to forget or reverse a spent copy, missing spells and excess slots',()=>{
    const book = {preparedSpells:{moon:1},castSpells:{moon:1}};
    for (const entries of [[],[entry(0,1,true)],[entry(0,3)],[entry(0,1),{name:'Lost',id:'gone',count:1}]])
        assert.ok(call('checkPreparation',book,profile,spells,entries,false).errors.length);
    assert.match(call('checkPreparation',{}, {slots:[1]},spells,[entry(2,1)],false).errors.join(),/available/);
});

test('Tabi shared pools and Glantri Spell Combination are budgeted separately',()=>{
    const shared = {slots:[2,2,2],slotPools:[[1,3]]};
    const mixed = [entry(0,1),entry(1,2)];
    const result = call('checkPreparation',{},shared,spells,mixed,false);
    assert.equal(result.budget.length,1);
    assert.equal(result.budget[0].used,3);
    assert.equal(result.errors.length,1);
    assert.equal(call('checkPreparation',{},profile,spells,mixed,true).errors.length,0);
    assert.equal(call('checkPreparation',{},profile,spells,[entry(2,3)],true).errors.length,1);
});

test('spell filters include partially spent spells, personal notes and reversed names',()=>{
    const book = {annotations:{moon:{favorite:true,tags:'court',notes:'Silver river'}},preparedSpells:{moon:2},castSpells:{moon:1}};
    for (const status of ['favorite','noted','ready']) assert.ok(call('spellStatusMatches',book,spells[0],status));
    assert.equal(call('spellStatusMatches',book,spells[0],'spent'),false);
    book.castSpells.moon++;
    assert.ok(call('spellStatusMatches',book,spells[0],'spent'));
    assert.ok(call('spellStatusMatches',book,spells[1],'unprepared'));
    assert.ok(call('matchesWords',call('spellBookTexts',book,spells[0]),'eclipse river court'));
});

test('future spell descriptions and annotations are escaped',()=>{
    const html = String(call('futureSpellsHtml',{annotations:{sun:{notes:'<svg>'}}},[{...spells[1],description:'<img>'}],false));
    assert.doesNotMatch(html,/<svg>|<img>/);
    assert.match(html,/&lt;svg&gt;/);
    assert.match(html,/deleteSpell/);
});
