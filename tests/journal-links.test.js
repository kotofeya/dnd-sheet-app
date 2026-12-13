const test=require('node:test');
const assert=require('node:assert/strict');
const {loadSheet,makeCharacter}=require('./helpers/sheet');
const s=loadSheet();
const call=s.call;
function example(){
    const contact=call('newContact',{name:'Liora',id:'one'});
    const other=call('newContact',{name:'Rowan',id:'two'});
    const notes={contactsMigrated:true,npcs:[contact,other],factions:[{name:'House of Glass',id:'one'}],
        journalEntries:[{id:'start',session:12,title:'A lost letter',content:'Ask at the inn.',tags:'Intrigue, court',
            place:'Glantri',followUp:'Find the courier',participants:[{kind:'Contact',id:'one',name:'Liora'}]}]};
    const ch=s.setCharacter(makeCharacter({campaignNotes:notes,roster:{links:[{file:'three',name:'Iris',role:'Sister'}]}}));
    return {ch,notes,contact,other,entry:notes.journalEntries[0]};
}
test('linked people survive renaming and deletion without changing written text',()=>{
    const {ch,notes,contact,entry}=example();
    const before=entry.content;
    contact.name='Lady Grey';
    call('refreshJournalNames',notes,'Contact',contact);
    assert.match(call('journalMentions',contact.name,'Contact',contact.id),/A lost letter/);
    assert.equal(call('journalMentions','House of Glass','Faction','one'),'');
    notes.npcs.shift();
    const links=call('journalLinks',entry,call('journalChoices',ch));
    assert.equal(links[0].missing,true);
    assert.equal(links[0].name,'Lady Grey');
    assert.equal(entry.content,before);
    assert.equal(call('journalReferences',{content:'Annette'},'Ann'),false);
    assert.equal(call('journalReferences',{content:'[[Ann (I)]]'},'Ann (I)'),true);
});
test('follow-up filters combine session, people, tags, places and legacy entries',()=>{
    const {ch,notes,entry}=example();
    const choices=call('journalChoices',ch);
    assert.equal(choices.length,4);
    const hits=(mode,q)=>call('journalFilter',notes.journalEntries,choices,mode,q);
    assert.equal(hits('open','session 12 liora glantri court').length,1);
    assert.equal(hits('resolved','').length,0);
    entry.resolved=true;
    assert.equal(hits('open','').length,0);
    assert.equal(hits('resolved','courier').length,1);
    notes.journalEntries.push({title:'Legacy diary',pinned:true,content:'Original text'});
    assert.equal(hits('pinned','original').length,1);
    assert.ok(call('notesSearchResults','courier').some(g=>g.label==='Journal'));
    assert.match(call('rosterIndex',ch).areas.Journal[0],/Liora/);
});
test('relationship updates record changes once and expose both sides of a connection',()=>{
    const {ch,notes,contact,other}=example();
    const fields={bond:'Patron',owed:'One favour',attitude:'friendly',connections:[{id:other.id,name:other.name,role:'Sister of'}]};
    call('changeContact',contact,{...fields,changeReason:'Saved at court'},'1 Nuwmont');
    call('changeContact',contact,fields,'2 Nuwmont');
    assert.equal(contact.relationshipHistory.length,1);
    assert.equal(contact.relationshipHistory[0].reason,'Saved at court');
    assert.equal(call('contactConnections',other,notes.npcs)[0],'Liora → Sister of → Rowan');
    assert.ok(call('rosterIndex',ch).areas.Relationships.some(r=>r.includes('One favour')));
    assert.ok(call('notesSearchResults','Saved at court').some(g=>g.label==='Contacts'));
    call('changeContact',contact,{owed:''},'3 Nuwmont');
    assert.equal(contact.relationshipHistory.length,2);
    assert.equal(s.get('CONTACT_FILTERS').favours(contact),false);
});
