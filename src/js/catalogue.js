import { warriorItemNote } from './warrior-rules.js';
import { warriorResearchAllowed } from './warrior-rules.js';
import { campaignRule, campaignCatalogue } from './campaign-rules.js';
import { inheritGearUpgrade } from './gear-rules.js';
// js/catalogue.js — the item catalogue and the magic forge.
// Equipment from Dark Dungeons (Chapter 8), magic items from the Rules Cyclopedia (Chapter 16);
// the forge builds magic weapons and armour on any base (including Dark Dungeons and Compendium
// weapons) with the Rules Cyclopedia's bonuses, enemy bonuses, talents and powers.

import { notesFormModal } from './notes.js';
import { forgeTarget, forgeFields, finishForgeItem, creationQuote, poolSize } from './forge-options.js';
import { openArtifactForItem } from './artifacts.js';
import { sheetConfirm, sheetAlert } from './state.js';
import { afterEquipChange } from './paperdoll.js';
import { designTemplate, loadDesigns, renderDesigns, saveDesign } from './custom-items.js';
import { itemEffectsHtml } from './effects.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import { debouncedSave, escapeHtml, jsStr, registerModalCloser, sheetToast } from './state.js';
import { hasDivineCasting } from './character-rules.js';
import { canCharacterUseWeapon } from './weapons.js';
import { getCasterProfiles } from './magic.js';
import { equipInventoryItem, getArmourRule, getEffectiveScore, isArmourAllowed } from './paperdoll.js';
import {
    DD_ARMOUR, DD_GEAR, DD_MOUNTS, DD_WEAPON_WEIGHTS, RC_ARMS, RC_ITEM_RULES, RC_MAGIC_ITEMS
} from './items-data.js';
import { sameItemStack } from './inventory-rules.js';
import { addNewBagOfHolding } from './inventory-containers.js';
import { editInventoryItem, itemForm, renderItemForm } from './item-editor.js';
import { inventoryLocationName, inventoryPlaces, syncInventoryUI } from './inventory.js';
import { addChronicleEntry } from './chronicle.js';
import { addResearchProject } from './arcana-research.js';
import { arcanaSave } from './arcana.js';
import { arcanaState, arcaneLevel, isArcaneCharacter, researchCalc, enchantFigures, enchantRule, weaponEnchantStats, isArcaneWarrior } from './arcana-rules.js';
import { patchHtml } from './morph.js';
import { findSnippetHtml, matchesWords, searchList } from './search.js';


// House-rule items converted from AD&D. Their AC comes from a BECMI armour (Dark Dungeons Table 8-2).
export const HOUSE_MAGIC_ITEMS = [{
    id: 'misc_bracers_of_defense', name: 'Bracers of Defense', group: 'misc', usableBy: 'Any', slot: 'hands', weight: 10, houseRule: true,
    source: 'AD&D conversion (house rule)',
    // AD&D (DMG): bracers of defense come in AC 8 to AC 2 (same descending scale as BECMI).
    variants: [[8, 'as a shield alone'], [7, 'as leather armour'], [6, 'as scale mail'], [5, 'as chain mail'], [4, 'as banded mail'], [3, 'as plate mail'], [2, 'as plate mail and shield']]
        .map(([ac, as]) => ({ suffix: `(AC ${ac}, ${as})`, armourAC: ac })),
    desc: 'AD&D conversion (house rule). A pair of wrist bands that give the wearer an armour class of 8 down to 2, as in AD&D, without any weight, bulk or noise. They work only while the wearer wears no armour and carries no shield; with either they do nothing. They are not armour: any class may wear them, magic-users cast spells normally, and Dexterity, rings of protection and other protective items still apply on top. The DM may create them with the Rules Cyclopedia rules for new magic items.',
}];
if (typeof RC_MAGIC_ITEMS !== 'undefined') HOUSE_MAGIC_ITEMS.forEach(h => { if (!RC_MAGIC_ITEMS.some(x => x.id === h.id)) /** @type {any[]} */ (RC_MAGIC_ITEMS).push(h); });

// Ring of protection +5 (house rule: the Rules Cyclopedia stops at +4).
if (typeof RC_MAGIC_ITEMS !== 'undefined') {
    const rp = RC_MAGIC_ITEMS.find(x => x.id === 'ring_protection');
    if (rp && Array.isArray(rp.variants) && !rp.variants.some(v => v.suffix === '+5')) {
        const at = rp.variants.findIndex(v => v.suffix === '+4');
        rp.variants.splice(at + 1, 0, { suffix: '+5', acBonus: 5, saveBonus: 5 });
        rp.desc += ' House rule: a ring of protection +5 also exists, giving +5 to AC and saving throws.';
    }
}

// Corrections to the Rules Cyclopedia item data:
//  - an ointment of blessing gives +2 AC and saves for 1 turn after it is rubbed on, not while carried;
//  - a ring of spell turning reflects 2d6 spells each day: it has no charges to use up.
if (typeof RC_MAGIC_ITEMS !== 'undefined') {
    const ob = RC_MAGIC_ITEMS.find(x => x.id === 'misc_ointment_blessing');
    if (ob) { delete ob.acBonus; delete ob.saveBonus; }
    const st = RC_MAGIC_ITEMS.find(x => x.id === 'ring_spell_turning');
    if (st) delete st.charges;
}

// Displacer cloak (Rules Cyclopedia p. 237): +2 to saves vs. spells, wands/staves/rods and turn to stone.
if (typeof RC_MAGIC_ITEMS !== 'undefined') {
    const dc = RC_MAGIC_ITEMS.find(x => x.id === 'misc_displacer_cloak');
    if (dc && !dc.saveBonusBy) dc.saveBonusBy = { wands: 2, paralysis: 2, spells: 2 };
}

// Blackmoor technology: the "alien devices" of the starship Beagle, DA3 City of the Gods
// (Dave L. Arneson and David J. Ritchie, TSR 1987), "Alien Devices" pp. 32-35; prices are what
// The Fetch pays for them (p. 24). The Blackmoor natives' names are given in brackets.
// The module gives no weights: those here are estimates, except the suits, which add no encumbrance.
export const PACK = 'Uses a standard 1" × 2" × ½" power pack; all packs are interchangeable and fully charged when found (less any charges just used). Each time someone untrained (e.g. a PC) changes a pack there is a 50% chance of damaging the device so it no longer works. Alien devices answer only to Galactica or the Federation battle languages, not Common, and are made of super-tough ceramics and acrylics: the device itself cannot be damaged by non-magical weapons or tools (this does not protect whoever carries or wears it).';
export const BLACKMOOR_TECH = [
    { id: 'tech_battle_armour', name: 'Battle Armour ("Godsuit")', group: 'tech', usableBy: 'Any', weight: 0, cost: 1200, isArmor: true, baseAC: 0, anyClass: true, slot: 'armor',
      desc: 'Looks like a wondrously light, thin stocking knit with arms and legs to cover the whole body, with a small oblong box woven into the neck. All aliens and Soldiers of the Frog wear it: a form-fitting, light-weight acrylic mesh whose sensor raises a repulsion field, giving the wearer AC 0 without adding to his encumbrance. The suit itself cannot be damaged by normal weapons, but the wearer can still be hit and hurt by them: the protection is only the AC 0. Squeezing the box ejects the power pack. A new pack powers the armour for 4 months; packs in suits the PCs find are good for 1-4 months. On this sheet any class may wear it (it is not metal armour); whether a magic-user can cast spells in it is the DM\'s call. ' + PACK },
    { id: 'tech_pressure_suit', name: 'Pressure Suit ("Suit of Lights")', group: 'tech', usableBy: 'Any', weight: 0, cost: 2000, isArmor: true, baseAC: 0, anyClass: true, slot: 'armor',
      desc: 'Looks like battle armour with a hood and a slightly larger box in the neck; when active it wraps the wearer in a multicoloured aura. It has the same qualities as battle armour (AC 0, no encumbrance; the suit cannot be damaged by normal weapons, though the wearer still can) and also an atmospheric envelope: the wearer is immune to heat, cold and lack of air, and to neuron grenades. It must be recharged after every 12 hours of use, by replacing the power pack and hooking the neck box to the nozzle by the keypad in any of Beagle\'s air locks. ' + PACK },
    { id: 'tech_hand_blaster', name: 'Hand Blaster ("Wand of Sunflame")', group: 'tech', usableBy: 'Any', weight: 10, cost: 800, charges: '5d4', techWeapon: true,
      desc: 'A dark grey L-shaped pistol. It works like a wand of fireballs, doing 6d6 (6-36) damage at a range of 240\' each time the stud on the grip is pressed. A gauge in the grip shows the charges left. A new pack is good for 24 shots; the pack in a blaster when found holds 5-20. ' + PACK },
    { id: 'tech_heavy_blaster', name: 'Heavy Blaster ("Staff of Sunflame")', group: 'tech', usableBy: 'Any', weight: 50, cost: 1600, charges: '5d4', techWeapon: true,
      desc: 'A shoulder-fired weapon the size of a crossbow, shaped like a rifle (to the natives it looks like an arcane club). It works like a wand of fireballs, doing 8d6 (8-48) damage at a range of 360\'. A new pack is good for 24 shots; the pack in one when found holds 5-20. ' + PACK },
    { id: 'tech_needler', name: 'Needler ("Wand of Poisoned Dreams")', group: 'tech', usableBy: 'Any', weight: 10, cost: 400, charges: '5d4', techWeapon: true,
      desc: 'A small L-shaped pistol firing hollow needles of paralysing drug, range 60\'. A creature hit takes 1-2 damage and must save vs. paralysis or be paralysed for one hour. The light needles shatter on heavy armour: +5 to the hit roll needed against plate mail or monsters of AC 3 or better. Takes a power pack (24 shots) and an ammo pack (24 needles); the packs in one when found are good for 5-20 uses. ' + PACK },
    { id: 'tech_riot_stick', name: 'Riot Stick ("Wand of Pain")', group: 'tech', usableBy: 'Any', weight: 20, cost: 200, charges: '5d4', techWeapon: true,
      desc: 'A 24" white stick with an insulated grip and a pair of black gauntlets on a strap, made to put down shipboard mutinies. Twisting the grip sets one of 10 levels: 1 a harmless jolt, 2 does 1-2 damage, 3 does 1-4, and each level above adds 2 more, up to 15-19 at the tenth. A new pack is good for 24 uses; one found in it has 5-20. ' + PACK },
    { id: 'tech_light_sabre', name: 'Light Sabre ("Sword of Light")', group: 'tech', usableBy: 'Any', weight: 10, cost: 600, category: 'weapon', weaponId: 'sword_normal', magicBonus: 4, charges: '72',
      desc: 'A 6" grey metal tube with a lens at one end, made for fighting in spaceships without holing the hull. It projects a 3-foot beam of light shaped into a blade: treat it as a sword +4 (5-12 damage). A power pack gives 12 minutes (72 rounds) of continuous use; the charges count rounds. ' + PACK },
    { id: 'tech_grenade_launcher', name: 'Grenade Launcher ("Wand of Death Eggs")', group: 'tech', usableBy: 'Any', weight: 20, cost: 600, charges: '2d12', techWeapon: true,
      desc: 'A dark grey foot-long tube with a red firing button. Drop in a live grenade, aim and press: one round to arm, load and fire. Range 300\'; above 120\' it is very inaccurate (+5 to the hit roll needed). A new propellant and power pack are good for 24 shots; those in one when found, 2-24. Fired with more than one grenade inside, it explodes for 3d6 (3-18) damage to the user plus the grenades\' own effects. ' + PACK },
    { id: 'tech_grenade', name: 'Grenade ("Death Egg")', group: 'tech', usableBy: 'Any', weight: 5, cost: 200, category: 'consumable',
      variants: [
          { suffix: '(gamma, red)', note: 'Blast of radiation: every creature within 30\' saves vs. death ray or takes 8d6 (8-48) damage; no damage to the surroundings.' },
          { suffix: '(light, yellow)', note: 'A globe of light 60\' across, like continual light but lasting one turn. Anyone looking straight at it when it goes off saves vs. spells or is blinded for one round.' },
          { suffix: '(opacity, black)', note: 'A globe of darkness 60\' across, like reversed continual light but lasting one turn. It cannot be used to blind.' },
          { suffix: '(sonic, blue)', note: 'Focused blast of sound: every creature within 5\' saves vs. paralysis or takes 12-48 damage and is paralysed for 6 turns. Destroys furniture and fragile things in range and damages doors; wedged against a wall or floor it blows a hole through 1\' of stone or metal or 3\' of earth or wood.' },
          { suffix: '(neuron, green)', note: 'Nerve gas, 30\': everyone without a working pressure suit saves vs. breath attack or takes 1-4 damage and is paralysed for 6 turns. It only has to touch skin; armour and clothing do not help. No effect on machines, robots, golems, living statues or objects.' },
          { suffix: '(tangler, grey)', note: 'Monofilament web, 10\': save vs. wands or take 1-4 damage and be entangled, unable to move until cut free. Freeing each victim takes 3-18 points of damage to the web, and only magic blades and acid affect it; struggling costs 1-4 damage a round.' },
      ],
      desc: 'A smooth, heavy egg no more than an inch thick, with a seam around the middle; the colour shows the type. Thrown up to 60\' or fired from a grenade launcher. It does nothing until made live by twisting the two halves until they click; it then explodes five seconds later.' },
    { id: 'tech_medkit', name: 'Medkit ("Cube of Healing")', group: 'tech', usableBy: 'Humans', weight: 10, cost: 400, charges: '100',
      desc: 'A smooth white 4" cube with flashing lights and symbols. Held against the skin and switched on it examines the patient and treats wounds, burns and illness. It does not heal directly, but makes normal (not magical) healing go four times as fast, for up to 100 points of damage in all (the charges). Made for humans only: a non-human (demi-humans included) must save vs. poison or take 6-24 damage from malpractice. It has its own power source.' },
    { id: 'tech_communicator', name: 'Communicator ("Talk Box")', group: 'tech', usableBy: 'Any', weight: 2, cost: 800,
      desc: 'A grey egg-shaped device with a belt clip. Two-way talk with anyone who has an implant or communicator, or with devices on the alien network (a computer, for example), up to 48 miles away; it always receives its band, and when transmitting it sends all sounds within 12". Told "translate", it translates what it receives into the user\'s language. A pack powers 6 hours of talk (about 24 conversations). ' + PACK },
    { id: 'tech_glow_wand', name: 'Glow Wand ("Magic Torch")', group: 'tech', usableBy: 'Any', weight: 2, cost: 200,
      desc: 'A 6" ridged grey tube with a lens cap. Twisting the cap turns on a diffused glow that grows brighter and more focused the further it is turned. A power pack lasts 24 hours. ' + PACK },
    { id: 'tech_snoopers', name: 'Snoopers ("Far Seers")', group: 'tech', usableBy: 'Any', weight: 2, cost: 400, slot: 'head',
      desc: 'Goggles on an elastic strap. Focusing magnifies up to four times as clearly and as far; they brighten any available light so the wearer sees as in daylight, and with no light at all a toss of the head gives infravision as the spell. No power pack, but the lenses are delicate: a 2% chance per use of breaking them.' },
    { id: 'tech_translator', name: 'Translator Badge ("Medallion of Speaking")', group: 'tech', usableBy: 'Any', weight: 1, cost: 1000, slot: 'neck',
      desc: 'A 1" pin-on button with a turning ring of runes. It translates the wearer\'s words into the chosen language and everyone else\'s speech into his, so that the translation seems to come from the speaker\'s mouth. An unknown language is learnt gradually by listening. It has its own power and is thrown away when it runs out, after 5-20 months.' },
    { id: 'tech_power_pack', name: 'Power Pack', group: 'tech', usableBy: 'Any', weight: 1, cost: 100, category: 'consumable',
      desc: 'A standard 1" × 2" × ½" pack for alien devices, fully charged: 24 shots of a blaster, needler or riot stick, 4 months of battle armour, 12 hours of a pressure suit, 72 rounds of a light sabre, 24 hours of a glow wand, 6 hours of a communicator. Used packs can only be recharged in Beagle\'s power plant. Untrained users have a 50% chance of damaging a device when changing its pack.' },
    { id: 'tech_ammo_pack', name: 'Ammo Pack (needler)', group: 'tech', usableBy: 'Any', weight: 1, cost: 100, category: 'consumable',
      desc: 'A pack of 24 drugged needles for a needler, the same size as a power pack.' },
    { id: 'tech_propellant_pack', name: 'Propellant Pack (grenade launcher)', group: 'tech', usableBy: 'Any', weight: 1, cost: 100, category: 'consumable',
      desc: 'Propellant for a grenade launcher: with a power pack, good for 24 shots.' },
].map(x => ({ ...x, source: 'DA3 City of the Gods (TSR 1987), Alien Devices pp. 32-35; price p. 24', page: '' }));
if (typeof RC_MAGIC_ITEMS !== 'undefined') BLACKMOOR_TECH.forEach(h => { if (!RC_MAGIC_ITEMS.some(x => x.id === h.id)) /** @type {any[]} */ (RC_MAGIC_ITEMS).push(h); });

export const MAGIC_GROUPS = { potion: 'Potions', scroll: 'Scrolls', wand: 'Wands', staff: 'Staves', rod: 'Rods', ring: 'Rings', misc: 'Miscellaneous', tech: 'Blackmoor technology', arms: 'Weapons & armour' };
export const CATALOGUE_TABS = [
    { id: 'gear', label: 'Gear' },
    { id: 'weapons', label: 'Weapons' },
    { id: 'armour', label: 'Armour' },
    { id: 'mounts', label: 'Animals & vehicles' },
    { id: 'magic', label: 'Magic items' },
    { id: 'forge', label: 'Magic forge' },
    { id: 'custom', label: 'My items' },
];
// Missiles the forge can enchant (base item from the gear list).
export const FORGE_MISSILES = [
    { id: 'dd_arrows', name: 'Arrow', plural: 'Arrows' },
    { id: 'dd_bolts', name: 'Quarrel', plural: 'Quarrels' },
    { id: 'dd_pellets', name: 'Sling Stone', plural: 'Sling Stones' },
    { id: 'dd_bullets', name: 'Bullet', plural: 'Bullets' },
    { id: 'dd_darts', name: 'Blowgun Dart', plural: 'Blowgun Darts' },
];

export let catalogueState = { tab: 'gear', query: '', group: '', open: null };
export let forgeState = null;
let forgeProjectId = '';
let editingDesign = null;
let inventoryOrigin = null;

export async function chooseForgeTemplate() {
    const items = currentCharacter?.inventory || [];
    const res = await notesFormModal({ title: 'Create from existing item', okText: 'Open',
        fields: [{ key: 'source', label: 'Catalogue or inventory item', wide: true, type: 'select', options: [
            { value: 'magic', label: 'Official magic items & Blackmoor technology' },
            { value: 'custom', label: 'My items' },
            { value: 'weapons', label: 'Weapon catalogue' },
            { value: 'armour', label: 'Armour catalogue' },
            { value: 'gear', label: 'Equipment catalogue' },
            ...items.map((it, i) => ({ value: String(i), label: 'Inventory · ' + it.name }))
        ] }], extraHtml: '<p class="sub-caption">Choose Forge beside a catalogue entry. Inventory items stay unchanged unless you confirm an upgrade.</p>' });
    if (!res || res === '__delete__') return;
    if (/^\d+$/.test(res.source)) openInventoryForge(Number(res.source));
    else {
        setCatalogueQuery('');
        const search = document.getElementById('catalogue-search');
        if (search) search.value = '';
        setCatalogueTab(res.source);
    }
}

export function openTemplateForge(item, original = null) {
    if (!item) return;
    const saved = designTemplate(item);
    const weapon = item.group !== 'tech' && item.category === 'weapon' && window.GlobalWeaponsDatabase?.[item.weaponId];
    const kind = item.group === 'tech' ? 'item' : item.isShield ? 'shield' : item.isArmor ? 'armour' : weapon ? 'weapon' : 'item';
    const f = kind === 'item' ? defaultForgeItem() : defaultForge(kind, weapon ? item.weaponId : item.isArmor ? 'custom' : '');
    Object.assign(f, { original: saved, name: item.name, notes: item.desc || '', powers: [],
        sheetEffects: saved.sheetEffects || [], options: { ...saved.forgeOptions, gearSet:item.gearSet ?? saved.forgeOptions?.gearSet }, cursed: !!item.isCursed });
    if (kind === 'armour') Object.assign(f, { customAC: item.baseAC ?? 7, customName: item.name, customPrice: item.cost || 0, customWeight: item.weight || 0 });
    if (kind !== 'item') f.bonus = Number(item.magicBonus) || 0;
    else Object.assign(f, { weight: item.weight || 0, type: FORGE_ITEM_TYPES.find(t => t.id === item.group)?.id || 'misc', object: item.name });
    if (item.spellStorage) Object.assign(f.options, { stored: item.spellStorage.spells.join(', '), spellCapacity: item.spellStorage.max });
    if (item.catalogId === 'misc_bag_of_holding') Object.assign(f.options, { container: true, capacity: 10000, fullWeight: 600 });
    if (item.chargesRule && item.charges == null) Object.assign(f.options, { pool: true, maximum: '', current: '' });
    if (item.pool) Object.assign(f.options, { pool: true, maximum: item.pool.max, current: saved.charges });
    if (original) {
        if (item.artifact) saved.artifact = JSON.parse(JSON.stringify(item.artifact));
        if (item.charges != null) saved.charges = item.charges;
        if (item.pool) f.options.current = item.charges;
        if (item.powers) saved.powers = JSON.parse(JSON.stringify(item.powers));
    }
    editingDesign = null;
    forgeProjectId = '';
    inventoryOrigin = original;
    forgeState = f;
    openCatalogue('forge', '', true);
}
export function openInventoryForge(index) {
    const item = currentCharacter?.inventory?.[index];
    if (item) openTemplateForge(item, item);
}
export async function upgradeForgeItem() {
    const original = inventoryOrigin;
    const ch = currentCharacter;
    if (!original || !ch.inventory.includes(original)) return;
    const item = buildForgeItem();
    if (!item || item.container) return;
    if (!(await sheetConfirm(`Upgrade one ${original.name} to ${item.name}? This replaces the original in inventory. No payment is taken.`, 'Upgrade item'))) return;
    if (ch !== currentCharacter || !ch.inventory.includes(original)) return;
    const replacement = { ...item, qty: 1, forgeKey: original.forgeKey, location: original.location, forTrade: original.forTrade };
    inheritGearUpgrade(original,replacement);
    if (Number(original.qty ?? 1) < 1) return sheetAlert('This stack is empty.');
    if (original.qty > 1) {
        original.qty--;
        ch.inventory.push({ ...replacement, uid: newItemId() });
    } else {
        Object.assign(replacement, { uid: original.uid, id: original.id, duKey: original.duKey });
        if (original.artifact && replacement.artifact) replacement.artifact = original.artifact;
        ch.inventory[ch.inventory.indexOf(original)] = replacement;
    }
    closeCatalogue();
    syncInventoryUI();
    afterEquipChange();
    debouncedSave();
}
export function forgeArtifact() {
    const index = addForgedItem();
    if (index >= 0) { closeCatalogue(); openArtifactForItem(index); }
}


export function openSavedForge(design) {
    forgeProjectId = '';
    inventoryOrigin = null;
    editingDesign = design.id ? design : null;
    forgeState = design.draft;
    openCatalogue('forge', '', true);
}
export function saveForgeDesign(update = false) {
    return saveDesign(buildForgeItem(), forgeState, update ? editingDesign : null);
}

export function openForgeProject(id = '', kind = 'item') {
    const project = id && arcanaState().research.find(p => p.id === id && p.status === 'active');
    if (id && !project?.forge) return;
    inventoryOrigin = null;
    editingDesign = null;
    forgeProjectId = id;
    forgeState = project ? JSON.parse(JSON.stringify(project.forge.draft)) : kind === 'item' ? defaultForgeItem() : defaultForge(kind);
    if (project) Object.assign(forgeState, { name: project.name === project.forge.item.name ? forgeState.name : project.name, madeBefore: project.madeBefore });
    openCatalogue('forge', '', true);
}

export function parseCostGp(text) {
    const m = String(text || '').toLowerCase().replace(/,/g, '').match(/([\d.]+)\s*(gp|sp|cp|pp|ep)?/);
    if (!m) return 0;
    const v = Number(m[1]) || 0;
    return v * ({ gp: 1, sp: 0.1, cp: 0.01, pp: 5, ep: 0.5 }[m[2] || 'gp']);
}
export function fmtCost(gp) {
    const v = Math.round((Number(gp) || 0) * 10000) / 10000;     // per-item prices of packs (1/30 gp) add back up exactly
    if (!v) return '—';
    if (v >= 1) return `${Math.round(v * 100) / 100} gp`.replace(/\.0+ gp$/, ' gp');
    if (v >= 0.1) return `${Math.round(v * 10)} sp`;
    return `${Math.round(v * 100)} cp`;
}
export function fmtWeight(cn) {
    const v = Number(cn) || 0;
    // 30 bolts at 1/3 cn each: 10 cn, not 9.99.
    return `${Math.round(v * 10) / 10} cn`;
}
export function weaponWeight(w) {
    if (!w) return 0;
    if (Number(w.weight)) return Number(w.weight);
    const n = w.name || '';
    return DD_WEAPON_WEIGHTS[n] ?? DD_WEAPON_WEIGHTS[n.replace(/s$/, '')] ?? 0;
}
// The sheet's search (js/search.js): every word somewhere in the entry, names that match first.
export function catalogueMatches(text) {
    return matchesWords([text], catalogueState.query);
}
export function catSearch(list, textsOf, nameOf = x => x.name) {
    return searchList(list, nameOf, textsOf, catalogueState.query);
}
export function newItemId() {
    return `itm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// Adds an item (opts.place: where it goes, default the backpack; opts.quiet: no message).
// An identical stack already in that place just grows. Returns the item's index in the inventory.
export function addCatalogueItemToInventory(item, opts = {}) {
    if (!currentCharacter) return -1;
    if (item.container) {
        addNewBagOfHolding(item, opts.place);
        catalogueToast(item.name + ' added to Bags of Holding');
        return -1;
    }
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    const inv = currentCharacter.inventory;
    const entry = { location: 'Backpack', qty: 1, magicBonus: 0, isCursed: false, concentration: false, isValuable: false, ...item, uid: newItemId() };
    if (opts.place) entry.location = opts.place;
    const where = entry.location || 'Backpack';
    const stackOk = typeof sameItemStack === 'function'
        ? o => (o.location || 'Backpack') === where && !(o.isValuable || o.valueGP > 0) && sameItemStack(o, entry)
        : o => !entry.magic && !entry.charges && o.catalogId && o.catalogId === entry.catalogId && o.location === entry.location && !o.magic;
    const same = opts.separate || item.pool || item.artifact || item.spellStorage || item.charges != null || item.powers?.length || item.sheetEffects?.length ? null : inv.find(stackOk);
    let index;
    if (same) { same.qty = (Number(same.qty) || 0) + (Number(entry.qty) || 1); index = inv.indexOf(same); }
    else { inv.push(entry); index = inv.length - 1; }
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
    if (!opts.quiet) catalogueToast(`Added ${Number(entry.qty) > 1 ? entry.qty + ' × ' : ''}${entry.name} to ${catPlaceName(where)}`);
    if (opts.log && typeof addChronicleEntry === 'function') addChronicleEntry('note', `Gained ${entry.name}.`, { item: entry.catalogId });
    return index;
}
export function catalogueToast(text) {
    if (typeof sheetToast === 'function') sheetToast(text, { ms: 3500 });
    const msg = document.getElementById('catalogue-msg');
    if (msg) msg.textContent = '';
}
export function catPlaceName(place) {
    return typeof inventoryLocationName === 'function' ? inventoryLocationName({ location: place }) : String(place || 'Backpack');
}

// How many and where: the Add buttons read the row's amount box and the window's "Add to" place.
export function catQtyBox(key, def = 1) {
    return `<input type="number" min="1" max="9999" class="stat-input arc-input cat-qty" id="catqty-${key}" value="${def}" aria-label="How many to add" title="How many to add">`;
}
export function catReadQty(key, def = 1) {
    const el = document.getElementById(`catqty-${key}`);
    const n = Math.round(Number(el && el.value));
    return n >= 1 ? Math.min(9999, n) : def;
}
export function catPlace() { return catalogueState.place || 'Backpack'; }
export function setCataloguePlace(v) { catalogueState.place = v || 'Backpack'; }
export function renderCataloguePlace() {
    const sel = document.getElementById('catalogue-place');
    if (!sel) return;
    const places = typeof inventoryPlaces === 'function' ? inventoryPlaces() : [['Backpack', 'Backpack']];
    if (!places.some(p => p[0] === catPlace())) catalogueState.place = 'Backpack';
    patchHtml(sel, places.map(([v, l]) => `<option value="${escapeHtml(v)}" ${v === catPlace() ? 'selected' : ''}>${escapeHtml(l)}</option>`).join(''));
}
// The Add buttons in the catalogue (kind: gear, weapon, armour, magic).
export async function recordMagicCharges(id, opts, variant = null) {
    const x = campaignCatalogue(RC_MAGIC_ITEMS).find(item => item.id === id);
    if (!x) return -1;
    if (id === 'ring_wishes' || (x.charges && !/^\d+$/.test(x.charges))) {
        const result = await notesFormModal({ title: x.name, okText: 'Add', fields: [
            { key: 'charges', label: id === 'ring_wishes' ? 'Wishes remaining' : 'Starting charges per item', wide: true,
                hint: id === 'ring_wishes' ? 'Roll20 · 1–4 one wish, 5–7 two, 8–9 three, 10 four' : 'Roll in Roll20 · ' + x.charges }
        ] });
        if (!result || result === '__delete__') return -1;
        if (!/^\d+$/.test(result.charges)) { await sheetAlert('Enter a whole number of charges.'); return -1; }
        opts.charges = Number(result.charges);
    }
    return addMagicFromCatalogue(id, variant, opts);
}
export function catalogueAdd(kind, id) {
    const opts = { place: catPlace() };
    if (kind === 'gear') { const g = DD_GEAR.find(x => x.id === id); addGearFromCatalogue(id, { ...opts, qty: catReadQty(id, (g && g.pack) || 1) }); }
    else if (kind === 'weapon') addWeaponFromCatalogue(id, { ...opts, qty: catReadQty('w_' + id) });
    else if (kind === 'armour') addArmourFromCatalogue(id, { ...opts, qty: catReadQty(id) });
    else if (kind === 'magic') return recordMagicCharges(id, { ...opts, qty: catReadQty(id) });
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
export function openCatalogue(tab = 'gear', group = '', prepared = false) {
    if (!prepared) {
        inventoryOrigin = null;
        editingDesign = null;
        forgeProjectId = '';
        forgeState = null;
    }
    const keepPlace = document.getElementById('catalogue-modal')?.style.display === 'flex' ? catalogueState.place : 'Backpack';
    catalogueState = { tab, query: '', group, open: null, place: keepPlace };
    const modal = document.getElementById('catalogue-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    const search = document.getElementById('catalogue-search');
    if (search) search.value = '';
    if (tab === 'custom') loadDesigns();
    renderCataloguePlace();
    renderCatalogue();
    if (tab !== 'forge' && search) search.focus();
    const body = document.getElementById('catalogue-body');
    if (body) body.scrollTop = 0;
}
export function closeCatalogue() {
    const modal = document.getElementById('catalogue-modal');
    if (modal) modal.style.display = 'none';
}
if (typeof registerModalCloser === 'function') registerModalCloser('catalogue-modal', closeCatalogue);
export function setCatalogueTab(tab) {
    if (forgeProjectId) { forgeProjectId = ''; forgeState = null; }
    catalogueState.tab = tab; catalogueState.group = ''; catalogueState.open = null;
    if (tab === 'custom') loadDesigns();
    const body = document.getElementById('catalogue-body');
    if (body) body.scrollTop = 0;
    renderCatalogue();
}
export function setCatalogueQuery(q) {
    catalogueState.query = q;
    renderCatalogueBody();
}
export function setCatalogueGroup(g) {
    catalogueState.group = g;
    renderCatalogueBody();
}
export function toggleCatalogueRow(id) {
    catalogueState.open = catalogueState.open === id ? null : id;
    renderCatalogueBody();
}

export function renderCatalogue() {
    const tabs = document.getElementById('catalogue-tabs');
    if (tabs) tabs.style.display = forgeProjectId ? 'none' : '';
    if (tabs) patchHtml(tabs, CATALOGUE_TABS.map(t => `<button type="button" class="${catalogueState.tab === t.id ? 'on' : ''}" data-on-click="setCatalogueTab('${jsStr(t.id)}')">${t.label}</button>`).join(''));
    const filters = document.getElementById('catalogue-filters');
    const search = document.getElementById('catalogue-search');
    if (search) search.style.display = catalogueState.tab === 'forge' ? 'none' : '';
    const placeTool = document.getElementById('catalogue-place-tool');
    if (placeTool) placeTool.style.display = forgeProjectId || catalogueState.tab === 'mounts' ? 'none' : '';
    if (filters) {
        patchHtml(filters, catalogueState.tab === 'magic'
            ? `<select class="stat-input arc-input" style="max-width: 220px;" data-on-change="setCatalogueGroup(this.value)"><option value="">All magic items</option>${Object.entries(MAGIC_GROUPS).map(([k, v]) => `<option value="${k}" ${catalogueState.group === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`
            : '');
    }
    renderCatalogueBody();
}

export function catRow({ id, name, meta, desc, actions, warn = '', tagHtml = '', find = '' }) {
    const open = catalogueState.open === id;
    return `
    <div class="cat-row${open ? ' open' : ''}">
        <div class="cat-row-head">
            <button type="button" class="arc-name" data-on-click="toggleCatalogueRow('${jsStr(id)}')">${escapeHtml(name)}</button>
            ${tagHtml}
            <span class="cat-meta">${meta}</span>
            <span class="cat-actions">${actions}</span>
        </div>
        ${warn ? `<div class="cat-warn">${escapeHtml(warn)}</div>` : ''}
        ${!open && find && catalogueState.query.trim() ? findSnippetHtml(name, [find], catalogueState.query, { cls: 'cat-find' }) : ''}
        ${open ? `<div class="cat-desc">${desc}</div>` : ''}
    </div>`;
}

export function renderCatalogueBody() {
    const body = document.getElementById('catalogue-body');
    if (!body) return;
    const t = catalogueState.tab;
    let html = '';
    if (t === 'gear') html = renderGearTab();
    else if (t === 'weapons') html = renderWeaponsTab();
    else if (t === 'armour') html = renderArmourTab();
    else if (t === 'mounts') html = renderMountsTab();
    else if (t === 'magic') html = renderMagicTab();
    else if (t === 'forge') html = renderForge();
    else if (t === 'custom') html = renderDesigns();
    patchHtml(body, html || '<div class="ledger-note" style="padding: 12px;">Nothing matches.</div>');
}

// ----- Gear -----
export function renderGearTab() {
    return catSearch(DD_GEAR, g => [g.name, g.desc]).map(g => catRow({
        find: g.desc,
        id: g.id, name: g.pack > 1 ? `${g.name} (${g.pack})` : g.name,
        meta: `${fmtWeight(g.weight * g.pack)} · ${escapeHtml(g.costText)}`,
        desc: `${escapeHtml(g.desc)}<div class="arc-source">${escapeHtml(g.source)}</div>`,
        actions: `<button type="button" class="btn btn-sm" data-on-click="forgeGear('${jsStr(g.id)}')">Forge</button>${catQtyBox(g.id, g.pack || 1)}<button type="button" class="btn btn-sm" data-on-click="catalogueAdd('gear', '${jsStr(g.id)}')">Add</button>`,
    })).join('');
}
// opts.qty: how many single pieces (default: the usual bundle, e.g. 20 arrows); opts.place: where.
export function forgeGear(id) {
    const g = DD_GEAR.find(x => x.id === id);
    if (g) openTemplateForge({ ...g, catalogId: g.id });
}
export function addGearFromCatalogue(id, opts = {}) {
    const g = DD_GEAR.find(x => x.id === id); if (!g) return -1;
    const qty = Math.max(1, Math.round(Number(opts.qty) || g.pack || 1));
    return addCatalogueItemToInventory({ catalogId: g.id, name: g.name, category: g.category, qty, weight: g.weight, cost: g.cost, desc: g.desc, source: g.source }, opts);
}

// ----- Weapons -----
export function renderWeaponsTab() {
    const db = window.GlobalWeaponsDatabase || {};
    return Object.values(db).filter(w => catalogueMatches(w.name)).sort((a, b) => a.name.localeCompare(b.name)).map(w => {
        const usable = typeof canCharacterUseWeapon === 'function' ? canCharacterUseWeapon(w, currentCharacter) : true;
        const basic = w.armed?.B || {};
        const typeLabel = { '1h-melee': 'One-handed', '2h-melee': 'Two-handed', versatile: 'One- or two-handed', missile: 'Missile', thrown: 'Thrown' }[w.type] || w.type || '';
        return catRow({
            id: 'w_' + w.id, name: w.name,
            meta: `${fmtWeight(weaponWeight(w))} · ${escapeHtml(w.cost || '—')}`,
            tagHtml: usable ? '' : `<span class="tag" style="color: var(--danger);">Not usable by ${escapeHtml(currentCharacter?.characterClass || 'your class')}</span>`,
            desc: `${escapeHtml(typeLabel)}. Basic mastery: damage ${escapeHtml(basic.damage || '—')}${basic.range ? `, range ${escapeHtml(basic.range)}` : ''}${basic.special ? `, ${escapeHtml(basic.special)}` : ''}. Weapon feats and mastery are on the Combat tab.<div class="arc-source">Dark Dungeons Table 8-2 / Mystara Extra Rules Compendium</div>`,
            actions: `${catQtyBox('w_' + w.id)}<button type="button" class="btn btn-sm" data-on-click="catalogueAdd('weapon', '${jsStr(w.id)}')">Add</button><button type="button" class="btn btn-sm" data-on-click="catalogueEquip('weapon', '${jsStr(w.id)}')">Equip</button><button type="button" class="btn btn-sm" data-on-click="openForgeFor('weapon', '${jsStr(w.id)}')" title="Make a magic one">Enchant</button>`,
        });
    }).join('');
}
export function addWeaponFromCatalogue(weaponId, opts = {}) {
    const w = (window.GlobalWeaponsDatabase || {})[weaponId]; if (!w) return -1;
    const qty = Math.max(1, Math.round(Number(opts.qty) || 1));
    return addCatalogueItemToInventory({ catalogId: 'weapon_' + w.id, weaponId: w.id, name: w.name, category: 'weapon', qty, weight: weaponWeight(w), cost: parseCostGp(w.cost), desc: '' }, opts);
}

// ----- Armour -----
export function renderArmourTab() {
    return catSearch(DD_ARMOUR, a => [a.name, a.desc]).map(a => {
        const isCentaur = currentCharacter && currentCharacter.characterClass === 'Centaur';
        const isPegataur = currentCharacter && currentCharacter.characterClass === 'Pegataur';
        const allowed = a.isShield ? (typeof getArmourRule === 'function' ? getArmourRule(currentCharacter).shields : true)
            : a.centaurOnly ? isCentaur
            : a.pegataurOnly ? isPegataur
            : isCentaur ? false                                   // PC1: a centaur needs barding made for it
            : isPegataur ? false                                  // PC2: so does a pegataur
            : (typeof isArmourAllowed === 'function' ? isArmourAllowed(currentCharacter, a.baseAC) : true);
        return catRow({
            id: a.id, name: a.name, find: a.desc,
            meta: `${a.isShield ? 'AC -1' : `AC ${a.baseAC}`} · ${fmtWeight(a.weight)} · ${fmtCost(a.cost)}`,
            tagHtml: allowed ? '' : `<span class="tag" style="color: var(--danger);">Not usable by ${escapeHtml(currentCharacter?.characterClass || 'your class')}</span>`,
            desc: `${escapeHtml(a.desc)}<div class="arc-source">${escapeHtml(a.source)}${a.centaurOnly || a.pegataurOnly ? '' : ', Table 8-3'}</div>`,
            actions: `${catQtyBox(a.id)}<button type="button" class="btn btn-sm" data-on-click="catalogueAdd('armour', '${jsStr(a.id)}')">Add</button><button type="button" class="btn btn-sm" data-on-click="catalogueEquip('armour', '${jsStr(a.id)}')">Equip</button><button type="button" class="btn btn-sm" data-on-click="openForgeFor('${jsStr(a.isShield ? 'shield' : 'armour')}', '${jsStr(a.id)}')">Enchant</button>`,
        });
    }).join('');
}
export function armourItem(a) {
    return a.isShield
        ? { catalogId: a.id, name: a.name, category: 'equipment', isShield: true, slot: 'offHand', weight: a.weight, cost: a.cost, desc: a.desc }
        : { catalogId: a.id, name: a.name, category: 'equipment', isArmor: true, baseAC: a.baseAC, slot: 'armor', weight: a.weight, cost: a.cost, desc: a.desc, ...(a.centaurOnly ? { centaurOnly: true } : {}), ...(a.pegataurOnly ? { pegataurOnly: true } : {}) };
}
export function addArmourFromCatalogue(id, opts = {}) {
    const a = DD_ARMOUR.find(x => x.id === id); if (!a) return -1;
    const qty = Math.max(1, Math.round(Number(opts.qty) || 1));
    return addCatalogueItemToInventory({ ...armourItem(a), qty }, opts);
}

// ----- Animals and vehicles -----
export function renderMountsTab() {
    return catSearch(Object.entries(DD_MOUNTS), ([, m]) => [m.name, m.note], ([, m]) => m.name).map(([key, m]) => catRow({
        find: m.note,
        id: 'm_' + key, name: m.name,
        meta: `${m.normal.toLocaleString('en-US')} cn${m.speed ? ` · ${m.speed}'/round` : ''} · ${fmtCost(m.cost)}`,
        desc: `${escapeHtml(m.note)} Carries ${m.normal.toLocaleString('en-US')} cn at full speed and up to ${(m.normal * 2).toLocaleString('en-US')} cn at half speed.<div class="arc-source">Dark Dungeons Tables 8-4 and 8-5</div>`,
        actions: `<input type="text" class="stat-input arc-input cat-name-input" id="mount-name-${key}" placeholder="Name"><button type="button" class="btn btn-sm" data-on-click="addMountFromCatalogue('${jsStr(key)}')">Add</button>`,
    })).join('') + `<p class="sub-caption" style="padding: 8px 4px;">Saddles, saddle bags and barding are on the Gear tab. Animals appear under Mounts &amp; Transport, where you can load them.</p>`;
}
export function addMountFromCatalogue(key) {
    if (!currentCharacter || !DD_MOUNTS[key]) return;
    const input = document.getElementById(`mount-name-${key}`);
    const name = (input?.value || '').trim() || DD_MOUNTS[key].name;
    if (!Array.isArray(currentCharacter.mounts)) currentCharacter.mounts = [];
    currentCharacter.mounts.push({ id: 'mount_' + Date.now(), name, type: key, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
    if (typeof syncInventoryUI === 'function') syncInventoryUI();
    if (typeof debouncedSave === 'function') debouncedSave();
    catalogueToast(`Added ${name} (see Mounts & Beasts of Burden)`);
}

// ----- Magic items -----
export function magicUsableNote(item) {
    const by = String(item.usableBy || 'Any');
    if (!currentCharacter || /^any/i.test(by)) return '';
    const cls = currentCharacter.characterClass || '';
    const profiles = typeof getCasterProfiles === 'function' ? getCasterProfiles(currentCharacter) : [];
    const arcane = profiles.some(p => p.type === 'arcane'), divine = profiles.some(p => p.type === 'divine');
    const b = by.toLowerCase();
    const ok = b.includes(cls.toLowerCase()) || (arcane && /magic-user|elves|elf|spellcaster/.test(b)) || (divine && /cleric|spellcaster/.test(b))
        || (!arcane && !divine && /fighter|dwarves|halflings|thieves|mystics|non-spellcaster/.test(b));
    const reminder=warriorItemNote(currentCharacter,item);
    if (reminder) return reminder;
    return ok ? '' : `Usable by: ${by}`;
}
export function renderMagicTab() {
    const g = catalogueState.group;
    let html = '';
    if (g !== 'arms') {
        const list = catSearch(campaignCatalogue(RC_MAGIC_ITEMS).filter(x => !g || x.group === g), x => [x.name, x.desc]);
        if (g && RC_ITEM_RULES[`${g === 'staff' || g === 'rod' ? 'wand' : g}_rules`]) {
            const r = RC_ITEM_RULES[`${g === 'staff' || g === 'rod' ? 'wand' : g}_rules`];
            html += `<details class="arc-rules" style="margin: 6px 4px 10px;"><summary>${escapeHtml(r.name)}</summary><p class="sub-caption">${escapeHtml(r.desc)}</p></details>`;
        }
        html += list.map(x => {
            const variants = Array.isArray(x.variants) && x.variants.length ? `<select class="stat-input arc-input cat-variant" id="var-${x.id}">${x.variants.map((v, i) => `<option value="${i}">${escapeHtml(v.suffix)}</option>`).join('')}</select>` : '';
            const tags = [`<span class="tag">${escapeHtml(MAGIC_GROUPS[x.group] || x.group)}</span>`];
            if (x.cursed) tags.push(`<span class="tag" style="color: var(--danger);">Cursed</span>`);
            if (x.houseRule) tags.push(`<span class="tag" style="color: var(--warn);">House rule</span>`);
            if (x.anyClass) tags.push(`<span class="tag" style="color: var(--info);" title="Not metal armour: any class may wear it on this sheet">Any class</span>`);
            const facts = [x.charges ? `Charges ${escapeHtml(x.charges)}` : '', x.duration ? `Duration ${escapeHtml(x.duration)}` : '', x.usableBy ? `Usable by ${escapeHtml(x.usableBy)}` : '', x.slot ? `Worn: ${escapeHtml(x.slot)}` : ''].filter(Boolean).join(' · ');
            return catRow({
                id: x.id, name: x.name, tagHtml: tags.join(''), find: x.desc,
                meta: `${fmtWeight(x.weight)}${x.cost ? ` · ${fmtCost(x.cost)}` : ''}`,
                warn: magicUsableNote(x),
                desc: `${facts ? `<div class="cat-facts">${facts}</div>` : ''}${escapeHtml(x.desc)}${Array.isArray(x.variants) && x.variants.some(v => v.note) ? `<ul class="cat-variant-notes">${x.variants.map(v => `<li><strong>${escapeHtml(v.suffix)}</strong> ${escapeHtml(v.note || '')}</li>`).join('')}</ul>` : ''}<div class="arc-source">${x.houseRule || (x.source && x.source !== 'Rules Cyclopedia') ? escapeHtml(x.source) : `Rules Cyclopedia p. ${x.page || ''}`}</div>`,
                actions: `<button type="button" class="btn btn-sm" data-on-click="forgeOfficial('${jsStr(x.id)}')">Forge</button>${variants}${x.id === 'misc_bag_of_holding' ? '' : catQtyBox(x.id)}<button type="button" class="btn btn-sm" data-on-click="catalogueAdd('magic', '${jsStr(x.id)}')">Add</button>${(x.slot || x.techWeapon || x.weaponId || ['wand', 'staff', 'rod'].includes(x.group)) ? `<button type="button" class="btn btn-sm" data-on-click="catalogueEquip('magic', '${jsStr(x.id)}')">Equip</button>` : ''}`,
            });
        }).join('');
    }
    if (!g || g === 'arms') {
        const arms = [...RC_ARMS.namedWeapons.map(w => ({ ...w, kind: 'weapon' })), ...RC_ARMS.namedArmour.map(a => ({ ...a, kind: 'armour' }))];
        const armsFound = catSearch(arms, x => [x.name, x.desc]);
        if (g === 'arms') html += `<p class="sub-caption" style="padding: 4px;">The Rules Cyclopedia's magic weapons and armour. To enchant any other weapon (Dark Dungeons and Compendium weapons too) use the Magic forge.</p>`;
        html += armsFound.map(x => {
            const tags = [`<span class="tag">${x.kind === 'weapon' ? 'Weapon' : 'Armour'}</span>`];
            if (x.cursed) tags.push(`<span class="tag" style="color: var(--danger);">Cursed</span>`);
            return catRow({
                id: 'rc_' + x.id, name: x.name, tagHtml: tags.join(''), meta: '', find: x.desc,
                desc: `${escapeHtml(x.desc)}<div class="arc-source">Rules Cyclopedia p. ${x.page || ''}</div>`,
                actions: `<button type="button" class="btn btn-sm" data-on-click="openForgeNamed('${jsStr(x.id)}')">Forge</button>`,
            });
        }).join('');
    }
    return html;
}
export function forgeOfficial(id) { addMagicFromCatalogue(id, null, { template: true }); }
export function addMagicFromCatalogue(id, variantIndex = null, opts = {}) {
    const x = campaignCatalogue(RC_MAGIC_ITEMS).find(i => i.id === id); if (!x) return -1;
    // A bag of holding becomes a container you can put things in.
    if (!opts.template && id === 'misc_bag_of_holding' && typeof addNewBagOfHolding === 'function') {
        addNewBagOfHolding();
        catalogueToast('Added a Bag of Holding (see Bags of Holding)');
        return -1;
    }
    // Charged items are independent; the rest stack.
    const want = Math.max(1, Math.round(Number(opts.qty) || 1));
    if (want > 1 && x.charges) {
        let idx = -1;
        for (let k = 0; k < want; k++) idx = addMagicFromCatalogue(id, variantIndex, { ...opts, qty: 1, quiet: true });
        const v0 = Array.isArray(x.variants) && x.variants.length ? x.variants[variantIndex !== null ? Number(variantIndex) : Number(document.getElementById(`var-${id}`)?.value) || 0] : null;
        catalogueToast(`Added ${want} × ${v0 ? `${x.name} ${v0.suffix}` : x.name} to ${catPlaceName(opts.place || 'Backpack')}`);
        return idx;
    }
    const sel = document.getElementById(`var-${id}`);
    const vi = variantIndex !== null ? Number(variantIndex) : sel ? Number(sel.value) || 0 : 0;
    const v = Array.isArray(x.variants) && x.variants.length ? x.variants[vi] || x.variants[0] : null;
    const item = {
        catalogId: x.id, name: v ? `${x.name} ${v.suffix}` : x.name, group: x.group, magic: true, qty: want,
        category: x.group === 'potion' || x.group === 'scroll' ? 'consumable' : 'equipment',
        weight: x.weight, desc: x.desc, slot: x.slot || undefined, isCursed: Boolean(x.cursed), concentration: Boolean(x.concentration),
        usableBy: x.usableBy, duration: x.duration, page: x.page, source: x.source || 'Rules Cyclopedia',
    };
    if (v && v.armourAC != null) item.armourAC = Number(v.armourAC);
    if (v && v.note) item.desc = `${v.note} ${x.desc}`;
    // Armour, weapons and other catalogue fields carried over as they are (Blackmoor technology).
    ['isArmor', 'baseAC', 'anyClass', 'techWeapon', 'weaponId', 'magicBonus', 'cost', 'saveBonusBy'].forEach(k => { if (x[k] !== undefined) item[k] = x[k]; });
    if (x.category) item.category = x.category;
    if (x.isArmor) delete item.slot;
    const ac = v && v.acBonus != null ? v.acBonus : x.acBonus;
    const sv = v && v.saveBonus != null ? v.saveBonus : x.saveBonus;
    if (ac) item.acBonus = Number(ac);
    if (sv) item.saveBonus = Number(sv);
    if (x.charges || x.id === 'ring_wishes') {
        item.chargesRule = x.id === 'ring_wishes' ? '1d10: 1-4 = 1, 5-7 = 2, 8-9 = 3, 10 = 4 wishes' : x.charges;
        if (/^\d+$/.test(String(x.charges))) item.charges = Number(x.charges);
        else if (opts.charges != null) item.charges = opts.charges;
    }
    if (opts.template) { openTemplateForge(item); return -1; }
    return addCatalogueItemToInventory(item, opts);
}

// ---------------------------------------------------------------------------
// Magic forge (RC Chapter 16 rules on any base item)
// ---------------------------------------------------------------------------
export function defaultForge(kind = 'weapon', baseId = '') {
    const db = window.GlobalWeaponsDatabase || {};
    const first = { weapon: baseId || (db.sword_normal ? 'sword_normal' : Object.keys(db)[0]), missile: baseId || 'dd_arrows', armour: baseId || 'dd_chain', shield: 'dd_shield' }[kind];
    return { kind, rule: campaignRule('pricing') || enchantRule(), base: first, bonus: 1, enemy: '', enemyBonus: 2, returning: false, talents: [], qty: kind === 'missile' ? 10 : 1, intelligent: false, int: 7, ego: 5, alignment: 'Neutral', languages: '', primary: [], extraordinary: [], name: '', powers: [] };
}
export function openForgeFor(kind, baseId) {
    inventoryOrigin = null;
    editingDesign = null;
    forgeState = defaultForge(kind, baseId);
    catalogueState.tab = 'forge';
    renderCatalogue();
}
export function forgeBaseForNamed(x) {
    const db = window.GlobalWeaponsDatabase || {};
    if (x.kind === 'armour') {
        const name = String(x.base || '').toLowerCase();
        if (name === 'shield') return { kind: 'shield', base: 'dd_shield' };
        const a = DD_ARMOUR.find(a => !a.isShield && a.name.toLowerCase().startsWith(name.split(' ')[0]));
        return a && !/\+/.test(x.base) ? { kind: 'armour', base: a.id } : null;
    }
    const b = String(x.base || '');
    const miss = { Arrow: 'dd_arrows', Quarrel: 'dd_bolts', 'Sling Stone': 'dd_pellets' }[b];
    if (miss) return { kind: 'missile', base: miss };
    const w = Object.values(db).find(w => w.name.toLowerCase() === b.toLowerCase() || w.name.toLowerCase().replace(/s$/, '') === b.toLowerCase());
    return w ? { kind: 'weapon', base: w.id } : null;
}
export function openForgeNamed(id) {
    /** @type {any} */
    const x = [...RC_ARMS.namedWeapons.map(w => ({ ...w, kind: 'weapon' })), ...RC_ARMS.namedArmour.map(a => ({ ...a, kind: 'armour' }))].find(i => i.id === id);
    if (!x) return;
    const b = forgeBaseForNamed(x); if (!b) return openTemplateForge(x);
    inventoryOrigin = null;
    editingDesign = null;
    forgeState = defaultForge(b.kind, b.base);
    forgeState.name = x.name;
    forgeState.notes = x.desc || '';
    if (Number.isFinite(Number(x.bonus)) && x.bonus) forgeState.bonus = Number(x.bonus);
    if (x.cursed && forgeState.bonus > 0) forgeState.bonus = -forgeState.bonus;
    if (x.enemy) {
        const e = RC_ARMS.enemyBonuses.find(e => e.id === x.enemy || e.name.toLowerCase().includes(String(x.enemy).toLowerCase()));
        if (e) { forgeState.enemy = e.id; forgeState.enemyBonus = Math.max(1, (Number(x.enemyBonus) || 0) - (Number(x.bonus) || 0)); }
    }
    if (x.quantity) forgeState.qty = 10;
    catalogueState.tab = 'forge';
    renderCatalogue();
}
export function forgeSet(field, value) {
    if (!forgeState) forgeState = defaultForge();
    if (field === 'kind') {
        inventoryOrigin = null;
        const old = forgeState;
        forgeState = value === 'item' ? defaultForgeItem() : defaultForge(value);
        const powers = old.powers.filter(p => p.name || p.text || p.conditions);
        if (powers.length) forgeState.powers = powers;
        Object.assign(forgeState, { name: old.name, notes: old.notes || '', sheetEffects: old.sheetEffects, options: old.options, madeBefore: old.madeBefore });
    }
    else if (field === 'base') {
        forgeState.base = value;
        forgeState.baseCost = '';
        if (!forgeIsThrowable(forgeBase())) forgeState.returning = false;
    }
    else if (field === 'customAC') forgeState.customAC = Math.min(9, Math.max(-5, Number(value) || 0));
    else if (['customWeight', 'customPrice', 'customRange'].includes(field)) forgeState[field] = Math.max(0, Number(value) || 0);
    else if (field === 'qty') forgeState.qty = Math.max(1, Math.floor(Number(value) || 1));
    else if (['bonus', 'enemyBonus', 'int', 'ego'].includes(field)) forgeState[field] = Number(value) || 0;
    else if (['returning', 'intelligent'].includes(field)) forgeState[field] = Boolean(value);
    else forgeState[field] = value;
    renderCatalogueBody();
}
export function forgeToggle(list, id, on) {
    if (!forgeState) return;
    forgeState[list] = forgeState[list].filter(x => x !== id);
    if (on) forgeState[list].push(id);
    renderCatalogueBody();
}
export function forgeBase(f = forgeState) {
    if (f.base === 'custom') {
        const armour = f.kind === 'armour' ? { baseAC: Number(f.customAC ?? 5) } : null;
        return { name: f.customName || (armour ? 'Custom armour' : 'Custom weapon'),
            price: Number(f.customPrice || 0), weight: Number(f.customWeight || 0), armour };
    }
    const db = window.GlobalWeaponsDatabase || {};
    if (f.kind === 'weapon') { const w = db[f.base]; return w ? { name: w.name, weight: weaponWeight(w), price: parseCostGp(w.cost), weapon: w } : null; }
    if (f.kind === 'missile') { const g = DD_GEAR.find(x => x.id === f.base); const m = FORGE_MISSILES.find(x => x.id === f.base); return g ? { name: m.plural, single: m.name, weight: g.weight, price: g.cost, gear: g } : null; }
    const a = DD_ARMOUR.find(x => x.id === f.base);
    return a ? { name: a.name, weight: a.weight, price: a.cost, armour: a } : null;
}
export function forgeIsSword(base) {
    return Boolean(base && base.weapon && /^sword/i.test(base.weapon.name));
}
export function forgeIsThrowable(base) {
    if (!base || !base.weapon) return false;
    const w = base.weapon;
    return w.type === 'thrown' || /axe, hand|dagger|hammer|javelin|spear|bola|net|trident/i.test(w.name) || Boolean(w.armed?.B?.range && w.type !== 'missile');
}
export function forgeResult(f = forgeState) {
    const base = forgeBase(f);
    if (!base) return null;
    const bonus = Number(f.bonus) || 0;
    const sign = n => (n >= 0 ? `+${n}` : `${n}`);
    const enemy = f.enemy ? RC_ARMS.enemyBonuses.find(e => e.id === f.enemy) : null;
    const talentList = f.kind === 'missile' ? RC_ARMS.missileTalents : (f.kind === 'weapon' ? RC_ARMS.weaponTalents : RC_ARMS.armourPowers);
    const talents = f.talents.map(id => talentList.find(t => t.id === id)).filter(Boolean);
    const sword = forgeIsSword(base);
    let name = `${f.kind === 'missile' ? base.plural || base.name : base.name} ${sign(bonus)}`;
    if (enemy && bonus > 0 && f.kind === 'weapon') name += `, ${sign(bonus + f.enemyBonus)} ${enemy.name.replace(/^vs\.\s*/i, 'vs. ')}`;
    if (bonus < 0) name += ' (cursed)';
    if (f.returning && f.kind === 'weapon') name += ', returning';
    if (talents.length) name += ` (${talents.map(t => t.name).join(', ')})`;
    // RC enchantment cost (initial x bonus, enemy bonus at half, talents/powers priced by the DM).
    const isArmour = f.kind === 'armour' || f.kind === 'shield';
    const priced = f.base === 'dagger' ? window.GlobalWeaponsDatabase?.sword_short : base.weapon;
    const stats = f.base === 'custom' ? { damage: f.customDamage || '', range: Number(f.customRange || 0) } : weaponEnchantStats(priced);
    const figures = enchantFigures({
        kind: isArmour ? 'armour' : 'weapon', rule: f.rule,
        price: priced ? parseCostGp(priced.cost) : base.price, enc: priced ? weaponWeight(priced) : base.weight,
        ac: base.armour?.baseAC ?? 0, ...stats
    });
    const raw = figures.raw;
    const calculated = Math.max(isArmour ? 3000 : 100, Math.ceil(raw / 10) * 10);
    const initial = f.baseCost === '' || f.baseCost == null ? calculated : Math.max(0, Math.round(Number(f.baseCost) || 0));
    const abs = Math.abs(bonus);
    let cost = initial * abs;
    if (enemy && bonus > 0 && f.kind === 'weapon') cost += initial * 0.5 * f.enemyBonus;
    const descParts = [];
    if (bonus > 0) descParts.push(isArmour ? `${sign(bonus)} magic: improves AC by ${bonus}${f.kind === 'shield' ? ' (on top of the shield\'s normal 1)' : ''}.` : `${sign(bonus)} to attack and damage rolls.`);
    if (bonus < 0) descParts.push(isArmour ? `Cursed: worsens AC by ${abs} once the wearer first fights; cannot be removed without remove curse.` : `Cursed: ${sign(bonus)} to attack and damage; the owner is compelled to keep and use it (remove curse needed to be rid of it).`);
    if (enemy && bonus > 0 && f.kind === 'weapon') descParts.push(`${sign(bonus + f.enemyBonus)} in total against ${enemy.name.replace(/^vs\.\s*/i, '')}: ${enemy.desc}`);
    if (f.returning && f.kind === 'weapon') descParts.push('Returning: when thrown it flies back to the thrower\'s hand at the end of the round, hit or miss.');
    if (f.kind === 'missile') descParts.push('Each missile loses its magic when fired, hit or miss. A magic launcher\'s bonus adds to the missile\'s.');
    talents.forEach(t => descParts.push(`${t.name}: ${t.desc}`));
    let intel = null;
    if (sword && f.intelligent) {
        const comm = f.int >= 10 ? 'speech' : 'empathy';
        const prim = f.primary.map(id => RC_ARMS.swordPowers.primary.find(p => p.id === id)).filter(Boolean);
        const extra = f.extraordinary.map(id => RC_ARMS.swordPowers.extraordinary.find(p => p.id === id)).filter(Boolean);
        intel = { int: f.int, ego: f.ego, alignment: f.alignment, communication: comm, languages: f.languages, primary: prim.map(p => p.name), extraordinary: extra.map(p => p.name) };
        descParts.push(`Intelligent sword: Int ${f.int}, Ego ${f.ego}, ${f.alignment}, communicates by ${comm}${f.languages ? `; languages: ${f.languages}` : ''}.`);
        prim.forEach(p => descParts.push(`${p.name}: ${p.desc}`));
        extra.forEach(p => descParts.push(`${p.name}: ${p.desc}`));
    }
    // Extra powers: spell effects added to the total cost (Rules Cyclopedia: "Adding Magical Powers").
    const ps = forgePowersSummary(f.powers);
    ps.list.forEach(x => descParts.push(`Power: ${forgePowerDesc(x.p, x.c)}`));
    const enchantCost = Math.round(cost) + Math.max(0, Number(f.extraCost) || 0);
    if (f.notes) descParts.push(f.notes);
    const totalCost = enchantCost + ps.total;
    return { base, calculated, formula: figures.text, name: (f.name || '').trim() || name, autoName: name, cost: totalCost, enchantCost, powersCost: ps.total, powers: ps.list, initial, desc: descParts.join(' '), talents, enemy, intel, sword, isArmour };
}
function forgeDesign() {
    const f = forgeState;
    const item = buildForgeItem();
    const kind = f.kind === 'item' ? 'item' : ['armour', 'shield'].includes(f.kind) ? 'armour' : 'weapon';
    const checks = [];
    if (kind !== 'item' && f.bonus) checks.push({ label: 'Enchantment', level: Math.abs(f.bonus), base: true });
    for (const p of f.powers.filter(forgePowerValid)) checks.push({ label: p.name.trim(), level: p.level });
    const draft = JSON.parse(JSON.stringify(f));
    const cost = item.enchantCost * (item.qty || 1);
    const quote = item.creation || creationQuote(f, cost);
    const days = quote.days;
    return { kind, name: item.name, madeBefore: Boolean(f.madeBefore), forge: { item, draft, cost, checks, days } };
}

function currentForgeProject() {
    return forgeProjectId && arcanaState().research.find(p => p.id === forgeProjectId && p.status === 'active');
}

export function saveForgeProject() {
    const project = currentForgeProject();
    if (forgeProjectId && !project) return;
    const design = forgeDesign();
    if (forgeState.powers.some(p => !forgePowerValid(p))) return;
    if (project) {
        if (project.forge.upgrade && design.forge.item.container) { sheetToast('A container must be created separately.'); return; }
        if (project.forge.upgrade) design.forge.upgrade = project.forge.upgrade;
        if ((project.gold || 0) !== (project.days >= design.forge.days ? design.forge.cost : Math.min(design.forge.cost, 1000 * Math.max(0, project.days - 7)))) {
            sheetToast('This price changes the amount due for days already worked. Reduce days worked before changing the price.');
            return;
        }
        if (project.plan && JSON.stringify(project.forge.checks)!==JSON.stringify(design.forge.checks))
            delete project.plan.checkNotes;
        delete project.passedChecks;
        Object.assign(project, design);
        arcanaSave();
    } else {
        if (inventoryOrigin && !design.forge.item.container) {
            if (!currentCharacter.inventory.includes(inventoryOrigin) || Number(inventoryOrigin.qty ?? 1) !== 1) {
                sheetToast('For an upgrade project, start with a single inventory item.');
                return;
            }
            design.forge.upgrade = forgeTarget(inventoryOrigin);
        }
        addResearchProject(design.kind, design);
    }
    closeCatalogue();
    sheetToast(project ? 'Arcana project updated.' : 'Project started in Arcana. Record the result there after rolling in Roll20.');
}

function forgeReview() {
    const f = forgeState;
    const design = forgeDesign();
    const { item, cost, checks } = design.forge;
    const canTrack = isArcaneCharacter() && warriorResearchAllowed(currentCharacter);
    const calc = canTrack ? researchCalc({ material: 3, ...currentForgeProject(), ...design })
        : { days: 7 + Math.ceil(cost / 1000), warnings: [], chances: [] };
    const chances = canTrack ? calc.chances : checks.map(c => ({ label: c.label, pct: forgeChance(c.level) }));
    const needsCharges = f.original?.chargesRule && f.options?.pool && !Number(f.options.maximum);
    const valid = !needsCharges && (checks.length || f.original || f.kind !== 'item' || f.sheetEffects?.length || f.options?.container || f.options?.artifact || f.options?.stored || f.options?.spellCapacity) && f.powers.every(forgePowerValid);
    const upgrade = (inventoryOrigin || currentForgeProject()?.forge?.upgrade) && !item.container;
    const quote = item.creation || { materials: 0, labour: 0 };
    const gp = n => n.toLocaleString('en-US') + ' gp';
    return `${forgeFields(f, 'special')}
        ${forgeFields(f, 'creation')}
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">Review &amp; save</span></div>
        ${quote.materials || quote.labour ? `<p class="sub-caption">Materials ${gp(quote.materials)} · Labour ${gp(quote.labour)}${f.options.price ? ' · DM total overrides estimate' : ''}</p>` : ''}
        <div class="tally">
            <span>Cost${item.qty > 1 ? ` for ${item.qty}` : ''} <strong>${gp(cost)}</strong></span>
            <span>Work <strong>${design.forge.days} days</strong></span>
            <span>Estimated value <strong>${gp(cost * 2)}</strong></span>
        </div>
        ${canTrack && f.powers.length ? `<label class="arc-check"><input type="checkbox" ${f.madeBefore ? 'checked' : ''} data-on-change="forgeSet('madeBefore', this.checked)"> Made this kind before (common spell chance)</label>` : ''}
        ${valid ? `<p class="sub-caption">${escapeHtml(item.desc)}</p>
        ${chances.length ? `<p class="sub-caption">Roll in Roll20, in order · ${chances.map(c => `${escapeHtml(c.label)} ${c.pct}%`).join(' · ')}</p>` : '<p class="sub-caption">No spell checks specified. Enter any agreed price under Creation.</p>'}
        ${canTrack ? calc.warnings.map(w => `<p class="sub-caption">${escapeHtml(w)}</p>`).join('') : ''}
        <div class="arc-actions">
            ${editingDesign ? '<button type="button" class="btn btn-sm btn-accent" data-on-click="saveForgeDesign(true)">Update design</button>' : ''}
            <button type="button" class="btn btn-sm" data-on-click="saveForgeDesign()">${editingDesign ? 'Save as new design' : 'Save to My items'}</button>
            ${canTrack ? `<button type="button" class="btn btn-sm btn-accent" data-on-click="saveForgeProject()">${forgeProjectId ? 'Update project' : upgrade ? 'Start upgrade project' : 'Start Arcana project'}</button>` : ''}
            ${!forgeProjectId && inventoryOrigin && !item.container ? '<button type="button" class="btn btn-sm" data-on-click="upgradeForgeItem()">Upgrade original</button>' : ''}
            ${!forgeProjectId && item.artifact && !item.container ? '<button type="button" class="btn btn-sm" data-on-click="forgeArtifact()">Add &amp; edit artifact</button>' : ''}
            ${forgeProjectId ? '' : `<button type="button" class="btn btn-sm" data-on-click="addForgedItem()">Add to inventory now</button>
            ${item.container ? '' : f.kind === 'item' ? '<button type="button" class="btn btn-sm" data-on-click="forgeAddAndSetUp()">Add &amp; set up</button>' : f.kind === 'missile' ? '' : `<button type="button" class="btn btn-sm" data-on-click="catalogueEquip('forge')">Add &amp; equip</button>`}`}
        </div>
        ${upgrade ? '<p class="sub-caption">An upgrade project replaces the original on success. Keep it in inventory. Check the full price above and enter the agreed upgrade cost under Creation. Add to inventory makes a separate copy.</p>' : canTrack ? '<p class="sub-caption">Projects track work and expenses on the calendar. Only a successful project adds an item. Adding directly skips research and payment.</p>' : ''}` : needsCharges ? '<p class="ledger-note">Enter maximum charges from Roll20 in Charges &amp; usage. Leave starting charges blank for a full pool.</p>' : '<p class="ledger-note">Name each power to finish, or remove unused powers.</p>'}`;
}

export function renderForge() {
    if (!forgeState) forgeState = defaultForge();
    if (forgeState.kind === 'item') return renderForgeItem();
    const f = forgeState;
    const db = window.GlobalWeaponsDatabase || {};
    const r = forgeResult();
    const kinds = [['weapon', 'Weapon'], ['missile', 'Missiles'], ['armour', 'Armour'], ['shield', 'Shield'], ['item', 'Other item']];
    let baseOpts = '';
    if (f.kind === 'weapon') baseOpts = Object.values(db).filter(w => !/^(oil|holy|rock)/.test(w.id)).sort((a, b) => a.name.localeCompare(b.name)).map(w => `<option value="${w.id}" ${f.base === w.id ? 'selected' : ''}>${escapeHtml(w.name)}</option>`).join('');
    if (f.kind === 'missile') baseOpts = FORGE_MISSILES.map(m => `<option value="${m.id}" ${f.base === m.id ? 'selected' : ''}>${escapeHtml(m.plural)}</option>`).join('');
    if (f.kind === 'armour') baseOpts = DD_ARMOUR.filter(a => !a.isShield).map(a => `<option value="${a.id}" ${f.base === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (AC ${a.baseAC})</option>`).join('');
    if (f.kind === 'shield') baseOpts = '<option value="dd_shield" selected>Shield</option>';
    if (['weapon', 'armour'].includes(f.kind)) baseOpts += `<option value="custom" ${f.base === 'custom' ? 'selected' : ''}>Custom base</option>`;
    const customField = (key, label, type = 'number', fallback = '') => `<label class="arc-field"><span class="eyebrow">${label}</span><input class="stat-input arc-input" type="${type}" value="${escapeHtml(f[key] ?? fallback)}" data-on-change="forgeSet('${jsStr(key)}', this.value)"></label>`;
    const bonusOpts = [0, 1, 2, 3, 4, 5, -1, -2, -3, -4, -5].map(b => `<option value="${b}" ${f.bonus === b ? 'selected' : ''}>${b >= 0 ? '+' + b : b + ' (cursed)'}</option>`).join('');
    const isArm = f.kind === 'armour' || f.kind === 'shield';
    const talentList = f.kind === 'missile' ? RC_ARMS.missileTalents : (f.kind === 'weapon' ? RC_ARMS.weaponTalents : RC_ARMS.armourPowers);
    const talentLabel = f.kind === 'missile' ? 'Missile talents' : (f.kind === 'weapon' ? 'Talents' : 'Special powers');
    const talentsHtml = talentList.map(t => `<label class="arc-check cat-talent" title="${escapeHtml(t.desc)}"><input type="checkbox" ${f.talents.includes(t.id) ? 'checked' : ''} data-on-change="forgeToggle('talents', '${jsStr(t.id)}', this.checked)"> ${escapeHtml(t.name)}</label>`).join('');
    const sword = r && r.sword;
    const intelHtml = sword ? `
        <div class="arc-sub-head"><label class="arc-check"><input type="checkbox" ${f.intelligent ? 'checked' : ''} data-on-change="forgeSet('intelligent', this.checked)"> Intelligent sword</label><span class="eyebrow">swords only</span></div>
        ${f.intelligent ? `
        <div class="arc-fields">
            <label class="arc-field arc-narrow"><span class="eyebrow">Intelligence</span><select class="stat-input arc-input" data-on-change="forgeSet('int', this.value)">${[7, 8, 9, 10, 11, 12].map(i => `<option ${f.int === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
            <label class="arc-field arc-narrow"><span class="eyebrow">Ego</span><input type="number" min="1" max="12" class="stat-input arc-input" value="${f.ego}" data-on-change="forgeSet('ego', this.value)"></label>
            <label class="arc-field arc-narrow"><span class="eyebrow">Alignment</span><select class="stat-input arc-input" data-on-change="forgeSet('alignment', this.value)">${['Lawful', 'Neutral', 'Chaotic'].map(a => `<option ${f.alignment === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
            <label class="arc-field"><span class="eyebrow">Languages</span><input type="text" class="stat-input arc-input" value="${escapeHtml(f.languages)}" placeholder="Int 10+ speaks" data-on-change="forgeSet('languages', this.value)"></label>
        </div>
        <div class="eyebrow" style="margin-top: 6px;">Primary powers</div>
        <div class="cat-talents">${RC_ARMS.swordPowers.primary.map(t => `<label class="arc-check cat-talent" title="${escapeHtml(t.desc)}"><input type="checkbox" ${f.primary.includes(t.id) ? 'checked' : ''} data-on-change="forgeToggle('primary', '${jsStr(t.id)}', this.checked)"> ${escapeHtml(t.name)}</label>`).join('')}</div>
        <div class="eyebrow" style="margin-top: 6px;">Extraordinary powers</div>
        <div class="cat-talents">${RC_ARMS.swordPowers.extraordinary.map(t => `<label class="arc-check cat-talent" title="${escapeHtml(t.desc)}"><input type="checkbox" ${f.extraordinary.includes(t.id) ? 'checked' : ''} data-on-change="forgeToggle('extraordinary', '${jsStr(t.id)}', this.checked)"> ${escapeHtml(t.name)}</label>`).join('')}</div>
        <details class="arc-rules"><summary>Intelligent swords</summary><p class="sub-caption">${escapeHtml(RC_ARMS.intelligentSwords)}</p></details>` : ''}` : '';
    return `
    <div class="cat-forge">
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">1. Base item</span><button type="button" class="btn btn-sm" data-on-click="chooseForgeTemplate()">Create from existing item</button></div>
        <div class="arc-fields">
            <label class="arc-field arc-narrow"><span class="eyebrow">Kind</span><select class="stat-input arc-input" data-on-change="forgeSet('kind', this.value)">${kinds.map(([k, l]) => `<option value="${k}" ${f.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="arc-field"><span class="eyebrow">Base item</span><select class="stat-input arc-input" data-on-change="forgeSet('base', this.value)">${baseOpts}</select></label>
            <label class="arc-field arc-narrow"><span class="eyebrow">Bonus</span><select class="stat-input arc-input" data-on-change="forgeSet('bonus', this.value)">${bonusOpts}</select></label>
            <label class="arc-field"><span class="eyebrow">Pricing</span><select class="stat-input arc-input" data-on-change="forgeSet('rule', this.value)"><option value="revised" ${f.rule === 'revised' ? 'selected' : ''}>House rule</option><option value="gaz3" ${f.rule === 'gaz3' ? 'selected' : ''}>GAZ3 / Compendium</option></select></label>
            ${f.kind === 'missile' ? `<label class="arc-field arc-narrow"><span class="eyebrow">How many</span><input type="number" min="1" class="stat-input arc-input" value="${f.qty}" data-on-change="forgeSet('qty', this.value)"></label>` : ''}
        </div>
        ${f.base === 'custom' ? `<div class="arc-fields">
            ${customField('customName', 'Base name', 'text')}
            ${customField('customPrice', 'Price (gp)')}
            ${customField('customWeight', 'Weight (cn)')}
            ${isArm ? customField('customAC', 'Base AC', 'number', '5') : customField('customDamage', 'Damage', 'text') + customField('customRange', 'Long range')}
        </div>` : ''}
        ${f.kind === 'weapon' ? `
        <div class="arc-fields">
            <label class="arc-field"><span class="eyebrow">Extra bonus against</span><select class="stat-input arc-input" data-on-change="forgeSet('enemy', this.value)"><option value="">None</option>${RC_ARMS.enemyBonuses.map(e => `<option value="${e.id}" ${f.enemy === e.id ? 'selected' : ''}>${escapeHtml(e.name)}</option>`).join('')}</select></label>
            ${f.enemy ? `<label class="arc-field arc-narrow"><span class="eyebrow">Extra</span><select class="stat-input arc-input" data-on-change="forgeSet('enemyBonus', this.value)">${[1, 2, 3, 4, 5].map(b => `<option value="${b}" ${f.enemyBonus === b ? 'selected' : ''}>+${b}</option>`).join('')}</select></label>` : ''}
            ${f.kind === 'weapon' && forgeIsThrowable(r && r.base) ? `<label class="arc-check"><input type="checkbox" ${f.returning ? 'checked' : ''} data-on-change="forgeSet('returning', this.checked)"> Returning (thrown)</label>` : ''}
        </div>` : ''}
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">${talentLabel}</span><span class="eyebrow">hover for the rules</span></div>
        <div class="cat-talents">${talentsHtml}</div>
        ${intelHtml}
        ${f.original ? `<p class="sub-caption">Based on ${escapeHtml(f.original.name)}. Original properties are kept. Add new powers below.${f.original.chargesRule ? ' Enter Roll20 charges under Charges &amp; usage · ' + escapeHtml(f.original.chargesRule) : ''}</p>` : ''}
        ${forgeFields(f, 'base')}
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">2. Magical properties</span></div>
        ${itemEffectsHtml('forge', f)}
        ${forgePowersHtml(f, { arms: true })}
        ${r ? `
        <div class="arc-panel">
            <div class="arc-fields"><label class="arc-field"><span class="eyebrow">Name</span><input type="text" class="stat-input arc-input" value="${escapeHtml(f.name || '')}" placeholder="${escapeHtml(r.autoName)}" data-on-change="forgeSet('name', this.value)"></label></div>
            <div class="arc-fields">
                <label class="arc-field"><span class="eyebrow">DM cost per +1 (gp)</span><input type="number" min="0" value="${escapeHtml(f.baseCost ?? '')}" placeholder="${r.calculated}" class="stat-input arc-input" data-on-change="forgeSet('baseCost', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Talents &amp; other costs (gp per item)</span><input type="number" min="0" value="${escapeHtml(f.extraCost ?? '')}" placeholder="DM price" class="stat-input arc-input" data-on-change="forgeSet('extraCost', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Notes</span><input class="stat-input arc-input" value="${escapeHtml(f.notes || '')}" data-on-change="forgeSet('notes', this.value)"></label>
            </div>
            <p class="sub-caption">${escapeHtml(r.formula)} · ${r.calculated.toLocaleString('en-US')} gp per +1 before overrides</p>
            <p class="sub-caption">Each · ${fmtWeight(r.base.weight)} · Enchantment including extras ${r.enchantCost.toLocaleString('en-US')} gp · Powers ${r.powersCost.toLocaleString('en-US')} gp</p>
            ${forgeReview()}
        </div>` : ''}
        <details class="arc-rules"><summary>${isArm ? 'Magic armour rules' : (f.kind === 'missile' ? 'Magic missile rules' : 'Magic weapon rules')}</summary><p class="sub-caption">${escapeHtml(isArm ? RC_ARMS.armourRules : (f.kind === 'missile' ? RC_ARMS.missileRules : RC_ARMS.swordRules + ' ' + RC_ARMS.miscWeaponRules))}</p></details>
        <details class="arc-rules"><summary>Enchantment costs</summary><p class="sub-caption">${escapeHtml(RC_ARMS.enchantmentRules)}</p></details>
    </div>`;
}
export function addForgedItem() {
    if (forgeState && forgeState.kind === 'item') { return currentCharacter ? addForgedMiscItem() : -1; }
    const item = buildForgeItem();
    return item ? addCatalogueItemToInventory(item, { place: catPlace() }) : -1;
}

export function buildForgeItem(f = forgeState) {
    return finishForgeItem(f, forgeCoreItem(f));
}
function forgeCoreItem(f) {
    if (f.kind === 'item') return buildForgeMisc(f);
    const r = forgeResult(f); if (!r || !currentCharacter) return null;
    const bonus = Number(f.bonus) || 0;
    const item = {
        catalogId: 'forge', name: r.name, magic: true, magicBonus: bonus, isCursed: bonus < 0, desc: r.desc,
        cost: r.cost * 2, enchantCost: r.cost, source: 'Rules Cyclopedia (magic forge)',
    };
    if (f.kind === 'weapon') Object.assign(item, { category: 'weapon', ...(f.base === 'custom' ? {} : { weaponId: f.base }), weight: r.base.weight });
    if (f.kind === 'missile') Object.assign(item, { category: 'ammo', qty: Math.max(1, f.qty), weight: r.base.weight, ammoFor: f.base });
    if (f.kind === 'armour') Object.assign(item, { category: 'equipment', isArmor: true, baseAC: r.base.armour.baseAC, slot: 'armor', weight: r.base.weight });
    if (f.kind === 'shield') Object.assign(item, { category: 'equipment', isShield: true, slot: 'offHand', weight: r.base.weight });
    if (r.enemy && bonus > 0 && f.kind === 'weapon') item.enemyBonus = { id: r.enemy.id, name: r.enemy.name.replace(/^vs\.\s*/i, ''), bonus: bonus + f.enemyBonus };
    if (r.talents.length) item.talents = r.talents.map(t => t.name);
    if (f.returning && f.kind === 'weapon') item.returning = true;
    if (r.intel) item.intelligence = r.intel;
    if (r.powers && r.powers.length) item.powers = forgeItemPowers(r.powers);
    if (f.sheetEffects?.length) item.sheetEffects = JSON.parse(JSON.stringify(f.sheetEffects));
    applyForgeCharges(item);
    return item;
}


// ---------------------------------------------------------------------------
// Other magic items (Rules Cyclopedia, Making Magical Items: miscellaneous items).
// Initial cost 1,000 gp per spell level; charges cost 10% of that each, permanence 5 times it;
// usable N times an hour/day/week/month: initial cost -20/25/30/35%, then 30 + N charges.
// Chance of success per spell: (Int + level) x 2 - 3 x spell level. Time: 1 week + 1 day per 1,000 gp.
export const FORGE_ITEM_TYPES = [
    { id: 'misc', label: 'Miscellaneous' }, { id: 'ring', label: 'Ring' },
    { id: 'wand', label: 'Wand' }, { id: 'staff', label: 'Staff' }, { id: 'rod', label: 'Rod' },
    { id: 'potion', label: 'Potion' }, { id: 'scroll', label: 'Scroll' },
];
export const FORGE_PERIODS = [{ id: 'hour', label: 'an hour', cut: 0.20 }, { id: 'day', label: 'a day', cut: 0.25 }, { id: 'week', label: 'a week', cut: 0.30 }, { id: 'month', label: 'a month', cut: 0.35 }];
// ---------------------------------------------------------------------------
// Powers: each is a spell effect, a known spell, a custom spell or an effect of your own priced at the
// spell level the DM agrees. Each has its own use (permanent, charges, or so many times per period),
// so an item can carry several powers that work differently (a ring: permanent protection and
// invisibility three times a day). Rules Cyclopedia, Chapter 16, Making Magical Items.
// ---------------------------------------------------------------------------
export function blankForgePower(prev) {
    return { name: '', level: 1, text: '', use: prev ? prev.use : 'permanent', charges: prev ? prev.charges : 20, uses: prev ? prev.uses : 1,
             period: prev ? prev.period : 'day', restrict: 0, nonRecharge: false };
}
export function defaultForgeItem() {
    return { kind: 'item', type: 'misc', object: '', weight: 10, name: '', powers: [blankForgePower()], cursed: false, notes: '' };
}
// Names for the effect box: the spell lists, the character's own custom spells and spells researched in Arcana.
export function forgeEffectNames() {
    const seen = new Map();
    const add = (name, level, tag) => { const n = String(name || '').trim(); const l = Number(level); if (n && l >= 1 && l <= 9 && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), [n, l, tag]); };
    const book = currentCharacter?.spellbook || {};
    (Array.isArray(book.customSpells) ? book.customSpells : []).forEach(s => add(s && s.name, s && s.level, 'your spell'));
    (Array.isArray(currentCharacter?.arcana?.research) ? currentCharacter.arcana.research : []).forEach(p => { if (p && p.kind === 'spell') add(p.name, p.level, 'researched'); });
    Object.values(window.GlobalSpellsDatabase || {}).forEach(s => add(s && s.name, s && s.level, ''));
    return [...seen.values()].sort((a, b) => a[0].localeCompare(b[0]));
}
// The maker's ability: Intelligence, or Wisdom for a cleric (or any divine caster).
export function forgeMakerScore() {
    const ch = currentCharacter || /** @type {Character} */ ({});
    const divine = typeof hasDivineCasting === 'function' ? hasDivineCasting(ch) && ClassesDatabase[ch.characterClass]?.casterType !== 'arcane' : ch.characterClass === 'Cleric';
    const key = divine ? 'wisdom' : 'intelligence';
    const score = Number(typeof getEffectiveScore === 'function' ? getEffectiveScore(ch, key) : ch.abilities?.[key]?.score) || 10;
    return { key, label: divine ? 'Wis' : 'Int', score, lvl: Number(ch.level) || 1 };
}
export function forgeChance(level) {
    const m = forgeMakerScore();
    return Math.max(0, Math.min(100, (m.score + m.lvl) * 2 - 3 * Number(level)));
}
export function forgePowerValid(p) { return p && String(p.name || '').trim() && Number(p.level) >= 1; }
// Cost of one power, priced on its own (the same total as the book when powers share one use).
export function forgePowerCost(p) {
    const initial = Math.max(1, Math.min(9, Number(p.level) || 1)) * 1000;
    let total, useText;
    if (p.use === 'shared') {
        total = initial + initial * 0.1 * (p.capacity || 30);
        useText = `${p.spend || 1} from shared pool`;
    } else if (p.use === 'charges') {
        const n = Math.max(1, Number(p.charges) || 1);
        total = initial + initial * 0.1 * n;
        if (p.nonRecharge) total *= 0.8;
        useText = `${n} charge${n > 1 ? 's' : ''}${p.nonRecharge ? ', not rechargeable' : ''}`;
    } else if (p.use === 'perday') {
        const per = FORGE_PERIODS.find(x => x.id === p.period) || FORGE_PERIODS[1];
        const n = Math.max(1, Number(p.uses) || 1);
        const cut = initial * (1 - per.cut);
        total = cut + cut * 0.1 * (30 + n);
        useText = `${n} time${n > 1 ? 's' : ''} ${per.label}`;
    } else {
        total = initial * 6;
        useText = 'permanent';
    }
    const restrict = Math.max(0, Math.min(9, Math.floor(Number(p.restrict) || 0)));
    if (restrict) total *= (1 - 0.1 * restrict);
    const calculated = Math.round(total);
    const manual = p.customCost !== '' && p.customCost != null && Number.isFinite(Number(p.customCost));
    return { initial, calculated, total: manual ? Math.max(0, Math.round(Number(p.customCost))) : calculated,
        useText, restrictText: String(p.conditions || '').trim() || (restrict ? `${restrict} restriction(s)` : '') };
}
export function forgePowersSummary(powers) {
    const list = (powers || []).filter(forgePowerValid).map(p => ({ p, c: forgePowerCost(p) }));
    return { list, total: list.reduce((s, x) => s + x.c.total, 0), initial: list.reduce((s, x) => s + x.c.initial, 0) };
}
export function forgePowerDesc(p, c) {
    return `${p.name.trim()} (spell level ${p.level}), ${c.useText}${c.restrictText ? `, restricted to ${c.restrictText}` : ''}${p.text && p.text.trim() ? `: ${p.text.trim().replace(/\.?$/, '.')}` : '.'}`;
}
export function forgePower(i, field, value) {
    const p = forgeState && forgeState.powers && forgeState.powers[i];
    if (!p) return;
    if (field === 'level') p.level = Math.max(1, Math.min(9, Math.floor(Number(value) || 1)));
    else if (field === 'restrict') p.restrict = Math.min(9, Math.max(0, Math.floor(Number(value) || 0)));
    else if (['charges', 'uses', 'spend'].includes(field)) p[field] = Math.max(1, Math.floor(Number(value) || 1));
    else if (field === 'nonRecharge') p.nonRecharge = Boolean(value);
    else p[field] = value;
    if (p.use === 'shared') p.capacity = poolSize(forgeState);
    if (field === 'name') { const hit = forgeEffectNames().find(([n]) => n.toLowerCase() === String(value).trim().toLowerCase()); if (hit) p.level = hit[1]; }
    renderCatalogueBody();
}
export function forgePowerAdd() {
    if (!forgeState) return;
    if (!Array.isArray(forgeState.powers)) forgeState.powers = [];
    const power = blankForgePower(forgeState.powers[forgeState.powers.length - 1]);
    if (power.use === 'shared') Object.assign(power, { capacity: poolSize(forgeState), spend: 1 });
    if (['potion', 'scroll'].includes(forgeState.type)) Object.assign(power, { use: 'charges', charges: 1, nonRecharge: true });
    forgeState.powers.push(power);
    renderCatalogueBody();
}
export function forgePowerEarlier(i) {
    const powers = forgeState.powers;
    if (!powers[i] || i < 1) return;
    [powers[i - 1], powers[i]] = [powers[i], powers[i - 1]];
    renderCatalogueBody();
}
export function forgePowerRemove(i) {
    if (!forgeState || !Array.isArray(forgeState.powers)) return;
    forgeState.powers.splice(i, 1);
    // A passive effect or container needs no placeholder spell.
    renderCatalogueBody();
}
// The powers editor, shared by "Other magic item" and by weapons and armour (extra powers).
export function forgePowersHtml(f, { arms = false } = {}) {
    const consumable = ['potion', 'scroll'].includes(f.type);
    const names = forgeEffectNames();
    const sel = (opts, val, fn, label) => `<select class="stat-input arc-input" aria-label="${escapeHtml(label)}" data-on-change="${fn}">${opts.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
    const powers = Array.isArray(f.powers) ? f.powers : [];
    const rows = powers.map((p, i) => {

        const c = forgePowersSummary([p]).list[0];
        return `
        <div class="forge-power">
            <div class="forge-power-row">
                <label class="arc-field forge-power-name"><span class="eyebrow">Power ${i + 1}</span><input type="text" class="stat-input arc-input" list="forge-effect-list" value="${escapeHtml(p.name)}" placeholder="A spell, your custom spell, or your own effect" data-on-change="forgePower(${i}, 'name', this.value)"></label>
                <label class="arc-field arc-narrow" title="The spell level it is priced at: the spell's own level, or the level the DM sets for an effect of your own"><span class="eyebrow">Spell level</span><input type="number" min="1" max="9" class="stat-input arc-input" value="${p.level}" data-on-change="forgePower(${i}, 'level', this.value)"></label>
                ${consumable ? '<span class="sub-caption">Single use</span>' : `<label class="arc-field"><span class="eyebrow">Use</span>${sel([['permanent', 'Permanent'], ['charges', 'Charges'], ['shared', 'Shared pool'], ['perday', 'Times per…']], p.use, `forgePower(${i}, 'use', this.value)`, 'Use')}</label>`}
                ${p.use === 'shared' ? `<label class="arc-field arc-narrow"><span class="eyebrow">Per use</span><input class="stat-input arc-input" type="number" min="1" value="${Number(p.spend) || 1}" data-on-change="forgePower(${i}, 'spend', this.value)"></label>` : ''}
                ${!consumable && p.use === 'charges' ? `<label class="arc-field arc-narrow"><span class="eyebrow">Charges</span><input type="number" min="1" class="stat-input arc-input" value="${p.charges}" data-on-change="forgePower(${i}, 'charges', this.value)"></label>` : ''}
                ${p.use === 'perday' ? `<label class="arc-field arc-narrow"><span class="eyebrow">Times</span><input type="number" min="1" class="stat-input arc-input" value="${p.uses}" data-on-change="forgePower(${i}, 'uses', this.value)"></label><label class="arc-field arc-narrow"><span class="eyebrow">Per</span>${sel(FORGE_PERIODS.map(x => [x.id, x.label.replace(/^an? /, '')]), p.period, `forgePower(${i}, 'period', this.value)`, 'Per')}</label>` : ''}
                ${i ? `<button type="button" class="btn btn-sm" data-on-click="forgePowerEarlier(${i})">Move up</button>` : ''}
                <button type="button" class="icon-btn danger forge-power-del" data-on-click="forgePowerRemove(${i})" title="Remove this power" aria-label="Remove power ${i + 1}">${getIcon('close', 12)}</button>
            </div>
            <div class="forge-power-row">
                <label class="arc-field forge-power-text"><span class="eyebrow">What it does (optional)</span><input type="text" class="stat-input arc-input" value="${escapeHtml(p.text || '')}" placeholder="Your own effect, or how this power works on the item" data-on-change="forgePower(${i}, 'text', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">Restrictions (10% off each)</span><input type="number" min="0" max="9" class="stat-input arc-input" value="${p.restrict || 0}" data-on-change="forgePower(${i}, 'restrict', this.value)"></label>
                <label class="arc-field forge-power-text"><span class="eyebrow">Conditions</span><input class="stat-input arc-input" value="${escapeHtml(p.conditions || '')}" placeholder="e.g. dragons, green only" data-on-change="forgePower(${i}, 'conditions', this.value)"></label>
                <label class="arc-field"><span class="eyebrow">DM cost (gp)</span><input type="number" min="0" class="stat-input arc-input" value="${escapeHtml(p.customCost ?? '')}" placeholder="Automatic" data-on-change="forgePower(${i}, 'customCost', this.value)"></label>
                ${!consumable && p.use === 'charges' ? `<label class="arc-check" title="20% cheaper; once the charges are gone the item is no longer magical"><input type="checkbox" ${p.nonRecharge ? 'checked' : ''} data-on-change="forgePower(${i}, 'nonRecharge', this.checked)"> Not rechargeable</label>` : ''}
            </div>
            ${c ? `<div class="eyebrow forge-power-cost">Base ${c.c.initial.toLocaleString('en-US')} gp · ${c.c.useText} · ${p.restrict * 10}% off · calculated ${c.c.calculated.toLocaleString('en-US')} gp · final ${c.c.total.toLocaleString('en-US')} gp</div>` : ''}
        </div>`;
    }).join('');
    return `
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">3. ${arms ? 'Extra powers' : 'Powers'}</span><button type="button" class="btn btn-sm" data-on-click="forgePowerAdd()">+ Power</button></div>
        <p class="sub-caption" style="margin: 0 0 4px;">${arms ? 'Spell-like powers on top of the bonus (the talents above are priced by the DM). ' : ''}Choose a spell or name a custom effect. Set its level and how often it works. Powers cost 1,000 gp per level before modifiers. Put essential powers first. A failed check cancels that power and all later ones.</p>
        <datalist id="forge-effect-list">${names.map(([n, l, tag]) => `<option value="${escapeHtml(n)}">level ${l}${tag ? ` (${tag})` : ''}</option>`).join('')}</datalist>
        ${rows || '<div class="ledger-note">No extra powers.</div>'}`;
}

export function forgeItemResult(f = forgeState) {
    const ps = forgePowersSummary(f.powers);
    const total = ps.total;
    const objectName = (f.object || '').trim() || { misc: 'Amulet', ring: 'Ring', wand: 'Wand', staff: 'Staff', rod: 'Rod', potion: 'Potion', scroll: 'Scroll' }[f.type];
    const names = ps.list.map(x => x.p.name.trim());
    const autoName = names.length ? `${objectName} of ${names.length > 2 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join(' and ')}` : objectName;
    const desc = [
        ps.list.length ? `Powers: ${ps.list.map(x => forgePowerDesc(x.p, x.c)).join(' ')}` : '',
        f.cursed ? 'Cursed.' : '',
        (f.notes || '').trim(),
    ].filter(Boolean).join(' ');
    return { name: (f.name || '').trim() || autoName, autoName, powers: ps.list, initial: ps.initial, total, days: 7 + Math.ceil(total / 1000), desc };
}
export function forgeItemSet(field, value) {
    if (!forgeState || forgeState.kind !== 'item') forgeState = defaultForgeItem();
    if (['weight'].includes(field)) forgeState[field] = Number(value) || 0;
    else if (['cursed'].includes(field)) forgeState[field] = Boolean(value);
    else forgeState[field] = value;
    // Potions and scrolls hold one use each: their powers become single charges.
    if (field === 'type' && ['potion', 'scroll'].includes(value) && forgeState.options) {
        forgeState.options.pool = false;
        forgeState.options.container = false;
    }
    if (field === 'type' && ['potion', 'scroll'].includes(value)) forgeState.powers.forEach(p => Object.assign(p, { use: 'charges', charges: 1, nonRecharge: true }));
    renderCatalogueBody();
}
export function renderForgeItem() {
    const f = forgeState;
    if (!Array.isArray(f.powers)) f.powers = [blankForgePower()];

    const r = forgeItemResult();
    const kinds = [['weapon', 'Weapon'], ['missile', 'Missiles'], ['armour', 'Armour'], ['shield', 'Shield'], ['item', 'Other item']];
    const sel = (opts, val, fn) => `<select class="stat-input arc-input" data-on-change="${fn}">${opts.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
    return `
    <div class="cat-forge">
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">1. Base item</span><button type="button" class="btn btn-sm" data-on-click="chooseForgeTemplate()">Create from existing item</button></div>
        <div class="arc-fields">
            <label class="arc-field arc-narrow"><span class="eyebrow">Kind</span><select class="stat-input arc-input" data-on-change="forgeSet('kind', this.value)">${kinds.map(([k, l]) => `<option value="${k}" ${f.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="arc-field"><span class="eyebrow">Type</span>${sel(FORGE_ITEM_TYPES.map(t => [t.id, t.label]), f.type, "forgeItemSet('type', this.value)")}</label>
            <label class="arc-field"><span class="eyebrow">Object</span><input type="text" class="stat-input arc-input" value="${escapeHtml(f.object)}" placeholder="e.g. Cloak, Boots, Brooch" data-on-change="forgeItemSet('object', this.value)"></label>
            <label class="arc-field arc-narrow"><span class="eyebrow">Weight (cn)</span><input type="number" min="0" class="stat-input arc-input" value="${f.weight}" data-on-change="forgeItemSet('weight', this.value)"></label>
        </div>
        ${f.original ? `<p class="sub-caption">Based on ${escapeHtml(f.original.name)}. Original properties are kept. Add new powers below.${f.original.chargesRule ? ' Enter Roll20 charges under Charges &amp; usage · ' + escapeHtml(f.original.chargesRule) : ''}</p>` : ''}
        ${forgeFields(f, 'base')}
        <div class="arc-sub-head"><span class="eyebrow eyebrow-strong">2. Magical properties</span></div>
        ${itemEffectsHtml('forge', f)}
        ${forgePowersHtml(f)}
        <div class="arc-fields">
            <label class="arc-check"><input type="checkbox" ${f.cursed ? 'checked' : ''} data-on-change="forgeItemSet('cursed', this.checked)"> Cursed</label>
        </div>
        <label class="arc-field"><span class="eyebrow">Notes</span><input type="text" class="stat-input arc-input" value="${escapeHtml(f.notes)}" placeholder="Command word, appearance, rare component found..." data-on-change="forgeItemSet('notes', this.value)"></label>
        <div class="arc-panel">
            <div class="arc-fields"><label class="arc-field"><span class="eyebrow">Name</span><input type="text" class="stat-input arc-input" value="${escapeHtml(f.name || '')}" placeholder="${escapeHtml(r.autoName)}" data-on-change="forgeItemSet('name', this.value)"></label></div>
            ${forgeReview()}
        </div>
        <details class="arc-rules"><summary>Making magical items</summary><p class="sub-caption">Only a magic-user or cleric of 9th level or more can make magic items, and each spell effect needs a rare component found by adventure. The maker must know a spell for each effect. Initial cost: 1,000 gp per spell level. Charges cost 10% of the initial cost each; a non-rechargeable charged item costs 20% less. A permanent effect costs 5 times the initial cost more (as 50 charges). Effects usable a number of times an hour, day, week or month cut the initial cost by 20%, 25%, 30% or 35% and then pay for 30 charges plus one per use. Powers only against a class, species or named creature cost 10% less per restriction. Chance of success, rolled for each power in order: (Intelligence, or Wisdom for a cleric, + level) × 2 − 3 × spell level. Time: one week plus one day per 1,000 gp. Wands do at most 6 dice of damage, staves 8; rings and most miscellaneous items cannot hold damaging spells.</p><div class="arc-source">Rules Cyclopedia, Chapter 16: Making Magical Items</div></details>
    </div>`;
}
export function addForgedMiscItem() {
    return addCatalogueItemToInventory(buildForgeItem(), { place: catPlace() });
}
function buildForgeMisc(f = forgeState) {
    const r = forgeItemResult(f);
    const group = f.type;
    const item = {
        catalogId: 'forge_item', name: r.name, group, magic: true, category: ['potion', 'scroll'].includes(group) ? 'consumable' : 'equipment',
        weight: Math.max(0, Number(f.weight) || 0), desc: r.desc, isCursed: Boolean(f.cursed),
        cost: r.total * 2, enchantCost: r.total, source: 'Rules Cyclopedia (magic forge)',
    };
    if (group === 'ring') item.slot = 'ring';
    if (r.powers.length) item.powers = forgeItemPowers(r.powers);
    if (f.sheetEffects?.length) item.sheetEffects = JSON.parse(JSON.stringify(f.sheetEffects));
    applyForgeCharges(item);
    return item;
}

function applyForgeCharges(item) {
    const charged = (item.powers || []).filter(p => p.kind === 'charges');
    if (charged.length === 1) item.charges = charged[0].charges;
}
// Powers as kept on the item: the text for people, the numbers for the Daily Uses card.
export function forgeItemPowers(list) {
    return list.map(x => ({ name: x.p.name.trim(), level: Number(x.p.level), use: x.c.useText, text: (x.p.text || '').trim(),
        kind: x.p.use, spend: x.p.use === 'shared' ? x.p.spend || 1 : undefined, restrictions: x.p.conditions || '', restrict: x.p.restrict, cost: x.c.total,
        nonRecharge: x.p.use === 'charges' && Boolean(x.p.nonRecharge), uses: x.p.use === 'perday' ? Math.max(1, Number(x.p.uses) || 1) : undefined, period: x.p.use === 'perday' ? (x.p.period || 'day') : undefined,
        charges: x.p.use === 'charges' ? Math.max(1, Number(x.p.charges) || 1) : undefined }));
}
// The forge works out what the item costs; the item window then says what it does on the sheet.
export function forgeAddAndSetUp() {
    if (!currentCharacter) return;
    setUpForgeCopy(addForgedMiscItem(), forgeState?.type);
}

export function setUpForgeCopy(idx, type) {
    if (!(idx >= 0)) return;
    closeCatalogue();
    if (typeof editInventoryItem !== 'function') return;
    editInventoryItem(idx);
    if (typeof itemForm !== 'undefined' && itemForm) {
        if (type === 'misc') itemForm.kind = 'worn';      // cloak, boots, amulet...: choose where it is worn
        itemForm.magic = true;
        itemForm.note = 'Added to your inventory. Choose what it is and where it is worn, and set what it does on the sheet (protection, ability scores...), then save.';
        if (typeof renderItemForm === 'function') renderItemForm();
    }
}

// Add from the catalogue (or forge) and equip at once.
export async function catalogueEquip(kind, id) {
    if (!currentCharacter) return;
    if (!Array.isArray(currentCharacter.inventory)) currentCharacter.inventory = [];
    const quiet = { quiet: true };
    let idx = -1;
    if (kind === 'weapon') idx = addWeaponFromCatalogue(id, quiet);
    else if (kind === 'armour') idx = addArmourFromCatalogue(id, quiet);
    else if (kind === 'magic') idx = await recordMagicCharges(id, quiet);
    else if (kind === 'forge') idx = addForgedItem();
    const inv = currentCharacter.inventory;
    if (!(idx >= 0) || !inv[idx]) return;
    const name = inv[idx].name;
    const ok = await equipInventoryItem(idx);
    catalogueToast(ok ? `Equipped ${name}` : `Added ${name} to ${catPlaceName(inv[idx]?.location || 'Backpack')} (not equipped)`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    forgeGear, chooseForgeTemplate, forgeOfficial, openInventoryForge, upgradeForgeItem, forgeArtifact,
    parseCostGp, fmtCost, fmtWeight, weaponWeight, catalogueMatches, newItemId,
    addCatalogueItemToInventory, catalogueToast, catPlaceName, catQtyBox, catReadQty, catPlace,
    setCataloguePlace, renderCataloguePlace, catalogueAdd, openCatalogue, closeCatalogue,
    setCatalogueTab, setCatalogueQuery, setCatalogueGroup, toggleCatalogueRow, renderCatalogue, catRow,
    renderCatalogueBody, renderGearTab, addGearFromCatalogue, renderWeaponsTab, addWeaponFromCatalogue,
    renderArmourTab, armourItem, addArmourFromCatalogue, renderMountsTab, addMountFromCatalogue,
    magicUsableNote, renderMagicTab, addMagicFromCatalogue, defaultForge, openForgeFor,
    forgeBaseForNamed, openForgeNamed, forgeSet, forgeToggle, forgeBase, forgeIsSword, forgeIsThrowable,
    saveForgeDesign, openForgeProject, saveForgeProject, forgeResult, renderForge, addForgedItem, blankForgePower, defaultForgeItem, forgeEffectNames,
    forgeMakerScore, forgeChance, forgePowerValid, forgePowerCost, forgePowersSummary, forgePowerDesc,
    forgePower, forgePowerAdd, forgePowerEarlier, forgePowerRemove, forgePowersHtml, forgeItemResult, forgeItemSet,
    renderForgeItem, addForgedMiscItem, forgeItemPowers, forgeAddAndSetUp,
    catalogueEquip
});
