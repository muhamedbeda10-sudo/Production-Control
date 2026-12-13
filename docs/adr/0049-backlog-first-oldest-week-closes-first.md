# Backlog first: the oldest week closes first, and what a weekly sheet forgot is carried by itself

Supersedes ADR 0022. Formerly D114 and D122 (LV / MB: D118). Item 3 (oldest week first) is superseded by ADR 0081: a TR order's queue is its plan row again, as the sheet reads it.

Beda 12-12 (#469, two cards): the weekly sheet's balance lines (`BLNC FRM WEEK-xx`) are backlog from earlier weeks; what is recorded must close the oldest weeks first; and what an earlier week planned and is still not made, when the planner forgot to carry it into the new sheet, is added as backlog by itself, week after week until it is made. The planner writes CF, TC and TN in its balances and almost never CB (1 of 312 balance remarks to week 49); CB is carried like the others (Beda's card).

## Decision

1. **The weekly plan in force** on a report day is the newest weekly sheet whose week (Saturday) starts on or before it. A TR MO is Delayed only by that sheet: a balance it carries, or one of its oven days in that sheet passed with the component not supplied (painted = delivered). LV and MB orders are due at the end of their plan month (no weekly sheet).
2. **A forgotten carry-over is a balance.** Per MO and component (CF, TC, TN, CB): what the earlier sheets dated (a balance in the first sheet that lists the component counts as dated before it), capped at what the MO requires, less what it made (finished or delivered, as it is now; made fills the oldest first), less what the sheet carries of it (its written balance, and its oven days beyond the MO's quantity not dated yet, which re-plan the backlog) is a balance of that sheet, due on the last earlier oven day that dated it. A sheet's oven days are new quantity unless they pass the MO's quantity (the planner carries a backlog as a balance line: 15 of 15 MOs from week 48 to 49). Sheets are ordered by their first oven day, not their number, so week 1 comes after week 52. So an MO that is not in the sheet in force is Delayed when an earlier sheet dated something it has not made; an MO in no weekly sheet is never Delayed. One rule, `lib/tracking/engine/weekBacklog.ts` (`weekBacklogOf`); the engine's Delayed and the Plan Tracker's Weekly view read it, the view shows the lines in the week's Balance block marked in green +qty and the weeks they come from (+2 W48).
3. **Oldest week first** (superseded by ADR 0081). A TR order's queue (its rank, the order records with no MO fill) starts with the first weekly sheet the MO is in (an MO in none comes after them), then its plan row. A record that names a BoM goes to that BoM's MOs in this order, one that names the FG alone to the FG's MOs in it (ADR 0020 otherwise as it is). Everything that walks the orders in queue order follows it too: the MTR supply spread over a project's MOs (ADR 0021), the pieces each MO waits behind, the Expected day's queue. LV and MB were already queued by their plan's week.

## Considered Options

- **Only what the sheet says (ADR 0022 as it was):** an MO not in the sheet in force was never Delayed, and a record with no MO went to the plan's row order. Rejected: a week the planner forgot looked done, and a BoM's newest MO could take pieces its late one was waiting for.
- **Show the forgotten backlog on the Weekly view only:** rejected on the card; a late order must read late on every screen.
- **Leave CB out, as the planner's balances do:** rejected on the card.

## Consequences

The number, screen and Excel locks are re-taken with this change; it came after the H5 live check (#206), which retired the frozen B17 engine. A past week opened on the Weekly view shows its added lines against what is made today, not what was made then. Which weeks a balance comes from is also in the weekly sheet's remark; the app does not read the remark's week for the added lines, it reads the sheets themselves.
