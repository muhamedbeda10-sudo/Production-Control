# What is pressed opens beside the page first

Beda 27-12: whatever is pressed should come in a side panel first, full of drawings and charts, and become a page only when he enlarges it. Until now a press left the list for another page, and the way back lost the place in it.

## Decision

1. **One panel for the whole app**, in the frame, not a panel a page. A thing (an order or a BoM, a station, a type, a machine, a figure of a report, the recorded rows a link names) is told by the address its link already has: `thingOf` in `lib/domain/panel.ts`. Every link stays the plain link it was; one listener on the press opens the panel (`components/pages/panel/useLookPress.ts`). A press with Ctrl, Shift or the wheel, a link of the menu and one marked `data-full` go to the page as before.
2. **The address holds it**: `?look=<the thing's own address>` beside the page's own. Back closes it, a refresh and a sent link open it, and **Open full page** goes to that very address.
3. **What is typed and not saved is asked about on every way out**: the cross, Back, the next thing, the full page, a link of the page.
4. **One read a kind** (`GET /api/panel`, `lib/server/panel/`), over the reads of the full pages, with the rights of the page the address opens. The panel works out no figure: its words and drawings are put together in `lib/tracking/panelSays.ts` from what the page shows.
5. The arrows go over the list the thing was pressed in; the red cell opens the recording form filled in, and saving stays the person's own press; the picture to send is drawn in the browser and the app sends nothing; the days come off the stored facts.
6. **What moved since the last look** (`lib/tracking/movedSince.ts`) is told by comparing the orders' stages with those the account saw last, kept as one text on the account (`UserPref`, `seen.newest`) and never sent to the pages. A look more than an hour after the last one is a new visit.

## Consequences

- No engine figure moves, no table is added, no address changes.
- A page's own panel (a photo beside its rows, a machine on Today) stays, waits behind the one of the frame, and comes back with all that is typed in it.
- A new kind of thing = its rule in `thingOf`, its read in `lib/server/panel/` and its body in `components/pages/panel/`.
- The days of an order show no blasting column for the transformers: the facts keep no row of it.

## Considered

- *Next's intercepting routes*: a second route tree for each page, and the server drawing the page behind again on each press.
- *A panel for each page*: the same order would open three ways, as it did.
- *What moved off the papers' times*: a corrected or voided row, and the MTR, would not show.
