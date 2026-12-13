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

## Navigation and appearance

The sheet remembers how far you scrolled in each tab for each saved character during the current session. Links to a specific section still take you directly there. Map keeps its own view.

Use **Appearance** in the top bar for text size and theme. On short or narrow windows, choose a sheet section from the first menu and use **Jump to** for cards within it. **Time** opens the calendar, downtime planner and time controls. HP and the current section remain in view.

## Character overview

**Overview** is the first tab. The app still remembers the last tab used. Choose **Customise overview** to move or hide panels for the current character. Restoring the default layout leaves the sheet data alone. Hiding a panel keeps its reminders active.

- Follow panel links to edit the source records. Use **+ Condition** to record an injury, disease or curse. The effects panel shows active entries and their sources. It does not infer conditions from journal text.
- The ability scores compare base and effective values. Movement shows exploration per turn and encounter movement per round. Spell counts use the same eligible prepared spells as the status strip.
- Reminders flag the next XP threshold, overload, active effects expiring within one game day, depleted carried supplies and charges, calendar bills, timers and research ready for a decision. Use Roll20 for all rolls.
- Recorded wealth includes personal coins in all locations, inventory valuables at their recorded gp values and property values excluding rented or lost holdings. Equipment prices, party funds and the dominion treasury are excluded. Monthly wages, household costs and dominion accounts appear separately.
- The calendar shows future recorded events, active timers and the next 28 days of holidays and birthdays. The journal shows the three most recent entries.

## At the table

Use **At the table** in the status strip to open the session sidebar beside any tab. On narrow windows it overlays the right side of the sheet. Press Escape or use the close button to return to the full sheet.

- Enter a damage or healing amount, then choose **Damage** or **Heal**. Damage uses temporary HP first. Edit **Temp HP** to set a new temporary total.
- Mark prepared spells and limited uses, spend or restore charges, and update ammunition or consumables. For powers costing several charges, use **Use / recharge** on the shared pool. The sidebar includes equipped and carried items.
- Check remaining effect durations and switch effects on or off. Expand the reference sections for attacks, saves, skill targets, armour and movement. Rolls stay in Roll20.
- Click a section heading to collapse it. **Customise** lets you hide or reorder sections and restore defaults. These preferences are saved with the character, independently of Overview. The app remembers whether the sidebar itself is open on this computer.

## Character roster

Open **Roster** beside the quick switcher. The app reopens the last available sheet on startup, or shows the roster if there is no recent sheet. Starred characters appear first in the switcher. Portraits come from the Notes tab.

- Use **Profile** for race, title, nickname, player or NPC, status, location, campaign, tags and roster notes. Type a custom status or campaign name directly. Saved searches include the search text, collection, filters and sort order.
- **Campaign notes** are shared by campaign name. **Parties & treasury** manages party membership, shares, notes, treasure and XP. Combined wealth counts member coins in every location plus shared coins and the recorded value of shared items. Personal equipment is excluded.
- **More → Duplicate** makes a new sheet. **Save template** stores a separate full copy under Templates. **Use template** gives the new character an independent file. Copies include inventory and journal entries. They start without party membership or restore points.
- **Archive** hides a sheet from the main collection. The open sheet stays open until you switch. Archiving keeps party membership and shares, so remove inactive members from a party before dividing rewards if needed. Select Archive to restore a character or template.
- **More → Snapshots & history** opens the selected sheet and its restore points. Use **Export JSON** for an individual sheet. An import always creates a new character.

Profiles live in the character files. Templates use separate character files. Shared campaign notes and saved searches live with the parties in parties.json.

### Mystara and database searches

Choose **Mystara** on a roster entry for birthplace, nationality, residence, religion, patron, political allegiance, faction memberships, additional estates and relationships. Place suggestions come from the atlas. The form shows existing sheet details alongside these fields. A roster patron is additional information and leaves the sheet’s class and spell rules unchanged. Factions with a recorded rank are included as memberships.

**Nationality** groups identities by realm. Pick Glantrian or a principality such as Boldavian. The Glantrian roster filter includes all ten principalities. Use **Culture or heritage** independently, for example Karameikan with Traladaran heritage. Political allegiance records the realm or ruler the character serves. Choose **Custom…** for a campaign-specific nationality. Existing realm names still work in saved searches.

Use **More → Link character** to connect two saved sheets. Enter the other character’s role in the selected character’s life. Both records show the link. Edit or remove it on the sheet that created it. Renaming a character keeps the link intact. Duplicates and templates start without these links.

Use **Look in** to narrow searches. An empty search shows everyone with entries in that category. Filters and saved searches also work with these categories.

- **Items** includes equipped and stored items. **Equipped** checks only worn gear. **Artifacts** checks items with artifact records.
- **Spellbook** searches recorded spell IDs and custom spells. **Prepared spells** includes spells with a positive prepared count, even if already cast.
- **Item research** includes active crafting, enchantment and recharge projects. **Active research** also includes spell research. Both omit paused and finished projects.
- Under **Filters**, choose an ability and compare its base or effective score. Effective scores include applicable bonuses, fixed values and Constitution drain. For example, choose Strength, Effective, At least and 18.

## Mystaran backgrounds

Open **Overview → Background** or use **Mystaran background** in Notes. Nationality, heritage, birthplace, residence, allegiance and faith are shared with the roster. Use **Raised in** for a different upbringing, such as a Boldavian raised in Darokin. Custom entries work too.

Uncheck **Regional ideas** in the Mystaran background card or choose **Hide regional ideas** in the editor. This preference applies to every character on this computer and leaves existing background details intact.

The regional prompts are original story ideas inspired by the named sourcebooks. **Fill empty background fields** only fills a blank occupation, upbringing or unfinished business. Family standing and affiliations grant no automatic benefits. In Notes, expand **Regional ideas** to review a skill in the usual skill editor or confirm a language for the biography.

Search Notes or choose **Background** in the roster. Filter characters by upbringing, former occupation and family standing.

## Unified rules compendium

Open **Rules** beside the character selector, even before opening a character. Search names and text, then narrow results by category and source. For example, search for **Fireball** to compare spell lists or filter **Riding** by **GAZ13** to find its regional name and page. Use the star to bookmark an entry on this computer. Bookmarks stay separate from character files.

**On this sheet** shows the current character’s classes, combat manoeuvres, skills, weapon training, carried catalogue items, Immortal, spell lists, custom spells and active campaign overrides. Spell lists include higher-level entries regardless of available slots. General combat examples are labelled with their class and level. Campaign catalogue restrictions apply unless the character opted out.

The compendium is a read-only index of rules and summaries already in the app. It includes page references where available. **Sheet reference** marks entries without a recorded book citation. It does not search external PDFs.

## Journal and relationships

In **Notes → Journal**, open **People, places & follow-up** to record a location, tags, one follow-up and the contacts, factions or roster relationships involved. Use the journal search with **Open follow-ups**, **Resolved** or **Pinned**. The diary export includes these details. The roster’s **Journal** search matches within a single entry.

Explicit contact and faction links follow renames, keep a name if a record is deleted and appear in both the entry and the linked record. Existing prose and hand-written `[[Name]]` references remain as written. Roster participants come from relationships saved on this character’s roster profile.

In **Contacts**, record the relationship, favours in each direction and an optional reason for a change. **Connections with other contacts** describes a directional relationship such as “Liora → teacher of → Corin”. Edit the connection on the first contact. Changes to attitude, status, relationship and favours appear in the dated history. Clear a favour when settled. **Overview → People & journal** lists outstanding follow-ups and favours.

## Downtime planner

Choose **Downtime** beside the clock, under **Time** in compact mode, from the calendar or in Overview’s Research & calendar panel. Add, edit, reorder or pause activities on each character. The plan starts today. Underlined calendar dates show reserved days. Passing time outside the planner moves the plan forward and keeps the usual calendar rules.

Use **Review & advance** on the first unpaused activity. You can spend part of a block. Review the end date, healing, spell recovery, provisions, timers, holidays, monthly bills and study costs first. The calendar applies the changes, records the activity in the chronicle and offers its usual Undo.

Only the selected study advances during a planned block. Active research, secret craft study and mentor lessons use the existing Arcana records. Extra daily expenses are estimates. Training weeks reserve time and leave payment and check results to Combat Stats. Resolve checks in Roll20 and record rewards separately.

## Campaign rules

Open **Roster → Campaign rules**, choose or enter a campaign name, and save the rules. Use **Profile → Campaign** to assign a character to that exact name. **Overview → Campaign rules** shows the settings for the open character. The profile option **Use personal settings only** opts a character out without changing their campaign membership.

- Set active-day and resting HP recovery separately. Natural healing must still be enabled on the sheet, and artifact restrictions still apply. Prepared spells can recover each morning, only on a complete rest day, or by manual refill. Ration tracking can follow the character or be switched on or off for the campaign.
- Choose the starting day-count mode for new research and the default price formula for new Forge designs. Existing projects keep their settings. Set the library bonus limit and whether research awards wizard XP.
- Hide Blackmoor technology or house-rule bracers and +5 protection rings from catalogue and equipment choices. Owned items and custom designs remain available.
- Use **Start with** to copy rules from another campaign or reset to sheet defaults. Review the values before saving. Additional rulings are reference text. Resetting clears these rulings and preserves campaign notes.
- Rules live with campaign notes in `parties.json`. Full data backups include them. Exporting one character carries the campaign name and opt-out setting only.

## Spellbooks

Open your spellbook under **Class Abilities**. **Preparation plans** saves named lists of prepared copies and their reversed forms for the current book. Preview a plan before applying it. The preview includes hidden spells and checks current slot limits, including shared pools and Glantri Spell Combination. Plans leave spent copies marked. **Clear ready copies** removes only unspent preparations. Use the calendar or the existing refill control to restore spent spells.

- Star a spell to add it to Favourites. Open its name and choose **Notes & source** to record tags, teacher, date, cost and personal rulings. Search includes those fields and reversed names. Notes and stars also appear in the session sidebar.
- Choose a level and filter by readiness, favourites, notes, custom spells or patron grants. Searching and status filters temporarily override Prepared only. Totals count the whole book.
- Unlock an arcane book and open the Compendium. Choose a name for a preview or tick multiple spells across searches. The research checkbox applies to all selected spells. Learned spells above your casting level remain available for reference.
- Dark Dungeons, pp. 71–72, describes the quiet hour after sleep for preparing spells. The sheet leaves timing to the player and keeps one orientation per spell, shared by its copies.

## Inventory and equipment loadouts

Choose **Find item** next to the inventory totals to focus the item search. Existing filters stay in place. Use **Jump to** and choose **Loadouts** to return to the top of Inventory.

Equip your character, open **Inventory**, and choose **Save what I’m wearing**. Save a second outfit after changing gear. **Preview** compares the two, including AC, saves, abilities, movement, attack, damage and active effects. **Wear** switches outfits from Inventory or At the table. Unrecorded weapon ranks use Basic for comparisons against armed opponents.

- A loadout refers to specific owned items. Empty slots are saved too. Replaced items return to the backpack. Missing items, inaccessible storage, binding curses and conflicting hand use block the whole switch. Free-text requirements need your judgment.
- Open **Equipment & custom slots** for additional worn gear. Use **History & set** on a worn piece or the inventory row menu to record tags, identification, provenance, price and upgrades. The estimated value uses the per-item estimate when present, then the recorded value or cost. Coins are separate.
- **Containers** can hold items and other ordinary containers. Contents and empty container weights both count in cn. Move the outer container to move everything inside it. Bags of holding and mounts use their existing separate storage controls.
- **Equipment sets** grant cumulative bonuses. Create a set, add a threshold and its modifiers, then assign pieces through their history or the Forge. For example, two pieces can improve saves and a third can add fire resistance. Conditional powers and special abilities can be recorded as reminders for Roll20.
- The inventory row menu also offers pinning, equipment comparison and stack management. Search includes tags, history, magic powers and effects. Unique equipment and charged items stay separate.

## Arcana and magical research

Open **Arcana → Research & Enchanting** and start a spell or Forge project. Open **Project plan & costs** to link a reference book and workspace, record sources and methods, budget supplies and review payments. Calendar estimates assume uninterrupted work and sufficient funds. Manual progress and extra expenses do not move the calendar.

- For a new spell, enter its range, duration, effect and description in the plan. A successful discovery copies these into the spellbook. Enchantments support separate notes for each Roll20 check. Use the project's outcome buttons to record the DM's final ruling.
- **Ingredients & rare components** tracks research stock separately from Inventory. Assign quantities to active projects and choose **Use assigned stock** when the components are actually spent. Costs already included in Forge prices need no extra payment. Additional expenses can be recorded as previously paid or charged to research funds.
- **Laboratories & workshops** tracks locations, circles, experiments and field supplies. Recording a lab assumes the initial price has been paid. Monthly supplies and refills are manual. Choose the laboratory type in the Alchemy craft controls for the appropriate chance modifier.
- Search the library by title, subject, source or notes and filter by study status. The reading estimate uses the current appraisals. The **Discovery journal** keeps dated results and failed attempts, including the original check notes when a project is retried.
- Enable **Great School of Magic and the secret crafts** under Optional sections to plan the next course and secret. Study plans show prerequisites, remaining fees and mastery XP. Roll in Roll20 and record the result here.

## Magic Forge

Open the Forge from Inventory or Arcana. Start from scratch or use a catalogue entry, a saved design or an inventory item. Templates keep their original properties. Add any extra powers in the Forge.

- To set Strength to 18, choose a fixed ability score under magical properties. To increase the existing score by 2, choose a bonus instead.
- Give each power its own charges or assign several powers to a shared pool with different costs per use. Enter variable starting charges from Roll20. Daily pools recover as the calendar advances. Record other recovery conditions manually.
- Use **Add to inventory** for a separate copy without spending money or time. For an upgrade project, leave the original in inventory until the project succeeds. Check the price before starting and enter the agreed upgrade cost under Creation.
- The estimate prices each shared power against the full pool. Commission labour uses 500 gp per maker level per 28 days, prorated and rounded up. You can override the total and duration.

## My items

In the Magic forge, choose **Save to My items** to keep a reusable design without adding an item or starting research. To save an existing magic item, open its inventory menu and choose **Save to My items**.

Open **Inventory > Catalogue > My items** to search by name, tag, power or effect. Select a name to favourite, rename or delete a design. Forge designs also support **Edit in Forge** and **Save as new design**. **Add copy** creates an independent item in the selected location. **Add & set up** also opens the item editor for equipment slots and effects.

Characters in the same data folder share `magic-items.json`. Full backups include this file. When copying to another data folder, the app adds missing designs and preserves the destination version of shared designs.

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
