// Optional campaign overrides live beside shared campaign notes in parties.json.
// Unset fields always defer to the sheet. Never copy overrides into character settings.
const binaryRule = [['on','On'],['off','Off']];
const dailyRates = [0,1,2,3,4,5,6,8,10].map(n=>[String(n),n+' HP']);
/** @type {Array<[string,string,string,string[][]]>} */
export const campaignOptions = [
    ['activeHp','Natural healing · active day','1 HP',dailyRates],
    ['restHp','Natural healing · full rest','2 HP',dailyRates],
    ['spells','Prepared spells','Every morning', [['daily','Every morning'],['rest','Only after complete rest'],['manual','Manual refill only']]],
    ['food','Eat carried rations daily','Character setting',binaryRule],
    ['research','New research projects','Calendar', [['auto','Calendar'],['hand','Manual day count']]],
    ['pricing','New Forge designs','Character pricing', [['revised','House rule · Vladar'],['gaz3','GAZ3 / Compendium']]],
    ['wizardXp','Wizard research XP','Character setting',binaryRule],
    ['library','Library research bonus cap','+10%', [0,5,10,15,20].map(n=>[String(n),'+'+n+'%'])],
    ['houseItems','Bracers of Defense and +5 protection rings','Available',binaryRule],
    ['blackmoor','Blackmoor technology in catalogue','Available',binaryRule]
];

let sharedCampaigns = [];
export function setRuleCampaigns(data) {
    sharedCampaigns = Array.isArray(data?.campaigns) ? data.campaigns : [];
}
export function campaignSettings(raw) {
    const result = {};
    for (const [key,,,choices] of campaignOptions) {
        const value = String(raw?.[key] ?? '');
        if (choices.some(([v])=>v===value)) result[key]=value;
    }
    if (typeof raw?.rulings==='string' && raw.rulings.trim()) result.rulings=raw.rulings.trim();
    return result;
}
export function campaignRule(key,ch=window.currentCharacter) {
    const name = ch?.roster?.campaign;
    if (!name || ch.roster.ruleMode==='personal') return '';
    const raw = sharedCampaigns.find(c=>c?.name===name)?.rules;
    if (!raw) return '';
    const value = raw[key];
    if (key==='rulings') return typeof value==='string'?value:'';
    return campaignOptions.find(([id])=>id===key)?.[3].some(([v])=>v===String(value)) ? String(value) : '';
}
export function campaignRecovery(ch,rest) {
    const rule = campaignRule('spells',ch);
    return rule!=='manual' && (rule!=='rest' || !!rest);
}
export function campaignHealing(ch,rest) {
    return Number(campaignRule(rest?'restHp':'activeHp',ch) || (rest?2:1));
}
export function campaignRecoveryHint(ch) {
    const spells = {manual:'Refill spells manually.',rest:'Spells recover only after complete rest.'};
    return `Natural healing when enabled · ${campaignHealing(ch,false)} HP active, ${campaignHealing(ch,true)} HP resting. ${spells[campaignRule('spells',ch)] || 'Spells recover each morning.'}`;
}
export function campaignCatalogue(items,ch=window.currentCharacter) {
    const basic = campaignRule('houseItems',ch)==='off';
    const tech = campaignRule('blackmoor',ch)==='off';
    if (!basic && !tech) return items;
    return items.filter(x=>!(basic && x.houseRule) && !(tech && x.group==='tech')).map(x=>{
        if (!basic || x.id!=='ring_protection') return x;
        return {...x,variants:x.variants.filter(v=>v.suffix!=='+5'),desc:x.desc.split(' House rule:')[0]};
    });
}

export function changeCampaign(campaigns,name,patch) {
    const before = campaigns.find(c=>c.name===name);
    const next = {...before,name,...patch};
    if (patch.rules) {
        next.rules=campaignSettings(patch.rules);
        if (!Object.keys(next.rules).length) delete next.rules;
    }
    return before ? campaigns.map(c=>c===before?next:c) : [...campaigns,next];
}
