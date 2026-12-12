# Pieces of one part with and without the MO make one unit

Builds on ADR 0015 (a unit is made of its key parts) and ADR 0020 (a record that names an MO lands on that MO); uses ADR 0049's queue.

Beda 12-12 (#474, card "نجمعها في مكون واحد"): production is recorded by machine and Parts #, and the pieces of each part add up until a whole component exists. A paper may name the MO or only the BoM / FG ("fill what the paper gives"). Until now the two kinds went to separate piece buckets (MO, BoM or FG), so a component whose key parts were cut partly on papers with the MO and partly on papers without it never became a unit (09-12 fixture: the same pieces all with the MO = 2 units; half with, half without = 0).

## Decision

1. **The no-MO pieces fill the MOs' units first.** A Parts # paper that names no MO (its BoM's or FG's pieces) first gives each MO that has papers of its own for that FG + stage + component (TR: and BoM; LV / MB papers often name no BoM) what the MO is short for the units its most advanced key part supports. Each MO is filled up to its quantity less its opening and its whole-component papers, the MOs in queue order (ADR 0049), the no-MO papers oldest first, measured against every piece the MO ends up with (so it does not matter whether the no-MO paper came before or after the MO's own). What is left stays the BoM's / FG's pieces, placed as before (ADR 0020, 0049). A unit still counts in the shift its last piece was made.
2. A paper that names an MO still goes to that MO only; pieces of two MOs never mix.
3. All three lines (TR, LV, MB); not the TX bending papers (counted by the cutting paper, ADR 0018), the meter-box pieces counted per box, or a paper with no parts map.
4. **The whole map of an open stage is listed.** The Parts window, Trace's Parts tab and the Details tab list every part of the map of an open stage that some paper of its line records by Parts #, the parts not started too (before, only a TX cutting stage or a stage with loose pieces did), so what is not made yet shows.

One place: `lib/tracking/engine/logRecords.ts` (`shareNoMoPieces`: a shared row's pieces per bucket in `Bucket.take`, read by `pieceBuckets.ts`), `report/details.ts` (the listed map).

## Considered Options

- **Require the MO on every Parts # line of Read papers:** stops new mixes but leaves the paper as it is written on the floor wrong, and old papers stay split. Rejected on the card.
- **Leave them apart:** a component made of both kinds never counts. Rejected.
- **One pool per BoM, units placed oldest MO first:** a paper that names an MO could then finish another MO's unit, against ADR 0020. Rejected.

## Consequences

The engine version becomes `2026-12-12 B18`. The number and Excel locks are re-taken: on the fixture no figure moves (it has no Parts # paper with an MO; the number lock moves only by the version stamp); the Details tab lists the maps of open stages, so its rows and the links into it (plans, Pieces, Daily Report) move. The day's pieces of a shared paper are split between the buckets that took them, so they add up to the paper. A shared paper is placed on the MO it filled and, for what is left, as before; the Log's Placed on names both.
