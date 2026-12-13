import { warriorClass, warriorProgress, warriorRequirements } from './warrior-rules.js';
// Overview reads the same sheet fields and rules as the editing tabs. Only layout choices are stored.
import { isArcaneCharacter } from './arcana-rules.js';
import { registerActions } from './actions.js';
import { debouncedSave, safeHtml, displayKey, groupedFacts, distinctValues, xpThresholds, xpThresholdIndex, sheetToast } from './state.js';
import { switchTab, sheetNavHeight } from './app.js';
import { nationalityInfo } from './nationalities.js';
import { ABILITY_KEYS } from './character-rules.js';
import { abilityEffectsFor, getEffectiveScore, gearSlotLabel } from './paperdoll.js';
import { effectSources, effectRows, EFFECT_STATS } from './effect-rules.js';
import { unfoldCard } from './folds.js';
import { availableSpellbooks, preparedSpellCounts } from './magic.js';
import { modText } from './effects.js';
import { coinsGp, rosterGold } from './party.js';
import { itemChargeCounters, invIsWithCharacter, invQty, calculateCarriedWeight } from './inventory-rules.js';
import { getEncumbranceTier, encumbranceBarMax } from './inventory.js';
import { DU_PERIODS, isSupply } from './everyday.js';
import { CAL, calDateText, calParts, downtimeSchedule, calendarDue, calendarState, formatDuration, holidaysOn } from './calendar.js';
import { titleName, dominionIncome } from './dominion.js';
import { monthlyBillsInfo } from './holdings.js';
import { researchCalc, RESEARCH_KINDS } from './arcana-rules.js';

const ovSections = {
    identity:'Identity', alerts:'Reminders', stats:'Statistics', effects:'Effects & conditions',
    gear:'Equipment & supplies', magic:'Spells & abilities', wealth:'Wealth & possessions',
    projects:'Research & calendar', campaign:'People & journal'
};
const ovList = a => Array.isArray(a) ? a.filter(Boolean) : [];
const ovNum = n => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits:2 });
const ovGp = n => ovNum(n) + ' gp';
const ovJoin = a => a.filter(x => x != null && x !== '').join(' · ');
const ovField = (id,fallback) => {
    const el = document.getElementById(id);
    return (el?.value ?? el?.textContent) || (fallback ?? '—');
};
const ovPair = (label,value) => safeHtml`<div class="ov-pair"><span>${label}</span><strong>${value}</strong></div>`;
const ovLink = (label,tab,anchor = '') => safeHtml`<button type="button" class="link-btn" data-on-click="overviewJump(${tab}, ${anchor})">${label}</button>`;
const ovBlank = text => safeHtml`<p class="sub-caption">${text}</p>`;
const ovBlock = (heading,rows,max = 5) => !rows.length ? '' : safeHtml`
    <h3>${heading}</h3>${rows.slice(0,max)}
    ${rows.length > max ? safeHtml`<details><summary>Show ${rows.length-max} more</summary>${rows.slice(max)}</details>` : ''}`;
const ovCard = (id,links,body) => safeHtml`<section id="ov-${id}" class="card ov-panel ov-${id}">
    <div class="ov-heading"><h2>${ovSections[id]}</h2><div class="ov-links">${links}</div></div>${body}</section>`;

export function overviewLayout(ch) {
    const keys = Object.keys(ovSections);
    const order = [...new Set([...ovList(ch?.overview?.order).filter(k => keys.includes(k)), ...keys])];
    const hidden = order.filter(k => ovList(ch?.overview?.hidden).includes(k));
    return { order, hidden:hidden.length === order.length ? [] : hidden };
}
export function overviewArrange(key,move) {
    const ch = currentCharacter;
    if (!ch) return;
    const layout = overviewLayout(ch);
    const { order, hidden } = layout;
    const i = order.indexOf(key);
    if (move === 'reset') delete ch.overview;
    else {
        if (i < 0) return;
        if (move === 'toggle') {
            if (hidden.includes(key)) hidden.splice(hidden.indexOf(key),1);
            else if (hidden.length === order.length-1) return sheetToast('Keep at least one section visible.');
            else hidden.push(key);
        } else {
            const j = i + (move === 'up' ? -1 : 1);
            if (j < 0 || j >= order.length) return;
            [order[i],order[j]] = [order[j],order[i]];
        }
        ch.overview = layout;
    }
    renderOverview();
    document.getElementById('ov-control-' + key)?.focus({ preventScroll:true });
    debouncedSave();
}
function openSheetSpellbook() {
    const book = availableSpellbooks(currentCharacter)[0];
    if (book) overviewJump('tab-spellbook', book.anchor);
}

export function overviewJump(tab,anchor = '') {
    if (!currentCharacter) return;
    if (tab === 'tab-arcana' && !isArcaneCharacter(currentCharacter)) {
        sheetToast('Arcana is unavailable for this character.'); return;
    }
    switchTab(tab);
    const section = document.getElementById(anchor);
    if (section?.classList.contains('card')) {
        unfoldCard(section);
        section.tabIndex = -1;
        section.focus({ preventScroll:true });
    }
    const target = section?.getClientRects().length ? section : document.getElementById(tab);
    if (!target) return;
    const top = sheetNavHeight();
    window.scrollBy(0,target.getBoundingClientRect().top - top - 12);
}
function overviewToolbar(layout) {
    return safeHtml`<div class="ov-toolbar"><button type="button" class="btn btn-sm" id="sheet-sections-btn" data-on-click="editSheetSections()">Sheet sections</button><button class="btn btn-sm" id="ov-customize" aria-expanded="false" aria-controls="ov-settings" data-on-click="overviewSettings()">Customise overview</button></div>
    <div id="ov-settings" class="card" hidden>
    <div class="ov-heading"><h2>Layout for ${currentCharacter.name}</h2><button class="btn btn-sm" data-on-click="overviewArrange('', 'reset')">Restore defaults</button></div>
    <div class="ov-settings-grid">${layout.order.map((id,i) => safeHtml`
        <div class="ov-setting"><button class="btn btn-sm" id="ov-control-${id}" aria-pressed="${layout.hidden.includes(id) ? 'false' : 'true'}" data-on-click="overviewArrange(${id}, 'toggle')">${layout.hidden.includes(id) ? 'Show' : 'Hide'}</button>
        <span>${ovSections[id]}</span>
        ${['up','down'].map((m,j) => safeHtml`<button class="icon-btn" aria-label="Move ${ovSections[id]} ${m}" ${i === (j ? layout.order.length-1 : 0) ? 'disabled' : ''} data-on-click="overviewArrange(${id}, ${m})">${j ? '↓' : '↑'}</button>`)}</div>`)}</div>
    <p class="sub-caption">Changes are saved with this character. Hidden panels keep their data. To display empty panels, choose Sheet sections → Empty sections → Show all.</p></div>`;
}
export function overviewSettings() {
    const box = document.getElementById('ov-settings');
    if (!box) return;
    box.hidden = !box.hidden;
    document.getElementById('ov-customize')?.setAttribute('aria-expanded',String(!box.hidden));
}

function overviewIdentity(ch,shared) {
    const b = ch.bio || {}, p = ch.roster || {}, nob = ch.dominion?.nobility || {};
    const title = nob.title ? [titleName(nob),nob.of].filter(Boolean).join(' of ') : '';
    const image = (src,label) => /^data:image\/(png|jpeg|webp|gif);base64,/i.test(src) ? safeHtml`<img alt="${label}" src="${src}">` : '';
    const portrait = image(b.portrait,'Portrait');
    const crest = image(b.heraldry,'Heraldry');
    const race = p.race || ch.race || b.race;
    const line = ovJoin([displayKey(race) === displayKey(ch.characterClass) ? '' : race, ch.characterClass + ' ' + ch.level,
        ch.subClass ? ch.subClass + (ch.subClassLevel ? ' ' + ch.subClassLevel : '') : '', ch.alignment, b.age ? 'Age ' + b.age : '']);
    const facts = [['Nationality',nationalityInfo(p.nationality).name],['Heritage',p.heritage],
        ['Background',b.background?.occupation],['Raised in',b.background?.region],['Homeland',b.homeland],['Residence',p.residence],
        ['Patron',distinctValues([ch.deity,b.deity,p.patron]).join(', ')],['Campaign',p.campaign],
        ['Party',distinctValues(shared.parties).join(', ')],['Location',p.location]];
    const nickname = distinctValues([p.nickname],[ch.name])[0];
    return safeHtml`<section id="ov-identity" class="card ov-panel ov-identity">
        <div class="ov-portrait">${portrait || String(ch.name || '?')[0]}</div>
        <div class="ov-person"><span class="eyebrow">${ovJoin(distinctValues([title,p.title,p.status || 'Active',p.player],[ch.name]))}</span>
        <h2>${ch.name || 'Unnamed'}${nickname ? ' “' + nickname + '”' : ''}</h2>
        <div>${line}</div><div class="ov-links"><button class="link-btn" data-on-click="editBackground('Roster')">Edit profile</button>${ovLink('Biography','tab-notes','character-profile')}${p.campaign && safeHtml`<button class="link-btn" data-on-click="showCampaignRules()">Campaign rules${p.ruleMode==='personal'?' (opted out)':''}</button>`}</div></div>
        <div class="ov-facts">${groupedFacts(facts).map(({labels,value}) => ovPair(labels.join(' / '),value))}</div>
        ${crest ? safeHtml`<div class="ov-crest">${crest}</div>` : ''}</section>`;
}

export function overviewProgress(ch) {
    const xp = Number(ch.experiencePoints) || 0;
    const marks = xpThresholds(ch);
    const i = xpThresholdIndex(ch,marks);
    const from = marks[i]?.xp ?? 0, next = marks[i+1];
    return { xp, next, ready:!!next && xp >= next.xp, percent:next ? Math.max(0,Math.min(100,100*(xp-from)/Math.max(1,next.xp-from))) : 100 };
}
function overviewStats(ch,warn) {
    const hp = ch.hitPoints || {}, temp = Number(ovField('hp-temp',ch.combatDetails?.tempHp));
    const stats = [['HP',ovField('hp-current',hp.current) + '/' + ovField('hp-max',hp.maximum) + (temp > 0 ? ' +' + temp : '')],
        ['AC',ovField('combat-ac',ch.armorClass)],['THAC0',ovField('combat-thac0',ch.thac0)],
        ['Move',ovField('speed-explore') + ' / ' + ovField('speed-encounter')]];
    const xp = overviewProgress(ch);
    if (xp.ready) warn('Ready for ' + xp.next.label,'tab-core','xp-bar');
    const weight = calculateCarriedWeight(ch), limit = encumbranceBarMax(ch), tier = getEncumbranceTier(weight,ch);
    if (tier && ['Overloaded','Immobile'].includes(tier.label)) warn(tier.label + ' · ' + ovNum(weight) + ' cn carried','tab-inventory');
    const saves = [['Death','death'],['Wands','wands'],['Stone','paralysis'],['Breath','breath'],['Spells','spells']];
    const tiles = entries => safeHtml`<div class="ov-tiles">${entries.map(([label,v]) => safeHtml`<div><span class="eyebrow">${label}</span><b>${v}</b></div>`)}</div>`;
    return ovCard('stats',[ovLink('Core & XP','tab-core'),ovLink('Combat','tab-combat')],safeHtml`
        ${tiles(stats)}
        <small class="sub-caption">Movement per turn / round</small>
        <h3>Abilities · base → effective</h3>
        ${tiles(ABILITY_KEYS.map(k => {
            const base = ch.abilities?.[k]?.score ?? '—';
            const value = Math.max(0,getEffectiveScore(ch,k) - (k === 'constitution' ? Number(ch.conDrain || 0) : 0));
            return [k.slice(0,3).toUpperCase(),safeHtml`<small>${base} → </small>${value}`];
        }))}
        <h3>Saving throws</h3>${tiles(saves.map(([label,id]) => [label,ovField('save-'+id)]))}
        ${ovPair(ovNum(xp.xp) + ' XP',xp.next ? xp.next.label + ' · ' + ovNum(xp.next.xp) + ' XP' : 'No further threshold')}
        ${xp.next ? safeHtml`<progress aria-label="Experience progress" max="100" value="${xp.percent}"></progress>` : ''}
        ${ovPair(tier?.label || 'Load',ovNum(weight) + ' / ' + ovNum(limit) + ' cn')}
        <progress aria-label="Carried weight" max="${limit}" value="${Math.min(limit,weight)}"></progress>`);
}

function overviewEffects(ch,now,warn) {
    const mods = effectRows(ch);
    const lines = effectSources(ch).filter(s => s.active).map(s => {
        const remaining = s.effect.until == null ? null : s.effect.until - now;
        if (remaining != null && remaining <= CAL.DAY) warn(s.name + ' expires in ' + formatDuration(remaining),'tab-core','sheet-effects');
        const rules = mods.filter(m => m.effect === s.effect).map(m => modText(m) + (m.reason ? ' (' + m.reason + ')' : ''));
        return safeHtml`<div class="ov-note">${ovPair(s.name,remaining == null ? '' : formatDuration(remaining) + ' left')}
            <small>${ovJoin([...rules,s.effect.condition])}</small></div>`;
    });
    for (const key of ABILITY_KEYS) {
        for (const fx of abilityEffectsFor(ch,key)) {
            if (mods.some(m => m.stat === key && m.name === fx.name && m.value === fx.value && !m.reason)) continue;
            lines.push(ovPair(fx.name,EFFECT_STATS[key] + (fx.mode === 'set' ? ' set to ' : fx.value > 0 ? ' +' : ' ') + fx.value));
        }
    }
    for (const e of ovList(ch.artifactEffects)) {
        const remaining = e.until != null ? Number(e.until)-now : e.secsLeft;
        const name = ovJoin([e.source || 'Artifact',e.power]);
        if (remaining != null && remaining <= 0) continue;
        if (remaining != null && remaining <= CAL.DAY) warn(name + ' expires in ' + formatDuration(remaining),'tab-inventory');
        if (!e.ability || remaining != null || e.untilText) lines.push(ovPair(name,remaining == null ? e.untilText || 'Active' : formatDuration(remaining) + ' left'));
    }
    if (ch.conDrain) lines.push(ovPair('Constitution drain','−' + ch.conDrain));
    for (const item of Object.values(ch.paperdoll || {})) if (item?.isCursed) lines.push(ovPair(item.name,'Cursed'));
    if (ch.sheetSections?.empty !== 'show' && !lines.length) return null;
    return ovCard('effects',[ovLink('Manage','tab-core','sheet-effects'),
        safeHtml`<button class="link-btn" data-on-click="editSheetEffect('core', -1, 'note')">+ Condition</button>`],
        lines.length ? lines : ovBlank('No active effects. Record an injury, disease or curse as a condition.'));
}

function overviewGear(ch,warn) {
    const equipped = Object.entries(ch.paperdoll || {}).filter(([,it]) => it?.name);
    const inventory = ovList(ch.inventory);
    const worn = equipped.map(([slot,it]) => ovPair(gearSlotLabel(ch,slot),it.name));
    const items = [...equipped.map(([,it]) => it), ...inventory];
    const magic = [], supplies = [];
    for (const it of items) {
        const withYou = invIsWithCharacter(it,ch);
        const counters = itemChargeCounters(it);
        if (it.magic || it.artifact || counters.length) {
            const info = ovJoin([it.artifact ? 'Artifact' : '',withYou ? '' : 'Stored']);
            if (!counters.length) magic.push(ovPair(it.name,info || 'Magic'));
            counters.forEach(counter => {
                const value = counter.left + (counter.max ? '/' + counter.max : '') + ' charges';
                magic.push(ovPair(counter.name,ovJoin([info,value])));
                if (counter.left === 0 && withYou) warn(counter.name + ' is out of charges','tab-inventory');
            });
        }
        if (withYou && (isSupply(it) || ['potion','scroll'].includes(it.group))) {
            supplies.push(ovPair(it.name,'× ' + invQty(it)));
            if (!invQty(it)) warn(it.name + ' depleted','tab-inventory','supplies-card');
        }
    }
    if (ch.sheetSections?.empty !== 'show' && !worn.length && !supplies.length && !magic.length) return null;
    return ovCard('gear',[ovLink('Inventory','tab-inventory'),ovLink('Supplies','tab-inventory','supplies-card')],safeHtml`
        ${ovBlock('Equipped',worn)}${ovBlock('Magic & artifacts',magic)}${ovBlock('Carried supplies',supplies)}
        ${!worn.length && !supplies.length && !magic.length ? ovBlank('No equipment or supplies recorded.') : ''}`);
}

function overviewMagic(ch) {
    const prepared = preparedSpellCounts(ch) || [];
    const spells = prepared.map(s => ovPair(s.name,s.left + '/' + s.total));
    const left = prepared.reduce((n,s) => n+s.left,0);
    const daily = ovList(ch.dailyUses).filter(u => !u.away).map(u =>
        ovPair(u.name,Math.max(0,(Number(u.max)||0)-(Number(u.used)||0)) + '/' + u.max + ' ' + (DU_PERIODS[u.per] || 'a day')));
    const books = availableSpellbooks(ch).map(p => ovLink(p.title,'tab-spellbook',p.anchor));
    const pact=warriorClass(ch)?warriorProgress(ch):null;
    const mentor=ch.arcana?.mentor;
    const req=pact && warriorRequirements(ch);
    if (!pact && ch.sheetSections?.empty !== 'show' && !spells.length && !daily.length && !books.length) return null;
    return ovCard('magic',[...books,pact?ovLink('Mentor & pact','tab-arcana','arcana-mentor-card'):'',ovLink('Class abilities','tab-features'),ovLink('Skills','tab-skills')],safeHtml`
        ${pact ? safeHtml`${ovPair('Arcane Warrior',pact.pending ? pact.days+' / '+pact.required+' study days' : 'MU '+pact.level+' · spell limit '+pact.cap)}
        ${ovPair('Mentor',ovJoin([mentor?.name || 'Unrecorded',pact.paused?'Suspended':mentor?.freed?'Released':mentor?.dead?'Deceased':mentor?.broken?'Broken pact':'']))}
        ${ovPair('Training',ovJoin([!req.instinct?.freeSlots && 'Fighting Instinct',!req.arcane && 'Arcane Magic',!req.strength && 'Strength skill'].filter(Boolean)) || 'Complete')}`:''}
        ${ovBlock('Prepared · ' + left + ' remaining',spells)}${ovBlock('Uses remaining',daily)}
        ${!pact && !spells.length && !daily.length ? ovBlank('No prepared spells or limited-use abilities recorded.') : ''}`);
}

export function overviewAssets(ch) {
    const coins = rosterGold(ch);
    const valuables = ovList(ch.inventory).reduce((n,it) => n + (Number(it.valueGP) || 0) * invQty(it),0);
    const homes = ovList(ch.holdings).filter(h => !['lost','rented'].includes(h.status))
        .reduce((n,h) => n + (Number(h.value) || 0),0);
    return { coins, valuables, homes, total:coins+valuables+homes };
}
function overviewWealth(ch) {
    const a = overviewAssets(ch), bills = monthlyBillsInfo(), dm = ch.dominion;
    const d = dm?.has ? dominionIncome({ ...dm,resources:ovList(dm.resources),officials:ovList(dm.officials) }) : null;
    const entries = ovList(ch.holdings).map(h => ovPair(h.name || 'Holding',ovJoin([h.location,h.status])));
    if (d) entries.unshift(ovPair(dm.name || 'Dominion',dm.stronghold || 'Dominion'));
    return ovCard('wealth',[ovLink('Inventory','tab-inventory'),ovLink('Holdings','tab-holdings'),ovLink('Dominion','tab-dominion')],safeHtml`
        <div class="ov-total">${ovPair('Recorded wealth',ovGp(a.total))}</div>
        ${ovPair('Purse',ovGp(coinsGp(ch.coins)))}${ovPair('Vault',ovGp(coinsGp(ch.vaultCoins)))}
        ${ovPair('Bags & mounts',ovGp(a.coins-coinsGp(ch.coins)-coinsGp(ch.vaultCoins)))}
        ${ovPair('Valuables',ovGp(a.valuables))}${ovPair('Owned property',ovGp(a.homes))}
        ${ovBlank('Excludes equipment prices, party funds and the dominion treasury.')}
        <h3>Monthly accounts</h3>
        ${ovPair('Wages & household',ovGp(bills.total))}
        ${d ? [ovPair('Dominion income',ovGp(d.income)),ovPair('Dominion expenses',ovGp(d.expenses)),ovPair('Dominion net',ovGp(d.net))] : ''}
        ${ovBlock('Property',entries)}`);
}

export function overviewUpcoming(cal) {
    const today = calParts(cal.t);
    const events = [];
    for (const e of ovList(cal.events)) {
        const date = (year) => Number(year)*CAL.YEAR + Number(e.month)*CAL.MONTH + (Number(e.day)-1)*CAL.DAY;
        let when = date(e.year || today.year);
        if (!e.year && when < today.dayAbs*CAL.DAY) when += CAL.YEAR;
        if (when >= today.dayAbs*CAL.DAY) events.push({ when, name:e.name, label:calDateText(calParts(when),false) });
    }
    for (const timer of ovList(cal.timers)) if (timer.ends > cal.t) events.push({ when:timer.ends,name:timer.name,label:'in ' + formatDuration(timer.ends-cal.t) });
    return events.sort((a,b) => a.when-b.when);
}
function overviewProjects(ch,cal,warn) {
    const research = ovList(ch.arcana?.research).filter(p => p.status === 'active').map(p => {
        const name = p.name || RESEARCH_KINDS[p.kind] || 'Research';
        const required = researchCalc({ ...p }).days;
        const done = Number(p.days || 0) >= required;
        if (done) warn(name + ' · ready to resolve','tab-arcana');
        return ovPair(name,ovJoin([(p.days || 0) + '/' + required + ' days',done ? 'Ready' : p.paused ? 'Paused' : '']));
    });
    const events = overviewUpcoming(cal);
    for (let i=0;i<28;i++) {
        const t = (calParts(cal.t).dayAbs+i)*CAL.DAY, d = calParts(t);
        for (const holiday of holidaysOn(d.month,d.day,d.year)) {
            if (!(holiday.fixed || holiday.birthday) || events.some(e => e.name === holiday.name)) continue;
            events.push({when:t,name:holiday.name,label:calDateText(d,false)});
        }
    }
    const rows = events.sort((a,b) => a.when-b.when).map(e => ovPair(e.name,e.label));
    const arcana = document.getElementById('btn-tab-arcana')?.style.display !== 'none';
    const planned=ovList(cal.downtime).filter(b=>!b.paused);
    const schedule=downtimeSchedule(planned,cal.t).map(({block,end})=>
        ovPair(block.title,block.days+'d · until '+calDateText(calParts(end),false)));
    if (ch.sheetSections?.empty !== 'show' && !schedule.length && !rows.length && !research.length) return null;
    return ovCard('projects',[safeHtml`<button class="link-btn" data-on-click="openDowntime()">Downtime</button>`,arcana ? ovLink('Arcana','tab-arcana') : '',safeHtml`<button class="link-btn" data-on-click="openCalendar()">Calendar</button>`],safeHtml`
        ${ovBlock('Downtime',schedule,3)}${ovBlock('Research',research)}${ovBlock('Upcoming',rows,4)}
        ${!schedule.length && !rows.length && !research.length ? ovBlank('No active projects or upcoming dates.') : ''}`);
}

function overviewCampaign(ch,shared) {
    const notes = ch.campaignNotes || {}, p = ch.roster || {};
    const companions = ovList(ch.companions).map(c => ovPair(c.name || c.troop || 'Companion',ovJoin([c.kind,c.role || c.cls])));
    const factions = ovList(notes.factions).map(f => ovPair(f.name,f.rank || f.type));
    if (p.memberships) factions.unshift(ovPair('Memberships',p.memberships));
    const people = shared.links.map(l => ovPair(l.name,l.role));
    if (p.relations) people.push(ovPair('Relationships',p.relations));
    const followUps=ovList(notes.journalEntries).filter(e=>e.followUp && !e.resolved)
        .sort((a,b)=>Number(b.timestamp||0)-Number(a.timestamp||0)).map(e=>safeHtml`<button type="button" class="link-btn" data-on-click="openJournalModal(${e.id})">${e.followUp} · ${e.title||'Journal entry'}</button>`);
    for (const c of ovList(notes.npcs)) {
        if (c.bond) people.push(ovPair(c.name,c.bond));
        if (c.owe || c.owed) followUps.push(safeHtml`<button type="button" class="link-btn" data-on-click="openContactEditor(${c.id})">${c.name} · ${[c.owe && 'You owe '+c.owe,c.owed && 'They owe '+c.owed].filter(Boolean).join(' · ')}</button>`);
    }
    const journal = ovList(notes.journalEntries).sort((a,b) => Number(b.timestamp||0)-Number(a.timestamp||0)).slice(0,3)
        .map(e => safeHtml`<div class="ov-note">${ovPair(e.title || 'Journal entry',e.date)}
            <small>${String(e.content || '').slice(0,160)}${String(e.content || '').length > 160 ? '…' : ''}</small></div>`);
    const army = ovList(ch.armyUnits).map(u => ovPair(u.name || 'Unit',ovJoin([u.type, Math.max(0,(Number(u.count)||0)-(Number(u.lost)||0))])));
    if (ch.sheetSections?.empty !== 'show' && !companions.length && !factions.length && !journal.length && !followUps.length && !people.length && !army.length) return null;
    return ovCard('campaign',[ovLink('Companions','tab-companions'),ovLink('Notes','tab-notes'),ovLink('Journal','tab-notes','notes-journal-card')],safeHtml`
        ${ovBlock('Companions & retainers',companions,4)}
        ${ovBlock(ovLink('Army · ' + army.length + ' units','tab-mass'),army,3)}
        ${ovBlock('Factions',factions,3)}${ovBlock('Relationships',people,4)}${ovBlock('Follow-ups & favours',followUps,4)}${ovBlock('Recent entries',journal)}
        ${!companions.length && !factions.length && !journal.length && !followUps.length && !people.length && !army.length ? ovBlank('No people or journal entries recorded.') : ''}`);
}

let ovLastHtml = '';
let ovShared = { parties:[],links:[] }, ovSheet = null, ovRequest = 0;
async function overviewReadShared(ch,file) {
    const request = ++ovRequest;
    const [groups,rows] = await Promise.all([window.api.getParties(),window.api.getCharactersList()]);
    if (request !== ovRequest || ch !== currentCharacter || file !== currentFileName) return;
    const parties = ovList(groups?.parties).filter(p => p.members?.includes(file)).map(p => p.name);
    const names = new Map(rows.map(row => [row.id,row.name]));
    const links = ovList(ch.roster?.links).map(link => ({ name:names.get(link.file) || link.name,role:link.role }));
    for (const row of rows) if (!row.template) for (const l of ovList(row.links)) {
        if (l.file === file) links.push({name:row.name,role:'Lists you as ' + l.role});
    }
    ovShared = { parties,links };
    renderOverview();
}
export function renderOverview(refresh = false) {
    const root = document.getElementById('overview-root');
    if (!root || !document.getElementById('tab-overview')?.classList.contains('active-tab')) return;
    try {
        const ch = currentCharacter;
        const changed = ovSheet !== ch;
        if (changed) { ovSheet = ch; ovShared = { parties:[],links:[] }; }
        if (!ch) {
            root.innerHTML = '<div class="card"><h2>Character overview</h2><button class="btn" data-on-click="openRoster()">Choose a character</button></div>';
            return;
        }
        if ((refresh || changed) && currentFileName) overviewReadShared(ch,currentFileName).catch(err => console.warn('Overview could not read party information',err));
        const opened = !changed && document.getElementById('ov-settings')?.hidden === false;
        const expanded = [];
        if (!changed) root.querySelectorAll('section').forEach(section => {
            section.querySelectorAll('details').forEach((el,i) => { if (el.open) expanded.push([section.id,i]); });
        });
        const layout = overviewLayout(ch);
        const cal = calendarState();
        const warnings = [];
        const warn = (message,tab,anchor='') => warnings.push(safeHtml`<li>${tab ? ovLink(message,tab,anchor) :
            safeHtml`<button class="link-btn" data-on-click="openCalendar()">${message}</button>`}</li>`);
        const panels = {
            identity:overviewIdentity(ch,ovShared), stats:overviewStats(ch,warn), effects:overviewEffects(ch,cal.t,warn),
            gear:overviewGear(ch,warn), magic:overviewMagic(ch), wealth:overviewWealth(ch),
            projects:overviewProjects(ch,cal,warn), campaign:overviewCampaign(ch,ovShared)
        };
        for (const due of calendarDue()) warn(due.text,due.tab);
        panels.alerts = !warnings.length && ch.sheetSections?.empty !== 'show' ? null : ovCard('alerts',safeHtml`<button class="link-btn" data-on-click="openCalendar()">Calendar</button>`,
            warnings.length ? safeHtml`<ul>${warnings}</ul>` : ovBlank('Nothing needs attention right now.'));
        const visible = layout.order.filter(key => !layout.hidden.includes(key) && panels[key]);
        const html = String(safeHtml`${overviewToolbar(layout)}
            <div class="ov-grid">${visible.length ? visible.map(key => panels[key]) : ovBlank('No populated panels selected. Customise overview to show more.') }</div>`);
        if (ovLastHtml === html && !changed) return;
        root.innerHTML = html;
        ovLastHtml = html;
        if (opened) overviewSettings();
        for (const [id,i] of expanded) {
            const el = document.getElementById(id)?.querySelectorAll('details')[Number(i)];
            if (el) el.open = true;
        }
    } catch (err) {
        ovLastHtml = '';
        console.error('Unable to update the character overview',err);
        root.innerHTML = '<div class="card">The overview could not be loaded. Your editing tabs are still available.</div>';
    }
}
registerActions({ overviewArrange, overviewSettings, overviewJump, openSheetSpellbook });
