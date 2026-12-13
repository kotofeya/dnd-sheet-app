# Mystara character sheet UI and UX review

13 December 2026

## First priority — keep your place

**Switching tabs can drop you at the bottom of the next page.** On the level-21 Magic-User at 1366 × 800, I scrolled to the item list at 3,499 px and selected Notes. Notes opened at 1,712 px, exactly the bottom of its 2,512 px page. I reproduced this at both smaller sizes. The journal search and character information were above the viewport.

In [switchTab](src/js/app.js), remember the position of each tab for the current character. Start a newly visited tab just below the navigation bar when the header has already scrolled away. Let direct links to a card or field take precedence. Keep the existing Map positioning.

**Check** — Scroll deep into Inventory, open Notes, then return. Notes should start with search visible, and Inventory should return to the same items. Repeat using the keyboard and switch characters to check that positions stay separate.

## Second priority — leave room for content

Measurements from the Magic-User sheet with the character details folded. The last column measures the fixed navigation and status area after scrolling, excluding the Inventory toolbar.

| Window | Text | Overview starts at | Fixed area | Window occupied |
|---|---|---:|---:|---:|
| 1366 × 800 | Normal | 484 px | 166 px | 21% |
| 1000 × 700 | Large | 572 px | 204 px | 29% |
| 700 × 500 | Largest | 797 px | 294 px | 59% |

The smallest view wraps the 13 tabs into four rows. The last row contains only Notes. The Jump to strip needs horizontal scrolling, and the inventory list has about 206 px of vertical room. At desktop size the theme button alone wraps onto a second toolbar row. Overview repeats the Roster, date and Party controls directly below the header.

In [the header](src/index.html) and [navigation styles](src/style.css), group theme and text size under Appearance. Give short windows a single section picker and a Jump to menu, keeping HP and the current section visible. Preserve the selected font size. Keep Customise Overview with its panel and remove the repeated shortcuts if they remain easily accessible above.

**Check** — At 700 × 500 with the largest text, aim to keep at least two thirds of the window available to the sheet. Every tab and jump target should be reachable by keyboard without sideways scrolling.

## Third priority — shorten frequent lookups

| Task | Observed friction | Suggested change |
|---|---|---|
| Find a carried item | At the top of Inventory with navigation pinned, the search toolbar starts about 3,057 px below the top of the desktop viewport. It follows loadouts, equipment, supplies and money. | Put a Find item action next to the inventory counts that jumps to the existing search field and focuses it. Keep a single search state. |
| Check a prepared spell | The spellbook is inside Class Abilities. Overview links to the whole tab, while Arcana is a separate destination for research and study. | Add a Spellbook link to the Overview spells panel and the remaining-spells count. Open the appropriate spellbook card for the character. |
| Choose a character in a short window | At 700 × 500 with the largest text, the initial roster shows only the top of the first character card below the controls. | Place search and the character list first. Move infrequent campaign management actions into a menu on short screens. |
| Find an old session | Notes has a global search, a journal filter and a section jump. The narrower search field is identified mainly by its placeholder. | Give the two fields persistent names such as Search all notes and Filter journal. Keep the active filter visible when there are no matches. |

## Accessibility and readability

I found 16 visible fields across Notes, Core & XP and Arcana without an associated HTML label, ARIA name or title in the state reviewed. Examples include Age, Homeland, the two XP calculator inputs and the craft book field. Some have adjacent captions or placeholders. Associate the captions with their controls and add explicit names where needed. This was a DOM inspection, not a screen-reader test.

Keep the parchment and dark themes, foldable cards and name-first search results. The dense item properties and Arcana instructions would benefit from short summaries with expandable details. Keep the numbers, source references and full text available.

## Verification scope

The read-only Electron layout run passed 39 tab views and 129 window checks across three saved characters at 1366 × 800 with normal text. I also inspected selected workflows at 1000 × 700 with large text and 700 × 500 with the largest text, and reviewed both themes. The smaller sizes were sampled. The test fixture now clears its sample background before testing nationality suggestions so a saved upbringing cannot override the test case. No character records or production UI were changed.
