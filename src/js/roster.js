import { campaignOptions, campaignSettings, campaignRule, changeCampaign, setRuleCampaigns } from './campaign-rules.js';
import { renderArcana } from './arcana.js';
import { renderSupplies } from './everyday.js';
import { renderSpellbooks } from './magic.js';
// The roster reads saved sheets without normalizing them or changing the active character.
import { renderOverview } from './overview.js';
import { registerActions } from './actions.js';
import { displayKey, distinctValues, registerModalCloser, safeHtml, sheetAlert, sheetConfirm, sheetToast } from './state.js';
import { switchTab, loadRoster, flushRosterEdits, switchRosterCharacter, downloadRosterCharacter, triggerImportJSON } from './app.js';
import { newCharacterId } from './character-rules.js';
import { openHistoryModal } from './chronicle.js';
import { atlasGazAll, gazAllPlaces } from './atlas.js';
import { notesFormModal } from './notes.js';
import { openPartyView, rosterGold, setPartyData } from './party.js';

import { nationalityInfo, nationalityGroups, nationalityOptions, nationalityNames } from './nationalities.js';
import { rosterAreas, rosterAbilities, rosterIndex, rosterConnections, rosterEvidence, rosterEligible } from './roster-index.js';

const rosterStatuses = ['Active','Inactive','Retired','Missing','Dead','Undead','Ascended to Immortality'];
const rosterFacets = { race:'Race', cls:'Class', level:'Level', alignment:'Alignment', status:'Status',
    campaign:'Campaign', parties:'Party', role:'Role', player:'Player', tags:'Tag', nationality:'Nationality', heritage:'Heritage', residence:'Residence',
    originRegion:'Raised in', occupation:'Former occupation', standing:'Family standing',
    allegiance:'Allegiance', patrons:'Patron', memberships:'Membership', faith:'Faith' };
const rosterDefaults = () => ({ scope:'Characters', sort:'Name', search:'', area:'Everywhere', ability:'', threshold:'', scoreMode:'Effective', compare:'At least' });
let rosterFilters = rosterDefaults();
let rosterRows = [], rosterGroups = { parties: [], campaigns: [], views: [] };
let rosterExpanded = '';
let rosterTable = false, rosterBusy = false, rosterSession = 0;
const rosterEl = id => document.getElementById('roster-' + id);
const rosterUnique = values => [...new Set(values.filter(Boolean))].sort((a,b) => String(a).localeCompare(String(b), undefined, { numeric:true }));

function rosterText(value) {
    if (typeof value === 'string') return value.startsWith('data:image/') ? '' : value;
    if (!value || typeof value !== 'object') return '';
    return Object.values(value).map(rosterText).join(' ');
}

export function rosterRecord(row, c, parties) {
    const p = c.roster || {};
    const name = String(row.name || 'Unnamed');
    const tags = rosterUnique(String(p.tags || '').split(',').map(x => x.trim()));
    const groups = parties.filter(g => g.members?.includes(row.id)).map(g => g.name);
    const race = p.race || c.race || c.bio?.race || (['Elf','Dwarf','Halfling'].includes(row.class) ? row.class : '');
    const profile = { ...p, nationality:nationalityInfo(p.nationality).name, race, status:p.status || 'Active', role:p.role || 'PC' };
    const { portrait, heraldry, ...bio } = c.bio || {};
    const index = rosterIndex(c);
    const { links, ...fields } = profile;
    const basicText = rosterText([name, row.class, fields, groups, bio, c.alignment, c.campaignNotes, c.notes]).toLowerCase();
    const searchText = basicText + ' ' + Object.values(index.areas).flat().join(' ').toLowerCase();
    return { ...profile, profile, ...index, contactNames:index.areas.Relationships, basicText, name, tags, parties:groups, searchText, id:row.id, cls:row.class || '—',
        level:String(row.level ?? ''), alignment:c.alignment || '', modified:row.modified || 0,
        hp:[c.hitPoints?.current ?? '—', c.hitPoints?.maximum ?? '—'].join('/'), ac:c.armorClass ?? '—',
        xp:Number(c.experiencePoints) || 0, wealth:rosterGold(c),
        portrait:/^data:image\/(png|jpeg|webp|gif);base64,/i.test(portrait) ? portrait : '' };
}

export function filterRoster(rows, f) {
    const terms = String(f.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(r => {
        if (f.scope === 'Archive' ? !r.archived : r.archived || !!r.template !== (f.scope === 'Templates')) return false;
        if (f.scope === 'Favourites' && !r.favourite) return false;
        if (!rosterEligible(r,f,terms)) return false;
        return Object.keys(rosterFacets).every(k => {
            if (!f[k]) return true;
            if (k === 'nationality') return nationalityNames(r.nationality).includes(nationalityInfo(f[k]).name);
            return Array.isArray(r[k]) ? r[k].includes(f[k]) : r[k] === f[k];
        });
    }).sort((a,b) => {
        const key = { Wealth:'wealth', XP:'xp', Level:'level', 'Last modified':'modified' }[f.sort];
        return (key && Number(b[key]) - Number(a[key])) || a.name.localeCompare(b.name);
    });
}

export function rosterCopy(source, name, template, id) {
    const copy = JSON.parse(JSON.stringify(source));
    copy.id = id;
    copy.name = name;
    copy.roster = { ...copy.roster, template, archived:false, favourite:false };
    delete copy.roster.links;
    return copy;
}

export function closeRoster() {
    if (rosterBusy) return;
    rosterSession++;
    rosterEl('modal').style.display = 'none';
    rosterEl('body').replaceChildren();
    rosterExpanded = '';
    rosterRows = [];
    document.getElementById('roster-btn')?.focus();
    renderOverview(true);
}
registerModalCloser('roster-modal', closeRoster);

export async function openRoster() {
    const session = ++rosterSession;
    rosterEl('modal').style.display = 'flex';
    rosterEl('body').textContent = 'Reading character sheets…';
    try {
        if (!await flushRosterEdits()) throw new Error('Save your current sheet before switching characters.');
        const [rows, data] = await Promise.all([window.api.getCharactersList(true), window.api.getParties()]);
        const groups = { campaigns:[], views:[], ...data };
        const records = await Promise.all(rows.map(async row => {
            try {
                const c = row.id === currentFileName && currentCharacter ? currentCharacter :
                    row.details || await window.api.loadCharacterData(row.id);
                return rosterRecord(row, c, groups.parties);
            } catch { return null; }
        }));
        if (session !== rosterSession) return;
        rosterGroups = groups;
        if (!data.readError) setRuleCampaigns(groups);
        rosterExpanded = '';
        rosterRows = records.filter(Boolean);
        rosterConnections(rosterRows);
        renderRoster();
        rosterEl('search').focus();
        if (rosterRows.length !== rows.length) sheetToast('Some character files could not be read. Check File → Backups.');
    } catch (err) {
        if (session === rosterSession) rosterEl('body').textContent = 'Could not read the roster. ' + err.message;
    }
}

function rosterSelect(key, label, values, all = true) {
    const selected = key === 'nationality' ? nationalityInfo(rosterFilters[key]).name : rosterFilters[key];
    if (all && selected && !values.includes(selected)) values = [selected, ...values];
    return safeHtml`<label class="arc-field"><span class="eyebrow">${label}</span>
        <select class="stat-input arc-input" data-on-change="rosterSet(${key}, this.value)">
            ${all ? safeHtml`<option value="">All</option>` : ''}
            ${values.map(v => safeHtml`<option value="${v}" ${selected === v ? 'selected' : ''}>${v}</option>`)}
        </select></label>`;
}
function rosterBtn(label, action, i = -1, primary = false) {
    return safeHtml`<button type="button" class="btn btn-sm ${primary ? 'btn-primary' : ''}" data-on-click="rosterAction(${action}, ${i})">${label}</button>`;
}
function renderRoster() {
    const f = rosterFilters;
    const active = [...Object.keys(rosterFacets),'ability'].filter(k => f[k]).length;
    rosterEl('body').innerHTML = String(safeHtml`
        <div class="rr-line rr-find">
            <label class="arc-field"><span class="eyebrow">Search${f.area !== 'Everywhere' && f.area ? ' · ' + f.area : ''}</span>
                <input id="roster-search" class="stat-input arc-input" type="search" placeholder="Name, item, spell, place…" value="${f.search}" data-on-input="rosterSet('search', this.value)"></label>
            ${rosterSelect('scope','Collection',['Characters','Favourites','Templates','Archive'],false)}
            ${rosterBtn('Reset','reset')}
        </div>
        <div class="rr-line rr-tools">
            ${rosterBtn('+ New character','new',-1,true)}
            <details id="rr-manage">
                <summary class="btn btn-sm">Manage ▾</summary>
                <div class="rr-menu">
                    ${rosterBtn('Import JSON','import')} ${rosterBtn('Campaign rules','rules')}
                    ${rosterBtn('Campaign notes','campaign')} ${rosterBtn('Parties & treasury','party')}
                </div>
            </details>
            <span class="rr-space"></span>${rosterBtn(rosterTable ? 'Card view' : 'Table view','layout')}
        </div>
        ${f.area && f.area !== 'Everywhere' ? safeHtml`<p class="sub-caption">Leave search blank to show everyone with entries here. ${f.area === 'Spellbook' ? 'Includes recorded and custom spells. Use Prepared spells for prayers.' : f.area.includes('research') ? 'Paused and finished projects are excluded.' : ''}</p>` : ''}
        <details class="arc-rules" id="rr-filters" ${rosterEl('body').querySelector('#rr-filters')?.open ? 'open' : ''}>
            <summary>Filters${active ? ' (' + active + ')' : ''} &amp; saved searches${f.sort && f.sort !== 'Name' ? ' · Sorted by ' + f.sort : ''}</summary>
            <div class="rr-grid">
                ${rosterSelect('area','Look in',rosterAreas,false)}
                ${rosterSelect('sort','Sort by',['Name','Level','XP','Wealth','Last modified'],false)}
            </div>
            <div class="rr-grid rr-score">
                ${rosterSelect('ability','Ability',rosterAbilities)}
                ${f.ability ? safeHtml`
                    ${rosterSelect('scoreMode','Score',['Effective','Base'],false)}
                    ${rosterSelect('compare','Comparison',['At least','Exactly','At most'],false)}
                    <label class="arc-field"><span class="eyebrow">Value</span><input class="stat-input arc-input" type="number" min="0" step="1" placeholder="Any" value="${f.threshold}" data-on-input="rosterSet('threshold', this.value)"></label>`
                    : safeHtml`<small>Choose an ability to filter by base or effective score.</small>`}
            </div>
            <div class="rr-grid">${Object.entries(rosterFacets).map(([k,label]) =>
                rosterSelect(k,label,rosterUnique(rosterRows.flatMap(r => k === 'nationality' ? nationalityNames(r.nationality) : r[k]))))}</div>
            <div class="rr-line">${rosterBtn('Save search','saveView')}
            ${rosterGroups.views.map((v,i) => safeHtml`<span>${rosterBtn(v.name,'view',i)}<button class="icon-btn" aria-label="Remove ${v.name}" data-on-click="rosterAction('removeView', ${i})">×</button></span>`)}</div>
        </details>
        <div id="roster-results"></div>`);
    renderRosterResults();
}
export function rosterSet(k,value) {
    rosterFilters[k] = value;
    if (k === 'search' || k === 'threshold') renderRosterResults();
    else renderRoster();
}
function rosterFace(r,i) {
    return safeHtml`<div class="rr-line rr-face">
        ${r.portrait ? safeHtml`<img loading="lazy" alt="" src="${r.portrait}">` : safeHtml`<span class="rr-initial">${r.name[0]}</span>`}
        <div><strong>${r.name}</strong>
        <small>${distinctValues([r.title || r.noble, r.nickname, r.template ? 'Template' : r.status, r.role, r.player],[r.name]).join(' · ')}</small></div>
        <div class="rr-face-actions">
        <button class="icon-btn rr-star" aria-label="Favourite ${r.name}" aria-pressed="${!!r.favourite ? 'true' : 'false'}" data-on-click="rosterAction('star', ${i})">${r.favourite ? '★' : '☆'}</button>
        ${!rosterTable && !r.archived && !r.template ? rosterBtn('Open','open',i,true) : ''}
        </div>
    </div>`;
}
function rosterControls(r,i) {
    return safeHtml`<div class="rr-line">
        ${r.archived ? rosterBtn('Restore','archive',i,true) : r.template ? rosterBtn('Use template','copy',i,true) : rosterTable ? rosterBtn('Open','open',i,true) : ''}
        ${rosterBtn('Profile','edit',i)}
        <button class="btn btn-sm" aria-expanded="${rosterExpanded === r.id ? 'true' : 'false'}" data-on-click="rosterAction('more', ${i})">${rosterExpanded === r.id ? 'Less' : 'More'}</button>
        ${rosterExpanded === r.id ? safeHtml`<div class="rr-line rr-more">
        ${!r.template ? rosterBtn('Link character','link',i) : ''}
        ${r.connections.map((link,j) => safeHtml`<div class="rr-line rr-link">
            ${link.target && !rosterRows.find(x => x.id === link.target)?.archived ? rosterBtn(link.text,'open',rosterRows.findIndex(x => x.id === link.target)) : link.text}
            ${link.index >= 0 ? safeHtml`<button class="btn btn-sm" data-on-click="rosterAction('link', ${i}, ${j})">Edit link</button>` : ''}
        </div>`)}
        ${!r.template && !r.archived ? [rosterBtn('Duplicate','copy',i),rosterBtn('Save template','template',i),rosterBtn('Snapshots & history','history',i)] : ''}
        ${rosterBtn('Export JSON','export',i)}
        ${!r.archived ? rosterBtn('Archive','archive',i) : ''}
        </div>` : ''}</div>`;
}
function renderRosterResults() {
    const rows = filterRoster(rosterRows,rosterFilters);
    const indices = new Map(rosterRows.map((r,i) => [r,i]));
    const records = rows.map(r => {
        const i = indices.get(r);
        const identity = distinctValues([displayKey(r.race) === displayKey(r.cls) ? '' : r.race, r.cls + ' ' + r.level, r.alignment]).join(' · ');
        const where = distinctValues([r.nationality, r.campaign, ...r.parties, r.location]).join(' · ');
        const info = safeHtml`${where}<small>${r.tags.join(' · ')}</small>
            ${rosterEvidence(r,rosterFilters).map(line => safeHtml`<small class="rr-match">${line}</small>`)}`;
        const money = r.wealth.toLocaleString('en-US') + ' gp';
        const xp = r.xp.toLocaleString('en-US');
        const current = r.id === currentFileName ? 'rr-current' : '';
        if (rosterTable) return safeHtml`<tr class="${current}"><td>${rosterFace(r,i)}</td><td>${identity}</td>
            <td>${r.hp}</td><td>${r.ac}</td><td>${xp}</td><td>${money}</td><td>${info}</td><td>${rosterControls(r,i)}</td></tr>`;
        return safeHtml`<article class="rr-entry ${current}">${rosterFace(r,i)}
            <div>${identity}</div>
            <div class="rr-stats"><span>HP <b>${r.hp}</b></span><span>AC <b>${r.ac}</b></span><span>${xp} XP</span><span>${money}</span></div>
            <div class="rr-place">${info}</div>${rosterControls(r,i)}</article>`;
    });
    rosterEl('results').innerHTML = String(safeHtml`
        <div class="rr-line rr-count"><span class="eyebrow">${rows.length} shown · ${rosterRows.length} total</span></div>
        ${!rows.length ? safeHtml`<p class="ledger-note">${rosterFilters.scope === 'Templates' ? 'On a character, choose More → Save template to keep a reusable copy.' : 'No matching characters. Adjust the filters or choose Reset.'}</p>` :
        rosterTable ? safeHtml`<div class="rr-scroll"><table class="party-table"><thead><tr>${['Character','Race & class','HP','AC','XP','Wealth','Campaign & location','Actions'].map(h => safeHtml`<th>${h}</th>`)}</tr></thead><tbody>${records}</tbody></table></div>` :
        safeHtml`<div class="rr-cards">${records}</div>`}
        <small>Wealth includes coins in purses, vaults, bags and mounts.</small>`);
}

export function rosterWorldFields(r) {
    const prior = key => rosterUnique(rosterRows.map(row => row[key]));
    const places = rosterUnique([...gazAllPlaces().map(entry => entry.p.name), ...prior('residence'), ...prior('birthplace')]);
    const realms = rosterUnique([...prior('allegiance'), ...nationalityGroups.map(([realm]) => realm),
        ...nationalityGroups.flatMap(([, ,locals = []]) => locals.map(([,place]) => place))]);
    const cultures = rosterUnique([...prior('heritage'), ...nationalityOptions.flatMap(group => group.choices.map(o => o.value)),
        'Flaemish','Callarii','Traladaran','Thyatian','Alasiyan','Makai']);
    const fields = [
        { key:'nationality',label:'Nationality',type:'grouped',groups:nationalityOptions },
        { key:'heritage',label:'Culture or heritage (optional)',list:cultures,placeholder:'e.g. Traladaran' },
        { key:'birthplace',label:'Birthplace',list:places },
        { key:'residence',label:'Current residence',list:places },
        { key:'allegiance',label:'Political allegiance',list:realms,wide:true,placeholder:'Realm, principality or ruler' },
        { key:'faith',label:'Religion or church',list:prior('faith') },
        { key:'patron',label:'Patron Immortal',list:rosterUnique(Object.keys(GlobalDeitiesDatabase || {})),
            placeholder:r.patrons[0] || 'Choose or type', hint:'Additional patron for the roster. Class rules use the sheet’s deity.' },
        { key:'memberships',label:'Faction memberships',wide:true,max:1000,placeholder:'Separate names with commas. Ranked factions are included automatically.' },
        { key:'estates',label:'Additional titles, dominions & strongholds',wide:true,type:'textarea',rows:2 },
        { key:'relations',label:'Important relationships',wide:true,type:'textarea',rows:2,placeholder:'Use More → Link character for another saved sheet.' }
    ];
    return fields;
}

// Keep a single form while moving between pages, so a change of page never submits an edit.
export function profileForm(name,groups,values,start,extraHtml='') {
    const fields=groups.flatMap(g=>g.fields);
    const pending=notesFormModal({title:'Character profile · '+name,fields,values,extraHtml,okText:'Save profile'});
    const form=document.querySelector('#notes-form-modal .notes-form-card');
    const grid=form.querySelector('.notes-form-fields');
    const nav=document.createElement('div');
    nav.className='arc-actions profile-pages';
    nav.setAttribute('role','group');
    nav.setAttribute('aria-label','Profile sections');
    grid.before(nav);
    function activate(index) {
        groups.forEach((g,i)=>{
            nav.children[i].setAttribute('aria-pressed',String(index===i));
            for (const field of g.fields) document.getElementById('nf-'+field.key).closest('label').hidden=index!==i;
        });
        form.scrollTop=0;
    }
    groups.forEach(({name},i)=>{
        const btn=document.createElement('button');
        btn.type='button';
        btn.className='btn btn-sm';
        btn.textContent=name;
        btn.onclick=()=>activate(i);
        nav.appendChild(btn);
    });
    activate(Math.max(0,groups.findIndex(g=>g.name===start)));
    form.querySelector('label:not([hidden]) :is(input,select,textarea)')?.focus({preventScroll:true});
    return pending;
}

async function rosterLink(r,index) {
    const links = Array.isArray(r.profile.links) ? [...r.profile.links] : [];
    const old = links[index];
    const choices = rosterRows.filter(row => row !== r && !row.template && (!row.archived || row.id === old?.file))
        .sort((a,b) => a.name.localeCompare(b.name));
    if (!choices.length && !old) {
        await sheetAlert('Add another character or restore one from the archive to create a link.');
        return;
    }
    const options = choices.map(x => ({ value:x.id, label:[x.name,x.cls + ' ' + x.level,x.campaign,x.player].filter(Boolean).join(' · ') }));
    if (old && !choices.some(x => x.id === old.file)) options.unshift({ value:old.file,label:old.name + ' (missing)' });
    const res = await notesFormModal({ title:'Relationship · ' + r.name, values:old || {}, canDelete:!!old,
        fields:[{ key:'file',label:'Character',type:'select',wide:true,options },
            { key:'role',label:'Their relationship to ' + r.name,wide:true,max:120,
                list:['Ally','Apprentice','Friend','Liege','Mentor','Parent','Rival','Sibling','Spouse','Vassal'],
                hint:'The other character will show who recorded this link. Edit it here.' }] });
    if (!res) return;
    if (res === '__delete__') {
        if (!await sheetConfirm('Remove this relationship from the roster?', 'Remove link')) return;
        links.splice(index,1);
    } else {
        if (!res.role) { await sheetAlert('Enter a relationship to save the link.'); return; }
        const name = choices.find(x => x.id === res.file)?.name || old?.name;
        links[old ? index : links.length] = { file:res.file, role:res.role, name };
    }
    return { links };
}

export function rosterProfileFields() {
    return [
        { key:'title', label:'Title' }, { key:'nickname', label:'Nickname' },
        { key:'race', label:'Race', list:rosterUnique(rosterRows.map(x => x.race)) },
        { key:'status', label:'Status or custom status', list:rosterUnique([...rosterStatuses, ...rosterRows.map(x => x.status)]) },
        { key:'role', label:'Role', type:'select', options:['PC','NPC'].map(value => ({ value,label:value })) },
        { key:'player', label:'Player', list:rosterUnique(rosterRows.map(x => x.player)) },
        { key:'campaign', label:'Campaign', list:rosterCampaigns(), placeholder:'Choose or type a name' },
        { key:'ruleMode',label:'Campaign rules',type:'select',options:[
            {value:'',label:'Follow campaign settings'},{value:'personal',label:'Use personal settings only'}] },
        { key:'location', label:'Current location' },
        { key:'tags', label:'Tags, separated by commas', wide:true, max:1000 },
        { key:'notes', label:'Roster notes', type:'textarea', wide:true }
    ];
}
async function rosterProfile(r) {
    await atlasGazAll();
    const result=await profileForm(r.name,[
        {name:'Roster',fields:rosterProfileFields()},
        {name:'Mystara',fields:rosterWorldFields(r)}
    ],r.profile,'Roster',String(safeHtml`<div class="ledger-note">
        ${r.sheetFacts.length ? r.sheetFacts.join(' · ') : 'Open the sheet for biography and background.'}
        ${r.connections.map(l=>safeHtml`<div>${l.text}</div>`)}</div>`));
    if (!result) return null;
    // Editing a roster page must not rewrite untouched fields on another page.
    const patch=Object.fromEntries(Object.entries(result).filter(([key,value])=>
        value !== String(r.profile[key] ?? '').replace(/\r\n?/g,'\n').trim()));
    return Object.keys(patch).length ? patch : null;
}
function rosterCampaigns() {
    return rosterUnique([...rosterRows.map(r => r.campaign), ...rosterGroups.campaigns.map(c => c.name)]);
}
async function saveRosterGroups(key, items) {
    const data = await window.api.getParties();
    if (data.readError) throw new Error('Cannot update campaign data because parties.json could not be read.');
    if (JSON.stringify(data[key] || []) !== JSON.stringify(rosterGroups[key])) throw new Error('The list changed. Reopen the roster to refresh it.');
    data[key] = items;
    await window.api.saveParties(data);
    setPartyData(data);
    rosterGroups[key] = items;
    renderRoster();
}
export function refreshRuleDisplays() {
    if (!currentCharacter) return;
    renderSupplies();
    renderSpellbooks();
    renderArcana();
    renderOverview(true);
}

export async function showCampaignRules() {
    const ch = currentCharacter;
    if (!ch?.roster?.campaign) return;
    const personal = ch.roster.ruleMode==='personal';
    const summary = campaignOptions.map(([key,label,base,choices])=>{
        const rule = campaignRule(key,ch);
        const display = choices.find(([v])=>v===rule)?.[1] || base;
        return safeHtml`<div class="gear-line"><strong>${label}</strong><span>${display}</span></div>`;
    });
    const rulings = campaignRule('rulings',ch);
    const result = await notesFormModal({title:ch.roster.campaign+' · Rules',fields:[],okText:'Open roster settings',
        extraHtml:String(safeHtml`<p class="ledger-note">${personal?'This character uses personal settings. Change this in Profile.':'Character settings apply wherever the campaign defers to them.'}</p>
        ${summary}${rulings && safeHtml`<p class="arc-desk-note">${rulings}</p>`}`)});
    if (result) {
        await openRoster();
        if (rosterRows.some(r=>r.id===currentFileName)) await rosterAction('currentRules',-1);
    }
}
async function rosterRules(current=false) {
    const list = rosterGroups.campaigns;
    const selected = currentCharacter?.roster?.campaign || '';
    const choice = current ? {name:selected} : await notesFormModal({title:'Campaign rules',okText:'Edit rules',
        fields:[{key:'name',label:'Campaign',wide:true,list:rosterCampaigns(),default:rosterFilters.campaign || selected,
            hint:'Choose or type a campaign name. Assign characters using Profile.'},
            {key:'copy',label:'Start with',wide:true,type:'select',options:[
                {value:'',label:'Current settings'},...list.filter(c=>c.rules).map(c=>({value:c.name,label:'Copy from '+c.name})),
                {value:'__defaults__',label:'Reset to sheet defaults'}]}]});
    if (!choice?.name) return;
    const name=choice.name;
    const source=choice.copy==='__defaults__'?null:list.find(c=>c.name===(choice.copy || name));
    const values=campaignSettings(source?.rules);
    const members=rosterRows.filter(r=>r.campaign===name && r.ruleMode!=='personal');
    const fields=campaignOptions.map(([key,label,base,choices])=>({key,label,type:'select',options:[
        {value:'',label:'Default · '+base},...choices.map(([value,label])=>({value,label}))]}));
    const res=await notesFormModal({title:name+' · Campaign rules',values,okText:'Save rules',
        fields:[...fields,{key:'rulings',label:'Additional house rules and DM rulings (reference only)',type:'textarea',wide:true,rows:4}],
        extraHtml:String(safeHtml`<p class="ledger-note">${members.length} characters follow these rules. ${members.map(r=>r.name).join(', ')}</p>
        <p class="ledger-note">Healing requires natural healing to be enabled on the sheet. Calendar changes apply going forward. Forge defaults affect new designs. Catalogue filters leave owned items untouched. Resetting clears the shared rulings too.</p>`)});
    if (!res) return;
    const updated=changeCampaign(list,name,{rules:res});
    if (JSON.stringify(updated)===JSON.stringify(list)) return;
    await saveRosterGroups('campaigns',updated);
    refreshRuleDisplays();
    sheetToast('Saved campaign rules for '+name+'.');
}

async function rosterCampaignNotes() {
    const choice = await notesFormModal({ title:'Campaign notes', okText:'Open notes',
        fields:[{ key:'name',label:'Campaign',wide:true,list:rosterCampaigns(),default:rosterFilters.campaign || currentCharacter?.roster?.campaign || '',
            hint:'Choose a campaign or enter a new name. Assign characters through Profile.' }] });
    if (!choice?.name) return;
    const name = choice.name;
    const list = rosterGroups.campaigns;
    const existing = list.find(c => c.name === name);
    const res = await notesFormModal({ title:name, values:existing || {},
        fields:[{ key:'notes',type:'textarea',rows:10,wide:true,label:'Shared campaign notes' }] });
    if (res) await saveRosterGroups('campaigns',changeCampaign(list,name,{notes:res.notes}));
}
async function rosterView(action,i) {
    const views = rosterGroups.views;
    if (action === 'view') {
        rosterFilters = { ...rosterDefaults(), ...views[i].filters };
        document.getElementById('rr-filters')?.removeAttribute('open');
        return renderRoster();
    }
    if (action === 'removeView') {
        if (await sheetConfirm('Remove saved search “' + views[i].name + '”?','Remove'))
            await saveRosterGroups('views',views.filter((_,j) => i !== j));
        return;
    }
    const res = await notesFormModal({ title:'Save search',fields:[{ key:'name',label:'Search name',wide:true }] });
    if (!res?.name) return;
    if (views.some(v => v.name === res.name) && !await sheetConfirm('Replace the saved search “' + res.name + '”?','Replace')) return;
    await saveRosterGroups('views',[...views.filter(v => v.name !== res.name),{ name:res.name,filters:{ ...rosterFilters } }]);
}
async function rosterDuplicate(r, template) {
    const res = await notesFormModal({ title:template ? 'Save template' : r.template ? 'Use template' : 'Duplicate character',
        fields:[{ key:'name',label:template ? 'Template name' : 'New character name',wide:true,
            default:r.name + (template ? ' template' : ' copy'),
            hint:'Copies the entire sheet, including inventory and notes. Party membership, character links and restore points stay with the source.' }] });
    if (!res?.name) return;
    const source = await window.api.loadCharacterData(r.id);
    const copy = rosterCopy(source,res.name,template,newCharacterId());
    const saved = await window.api.saveCharacter({ data:copy });
    await loadRoster();
    rosterFilters = { ...rosterDefaults(), scope:template ? 'Templates' : 'Characters' };
    if (!template && await switchRosterCharacter(saved.filename)) return 'close';
    await openRoster();
}
async function rosterRun(action,i,j) {
    const r = rosterRows[i];
    switch (action) {
        case 'more': rosterExpanded = rosterExpanded === r.id ? '' : r.id; renderRosterResults(); return;
        case 'layout': rosterTable = !rosterTable; renderRoster(); return;
        case 'reset': rosterFilters = rosterDefaults(); renderRoster(); return;
        case 'new': case 'import': case 'party': return action;
        case 'rules': case 'currentRules': await rosterRules(action==='currentRules'); return;
        case 'campaign': await rosterCampaignNotes(); return;
        case 'view': case 'removeView': case 'saveView': await rosterView(action,i); return;
        case 'open': case 'history':
            if (!r.archived && !r.template && (currentFileName === r.id || await switchRosterCharacter(r.id)))
                return action === 'history' ? 'history' : 'close';
            return;
        case 'export': downloadRosterCharacter(await window.api.loadCharacterData(r.id)); return;
        case 'copy': case 'template': return rosterDuplicate(r,action === 'template');
        case 'link': case 'edit': case 'archive': case 'star': {
            if (action === 'archive' && !r.archived && r.parties.length &&
                !await sheetConfirm('Archiving hides this character from quick switching. Existing party memberships and treasure shares stay active. Change them under Parties & treasury if needed.','Archive')) return;
            if (action === 'edit' && currentCharacter && r.id === currentFileName) {
                const {editBackground}=await import('./background.js');
                if (await editBackground('Roster')) {
                    const scroll=rosterEl('body').scrollTop;
                    await openRoster();
                    rosterEl('body').scrollTop=scroll;
                }
                return;
            }
            const patch =
                action === 'link' ? await rosterLink(r,r.connections[j]?.index) :
                action === 'edit' ? await rosterProfile(r) :
                action === 'star' ? { favourite:!r.favourite } : { archived:!r.archived };
            if (!patch) return;
            if (!await flushRosterEdits()) throw new Error('Could not save the current sheet.');
            const profile = await window.api.updateRosterProfile(r.id,patch);
            if (currentFileName === r.id && currentCharacter) {
                currentCharacter.roster = profile;
                if (action==='edit') refreshRuleDisplays();
            }
            const scroll = rosterEl('body').scrollTop;
            await loadRoster();
            await openRoster();
            rosterEl('body').scrollTop = scroll;
            if (action === 'archive') sheetToast(r.archived ? 'Restored ' + r.name : r.name + ' moved to Archive.');
            return;
        }
    }
}
export async function rosterAction(action,i,j = -1) {
    document.getElementById('rr-manage')?.removeAttribute('open');
    if (rosterBusy) return;
    rosterBusy = true;
    let next;
    try { next = await rosterRun(action,i,j); }
    catch (err) { await sheetAlert('Roster action failed. ' + err.message); }
    finally { rosterBusy = false; }
    if (!next) return;
    closeRoster();
    if (next === 'new') document.getElementById('new-char-btn').click();
    if (next === 'import') triggerImportJSON();
    if (next === 'party') await openPartyView();
    if (next === 'history') await openHistoryModal();
}
async function campaignTool(action) {
    document.getElementById('campaign-menu')?.hidePopover();
    if (action === 'party') return openPartyView();
    if (action === 'map') return currentCharacter ? switchTab('tab-map') : openRoster();
    const previousFilter=rosterFilters.campaign;
    await openRoster();
    if (!rosterEl('search')) return;
    const session=rosterSession;
    try {
        rosterFilters.campaign=currentCharacter?.roster?.campaign || '';
        await rosterAction(action,-1);
    } finally {
        rosterFilters.campaign=previousFilter;
        if (rosterSession===session) {
            closeRoster();
            document.getElementById('campaign-btn')?.focus({preventScroll:true});
        }
    }
}
registerActions({ campaignTool, showCampaignRules, openRoster, closeRoster, rosterSet, rosterAction });
