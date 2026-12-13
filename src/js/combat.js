import { effectBonus } from './effect-rules.js';
import { registerActions } from './actions.js';
import {
    clampInt, debouncedSave, escapeHtml, getClassOption, getCreatureStage, safeSetText, safeSetVal,
    sheetConfirm, sheetToast
} from './state.js';
import { spellsLeftToday } from './magic.js';
import { getEffectiveScore, getNaturalArmourClass, isShieldItem } from './paperdoll.js';
import { calculateCarriedWeight } from './inventory-rules.js';
import { getEncumbranceTier, syncMovementLoadOptions } from './inventory.js';
import { drawingFor, patchHtml } from './morph.js';
import { headingWords, unfoldCard } from './folds.js';
import { getIcon } from './icons.js';
import { artifactsBlocking } from './artifacts.js';

export function getHpFormula(character) {
    if (!character) return '';
    const className = character.characterClass || 'Fighter';
    const lvl = clampInt(character.level, 1, 36, 1);
    const classInfo = window.ClassesDatabase[className];
    const hdSize = classInfo ? classInfo.hitDie : 8;
    
    // Fixed hit points per level after 9th (DD Chapter 4): Fighter/Dwarf/Thief/Mystic +2, others +1.
    // A class option can change it (Shadow Elf +2, Shadow Shaman +1).
    const option = (typeof getClassOption === 'function') ? getClassOption(character) : null;
    const perLvlBonus = option?.hpPerLevelAfter9 ?? classInfo?.hpPerLevelAfter9 ?? 1;
    const conMod = Number(character.abilities?.constitution?.modifier) || 0;
    const dieBonus = Number(classInfo?.hpDieBonus) || 0;           // Bandit: 1d6+1 per level

    // Creature heroes (PC1/PC2): their own Hit Dice table, including stages before 1st level.
    if (Array.isArray(classInfo?.hitDiceTable)) {
        const stage = (typeof getCreatureStage === 'function') ? getCreatureStage(character) : null;
        const [dice, plus] = stage ? [stage.dice, 0] : (classInfo.hitDiceTable[lvl] || [1, 0]);
        let f = `${dice}d${stage?.die || hdSize}${plus ? ` + ${plus}` : ''}`;
        const con = conMod * dice;                          // Con applies to Hit Dice only
        if (con !== 0) f += ` (${con > 0 ? '+' : ''}${con} Con)`;
        return f;
    }

    let diceCount = Math.min(lvl, 9);
    let formula = `${diceCount}d${hdSize}${dieBonus ? `+${diceCount * dieBonus}` : ''}`;
    if (lvl > 9) {
        let after9 = (lvl - 9) * perLvlBonus;
        // Arcane Warrior (Compendium): +1 hp per level after 9th, but only for the levels
        // gained as an Arcane Warrior; earlier Fighter levels keep the Fighter's +2.
        if (className === 'Fighter' && character.subClass === 'Arcane Warrior') {
            const aw = window.ClassesDatabase['Arcane Warrior'];
            const start = Math.max(9, clampInt(character.arcaneWarriorStartLevel, 9, 36, 9));
            const fighterLevels = Math.max(0, Math.min(lvl, start) - 9);
            after9 = fighterLevels * perLvlBonus + Math.max(0, lvl - Math.max(start, 9)) * (aw?.hpPerLevelAfter9 ?? 1);
        }
        formula += ` + ${after9}`;
    }
    const totalConBonus = conMod * diceCount;
    if (totalConBonus !== 0) {
        formula += ` (${totalConBonus > 0 ? '+' : ''}${totalConBonus} Con)`;
    }
    return formula;
}

export function updateCombatVitals() {
    if (!window.currentCharacter) return;
    const char = window.currentCharacter;

    const hpCurrent = Number(document.getElementById('hp-current')?.value) || 0;
    const hpMax = Math.max(1, Number(document.getElementById('hp-max')?.value) || 1);
    const hpBadge = document.getElementById('hp-status-badge');
    const formulaDisplay = document.getElementById('hp-formula-display');
    const headerFormula = document.getElementById('header-hp-formula');

    const formula = getHpFormula(char);
    if (formulaDisplay) formulaDisplay.innerText = formula;
    if (headerFormula) headerFormula.innerText = formula;

    if (hpBadge) {
        const pct = (hpCurrent / hpMax) * 100;
        if (hpCurrent <= 0) {
            // Compendium "Dying and Death": first Death save at the end of the NEXT round,
            // then every round until First Aid or magical healing.
            hpBadge.innerText = 'Dying: save vs Death each round';
            hpBadge.title = 'First Death saving throw at the end of the next round, then at the end of every round until tended with First Aid or magically healed.';
            hpBadge.style.color = 'var(--danger)';
            hpBadge.style.borderColor = 'var(--danger)';
            hpBadge.style.background = 'color-mix(in srgb, var(--danger) 15%, transparent)';
        } else if (pct <= 25) {
            hpBadge.title = '';
            hpBadge.innerText = 'Critical';
            hpBadge.style.color = 'var(--warn-strong)';
            hpBadge.style.borderColor = 'var(--warn-strong)';
            hpBadge.style.background = 'color-mix(in srgb, var(--warn-strong) 15%, transparent)';
        } else if (pct <= 50) {
            hpBadge.innerText = 'Bloodied';
            hpBadge.style.color = 'var(--warn)';
            hpBadge.style.borderColor = 'var(--warn)';
            hpBadge.style.background = 'color-mix(in srgb, var(--warn) 15%, transparent)';
        } else {
            hpBadge.innerText = 'Healthy';
            hpBadge.style.color = 'var(--good)';
            hpBadge.style.borderColor = 'var(--good)';
            hpBadge.style.background = 'color-mix(in srgb, var(--good) 15%, transparent)';
        }
    }

    const dexMod = Number(char.abilities?.dexterity?.modifier) || 0;
    const baseArmorRaw = document.getElementById('ac-base')?.value;
    // AC 0 is a real armour class (suit armour, magic), so only an empty or bad value falls back to 9.
    const baseArmor = (baseArmorRaw === '' || baseArmorRaw == null || !Number.isFinite(Number(baseArmorRaw))) ? 9 : Number(baseArmorRaw);
    const totalAC = baseArmor - dexMod;

    safeSetVal('combat-ac', totalAC);
    const dexHint = document.getElementById('ac-dex-hint');
    if (dexHint) {
        dexHint.innerText = `Dex: ${dexMod > 0 ? '-' + dexMod : (dexMod < 0 ? '+' + Math.abs(dexMod) : '0')} AC`;
        // Rake (Compendium): Dexterity modifier to AC is doubled against melee opponents.
        if (char.characterClass === 'Rake' && dexMod !== 0) {
            dexHint.innerText += ` · vs melee AC ${baseArmor - 2 * dexMod}`;
        }
    }

    const initBonus = Number(document.getElementById('init-bonus')?.value) || 0;
    const totalInit = dexMod + initBonus + effectBonus(char, 'initiative');
    safeSetText('init-total', totalInit >= 0 ? `+${totalInit}` : `${totalInit}`);

    // The load follows what is carried and the class's own table (centaurs move faster), so a
    // class change shows the right speed at once, not only after the Inventory tab is opened.
    const loadSel = document.getElementById('movement-load');
    if (loadSel && typeof syncMovementLoadOptions === 'function' && typeof calculateCarriedWeight === 'function' && typeof getEncumbranceTier === 'function') {
        syncMovementLoadOptions(char);
        const tier = getEncumbranceTier(calculateCarriedWeight(char), char);
        if (tier) loadSel.value = String(tier.speed);
    }
    // 0 is a real speed (immobile), so only an empty value falls back to 120'.
    const rawSpeed = document.getElementById('movement-load')?.value;
    const baseTurnSpeed = (rawSpeed === '' || rawSpeed == null) ? 120 : Number(rawSpeed);

    // Mystics move faster (DD Table 4-8); encumbrance slows them in the same proportion.
    const mysticTable = window.ClassesDatabase[char.characterClass]?.mysticTable;
    const lvl = clampInt(char.level, 1, 36, 1);
    const loadedSpeed = mysticTable
        ? Math.floor(mysticTable.movementPerRound[lvl] * baseTurnSpeed / 120)
        : Math.floor(baseTurnSpeed / 3);
    const encounterSpeed = loadedSpeed ? Math.max(0, loadedSpeed + effectBonus(char, 'movement')) : 0;
    const turnSpeed = encounterSpeed * 3;

    // The load is set by what the Inventory says is carried: shown as text, not a choice.
    const loadText = document.getElementById('movement-load-text');
    if (loadText && loadSel) {
        const opt = loadSel.options[loadSel.selectedIndex];
        loadText.textContent = opt ? opt.textContent : `${baseTurnSpeed}'`;
    }

    safeSetText('speed-explore', `${turnSpeed}'`);
    safeSetText('speed-encounter', `${encounterSpeed}'`);
    safeSetText('speed-running', `${turnSpeed}'`);

    // Flyers (PC1 Table 18a: hsiao, pixie, sprite, woodrake in drake form): flying speed by load.
    const flyTable = window.ClassesDatabase[char.characterClass]?.flyingTable;
    const flyEl = document.getElementById('speed-fly');
    if (flyEl) {
        if (Array.isArray(flyTable) && flyTable.length && typeof calculateCarriedWeight === 'function') {
            const row = flyTable.find(r => calculateCarriedWeight(char) <= r.max);
            flyEl.textContent = !row ? 'Too heavy to fly'
                : `Flying ${row.speed}' (${row.speed / 3}')` + (row === flyTable[0] ? '' : ' · rest 1 turn after every 3');
            flyEl.style.display = '';
        } else {
            flyEl.style.display = 'none';
        }
    }
    renderStatusStrip();
}

// ---- Status strip (under the tab bar, on every tab) and Damage / Heal -----------------------
// Spells left come from window.spellsLeftToday() ({ left, total } or null), provided by the spells
// module, which also dispatches 'sheet:spells-changed' on document when casting or resting.
export function statusStripBuild(strip) {
    strip.innerHTML = `
        <span class="ss-item" title="Hit points: current / maximum">
            <span class="ss-label">HP</span>
            <span class="ss-value" id="ss-hp-cur">0</span><span aria-hidden="true">/</span><span class="ss-value" id="ss-hp-max" style="font-weight: 600;">0</span>
            <span class="ss-temp" id="ss-hp-temp"></span>
        </span>
        <span class="ss-adjust" role="group" aria-label="Damage or heal">
            <input type="number" id="ss-amount" class="hp-adjust-input" min="0" placeholder="0" aria-label="Amount of damage or healing">
            <button type="button" class="btn btn-sm hp-dmg-btn" data-on-click="hpApplyAmount('damage', 'ss-amount')" title="Takes temporary hit points first, then current hit points">Damage</button>
            <button type="button" class="btn btn-sm hp-heal-btn" data-on-click="hpApplyAmount('heal', 'ss-amount')" title="Restores current hit points up to the maximum">Heal</button>
        </span>
        <span class="ss-sep" aria-hidden="true"></span>
        <span class="ss-item" title="Armour class (lower is better)"><span class="ss-label">AC</span><span class="ss-value" id="ss-ac">9</span></span>
        <span class="ss-item" title="Roll needed to hit AC 0"><span class="ss-label">THAC0</span><span class="ss-value" id="ss-thac0">19</span></span>
        <button type="button" data-on-click="openSheetSpellbook()" class="ss-item" id="ss-spells-wrap" style="display: none;" title="Spell slots not yet cast today">
            <span class="ss-sep" aria-hidden="true"></span><span class="ss-label">Spells left today</span><span class="ss-value" id="ss-spells">0</span>
        </button>
        <span class="ss-end" id="ss-end"><button type="button" id="ss-table-btn" class="btn btn-sm ss-table-btn" data-on-click="toggleTableView()" aria-controls="table-view"
            aria-expanded="${document.documentElement.classList.contains('table-open') ? 'true' : 'false'}"
            title="Attacks, saves, movement, spells, daily uses, charges, ammunition and skill targets in one panel beside the sheet, for play">${getIcon('sword', 15)} At the table</button></span>`;
    strip.dataset.built = '1';
}

export function renderStatusStrip() {
    const strip = document.getElementById('status-strip');
    if (!strip) return;
    const char = window.currentCharacter;
    if (!char) { strip.style.display = 'none'; return; }
    if (!strip.dataset.built) statusStripBuild(strip);
    strip.style.display = '';
    const num = id => Number(document.getElementById(id)?.value) || 0;
    const cur = num('hp-current'), max = num('hp-max'), temp = num('hp-temp');
    const curEl = document.getElementById('ss-hp-cur');
    if (curEl) {
        curEl.textContent = String(cur);
        curEl.classList.toggle('ss-down', cur <= 0);
        curEl.classList.toggle('ss-low', cur > 0 && max > 0 && cur <= max / 2);
    }
    safeSetText('ss-hp-max', String(max));
    safeSetText('ss-hp-temp', temp > 0 ? `+${temp} temp` : '');
    safeSetText('ss-ac', document.getElementById('combat-ac')?.value ?? '');
    safeSetText('ss-thac0', document.getElementById('combat-thac0')?.value ?? '');
    const wrap = document.getElementById('ss-spells-wrap');
    if (wrap) {
        let s = null;
        try { s = typeof spellsLeftToday === 'function' ? spellsLeftToday() : null; } catch (e) { console.error(e); s = null; }
        const ok = s && Number.isFinite(Number(s.left)) && Number(s.total) > 0;
        wrap.style.display = s ? '' : 'none';
        if (s && !ok) { safeSetText('ss-spells', 'none prepared'); wrap.title = 'Open spellbook · No spells prepared yet'; }
        if (ok) {
            safeSetText('ss-spells', `${Number(s.left)} of ${Number(s.total)}`);
            wrap.title = `Open spellbook · ${Number(s.left)} spell slot${Number(s.left) === 1 ? '' : 's'} not yet cast today, of ${Number(s.total)}`;
        }
    }
    setTimeout(renderTabJumps, 0);
}
document.addEventListener('sheet:spells-changed', () => renderStatusStrip());

// Long tabs: "Jump to" links in the status strip, which stays on screen, one for each card (or
// group of cards side by side) with a heading. Shown when the tab is longer than about one and a
// half windows and has three or more parts.
export const TAB_JUMP_SHORT = { 'Equipped Items': 'Equipped', 'Encumbrance': 'Load', 'Supplies': 'Supplies', 'Bags of Holding': 'Bags', 'Mounts': 'Mounts',
    'Weapons': 'Weapons', 'Adventuring Gear': 'Gear', 'Armour': 'Armour', 'Magic Items': 'Magic items', 'Retainers': 'Retainers' };
export function tabJumpTargets(tab) {
    const out = [];
    // The tab's cards (not cards inside cards); the purse and vault pair counts as one, "Money".
    const parts = [...tab.querySelectorAll('.card, .wealth-grid')].filter(el => !el.parentElement.closest('.card, .wealth-grid'));
    parts.forEach(el => {
        if (!el.offsetParent || el.offsetHeight < 40) return;
        if (el.id==='gear-hub') { out.push(['Loadouts',el]); return; }
        if (el.classList.contains('wealth-grid')) { out.push(['Money', el]); return; }
        const h = el.querySelector('h2');
        if (!h) return;
        let label = headingWords(h);
        label = label.split(/ & | \(|:/)[0].trim();
        const short = Object.entries(TAB_JUMP_SHORT).find(([k]) => label.toLowerCase().startsWith(k.toLowerCase()));
        label = short ? short[1] : label.charAt(0) + label.slice(1).toLowerCase();
        if (label && !out.some(x => x[0] === label)) out.push([label, el]);
    });
    return out;
}
export function renderTabJumps() {
    const strip = document.getElementById('status-strip');
    if (!strip || strip.style.display === 'none') return;
    let j = document.getElementById('ss-jump');
    if (!j) { j = document.createElement('span'); j.id = 'ss-jump'; j.className = 'ss-jump'; const end = document.getElementById('ss-end') || strip; end.insertBefore(j, document.getElementById('ss-table-btn')); }
    const tab = document.querySelector('.tab-content.active-tab');
    const targets = tab ? tabJumpTargets(tab) : [];
    const long = tab && tab.offsetHeight > window.innerHeight * 1.5;
    const picker=document.getElementById('sheet-jump');
    if (picker) {
        picker.hidden=targets.length===0;
        picker.innerHTML='<option value="">Jump to…</option>'+targets.map(([label],i)=>`<option value="${i}">${escapeHtml(label)}</option>`).join('');
        picker.onchange=()=>{
            const index=picker.selectedIndex-1;
            picker.selectedIndex=0;
            if (index>=0) jump(index,true);
        };
    }
    if (!long || targets.length < 3) { j.innerHTML = ''; j.style.display = 'none'; return; }
    j.style.display = '';
    j.innerHTML = `<span class="ss-label">Jump to</span>${targets.map(([label], i) => `<button type="button" class="link-btn ss-jump-btn" data-jump="${i}">${escapeHtml(label)}</button>`).join('')}`;
    j.querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => jump(Number(b.dataset.jump))));
    function jump(index,instant=false) {
        const el = targets[index]?.[1]; if (!el) return;
        unfoldCard(el);
        // Other bars that stay on screen above the target (the item list toolbar) also cover it.
        let cover = document.getElementById('sheet-nav')?.offsetHeight || strip.offsetHeight;
        tab.querySelectorAll('*').forEach(x => {
            if (x === el || getComputedStyle(x).position !== 'sticky') return;
            if (x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !x.contains(el)) cover += x.offsetHeight;
        });
        const top = el.getBoundingClientRect().top + window.scrollY - cover - 10;
        window.scrollTo({ top: Math.max(0, top), behavior: instant?'instant':'smooth' });
    }
}

// Damage takes temporary hit points first, then current hit points; healing stops at the maximum.
export async function hpApplyAmount(kind, inputId, force = false) {
    const char = window.currentCharacter;
    const input = document.getElementById(inputId);
    if (!char || !input) return;
    const amount = Math.trunc(Number(input.value));
    if (!Number.isFinite(amount) || amount <= 0) {
        input.focus();
        if (typeof sheetToast === 'function') sheetToast('Type how many hit points first.', { ms: 3000 });
        return;
    }
    // An artifact may forbid healing by potions and spells (js/artifacts.js): ask first.
    const blocking = kind === 'heal' && !force ? artifactsBlocking('noMagicHeal') : [];
    if (blocking.length && !(await sheetConfirm(`While you wear ${blocking.join(' and ')}, healing potions and spells do not work on you.\n\nHeal anyway (healing that is not from a potion or spell)?`, 'Heal anyway'))) return;
    const curEl = document.getElementById('hp-current'), tempEl = document.getElementById('hp-temp');
    const max = Number(document.getElementById('hp-max')?.value) || 0;
    const before = { cur: Number(curEl?.value) || 0, temp: Math.max(0, Number(tempEl?.value) || 0) };
    let cur = before.cur, temp = before.temp, msg;
    if (kind === 'damage') {
        const fromTemp = Math.min(temp, amount);
        temp -= fromTemp;
        cur -= amount - fromTemp;
        msg = `${amount} damage${fromTemp ? ` (${fromTemp} from temporary hit points)` : ''}: ${cur} / ${max} HP.`;
    } else {
        const healed = Math.max(0, Math.min(max, cur + amount) - cur);
        cur += healed;
        msg = healed ? `Healed ${healed}${healed < amount ? ` (${amount - healed} over the maximum)` : ''}: ${cur} / ${max} HP.` : `Already at full hit points (${cur} / ${max}).`;
    }
    const apply = (c, t) => {
        safeSetVal('hp-current', c);
        safeSetVal('hp-temp', t);
        if (!char.hitPoints) char.hitPoints = {};
        char.hitPoints.current = c;
        if (!char.combatDetails) char.combatDetails = {};
        char.combatDetails.tempHp = t;
        updateCombatVitals();
        if (typeof debouncedSave === 'function') debouncedSave();
    };
    apply(cur, temp);
    input.value = '';
    if (typeof sheetToast === 'function') {
        const changed = cur !== before.cur || temp !== before.temp;
        sheetToast(msg, changed ? { action: 'Undo', onAction: () => { if (window.currentCharacter === char) apply(before.cur, before.temp); } } : {});
    }
}

export function getAttacksPerRound(className, level, character) {
    const lvl = Number(level) || 1;
    const option = (character && typeof getClassOption === 'function') ? getClassOption(character) : null;
    if (option && option.noCombatOptions) return { count: 1, note: "Standard" };   // Shadow Shaman
    if (className === 'Centaur') return { count: 3, note: "weapon + 2 hooves (1d6 each)" };   // PC1
    // PC1 woodland beings with claws or limbs (hsiao, treant, woodrake in drake form), by stage while growing.
    const natInfo = window.ClassesDatabase[className] || {};
    const natStage = (character && typeof getCreatureStage === 'function') ? getCreatureStage(character) : null;
    const natural = natStage?.attacks || natInfo.naturalAttacksByLevel?.[lvl] || natInfo.naturalAttacks;
    if (natural) return { count: natural.count, note: natural.note, natural: true };
    if (className === 'Mystic') {
        if (lvl >= 13) return { count: 4, note: "Strike to Kill (Unarmed)" };
        if (lvl >= 9)  return { count: 3, note: "Strike to Kill (Unarmed)" };
        if (lvl >= 5)  return { count: 2, note: "Strike to Kill (Unarmed)" };
        return { count: 1, note: "Unarmed / Weapons" };
    }
    // [level, attacks] steps from the class data (Fighter 12/24/36, Dwarf 12/20/36, Elf & Halfling 11/18...).
    const info = window.ClassesDatabase[className] || {};
    let count = 1;
    if (character && Array.isArray(info.multipleAttacksXp)) {
        // GAZ13 gives the Shadow Elf's extra attacks by XP total (850,000 and 2,600,000).
        let xp = Number(character.experiencePoints) || 0;
        // A Shadow Shaman's total includes the extra shaman XP; only the elf share counts here.
        if (option && Array.isArray(option.extraXpTable)) xp -= Number(option.extraXpTable[lvl]) || 0;
        info.multipleAttacksXp.forEach(([minXp, attacks]) => { if (xp >= minXp) count = attacks; });
    } else {
        (info.multipleAttacks || []).forEach(([minLevel, attacks]) => { if (lvl >= minLevel) count = attacks; });
    }
    return { count, note: count > 1 ? "vs foes hit on 2+" : "Standard" };
}

// Class groups for the Rules Cyclopedia "Fighter Maneuvers" (Chapter 8). Who gets a
// manoeuvre and at what level follows Dark Dungeons / the Compendium class data.
export const LANCE_CLASSES = ['Fighter', 'Paladin', 'Avenger', 'Dwarf', 'Elf', 'Shadow Elf'];
export const SET_SPEAR_CLASSES = ['Fighter', 'Paladin', 'Avenger', 'Dwarf', 'Elf', 'Shadow Elf', 'Halfling', 'Mystic'];
// Classes whose Fighter Combat Options include Disarm (RC; GAZ13 for shadow elves). Compendium classes list Smash/Parry only.
export const DISARM_CLASSES = ['Fighter', 'Dwarf', 'Elf', 'Shadow Elf', 'Halfling', 'Mystic'];

export function fmtSignedBonus(n) { return n >= 0 ? `+${n}` : `${n}`; }

export function combatOptionsFor(char,className,lvl,subClass,attackInfo,encounterSpeed='') {
    const dexMod = Number(char.abilities?.dexterity?.modifier) || 0;
    const classInfo = window.ClassesDatabase[className] || {};

    const manoeuvres = [];
    const isArcaneWarrior = (subClass === 'Arcane Warrior');   // Compendium: no Fighter Combat Options
    const subInfo = window.ClassesDatabase[subClass];
    const isRestrictedOption = Boolean(subInfo && subInfo.optionOf === className && subInfo.noCombatOptions);   // Shadow Shaman
    const smashLevel = classInfo.smashParryLevel;
    const hasCombatOptions = !isArcaneWarrior && !isRestrictedOption && smashLevel !== undefined && lvl >= smashLevel;
    const canDisarm = hasCombatOptions && DISARM_CLASSES.includes(className);
    // A Shadow Shaman may only use bludgeoning weapons, so no lance and no spear.
    const canLance = LANCE_CLASSES.includes(className) && !isRestrictedOption;

    if (hasCombatOptions) {
        manoeuvres.push({
            name: "Smash", tag: "Fighter Option",
            desc: "Declare at the start of the round, before initiative. You automatically lose initiative and take −5 to hit "
                + "(Strength and magic bonuses still apply). On a hit, add your Strength bonus, magic bonuses and your entire "
                + "Strength score to the weapon's damage."
        });
        manoeuvres.push({
            name: "Parry", tag: "Fighter Option",
            desc: "Declare at the start of the round, before initiative. You make no attack roll; instead you block for the whole round. "
                + "Every enemy attacking you takes −4 to hit with melee and thrown weapons (missile fire is not affected)."
        });
    }
    if (canDisarm) {
        manoeuvres.push({
            name: "Disarm", tag: "Fighter Option",
            desc: "Only against a weapon-using opponent. Roll to hit with your normal Strength and magic bonuses; a hit does no damage. "
                + `Instead the victim rolls 1d20, minus their Dexterity bonus, plus yours (${fmtSignedBonus(dexMod)}). `
                + "If the result is higher than their Dexterity score, they drop their weapon."
        });
    }

    if (attackInfo.natural) {
        manoeuvres.push({
            name: "Natural Attacks", tag: "Natural Attack",
            desc: `${attackInfo.count} attacks a round: ${attackInfo.note}. Strength bonuses apply.`
        });
    }

    if (attackInfo.count > 1 && className !== 'Mystic' && className !== 'Centaur' && !attackInfo.natural) {
        const kinds = ['a normal attack', 'a throw'];
        if (canLance) kinds.push('a lance attack');
        if (canDisarm) kinds.push('a disarm');
        manoeuvres.push({
            name: "Multiple Attacks", tag: "Fighter Option",
            desc: `Against a foe you can hit on a roll of 2 (after all modifiers) you make ${attackInfo.count} attacks per round. `
                + `Each one can be ${kinds.slice(0, -1).join(', ')} or ${kinds[kinds.length - 1]}, mixed as you like, `
                + "and you may give up an attack to move or act instead."
        });
    }

    // Set vs Charge: a class manoeuvre for fighters, demihumans and mystics; anyone else
    // only through a weapon feat whose special includes "Set".
    const feats = Array.isArray(char.weaponFeats) ? char.weaponFeats : [];
    const setFeatWeapons = feats
        .map(w => window.GlobalWeaponsDatabase[w.weaponId] ? { data: window.GlobalWeaponsDatabase[w.weaponId], rank: w.rank } : null)
        .filter(x => x && /\bset\b/i.test(x.data.armed?.[x.rank]?.special || ''))
        .map(x => x.data.name);

    if (SET_SPEAR_CLASSES.includes(className) && !isRestrictedOption) {
        const extra = setFeatWeapons.filter(n => !/^(Spear|Pike|Lance|Shield, Sword)$/i.test(n));
        manoeuvres.push({
            name: "Set Spear vs Charge", tag: "Fighter Manoeuvre",
            desc: "On foot with a spear, pike, sword shield or lance" + (extra.length ? ` (or your ${extra.join(', ')})` : '')
                + ". Declare it before the charging enemy reaches you, even rounds ahead. A charge is a rush of 20 yards or more. "
                + "You strike during the enemy's movement, as it comes into reach, with Strength and magic bonuses. "
                + "A hit does double damage (roll, double, then add bonuses); if it kills, the enemy cannot attack you."
        });
    } else if (setFeatWeapons.length) {
        manoeuvres.push({
            name: "Set vs Charge", tag: "Weapon Ability",
            desc: `Your ${setFeatWeapons.join(', ')} can be set against a charge (weapon feat). If you are aware of an enemy rushing you `
                + "20 yards or more this round and you hit it, it takes double damage."
        });
    }

    if (className === 'Centaur') {
        manoeuvres.push({
            name: "Hooves", tag: "Natural Attack",
            desc: "Besides your weapon attack, strike with both hooves for 1d6 damage each."
        });
        manoeuvres.push({
            name: "Lance Charge", tag: "Class Special",
            desc: "Charging with a lance deals double damage, as a mounted fighter does (roll, double, then add bonuses), "
                + "but you cannot also attack with your hooves that round."
        });
    }

    if (canLance) {
        manoeuvres.push({
            name: "Lance Attack", tag: "Fighter Manoeuvre",
            desc: "Mounted, with a lance. If your mount runs (flies, swims) 20 yards or more toward the target, a hit does double damage "
                + "(roll, double, then add Strength and magic bonuses). If it moves less, the lance does normal damage. "
                + "With multiple attacks, each attack must be at a different target along the mount's path."
        });
    }

    if (className === 'Thief' || className === 'Bounty Hunter') {
        manoeuvres.push({
            name: "Sneak Attack", tag: "Class Special",
            desc: (className === 'Bounty Hunter' ? "Capture weapons only. " : "")
                + "Strike a foe who does not know where you are: you must be hidden, invisible or otherwise concealed, "
                + "not merely behind them. Gain +4 to hit and deal double damage, in melee or with a missile or thrown weapon at short range; "
                + "with two weapons both attacks qualify. In combat you may spend your turn hiding (Move Silently or Hide in Shadows); "
                + "on a success you can sneak attack an unsuspecting target."
        });
    }

    if (className === 'Assassin') {
        const lvl = Math.max(1, Number(char.level) || 1);
        manoeuvres.push({
            name: "Assassinate", tag: "Class Special",
            desc: `${Math.min(100, 50 + 5 * lvl)}% minus 5% per level or HD of the victim (50% +5% per assassin level). `
                + "Needs an extra round to prepare, a bladed weapon, and a surprised target or one attacked unobserved from behind. "
                + "Success kills at once; failure does no damage. Not against oozes and slimes, constructs or undead, "
                + "or a creature the weapon cannot hit."
        });
        if (lvl >= 3) manoeuvres.push({
            name: "Backstab", tag: "Class Special",
            desc: "Instead of assassinating, strike unobserved from behind like a thief for double damage. An assassin never does more than double damage this way."
        });
    }

    if (className === 'Mystic') {
        const mt = classInfo.mysticTable;
        const dmg = mt?.strikeToKillDamage?.[lvl] || '';
        const n = mt?.strikeToKillAttacks?.[lvl] || attackInfo.count;
        manoeuvres.push({
            name: "Strike to Kill", tag: "Martial Arts",
            desc: `Unarmed martial arts: ${n} attack${n > 1 ? 's' : ''} per round, ${dmg} damage plus Strength bonus. `
                + "No stun or knockout. Choose the form before initiative. The extra attacks do not apply with weapons."
        });
        manoeuvres.push({
            name: "Strike to Stun", tag: "Martial Arts",
            desc: "Unarmed strike with the Unarmed Strikes weapon feat, at its normal damage and without the extra Strike to Kill attacks. "
                + "A target hit must save vs Death Ray (with a penalty set by your proficiency) or be delayed, stunned or knocked out, "
                + "depending on its Hit Dice against your proficiency. A knockout lasts 1d100 rounds. Choose the form before initiative."
        });
    }

    manoeuvres.push({
        name: "Fighting Withdrawal", tag: "Movement",
        desc: "Only if you begin the round in melee. Back away 5' this round. You attack only if an enemy follows you in its movement phase: "
            + "then you strike at the end of its move, before it attacks. If you are out of melee when your next movement comes, you may run."
    });
    manoeuvres.push({
        name: "Retreat", tag: "Movement",
        desc: `Only if you begin the round in melee. Run away at more than half, up to your full encounter speed${encounterSpeed ? ` (${encounterSpeed})` : ''}. `
            + "You lose any shield AC bonus, and anyone attacking you later this round, following or with missiles, gets +2 to hit. "
            + "If you are out of melee when your next movement comes, you may run."
    });

    return { manoeuvres, hasCombatOptions };
}

export function renderCombatManoeuvres() {
    const listContainer = drawingFor(document.getElementById('combat-manoeuvres-list'));
    const rateBadge = document.getElementById('combat-attacks-rate-badge');
    if (!listContainer || !window.currentCharacter) return;

    const char = window.currentCharacter;
    const className = document.getElementById('char-class')?.value || char.characterClass || 'Fighter';
    const lvl = Number(document.getElementById('char-level')?.value) || Number(char.level) || 1;
    const subClass = document.getElementById('char-subclass')?.value || char.subClass || '';
    const attackInfo = getAttacksPerRound(className, lvl, { ...char, characterClass: className, subClass });
    if (rateBadge) {
        patchHtml(rateBadge, `Attacks per round: <strong style="color: var(--accent-gold);">${attackInfo.count}</strong> · ${escapeHtml(attackInfo.note)}`);
    }

    const encounterSpeed = document.getElementById('speed-encounter')?.innerText || '';
    const { manoeuvres, hasCombatOptions } = combatOptionsFor(char,className,lvl,subClass,attackInfo,encounterSpeed);
    listContainer.innerHTML = '';
    manoeuvres.forEach(m => {
        const col = document.createElement('div');
        col.className = 'note-col';
        col.innerHTML = `
            <div class="note-col-head">
                <span class="note-col-title">${escapeHtml(m.name)}</span>
                <span class="tag" style="color: var(--text-muted);">${escapeHtml(m.tag)}</span>
            </div>
            <div class="note-col-body">${escapeHtml(m.desc)}</div>
        `;
        listContainer.appendChild(col);
    });
    renderUnarmedCombat({ hasCombatOptions });
    renderMassCombat();
}

// ---- Unarmed combat: striking and wrestling (Rules Cyclopedia, Chapter 8, "Unarmed Combat") ----
// Everyone may strike and wrestle, and everyone has Basic mastery of both for free. Higher ranks are
// trained like a weapon: Unarmed Strikes (the boxing table, the same figures as Dark Dungeons'
// Unarmed Strikes) and Wrestling, which is added to the weapons database here.
export const UC_RANK_NAMES = { B: 'Basic', S: 'Skilled', E: 'Expert', M: 'Master', G: 'Grand Master' };
// Wrestling mastery: bonus to the wrestler's rating, and the penalty to the rating of a victim he pins.
export const WRESTLING_MASTERY = { B: { wr: 0, pinned: -3 }, S: { wr: 1, pinned: -6 }, E: { wr: 2, pinned: -9 }, M: { wr: 3, pinned: -12 }, G: { wr: 4, pinned: -15 } };
// Optional rule 2 for wrestling: class adjustments to the rating.
export const WRESTLING_CLASS_ADJ = { 'Fighter': 1, 'Dwarf': 1, 'Thief': 1, 'Mystic': 1, 'Magic-User': -1 };

// Called once the weapons database is loaded (app.js): Wrestling becomes a weapon that can be
// trained, and both unarmed techniques are open to every class.
export function addUnarmedCombatWeapons() {
    const db = window.GlobalWeaponsDatabase;
    if (!db || typeof db !== 'object') return;
    if (!db.wrestling) {
        const tier = (dmgP, dmgS) => ({ armed: dmgP, unarmed: dmgS });
        const ranks = { B: tier('1', '1'), S: tier('1d3', '1d3'), E: tier('1d4+1', '1d4+1'), M: tier('2d4', '1d4'), G: tier('3d4', '2d4') };
        const side = key => {
            const out = { N: { toHit: 0, damage: '1' } };
            Object.entries(ranks).forEach(([r, d]) => {
                const m = WRESTLING_MASTERY[r];
                out[r] = { toHit: 0, damage: d[key], special: `${m.wr ? `WR +${m.wr}; ` : ''}grab, takedown, pin (pinned WR ${m.pinned})` };
            });
            return out;
        };
        db.wrestling = { id: 'wrestling', name: 'Wrestling', type: '2h-melee', cost: '0gp', useableBy: [], wrestling: true, armed: side('armed'), unarmed: side('unarmed') };
    }
    const classes = Object.keys(window.ClassesDatabase || {});
    ['unarmed_strikes', 'wrestling'].forEach(id => {
        const w = db[id];
        if (!w) return;
        if (!Array.isArray(w.useableBy)) w.useableBy = [];
        classes.forEach(c => { if (!w.useableBy.includes(c)) w.useableBy.push(c); });
    });
}

// The rank trained in an unarmed technique; Basic when it was never trained (it is free).
export function unarmedRank(ch, weaponId) {
    const f = (Array.isArray(ch && ch.weaponFeats) ? ch.weaponFeats : []).find(w => w && w.weaponId === weaponId);
    return f && UC_RANK_NAMES[f.rank] ? f.rank : 'B';
}

// Armour class for wrestling: the armour's own AC and a shield, without magic, Dexterity or
// protection items (natural armour counts, as for any AC).
export function unmodifiedArmourClass(ch, opts = {}) {
    const pd = (ch && ch.paperdoll) || {};
    const natural = typeof getNaturalArmourClass === 'function' ? getNaturalArmourClass(ch) : null;
    let ac = natural ?? 9;
    if (pd.armor && !opts.noArmour) {
        const worn = pd.armor.baseAC !== undefined && pd.armor.baseAC !== null ? Number(pd.armor.baseAC) : 7;
        ac = natural !== null && natural !== undefined ? Math.min(natural, worn) : worn;
    }
    const shield = pd.offHand && (typeof isShieldItem === 'function' ? isShieldItem(pd.offHand) : pd.offHand.isShield);
    if (shield && !opts.noShield && ch.characterClass !== 'Mystic') ac -= 1;
    return ac;
}

// Wrestling rating: half the level (rounded up), Strength and Dexterity adjustments, and the
// unmodified armour class; plus the Wrestling mastery bonus.
export function wrestlingRating(ch, opts = {}) {
    const lvl = Math.max(1, Number(ch.level) || 1);
    const str = Number(ch.abilities?.strength?.modifier) || 0;
    const dex = Number(ch.abilities?.dexterity?.modifier) || 0;
    const rank = unarmedRank(ch, 'wrestling');
    const parts = [
        [`Level ${lvl} ÷ 2`, Math.ceil(lvl / 2)],
        ['Strength', str],
        ['Dexterity', dex],
        ['Armour class (no magic or Dexterity)', unmodifiedArmourClass(ch, opts)],
    ];
    if (WRESTLING_MASTERY[rank].wr) parts.push([`${UC_RANK_NAMES[rank]} mastery`, WRESTLING_MASTERY[rank].wr]);
    return { total: parts.reduce((s, p) => s + p[1], 0), parts, rank };
}

// Striking numbers for a character (RC Chapter 8; the boxing table = Unarmed Strikes): rank, to-hit,
// damage text, the knockout save and whether a knockout is possible at all. Pure: no page access.
export function strikingStats(ch, mode = 'armed') {
    const db = window.GlobalWeaponsDatabase || {};
    const lvl = Math.max(1, Number(ch.level) || 1);
    const str = Number(ch.abilities?.strength?.modifier) || 0;
    const rank = unarmedRank(ch, 'unarmed_strikes');
    const tier = db.unarmed_strikes?.[mode === 'unarmed' ? 'unarmed' : 'armed']?.[rank] || { toHit: 0, damage: '1' };
    const hit = (Number(tier.toHit) || 0) + str + effectBonus(ch, 'attack');
    const damageMod = str + effectBonus(ch, 'damage');
    const plusStr = dmg => (damageMod > 0 ? `${dmg} + ${damageMod}` : damageMod < 0 ? `${dmg} − ${Math.abs(damageMod)}` : dmg);
    const koMatch = /Knockout\s*([+−-]\s*\d+)/i.exec(tier.special || '');
    const koPenalty = koMatch ? Number(koMatch[1].replace('−', '-').replace(/\s/g, '')) || 0 : 0;
    return {
        rank, tier, str,
        toHit: hit,
        thac0: Number(ch.thac0 ?? 19) - hit,
        damage: String(tier.damage) === '1' ? String(Math.max(1, 1 + damageMod)) : `${plusStr(tier.damage)} (at least 1)`,
        koSave: 4 + koPenalty,          // the victim's save vs Death Ray against a knockout
        canKnockOut: lvl >= 4,          // below 4 Hit Dice a strike only stuns
        offHand: /off-hand/i.test(tier.special || ''),
    };
}

export function renderUnarmedCombat(opts = {}) {
    const box = document.getElementById('combat-unarmed');
    const ch = window.currentCharacter;
    if (!box || !ch) return;
    const db = window.GlobalWeaponsDatabase || {};
    const cls = ch.characterClass || '';
    const lvl = Math.max(1, Number(ch.level) || 1);
    const str = Number(ch.abilities?.strength?.modifier) || 0;
    const baseThac0 = Number(ch.thac0) || 19;
    const mode = window.currentOpponentMode === 'unarmed' ? 'unarmed' : 'armed';
    const signed = n => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
    const plusStr = dmg => (str > 0 ? `${dmg} + ${str}` : str < 0 ? `${dmg} − ${Math.abs(str)}` : dmg);
    const pinDamage = str > 0 ? `1d6 + ${str}` : '1d6';   // "plus Strength bonus, if any"


    // ---- Striking
    const strike = strikingStats(ch, mode);
    const sRank = strike.rank, sTier = strike.tier, toHit = strike.toHit, strikeDamage = strike.damage;
    const koSave = strike.koSave, canKnockOut = strike.canKnockOut, offHand = strike.offHand;

    const strikeItems = [
        `Strike with a fist, kick, head-butt, elbow or knee; a fist must be empty (drop or put away what it holds).`,
        canKnockOut
            ? `A creature you hit rolls 1d20 minus its Constitution (monsters: twice their Hit Dice). On 1 or more it is <strong>stunned</strong> for 1 round and must save vs Death Ray at <strong>${signed(koSave)}</strong> or be <strong>knocked out</strong> for that many rounds.`
            : `A creature you hit rolls 1d20 minus its Constitution (monsters: twice their Hit Dice). On 1 or more it is <strong>stunned</strong> for 1 round. Below 4 Hit Dice you cannot knock anyone out.`,
        `Stunned: no attacks, a third of its movement, −4 to saves, AC 4 worse, no spells, magic items or skills, weapon mastery drops to Basic.`,
        `No stun or knockout against a creature twice your height or more. Undead, constructs, oozes, jellies and molds are immune to strikes. Creatures hit only by magic need magic gloves or boots on the striking limb.`,
        `Off-hand strike instead of a second weapon: −4 to hit and one rank lower${offHand ? ' — no penalty at your rank' : ''}.`,
    ];
    if (opts.hasCombatOptions) {
        strikeItems.push(`<strong>Haymaker</strong> (Smash with a fist): −5 to hit, add half your Strength score to the damage; the knockout save loses its +4, and it works on creatures of any size.`);
    }
    if (cls === 'Mystic') strikeItems.push(`Mystics use these rules only to fight without real harm; their martial arts are above.`);
    const strikeOptional = [
        `Your Strength adjustment also counts against the knockout save (${signed(-str)} to it).`,
        `A cestus or a heavy pouch in the fist: −2 more to the knockout save.`,
        `Only a fist can knock out; other strikes stun for 1d20 − Constitution rounds.`,
        `No knockout against a creature with more Hit Dice than you.`,
        `You may pull a punch: leave out your Strength bonus.`,
    ];

    // ---- Wrestling
    const wr = wrestlingRating(ch);
    const wrNoShield = wrestlingRating(ch, { noShield: true }).total;
    const wrNoArmour = wrestlingRating(ch, { noShield: true, noArmour: true }).total;
    const pd = ch.paperdoll || {};
    const hasShield = pd.offHand && (typeof isShieldItem === 'function' ? isShieldItem(pd.offHand) : pd.offHand.isShield) && cls !== 'Mystic';
    const variants = [];
    if (hasShield && wrNoShield !== wr.total) variants.push(`without the shield <strong>${wrNoShield}</strong>`);
    if (pd.armor && wrNoArmour !== (hasShield ? wrNoShield : wr.total)) variants.push(`out of armour <strong>${wrNoArmour}</strong>`);
    const wm = WRESTLING_MASTERY[wr.rank];
    const wTier = db.wrestling?.[mode]?.[wr.rank];
    const classAdj = WRESTLING_CLASS_ADJ[cls] || 0;
    const skill = (Array.isArray(ch.skills) ? ch.skills : []).find(s => s && (s.skillId === 'wrestling' || /^wrestling$/i.test(s.name || '')));
    const skillBonus = skill ? (Number(skill.slots) || 1) : 0;

    const wrestleItems = [
        `Each round both sides roll 1d20; the one wrestling adds the rating. Higher wins, a tie changes nothing. Each win moves the loser one step: free → <strong>grabbed</strong> → <strong>taken down</strong> → <strong>pinned</strong>; the loser's wins move back up.`,
        `An armed opponent always wins initiative against you.`,
        `Pinned: no manoeuvres, only one roll a round to break free (back to taken down), at −3 to the rating${wm.pinned !== -3 ? ` (<strong>${signed(wm.pinned)}</strong> for those you pin)` : ''}. The one pinning may deal <strong>${pinDamage}</strong> a round (a save vs Death Ray avoids it; a natural 20 escapes).`,
        `Grabbed: attack only unarmed or with a small or medium hand weapon, or throw at someone else; no missile fire, spells or magic items. Taken down: small weapons only.`,
        `Holding someone while another attacks: let go, or keep the hold at −4 to the rating against a wrestler, or at AC 9 against weapons.`,
    ];
    if (skillBonus) wrestleItems.push(`<strong>Wrestling skill</strong>: a successful roll gives +${skillBonus} to the rating that round.`);
    const wrestleOptional = [
        `Class adjustment: ${classAdj ? `${signed(classAdj)} for a ${escapeHtml(cls)} (rating ${wr.total + classAdj})` : 'none for your class'} (fighters, dwarves, thieves, mystics +1; magic-users −1).`,
        `Instant pin when your total beats the other's by 20 or more.`,
        `Simplified rolls: the higher rating adds the difference to its 1d20, the other rolls plain 1d20.`,
        `Groups: the best wrestler leads; +1 for each helper with half his Hit Dice or less, +5 for each stronger helper; at most four on one foe of the same size.`,
    ];

    const stat = (label, value, title = '') => `<div class="uc-stat"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="eyebrow">${label}</span><span class="uc-num">${value}</span></div>`;
    const list = items => `<ul class="uc-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
    const optional = items => `<details class="uc-optional"><summary>Optional rules</summary>${list(items.map(escapeHtml))}</details>`;
    const rankTag = (rank, trained) => `<span class="tag" style="color: var(--text-muted);" title="${trained ? 'Trained on the Weapon Mastery panel' : 'Everyone has Basic for free; train higher ranks on the Weapon Mastery panel'}">${UC_RANK_NAMES[rank]}${trained ? '' : ' · free'}</span>`;
    const trained = id => (Array.isArray(ch.weaponFeats) ? ch.weaponFeats : []).some(w => w && w.weaponId === id);

    patchHtml(box, `
        <div class="note-col">
            <div class="note-col-head"><span class="note-col-title">Striking</span>${rankTag(sRank, trained('unarmed_strikes'))}</div>
            <div class="uc-stats">
                ${stat('To-hit', signed(toHit), `Strength ${signed(str)}${sTier.toHit ? `, mastery ${signed(Number(sTier.toHit))}` : ''} · vs ${mode} opponents`)}
                ${stat('THAC0', `<span class="rubric">${baseThac0 - toHit}</span>`)}
                ${stat('Damage', escapeHtml(strikeDamage))}
                ${stat('Knockout', canKnockOut ? `save ${signed(koSave)}` : 'stun only', canKnockOut ? 'The victim\'s save vs Death Ray against a knockout' : 'Below 4 Hit Dice a strike can only stun')}
            </div>
            ${list(strikeItems)}
            ${optional(strikeOptional)}
        </div>
        <div class="note-col">
            <div class="note-col-head"><span class="note-col-title">Wrestling</span>${rankTag(wr.rank, trained('wrestling'))}</div>
            <div class="uc-stats">
                ${stat('Rating (WR)', `<span class="rubric">${wr.total}</span>`, wr.parts.map(p => `${p[0]} ${signed(p[1])}`).join(' · '))}
                ${stat('Pin damage', escapeHtml(pinDamage))}
                ${wr.rank !== 'B' && wTier ? stat('Mastery damage', escapeHtml(plusStr(wTier.damage))) : ''}
            </div>
            <p class="uc-sum">${wr.parts.map(p => `${escapeHtml(p[0])} ${signed(p[1])}`).join(' · ')}${variants.length ? `<br>Rating ${variants.join(', ')}.` : ''}</p>
            ${list(wrestleItems)}
            ${optional(wrestleOptional)}
        </div>`);
}

// ---- Mass combat: the character in the BATTLESYSTEM game (TSR 1019, 1985) ----------------------
// What a character needs on the battlefield: command radius [4.8], charisma bonus [4.9], movement in
// inches [3.1], attack ratings [8.3] with the Combat Results Table column of each weapon [8.5], and
// the rules for characters in units, as commanders and as heroes [9.0], and for experience [16.2].
export const BS_CRT_COLUMNS = ['D2', 'D3', 'D4', 'D6', 'D8', 'D10', 'D12', 'D14', 'D16', 'D18', 'D20'];
// Table 9: ratio adjustment to THAC0 for the Attack Rating.
export const BS_RATIO_ADJ = [['10:1', 0], ['5:1', 5], ['2:1', 10], ['1:1 (alone)', 15]];

// Table 8: Charisma bonus to the morale of the troops a character commands.
export function bsCharismaBonus(cha) {
    if (cha >= 19) return 3;
    if (cha >= 17) return 2;
    if (cha >= 15) return 1;
    if (cha >= 7) return 0;
    if (cha >= 5) return -1;
    if (cha >= 3) return -2;
    return -3;
}

// [8.5] Dice conversion: "1d8+3" -> the CRT column it is read on. A plus shifts one column right per
// point (past D20 it wraps to D2 and adds the D20 result), a minus one column left (never past D2);
// several dice multiply the result.
export function bsCrtColumn(damage) {
    const m = /^\s*(\d*)\s*d\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(String(damage || '').replace(/\s+/g, ''));
    if (!m) return null;
    const dice = Number(m[1]) || 1;
    const idx = BS_CRT_COLUMNS.indexOf(`D${m[2]}`);
    if (idx < 0) return null;
    const k = (m[3] === '-' ? -1 : 1) * (Number(m[4]) || 0);
    let text;
    if (k >= 0) {
        const pos = idx + k;
        const wraps = Math.floor(pos / BS_CRT_COLUMNS.length);
        const col = BS_CRT_COLUMNS[pos % BS_CRT_COLUMNS.length];
        text = [...Array(wraps).fill('D20'), col].join(' + ');
    } else {
        text = BS_CRT_COLUMNS[Math.max(0, idx + k)];
    }
    return dice > 1 ? `${text} × ${dice}` : text;
}

// Add a flat bonus to a damage text: "1d8" + 3 -> "1d8+3" (also "1d6+1" + 2 -> "1d6+3").
export function bsAddToDamage(damage, plus) {
    const m = /^\s*(\d*d\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(String(damage || ''));
    if (!m) return String(damage || '');
    const k = (m[2] === '-' ? -1 : 1) * (Number(m[3]) || 0) + plus;
    return `${m[1]}${k > 0 ? `+${k}` : k < 0 ? `${k}` : ''}`;
}

// [14.20] D&D magic items for commanders: a rod of ruling gives its wielder +2 Charisma; a rod of
// victory raises the morale of his whole side by 1.
export function bsCommandCharisma(ch) {
    const base = typeof getEffectiveScore === 'function' ? Number(getEffectiveScore(ch, 'charisma')) || 0 : Number(ch?.abilities?.charisma?.score) || 0;
    const items = [...(Array.isArray(ch?.inventory) ? ch.inventory : []), ...Object.values(ch?.paperdoll || {})].filter(x => x && typeof x === 'object');
    const has = re => items.some(it => re.test(String(it.name || '')));
    const rod = has(/\brod of rul(ing|ership)\b/i);
    return { cha: base + (rod ? 2 : 0), base, rod, victory: has(/\brod of victory\b/i) };
}

// A character's BATTLESYSTEM ratings ([3.1], [4.8], [4.9], [8.3], [8.5]): command radius, Charisma
// bonus, movement in inches, attacks, and each trained weapon's THAC0, Attack Rating alone (1:1) and
// CRT column. turnFeet = the character's movement per turn in feet. Pure: no page access.
export function massCombatRatings(ch, turnFeet = 120) {
    const db = window.GlobalWeaponsDatabase || {};
    const cls = ch.characterClass || '';
    const sub = ch.subClass || '';
    const lvl = Math.max(1, Number(ch.level) || 1);
    const command = bsCommandCharisma(ch);
    const str = Number(ch.abilities?.strength?.modifier) || 0;
    const dex = Number(ch.abilities?.dexterity?.modifier) || 0;
    const baseThac0 = Number(ch.thac0) || 19;
    const fighterLike = cls === 'Fighter' || /^(Paladin|Avenger|Knight)$/i.test(sub);
    const held = ch.paperdoll?.mainHand;
    const weapons = (Array.isArray(ch.weaponFeats) ? ch.weaponFeats : []).map(f => {
        const w = db[f.weaponId];
        if (!w || f.weaponId === 'wrestling') return null;
        const tier = (w.armed && (w.armed[f.rank] || w.armed.B)) || null;
        if (!tier || !tier.damage || tier.damage === '-') return null;
        const missile = w.type === 'missile';
        const magic = held && held.weaponId === f.weaponId ? Number(held.magicBonus) || 0 : 0;
        const toHit = (Number(tier.toHit) || 0) + (missile ? dex : str) + magic + effectBonus(ch, 'attack');
        const thac0 = baseThac0 - toHit;
        const damage = bsAddToDamage(tier.damage, (missile ? 0 : str) + magic + effectBonus(ch, 'damage'));
        return { id: f.weaponId, name: w.name, magic, thac0, ar: thac0 + 15, damage, column: bsCrtColumn(damage) };
    }).filter(Boolean);
    return {
        command, cha: command.cha, lvl, fighterLike,
        cr: Math.floor((command.cha + lvl) / 2) + (fighterLike ? 3 : 0),
        cb: bsCharismaBonus(command.cha),
        turnFeet, mv: Math.round(turnFeet / 10),
        attacks: typeof getAttacksPerRound === 'function' ? getAttacksPerRound(cls, lvl, ch).count : 1,
        weapons,
    };
}

export function renderMassCombat() {
    const box = document.getElementById('combat-mass');
    const ch = window.currentCharacter;
    if (!box || !ch) return;
    const signed = n => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
    // [3.1] D&D movement per turn in feet (shown on the Combat tab) ÷ 10.
    const m = massCombatRatings(ch, parseInt(document.getElementById('speed-explore')?.innerText || '', 10) || 120);
    const { command, cha, lvl, fighterLike, cr, cb, turnFeet, mv } = m;
    const attacks = { count: m.attacks };
    const rows = m.weapons.map(w => ({ ...w, name: w.name + (w.magic ? ` ${signed(w.magic)}` : '') }));

    const stat = (label, value, title = '') => `<div class="uc-stat"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="eyebrow">${label}</span><span class="uc-num">${value}</span></div>`;
    const list = items => `<ul class="uc-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
    const caster = typeof spellsLeftToday === 'function' && spellsLeftToday() !== null;   // null: casts no spells

    const commandItems = [
        `A unit is in command while all its figures are within your <strong>${cr}"</strong> command radius and it has not failed a discipline check or routed. Only units in command get the combat and morale bonuses.`,
        `Your Charisma bonus <strong>${signed(cb)}</strong> is added to the current morale of the unit you command (morale checks: 2d10 equal to or under it).`,
        ...(command.rod ? ['Your <strong>rod of ruling</strong> gives you +2 Charisma as a commander (counted above).'] : []),
        ...(command.victory ? ['Your <strong>rod of victory</strong> raises the morale of your whole side by 1.'] : []),
        `A unit commander leads one unit; a brigade commander 4–8 units (he can take over a unit, rally any routed unit, and give orders to mobs); the army commander anything in the army.`,
        ...(caster ? [`Casting a spell while commanding puts your unit out of command for the whole game round. Magic items and innate powers do not.`] : []),
        `If your unit is wiped out while you fight in it, roll 1d10: 1 killed and the body lost; 2–3 killed, the body on the field; 4–7 badly wounded (1–6 hp left); 8–0 unhurt but unconscious for 1–10 turns.`,
    ];
    const heroItems = [
        `As a hero you move and fight alone (1:1). Only one figure at a time attacks a man-sized hero; each hit die of damage it rolls costs you <strong>4 hit points</strong>.`,
        `Your attack on a figure wounds it if it does at least half that figure's hit dice; anything less has no effect, and you cannot kill a figure in one game round unless you can affect every creature in it at once (an area spell, or very weak foes).`,
        `Against another 1:1 figure fight with the normal rules: three melee rounds to each BATTLESYSTEM melee phase.`,
        `Attack roll: your AR minus the target's AC plus 2d6; read the CRT on your damage column — a lower roll does more damage. In a unit, use the figure's ratio instead of +15: ${BS_RATIO_ADJ.map(([r, a]) => `${r} +${a}`).join(', ')}.`,
    ];
    const xpItems = [
        `Unit commander: 25% of the XP of the enemies the unit killed or routed off the table, minus 25% of the XP of its own figures removed (never below 0).`,
        `Brigade commander: 25% of what each of his unit commanders (and skirmish or mob units) earns. Army commander: 50% of what each brigade commander earns.`,
        `After the battle, 2/3 of your own fallen troops on ground you hold come back, and 2/3 of those routed off the table.`,
    ];

    patchHtml(box, `
        <div class="uc-stats">
            ${stat('Command radius', `<span class="rubric">${cr}"</span>`, `(Charisma ${cha}${command.rod ? ', with +2 from the rod of ruling' : ''} + level ${lvl}) ÷ 2${fighterLike ? ' + 3" for a fighter' : ''}`)}
            ${stat('Charisma bonus', signed(cb), 'Added to the morale of the troops you command (Table 8)')}
            ${stat('Movement', `${mv}"`, `${turnFeet}' a turn ÷ 10`)}
            ${stat('Attacks', attacks.count, 'Attacks per BATTLESYSTEM melee phase, as per melee round')}
        </div>
        <div class="ledger bs-ledger">
            <div class="ledger-row ledger-headings bs-row" aria-hidden="true"><span class="eyebrow">Weapon</span><span class="eyebrow">THAC0</span><span class="eyebrow">AR alone</span><span class="eyebrow">Damage</span><span class="eyebrow">CRT column</span></div>
            ${rows.length ? '' : '<div class="ledger-note" style="padding: 8px 0;">No weapons trained yet (Weapon Mastery panel).</div>'}
            ${rows.map(r => `<div class="ledger-row bs-row">
                <span class="ledger-name">${escapeHtml(r.name)}</span>
                <span class="ledger-num">${r.thac0}</span>
                <span class="ledger-num rubric">${r.ar}</span>
                <span class="ledger-num">${escapeHtml(r.damage)}</span>
                <span class="ledger-num">${escapeHtml(r.column || '—')}</span></div>`).join('')}
        </div>
        <div class="note-cols uc-cols bs-cols">
            <div class="note-col"><div class="note-col-head"><span class="note-col-title">Commanding</span></div>${list(commandItems)}</div>
            <div class="note-col"><div class="note-col-head"><span class="note-col-title">Fighting</span></div>${list(heroItems)}</div>
        </div>
        <details class="uc-optional"><summary>Experience from battles</summary>${list(xpItems)}</details>`);
}


// The functions the page's controls may call (js/actions.js).
registerActions({
    getHpFormula, updateCombatVitals, statusStripBuild, renderStatusStrip, tabJumpTargets,
    renderTabJumps, hpApplyAmount, getAttacksPerRound, fmtSignedBonus, renderCombatManoeuvres,
    addUnarmedCombatWeapons, unarmedRank, unmodifiedArmourClass, wrestlingRating, strikingStats,
    renderUnarmedCombat, bsCharismaBonus, bsCrtColumn, bsAddToDamage, bsCommandCharisma,
    massCombatRatings, renderMassCombat
});
