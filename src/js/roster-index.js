import { journalDetails, journalChoices, contactConnections } from './journal-links.js';
import { backgroundFacts, backgroundEntries } from './background.js';
// Build search records once per roster opening. Search never loads a sheet into the editor.
import { nationalityInfo } from './nationalities.js';
import { ABILITY_KEYS } from './character-rules.js';
import { invQty } from './inventory-rules.js';
import { getEffectiveScore } from './paperdoll.js';
import { titleName } from './dominion.js';
import { RESEARCH_KINDS } from './arcana-rules.js';

export const rosterAreas = ['Everywhere','Mystara','Background','Relationships','Journal','Items','Equipped','Artifacts',
    'Spellbook','Prepared spells','Skills','Active research','Item research'];
export const rosterAbilities = ABILITY_KEYS.map(k => k[0].toUpperCase() + k.slice(1));
const rrList = value => Array.isArray(value) ? value.filter(Boolean) : [];
const rrNames = values => [...new Set(values.filter(Boolean).map(v => String(v).trim()).filter(Boolean))];
const rrParts = text => String(text || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);

export function rosterIndex(c) {
    const p = c.roster || {}, dm = c.dominion || {}, nob = dm.nobility || {};
    const holdings = rrList(c.holdings);
    const memberships = rrNames([...rrParts(p.memberships), ...rrList(c.campaignNotes?.factions).filter(f => f.rank).map(f => f.name)]);
    const patrons = rrNames([c.deity, c.bio?.deity, p.patron]);
    const nation = nationalityInfo(p.nationality);
    const world = {
        'Homeland': c.bio?.homeland, 'Birthplace': p.birthplace, 'Nationality': rrNames([nation.name,nation.main,nation.place,nation.realm]).join(' · '),
        'Heritage':p.heritage,
        'Residence': p.residence, 'Faith': p.faith, 'Patron': patrons.join(', '),
        'Allegiance': p.allegiance, 'Liege': nob.liege, 'Memberships': memberships.join(', '),
        'Title': nob.title ? [titleName(nob), nob.of].filter(Boolean).join(' of ') : '',
        'Other title': p.title, 'Dominion': dm.name, 'Stronghold': dm.stronghold,
        'Holdings': holdings.map(h => [h.name,h.location].filter(Boolean).join(' in ')).filter(Boolean).join(', '),
        'Other estates': p.estates
    };
    const sheetFacts = rrNames([world.Homeland,c.deity,c.bio?.deity,world.Liege,world.Title,world['Other title'],
        world.Dominion,world.Stronghold,world.Holdings,...rrList(c.campaignNotes?.factions).filter(f => f.rank).map(f => f.name + ' (' + f.rank + ')')]);
    const facts = Object.entries(world).filter(([,v]) => v).map(([label,v]) => label + ' · ' + v);
    const background=backgroundFacts(c).map(([label,value])=>label+' · '+value);
    const people=rrList(c.campaignNotes?.npcs);
    const choices=journalChoices(c);
    const journal=rrList(c.campaignNotes?.journalEntries).map(e=>[e.session && 'Session '+e.session,e.title,e.date,
        journalDetails(e,choices),e.content||e.text].filter(Boolean).join(' · '));
    const relations = rrNames([p.relations,c.bio?.background?.mentor,c.bio?.background?.rival, ...people.map(n => [n.name,n.role,n.bond,n.faction,n.owe && 'You owe '+n.owe,n.owed && 'They owe '+n.owed,...contactConnections(n,people)].filter(Boolean).join(' · '))]);
    const equipped = Object.values(c.paperdoll || {}).filter(Boolean);
    const gear = [...equipped,...rrList(c.inventory).filter(it => invQty(it) > 0),...rrList(c.bagsOfHolding)];
    const book = c.spellbook || {};
    const custom = rrList(book.customSpells);
    const spellName = id => custom.find(s => s.id === id)?.name || GlobalSpellsDatabase?.[id]?.name || id;
    const known = rrNames([...rrList(book.knownSpellIds).map(spellName), ...custom.map(s => s.name)]);
    const prepared = Object.keys(book.preparedSpells || {}).filter(id => Number(book.preparedSpells[id]) > 0).map(spellName);
    const research = rrList(c.arcana?.research ?? c.research).filter(pr => pr.status === 'active' && !pr.paused);
    const describe = pr => [RESEARCH_KINDS[pr.kind] || pr.kind, pr.name || pr.forge?.item?.name].filter(Boolean).join(' · ');
    const areas = {
        Mystara:[...facts,...background], Background:backgroundEntries(c).map(([label,value])=>label+' · '+value), Relationships:relations, Journal:journal, Items:rrNames(gear.map(it => it.name)),
        Equipped:rrNames(equipped.map(it => it.name)),
        Artifacts:rrNames(gear.filter(it => it.artifact).map(it => it.name || it.artifact.name || 'Unnamed artifact')),
        Spellbook:known, 'Prepared spells':rrNames(prepared),
        Skills:rrNames(rrList(c.skills).map(s => [s.name,s.subType].filter(Boolean).join(' · '))),
        'Active research':rrNames(research.map(describe)),
        'Item research':rrNames(research.filter(pr => ['item','weapon','armour'].includes(pr.kind)).map(describe))
    };
    // Some legacy artifact helpers initialise IDs. Keep that work off the actual sheet.
    const scores = {}, baseScores = {};
    if (c.abilities) {
        const snapshot = JSON.parse(JSON.stringify({ characterClass:c.characterClass, abilities:c.abilities, calendar:c.calendar,
            inventory:c.inventory, paperdoll:c.paperdoll, extraSlots:c.extraSlots, gearSets:c.gearSets, packs:c.packs, holdings:c.holdings, mounts:c.mounts, bagsOfHolding:c.bagsOfHolding,
            sheetEffects:c.sheetEffects, artifactEffects:c.artifactEffects }));
        for (const key of ABILITY_KEYS) {
            const base = Number(c.abilities[key]?.score ?? c.abilities[key]);
            if (!Number.isFinite(base)) continue;
            snapshot.abilities[key] = { score:base };
            baseScores[key] = base;
            scores[key] = Math.max(0,getEffectiveScore(snapshot,key) - (key === 'constitution' ? Number(c.conDrain || 0) : 0));
        }
    }
    return { areas, sheetFacts, originRegion:c.bio?.background?.region, occupation:c.bio?.background?.occupation, standing:c.bio?.background?.standing, scores, baseScores, patrons, memberships, noble:world.Title };
}

export function rosterConnections(rows) {
    const byId = new Map(rows.map(r => [r.id,r]));
    for (const r of rows) {
        r.connections = [];
        r.areas.Relationships = [...r.contactNames];
    }
    for (const row of rows) {
        const links = Array.isArray(row.profile.links) ? row.profile.links : [];
        links.forEach((link,index) => {
            if (!link || typeof link.file !== 'string' || typeof link.role !== 'string') return;
            const target = byId.get(link.file);
            const text = (target?.name || link.name || 'Missing character') + ' · ' + link.role;
            row.areas.Relationships.push(text);
            row.connections.push({ text, index, target:target?.id });
            if (target && !row.template) {
                const reverse = row.name + ' lists you as ' + link.role;
                target.areas.Relationships.push(reverse);
                target.connections.push({ text:reverse, index:-1, target:row.id });
            }
        });
    }
    for (const row of rows) row.searchText = (row.basicText + ' ' + Object.values(row.areas).flat().join(' ')).toLowerCase();
}

export function rosterScore(r,f) {
    if (!f.ability) return null;
    const key = f.ability.toLowerCase();
    return (f.scoreMode === 'Base' ? r.baseScores : r.scores)[key];
}
export function rosterEligible(r,f,terms) {
    if (f.ability) {
        const score = rosterScore(r,f);
        const n = Number(f.threshold);
        if (score == null) return false;
        if (f.threshold !== '' && Number.isFinite(n) &&
            (f.compare === 'At most' ? score > n : f.compare === 'Exactly' ? score !== n : score < n)) return false;
    }
    if (!f.area || f.area === 'Everywhere') return terms.every(t => r.searchText.includes(t));
    return r.areas[f.area]?.some(value => terms.every(t => value.toLowerCase().includes(t)));
}

export function rosterEvidence(r,f) {
    const terms = String(f.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    const evidence = [];
    if (f.ability) evidence.push((f.scoreMode || 'Effective') + ' ' + f.ability + ' ' + rosterScore(r,f));
    const specific = f.area && f.area !== 'Everywhere';
    if (specific || terms.length) {
        const seen = new Set();
        for (const key of specific ? [f.area] : Object.keys(r.areas)) {
            const hits = r.areas[key].filter(v => !seen.has(v) && terms.every(t => v.toLowerCase().includes(t)));
            if (hits.length) {
                hits.forEach(v => seen.add(v));
                const examples=hits.slice(0,3).map(value=>{
                    if (key!=='Journal' || value.length<=150) return value;
                    const start=Math.max(0,value.toLowerCase().indexOf(terms[0]||'')-45);
                    return (start?'…':'')+value.slice(start,start+150)+(start+150<value.length?'…':'');
                });
                evidence.push(key + ' · ' + examples.join(', ') + (hits.length > 3 ? ' +' + (hits.length-3) : ''));
            }
        }
    }
    return evidence;
}
