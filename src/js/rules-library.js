// Read-only index rebuilt when opened so character and campaign changes are reflected.
import { registerActions } from './actions.js';
import { getCasterProfiles, getSpellsForProfile } from './magic.js';
import { safeHtml } from './state.js';
import { searchList, findSnippetHtml } from './search.js';
import { campaignCatalogue, campaignOptions, campaignRule } from './campaign-rules.js';
import { GENERAL_SKILLS_DATABASE, skillReferences, skillRefNote } from './skills.js';
import { DD_GEAR, DD_ARMOUR, DD_MOUNTS, RC_ARMS, RC_ITEM_RULES, RC_MAGIC_ITEMS } from './items-data.js';
import { CRAFT_RULES, GAZ3, RADIANCE_RULES, RESEARCH_RULES, SCHOOL_COURSES, SECRET_CRAFTS } from './arcana-data.js';
import { DOMINION_RULES } from './dominion.js';
import { FAMILIAR_RULES } from './companions.js';
import { TRAINING_RULES } from './training.js';
import { ENCUMBRANCE_TIERS } from './inventory-rules.js';
import { combatOptionsFor, getAttacksPerRound, UC_RANK_NAMES } from './combat.js';

const rcBook='Rules Cyclopedia', ddBook='Dark Dungeons', sheetSource='Sheet reference';
function ruleBooks(source) {
    const codes=source.match(/\b(?:GAZ\d+|PC\d+|DA\d+|WotI|DotE|AC\d+|DDA\d+)\b/g) || [];
    const books=[rcBook,ddBook,'Mystara Extra Rules Compendium','Tome of the Magic of Mystara','Maganshire Resource Book']
        .filter(b=>source.includes(b));
    if (/house rule/i.test(source)) books.push('House rules');
    return [...new Set([...codes,...books])];
}
const bookPage=(source,page)=>page ? source+', p. '+page : source;
const ruleLine=(label,value)=>value!=null && value!=='' ? label+' · '+value : '';

export function buildRulesLibrary(ch=window.currentCharacter) {
    const rows=[];
    function add(category,id,name,source,summary,lines,personal=false) {
        if (!name) return;
        source=source || sheetSource;
        const books=category==='Campaign'||source==='Character spell'?['Character & campaign']:ruleBooks(source);
        if (!books.length) books.push(source===sheetSource?sheetSource:'Other sources');
        const body=lines.flat().filter(Boolean).join('\n\n');
        rows.push({key:category+'/'+id,category,name,source,books,summary,body,personal});
    }
    const campaign=ch?.roster?.campaign;
    if (campaign && ch.roster.ruleMode!=='personal') {
        const rulings=campaignRule('rulings',ch);
        const lines=campaignOptions.map(([id,label,,choices])=>{
            const value=campaignRule(id,ch);
            return value && ruleLine(label,choices.find(([v])=>v===value)?.[1]);
        }).filter(Boolean);
        if (lines.length || rulings) add('Campaign',campaign,'Campaign rules · '+campaign,'Campaign settings','Active overrides and rulings',[rulings,...lines],true);
    }
    const extra='Mystara Extra Rules Compendium';
    add('Combat','death','Dying and death',extra,'At zero HP or below',[
        'Make the first saving throw against Death at the end of the next round, then at the end of each round until tended with First Aid or healed by magic.']);
    const options=new Map();
    function includeMoves(actor,personal) {
        const cls=actor.characterClass, level=Number(actor.level)||1;
        const attack=getAttacksPerRound(cls,level,actor);
        const {manoeuvres}=combatOptionsFor(actor,cls,level,actor.subClass||'',attack);
        for (const m of manoeuvres) options.set(m.name,{m,personal,cls,level});
    }
    for (const characterClass of ['Fighter','Thief','Mystic','Centaur','Assassin']) {
        includeMoves({characterClass,level:12},false);
    }
    if (ch?.characterClass) includeMoves(ch,true);
    for (const {m,personal,cls,level} of options.values()) {
        add('Combat',m.name,m.name,['Movement','Fighter Option','Fighter Manoeuvre'].includes(m.tag)?rcBook+', Chapter 8':sheetSource,
            m.tag+' · '+(personal?'Current character':'Example')+' · '+cls+' '+level,[m.desc],personal);
    }
    add('Adventuring','load','Encumbrance and movement',rcBook,'Standard movement per turn',ENCUMBRANCE_TIERS.map((x,i)=>
        x.label+' · '+(i?ENCUMBRANCE_TIERS[i-1].max+1:0)+(Number.isFinite(x.max)?'–'+x.max:'+')+' cn · '+x.speed+' ft'));
    add('Adventuring','training','Weapon mastery training',ddBook+', Chapter 11, Table 11-1','Weapon feats',TRAINING_RULES);
    add('Adventuring','familiars','Familiars and homunculi','Tome of the Magic of Mystara Vol. 1, pp. 5–6','Companions',FAMILIAR_RULES);
    add('Adventuring','dominion','Strongholds and dominions',rcBook+', pp. 134–139 / GAZ3, p. 14','Income, population and government',DOMINION_RULES);
    for (const [id,c] of Object.entries(window.ClassesDatabase)) {
        const saves=(c.saves||[]).map(s=>'Level '+s.minLevel+'–'+s.maxLevel+' · '+[s.death,s.wands,s.paralysis,s.breath,s.spells].join(' / '));
        const features=(c.features||[]).map(f=>(f.minLevel?'Level '+f.minLevel+' · ':'')+f.name+'\n'+f.description);
        add('Classes',id,c.name,c.source,c.optionOf?'Option for '+c.optionOf:'Class features',[
            c.hitDie && 'Hit die · d'+c.hitDie,ruleLine('Armour',c.allowedArmor),ruleLine('Weapons',c.allowedWeapons),
            ruleLine('Smash and parry from level',c.smashParryLevel),...features,saves.length && 'Saving throws · Death / Wands / Paralysis / Breath / Spells\n'+saves.join('\n')],!!ch && [ch.characterClass,ch.subClass].includes(id));
    }
    for (const [id,skill] of Object.entries(GENERAL_SKILLS_DATABASE)) {
        const refs=skillReferences(id).map(r=>bookPage(r.title,r.page)+skillRefNote(r));
        add('Skills',id,skill.name,refs.join(' · '),skill.ability,[skill.desc,skill.hasSpec && ruleLine('Specialization',skill.specLabel||'Required')],
            !!ch?.skills?.some(s=>s.skillId===id));
    }
    const spells=window.GlobalSpellsDatabase;
    const sheetSpells=new Map();
    if (ch) for (const profile of getCasterProfiles(ch)) {
        for (const spell of getSpellsForProfile(profile,ch.spellbook,ch.deity)) sheetSpells.set(spell.id,spell);
    }
    function spellEntry(x,custom) {
        const onSheet=sheetSpells.get(x.id);
        const type=String(x.casterType||'Custom').replaceAll('_',' ');
        add('Spells',(custom?'custom/':'')+x.id,x.name,custom?'Character spell':x.source,type+' · Level '+x.level,[
            ruleLine('Range',x.range),ruleLine('Duration',x.duration),ruleLine('Effect',x.effect),x.description,
            custom && x.source,onSheet?.grantNote,
            onSheet && onSheet.level!==x.level && ruleLine('Level on this sheet',onSheet.level)],custom || !!onSheet);
    }
    for (const spell of Object.values(spells)) spellEntry(spell,false);
    for (const spell of ch?.spellbook?.customSpells || []) spellEntry(spell,true);
    for (const [name,d] of Object.entries(window.GlobalDeitiesDatabase)) {
        const granted=(d.extraSpells||[]).map(s=>spells[s.id]?.name).filter(Boolean);
        add('Immortals',name,name,d.source,[d.sphere,d.alignment,d.rank].filter(Boolean).join(' · '),[
            d.titles,d.description,ruleLine('Symbol',d.symbol),ruleLine('Followers',d.followers),ruleLine('Weapons',d.weaponsText),
            d.noClerics && 'No clerics',ruleLine('Clerics',d.clericPowers),ruleLine('Paladins',d.paladinPowers),
            ruleLine('Avengers',d.avengerPowers),ruleLine('Spells',granted.join(', ')),d.spellNote],name===ch?.deity);
    }
    for (const [id,w] of Object.entries(window.GlobalWeaponsDatabase)) {
        const lines=[];
        for (const [side,ranks] of [['Armed',w.armed],['Unarmed',w.unarmed]]) {
            if (!ranks) continue;
            lines.push('Against '+side.toLowerCase()+' opponents\n'+Object.entries(ranks).map(([r,v])=>
                [UC_RANK_NAMES[r]||'Untrained',ruleLine('Hit',v.toHit),v.damage,v.range,v.special].filter(Boolean).join(' · ')).join('\n'));
        }
        add('Weapons',id,w.name,w.source,[w.type,w.cost].filter(Boolean).join(' · '),lines,!!ch?.weaponFeats?.some(f=>f.weaponId===id));
    }
    const carried=new Set((ch?.inventory||[]).map(item=>item.catalogId).filter(Boolean));
    for (const x of [...DD_GEAR,...DD_ARMOUR,...campaignCatalogue(RC_MAGIC_ITEMS,ch),...RC_ARMS.namedArmour,...RC_ARMS.namedWeapons]) {
        const gear=DD_GEAR.includes(x)||DD_ARMOUR.includes(x);
        add(gear?'Equipment':'Magic items',x.id,x.name,bookPage(x.source||rcBook,x.page),x.group||x.base,[
            x.desc,ruleLine('Usable by',x.usableBy),ruleLine('Duration',x.duration),
            ruleLine('Cost',x.costText??(x.cost!=null?x.cost+' gp':'')),x.weight!=null && 'Weight · '+x.weight+' cn',
            ruleLine('Variants',x.variants?.map(v=>v.suffix).join(', '))],carried.has(x.id));
    }
    for (const [id,x] of Object.entries(DD_MOUNTS)) add('Equipment','mount/'+id,x.name,ddBook+', Chapter 8','Mount',[
        x.note,x.cost+' gp · Normal load '+x.normal+' cn']);
    for (const [id,x] of Object.entries(RC_ITEM_RULES)) add('Magic items',id,x.name,bookPage(rcBook,x.page),'General rules',[x.desc]);
    for (const [id,text] of Object.entries(RC_ARMS)) if (typeof text==='string') {
        const title=id.replace(/[A-Z]/g,s=>' '+s.toLowerCase());
        add('Magic items',id,title[0].toUpperCase()+title.slice(1),rcBook,'Magic arms and armour',[text]);
    }
    for (const [kind,items] of [['Armour power',RC_ARMS.armourPowers],['Weapon talent',RC_ARMS.weaponTalents],
        ['Missile talent',RC_ARMS.missileTalents],['Primary sword power',RC_ARMS.swordPowers.primary],
        ['Extraordinary sword power',RC_ARMS.swordPowers.extraordinary]]) {
        for (const x of items) if (typeof x!=='string') add('Item powers',kind+'/'+x.id,x.name,bookPage(rcBook,x.page),kind,[x.desc]);
    }
    add('Arcana','research','Spell and magic item research',GAZ3+', pp. 64–66','Research',RESEARCH_RULES);
    add('Arcana','radiance','The Radiance',GAZ3+', pp. 68, 77–78','Glantri',RADIANCE_RULES);
    add('Arcana','crafts','The Seven Secret Crafts',GAZ3+', pp. 69–76','Glantri',CRAFT_RULES);
    for (const c of SCHOOL_COURSES) add('Arcana',c.id,c.name,GAZ3+', pp. 58–59','Great School of Magic',[c.text]);
    for (const [id,c] of Object.entries(SECRET_CRAFTS)) add('Arcana',id,c.name,bookPage(GAZ3,c.page),c.order,[
        c.summary,...c.notes,...c.abilities.map(a=>'Circle '+a.circle+' · '+a.name+'\n'+a.text)]);
    return rows;
}

export function libraryMatches(entries,query,category,book,pinned,personal) {
    const filtered=entries.filter(r=>(!category||category===r.category) && (!book||r.books.includes(book))
        && (!pinned||pinned.has(r.key)) && (!personal||r.personal));
    const hits=searchList(filtered,r=>r.name,r=>[r.name,r.category,r.summary,r.source,r.books.join(' '),r.body],query);
    const exact=query.trim().toLowerCase();
    return exact ? hits.sort((a,b)=>Number(b.name.toLowerCase()===exact)-Number(a.name.toLowerCase()===exact)) : hits;
}

const pinStorage='mystara-rules-pins';
function rulePins() {
    try {
        const saved=JSON.parse(localStorage.getItem(pinStorage)||'[]');
        return new Set(Array.isArray(saved)?saved:[]);
    } catch { return new Set(); }
}

export function openRulesLibrary() {
    if (document.getElementById('rules-library')) return;
    const rows=buildRulesLibrary();
    const pins=rulePins();
    const dialog=document.createElement('dialog');
    dialog.id='rules-library';
    dialog.setAttribute('aria-labelledby','rules-heading');
    const choices=values=>[...new Set(values)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(v=>safeHtml`<option>${v}</option>`);
    dialog.innerHTML=String(safeHtml`
        <header><h2 id="rules-heading">Rules compendium</h2><button type="button" class="btn btn-sm" id="rules-close">Close</button></header>
        <div class="rules-filters">
            <input autofocus type="search" class="stat-input" id="rules-query" aria-label="Search rules" placeholder="Search names, descriptions or sources">
            <select class="stat-input" id="rules-category" aria-label="Category"><option value="">All categories</option>${choices(rows.map(r=>r.category))}</select>
            <select class="stat-input" id="rules-source" aria-label="Source"><option value="">All sources</option>${choices(rows.flatMap(r=>r.books))}</select>
        </div>
        <div class="rules-tools">
            <label><input id="rules-pins" type="checkbox"> Bookmarks</label>
            ${window.currentCharacter && safeHtml`<label title="Class, manoeuvres, skills, trained weapons, catalogue items, deity, spell lists and custom spells and active campaign rulings"><input type="checkbox" id="rules-personal"> On this sheet</label>`}
            <button type="button" id="rules-reset" class="link-btn">Reset</button>
            <span role="status" id="rules-total"></span>
        </div>
        <div class="rules-content"><nav aria-label="Matching rules" id="rules-results"></nav>
        <article tabindex="0" aria-label="Rule details" id="rules-detail"></article></div>`);
    const el=id=>/** @type {HTMLElement} */ (dialog.querySelector('#rules-'+id));
    const query=el('query'), category=el('category'), source=el('source'), bookmarks=el('pins'), personal=el('personal');
    const list=el('results'), detail=el('detail');
    let matches=[], selected=-1, shown=0;
    function select(i) {
        list.querySelector('[aria-current]')?.removeAttribute('aria-current');
        selected=i;
        const entry=matches[i];
        if (!entry) {
            detail.textContent=bookmarks.checked?'No matching bookmarks. Use the star beside a rule to save it here.':'No matches. Try fewer words or reset the filters.';
            return;
        }
        list.querySelector('[data-index="'+i+'"]').setAttribute('aria-current','true');
        const saved=pins.has(entry.key);
        detail.innerHTML=String(safeHtml`
            <div class="eyebrow">${entry.category}${entry.personal?' · On this sheet':''}</div>
            <header><h3>${entry.name}</h3><button type="button" class="btn btn-sm" id="rules-star" aria-pressed="${String(saved)}">${saved?'★ Saved':'☆ Bookmark'}</button></header>
            <strong>${entry.summary}</strong>
            <div class="rules-credit">${entry.source}</div>
            <div class="rules-body">${entry.body}</div>`);
        detail.scrollTop=0;
        el('star').onclick=()=>{
            if (saved) pins.delete(entry.key); else pins.add(entry.key);
            try { localStorage.setItem(pinStorage,JSON.stringify([...pins])); }
            catch { el('total').textContent='Bookmarks unavailable'; }
            if (bookmarks.checked) refresh();
            else {
                const y=detail.scrollTop;
                select(i);
                detail.scrollTop=y;
                el('star').focus({preventScroll:true});
            }
        };
    }
    function more() {
        list.querySelector('#rules-more')?.remove();
        const limit=Math.min(shown+50,matches.length);
        const batch=[];
        for (;shown<limit;shown++) {
            const r=matches[shown];
            const snippet=findSnippetHtml(r.name,[r.summary,r.source,r.body],query.value);
            batch.push(String(safeHtml`<button type="button" data-index="${shown}"><b>${r.name}</b><small>${r.category} · ${r.summary}</small>`)+snippet+'</button>');
        }
        list.insertAdjacentHTML('beforeend',batch.join(''));
        if (shown<matches.length) {
            list.insertAdjacentHTML('beforeend','<button type="button" id="rules-more">Show more results</button>');
            el('more').onclick=more;
        }
    }
    function refresh() {
        matches=libraryMatches(rows,query.value,category.value,source.value,bookmarks.checked?pins:null,personal?.checked);
        el('total').textContent=matches.length+(matches.length===1?' entry':' entries');
        list.replaceChildren();
        shown=0;
        more();
        list.scrollTop=0;
        select(0);
    }
    list.onclick=e=>{
        const button=/** @type {HTMLElement} */ (e.target).closest('[data-index]');
        if (button) select(Number(button.dataset.index));
    };
    query.oninput=refresh;
    for (const input of [category,source,bookmarks,personal]) if (input) input.onchange=refresh;
    el('reset').onclick=()=>{
        category.value=source.value=query.value='';
        bookmarks.checked=false;
        if (personal) personal.checked=false;
        refresh();
        query.focus();
    };
    el('close').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    document.body.appendChild(dialog);
    refresh();
    dialog.showModal();
}
registerActions({openRulesLibrary});
