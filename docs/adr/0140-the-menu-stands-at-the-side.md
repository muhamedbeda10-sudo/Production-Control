# The menu stands at the side

Beda 26-12: the pages' bar goes to the side, with 3D signs, as in the Nexus application. It replaces "the five pages on top" (ADR 0130 and 0134); the five pages themselves, what each is for and Setup stay as ADR 0130 has them.

## Decision

1. **A narrow menu at the side** (Hadi's `AppShell`, `nav="side"`, `menu="always-narrow"`): each page a model with its word and what waits there, then Setup and the account at its foot. Its width never changes, so a table keeps the same room on every visit.
2. **No bar on top** (`top="corner"`): the day and the shift begin the page's own bar, the search stands in its far corner. The rows gain the bar's height and give the menu's 88 px.
3. **A phone keeps** the five pages at its foot, with the same signs, and Setup with the account in one menu on top.

## Consequences

- A page's filters stand on the second line of its bar on every width: the day and shift take the room beside its views. (Since ADR 0147 the day alone begins the bar and the shift is one of the filters.)
- The menu's signs are the app's own rendered models since 27-12 (#1350, `NavSign` in `components/NavBits.tsx`, made by `scripts/signs/`), one sheet of pictures; before it they were the library's. A new page needs its model there.

_No rule test: the frame's look; the pages and Setup of the menu stay under ADR 0130's test._
