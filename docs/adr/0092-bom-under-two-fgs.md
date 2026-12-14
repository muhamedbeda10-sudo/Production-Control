# A paper row that names only a BoM listed under two FGs goes to its first open order's FG

#718, Beda 14-12 (thread "Fix wrong figures in the daily Excel report", card).

## Context

The TX plan files mix FG codes: BoM 44004E13M12 is FG-44004 on MO 45409 and TX-44004 on MO 47604-002 (44005E11M11 the same). A paper row that gives only the BoM (no FG, no MO) took the BoM's FG only when the plan had one (`logRecords.ts`), so these rows got no FG and counted nowhere ("pieces only · not on the plan"): 12-12 night and 13-12 day were fixed by hand on the Log.

## Decision

Such a row takes the FG of the BoM's **first open order in the queue** (the TX plan row, ADR 0081; open = not cancelled and the plan status not Finished). From there it is placed as any row of that FG + BoM: its MOs of the BoM, oldest first, each capped at what it needs; what is left stays "not placed" for review and never moves to the other FG (ADR 0020). A BoM with one FG, and rows that name an FG or an MO, are unchanged. One place: `lib/tracking/engine/logRecords.ts` (`bomOpenFg`).

## Considered options

- **Keep fixing by hand:** failed twice; every such paper counts nowhere until someone sees it.
- **Treat FG-n and TX-n as one FG everywhere:** places across both FGs, but changes every FG key, the FG each order shows and the rows recorded with either code; too wide for two BoMs.
