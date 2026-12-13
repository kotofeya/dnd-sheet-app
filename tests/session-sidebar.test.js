const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet, makeCharacter } = require('./helpers/sheet');

test('session settings belong to one character, survive saves and reset independently', () => {
    const s = loadSheet();
    const a = s.setCharacter(makeCharacter({overview:{hidden:['gear']}}));
    const defaults = s.call('tableLayout',a);
    assert.equal(defaults.order[0],'hp');
    assert.ok(defaults.folded.includes('attacks'));
    assert.ok(!defaults.folded.includes('spells'));
    s.call('tableArrange','fold','hp');
    s.call('tableArrange','show','charges');
    s.call('tableArrange','up','spells');
    const restored = s.call('tableLayout',JSON.parse(JSON.stringify(a)));
    assert.equal(restored.order[0],'spells');
    assert.ok(restored.folded.includes('hp'));
    assert.ok(restored.hidden.includes('charges'));
    const b = s.setCharacter(makeCharacter());
    assert.deepEqual(s.call('tableLayout',b),defaults);
    s.setCharacter(a);
    s.call('tableArrange','reset');
    assert.deepEqual(s.call('tableLayout',a),defaults);
    assert.equal(a.overview.hidden[0],'gear');
});

test('session sections ignore stale and duplicated preference keys', () => {
    const s = loadSheet();
    const prefs = s.call('tableLayout',{sessionSidebar:{order:['effects','effects','old'],hidden:['unknown'],folded:[]}});
    assert.equal(prefs.order[0],'effects');
    assert.equal(prefs.order.length,new Set(prefs.order).size);
    assert.equal(prefs.order.length,s.call('tableLayout',{}).order.length);
    assert.equal(prefs.hidden.length,0);
    assert.equal(prefs.folded.length,0);
});

test('equipped and carried charges respect limits and never touch stored or unrelated powers', () => {
    const s = loadSheet();
    s.run('syncPaperdollUI = suppliesChanged = () => {}');
    const ch = s.setCharacter(makeCharacter({
        inventory:[{name:'Vault',location:'Vault',charges:3},{name:'Wand',charges:1,maxCharges:2}],
        paperdoll:{ ringLeft:{name:'Ring',charges:4,pool:{max:5},powers:[
            {name:'Sun',kind:'shared',spend:2},{name:'Moon',kind:'charges',charges:3,remaining:1}]} }
    }));
    const ring = ch.paperdoll.ringLeft;
    assert.equal(s.call('tableChargeRows',ch).map(c => c.name).join(','),'Ring,Ring · Moon,Wand');
    s.call('tableStepCharge',-1,-1,'ringLeft',1);
    s.call('tableStepCharge',-1,-1,'ringLeft',1);
    assert.equal(ring.powers[1].remaining,0);
    assert.equal(ring.charges,4);
    s.call('tableStepCharge',-1,1,'ringLeft');
    s.call('tableStepCharge',-1,1,'ringLeft');
    assert.equal(ring.charges,5);
    s.call('tableStepCharge',0,-1);
    assert.equal(ch.inventory[0].charges,3);
    s.call('tableStepCharge',1,1);
    s.call('tableStepCharge',1,1);
    assert.equal(ch.inventory[1].charges,2);
});

test('effect controls keep source indices, show durations and escape user text', () => {
    const s = loadSheet();
    const ch = makeCharacter({ calendar:{t:100}, sheetEffects:[
        {name:'Gone',until:90,mods:[]},
        {name:'<Ward>',until:3700,mods:[{stat:'immunity',value:0,detail:'Flame'}]},
        {name:'Bless',enabled:false,mods:[]}
    ]});
    const html = s.call('tableEffectsHtml',ch);
    assert.ok(!html.includes('Gone') && !html.includes('<Ward>'));
    assert.match(html,/&lt;Ward&gt;/);
    assert.match(html,/1 hour left/);
    assert.match(html,/Flame/);
    assert.match(html,/toggleSheetEffect\('core', 1, false\)/);
    assert.match(html,/toggleSheetEffect\('core', 2, true\)/);
});
