# A meter box's door glass holders are bent

Amends ADR 0024 (a meter box's Glass passes Cutting + Bending + Painting) and builds on ADR 0055 (counts).

Beda 07-12 13:01 had a meter box's Glass cut and painted only, so the engine gave Glass no Bending stage (`NO_STAGE` in `lib/tracking/engine/layout.ts`) and wrote '-' in its plan cell. Beda 13-12 reverses it: the door glass holder is bent ("زود ثني الجلاس"). His count of 09-12 has Glass "bending" 480 pieces on MO 16637 and the 10-12 paper has Glass holder bending 325; neither could be recorded.

## Decision

1. **Glass passes Cutting, Bending, Painting** (never Welding); Aluminum unchanged (Cutting, Bending, Painting). The one place is `NO_STAGE`; every screen, report and tool reads the engine, so the Plan Tracker's Bend, the Dashboard, Trace, the Log's and Read papers' stage checks, Closing, the Management report and its Excel, and the assistant follow with no code of their own.
2. **A meter box is Done when all its parts are painted** (ADR 0024); a later stage still lifts an earlier one (ADR 0025), so glass painted before this change counts as bent.
3. **Data** (migration `20261220090000_mb_glass_bending`): the '-' the old rule left in every MB plan row's Glass Bending cell is cleared, each row's before / after in the Change history; the count of 09-12 gets Glass Bending rows: 16637 = 240 boxes (480 pieces, 2 a box), the other counted MOs 0 (his file counted no glass bent there), so the sheet's stale openings (16637: 1330, 16639: 905) do not come back.

LV and TR: nothing applies (Glass is a meter-box part only).

## Consequences

The engine version becomes `2026-12-13 B21`. The fixtures keep the old '-' in their plan rows, so no figure of the number, screen and Excel locks moves (only the version stamp); `rules.test.ts` proves the stage on a cleared row. A database seeded empty from the sheet's file keeps the '-' too (the seed is the sheet's last state); only a real database runs the migration's clearing on data.
