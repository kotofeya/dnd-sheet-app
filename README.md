# Mystara Character Sheet

A desktop character sheet and campaign tracker for **Dungeons & Dragons BECMI / Rules Cyclopedia**, set in the world of **Mystara**. It keeps the whole character in one place (abilities, combat, spells, skills, gear, followers, homes, dominion and notes) and follows the Rules Cyclopedia and Dark Dungeons, with optional material from the Mystara gazetteers and fan supplements.

It is a record keeper, not a virtual tabletop: no maps or dice for the table, just the sheet.

## Features

- **Character creation guide**: ability scores, class, starting gold and a shop, languages and starting weapons.
- **Classes and options**: the Rules Cyclopedia classes, Mystic, Paladin/Avenger, Arcane Warrior, Shadow Elf and Shadow Shaman, and more.
- **Combat**: THAC0, saving throws, armour class from equipped gear, weapon mastery with training and costs, Mystic unarmed attacks.
- **Equipment**: a paper doll for worn items, inventory with weight and encumbrance, bags of holding and mounts, a catalogue of Rules Cyclopedia magic items, a magic forge. Items can raise ability scores, inventory can be sorted, and goods can be marked "for trade".
- **Spells**: cleric, druid and magic-user spellbooks with preparation and casting. Cleric spell lists follow the chosen Immortal (163 Immortals from the Codex Immortalis, with each one's extra spells from the Tome of the Magic of Mystara).
- **General skills**: over 100 skills from the Rules Cyclopedia, GAZ5, Dawn of the Emperors and GAZ13, including granted (free) skills.
- **Arcana**: Glantrian secret crafts, spell research and the Great School of Magic (GAZ3).
- **Companions**: retainers, mercenaries, specialists, familiars and animals, with morale, wages and experience.
- **Holdings**: homes, towers and shops outside a dominion, with staff, rooms, stored items, monthly costs and a construction planner (Dark Dungeons Table 8-8).
- **Dominion**: rule a dominion month by month (Rules Cyclopedia Chapter 12).
- **Calendar**: the Thyatian calendar with holidays, the shadow elf calendar, the Mystaran zodiac, birthdays, timers, healing and due bills as time passes.
- **Notes**: biography and portrait, heraldry, a journal, contacts, factions with standing, and search across everything.
- **Adventure log, history and parties**: every change is logged, earlier versions can be restored, and characters can share a party.

## Running it

**Ready-made Windows version:** download the zip from the [Releases](../../releases) page, unpack it anywhere and run `Mystara Character Sheet.exe`.

**From the source code** (needs [Node.js](https://nodejs.org)):

```
npm install
npm start
```

Characters are saved in `%APPDATA%\Mystara Character Sheet` (one `.json` file per character, plus earlier versions in `characters\history`).

## Building the .exe

`_build/make_release.sh` builds a portable Windows folder in `release/` from the Electron already in `node_modules`: it copies Electron, sets the app icon and name in the executable (`_build/patch_exe.py`, Python 3) and adds the app files. Run `npm start` once first so `dist/` is up to date, close the app, then run the script with Bash (for example Git Bash).

## Testing

- `npm test` builds the project and runs the rules tests (`tests/*.test.js`, Node's own test runner, no extra packages). They check the class tables and the rules the sheet works out (ability modifiers, the calendar, striking and wrestling, BATTLESYSTEM ratings and army morale, enchanting prices, spells in battle) against the numbers in the books. `tests/readers.test.js` checks what the sheet reads out of text: spell numbers worked out per level (Fireball 20d6 at 20th, Magic Missile's 3 missiles at 6th), the tags and area under each spell, the spellbook search, and artifact powers pasted in the Rules Cyclopedia notation (with the Artifacts Table, RC p. 249). `tests/helpers/sheet.js` loads the sheet's modules into Node so their functions can be called directly.
- `npm run typecheck` has TypeScript check the page scripts (`src/js/*.js`) without changing them: misspelt functions and fields, wrong arguments, numbers where text is expected. The globals the scripts share are described in `src/page-types/sheet-globals.d.ts`; where TypeScript cannot work a type out, a JSDoc comment (`/** @type {...} */`) gives it. `npm test` runs it too.
- `npm run test:ui` opens the sheet in a hidden Electron window with your own characters, read only (nothing is saved), opens each character and every tab, and fails on any script error, console error or empty panel. Options: `-- --only Lily` (one character), `-- --data "D:\Folder"` (another data folder), `-- --show` (watch it run).
- `npm run test:layout` checks the layout the same way (hidden window, your characters, read only): every character, every tab and the sheet's windows, at 1366 × 800, 1000 × 700 and 700 × 500 (the smallest window), each with normal, large and larger text. It fails on text cut off or running out of its box, controls sticking out of their card or past the window's edge, sideways scrolling, text under 11.5 px, and windows that run off the screen or whose last button cannot be reached; the report says where, and at which sizes. A full run takes a few minutes. Options: `-- --quick` (one size, normal text), `-- --only Lily`, `-- --no-windows`, `-- --data "D:\Folder"`, `-- --show`. The check itself is `tests/ui/layout.js` (its list of windows to open is `WINDOWS` there).
- `npm run test:all` runs all three. Run it before building a release.

## Writing markup safely

The page has a security policy (in `src/index.html`) that lets only the sheet's own script files run: no inline scripts, no `onclick="…"`, no `eval`. Text from a character or party file therefore can never run as code, even if it slips into the page unescaped.

- **Controls** say what they do in a data attribute: `<button data-on-click="openCompanionEditor('c12')">`, also `data-on-change`, `data-on-input` and `data-on-keydown`. `src/js/actions.js` reads these without `eval`: they may call the functions the sheet's modules register (`registerActions({ … })` at the end of each module) with plain values, use `this` (the control) and `event`, and choose with `if`, `? :`, `===`, `&&` and so on. For anything longer, write a small function and call that. `npm test` checks every action in the source.
- **Text in markup**: tag new templates with `safeHtml` (`src/js/state.js`), and every `${…}` is escaped for where it stands, including inside an action's quoted argument; wrap markup the sheet made itself (an icon) in `trustedHtml(…)`. In older templates, use `escapeHtml(…)` for text and `jsStr(…)` inside an action's quotes (`data-on-click="fn('${jsStr(id)}')"`); a test fails if an action's quoted argument skips `jsStr`.

## How the code fits together

The page loads one script module, `src/js/main.js`, which loads the others in order and then starts the app (`initApp` in `app.js`). Each module imports what it uses from the others and exports what it defines, so its first lines list what it depends on; `npm run typecheck` fails if a module uses a name it neither imports nor defines. The only true globals are the character being edited (`currentCharacter`, `currentFileName`), the rule databases and `window.api`, set in `state.js`.

- A new module needs a line in `main.js` (a test checks this), and its functions for controls go in its `registerActions({ … })`.
- The base modules (`actions.js`, `icons.js`, `state.js`, `items-data.js`, `arcana-data.js`) are used by the others while they load, so they import nothing but each other (also checked by a test).
- **Redrawing**: draw a section with `patchHtml(element, markup)` (`src/js/morph.js`) rather than `element.innerHTML = markup`. It changes only what differs, so the field being typed in keeps its text and cursor, the button just pressed keeps the focus, and opened sections and scrolled lists stay as they were. Code that empties a list and appends rows can draw into `drawingFor(list)` instead. Keep `innerHTML` where the code adds event listeners to what it has just drawn (patching would keep those elements and add the listeners twice), and for the Atlas map.
- Where a part of the sheet has rules worth testing on their own, they live in a `*-rules.js` module with no drawing in it: `character-rules.js` (reading and upgrading character files, ability requirements, Immortals), `inventory-rules.js` (weights, encumbrance, kinds of item), `arcana-rules.js` (research, enchanting, the library, the secret crafts).

## Project layout

```
src/main.ts, preload.ts     Electron main process and the bridge to the page
src/index.html, style.css   the sheet
src/js/                     one module per part of the sheet (combat, magic, inventory, notes...);
                            main.js loads them, actions.js carries out the controls' data-on-* actions,
                            morph.js redraws only what changed,
                            *-rules.js hold rules with no drawing
src/page-types/             the page scripts' shared globals, for npm run typecheck
src/data/                   classes, spells, Immortals and weapons
tests/                      rules tests (npm test), the UI smoke test (npm run test:ui) and the layout check (npm run test:layout)
_build/                     the Windows build script and icon
```

## Sources and credits

This is an unofficial fan project. Dungeons & Dragons, Mystara and the Rules Cyclopedia are trademarks of Wizards of the Coast; this project is not affiliated with or endorsed by them.

The rules come from:

- *Dungeons & Dragons Rules Cyclopedia* (TSR 1071) and the Mystara Gazetteers.
- *Dark Dungeons* (a free retro-clone of the Rules Cyclopedia).
- *Codex Immortalis* by Marco Dalmonte, for the Immortals and what they grant their clerics.
- *Tome of the Magic of Mystara*, vol. 1 (Arcane Magic) and vol. 2 (Divine Magic), for spell descriptions and each Immortal's additional spells.
- The *Mystara Extra Rules Compendium*.
- "Arcana Mystara: The Mystaran Zodiac" by Kit Navarro, from [The Vaults of Pandius](https://www.pandius.com/mzodiac.html).

Thanks to the Mystara fan community and The Vaults of Pandius, where most of these fan works can be found.
