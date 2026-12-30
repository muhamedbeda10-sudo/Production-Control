# In the report, a USS panel's bending is its cutting

_Ended for the report days from 2026-12-29 on by [ADR 0151](0151-a-panels-bending-is-counted-by-its-own-papers.md); it still holds for the days before._

Beda, 15-12 (card: "the Excel only"). The floor records the USS panels' cutting and seldom their bending, so the Daily Report showed USS Bending at 0 beside a full Cutting row. The report file (the Daily Report sheet: the LV departments table's Bending row, the USS MOs' BEND columns, and the Sources block behind each cell) now shows a USS line's Bending as its Cutting figure, as it does for TX. One rule, `reportStageOf` in the engine's report layer (`report/format.ts`), names the lines: TX (whose Bending the engine already copies from Cutting, ADR 0018) and USS. The engine does not change: the Plan Tracker, Dashboard, Trace, KPIs and every screen keep the USS bending papers as recorded; PSS and MB keep their own bending everywhere.

## Considered Options

- USS exactly as TX (ADR 0018) in the engine, so every screen agrees: recommended, not chosen (Beda's card).
- All LV (USS + PSS): not chosen; PSS has no orders or papers yet.

## Consequences

- The report file and the screens can show a different USS Bending figure for the same day; the Sources block of the cell says its rows are the cutting records.
- The Dashboard sheet of the file (cards, done per stage) reads the engine's figures and is unchanged.
