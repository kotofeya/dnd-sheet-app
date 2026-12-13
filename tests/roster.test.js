const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet } = require('./helpers/sheet');
const { call } = loadSheet();

function record(name, roster, data = {}, level = 4) {
    return call('rosterRecord', { id:name, name, class:'Elf', level }, { roster, ...data },
        [{ name:'The Patrol', members:['Alin'] }]);
}

test('profiles use existing portraits and search saved journals, titles and nicknames', () => {
    const r = record('Alin', { title:'Baron', nickname:'Orchid', campaign:'Borderlands',
        tags:'mage, court, mage', status:'Exiled', player:'Ben', location:'Kelvin' },
        { bio:{ portrait:'data:image/png;base64,ABC' }, alignment:'Neutral',
            campaignNotes:{ journalEntries:[{ text:'Met the DRAGON' }] }, armorClass:0, hitPoints:{ current:0, maximum:19 } });
    assert.equal(r.ac,0);
    assert.equal(r.hp,'0/19');
    assert.equal(r.portrait,'data:image/png;base64,ABC');
    assert.equal(r.tags.length,2);
    const filters = { search:'orchid baron dragon', level:'4', cls:'Elf', race:'Elf', status:'Exiled',
        player:'Ben', role:'PC', parties:'The Patrol', campaign:'Borderlands', tags:'court', alignment:'Neutral' };
    assert.equal(call('filterRoster',[r],filters).length,1);
    assert.equal(call('filterRoster',[r],{ ...filters, level:'2' }).length,0);
    assert.equal(call('filterRoster',[r],{ search:'base64' }).length,0);
});
test('archiving remains independent of status and template flags', () => {
    const rows = [record('Alin',{ status:'Dead',favourite:true }),record('B',{ template:true }),
        record('C',{ archived:true,favourite:true }),record('D',{ template:true,archived:true }),record('Z',{})];
    for (const [scope,expected] of [['Characters','Alin,Z'],['Favourites','Alin'],['Templates','B'],['Archive','C,D']])
        assert.equal(call('filterRoster',rows,{ scope }).map(r => r.name).join(','),expected);
    assert.equal(rows[4].status,'Active');
});
test('sorting is numeric and leaves the source order intact', () => {
    const a = record('A',{}, { experiencePoints:900, coins:{ gp:40 } }, 12);
    const b = record('B',{}, { experiencePoints:1000, coins:{ gp:90 } }, 2);
    a.modified = 90; b.modified = 110;
    const rows = [a,b];
    for (const sort of ['Wealth','XP','Last modified']) assert.equal(call('filterRoster',rows,{ sort })[0],b);
    assert.equal(call('filterRoster',rows,{ sort:'Level' })[0],a);
    assert.equal(rows[0],a);
});
test('copies and templates have independent identities, inventory and profiles', () => {
    const source = { id:'a', name:'Hero', inventory:[{ charges:8 }], roster:{ favourite:true, campaign:'Alfheim' } };
    const template = call('rosterCopy',source,'Wizard',true,'b');
    const clone = call('rosterCopy',template,'Novice',false,'c');
    clone.inventory[0].charges--;
    assert.equal(source.inventory[0].charges,8);
    assert.equal(template.inventory[0].charges,8);
    assert.equal(template.roster.template,true);
    assert.equal(clone.roster.template,false);
    assert.equal(clone.roster.favourite,false);
    assert.equal(clone.roster.campaign,'Alfheim');
    assert.equal(source.roster.favourite,true);
    assert.equal(clone.id,'c');
    assert.equal(template.id,'b');
    assert.equal(source.id,'a');
});
test('combined wealth includes personal coins and counts the shared treasury once', () => {
    const members = [{ data:{ coins:{ gp:20 }, vaultCoins:{ pp:1 }, mounts:[{ coins:{ sp:2 } }], bagsOfHolding:[{ coins:{ cp:3 } }] } },
        { data:{ coins:{ ep:1 } } }];
    const result = call('partyWealth',members,{ treasury:{ gp:100 }, items:[{ value:10 },{}] });
    assert.equal(result.personal,25.73);
    assert.equal(result.shared,110);
    assert.equal(result.total,135.73);
});

test('roster IPC saves profiles, history and campaign data in an isolated data folder', async t => {
    const fs = require('node:fs');
    const path = require('node:path');
    const os = require('node:os');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(),'sheet-roster-'));
    t.after(() => fs.rmSync(folder,{ recursive:true,force:true }));
    const handlers = new Map();
    const electron = {
        app:{ getPath:() => folder, getAppPath:() => folder, setPath(){}, requestSingleInstanceLock:() => true,
            on(){}, whenReady:() => new Promise(() => {}) },
        ipcMain:{ handle:(key,fn) => handlers.set(key,fn) }
    };
    const main = require.resolve('../dist/main.js');
    const load = require('node:module').createRequire(main);
    require('node:vm').runInNewContext(fs.readFileSync(main,'utf8'),{
        exports:{}, __dirname:path.dirname(main), process:{ argv:[] }, console,
        require:key => key === 'electron' ? electron : load(key)
    });
    const invoke = (key,...args) => handlers.get(key)(null,...args);
    const data = { name:'Arin', characterClass:'Fighter', level:3, inventory:[{ name:'Token' }], experiencePoints:5000 };
    const { filename } = await invoke('save-character',{ data });
    await invoke('update-roster-profile',filename,{ archived:true, favourite:true, status:'Missing', campaign:'West', nationality:'Karameikos', heritage:'Traladaran', links:[{file:'sister.json',name:'Irene',role:'Sister'}], id:'invalid' });
    const saved = await invoke('load-character-data',filename);
    assert.equal(saved.id + '.json',filename);
    assert.equal(saved.inventory[0].name,'Token');
    assert.equal(saved.roster.id,undefined);
    const [row] = await invoke('get-characters-list',true);
    assert.equal(row.archived,true);
    assert.equal(row.favourite,true);
    assert.equal(row.details.roster.status,'Missing');
    assert.equal(row.details.roster.nationality,'Karameikos');
    assert.equal(row.details.roster.heritage,'Traladaran');
    assert.equal(row.details.roster.links[0].role,'Sister');
    await assert.rejects(invoke('update-roster-profile',filename,{links:[{file:'../test.json',role:'Rival'}]}));
    assert.equal(row.details.experiencePoints,5000);
    const versions = await invoke('list-character-versions',filename);
    assert.ok(versions.length);
    assert.equal((await invoke('load-character-version',filename,versions[0].file)).roster,undefined);
    await invoke('update-roster-profile',filename,{ archived:false });
    assert.equal((await invoke('get-characters-list'))[0].archived,false);
    await invoke('save-parties',{ parties:[{ name:'Scouts' }], campaigns:[{ name:'West', notes:'Trail' }], views:[{ name:'Elves' }] });
    const groups = await invoke('get-parties');
    assert.equal(groups.parties[0].name,'Scouts');
    assert.equal(groups.campaigns[0].notes,'Trail');
    assert.equal(groups.views[0].name,'Elves');
});

test('specific searches match one real item, spell, skill or active project', () => {
    const row = record('Iris',{}, {
        campaignNotes:{ journalEntries:[{text:'Looking for a staff of power and magic missile'}] },
        inventory:[{name:'Ring of Protection +1',location:'Vault'}, {name:'Elixir',qty:0}],
        paperdoll:{ belt:{name:'Belt of Kings',artifact:{id:'a'}} },
        skills:[{name:'Knowledge',subType:'History'}],
        spellbook:{ knownSpellIds:['arcane_teleport'], customSpells:[{id:'cust',name:'Golden Sky'}],
            preparedSpells:{cust:1,arcane_teleport:0} },
        arcana:{research:[{kind:'weapon',name:'Moon blade',status:'active'},
            {kind:'item',name:'Wand',status:'active',paused:true},{kind:'spell',name:'Rain',status:'active'},
            {kind:'armour',name:'Plate',status:'failed'}]}
    });
    const find = (area,search) => call('filterRoster',[row],{area,search}).length;
    assert.equal(find('Everywhere','staff of power'),1);
    assert.equal(find('Items','staff of power'),0);
    assert.equal(find('Items','elixir'),0);
    assert.equal(find('Items','ring protection'),1);
    assert.equal(find('Items','ring belt'),0);
    assert.equal(find('Equipped','ring'),0);
    assert.equal(find('Equipped','belt'),1);
    assert.equal(find('Artifacts',''),1);
    assert.equal(find('Spellbook','Teleport'),1);
    assert.equal(find('Spellbook','golden'),1);
    assert.equal(find('Prepared spells','Teleport'),0);
    assert.equal(find('Prepared spells','sky'),1);
    assert.equal(find('Skills','history'),1);
    assert.equal(find('Item research','blade'),1);
    assert.equal(find('Item research','rain'),0);
    assert.equal(find('Active research','rain'),1);
    assert.equal(find('Active research','wand'),0);
    assert.equal(find('Active research','plate'),0);
    assert.match(call('rosterEvidence',row,{area:'Items',search:'ring'})[0],/Ring of Protection/);
});

test('base and effective scores handle equipment, drain and expiry without modifying the record', () => {
    const data = { calendar:{t:50}, conDrain:2,
        abilities:{ strength:{score:12},constitution:{score:10} },
        paperdoll:{ hands:{name:'Gloves',abilityMods:[{ability:'strength',mode:'set',value:18}]} },
        sheetEffects:[{until:50,mods:[{stat:'strength',value:4}]}] };
    const original = JSON.stringify(data);
    const row = record('Daro',{},data);
    const find = f => call('filterRoster',[row],{ability:'Strength',threshold:'18',...f}).length;
    assert.equal(find({}),1);
    assert.equal(find({scoreMode:'Base'}),0);
    assert.equal(find({compare:'Exactly'}),1);
    assert.equal(find({ability:'Constitution',compare:'At most',threshold:'8'}),1);
    assert.equal(find({ability:'Wisdom',compare:'At most'}),0);
    assert.equal(JSON.stringify(data),original);
});

test('Mystara records combine sheet facts with memberships and two-way relationship search', () => {
    const a = record('Arin',{ nationality:'Karameikos',allegiance:'Crown',memberships:'Watch, Guild',
        links:[{file:'Ben',name:'Old name',role:'Mentor'}] },
        {deity:'Ixion',dominion:{name:'High Hill',stronghold:'Red Keep',nobility:{title:'Baron',of:'High Hill'}},
        holdings:[{name:'Windmill',location:'Kelvin'}], campaignNotes:{factions:[{name:'Guard',rank:'Knight'},{name:'Enemy'}]}});
    const b = record('Renamed',{}); b.id = 'Ben';
    call('rosterConnections',[a,b]);
    assert.equal(call('filterRoster',[a,b],{patrons:'Ixion',memberships:'Guard',nationality:'Karameikos'}).length,1);
    assert.equal(call('filterRoster',[a,b],{memberships:'Enemy'}).length,0);
    for (const search of ['Baron','Red Keep','Kelvin','guild']) assert.equal(call('filterRoster',[a,b],{area:'Mystara',search}).length,1);
    assert.equal(call('filterRoster',[a,b],{area:'Relationships',search:'Renamed Mentor'})[0],a);
    assert.equal(call('filterRoster',[a,b],{area:'Relationships',search:'Arin'})[0],b);
    assert.equal(call('rosterCopy',{roster:a.profile},'Clone',false,'copy').roster.links,undefined);
});

test('Glantrian regional nationalities match the atlas and broad and local searches', () => {
    const atlas = require('../maps/known-world/gazetteer/glantri.json');
    const entries = atlas.places.filter(x => x.kind === 'principality');
    assert.equal(entries.length,10);
    for (const place of entries) {
        const label = place.name.replace('Principality of ','');
        const info = call('nationalityInfo',label);
        assert.equal(info.main,'Glantrian',label);
        assert.equal(info.place,label);
    }
    const rows = [record('Anna',{nationality:'Boldavian'}),record('Paul',{nationality:'Glantri'}),
        record('Ola',{nationality:'Klantyrian'})];
    for (const nationality of ['Glantri','Glantrian']) assert.equal(call('filterRoster',rows,{ nationality }).length,3);
    assert.equal(call('filterRoster',rows,{nationality:'Boldavian'}).length,1);
    assert.equal(call('filterRoster',rows,{area:'Mystara', search:'Glantrian Boldavia'})[0].name,'Anna');
});
test('nationality, heritage and allegiance stay independent and custom names survive', () => {
    const r = record('Irena',{nationality:'Karameikos',heritage:'Traladaran',allegiance:'Glantri'});
    assert.equal(r.nationality,'Karameikan');
    assert.equal(call('nationalityInfo','Traladara').name,'Traladaran');
    assert.equal(call('filterRoster',[r],{nationality:'Karameikan',heritage:'Traladaran',allegiance:'Glantri'}).length,1);
    assert.equal(call('filterRoster',[r],{nationality:'Glantrian'}).length,0);
    assert.equal(call('nationalityInfo','New custom identity').name,'New custom identity');
});
