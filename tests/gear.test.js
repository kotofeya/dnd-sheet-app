const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSheet,makeCharacter } = require('./helpers/sheet');
const s = loadSheet();
const call = s.call;
const setup = data => s.setCharacter(makeCharacter({inventory:[],paperdoll:{},...data}));
const ring = {name:'Silver ring',slot:'ring',weight:1,charges:3};

test('saved outfits keep each physical ring and its current charges across save and reload',()=>{
    const ch = setup({paperdoll:{ringLeft:{...ring},ringRight:{...ring}}});
    const slots = call('captureGear',ch);
    assert.notEqual(slots.ringLeft.key,slots.ringRight.key);
    ch.loadouts = [{name:'Court',slots}];
    call('applyGearPlan',ch,{slots:{}});
    ch.inventory[0].charges = 0;
    ch.inventory.reverse();
    const restored = setup(JSON.parse(JSON.stringify(ch)));
    const kit = restored.loadouts[0];
    const before = JSON.stringify(restored);
    const preview = call('gearPlan',restored,kit);
    assert.ok(preview.next,preview.errors.join());
    assert.equal(JSON.stringify(restored),before);
    call('applyGearPlan',restored,kit);
    assert.equal(restored.inventory.length,0);
    assert.equal(restored.paperdoll.ringLeft.charges,0);
    assert.equal(restored.paperdoll.ringRight.charges,3);
    assert.ok(call('wearingLoadout',restored,kit));
});

test('blocked changes never partially equip a loadout',()=>{
    const ch = setup({inventory:[{...ring,gearKey:'r',location:'Vault'}],paperdoll:{head:{name:'Crown',isCursed:true}}});
    const kit = {slots:{ringLeft:{key:'r',name:'Ring'},shirt:{key:'x',name:'Shirt'}}};
    const before = JSON.stringify(ch);
    const failed = call('applyGearPlan',ch,kit);
    assert.equal(failed.next,null);
    assert.match(failed.errors.join(),/missing/);
    assert.match(failed.errors.join(),/cursed/);
    assert.match(failed.errors.join(),/carried/);
    assert.equal(JSON.stringify(ch),before);
    ch.paperdoll = {offHand:{name:'Shield',isShield:true}};
    ch.inventory = [{name:'Bow',category:'weapon',twoHanded:true}];
    assert.match(call('gearPlan',ch,null,{index:0,slot:'mainHand'}).errors.join(),/off hand/);
});

test('nested packs include empty container weights once and enforce ancestor limits',()=>{
    const ch = setup({packs:[{id:'a',name:'Bag',weight:4,location:'Backpack',capacity:10},
        {id:'b',name:'Pouch',weight:2,location:'a'}],inventory:[{...ring,location:'b',qty:4}]});
    assert.equal(call('packLoad',ch,'a'),6);
    assert.equal(call('calculateCarriedWeight',ch),10);
    assert.match(call('gearMoveWarning',ch,[{weight:5}],'b'),/Bag/);
    ch.packs[0].location = 'Vault';
    assert.equal(call('calculateCarriedWeight',ch),0);
    assert.equal(call('invIsWithCharacter',ch.inventory[0],ch),false);
    ch.packs[0].location = 'b';
    assert.ok(call('packPath',ch,'a').cycle);
});

test('custom slots contribute to cumulative set tiers and comparison figures',()=>{
    const tier = (count,mod)=>({count,sheetEffects:[{name:'Dragon',mods:[mod]}]});
    const ch = setup({extraSlots:[{id:'extra_sash',name:'Sash'}],
        gearSets:[{name:'Regalia',tiers:[tier(1,{stat:'saves',value:1}),tier(2,{stat:'strength',mode:'set',value:18})]}],
        paperdoll:{shirt:{name:'Silk',slot:'shirt',gearSet:'Regalia'}},
        inventory:[{name:'Sash',slot:'extra_sash',gearSet:'Regalia',weight:8}]});
    assert.equal(call('effectBonus',ch,'saves'),1);
    const result = call('gearPlan',ch,null,{index:0,slot:'extra_sash'});
    assert.ok(result.next,result.errors.join());
    assert.equal(call('gearFigures',result.next).Strength,18);
    assert.equal(call('gearFigures',ch).Strength,10);
    assert.equal(call('gearSummary',result.next).weight,8);
    assert.equal(call('effectBonus',result.next,'saves'),1);
});

test('stacks retain their history and unique items cannot merge or multiply',()=>{
    const it = {name:'Torch',qty:5,story:{estimate:'2'}};
    const ch = setup({inventory:[it]});
    assert.ok(call('splitGear',ch,it,2));
    assert.equal(it.qty,3);
    assert.notEqual(ch.inventory[1].story,it.story);
    assert.equal(call('gearSummary',ch).cost,10);
    assert.ok(call('mergeGear',ch,it));
    assert.equal(it.qty,5);
    it.gearKey = 'unique';
    assert.equal(call('splitGear',ch,it,2),false);
    assert.equal(call('sameItemStack',ring,ring),false);
    const next = {...ring};
    call('inheritGearUpgrade',{...it,charges:0},next);
    assert.equal(next.gearKey,'unique');
    assert.equal(next.charges,0);
    assert.match(next.story.history,/Torch/);
});

test('a removed home sends containers to the vault without unpacking them',()=>{
    const h = {id:'keep',name:'Keep'};
    const ch = setup({holdings:[h],packs:[{id:'box',name:'Box',location:h.id,weight:2,capacity:10}],
        inventory:[{name:'Gem',qty:1,weight:6,location:'box'},{name:'Chest',location:h.id}]});
    assert.equal(call('holdingItems',h).length,2);
    assert.match(call('gearEditWarning',ch,ch.inventory[0],{...ch.inventory[0],qty:2}),/capacity/);
    assert.equal(call('gearEditWarning',ch,ch.inventory[0],{...ch.inventory[0],weight:8}),'');
    call('moveHoldingContents',ch,h.id,'Vault');
    assert.equal(ch.inventory[0].location,'box');
    assert.equal(ch.packs[0].location,'Vault');
    assert.equal(ch.inventory[1].location,'Vault');
    assert.equal(call('calculateCarriedWeight',ch),0);
});

test('restricted class armour and bound artifacts require manual resolution',()=>{
    const ch = setup({characterClass:'Mystic',inventory:[{name:'Mail',isArmor:true,baseAC:5}]});
    const plan = call('gearPlan',ch,null,{index:0,slot:'armor'});
    assert.ok(plan.errors.length);
    ch.paperdoll = {neck:{name:'Ancient seal',artifact:{rules:{noRemove:true}}}};
    assert.match(call('applyGearPlan',ch,{slots:{}}).errors.join(),/manual removal/);
    assert.equal(ch.paperdoll.neck.name,'Ancient seal');
});
