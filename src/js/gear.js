import { registerActions } from './actions.js';
import { safeHtml, sheetAlert, sheetConfirm, sheetToast, debouncedSave } from './state.js';
import { notesFormModal } from './notes.js';
import { patchHtml } from './morph.js';
import { gearSlotLabel, gearSlotsFor, slotsForItem, afterEquipChange } from './paperdoll.js';
import { syncInventoryUI } from './inventory.js';
import { packName, packPath, packWarnings, packLoad, invQty, sameItemStack } from './inventory-rules.js';
import { captureGear, wearingLoadout, gearPlan, applyGearPlan, gearFigures, gearSummary,
    gearWarnings, splitGear, mergeGear } from './gear-rules.js';
import { newItemId } from './catalogue.js';
import { editSheetEffect, modText } from './effects.js';

function gearRefresh() {
    afterEquipChange();
    syncInventoryUI();
    debouncedSave();
}
const gearField = (key,label) => ({key,label});
const gearChoice = (key,label,options) => ({key,label,type:'select',options:options.map(([value,label]) => ({value,label}))});
const gearButton = (label,action,i=-1,j=-1,k=-1) => safeHtml`<button type="button" class="btn btn-sm" data-on-click="gearAction(${action},${i},${j},${k})">${label}</button>`;

export function gearQuickHtml(ch) {
    return safeHtml`${(ch.loadouts || []).map((kit,i) => ({kit,i})).sort((a,b)=>Number(!!b.kit.favorite)-Number(!!a.kit.favorite))
        .map(({kit,i}) => safeHtml`<div class="gear-line"><strong>${kit.favorite ? '★ ' : ''}${kit.name}</strong>
            ${wearingLoadout(ch,kit) ? 'Worn' : gearButton('Wear','wear',i)} ${gearButton('Preview','preview',i)}</div>`)}`;
}

export function renderGear() {
    const hub = document.getElementById('gear-hub'), ch = currentCharacter;
    if (!hub || !ch) return;
    const s = gearSummary(ch), warnings = gearWarnings(ch), slots = gearSlotsFor(ch);
    const metrics = [['Owned',s.total],['Worn',s.equipped],['Magic',s.magic],['Artifacts',s.artifacts],
        ['Carried · cn',Number(s.weight.toFixed(2))+' / '+s.capacity],['Estimate · gp',s.cost.toLocaleString(undefined,{maximumFractionDigits:2})]];
    patchHtml(hub,String(safeHtml`
        <div class="gear-metrics">${metrics.map(([name,value])=> safeHtml`<div>${name}<strong>${value}</strong></div>`)}
            <button type="button" class="btn btn-sm" id="gear-find" data-on-click="findInventoryItem()">Find item</button>
        </div>
        <div class="gear-line"><strong>Equipment loadouts</strong>${gearButton('Save what I’m wearing','save')}</div>
        ${gearQuickHtml(ch)}
        ${!ch.loadouts?.length && safeHtml`<p class="ledger-note">Save your worn gear as a named outfit. Switching returns replaced items to your backpack.</p>`}
        <details id="gear-manage"><summary>Manage loadouts (${ch.loadouts?.length || 0})</summary>
        ${(ch.loadouts || []).map((kit,i)=>safeHtml`<div class="gear-line"><strong>${kit.name}</strong>
            ${gearButton(kit.favorite?'Unstar':'Star','favorite',i)}${gearButton('Update from worn','update',i)}
            ${gearButton('Rename','rename',i)}${gearButton('Duplicate','duplicate',i)}${gearButton('Delete','delete',i)}</div>`)}
        </details>
        <details id="gear-slots"><summary>Equipment &amp; custom slots</summary>
        <div class="gear-grid">${slots.map((slot,i)=>{
            const item = ch.paperdoll?.[slot];
            return safeHtml`<div class="gear-line"><strong>${gearSlotLabel(ch,slot)} · ${item?.name || 'Empty'}</strong>
            ${item ? safeHtml`${gearButton('History & set','story',i)}<button type="button" class="btn btn-sm" data-on-click="unequipSlot(${slot})">Stow</button>` :
                safeHtml`<button type="button" class="btn btn-sm" data-on-click="handleSlotClick(${slot})">Equip</button>
                ${slot.startsWith('extra_') && gearButton('Remove','removeSlot',i)}`}</div>`;
        })}</div>${gearButton('Add custom slot','slot')}</details>
        <details id="gear-packs"><summary>Containers (${ch.packs?.length || 0})</summary>
        <p class="ledger-note">Move items with their location menu. Moving a container moves everything inside it.</p>
        ${(ch.packs || []).map((p,i)=>safeHtml`<div class="gear-line"><strong>${packName(ch,p)}</strong>
            ${packLoad(ch,p.id)} / ${p.capacity || '∞'} cn · empty ${p.weight} cn ${gearButton('Edit / move','pack',i)}</div>`)}
        ${gearButton('New container','pack')}</details>
        <details id="gear-sets"><summary>Equipment sets (${ch.gearSets?.length || 0})</summary>
        <p class="ledger-note">Assign pieces in the Forge or an item’s history. Each threshold adds its effects while enough pieces are worn.</p>
        ${(ch.gearSets || []).map((set,i)=>{
            const n = slots.filter(slot=>ch.paperdoll?.[slot]?.gearSet === set.name).length;
            return safeHtml`<div class="gear-line"><strong>${set.name} · ${n} worn</strong>${gearButton('Add threshold','tier',i)}${gearButton('Delete set','dropSet',i)}</div>
            ${set.tiers.map((tier,j)=>safeHtml`<div class="gear-line"><strong>${tier.count}+ pieces · ${n>=tier.count?'Active':'Inactive'}</strong>
                ${tier.sheetEffects.map((e,k)=>gearButton((e.enabled===false?'Off · ':'')+e.name+' · '+e.mods.map(modText).join(', '),'effect',i,j,k))}
                ${gearButton('Add effect','effect',i,j)}${gearButton('Remove threshold','dropTier',i,j)}</div>`)}`;
        })}${gearButton('Create set','set')}</details>
        ${warnings.length>0 && safeHtml`<details id="gear-warnings" open><summary>Equipment notes (${warnings.length})</summary>${warnings.map(w=>safeHtml`<p>${w}</p>`)}</details>`}
    `));
}

async function gearSwitch(ch,kit,change,preview) {
    const plan = gearPlan(ch,kit,change);
    if (!plan.next) return sheetAlert(plan.errors.join('\n'));
    if (preview) {
        const before = gearFigures(ch), after = gearFigures(plan.next);
        const rows = [...plan.changes,...Object.keys(before).map(k=>[k,before[k],after[k]])];
        const extraHtml = String(safeHtml`<p class="ledger-note">Lower AC and save targets are better. Attacks assume an armed opponent and Basic mastery when no rank is recorded.</p>
            <table class="gear-compare"><thead><tr><th>Change</th><th>Now</th><th>After</th></tr></thead><tbody>
            ${rows.map(([label,a,b])=>safeHtml`<tr class="${a!==b?'gear-changed':''}"><th>${label}</th><td>${a}</td><td>${b}</td></tr>`)}
            </tbody></table>${plan.warnings.map(w=>safeHtml`<p>${w}</p>`)}`);
        if (!await notesFormModal({title:kit?.name || ch.inventory[change.index].name,fields:[],extraHtml,okText:'Equip'})) return;
    }
    const requirements = gearSlotsFor(ch).filter(k=>plan.next.paperdoll[k]!==ch.paperdoll?.[k])
        .map(k=>plan.next.paperdoll[k]).filter(it=>it?.forgeOptions?.requirements);
    if (requirements.length && !await sheetConfirm(requirements.map(it=>it.name+' requires '+it.forgeOptions.requirements).join('\n'),'Requirements met')) return;
    const binding = gearSlotsFor(ch).filter(k=>plan.next.paperdoll[k]?.isCursed && plan.next.paperdoll[k]!==ch.paperdoll?.[k]);
    if (binding.length && !await sheetConfirm('Cursed equipment will bind to you. Continue?','Equip')) return;
    if (currentCharacter !== ch || (change && ch.inventory[change.index]!==change.item)) return;
    const done = applyGearPlan(ch,kit,change);
    if (!done.next) return sheetAlert(done.errors.join('\n'));
    gearRefresh();
    sheetToast(kit ? 'Wearing '+kit.name : 'Equipped '+change.item.name);
}

export async function gearCompare(index) {
    const ch = currentCharacter, item = ch.inventory[index], slots = slotsForItem(item,ch);
    if (!slots.length) return;
    const slot = slots.length===1 ? slots[0] : (await notesFormModal({title:'Compare '+item.name,okText:'Compare',
        fields:[gearChoice('slot','Replace',slots.map(k=>[k,gearSlotLabel(ch,k)+' · '+(ch.paperdoll?.[k]?.name || 'Empty')]))]}))?.slot;
    if (slot) await gearSwitch(ch,null,{index,slot,item},true);
}

export function gearSearchText(it) {
    const set = window.currentCharacter?.gearSets?.find(s=>s.name===it.gearSet);
    const words = [];
    function add(value) {
        if (value && typeof value==='object') Object.values(value).forEach(add);
        else if (typeof value==='string') words.push(value);
    }
    add([it.story,it.gearSet,it.powers,it.sheetEffects,it.forgeOptions,it.artifact,set,it.pinned?'pinned':'']);
    return words.join(' ');
}
export function gearPin(index) {
    const item = currentCharacter.inventory[index];
    item.pinned = !item.pinned;
    syncInventoryUI();
    debouncedSave();
}

async function gearStory(ch,item) {
    const sets = [...new Set([...(ch.gearSets || []).map(s=>s.name),item.gearSet].filter(Boolean))];
    const result = await notesFormModal({title:item.name,values:{...item.story,gearSet:item.gearSet},fields:[
        gearField('category','Category'),gearField('tags','Tags'),
        gearChoice('identified','Identification',[['','Unspecified'],['Unidentified','Unidentified'],['Partial','Partially identified'],['Identified','Identified']]),
        gearChoice('gearSet','Equipment set',[['','None'],...sets.map(s=>[s,s])]),
        gearField('place','Acquired where'),gearField('date','Acquired when'),gearField('price','Paid per item (gp)'),gearField('estimate','Estimated per item (gp)'),
        gearField('owners','Previous owners'),gearField('creator','Creator / enchanter'),gearField('quests','Linked quests'),
        {key:'history',label:'History, enchantments & upgrades',type:'textarea',wide:true}]});
    if (!result || currentCharacter!==ch) return;
    const {gearSet,...story} = result;
    if ([story.price,story.estimate].some(v=>!Number.isFinite(Number(v)) || Number(v)<0)) return sheetAlert('Record prices as non-negative numbers in gp.');
    item.story = story;
    item.gearSet = gearSet;
    gearRefresh();
}
export function gearDetails(index) { return gearStory(currentCharacter,currentCharacter.inventory[index]); }

export async function gearStack(index) {
    const ch = currentCharacter, it = ch.inventory[index];
    if (!sameItemStack(it,it)) return sheetAlert('Unique or linked items cannot be split or merged.');
    const result = await notesFormModal({title:it.name+' × '+invQty(it),fields:[
        gearChoice('mode','Action',invQty(it)>1 ? [['split','Split off'],['merge','Merge matching stacks here']] : [['merge','Merge matching stacks here']]),
        {...gearField('amount','Quantity to split off'),default:1}]});
    if (!result) return;
    if (result.mode==='split' ? !splitGear(ch,it,Number(result.amount)) : !mergeGear(ch,it))
        return sheetAlert(result.mode==='split'?'Choose a whole number smaller than the stack.':'No identical stacks in this location.');
    gearRefresh();
}

async function gearContainer(ch,i) {
    const packs = ch.packs || [], old = packs[i];
    const places = ['Backpack','Carried','Pouch','Sack','Saddlebags','Vault'].map(p=>[p,p]);
    for (const h of ch.holdings || []) if (h.status!=='lost' || old?.location===h.id) places.push([h.id,h.name]);
    for (const p of packs) if (!packPath(ch,p.id).path.includes(old)) places.push([p.id,packName(ch,p)]);
    const result = await notesFormModal({title:old?.name || 'New container',values:old || {},canDelete:!!old,
        fields:[gearField('name','Container name'),gearChoice('location','Kept in',places),
            gearField('weight','Empty weight (cn)'),gearField('capacity','Capacity (cn, blank for unlimited)')]});
    if (!result) return;
    if (result==='__delete__') {
        if ([...packs,...ch.inventory].some(p=>p.location===old.id)) return sheetAlert('Empty the container before deleting it.');
        packs.splice(i,1);
    } else {
        const p = {...result,id:old?.id || newItemId(),weight:Number(result.weight),capacity:Number(result.capacity)};
        if (!p.name || ![p.weight,p.capacity].every(n=>Number.isFinite(n)&&n>=0)) return sheetAlert('Enter a name and non-negative weights.');
        const next = [...packs];
        next[old?i:packs.length] = p;
        const test = {...ch,packs:next};
        if (packPath(test,p.id).cycle) return sheetAlert('Circular location.');
        const warnings = packWarnings(test).filter(w=>!packWarnings(ch).includes(w));
        if (warnings.length) return sheetAlert(warnings.join('\n'));
        ch.packs = next;
    }
    gearRefresh();
}

async function gearAction(action,i,j,k) {
    const ch = currentCharacter, kits = ch.loadouts || [], kit = kits[i], sets = ch.gearSets || [], set = sets[i];
    const slot = gearSlotsFor(ch)[i];
    if (action==='story') return gearStory(ch,ch.paperdoll[slot]);
    if (action==='pack') return gearContainer(ch,i);
    if (action==='preview' || action==='wear') return gearSwitch(ch,kit,null,action==='preview');
    if (action==='effect') {
        await editSheetEffect('set',k,'saves',set.tiers[j]);
        syncInventoryUI();
        return;
    }
    if (action==='tier') {
        const result = await notesFormModal({title:set.name,fields:[gearField('count','Pieces needed')]});
        if (!result) return;
        const count = Number(result.count);
        if (!Number.isInteger(count) || count<1 || set.tiers.some(t=>t.count===count)) return sheetAlert('Enter a new positive whole number of pieces.');
        const tier = {count,sheetEffects:[]};
        await editSheetEffect('set',-1,'saves',tier);
        if (!tier.sheetEffects.length) return;
        set.tiers.push(tier);
        set.tiers.sort((a,b)=>a.count-b.count);
    } else if (action==='dropTier') {
        if (!await sheetConfirm('Remove this threshold and its effects?','Remove')) return;
        set.tiers.splice(j,1);
    } else if (action==='dropSet') {
        if (!await sheetConfirm('Delete '+set.name+' and its bonuses? Items will stay in place.','Delete')) return;
        for (const it of [...ch.inventory,...Object.values(ch.paperdoll || {})]) if (it?.gearSet===set.name) it.gearSet='';
        sets.splice(i,1);
    } else if (action==='removeSlot') {
        if (kits.some(l=>l.slots[slot]) || ch.inventory.some(it=>it.slot===slot) || ch.paperdoll?.[slot])
            return sheetAlert('An item or loadout still uses this slot.');
        ch.extraSlots = ch.extraSlots.filter(s=>s.id!==slot);
    } else if (action==='favorite') kit.favorite = !kit.favorite;
    else if (action==='delete') {
        if (!await sheetConfirm('Delete the loadout '+kit.name+'? Your items will stay in place.','Delete')) return;
        kits.splice(i,1);
    } else if (action==='update') {
        if (!await sheetConfirm('Replace '+kit.name+' with your current equipment?','Update')) return;
        kit.slots = captureGear(ch);
    } else {
        const title = {save:'Save loadout',duplicate:'Duplicate loadout',rename:'Rename loadout',slot:'Custom equipment slot',set:'New equipment set'}[action];
        if (!title) return;
        const result = await notesFormModal({title,fields:[gearField('name','Name')],
            values:{name:action==='rename'?kit.name:action==='duplicate'?kit.name+' copy':''}});
        if (!result) return;
        const name = result.name;
        const names = action==='slot'?gearSlotsFor(ch).map(key=>gearSlotLabel(ch,key)):action==='set'?sets.map(s=>s.name):
            kits.filter(l=>action!=='rename'||l!==kit).map(l=>l.name);
        if (!name || names.some(n=>n.toLowerCase()===name.toLowerCase())) return sheetAlert('Choose a unique name.');
        if (action==='slot') (ch.extraSlots ||= []).push({id:'extra_'+newItemId(),name});
        else if (action==='set') (ch.gearSets ||= []).push({name,tiers:[]});
        else if (action==='rename') kit.name = name;
        else (ch.loadouts ||= []).push({name,slots:action==='save'?captureGear(ch):structuredClone(kit.slots)});
    }
    gearRefresh();
}

function findInventoryItem() {
    const input=document.getElementById('inv-search');
    const toolbar=input?.closest('.inv-toolbar');
    if (!toolbar) return;
    const nav=document.getElementById('sheet-nav');
    // A sticky toolbar may already be pinned. In that case keep the current list position.
    const top=toolbar.getBoundingClientRect().top-(nav?.offsetHeight||0);
    if (top>1 || top< -1) window.scrollTo({top:window.scrollY+top-6,behavior:'instant'});
    input.focus({preventScroll:true});
    input.select();
}

registerActions({findInventoryItem,gearAction,gearDetails,gearPin,gearCompare,gearStack});
