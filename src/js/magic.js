import { warriorClass, warriorProgress, warriorFormula } from './warrior-rules.js';
import { warriorLearningLabel, warriorAcquire, warriorCheckCast, warriorSourceHtml } from './warrior.js';
import { campaignRecoveryHint } from './campaign-rules.js';
import { spellPlanPanel, spellJournalHtml, futureSpellsHtml } from './spell-plans.js';
// Fallback text only; classes.ts is the primary source (Dark Dungeons Chapter 4 equipment restrictions).

import { effectCasting } from './effect-rules.js';
import { registerActions } from './actions.js';
import { getIcon } from './icons.js';
import {
    debouncedSave, escapeHtml, getClassOption, getCreatureStage, jsStr, okToDiscard,
    registerModalCloser, resetFormEdits, safeSetVal, sheetAlert, sheetConfirm, sheetToast, toRoman,
    watchFormEdits
} from './state.js';
import { hasDivineCasting } from './character-rules.js';
import { addResearchedSpellToLibrary, libraryCanTakeResearch } from './arcana-research.js';
import { renderDailyUses } from './everyday.js';
import { drawingFor, patchHtml } from './morph.js';
import { findSnippetHtml, matchesWords, searchList } from './search.js';
import { SPELL_FILTERS, perLevelText, spellFactsCached, spellGlanceHtml, spellHas, spellTextHtml } from './spell-facts.js';

export const CLASS_PROFICIENCIES_DATA = {
    'Fighter': { armor: 'Any armour (Leather, Scale, Chain, Banded, Plate, Suit)', shields: true, weapons: 'Any weapons' },
    'Cleric': { armor: 'Any armour', shields: true, weapons: 'Blunt weapons only (Club, Mace, War Hammer, Throwing Hammer, Sling, Staff, Blackjack)' },
    'Magic-User': { armor: 'None', shields: false, weapons: 'Dagger, Staff, Sling, Whip, Net, Blowgun, Pistol' },
    'Thief': { armor: 'Leather armour only', shields: false, weapons: 'Any one-handed weapon and any missile weapon (no two-handed melee, no shields)' },
    'Dwarf': { armor: 'Any armour', shields: true, weapons: 'Small & medium weapons (no large weapons, see Table 6-1)' },
    'Elf': { armor: 'Any armour', shields: true, weapons: 'Any weapons' },
    'Halfling': { armor: 'Any armour', shields: true, weapons: 'Small weapons only (see Table 6-1)' },
    'Mystic': { armor: 'None', shields: false, weapons: 'Any weapon (unarmed martial arts preferred)' }
};

export function renderClassProficiencies() {
    const armorEl = document.getElementById('prof-armor-display');
    const weaponEl = document.getElementById('prof-weapons-display');
    if (!armorEl || !weaponEl || !currentCharacter) return;

    const className = currentCharacter.characterClass || 'Fighter';
    const option = (typeof getClassOption === 'function') ? getClassOption(currentCharacter) : null;
    const dbClassData = option || ((typeof ClassesDatabase !== 'undefined') ? ClassesDatabase[className] : null);
    const localData = CLASS_PROFICIENCIES_DATA[className] || CLASS_PROFICIENCIES_DATA['Fighter'];

    const armorText = (dbClassData && dbClassData.allowedArmor) ? dbClassData.allowedArmor : localData.armor;
    const hasShields = (dbClassData && dbClassData.allowedShields !== undefined) ? dbClassData.allowedShields : localData.shields;
    let weaponsText = (dbClassData && dbClassData.allowedWeapons) ? dbClassData.allowedWeapons : localData.weapons;

    const shieldText = hasShields ? 'Shields permitted' : 'No shields';
    patchHtml(armorEl, `<strong>${armorText}</strong> <span style="color: var(--text-muted);">(${shieldText})</span>`);

    const patron = currentCharacter.deity && GlobalDeitiesDatabase ? GlobalDeitiesDatabase[currentCharacter.deity] : null;
    if (patron && (className === 'Cleric' || hasDivineCasting(currentCharacter))) {
        // "None (allowed all bludgeoning weapons)" reads better as "no favoured weapon; allows ...".
        const text = String(patron.weaponsText || patron.weapons || '').replace(/^None\s*\(allow(?:ed|s)?\s+(.*)\)\s*$/i, 'No favoured weapon; allows $1');
        if (text) weaponsText += `<br><span style="color: var(--accent-gold); font-size: var(--fs-sm);" title="Codex Immortalis: favoured weapon, and the weapons this Immortal also allows">${getIcon('star', 12)} Patron (${escapeHtml(currentCharacter.deity)}): <strong>${escapeHtml(text)}</strong></span>`;
    }

    patchHtml(weaponEl, weaponsText);
}

export function updateClassFeaturesDisplay() {
    if (typeof renderDailyUses === 'function') { try { renderDailyUses(); } catch (e) { console.error(e); } }
    const mainList = drawingFor(document.getElementById('main-features-list'));
    const subList = drawingFor(document.getElementById('sub-features-list'));
    const subCard = document.getElementById('subclass-features-card');

    if (!mainList || !subList || !subCard) return;

    mainList.innerHTML = '';
    subList.innerHTML = '';

    if (!currentCharacter) {
        mainList.innerHTML = '<div style="color: var(--text-muted); font-size: var(--fs-md);">Select or create a character to view abilities.</div>';
        subCard.style.display = 'none';
        renderSpellbook({ type: null, effectiveLevel: 0, maxSpellLevel: 0 }, 'spellbook-section');
        renderSpellbook({ type: null, effectiveLevel: 0, maxSpellLevel: 0 }, 'spellbook-section-option');
        return;
    }

    const className = currentCharacter.characterClass || 'Fighter';
    const level = currentCharacter.level || 1;
    const classBadge = document.getElementById('features-class-badge');
    const stage = (typeof getCreatureStage === 'function') ? getCreatureStage(currentCharacter) : null;
    if (classBadge) classBadge.innerText = stage ? `${className} · ${stage.name}` : `${className} · Level ${toRoman(level)}`;

    const classInfo = ClassesDatabase[className];
    if (classInfo && classInfo.features) {
        const combatKeywords = ['smash', 'parry', 'multiple attack'];
        const availableFeatures = classInfo.features.filter(f => 
            level >= f.minLevel && !combatKeywords.some(k => f.name.toLowerCase().includes(k))
        );
        // Level-based values (PC2 gremlin aura, sphinx roar) for the current stage or level.
        const ls = classInfo.levelStats;
        if (ls) {
            const rows = ls.levels || [];
            const vals = stage ? (stage.stats || []) : (rows[Math.min(Number(level) || 1, rows.length - 1)] || []);
            if (vals.length) {
                const row = document.createElement('div');
                row.className = 'note-col';
                row.innerHTML = `<div class="note-col-head"><span class="note-col-title">${escapeHtml(ls.name)}</span><span class="eyebrow">${escapeHtml(stage ? stage.name : 'Level ' + toRoman(level))}</span></div>
                    <div class="note-col-body level-stats">${ls.columns.map((c, i) => `<div><span>${escapeHtml(c)}</span><strong>${escapeHtml(vals[i] ?? '—')}</strong></div>`).join('')}</div>`;
                mainList.appendChild(row);
            }
        }
        if (availableFeatures.length === 0) {
            mainList.innerHTML = '<div class="ledger-note">No abilities unlocked at this level.</div>';
        } else {
            availableFeatures.forEach(f => {
                const row = document.createElement('div');
                row.className = 'note-col';
                row.innerHTML = `
                    <div class="note-col-head">
                        <span class="note-col-title">${escapeHtml(f.name)}</span>
                        <span class="eyebrow">Level ${toRoman(f.minLevel)}</span>
                    </div>
                    <div class="note-col-body">${escapeHtml(f.description)}${f.name === 'Magic Item Use' && classInfo.itemUse ? `<div class="item-use-row">${escapeHtml(itemUseRowText(classInfo, level, stage))}</div>` : ''}</div>
                `;
                mainList.appendChild(row);
            });
        }
    } else {
        mainList.innerHTML = '<div class="ledger-note">No abilities found for this class.</div>';
    }

    const subClass = currentCharacter.subClass;
    const subLevel = currentCharacter.subClassLevel || 1;

    if (!subClass) {
        subCard.style.display = 'none';
    } else {
        subCard.style.display = 'block';
        const subBadge = document.getElementById('features-subclass-badge');
        if (subBadge) {
            if (subClass === 'Arcane Warrior') {
                subBadge.innerText = `${subClass} (Pact Level ${currentCharacter.arcaneWarriorStartLevel || 9})`;
            } else if (subClass === 'Paladin' || subClass === 'Avenger') {
                subBadge.innerText = `${subClass} (Effective Level ${chivalricLevel(currentCharacter.level || 1)})`;
            } else if (ClassesDatabase[subClass]?.sharesMainLevel) {
                subBadge.innerText = `${subClass} (Level ${toRoman(level)})`;
            } else {
                subBadge.innerText = `${subClass} (Level ${subLevel})`;
            }
        }

        const subInfo = ClassesDatabase[subClass];
        if (subInfo && subInfo.features) {
            const featureLevel = warriorClass(currentCharacter) ? Math.max(1,warriorProgress(currentCharacter).level) : subInfo.sharesMainLevel ? level : subLevel;
            const availableSubFeatures = subInfo.features.filter(f => featureLevel >= f.minLevel);
            if (availableSubFeatures.length === 0) {
                subList.innerHTML = '<div class="ledger-note">No sub-class abilities unlocked at this level.</div>';
            } else {
                availableSubFeatures.forEach(f => {
                    const row = document.createElement('div');
                    row.className = 'note-col';
                    row.innerHTML = `
                        <div class="note-col-head">
                            <span class="note-col-title">${escapeHtml(f.name)}</span>
                            <span class="eyebrow">Level ${toRoman(f.minLevel)}</span>
                        </div>
                        <div class="note-col-body">${escapeHtml(f.description)}</div>
                    `;
                    subList.appendChild(row);
                });
            }
        } else {
            subList.innerHTML = '<div class="ledger-note">No abilities found for this sub-class.</div>';
        }
    }

    renderTurnUndead();
    renderThiefSkills();
    renderClassProficiencies();
    renderSpellbooks();
}

// Chevaliers cast and turn "as a cleric of one third the chevalier's level";
// DD's worked example (17th level -> 6th level cleric) means rounding up.
export function chivalricLevel(level) {
    return Math.ceil((Number(level) || 0) / 3);
}

// PC2 restricted lists (RC p. 216 "Spells Usable by Shamans / Wokani"; PC2 p. 29 tabi spells):
// [spell type, level, name] for each spell.
export const PC2_SPELL_LISTS = {
    shaman: [
        ['divine', 1, 'Cure Light Wounds'], ['divine', 1, 'Detect Magic'], ['divine', 1, 'Light'], ['divine', 1, 'Protection from Evil'],
        ['divine', 2, 'Bless'], ['divine', 2, 'Hold Person'], ['divine', 2, 'Snake Charm'], ['divine', 2, 'Speak with Animal'],
        ['divine', 3, 'Continual Light'], ['divine', 3, 'Cure Blindness'], ['divine', 3, 'Cure Disease'], ['divine', 3, 'Remove Curse'],
        ['divine', 4, 'Cure Serious Wounds'], ['divine', 4, 'Dispel Magic'], ['divine', 4, 'Neutralize Poison'], ['divine', 4, 'Speak with Plants'],
        ['divine', 5, 'Create Food'], ['divine', 5, 'Cure Critical Wounds'], ['divine', 5, 'Dispel Evil'], ['divine', 5, 'Insect Plague'],
        ['divine', 6, 'Cureall'], ['divine', 6, 'Find the Path'], ['divine', 6, 'Speak with Monsters'], ['divine', 6, 'Word of Recall'],
    ],
    wicca: [
        ['arcane', 1, 'Detect Magic'], ['arcane', 1, 'Light'], ['arcane', 1, 'Protection from Evil'], ['arcane', 1, 'Read Languages'], ['arcane', 1, 'Read Magic'], ['arcane', 1, 'Sleep'],
        ['arcane', 2, 'Continual Light'], ['arcane', 2, 'Detect Evil'], ['arcane', 2, 'Detect Invisible'], ['arcane', 2, 'Invisibility'], ['arcane', 2, 'Levitate'], ['arcane', 2, 'Web'],
        ['arcane', 3, 'Clairvoyance'], ['arcane', 3, 'Dispel Magic'], ['arcane', 3, 'Fireball'], ['arcane', 3, 'Fly'], ['arcane', 3, 'Lightning Bolt'], ['arcane', 3, 'Water Breathing'],
        ['arcane', 4, 'Charm Monster'], ['arcane', 4, 'Growth of Plants'], ['arcane', 4, 'Ice Storm/Wall of Ice'], ['arcane', 4, 'Massmorph'], ['arcane', 4, 'Remove Curse'], ['arcane', 4, 'Wall of Fire'],
        ['arcane', 5, 'Animate Dead'], ['arcane', 5, 'Cloudkill'], ['arcane', 5, 'Dissolve'], ['arcane', 5, 'Hold Monster'], ['arcane', 5, 'Passwall'], ['arcane', 5, 'Wall of Stone'],
        ['arcane', 6, 'Death Spell'], ['arcane', 6, 'Move Earth'], ['arcane', 6, 'Projected Image'], ['arcane', 6, 'Reincarnation'], ['arcane', 6, 'Stone to Flesh'], ['arcane', 6, 'Wall of Iron'],
    ],
    tabi: [
        ['arcane', 1, 'Charm Person'], ['arcane', 1, 'Detect Magic'], ['arcane', 1, 'Shield'], ['arcane', 1, 'Ventriloquism'],
        ['arcane', 2, 'ESP'], ['arcane', 2, 'Invisibility'], ['arcane', 2, 'Mirror Image'], ['arcane', 2, 'Phantasmal Force'],
        ['arcane', 3, 'Haste'], ['divine', 3, 'Locate Object'], ['arcane', 3, 'Protection from Normal Missiles'],
        ['arcane', 4, 'Confusion'], ['arcane', 4, 'Dimension Door'], ['arcane', 4, 'Growth of Plants'], ['arcane', 4, 'Hallucinatory Terrain'],
        ['arcane', 5, 'Passwall'], ['druid', 5, 'Pass Plant'],
        ['arcane', 6, 'Projected Image'], ['druid', 6, 'Transport through Plants'],
    ],
};
PC2_SPELL_LISTS.shaman_druid = PC2_SPELL_LISTS.shaman;     // pegataur shamans add every druid spell (below)
export function pc2NamedSpells(key) {
    const rows = PC2_SPELL_LISTS[key] || [];
    const all = Object.values(GlobalSpellsDatabase);
    const out = [];
    rows.forEach(([type, level, name]) => {
        const k = spellNameKey(name);
        const s = all.find(x => x.casterType === type && x.level === level && spellNameKey(x.name) === k)
            || all.find(x => x.casterType === type && spellNameKey(x.name) === k);
        if (s) out.push({ ...s, level });
    });
    if (key === 'shaman_druid') all.filter(s => s.casterType === 'druid').forEach(s => out.push(s));
    return out;
}

// One definition of "spells this caster can prepare", shared by the spellbook
// view and the preparation counter so the per-tier slot cap always matches.
export function getSpellsForProfile(profile, book, deity) {
    const b = book || {};
    const allCustom = Array.isArray(b.customSpells) ? b.customSpells : [];
    // A class option's own list (Shadow Shaman): only those spells, all known as a cleric knows hers.
    // PC2 named lists (shaman, wicca, tabi), plus a sub-class's extra spells (faenare windsinger).
    if (profile.spellNames) {
        const list = pc2NamedSpells(profile.spellNames);
        const have = new Set(list.map(s => s.id));
        (profile.extraSpellTypes || []).forEach(t => Object.values(GlobalSpellsDatabase)
            .filter(s => s.casterType === t && !have.has(s.id)).forEach(s => { have.add(s.id); list.push(s); }));
        return list;
    }
    if (profile.spellList === 'dryad') {
        // PC1: a dryad casts as a druid (cleric and druid spells) plus the two spells PC1 suggests.
        return Object.values(GlobalSpellsDatabase).filter(s => ['divine', 'druid', 'dryad'].includes(s.casterType));
    }
    if (profile.spellList) {
        const list = Object.values(GlobalSpellsDatabase).filter(s => s.casterType === profile.spellList);
        // Race changes to the list (PC1: leprechauns, sprites and sidhe move or add a few spells).
        const changes = Array.isArray(profile.spellListChanges) ? profile.spellListChanges : [];
        if (!changes.length) return list;
        const out = list.map(s => {
            const ch = changes.find(c => c.name && spellNameKey(c.name) === spellNameKey(s.name));
            return ch ? { ...s, level: ch.level, grantNote: `Level ${ch.level} for this race (normally level ${s.level})` } : s;
        });
        changes.filter(c => c.id && GlobalSpellsDatabase[c.id]).forEach(c => out.push({ ...GlobalSpellsDatabase[c.id], level: c.level }));
        return out;
    }
    const custom = allCustom.filter(c => (c.casterType || 'arcane') === profile.type);
    if (profile.type === 'divine') {
        const divine = Object.values(GlobalSpellsDatabase).filter(s =>
            s.casterType === 'divine' || (s.casterType === 'domain' && s.deity === deity));
        return [...withPatronSpells(divine, deity), ...custom];
    }
    if (profile.type === 'arcane') {
        const known = (b.knownSpellIds || []).map(id => GlobalSpellsDatabase[id]).filter(Boolean);
        return [...known, ...custom];
    }
    return [];
}

// The patron's own prayers (Tome of the Magic of Mystara Vol. 2, Appendix "Additional spells of
// each Immortal"): extra spells at the level that Immortal grants them, some in place of a common
// spell, and for a few Immortals every druid spell up to a level.
export const spellNameKey = n => String(n || '').toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]/g, '');
export function withPatronSpells(list, deityName) {
    const deity = deityName && GlobalDeitiesDatabase ? GlobalDeitiesDatabase[deityName] : null;
    if (!deity) return list;
    const extras = Array.isArray(deity.extraSpells) ? deity.extraSpells : [];
    const replaced = new Set(extras.filter(e => e.replaces).map(e => spellNameKey(e.replaces)));
    const out = list.filter(s => !replaced.has(spellNameKey(s.name)));
    const have = new Set(out.map(s => s.id));
    const druidMax = Number(deity.druidSpellLevels) || 0;
    if (druidMax) {
        Object.values(GlobalSpellsDatabase).filter(s => s.casterType === 'druid' && s.level <= druidMax && !have.has(s.id)).forEach(s => {
            have.add(s.id);
            out.push({ ...s, grantedBy: deityName, grantNote: 'Druid spell granted to the clerics of ' + deityName });
        });
    }
    // "Silence" in the appendix is the Rules Cyclopedia's "Silence 15' Radius": don't list it twice.
    const haveNames = out.map(s => spellNameKey(s.name));
    extras.forEach(e => {
        const s = GlobalSpellsDatabase[e.id];
        if (!s || have.has(e.id)) return;
        const k = spellNameKey(s.name);
        if (haveNames.some(n => n === k || (n.startsWith(k) && /^\d/.test(n.slice(k.length))))) return;
        have.add(e.id);
        out.push({ ...s, level: Number(e.level) || s.level, grantedBy: deityName,
            grantNote: 'Granted by ' + deityName + (e.replaces ? ' in place of ' + e.replaces.replace(/\*/g, '') : '') });
    });
    return out;
}

// PC1 fairy item use (S/F/B/U on d%) for the character's level; below 1st level every try fails.
export function itemUseRowText(classInfo, level, stage) {
    if (stage) return 'Below 1st level: F 01-00 (such items never work for you yet).';
    const lvl = Math.max(1, Math.min(36, Number(level) || 1));
    const [s, f, b] = classInfo.itemUse[lvl] || classInfo.itemUse[classInfo.itemUse.length - 1];
    const pct = n => n >= 100 ? '00' : String(n).padStart(2, '0');
    const range = (lo, hi) => lo > hi ? '—' : (lo === hi ? pct(lo) : `${pct(lo)}-${pct(hi)}`);
    return `Level ${toRoman(lvl)}: S ${range(1, s)} · F ${range(s + 1, f)} · B ${range(f + 1, b)} · U ${range(b + 1, 100)}`;
}

export function getCasterProfile(character) {
    return effectCasting(character, baseCasterProfile(character));
}
function baseCasterProfile(character) {
    if (!character) return { type: null, effectiveLevel: 0, slots: [] };

    const className = character.characterClass || '';
    const subClass = character.subClass || '';
    const level = Number(character.level) || 1;
    const clericProg = (ClassesDatabase['Cleric'] && ClassesDatabase['Cleric'].spellProgression) || [];
    const mageProg = (ClassesDatabase['Magic-User'] && ClassesDatabase['Magic-User'].spellProgression) || [];

    if (className === 'Fighter' && level >= 9) {
        if (subClass === 'Paladin' || subClass === 'Avenger') {
            const effectiveLevel = chivalricLevel(level);
            const slots = (clericProg[effectiveLevel] || []).slice();
            return { type: 'divine', effectiveLevel, slots };
        }
        if (subClass === 'Arcane Warrior') {
            const p=warriorProgress(character);
            if (!p.level) return { type:'arcane', effectiveLevel:0, slots:[], title:'Arcane apprenticeship',
                notReadyNote:p.valid ? 'Complete your apprenticeship in Arcana before preparing spells.' : 'Correct the pact level in the character header.' };
            const effectiveLevel=p.level;
            const slots=(mageProg[effectiveLevel] || []).slice(0,p.cap);
            return { type: 'arcane', effectiveLevel, slots };
        }
    }

    if (className === 'Magic-User' || className === 'Elf') {
        const slots = (mageProg[level] || []).slice();
        return { type: 'arcane', effectiveLevel: level, slots };
    }

    if (className === 'Cleric') {
        const slots = (clericProg[level] || []).slice();
        return { type: 'divine', effectiveLevel: level, slots };
    }

    // Any other class that casts from its own level (Battlecaster, Witch...).
    const ownClass = ClassesDatabase[className];
    if (ownClass && ownClass.casterType && Array.isArray(ownClass.spellProgression)) {
        // Creature heroes below 1st level use their stage's spells (a young hsiao), or none.
        const stage = (typeof getCreatureStage === 'function') ? getCreatureStage(character) : null;
        // A sub-class may change the table (a faenare windsinger keeps rising after 12th level).
        const opt = (typeof getClassOption === 'function') ? getClassOption(character) : null;
        const prog = Array.isArray(opt?.mainSpellProgression) ? opt.mainSpellProgression : ownClass.spellProgression;
        const slots = stage ? (stage.spells || []).slice() : (prog[level] || []).slice();
        const extraSpellTypes = (ownClass.subClassSpells && character.subClass && ownClass.subClassSpells[character.subClass]) || null;
        if (ownClass.spellNames) return { type: ownClass.casterType, effectiveLevel: stage ? (slots.length ? 1 : 0) : level, slots,
            spellNames: ownClass.spellNames, spellList: 'named', extraSpellTypes, slotPools: ownClass.slotPools || null,
            title: ownClass.spellNames === 'tabi' ? 'Tabi Spells' : (extraSpellTypes ? 'Windsinger Spells & Songs' : 'Shaman Spells') };
        // PC1 races cast from their own list: fairy spells (leprechaun, sprite, sidhe), druid spells (dryad).
        return { type: ownClass.casterType, effectiveLevel: stage ? (slots.length ? 1 : 0) : level, slots, spellList: ownClass.spellList || null, spellListChanges: ownClass.spellListChanges || null };
    }

    return { type: null, effectiveLevel: 0, slots: [] };
}

// Every spellbook the character has: the class's own, plus a class option's
// (a Shadow Shaman keeps her elf spells and also prays to Rafiel).
export function getCasterProfiles(character) {
    const profiles = [];
    const main = getCasterProfile(character);
    const option = (typeof getClassOption === 'function') ? getClassOption(character) : null;
    // A pegataur wicca stops gaining elf spells (PC2 p. 24).
    if (main.type && !option?.replacesMainSpells) profiles.push({ ...main, key: 'main' });
    if (option && option.casterType && Array.isArray(option.spellProgression)) {
        const level = option.ownXpTrack ? (Number(character.subClassLevel) || 1) : (Number(character.level) || 1);
        const xp = option.ownXpTrack ? (Number(character.subClassXP) || 0) : (Number(character.experiencePoints) || 0);
        const ready = !option.spellsFromXp || xp >= option.spellsFromXp;
        profiles.push({
            key: 'option', type: option.casterType, spellList: option.spellList || (option.spellNames ? 'named' : null), spellNames: option.spellNames || null,
            title: `${option.name} Spells` + (option.fixedDeity ? ` (${option.fixedDeity})` : ''),
            effectiveLevel: ready ? level : 0,
            slots: ready ? (option.spellProgression[level] || []).slice() : [],
            notReadyNote: ready ? '' : (option.spellsNote || `Shaman spells begin at ${option.spellsFromXp.toLocaleString()} shaman XP, after the Test of Rafiel.`),
        });
    }
    return profiles.map(p => p.key === 'option' ? effectCasting(character, p) : p);
}

/** @returns {any} */
export function getProfileByKey(key) {
    return getCasterProfiles(currentCharacter).find(p => p.key === key) || null;
}

// Draw every spellbook into its own card.
export function renderSpellbooks() {
    const profiles = currentCharacter ? getCasterProfiles(currentCharacter) : [];
    const main = profiles.find(p => p.key === 'main');
    const option = profiles.find(p => p.key === 'option');
    renderSpellbook(main || { type: null, slots: [] }, 'spellbook-section');
    renderSpellbook(option || { type: null, slots: [] }, 'spellbook-section-option');
}

// The custom spell being edited (null while creating a new one).
export let editingCustomSpellId = null;

export function openSpellModal(spellId) {
    const spell = spellId ? ((currentCharacter && currentCharacter.spellbook && currentCharacter.spellbook.customSpells) || []).find(s => s.id === spellId) : null;
    editingCustomSpellId = spell ? spell.id : null;
    const modal = document.getElementById('custom-spell-modal');
    modal.style.display = 'flex';
    const title = document.getElementById('custom-spell-title');
    if (title) title.textContent = spell ? 'Edit custom spell' : 'Create custom spell';
    const save = document.getElementById('custom-spell-save');
    if (save) save.textContent = spell ? 'Save changes' : 'Save spell';
    safeSetVal('new-spell-name', spell ? spell.name || '' : '');
    safeSetVal('new-spell-level', spell ? spell.level || 1 : 1);
    safeSetVal('new-spell-range', spell ? spell.range || '' : '');
    safeSetVal('new-spell-duration', spell ? spell.duration || '' : '');
    safeSetVal('new-spell-effect', spell ? spell.effect || '' : '');
    safeSetVal('new-spell-desc', spell ? spell.description || '' : '');
    // At a glance: the facts written on the spell (js/spell-facts.js).
    const sf = (spell && spell.facts) || {};
    safeSetVal('new-spell-f-damage', sf.damage || '');
    safeSetVal('new-spell-f-heal', sf.heal || '');
    safeSetVal('new-spell-f-save', sf.save || '');
    safeSetVal('new-spell-f-result', sf.saveResult ?? 'negates');
    safeSetVal('new-spell-f-mods', sf.mods || '');
    safeSetVal('new-spell-f-reverse', sf.reverse || '');
    showResearchedOption('new-spell-researched', !spell);
    const card = modal.querySelector('.card');
    if (typeof watchFormEdits === 'function') { watchFormEdits(card); resetFormEdits(card); }
    document.getElementById('new-spell-name')?.focus();
}

// "I researched it" on the add-spell windows: only for a wizard who owns a library (GAZ3 p. 66).
export function showResearchedOption(id, show) {
    const row = document.getElementById(id + '-row');
    const box = document.getElementById(id);
    const ok = show && !warriorClass(currentCharacter) && typeof libraryCanTakeResearch === 'function' && libraryCanTakeResearch();
    if (row) row.style.display = ok ? 'flex' : 'none';
    if (box) box.checked = false;
}
export function researchedOptionChecked(id) {
    const row = document.getElementById(id + '-row');
    return Boolean(row && row.style.display !== 'none' && document.getElementById(id)?.checked);
}

export function closeSpellModal() {
    const modal = document.getElementById('custom-spell-modal');
    modal.style.display = 'none';
    if (typeof resetFormEdits === 'function') resetFormEdits(modal.querySelector('.card'));
    editingCustomSpellId = null;
}
// Esc or a click on the dark backdrop: ask before throwing away what was typed.
export async function magCloseSpellModalAsk() {
    const card = document.querySelector('#custom-spell-modal .card');
    if (typeof okToDiscard === 'function' && !(await okToDiscard(card))) return;
    closeSpellModal();
}

export async function saveCustomSpell() {
    if (!currentCharacter) return;
    const name = document.getElementById('new-spell-name').value.trim();
    const level = Math.min(9, Math.max(1, Math.round(Number(document.getElementById('new-spell-level').value) || 1)));
    const range = document.getElementById('new-spell-range').value.trim();
    const duration = document.getElementById('new-spell-duration').value.trim();
    const effect = document.getElementById('new-spell-effect').value.trim();
    const desc = document.getElementById('new-spell-desc').value.trim();
    const fv = id => String(/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value || '').trim();
    /** @type {any} */
    const facts = { damage: fv('new-spell-f-damage'), heal: fv('new-spell-f-heal'), save: fv('new-spell-f-save'), saveResult: fv('new-spell-f-result'), mods: fv('new-spell-f-mods'), reverse: fv('new-spell-f-reverse') };
    if (!facts.save) delete facts.saveResult;
    Object.keys(facts).forEach(k => { if (!facts[k]) delete facts[k]; });
    const factsOrNone = Object.keys(facts).length ? facts : undefined;

    if (!name) { await sheetAlert('The spell needs a name.'); document.getElementById('new-spell-name')?.focus(); return; }
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    
    if (!Array.isArray(currentCharacter.spellbook.customSpells)) currentCharacter.spellbook.customSpells = [];

    const existing = editingCustomSpellId && currentCharacter.spellbook.customSpells.find(s => s.id === editingCustomSpellId);
    if (existing) {
        // A spell moved to another level can't stay prepared in its old level's slots.
        if (existing.level !== level) {
            const book = currentCharacter.spellbook;
            if (book.castSpells?.[existing.id]>0) return sheetAlert('Undo the cast marks or rest before changing the level of a spent spell.');
            if (book.preparedSpells) delete book.preparedSpells[existing.id];
            if (book.castSpells) delete book.castSpells[existing.id];
        }
        Object.assign(existing, { name, level, range, duration, effect, description: desc });
        if (factsOrNone) existing.facts = factsOrNone; else delete existing.facts;
        if (!spellFactsCached(existing).reverse && currentCharacter.spellbook.reversedSpells)
            delete currentCharacter.spellbook.reversedSpells[existing.id];
        closeSpellModal();
        debouncedSave();
        renderSpellbooks();
        magSpellsChanged();
        return;
    }

    const profile = getCasterProfile(currentCharacter);
    const casterType = profile.type || 'arcane';

    const newId = 'custom_' + Date.now();
    const custom = {
        id: newId,
        name, level, casterType, range, duration, effect, description: desc, isCustom: true,
        ...(factsOrNone ? { facts: factsOrNone } : {})
    };
    if (warriorClass(currentCharacter)) {
        if (await warriorAcquire([custom])) closeSpellModal();
        return;
    }
    currentCharacter.spellbook.customSpells.push(custom);
    if (researchedOptionChecked('new-spell-researched') && typeof addResearchedSpellToLibrary === 'function') addResearchedSpellToLibrary(name, level, newId);
    
    closeSpellModal();
    debouncedSave();
    renderSpellbooks();
}

// ---- Add from Compendium: a searchable list grouped by spell level ----
const magCheckedSpells = new Set();
export function markCompendiumSpell(id,on) {
    if (on) magCheckedSpells.add(id);
    else magCheckedSpells.delete(id);
    renderCompendiumPreview();
}
export let magCompendiumPick = null;          // spell id chosen in the list
export function magCompendiumSpells() {
    const book = (currentCharacter && currentCharacter.spellbook) || {};
    const knownIds = new Set(book.knownSpellIds || []);
    return Object.values(GlobalSpellsDatabase).filter(s => s.casterType === 'arcane' && !knownIds.has(s.id))
        .sort((a, b) => (a.level - b.level) || String(a.name).localeCompare(String(b.name)));
}
export function openCompendiumModal() {
    if (!currentCharacter) return;
    magCompendiumPick = null;
    magCheckedSpells.clear();
    safeSetVal('compendium-search', '');
    renderCompendiumList();
    document.getElementById('compendium-modal').style.display = 'flex';
    showResearchedOption('compendium-researched', true);
    document.getElementById('compendium-search')?.focus();
}
export function renderCompendiumList() {
    const list = document.getElementById('compendium-list');
    if (!list) return;
    const q = String(document.getElementById('compendium-search')?.value || '').trim();
    const all = magCompendiumSpells();
    // The sheet's search (js/search.js): every word somewhere in the spell, names that match first.
    const shown = searchList(all, s => s.name, spellSearchTexts, q);
    if (magCompendiumPick && !shown.some(s => s.id === magCompendiumPick)) magCompendiumPick = null;
    if (!all.length) list.innerHTML = '<div class="ledger-note">Every compendium spell is already in your spellbook.</div>';
    else if (!shown.length) patchHtml(list, `<div class="ledger-note">No spell matches “${escapeHtml(q)}”.</div>`);
    else {
        const levels = [...new Set(shown.map(s => s.level))];
        patchHtml(list, levels.map(l => `<div class="mag-comp-group" role="group" aria-label="Level ${l} spells">
            <div class="eyebrow mag-comp-level">Level ${l}${warriorClass(currentCharacter) ? ' · '+warriorLearningLabel(l) : ''}</div>
            ${shown.filter(s => s.level === l).map(s => `<div class="mag-comp-choice"><input type="checkbox" aria-label="Select ${escapeHtml(s.name)}" data-on-change="markCompendiumSpell('${jsStr(s.id)}',this.checked)" ${magCheckedSpells.has(s.id)?'checked':''}><button type="button" class="mag-comp-item${s.id === magCompendiumPick ? ' on' : ''}" aria-pressed="${s.id === magCompendiumPick}" data-on-click="pickCompendiumSpell('${jsStr(s.id)}')">${escapeHtml(s.name)}</button></div>`).join('')}
        </div>`).join(''));
    }
    renderCompendiumPreview();
}
export function pickCompendiumSpell(id) {
    magCompendiumPick = id;
    document.querySelectorAll('#compendium-list .mag-comp-item').forEach(b => {
        const on = b.getAttribute('data-on-click') === `pickCompendiumSpell('${id}')`;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    renderCompendiumPreview();
}
export function renderCompendiumPreview() {
    const preview = document.getElementById('compendium-preview');
    const addBtn = document.getElementById('compendium-add');
    const s = magCompendiumPick ? GlobalSpellsDatabase[magCompendiumPick] : null;
    if (addBtn) { addBtn.disabled = !s && !magCheckedSpells.size; addBtn.textContent = magCheckedSpells.size ? 'Add selected ('+magCheckedSpells.size+')' : s ? `Add ${s.name}` : 'Add'; }
    if (!preview) return;
    if (!s) { preview.innerHTML = '<span class="ledger-note">Choose a name to preview it. Tick several spells to add them together, even across searches. The research option applies to all selected spells.</span>'; return; }
    const meta = [['Level', s.level], ['Range', s.range], ['Duration', s.duration], ['Effect', s.effect]].filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (warriorClass(currentCharacter)) meta.splice(1,0,['Learning check',warriorLearningLabel(s.level)]);
    patchHtml(preview, `<strong>${escapeHtml(s.name)}</strong>
        <div class="mag-comp-meta">${meta.map(([k, v]) => `<span><span class="eyebrow">${k}</span> ${escapeHtml(String(v))}</span>`).join('')}</div>
        <div class="mag-comp-desc">${escapeHtml(s.description || '')}</div>
        ${s.source ? `<div class="patron-spell-src">${escapeHtml(s.source)}</div>` : ''}`);
}

export function closeCompendiumModal() {
    document.getElementById('compendium-modal').style.display = 'none';
    magCompendiumPick = null;
}

export async function addSpellFromCompendium() {
    if (!currentCharacter) return;
    const selected = magCheckedSpells.size ? [...magCheckedSpells] : [magCompendiumPick];
    const available = new Set(magCompendiumSpells().map(s=>s.id));
    const additions = selected.filter(id=>available.has(id));
    if (!additions.length) return;
    if (warriorClass(currentCharacter)) {
        if (await warriorAcquire(additions.map(id=>GlobalSpellsDatabase[id]))) closeCompendiumModal();
        return;
    }
    const book = currentCharacter.spellbook ||= { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const researched = researchedOptionChecked('compendium-researched');
    for (const id of additions) {
        const sp = GlobalSpellsDatabase[id];
        (book.knownSpellIds ||= []).push(id);
        if (researched) addResearchedSpellToLibrary(sp.name,sp.level,sp.id);
    }
    closeCompendiumModal();
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
    sheetToast((additions.length===1 ? GlobalSpellsDatabase[additions[0]].name : additions.length+' spells')+' added to your spellbook.');
}

// Esc and backdrop clicks for the spell windows (the compendium is a picker; the custom form asks first).
(function magBindSpellWindows() {
    const bind = () => {
        const comp = document.getElementById('compendium-modal');
        const form = document.getElementById('custom-spell-modal');
        if (typeof registerModalCloser === 'function') {
            registerModalCloser('compendium-modal', closeCompendiumModal);
            registerModalCloser('custom-spell-modal', magCloseSpellModalAsk);
        }
        if (comp && !comp.__magBound) { comp.__magBound = true; comp.addEventListener('click', e => { if (e.target === comp) closeCompendiumModal(); }); }
        if (form && !form.__magBound) { form.__magBound = true; form.addEventListener('click', e => { if (e.target === form) magCloseSpellModalAsk(); }); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();

// "Prepared only" view, per spellbook (saved on the character as spellbook.view[key]).
// Until the player chooses, it is on as soon as anything is prepared in that book.
export function magPreparedOnly(book, key, anyPrepared) {
    const v = book && book.view && typeof book.view === 'object' ? book.view[key] : undefined;
    if (v === 'prepared') return true;
    if (v === 'all') return false;
    return Boolean(anyPrepared);
}
export function setSpellbookView(key, preparedOnly) {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!book.view || typeof book.view !== 'object') book.view = {};
    book.view[key] = preparedOnly ? 'prepared' : 'all';
    debouncedSave();
    renderSpellbooks();
}

// One line per spell (name, key number, save) or the full view, per spellbook; saved with the character.
export function magOneLine(book, key) {
    return Boolean(book && book.lineView && typeof book.lineView === 'object' && book.lineView[key] === 'one');
}
export function setSpellLineView(key, one) {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!book.lineView || typeof book.lineView !== 'object') book.lineView = {};
    book.lineView[key] = one ? 'one' : 'full';
    debouncedSave();
    renderSpellbooks();
}
// A reversible spell prepared as its reverse (Cure Light Wounds as Cause Light Wounds): the sheet shows the
// reverse's name and numbers, here and in the "at the table" panel. Saved with the character.
export function toggleSpellReversed(spellId) {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    const book = currentCharacter.spellbook;
    if (!book.reversedSpells || typeof book.reversedSpells !== 'object') book.reversedSpells = {};
    if (book.castSpells?.[spellId]>0) return sheetToast('This spell has spent copies. Undo the cast marks first or wait until rest.');
    if (book.reversedSpells[spellId]) delete book.reversedSpells[spellId]; else book.reversedSpells[spellId] = true;
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}
// Search (js/search.js): every word typed must appear somewhere in the spell (name, text, effect,
// range or duration); when they are not all in the name, the bit of the text where they were found.
const spellSearchTexts = s => [s.name, s.description, s.effect, s.range, s.duration, s.source, s.grantNote, spellFactsCached(s).reverse];
export function spellBookTexts(book,s) {
    const note = book.annotations?.[s.id] || {};
    return [...spellSearchTexts(s),note.tags,note.notes,note.source,note.date,note.cost];
}
export function spellStatusMatches(book,s,status) {
    const prepared = Number(book.preparedSpells?.[s.id]) || 0;
    const cast = Number(book.castSpells?.[s.id]) || 0;
    switch (status) {
        case 'ready': return prepared>cast;
        case 'spent': return prepared>0 && cast>=prepared;
        case 'unprepared': return !prepared;
        case 'favorite': return !!book.annotations?.[s.id]?.favorite;
        case 'noted': return !!book.annotations?.[s.id]?.notes;
        case 'custom': return !!s.isCustom;
        case 'patron': return !!s.grantedBy;
        default: return true;
    }
}
const magStatusChoices = [['','Any status'],['ready','Ready'],['spent','Fully spent'],['unprepared','Unprepared'],
    ['favorite','Favourites'],['noted','With notes'],['custom','Custom'],['patron','Patron spells']];
const magStatus = {}, magLevel = {};
export function magNarrow(key,kind,value) {
    if (kind==='level') magLevel[key]=Number(value);
    else if (kind==='status') magStatus[key]=value;
    else {
        magLevel[key]=0;
        magStatus[key]=spellFilter[key]=spellSearchText[key]='';
    }
    renderSpellbooks();
}
export function spellMatchesSearch(s, q) { return matchesWords(spellSearchTexts(s), q); }
export function spellSearchSnippet(s, q) {
    return findSnippetHtml(s.name, [s.description, s.effect, s.range, s.duration], q, { cls: 'mag-find', title: "Found in the spell's text" });
}

// Spell descriptions the player has opened, per spellbook, so they stay open when the book is redrawn.
export const magOpenSpells = {};
export let magOpenOwner = null;               // the character those open spells belong to
export function magOpenSet(key) {
    if (magOpenOwner !== currentCharacter) {
        magOpenOwner = currentCharacter;
        for (const map of [magOpenSpells,magLevel,magStatus,spellFilter,spellSearchText])
            Object.keys(map).forEach(k=>delete map[k]);
    }
    return magOpenSpells[key] || (magOpenSpells[key] = new Set());
}

export const MAG_LEVEL_WORDS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth'];

function spellbookTitle(profile) {
    return profile.title || (profile.spellList === 'fairy' ? 'Fairy Spells' : profile.spellList === 'dryad' ? 'Druid Spells'
        : profile.type === 'arcane' ? 'Arcane Spellbook' : 'Divine Prayers');
}

export function availableSpellbooks(ch) {
    if (!ch) return [];
    return getCasterProfiles(ch).filter(p => p.type && Array.isArray(p.slots) && p.slots.length && Number(p.effectiveLevel) > 0 && !p.notReadyNote)
        .map(p => ({ ...p, title: spellbookTitle(p), anchor: p.key === 'option' ? 'spellbook-section-option' : 'spellbook-section' }));
}

export function renderSpellbook(profile, containerId = 'spellbook-section') {
    const container = document.getElementById(containerId);
    if (!container) return;
    const key = (profile && profile.key) || 'main';

    if (profile && profile.notReadyNote) {
        container.style.display = 'block';
        patchHtml(container, `<div class="panel-head"><h2>${escapeHtml(profile.title || 'Spells')}</h2></div><div class="ledger-note">${escapeHtml(profile.notReadyNote)}</div>`);
        return;
    }

    if (!profile || !profile.type || !profile.slots || profile.slots.length === 0 || Number(profile.effectiveLevel) <= 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    container.style.display = 'block';
    const title = spellbookTitle(profile);
    const maxSpellLevel = profile.slots.length;
    const book = (currentCharacter && currentCharacter.spellbook) || { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    
    const allSpells = getSpellsForProfile(profile, book, currentCharacter && currentCharacter.deity);

    let tiersHtml = '';
    const openSet = magOpenSet(key);
    const spellQuery = String(spellSearchText[key] || '').trim().toLowerCase();
    const spellSort = SPELL_SORTS.some(o => o.value === book.sortBy) ? book.sortBy : 'book';
    const safeSlots = profile.slots || [];
    const prepMap = book.preparedSpells || {};
    const castMap = book.castSpells || {};
    let preparedTotal = 0, castTotal = 0;
    // Spell Combination (GAZ3 Great School course): prepare any mix within the total spell levels.
    const combo = spellCombinationActive(profile);
    const capacity = safeSlots.reduce((sum, n, i) => sum + (Number(n) || 0) * (i + 1), 0);
    const levelsUsed = allSpells.filter(s => s.level <= maxSpellLevel).reduce((sum, s) => sum + (prepMap[s.id] || 0) * s.level, 0);
    const anyPrepared = allSpells.some(s => s.level <= maxSpellLevel && (prepMap[s.id] || 0) > 0);
    const locked = Boolean(isSpellbookLocked);
    // Unlocked for editing, or searching: every spell is shown.
    const preparedOnlyChoice = magPreparedOnly(book, key, anyPrepared);
    const status = magStatus[key] || '';
    const levelFilter = magLevel[key]<=maxSpellLevel ? magLevel[key] : 0;
    const preparedOnly = preparedOnlyChoice && locked && !spellQuery && !status;
    const matchesBook = s => spellBookTexts(book,s);
    const future = profile.type==='arcane' && !profile.spellList && !levelFilter && !['ready','spent'].includes(status)
        ? searchList(allSpells.filter(s=>s.level>maxSpellLevel && spellStatusMatches(book,s,status)
            && (!spellFilter[key] || spellHas(s,spellFilter[key]))),s=>s.name,matchesBook,spellQuery).sort((a,b)=>a.level-b.level) : [];
    const oneLine = magOneLine(book, key);
    let hiddenCount = 0;

    for (let lvl = 1; lvl <= maxSpellLevel; lvl++) {
        const slotCount = safeSlots[lvl - 1] || 0;
        const spellsOfLevel = sortSpellList(allSpells.filter(s => s.level === lvl), spellSort, prepMap);
        const totalPreparedInTier = spellsOfLevel.reduce((sum, s) => sum + (prepMap[s.id] || 0), 0);
        const castInTier = spellsOfLevel.reduce((sum, s) => sum + Math.min(castMap[s.id] || 0, prepMap[s.id] || 0), 0);
        preparedTotal += totalPreparedInTier; castTotal += castInTier;
        // Tabi (PC2): spell levels 1-3 and 4-6 each share one pool of spells.
        if (levelFilter && levelFilter!==lvl) continue;
        const pool = Array.isArray(profile.slotPools) ? profile.slotPools.find(([a, b]) => lvl >= a && lvl <= b) : null;
        const poolPrepared = pool ? allSpells.filter(s => s.level >= pool[0] && s.level <= pool[1]).reduce((sum, s) => sum + (prepMap[s.id] || 0), 0) : 0;
        const poolCapacity = pool ? safeSlots[pool[0]-1] || 0 : 0;
        const isTierFull = combo ? levelsUsed + lvl > capacity : pool ? poolPrepared >= poolCapacity : totalPreparedInTier >= slotCount;
        const slotText = combo ? `Prepared ${totalPreparedInTier}` : pool ? `Levels ${pool[0]}-${pool[1]}: ${poolPrepared} / ${poolCapacity}` : `Slots: ${totalPreparedInTier} / ${slotCount}`;
        const levelWord = MAG_LEVEL_WORDS[lvl - 1] || String(lvl);
        const fullTitle = combo ? 'Not enough spell levels left for another spell of this level' : `All ${levelWord.toLowerCase()}-level slots are used`;

        // Search box: show only matching spells (counts and slots still include every spell).
        let shownOfLevel = searchList(spellsOfLevel, s => s.name, matchesBook, spellQuery);
        if (status) shownOfLevel = shownOfLevel.filter(s=>spellStatusMatches(book,s,status));
        // Quick filter: does damage, heals, allows a save... (js/spell-facts.js).
        const spellKind = spellFilter[key] || '';
        if (spellKind) shownOfLevel = shownOfLevel.filter(s => spellHas(s, spellKind));
        if ((spellQuery || spellKind || status) && !shownOfLevel.length) continue;
        if (preparedOnly) {
            const before = shownOfLevel.length;
            shownOfLevel = shownOfLevel.filter(s => (prepMap[s.id] || 0) > 0);
            hiddenCount += before - shownOfLevel.length;
        }
        const spellsListHtml = shownOfLevel.map(s => {
            const count = prepMap[s.id] || 0;
            const cast = Math.min(castMap[s.id] || 0, count);
            const nameText = escapeHtml(s.name);
            const isOpen = openSet.has(s.id);
            const detailsId = `spell-details-${key}-${s.id}`;
            // One pip per prepared copy: filled = already cast today.
            const pipsHtml = count > 0
                ? `<div class="cast-pips mag-pips" role="group" aria-label="${nameText}: ${count - cast} of ${count} ready">${Array.from({ length: count }, (_, i) => {
                    const spent = i < cast;
                    const label = spent ? `Un-mark one ${nameText} cast` : `Mark one ${nameText} cast`;
                    return `<button type="button" class="cast-pip${spent ? ' spent' : ''}" data-on-click="toggleSpellCast('${jsStr(s.id)}', ${i})" title="${spent ? 'Cast: click to un-mark' : 'Ready: click when cast'}" aria-label="${label}"></button>`;
                }).join('')}</div>`
                : '';
            const allSpent = count > 0 && cast >= count;
            // Range, duration and effect as written, with any "per level" number worked out for this caster.
            const casterLvl = Number(profile.effectiveLevel) || 0;
            const metaLine = (label, v) => { if (!v) return ''; const w = perLevelText(v, casterLvl); return `<div><span class="mag-meta-label">${label}</span> ${escapeHtml(v)}${w !== v ? ` <span class="sf-lv" title="At caster level ${casterLvl}">= ${escapeHtml(w)}</span>` : ''}</div>`; };
            const rangeHtml = metaLine('Range', s.range);
            const durationHtml = metaLine('Duration', s.duration);
            const effectHtml = metaLine('Effect', s.effect);
            const metaBlock = (rangeHtml || durationHtml || effectHtml) 
                ? `<div class="mag-meta-block">${rangeHtml}${durationHtml}${effectHtml}</div>` 
                : '';

            const isDeletable = s.isCustom || (profile.type === 'arcane' && book.knownSpellIds && book.knownSpellIds.includes(s.id));
            const editBtnHtml = (!locked && s.isCustom)
                ? `<button type="button" class="btn btn-sm" data-on-click="openSpellModal('${jsStr(s.id)}')">${getIcon('edit', 12)} Edit spell</button>`
                : '';
            const deleteBtnHtml = (!locked && isDeletable)
                ? `<button type="button" class="btn btn-sm btn-danger" data-on-click="deleteSpell('${jsStr(s.id)}', ${Boolean(s.isCustom)})">Remove ${nameText}</button>`
                : '';
            const plusDisabled = isTierFull || warriorFormula(book,s.id)==='flawed';
            // Reversed (prepared as its reverse): the reverse's name and numbers are shown.
            const revName = spellFactsCached(s).reverse;
            const isRev = Boolean(revName && book.reversedSpells && book.reversedSpells[s.id]);
            const glanceOpts = { level: casterLvl, reversed: isRev, revAction: revName ? `toggleSpellReversed('${jsStr(s.id)}')` : '' };
            const shownName = isRev ? `${escapeHtml(revName)} <span class="mag-rev-of">(${nameText} reversed)</span>` : nameText;
            const findHtml = spellQuery ? spellSearchSnippet(s, spellQuery) : '';

            return `
            <div class="mag-spell${count > 0 ? ' prepared' : ''}${allSpent ? ' spent' : ''}${oneLine ? ' one-line' : ''}${isRev ? ' reversed' : ''}">
                <div class="mag-spell-head">
                    <div class="mag-spell-main">
                    <div class="mag-title">${spellJournalHtml(book,s,true)}
                    <button type="button" class="mag-spell-name" data-on-click="toggleSpellDetails('${jsStr(s.id)}', '${jsStr(key)}')" aria-expanded="${isOpen}" aria-controls="${detailsId}"${oneLine ? ' title="Show the full spell"' : ''}>
                        ${shownName}${warriorFormula(book,s.id)==='unverified' ? ' · Unverified' : warriorFormula(book,s.id)==='flawed' ? ' · Flawed' : ''}${s.isCustom ? ` <span class="mag-custom-mark" title="Custom spell">${getIcon('star', 12)}</span>` : ''}${s.grantedBy ? `<span class="patron-spell-tag" title="${escapeHtml(s.grantNote || '')}">${getIcon('candle', 11)}</span>` : ''}
                    </button>
                    </div>
                    <div class="mag-brief">
                    ${spellGlanceHtml(s, { ...glanceOpts, oneLine })}
                    ${pipsHtml}
                    ${findHtml}
                    </div>
                    </div>
                    <div class="mag-prep" role="group" aria-label="Prepared copies of ${nameText}">
                        <button type="button" class="mag-prep-btn" data-on-click="adjustPreparedSpell('${jsStr(s.id)}', ${lvl}, -1, ${slotCount}, '${jsStr(key)}')" ${count > cast ? '' : 'disabled'} title="${cast && count===cast ? 'Undo a cast mark or rest first' : 'Prepare one fewer'}" aria-label="Prepare one fewer ${nameText}">−</button>
                        <span class="mag-prep-count" aria-label="${count} prepared">${count}</span>
                        <button type="button" class="mag-prep-btn" data-on-click="adjustPreparedSpell('${jsStr(s.id)}', ${lvl}, 1, ${slotCount}, '${jsStr(key)}')" ${plusDisabled ? `disabled title="${fullTitle}"` : 'title="Prepare one more"'} aria-label="Prepare one more ${nameText}">+</button>
                    </div>
                </div>
                <div id="${detailsId}" class="mag-spell-details" style="display: ${isOpen ? 'block' : 'none'};">
                    ${warriorClass(currentCharacter) ? warriorSourceHtml(book,s) : ''}
                    ${oneLine ? spellGlanceHtml(s, { level: casterLvl, reversed: isRev }) : ''}
                    ${s.grantNote ? `<div class="patron-spell-note">${escapeHtml(s.grantNote)}</div>` : ''}
                    ${spellJournalHtml(book,s)}
                    ${metaBlock}
                    <div class="mag-spell-text">${spellTextHtml(s.description, casterLvl)}</div>
                    ${s.source ? `<div class="patron-spell-src">${escapeHtml(s.source)}</div>` : ''}
                    ${editBtnHtml || deleteBtnHtml ? `<div class="mag-spell-actions">${editBtnHtml}${deleteBtnHtml}</div>` : ''}
                </div>
            </div>
            `;
        }).join('');

        tiersHtml += `
            <div style="border: 1px solid ${isTierFull ? 'var(--accent-gold-dim)' : 'var(--border-color)'}; border-radius: 2px; padding: 10px; background: color-mix(in srgb, var(--text-main) 3%, transparent);">
                <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
                    <span class="note-col-title">${levelWord} Level</span>
                    <span style="font-size: var(--fs-xs); color: ${isTierFull ? 'var(--good)' : 'var(--text-muted)'}; font-family: var(--font-ui);">${slotText}${totalPreparedInTier ? ` · ${totalPreparedInTier - castInTier} left` : ''}</span>
                </div>
                ${spellsListHtml || (preparedOnly ? '<div class="ledger-note mag-none">None prepared</div>' : '')}
            </div>
        `;
    }

    const canAdd = profile.type === 'arcane' && !profile.spellList;
    const compendiumBtn = (canAdd && !locked)
        ? `<button type="button" class="btn btn-sm" data-on-click="openCompendiumModal()">+ Compendium</button>`
        : '';
    const customSpellBtn = (canAdd && !locked)
        ? `<button type="button" class="btn btn-sm" data-on-click="openSpellModal()">+ Custom spell</button>`
        : '';
    // Clerics, shamans and the like know every spell of their list: there is nothing to add.
    const fixedListNote = (!canAdd && !locked)
        ? `<div class="ledger-note mag-fixed-note">You know every spell on this list, so there are none to add. Prepare the ones you want below.</div>`
        : '';
    const hiddenNote = preparedOnly && hiddenCount
        ? `<div class="ledger-note mag-hidden-note">${hiddenCount} unprepared spell${hiddenCount === 1 ? '' : 's'} hidden. Untick “Prepared only” to prepare others.</div>`
        : '';

    patchHtml(container, `
        <div class="panel-head">
            <h2>${title}</h2>
            <div class="mag-book-tools">
                <button type="button" class="btn btn-sm${locked ? '' : ' btn-danger'}" data-on-click="toggleSpellbookLock()" title="${locked ? 'Unlock to add, edit or remove spells' : 'Lock the spellbook against changes'}">
                    ${locked ? `${getIcon('unlock', 13)} Unlock to edit` : `${getIcon('lock', 13)} Lock`}
                </button>
                <button type="button" class="btn btn-sm" data-on-click="refillSpellbook('${jsStr(key)}')" title="Marks every prepared spell in this book ready again without moving the calendar. ${campaignRecoveryHint(currentCharacter)}">Refill (no time passes)</button>
                ${compendiumBtn}
                ${customSpellBtn}
            </div>
        </div>
        ${fixedListNote}
        ${spellPlanPanel(key,profile,book,allSpells,combo)}
        <div class="tally spell-tally" style="margin-bottom: 16px;">
            <span>Casts as level <strong>${toRoman(profile.effectiveLevel)}</strong></span>
            <span>Highest spell level <strong>${maxSpellLevel}</strong></span>
            ${combo ? `<span title="Spell Combination: any mix of spell levels up to your total">Spell levels <strong>${levelsUsed} / ${capacity}</strong></span>` : ''}
            ${preparedTotal ? `<span>Spells left today <strong>${preparedTotal - castTotal} / ${preparedTotal}</strong></span>` : ''}
            <label class="list-search"><input type="search" id="spell-search-${key}" placeholder="Spells, notes, tags…" value="${escapeHtml(spellSearchText[key] || '')}" autocomplete="off" data-on-input="setSpellSearch('${jsStr(key)}', this.value)" data-on-keydown="if (event.key === 'Escape' && this.value) { event.preventDefault(); this.value = ''; setSpellSearch('${jsStr(key)}', ''); }" aria-label="Search spells"></label>
            <label class="spell-sort">Level <select class="stat-input" data-on-change="magNarrow('${jsStr(key)}','level',this.value)"><option value="0">All</option>${safeSlots.map((_,i)=>`<option value="${i+1}" ${levelFilter===i+1?'selected':''}>${i+1}</option>`).join('')}</select></label>
            <label class="spell-sort">List <select class="stat-input" data-on-change="magNarrow('${jsStr(key)}','status',this.value)">${magStatusChoices.map(([v,l])=>`<option value="${v}" ${status===v?'selected':''}>${l}</option>`).join('')}</select></label>
            <label class="spell-sort">Show <select class="stat-input" data-on-change="setSpellFilter('${jsStr(key)}', this.value)" aria-label="Show only spells that…">${SPELL_FILTERS.map(([v, l]) => `<option value="${v}" ${v === (spellFilter[key] || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="spell-sort">Sort <select class="stat-input" data-on-change="setSpellSort(this.value)" aria-label="Sort spells">${SPELL_SORTS.map(o => `<option value="${o.value}" ${o.value === spellSort ? 'selected' : ''}>${o.label}</option>`).join('')}</select></label>
            <span class="segmented mag-view" role="group" aria-label="Spell list view"><button type="button" class="${oneLine ? '' : 'on'}" aria-pressed="${!oneLine}" data-on-click="setSpellLineView('${jsStr(key)}', false)" title="Each spell with its range, duration and every tag">Full</button><button type="button" class="${oneLine ? 'on' : ''}" aria-pressed="${oneLine}" data-on-click="setSpellLineView('${jsStr(key)}', true)" title="One line per spell: its key number and save. Click a name for the rest.">One line</button></span>
            <label class="spell-sort mag-prep-only" title="${locked ? 'Hide spells with no prepared copies' : 'Every spell is shown while the book is unlocked'}"><input type="checkbox" ${preparedOnly ? 'checked' : ''} ${locked && !status && !spellQuery ? '' : 'disabled'} data-on-change="setSpellbookView('${jsStr(key)}', this.checked)"> Prepared only</label>
        </div>
        ${(status || levelFilter || spellQuery || spellFilter[key]) ? `<button type="button" class="btn btn-sm" data-on-click="magNarrow('${jsStr(key)}','reset','')">Reset filters</button>` : ''}
        ${hiddenNote}
        ${futureSpellsHtml(book,future,locked)}
        <div class="mag-tiers${oneLine ? ' one-line' : ''}">
            ${tiersHtml || (!future.length && (status || spellQuery || spellFilter[key]) ? `<div class="ledger-note">No spell matches${spellQuery ? ` “${escapeHtml(spellSearchText[key])}”` : ''}${spellFilter[key] ? ` (showing: ${escapeHtml((SPELL_FILTERS.find(x => x[0] === spellFilter[key]) || ['', ''])[1].toLowerCase())})` : ''}.</div>` : '')}
        </div>
    `);
}

// Spellbook search box, one per spellbook (not saved). The book is redrawn as you type,
// so the box gets its focus and cursor back afterwards.
export const spellSearchText = {};
// Quick filter per spellbook (not saved): '', 'damage', 'heal', 'save', 'mods', 'reverse'.
export const spellFilter = {};
export function setSpellFilter(key, value) {
    spellFilter[key] = String(value || '');
    renderSpellbooks();
}
export function setSpellSearch(key, text) {
    spellSearchText[key] = String(text || '');
    renderSpellbooks();
    const box = document.getElementById(`spell-search-${key}`);
    if (box) { box.focus(); const n = box.value.length; try { box.setSelectionRange(n, n); } catch (e) { /* search inputs */ } }
}

// How the spells inside each level are ordered.
export const SPELL_SORTS = [
    { value: 'book', label: 'Book order' },
    { value: 'name', label: 'Name (A–Z)' },
    { value: 'nameDesc', label: 'Name (Z–A)' },
    { value: 'prepared', label: 'Prepared first' },
    { value: 'special', label: 'Custom & patron first' },
];

export function sortSpellList(list, mode, prepMap = {}) {
    const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
    const out = list.slice();
    if (mode === 'name') out.sort(byName);
    else if (mode === 'nameDesc') out.sort((a, b) => byName(b, a));
    else if (mode === 'prepared') out.sort((a, b) => ((prepMap[b.id] || 0) - (prepMap[a.id] || 0)) || byName(a, b));
    else if (mode === 'special') {
        const rank = s => s.isCustom ? 0 : s.grantedBy ? 1 : 2;
        out.sort((a, b) => (rank(a) - rank(b)) || byName(a, b));
    }
    return out;
}

export function setSpellSort(mode) {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    if (mode === 'book') delete currentCharacter.spellbook.sortBy; else currentCharacter.spellbook.sortBy = mode;
    debouncedSave();
    renderSpellbooks();
}

export function spellCombinationActive(profile) {
    if (!profile || profile.type !== 'arcane' || profile.spellList || (profile.key || 'main') !== 'main') return false;
    const school = currentCharacter && currentCharacter.arcana && currentCharacter.arcana.school;
    return Boolean(school && Array.isArray(school.done) && school.done.some(x => x && x.id === 'combination') && school.useCombination !== false);
}

export function toggleSpellDetails(spellId, key = 'main') {
    const set = magOpenSet(key);
    const open = !set.has(spellId);
    if (open) set.add(spellId); else set.delete(spellId);
    const el = document.getElementById(`spell-details-${key}-${spellId}`);
    if (el) {
        el.style.display = open ? 'block' : 'none';
        const btn = document.querySelector(`[aria-controls="spell-details-${key}-${spellId}"]`);
        if (btn) btn.setAttribute('aria-expanded', String(open));
    }
}

// Tell the rest of the sheet (the status strip) that prepared or cast spells changed.
export function magSpellsChanged() {
    try { document.dispatchEvent(new CustomEvent('sheet:spells-changed')); } catch (e) { console.error(e); }
}

// Spells left today over all the character's spellbooks: prepared copies not yet cast.
// null when the character casts no spells.
// The status strip and Overview use the same eligible spell lists and cast counters.
export function preparedSpellCounts(ch) {
    if (!ch) return null;
    const profiles = availableSpellbooks(ch);
    if (!profiles.length) return null;
    const book = ch.spellbook || {};
    const prep = book.preparedSpells || {}, cast = book.castSpells || {};
    const seen = new Set(), rows = [];
    profiles.forEach(p => getSpellsForProfile(p, book, ch.deity).forEach(s => {
        if (seen.has(s.id) || s.level > p.slots.length) return;
        seen.add(s.id);
        const total = Number(prep[s.id]) || 0;
        if (total <= 0) return;
        const left = total - Math.min(Math.max(0,Number(cast[s.id]) || 0),total);
        const reverse = book.reversedSpells?.[s.id] && spellFactsCached(s).reverse;
        rows.push({ name:reverse || s.name, left, total });
    }));
    return rows;
}
export function spellsLeftToday() {
    const rows = preparedSpellCounts(currentCharacter);
    if (!rows) return null;
    return { left:rows.reduce((n,s) => n+s.left,0), total:rows.reduce((n,s) => n+s.total,0) };
}

// Mark one prepared copy of a spell as cast (or un-mark it).
export async function toggleSpellCast(spellId, pipIndex) {
    if (!currentCharacter || !currentCharacter.spellbook) return;
    const book = currentCharacter.spellbook;
    if (!book.castSpells) book.castSpells = {};
    const prepared = (book.preparedSpells || {})[spellId] || 0;
    const cast = Math.min(book.castSpells[spellId] || 0, prepared);
    const next = pipIndex < cast ? pipIndex : Math.min(prepared, pipIndex + 1);
    if (next > cast && warriorFormula(book,spellId) && !await warriorCheckCast(book,spellId)) return;
    if (next > 0) book.castSpells[spellId] = next; else delete book.castSpells[spellId];
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}

// After rest every prepared spell in this book is ready again (preparations are kept).
export function restSpellbook(profileKey = 'main') {
    if (!currentCharacter || !currentCharacter.spellbook) return;
    const book = currentCharacter.spellbook;
    const profile = getProfileByKey(profileKey);
    if (!profile || !book.castSpells) return;
    getSpellsForProfile(profile, book, currentCharacter.deity).forEach(s => { delete book.castSpells[s.id]; });
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}

// The spellbook's own refill button: no time passes, so it only clears the cast marks.
export function refillSpellbook(profileKey = 'main') {
    if (!currentCharacter) return;
    restSpellbook(profileKey);
    const profile = getProfileByKey(profileKey);
    const book = currentCharacter.spellbook || {};
    const n = profile ? getSpellsForProfile(profile, book, currentCharacter.deity).reduce((sum, s) => sum + (Number((book.preparedSpells || {})[s.id]) || 0), 0) : 0;
    if (typeof sheetToast === 'function') sheetToast(n ? `Spells refilled: all ${n} prepared spell${n === 1 ? ' is' : 's are'} ready again. The calendar did not move.` : 'Nothing to refill: no spells are prepared in this book.');
}

export function toggleSpellbookLock() {
    isSpellbookLocked = !isSpellbookLocked;
    renderSpellbooks();
}

export function adjustPreparedSpell(spellId, tier, delta, maxSlots, profileKey = 'main') {
    if (!currentCharacter) return;
    if (!currentCharacter.spellbook) currentCharacter.spellbook = { knownSpellIds: [], customSpells: [], preparedSpells: {} };
    if (!currentCharacter.spellbook.preparedSpells) currentCharacter.spellbook.preparedSpells = {};

    if (delta>0 && warriorFormula(currentCharacter.spellbook,spellId)==='flawed') return sheetToast('Rewrite this formula in Arcana first.');
    const prepMap = currentCharacter.spellbook.preparedSpells;
    const currentCount = prepMap[spellId] || 0;
    const profile = getProfileByKey(profileKey);
    if (!profile) return;
    const book = currentCharacter.spellbook;
    
    const allSpells = getSpellsForProfile(profile, book, currentCharacter.deity).filter(s => s.level === tier);

    const currentTierPrepared = allSpells.reduce((sum, s) => sum + (prepMap[s.id] || 0), 0);

    if (delta > 0) {
        if (spellCombinationActive(profile)) {
            const capacity = (profile.slots || []).reduce((sum, n, i) => sum + (Number(n) || 0) * (i + 1), 0);
            const used = getSpellsForProfile(profile, book, currentCharacter.deity)
                .filter(s => s.level <= (profile.slots || []).length)
                .reduce((sum, s) => sum + (prepMap[s.id] || 0) * s.level, 0);
            if (used + tier > capacity) return;
        } else if (Array.isArray(profile.slotPools) && profile.slotPools.some(([a, b]) => tier >= a && tier <= b)) {
            const [a, b] = profile.slotPools.find(([lo, hi]) => tier >= lo && tier <= hi);
            const inPool = getSpellsForProfile(profile, book, currentCharacter.deity).filter(s => s.level >= a && s.level <= b)
                .reduce((sum, s) => sum + (prepMap[s.id] || 0), 0);
            if (inPool >= ((profile.slots || [])[a - 1] || 0)) return;
        } else if (currentTierPrepared >= maxSlots) return;
        prepMap[spellId] = currentCount + 1;
    } else if (delta < 0) {
        if (currentCount <= 0) return;
        if (currentCount <= Number(book.castSpells?.[spellId] || 0)) {
            sheetToast('This copy is spent. Undo its cast mark first or wait until rest.');
            return;
        }
        prepMap[spellId] = currentCount - 1;
        if (prepMap[spellId] === 0) delete prepMap[spellId];
        const castMap = currentCharacter.spellbook.castSpells || {};
        if ((castMap[spellId] || 0) > (prepMap[spellId] || 0)) {
            if (prepMap[spellId]) castMap[spellId] = prepMap[spellId]; else delete castMap[spellId];
        }
    }

    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}

export async function deleteSpell(spellId, isCustom) {
    if (!currentCharacter || !currentCharacter.spellbook) return;
    const sp = isCustom ? (currentCharacter.spellbook.customSpells || []).find(s => s.id === spellId) : GlobalSpellsDatabase[spellId];
    if (currentCharacter.spellbook.castSpells?.[spellId]>0) return sheetAlert('This spell has spent copies. Undo the cast marks first or wait until rest.');
    const isConfirmed = await sheetConfirm(`Remove “${sp ? sp.name : 'this spell'}” from your spellbook?`, 'Remove');
    if (!isConfirmed) return;

    delete currentCharacter.spellbook.warriorSources?.[spellId];
    if (isCustom) {
        currentCharacter.spellbook.customSpells = currentCharacter.spellbook.customSpells.filter(s => s.id !== spellId);
    } else {
        if (currentCharacter.spellbook.knownSpellIds) {
            currentCharacter.spellbook.knownSpellIds = currentCharacter.spellbook.knownSpellIds.filter(id => id !== spellId);
        }
    }
    
    if (currentCharacter.spellbook.preparedSpells && currentCharacter.spellbook.preparedSpells[spellId]) {
        delete currentCharacter.spellbook.preparedSpells[spellId];
    }
    if (currentCharacter.spellbook.castSpells) delete currentCharacter.spellbook.castSpells[spellId];
    
    debouncedSave();
    renderSpellbooks();
    magSpellsChanged();
}

export function getTurningLevel(character) {
    if (!character) return 0;
    const cls = character.characterClass || '';
    const sub = character.subClass || '';
    const lvl = Number(character.level) || 1;
    
    if (cls === 'Cleric') return lvl;
    const option = (typeof getClassOption === 'function') ? getClassOption(character) : null;
    if (option && option.turnsUndead) return option.ownXpTrack ? (Number(character.subClassLevel) || 1) : lvl;   // Shadow Shaman: as a Cleric of her shaman level
    if (cls === 'Fighter' && lvl >= 9 && (sub === 'Paladin' || sub === 'Avenger')) return chivalricLevel(lvl);
    return 0;
}

export function renderTurnUndead() {
    const container = document.getElementById('turn-undead-section');
    const grid = document.getElementById('turn-undead-grid');
    const badge = document.getElementById('turn-level-badge');
    if (!container || !grid || !badge) return;

    const turnLvl = getTurningLevel(currentCharacter);
    if (turnLvl <= 0 || !ClassesDatabase['Cleric'] || !ClassesDatabase['Cleric'].turnMatrix) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    badge.innerText = String(turnLvl);
    grid.innerHTML = '';

    const types = ClassesDatabase['Cleric'].undeadTypes || [];
    const safeLvl = Math.min(36, Math.max(1, turnLvl));
    const matrixRow = ClassesDatabase['Cleric'].turnMatrix[safeLvl] || [];

    types.forEach((undead, index) => {
        const result = matrixRow[index];
        if (!result || result === '-') return;

        let displayResult = '';
        let color = 'var(--text-main)';
        
        // Table 4-2b: a number is the 2d6 roll needed; T turns, D destroys (HD affected: 2d6, 3d6 for D, 4d6 for X).
        let bigText = result, subText = '';
        if (!isNaN(result)) { bigText = `${result}+`; subText = 'Roll 2d6 to turn'; }
        else if (result === 't') { bigText = 'T'; subText = 'Turns automatically'; color = 'var(--good)'; }
        else if (result === 'd') { bigText = 'D'; subText = 'Destroys · 2d6 HD'; color = 'var(--accent-gold)'; }
        else if (result === 'D') { bigText = 'D'; subText = 'Destroys · 3d6 HD'; color = 'var(--accent-gold)'; }
        else if (result === 'X') { bigText = 'D'; subText = 'Destroys · 4d6 HD'; color = 'var(--accent-gold)'; }
        displayResult = bigText;

        grid.innerHTML += `
            <div class="stat-box">
                <span class="name">${escapeHtml(undead)}</span>
                <span class="big" style="color: ${color};">${escapeHtml(bigText)}</span>
                <span class="sub">${escapeHtml(subText)}</span>
            </div>
        `;
    });
}

// Thief-style abilities for every class that has them, as { name, value, note }.
// Thief and Rake use Table 4-9; Mystics their own Table 4-8 column; Bandits and
// Bounty Hunters borrow Thief values at an adjusted level (Mystara Extra Rules Compendium).
export function getThiefAbilities(character) {
    const thief = ClassesDatabase['Thief'];
    if (!character || !thief || !thief.thiefSkillsMatrix) return [];
    const cls = character.characterClass || '';
    const lvl = Math.min(36, Math.max(1, Number(character.level) || 1));
    const names = thief.thiefSkillsList || [];
    const at = (skill, thiefLevel) => {
        const row = thief.thiefSkillsMatrix[Math.min(36, Math.max(1, thiefLevel))] || [];
        return row[names.indexOf(skill)];
    };
    const list = [];
    const add = (name, value, note = '') => { if (value !== undefined && value !== '-') list.push({ name, value, note }); };

    if (cls === 'Thief' || cls === 'Rake' || cls === 'Assassin') {
        names.forEach(n => {
            if (cls === 'Rake' && n === 'Pick Pockets') return;       // rakes do not steal
            if (cls === 'Assassin' && (n === 'Read Languages' || n === 'Use Magic-User Scroll')) return;   // Maganshire: never learned
            add(n, at(n, lvl));
        });
    } else if (cls === 'Mystic') {
        const row = ClassesDatabase['Mystic']?.mysticTable?.thiefAbilities?.[lvl] || [];
        ['Find Traps', 'Remove Traps', 'Climb Walls', 'Move Silently', 'Hide in Shadows'].forEach((n, i) => add(n, row[i]));
    } else if (cls === 'Bandit') {
        add('Climb Walls', at('Climb Walls', lvl));
        add('Hide in Natural Terrain', at('Hide in Shadows', lvl), 'Camouflage outdoors');
        add('Find Outdoor Traps', at('Find Traps', lvl), 'Outdoors only; one try per trap');
        add('Remove Outdoor Traps', at('Remove Traps', lvl), 'Outdoors only; one try per trap');
        add('Cover Tracks', Math.min(100, 50 + 3 * (lvl - 1)), `Up to ${lvl} turn(s) per day`);
        add('Track (outdoors)', 75, '+2%/creature, -10%/day, -25%/hr rain');
    } else if (ClassesDatabase[cls]?.thiefSkillTable) {
        // PC2 tabi and gremlin: their own percentages by stage and level.
        const tbl = ClassesDatabase[cls].thiefSkillTable;
        const stage = (typeof getCreatureStage === 'function') ? getCreatureStage(character) : null;
        const row = stage ? (stage.thiefSkills || []) : (tbl.levels[lvl] || []);
        tbl.names.forEach((n, i) => add(n, row[i]));
    } else if (Array.isArray(ClassesDatabase[cls]?.thiefSkillsAs)) {
        // PC1: a rogue sidhe as a thief of its level; a woodrake by its own steps (and by stage while growing).
        const stage = (typeof getCreatureStage === 'function') ? getCreatureStage(character) : null;
        const tl = stage ? (Number(stage.thiefLevel) || 0) : (Number(ClassesDatabase[cls].thiefSkillsAs[lvl]) || 0);
        if (tl > 0) names.forEach(n => add(n, at(n, tl), tl !== lvl || stage ? `As a level ${tl} Thief` : ''));
    } else if (cls === 'Bounty Hunter' && lvl >= 2) {
        const half = Math.max(1, Math.floor(lvl / 2));
        add('Open Locks', at('Open Locks', half), `As a level ${half} Thief`);
        add('Pick Pockets', at('Pick Pockets', half), `As a level ${half} Thief`);
        ['Move Silently', 'Hide in Shadows', 'Climb Walls'].forEach(n => add(n, at(n, lvl - 1), `As a level ${lvl - 1} Thief`));
    }

    // Compendium: Remove Traps sets the trap off if the roll is more than twice the chance.
    list.forEach(item => {
        if (/Remove/.test(item.name) && typeof item.value === 'number') {
            const trigger = item.value * 2;
            const text = trigger >= 100 ? 'Never triggers on a failed roll' : `Trap triggers on a roll over ${trigger}%`;
            item.note = item.note ? `${item.note}. ${text}` : text;
        }
    });
    return list;
}

export function renderThiefSkills() {
    const container = document.getElementById('thief-skills-section');
    const grid = document.getElementById('thief-skills-grid');
    if (!container || !grid || !currentCharacter) return;

    const abilities = getThiefAbilities(currentCharacter);
    if (abilities.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    patchHtml(grid, abilities.map(a => `
            <div class="stat-box">
                <span class="name">${escapeHtml(a.name)}</span>
                <span class="big">${a.value}%</span>
                ${a.note ? `<span class="sub" style="font-size: var(--fs-sm);">${escapeHtml(a.note)}</span>` : ''}
            </div>
        `).join(''));
}

// The functions the page's controls may call (js/actions.js).
registerActions({
    setSpellFilter, setSpellLineView, toggleSpellReversed,
    renderClassProficiencies, updateClassFeaturesDisplay, chivalricLevel, pc2NamedSpells,
    getSpellsForProfile, withPatronSpells, itemUseRowText, getCasterProfile, getCasterProfiles,
    getProfileByKey, renderSpellbooks, openSpellModal, showResearchedOption, researchedOptionChecked,
    closeSpellModal, magCloseSpellModalAsk, saveCustomSpell, magCompendiumSpells, openCompendiumModal,
    renderCompendiumList, pickCompendiumSpell, renderCompendiumPreview, closeCompendiumModal,
    markCompendiumSpell, magNarrow, addSpellFromCompendium, magPreparedOnly, setSpellbookView, magOpenSet, renderSpellbook,
    setSpellSearch, sortSpellList, setSpellSort, spellCombinationActive, toggleSpellDetails,
    magSpellsChanged, spellsLeftToday, toggleSpellCast, restSpellbook, refillSpellbook,
    toggleSpellbookLock, adjustPreparedSpell, deleteSpell, getTurningLevel, renderTurnUndead,
    getThiefAbilities, renderThiefSkills
});
