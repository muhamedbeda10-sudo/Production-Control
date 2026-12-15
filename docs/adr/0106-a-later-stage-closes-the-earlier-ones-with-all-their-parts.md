# A later stage closes the earlier ones with all their parts: shot blasting, and the parts that are not key

Extends ADR 0025; replaces the Data quality list of ADR 0090 point 1. #797, Beda 15-12 ("اى حاجه تقفل لحام او دهان قفل اللى قبله عليه"; cards "Both" and "Remove the list").

## Context

ADR 0025 already lifts an earlier stage of an MO + component to a later one (welding, painting, the MTR), on all three lines. Two places did not follow it. TR shot blasting is no plan stage: its figure was its papers only (the Core alone was lifted to its painting on the Plan Tracker), so a painted tank read "waiting at shot blasting" and shot blasting the bottleneck. And a part that is not key (D204) counted only the opening and whole-component rows, so a welded unit still showed its ribs, stiffeners and brackets as never cut: the Parts window, the BoM map and Free nesting asked to cut them again.

## Decision

1. **The units a later stage closed carry all their parts.** `stageFigures.ts` gives each MO stage `closedLater`: the units welded, painted or supplied beyond it (Welding and on, the MTR included; Bending closes no part, its papers are pieces, ADR 0018), through the report day and to date, never above the quantity. `partPieces.ts` puts them as a floor under a not-key part's pieces (`closed × pcs a unit`); the key parts follow the floored units already. All three lines.
2. **Painting closes TR shot blasting.** The engine's `shotBlast` (`result.ts`) is a TX order line part's papers placed, never below its painting, on every component whose route has Shot Blasting (ADR 0097). The Plan Tracker reads it as it is (no Core case of its own); Trace lists the rest as a carried line "Counted from its painting".
3. **A floor, never added.** A late paper of an earlier stage adds nothing on top of what the later stage closed, in units or in pieces; it counts as its own day's production only (ADR 0016). No row is made in the Log.
4. **Data quality lists no earlier stage below a later one.** The later stage closes it, so it is no issue. The engine still keeps `below` for the record card's "ahead" mark.

## Considered Options

- Count only the stage level (as before): the parts' balances and shot blasting kept asking for work that was done.
- Add made-up Log rows for the closed stages: rejected (a recorded row is a paper; the counts would double when the paper came).
- Keep Data quality's Stage order list (ADR 0090): rejected by Beda's card; every later paper made one, 224 on 15-12.
