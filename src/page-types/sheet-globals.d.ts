// src/page-types/sheet-globals.d.ts — what TypeScript needs to know to check the sheet's modules
// (src/js/*.js). The modules import what they use from each other; the few names below are true
// globals instead (the character being edited, the rule databases, window.api from the preload
// script), plus types. Used only by `npm run typecheck` (tsconfig.check.json); nothing here reaches
// the app.

// ---- The character being edited -------------------------------------------------------------
// Typed loosely for now: the fields every tab relies on, and any other field allowed. Fields can
// be tightened one at a time as parts of the sheet are given proper types.
interface Ability { score: number; modifier: number; }
interface Character {
    name: string;
    characterClass: string;
    subClass?: string;
    level: number;
    experiencePoints?: number;
    thac0?: number;
    armorClass?: number;
    abilities: Record<'strength' | 'intelligence' | 'wisdom' | 'dexterity' | 'constitution' | 'charisma', Ability>;
    paperdoll?: Record<string, any>;
    inventory?: any[];
    weaponFeats?: { weaponId: string; rank: string; isEquipped?: boolean }[];
    skills?: any[];
    companions?: any[];
    armyUnits?: any[];
    spellbook?: any;
    arcana?: any;
    atlas?: any;
    [field: string]: any;
}

// ---- The rule databases (dist/data, loaded by app.js initApp) ----------------------------------
interface SpellEntry { id: string; deity?: string; name: string; level: number; casterType: string; range?: string; duration?: string; effect?: string; description?: string; source?: string; isCustom?: boolean; }

// ---- window.api: the bridge to the main process (src/preload.ts) -------------------------------
interface SheetApi {
    getCharactersList(details?: boolean): Promise<{ id: string; name: string; class: string; level: number;
        favourite?: boolean; template?: boolean; archived?: boolean; modified?: number; links?: {file:string; role:string; name:string}[]; details?: any }[]>;
    updateRosterProfile(file: string, patch: unknown): Promise<any>;
    loadCharacterData(filename: string): Promise<Character>;
    saveCharacter(payload: unknown): Promise<{ filename: string; id?: string; overwroteNewer?: boolean }>;
    [method: string]: (...args: any[]) => Promise<any>;
}

// The true globals, set with `window.x = …` in state.js and app.js and used by bare name.
declare var currentCharacter: Character | null;
declare var currentFileName: string | null;
declare var isSpellbookLocked: boolean;
declare var currentOpponentMode: string;
declare var ClassesDatabase: Record<string, any>;
declare var GlobalSpellsDatabase: Record<string, SpellEntry>;
declare var GlobalDeitiesDatabase: Record<string, any>;
declare var GlobalWeaponsDatabase: Record<string, any>;
declare var RULESET: { primeRequisitePenalties: boolean; [rule: string]: boolean };
declare var api: SheetApi;
declare function formatPercent(n: number): string;

interface Window {
    // Short-lived values a dialog leaves for the code that opened it.
    __atlasAreaFor?: any; __calStudyPick?: any; __duPick?: any; __forceRestorePoint?: any;
    __libPick?: any; __libPickLvl?: any; __lootPlace?: any; __vesselPreset?: any;
    [name: string]: any;
}

// ---- A forgiving DOM ----------------------------------------------------------------------------
// The scripts read form fields through getElementById / querySelector / event.target, which
// TypeScript types as plain elements without .value, .checked and so on. Rather than cast at every
// one of several hundred places, these fields are allowed on any element. Misspelt element methods,
// unknown functions and wrong arguments are still caught.
interface Element {
    value: any; checked: boolean; disabled: boolean; readOnly: boolean; options: any; selectedIndex: number;
    innerText: string; title: string; style: CSSStyleDeclaration; dataset: DOMStringMap; open: boolean; src: string;
    placeholder: string; max: any; min: any; srcdoc: string; complete: boolean;
    selectionStart: number | null; selectionEnd: number | null;
    offsetParent: Element | null; offsetWidth: number; offsetHeight: number; offsetTop: number; offsetLeft: number;
    focus(options?: FocusOptions): void; blur(): void; click(): void; select(): void;
    setSelectionRange(start: number | null, end: number | null, direction?: string): void;
    naturalWidth: number; naturalHeight: number; contentWindow: any; files: any; type: string; name: string;
    __edited?: any; __gone?: any; __magBound?: any; __notesCancel?: any; __watching?: any;
}
// event.target: treated as the element it almost always is.
interface EventTarget {
    value?: any; id?: string; type?: string; checked?: boolean; dataset?: DOMStringMap; classList?: DOMTokenList;
    closest?(selectors: string): Element | null;
    matches?(selectors: string): boolean;
}
