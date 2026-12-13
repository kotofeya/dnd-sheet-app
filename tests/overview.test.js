const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

test('Overview groups matching identity values without changing the original fields', () => {
    const s = loadSheet();
    const ch = makeCharacter({
        roster:{ nationality:'Traladaran', heritage:' traladaran ', residence:'Glantri City', location:'Glantri' },
        bio:{ background:{ region:'Karameikos' }, homeland:'Karameikos' }
    });
    const render = () => String(s.call('overviewIdentity',ch,{ parties:[] }));
    const html = render();
    assert.match(html,/Nationality \/ Heritage<\/span><strong>Traladaran/);
    assert.match(html,/Raised in \/ Homeland<\/span><strong>Karameikos/);
    assert.equal(html.match(/Karameikos/g).length,1);
    assert.match(html,/Residence<\/span><strong>Glantri City/);
    assert.match(html,/Location<\/span><strong>Glantri</);
    assert.equal(ch.roster.heritage,' traladaran ');
    ch.bio.homeland = 'Darokin';
    assert.match(render(),/Homeland<\/span><strong>Darokin/);
});

test('layout is per character, restores unknown or omitted sections and never hides everything', () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({ overview:{ order:['gear','gear','old'], hidden:['magic','old'] } }));
    const layout = s.call('overviewLayout',ch);
    assert.equal(layout.order[0],'gear');
    assert.equal(layout.order.length,9);
    assert.equal(layout.hidden.join(','),'magic');
    const other = makeCharacter();
    assert.equal(s.call('overviewLayout',other).order[0],'identity');
    assert.equal(s.call('overviewLayout',{overview:{hidden:layout.order}}).hidden.length,0);
});

test('XP readiness uses the same next threshold as the core sheet', () => {
    const s = loadSheet(), ch = makeCharacter();
    const next = s.call('nextXpThreshold',ch);
    ch.experiencePoints = next.xp/2;
    assert.equal(s.call('overviewProgress',ch).percent,50);
    assert.equal(s.call('overviewProgress',ch).ready,false);
    ch.experiencePoints = next.xp;
    assert.equal(s.call('overviewProgress',ch).ready,true);
    ch.experiencePoints *= 3;
    assert.equal(s.call('overviewProgress',ch).percent,100);
});

test('charge counters preserve zero and distinguish shared and independent powers', () => {
    const { call } = loadSheet();
    const item = {name:'Staff',charges:0,pool:{max:30},powers:[{name:'Light',kind:'charges',charges:6,remaining:2},{name:'Stars',kind:'shared'}]};
    const counters = call('itemChargeCounters',item);
    assert.equal(counters.length,2);
    assert.equal(counters[0].left,0);
    assert.equal(counters[0].max,30);
    assert.equal(counters[1].left,2);
    delete item.pool;
    assert.equal(call('itemChargeCounters',item).length,1);
    assert.equal(call('itemChargeCounters',item)[0].max,6);
});

test('wealth counts each purse, held valuables and property without equipment or rentals', () => {
    const { call } = loadSheet();
    const assets = call('overviewAssets',makeCharacter({coins:{gp:10},vaultCoins:{pp:2},
        mounts:[{coins:{ep:1}}],bagsOfHolding:[{coins:{gp:3}}],
        inventory:[{cost:9000},{valueGP:5,qty:2},{valueGP:8,qty:0}],
        holdings:[{status:'owned',value:100},{status:'lost',value:90},{status:'rented',value:50}]}));
    assert.equal(assets.total,133.5);
});

test('calendar orders timers, today and annual events across the Mystara new year', () => {
    const s = loadSheet(), { YEAR,HOUR } = s.get('CAL');
    const events = s.call('overviewUpcoming',{t:1001*YEAR-HOUR,
        timers:[{name:'soon',ends:1001*YEAR-5},{name:'old',ends:1}],
        events:[{name:'tomorrow',month:0,day:1},{name:'today',month:11,day:28},{name:'past',year:999,month:1,day:1}]});
    assert.equal(events.map(e => e.name).join(','),'today,soon,tomorrow');
    assert.equal(events[2].when,1001*YEAR);
});

test('prepared spell totals exclude unavailable levels and used copies', () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({characterClass:'Magic-User',level:3,
        spellbook:{knownSpellIds:['arcane_teleport'],customSpells:[{id:'custom',name:'Moon',level:1,casterType:'arcane'}],
            preparedSpells:{custom:2,arcane_teleport:1},castSpells:{custom:1}}}));
    const counts = s.call('preparedSpellCounts',ch);
    assert.equal(counts.length,1);
    assert.equal(counts[0].name,'Moon');
    assert.equal(s.call('spellsLeftToday').left,1);
});

test('warnings include active effects, depleted gear and research awaiting resolution', () => {
    const s = loadSheet();
    const ch = s.setCharacter(makeCharacter({ characterClass:'Magic-User',level:12,calendar:{t:100},
        sheetEffects:[{name:'Ward',until:120,mods:[{stat:'immunity',detail:'Fire',value:0}]},
            {name:'Expired',until:90,mods:[]},{name:'Off',enabled:false,until:120,mods:[]}],
        artifactEffects:[{source:'Relic',power:'Vision',secsLeft:200}],
        inventory:[{name:'Staff',charges:0},{name:'Vault wand',location:'Vault',charges:0}],
        arcana:{research:[{name:'Crown',kind:'item',status:'active',days:8,forge:{cost:1000,checks:[],days:8}}]} }));
    const messages = [];
    const warn = text => messages.push(text);
    const effects = String(s.call('overviewEffects',ch,100,warn));
    assert.match(effects,/Fire/);
    s.call('overviewGear',ch,warn);
    s.call('overviewProjects',ch,s.call('calendarState'),warn);
    assert.match(messages.join(' '),/Ward.*Relic.*Staff.*Crown/);
    assert.doesNotMatch(messages.join(' '),/Vault|Expired|Off/);
});
