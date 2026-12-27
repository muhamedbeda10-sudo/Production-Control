# Design system

The look and the parts are **Hadi's** (`hadi-ui`, `vendor/hadi-ui-<version>.tgz`, 0.26.2 now), used whole: its components, its stylesheet and its fonts (ADR 0137). How each part is used is in the library itself: `node_modules/hadi-ui/docs/` (`components.md`, `guide.md`, `modules.md`, `templates.md`). This file holds only what is this application's own.

1. **Build from the library's parts.** No hand-made filter, menu, dialog, side panel, tab, switch, badge or table. What the library lacks, and any other application would want, is asked of the Hadi project; it is never repaired here.
2. **A server component** takes its parts from `components/pages/kit.ts`, never from `hadi-ui`, which would send the whole library to the browser.
3. **The app's own CSS** says where parts stand, never how they look: `app/(app)/pages.css`; the charts' and the drawn tables' is `components/charts/charts.css`. Colours, type, corners and spaces are the library's tokens (`--hd-*`); a hex colour only as a token. No Tailwind.
4. **The frame** is `components/pages/Frame.tsx`: the pages, their counts, the day (`DayPick`), the search, Setup. The top of a page is `Strip` (`components/pages/strip/Strip.tsx`, ADR 0147) and nothing else: the views and the buttons on its first line, what narrows the page on its second, always in its order.
5. **One day and one shift**, in the address, at the top of each page that reads them. **A line** is chosen with `LineSwitch`; TR, LV and MB on every page (ADR 0026).
6. **Every filter is in the address** (`useAddress`), so a link opens the page as it was. A filter of the strip is `Choice` (one) or `Choices` (several, `useChoices`), the line `LineFilter`; counts that pick rows and the grouping stand in the table's `toolbar`.
7. **A table** is `DataTable` with a `name`: its layout and saved views are kept on the account (`keptStore.ts`). The strip's Excel writes its rows as filtered and sorted (`useShown`), every column of it, in the app's one Excel theme. Its foot says what is counted and as of which day. A total says how many rows it adds.
8. **Rows worked as in a sheet** (Records) go through `components/pages/records/useRowWork.tsx`: press opens the photo, a double press or E fixes, the arrows move, Delete voids, Ctrl+Z takes back, the right button has the rest, ticked rows are done together with their sum beside the actions.
9. **Where things open:** whatever is pressed (an order, a station, a type, a machine, a figure, its rows) opens in the side panel beside the page first, and its page is one press further, Open full page (ADR 0145): a new link needs nothing for it, its address says what it is (`thingOf`). A form or a question in a dialog. What cannot be undone asks first and its button names the result; what can be undone is done, with Undo.
10. **Colour is meaning:** green made or the one main action, amber holds the order or asks for a look, red late or failed; the rest is ink and grey, and a word always stands beside the colour.
11. **Unknown is a dash, never 0.** A day with no papers says so and offers the last day that has them.
12. **Codes keep to one line** where they fit and never lose their end without a way to read it. A component goes by its full name (`componentName`).
13. **Words on the page are plain English and say what happened** ("4 more than the orders need"). No program's word, no abbreviation that was not said in full.
14. **Charts** are the parts in `components/charts/` over one container (`zoom.tsx`); each can be read as a table. The pages' own charts are Hadi's (`Chart`, `Against`, `Bridge`, `LyingBars`). In a report a series' colour follows its name within a line, never its place (`lib/domain/reports/seriesSlots.ts`): a new component takes a free slot there, checked against those it shares a machine with.
15. **Paper is light**, and a printed page draws the whole table (`usePrinting`). The dark look is the library's own charcoal, a grey with no hue (#1342, #1365).
16. **The logo and the menu's models** (#1350): the logo is its own drawing in its own green (`AtcLogo`), moved and never redrawn; a page's model in the menu is a rendered picture (`NavSign`; how one is made: `scripts/signs/README.md`), lit where the page is on screen. Both stand still where less movement is asked for.
17. **Drawn over the figures** (#1343): a component's drawing is `PartSign` (one cell of `public/brand/parts.webp`, made by `scripts/signs`; its name decides which, `partDrawing`), a line's `LineSign`; `HeadSigns` puts them over a table's columns. The filled tabs and the report tables' look are in `app/(app)/ahead.css`, which leaves piece by piece as the library brings each. A report's drawings are the screen's: the Excel file keeps plain figures (`forFile` in `lib/domain/reports/output.ts`).
18. **Cards and drawn cells** (#1343): the head of Today is `Tiles` (`components/pages/Tile.tsx`), cards of three sizes with one drawing each; a machine's or a station's drawing is `workDrawing`, a row's part `NamedPart`, people `Dots`, what is left and how late `components/pages/orders/Bars.tsx`. A bar stands beside its figure, never in its place. They give way to the library's own once it has them. The panel's grid of parts by stations stays the app's own (`StationGrid`): a press on a cell records at that station, which Hadi's `PartGrid` has no way to say.
19. **An order's name** (#1373): `OrderName` (`components/pages/OrderName.tsx`): the BoM first and large, the MO small under it, never the MO alone; a panel or a box shows its FG. Where the two are columns, the BoM's stands first (`.order-bom`), the MO's in the quiet colour. A column of both sorts and filters by `orderWords`. The report's tables do it by themselves (`bomFirst`); the Excel file keeps its definition's order.
20. **A list that opens on its drawing** (#1400): `DrawnFirst` (the question, Drawing / Table at its end) over `Lanes` (columns of cards: the BoM, one figure, a word, the edge of its state). A list that repeats this order takes them, never a drawing beside its table.

## A new version of the library

Put its TGZ in `vendor/`, `npm i ./vendor/hadi-ui-<version>.tgz`, take the old one out, read its notes of change, open every page wide and on a phone, light and dark.

## Checks

- `tests/guards/designLint.test.ts` and ESLint (`eslint.config.mjs`): no native select, date input or `confirm()`, no hand-made dialog, switch, tick or badge, no hex colour outside a token.
- `scripts/bundle-budget.mjs`: a page's first load (`docs/performance.md`).
- Before a push: every view that changed looked at running, a wide screen and a phone, light and dark (`CLAUDE.md`, How work is done).

The cutting planner is a separate application (ADR 0110) with a kit of its own.
