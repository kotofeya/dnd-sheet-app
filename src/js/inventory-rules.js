// js/inventory-rules.js — the rules behind the Inventory tab: encumbrance (Rules Cyclopedia),
// what everything weighs, bags of holding, which items count as weapons or magic, and what kind
// of item an entry is. No drawing here: js/inventory.js shows and edits the inventory.

import { effectBonus } from './effect-rules.js';
import { registerActions } from './actions.js';
import { DD_ARMOUR, DD_MOUNTS } from './items-data.js';


// Ordinary containers retain their own weight and their contents' full weight.
export function packPath(ch,place) {
    const path = [];
    const seen = new Set();
    for (;;) {
        const pack = (ch?.packs || []).find(p => p.id === place);
        if (!pack) return { root:place, path };
        if (seen.has(place)) return { root:'Vault', path, cycle:true };
        seen.add(place);
        path.push(pack);
        place = pack.location || 'Backpack';
    }
}
export function packLoad(ch,id) {
    const inside = obj => packPath(ch,obj.location).path.some(p => p.id === id);
    const children = (ch.packs || []).filter(inside).reduce((sum,p) => sum + Number(p.weight || 0),0);
    return children + (ch.inventory || []).filter(inside).reduce((sum,it) => sum + invQty(it)*Number(it.weight || 0),0);
}
export function packName(ch,pack) {
    const { root,path } = packPath(ch,pack.id);
    const home = [...(ch.holdings || []),...(ch.mounts || [])].find(p => p.id === root);
    return [home?.name || root,...path.reverse().map(p => p.name)].join(' › ');
}
export function packWarnings(ch) {
    return (ch.packs || []).flatMap(p => {
        if (packPath(ch,p.id).cycle) return [p.name + ' has a circular location.'];
        const weight = packLoad(ch,p.id);
        return p.capacity && weight > p.capacity ? [p.name + ' exceeds capacity (' + weight + ' / ' + p.capacity + ' cn).'] : [];
    });
}
export function gearMoveWarning(ch,items,place,qty = null) {
    if (!(ch.packs || []).some(p => p.id === place)) return '';
    const path = packPath(ch,place);
    if (path.cycle) return 'This container has a circular location.';
    for (const pack of path.path) {
        const incoming = items.filter(it => !packPath(ch,it.location).path.includes(pack)).reduce((s,it) =>
            s + (qty ?? invQty(it)) * Number(it.weight || 0),0);
        if (pack.capacity && incoming && packLoad(ch,pack.id)+incoming > pack.capacity)
            return pack.name + ' would exceed its capacity of ' + pack.capacity + ' cn.';
    }
    return '';
}

// Replacing a stack can also increase its weight without changing location.
export function gearEditWarning(ch,old,next) {
    if (!ch.packs?.length) return '';
    const test = {...ch,inventory:(ch.inventory || []).filter(it=>it!==old)};
    return gearMoveWarning(test,[{...next,location:null}],next.location);
}

// Places that are not with the character: the Vault, homes, mounts, and bags left in the Vault.
export function invAwayPlaces(character = window.currentCharacter) {
    const c = character || /** @type {Character} */ ({});
    const away = new Set(['Vault',
        ...(c.holdings || []).map(h => h.id),
        ...(c.mounts || []).map(m => m.id),
        ...(c.bagsOfHolding || []).filter(b => b.location === 'Vault').map(b => b.id)]);
    for (const pack of c.packs || []) {
        const { root } = packPath(c,pack.id);
        if (away.has(root) || !['Backpack','Sack','Carried','Pouch','Saddlebags'].includes(root)) away.add(pack.id);
    }
    return away;
}

// Is this item with the character (carried, in the backpack, or in a bag of holding they carry)?
export function invIsWithCharacter(item, character = window.currentCharacter) {
    return Boolean(item) && !invAwayPlaces(character).has(item.location || 'Backpack');
}

// Quantity for weight: a used-up stack (0, shown as DEPLETED) weighs nothing; no quantity at all means one.
export function invQty(i) { return (i.qty === undefined || i.qty === null || i.qty === '') ? 1 : Math.max(0, Number(i.qty) || 0); }

// Character Movement Rates and Encumbrance (RC p.87; Dark Dungeons Chapter 8).
export const ENCUMBRANCE_TIERS = [
    { max: 400,      speed: 120, label: 'Unencumbered', color: 'var(--good)', bg: 'color-mix(in srgb, var(--good) 15%, transparent)' },
    { max: 800,      speed: 90,  label: 'Light Load',   color: 'var(--info)', bg: 'color-mix(in srgb, var(--info) 15%, transparent)' },
    { max: 1200,     speed: 60,  label: 'Heavy Load',   color: 'var(--warn)', bg: 'color-mix(in srgb, var(--warn) 15%, transparent)' },
    { max: 1600,     speed: 30,  label: 'Severe Load',  color: 'var(--warn-strong)', bg: 'color-mix(in srgb, var(--warn-strong) 15%, transparent)' },
    { max: 2400,     speed: 15,  label: 'Overloaded',   color: 'var(--danger)', bg: 'color-mix(in srgb, var(--danger) 15%, transparent)' },
    { max: Infinity, speed: 0,   label: 'Immobile',     color: 'var(--danger)', bg: 'color-mix(in srgb, var(--danger) 25%, transparent)' },
];

export const ENCUMBRANCE_BAR_MAX = 2400;

// Some creature heroes have their own table (centaur: PC1 Table 18). The rows get the
// usual load names from fastest to slowest, the last ones always Overloaded / Immobile.
export const ENCUMBRANCE_LOOKS = ENCUMBRANCE_TIERS.slice(0, 5);

export function getEncumbranceTiers(character) {
    const own = character && window.ClassesDatabase?.[character.characterClass]?.encumbranceTable;
    const bonus = effectBonus(character, 'capacity');
    const adjusted = tiers => bonus ? tiers.map(t => ({ ...t, max: Math.max(0, t.max + bonus) })) : tiers;
    if (!Array.isArray(own) || !own.length) return adjusted(ENCUMBRANCE_TIERS);
    const names = ['Unencumbered', 'Light Load', 'Moderate Load', 'Heavy Load', 'Very Heavy Load', 'Severe Load'];
    const tiers = own.map((row, i) => {
        const last = i === own.length - 1;
        const look = ENCUMBRANCE_LOOKS[Math.min(ENCUMBRANCE_LOOKS.length - 1, Math.round(i * (ENCUMBRANCE_LOOKS.length - 1) / Math.max(1, own.length - 1)))];
        return { ...look, max: row.max, speed: row.speed, label: last ? 'Overloaded' : (names[i] || 'Severe Load') };
    });
    tiers.push({ ...ENCUMBRANCE_TIERS[ENCUMBRANCE_TIERS.length - 1], max: Infinity });
    return adjusted(tiers);
}

export function getBagContentsWeight(bag, items) {
    const coins = bag.coins || {};
    const coinCount = (Number(coins.cp) || 0) + (Number(coins.sp) || 0) + (Number(coins.ep) || 0) + (Number(coins.gp) || 0) + (Number(coins.pp) || 0);
    const bagItems = items.filter(i => i.location === bag.id);
    const itemsWeight = bagItems.reduce((sum, i) => sum + ((Number(i.weight) || 0) * invQty(i)), 0);
    return coinCount + itemsWeight;
}

export function calculateCarriedWeight(character) {
    if (!character) return 0;
    const coins = character.coins || {};
    const carriedCoinsCount = (Number(coins.cp) || 0) + (Number(coins.sp) || 0) + (Number(coins.ep) || 0) + (Number(coins.gp) || 0) + (Number(coins.pp) || 0);

    const items = character.inventory || [];
    const bags = character.bagsOfHolding || [];
    const bagIds = bags.map(b => b.id);
    const mounts = character.mounts || [];
    const mountIds = mounts.map(m => m.id);
    const homeIds = (character.holdings || []).map(h => h.id);

    const away = invAwayPlaces(character);
    const containers = (character.packs || []).filter(p => !away.has(p.id)).reduce((sum,p) => sum + Number(p.weight || 0),0);
    // Items on the character (not in the Vault, a bag of holding, on a mount or at home)
    let carriedItemsWeight = items.reduce((sum, item) => {
        if (away.has(item.location) || bagIds.includes(item.location) || mountIds.includes(item.location) || homeIds.includes(item.location)) return sum;
        return sum + ((Number(item.weight) || 0) * invQty(item));
    }, 0);

    // What the worn items (the paperdoll) weigh
    const pd = character.paperdoll || {};
    Object.values(pd).forEach(slotItem => {
        if (slotItem && slotItem.weight) {
            carriedItemsWeight += Number(slotItem.weight) || 0;
        }
    });

    let carriedBagsWeight = 0;
    bags.forEach(bag => {
        if (bag.location !== 'Vault') {
            const contentsWeight = getBagContentsWeight(bag, items);
            carriedBagsWeight += bagOfHoldingWeight(contentsWeight, bag);
        }
    });

    return Math.round((containers + carriedCoinsCount + carriedItemsWeight + carriedBagsWeight) * 10) / 10;
}

// Pack and riding animals and vehicles: Dark Dungeons Tables 8-4 and 8-5 (items-data.js).
// Animals carry up to twice their capacity at half speed; vehicles move at their team's speed.
export const MOUNT_TYPES_DB = Object.fromEntries(Object.entries(typeof DD_MOUNTS === 'object' ? DD_MOUNTS : {}).map(([key, m]) => [key, {
    name: m.name, normal: m.normal, max: m.normal * 2, icon: m.icon, cost: m.cost,
    speedNormal: m.speed ? `${m.speed * 3}' (${m.speed}')` : "team's speed",
    speedLoaded: m.speed ? `${m.speed * 3 / 2}' (${m.speed / 2}')` : "half the team's speed",
}]));

export function getMountContentsWeight(mount, items) {
    const coins = mount.coins || {};
    const coinCount = (Number(coins.cp) || 0) + (Number(coins.sp) || 0) + (Number(coins.ep) || 0) + (Number(coins.gp) || 0) + (Number(coins.pp) || 0);
    const mountItems = items.filter(i => i.location === mount.id);
    const itemsWeight = mountItems.reduce((sum, i) => sum + ((Number(i.weight) || 0) * invQty(i)), 0);
    return coinCount + itemsWeight;
}

export function isWeaponOrAmmo(item) {
    if (item.category === 'weapon' || item.category === 'ammo') return true;
    if (item.category === 'equipment' || item.category === 'consumable') return false;
    // Older items saved without a category: guess from the name
    const n = (item.name || '').toLowerCase();
    return n.includes('sword') || n.includes('bow') || n.includes('arrow') || 
           n.includes('bolt') || n.includes('dagger') || n.includes('axe') || 
           n.includes('mace') || n.includes('spear') || n.includes('quiver');
}

// Potions, scrolls, wands, rings and other magic (non-weapon) items get their own list.
export const MAGIC_ITEM_GROUPS = ['potion', 'scroll', 'wand', 'staff', 'rod', 'ring', 'misc'];

export function isMagicItem(item) {
    if (!item || isWeaponOrAmmo(item)) return false;
    return item.magic === true || MAGIC_ITEM_GROUPS.includes(item.group) || Number(item.magicBonus) !== 0 && Boolean(item.magicBonus)
        || Boolean(item.acBonus) || Boolean(item.saveBonus) || (Array.isArray(item.abilityMods) && item.abilityMods.length > 0) || (item.charges !== undefined && item.charges !== null && item.charges !== '');
}

// Same item apart from where it is and how many: such stacks are merged when moved together.
export function sameItemStack(a, b) {
    if ([a,b].some(it => it.gearKey || it.forgeKey || it.artifact || it.duKey || it.isCursed || it.charges != null || it.powers?.some(p => p.kind === 'charges' || p.kind === 'shared'))) return false;
    const strip = x => { const { qty, location, forTrade, id, uid, ...rest } = x; return JSON.stringify(rest); };
    return strip(a) === strip(b);
}

export const OPTIONAL_GEAR_SLOTS = [['shirt','Shirt'],['underarmour','Underarmour'],['robe','Robe / clothing'],['bracers','Bracers'],['earrings','Earrings'],['jewellery','Jewellery'],['pack','Backpack'],['quiver','Quiver']];
export function extraGearSlots(ch) {
    return [...OPTIONAL_GEAR_SLOTS,...(ch?.extraSlots || []).filter(s => /^extra_[a-z0-9_-]+$/i.test(s.id)).map(s => [s.id,s.name])];
}
export function wornSlotChoices(ch = window.currentCharacter) { return [...ITEM_WORN_SLOTS,...extraGearSlots(ch)]; }
export const ITEM_WORN_SLOTS = [['neck', 'Neck (amulet, necklace)'], ['head', 'Head (helm, circlet)'], ['cloak', 'Back (cloak, robe)'], ['belt', 'Waist (belt, girdle)'], ['hands', 'Hands (gloves, bracers)'], ['boots', 'Feet (boots, slippers)']];

export function itemArmourChoices() {
    const seen = new Set();
    const list = (typeof DD_ARMOUR !== 'undefined' ? DD_ARMOUR : []).filter(a => !a.isShield && a.baseAC !== null && a.baseAC !== undefined)
        .filter(a => { if (seen.has(a.name)) return false; seen.add(a.name); return true; });
    return list;
}

export function itemWeaponChoices() {
    return Object.values(window.GlobalWeaponsDatabase || {}).filter(w => !/^(oil|holy|rock|unarmed)/.test(w.id)).sort((a, b) => a.name.localeCompare(b.name));
}

// What kind of item an existing inventory entry is.
export function itemKindOf(it) {
    if (it.isShield) return 'shield';
    if (it.isArmor) return 'armour';
    if (it.category === 'weapon') return 'weapon';
    if (it.category === 'ammo') return 'ammo';
    if (['wand', 'staff', 'rod'].includes(it.group)) return 'wand';
    if (it.group === 'potion') return 'potion';
    if (it.group === 'scroll') return 'scroll';
    if (it.group === 'ring' || it.slot === 'ring') return 'ring';
    if (it.slot && wornSlotChoices().some(([s]) => s === it.slot)) return 'worn';
    if (it.category === 'consumable') return 'consumable';
    return 'gear';
}

// Rules Cyclopedia p. 237: a bag of holding holds 10,000 cn yet weighs only 600 cn when full.
// It weighs in proportion to its load (6% of the contents), and at least as much as the empty bag.
export const BAG_OF_HOLDING_EMPTY_CN = 10;

export function bagOfHoldingWeight(contentsWeight, bag = null) {
    return Math.max(bag?.emptyWeight ?? BAG_OF_HOLDING_EMPTY_CN, Math.round((Number(contentsWeight) || 0) * (bag?.fullWeight ?? 600) / (bag?.capacity || 10000)));
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    invAwayPlaces, invIsWithCharacter, invQty, getEncumbranceTiers, getBagContentsWeight,
    calculateCarriedWeight, getMountContentsWeight, isWeaponOrAmmo, isMagicItem, sameItemStack,
    itemArmourChoices, itemWeaponChoices, itemKindOf, bagOfHoldingWeight
});

// A single charged power normally uses the item counter. Pools and independent powers can coexist.
export function itemChargeCounters(it) {
    const counters = [];
    const charged = (Array.isArray(it.powers) ? it.powers : []).filter(p => p?.kind === 'charges');
    const add = (name,value,max,powerIndex = -1) => {
        if (value == null || value === '' || !Number.isFinite(Number(value))) return;
        counters.push({ name, powerIndex, left:Math.max(0,Number(value)), max:Number(max) || null });
    };
    add(it.name,it.charges,it.pool?.max || it.maxCharges || (charged.length === 1 ? charged[0].charges : null));
    if (it.pool || charged.length !== 1 || it.charges == null)
        for (const p of charged) add(it.name + ' · ' + p.name,p.remaining ?? p.charges,p.charges,it.powers.indexOf(p));
    return counters;
}
