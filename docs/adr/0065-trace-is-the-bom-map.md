# Trace is the BoM map: every active BoM, drawn down to each part, fixed in place

Beda 12-12 (epic #509 Phase 1; spec #536): "a map for every BoM working in the month or the week, followed in the finest detail", drawn (BoMs, parts), easy to use and to change. Builds on the Parts window (#390, #404), Trace's ledger, Machine and Waits on (#475, `lib/domain/rules/stageWaits.ts`), the parts maps' editor (#386, #391) and ADR 0059 (new screens of the two priorities go under Tracking).

Following one BoM meant five screens: the Plan Tracker (monthly, weekly), the Parts window, Trace, Setup › Parts maps and the Log. No screen listed the BoMs active now, none drew a BoM to its parts, and a wrong part was fixed somewhere else.

## Decision

1. **Trace carries the map; no new screen.** Trace already follows "one order or code through its whole life". Its landing (no BoM or MO picked) lists the **active BoMs** of the line on screen (TR · LV · MB): every BoM with an open MO on the line's plans or on the weekly sheet in force (TR; the box lines have none), Delayed first, then those with parts holding the next unit back, then by the earliest due day. A BoM's and an MO's Trace gets a **Map** tab: the BoM -> its MOs -> components with their stage pipeline (plan, done, left, waits on) -> each Parts # of its parts map at every stage (done, left, next unit short, Missing) -> the Planning library's cut parts the line links to (TR). Each node is coloured by its state (Done, Missing, In progress, Not started).
2. **One read model, a feed.** `lib/tracking/bomMap.ts` (`activeBoms`, `bomMapOf`) only reshapes what is there: the Parts window's blocks (one MO's block as the engine gave it, a BoM's pooled by `partsOfBom`), `stageWaits`, Trace's lines (`traceEntries`), the parts maps' live lines and the engine's order status and due day (`out.result.orders`, read once beside the Plan Tracker's run as `dues`). It adds no figure; a new figure is a RULE PR in the engine (ADR 0003). The server side is `lib/server/bomMap.ts`; the screen and the assistant read the same two functions.
3. **Fixes on the map are the parts maps' own change.** A part's drawer opens the existing change (`MapChangeModal`: edit, add, void, put back; review of the MOs that move, confirm, reason, Change history; matrix `partsMap.edit` per line). Plan quantities and papers are not changed on the map: it links to where they are (the Plan Tracker's one by hand, the Log's fix / void).
4. **The assistant reads it**: `get_bom_map` (access as Trace, per line) returns the same model, so "where is BoM X, what holds it back" has one answer (coordinated with #506 and #520).

## Considered Options

- **A new "BoM map" screen under Tracking.** Rejected: a second Trace; two screens explaining one BoM would drift.
- **The drawing inside the Parts window only.** Rejected: a popup is too small for a tree of 30-80 parts, and it cannot list the BoMs active now.
- **A graph library (React Flow, ELK).** Rejected: the tree is three to four fixed levels; CSS columns with drawn connectors carry it without a new dependency.

## Consequences

- Trace's landing is a list, not an empty search box (the search stays on top).
- A BoM with no parts map shows its components and stages, and says that its Parts # papers make no units until the map is added (from the map itself).
- LV and MB parts come from their line's generic map (USS, PSS, MB) and have no library cut parts; the map says so.
- First-load JS: the Map tab and the landing's list load after Trace's own script (`components/BomMap.tsx`), so Trace stays at about 240 kB of its 250. The landing's filters in the address (`FILTER_PARAMS.trace`, a module every screen shares) add 0.1 kB to every route; `/admin/history`, an exception already at its limit, has its figure raised by 0.1 kB to 253.7 (`tests/guards/baseline/bundleBudget.json`; docs/performance.md 5 asks this raise to be named here).
