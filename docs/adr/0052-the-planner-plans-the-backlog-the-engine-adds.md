# The planner plans the backlog the engine adds to the week

Builds on ADR 0049 (backlog first: what earlier weekly sheets dated, is not made and the sheet in force forgot to carry is added to the week by the engine) and D068 / D069 / D076 / D185 / D186 in the planner (the week's workbook is the demand; its balances are planned first, oldest week first; the planner's own carry-over is compared with the workbook's balance).

Beda 12-12 ("صلح" on #476): the Plan Tracker showed the added backlog (green +qty W<week>, the MO Delayed), but the planner read only the imported workbook (`GET /api/planning/weekly-plan`), so it never planned it. Two rules decided the backlog: the engine's for the screens, the planner's own carry-over for the cutting plan.

## Decision

1. **The weekly plan feed carries the engine's added backlog as balances the sheet could have written.** The route asks the engine for the week's added lines (`weekAddedBacklog`, `lib/tracking/engineWeekly.ts`, the same call the Weekly view makes) and `weeklyPlanFeed` (`lib/domain/planningFeed.ts`) writes them into the MO's remark as balance phrases, one per week owed, oldest first: `2 CF BLNC FRM WEEK-47 · 5 TC, 5 TN BLNC FRM WEEK-48`, after the sheet's own remark (its balance stays as written). An MO the week's sheet left out gets a row of its own. A new `added` field lists the same per week, for reading.
2. **What is owed to the planner is what is not CUT**, not what is not finished: the Weekly view and Delayed count a unit made once finished (ADR 0049), but a unit already cut and still in welding or paint must not be cut again. So the feed asks for `made = cut`.
3. **The week named is the oldest week still owed** (`oldest` on the engine's line: made fills the oldest weeks first), so the planner's balance due (that week's last oven day less the lead, D069) puts it first. Weeks are ordered by their oven days, so a week 52 owed in week 1 comes first; the planner counts weeks back across the year end itself (`weeks_back`).
4. **Nothing changes in the planner.** It reads several balances in one remark (#257, `parse_balances`), plans each as class 0, and its own carry-over (open_demand, D076) is compared with workbook balances by D185 / D186 (the smaller is used, a difference is listed). One rule (the engine's) decides what is owed. The import never sets the feed's `balance` (the sheet's balance reaches the planner in its remark), so the remark is what the planner writes into its workbook (`main_app._remark`).
5. TR only (the planner cuts transformers; the engine adds backlog for TR MOs only, ADR 0049). LV and MB: nothing to carry.

## Considered Options

- **Teach the planner ADR 0049 in Python:** a second copy of the rule. Rejected.
- **Leave the planner its own carry-over only:** a balance the weekly sheet forgot stays unplanned while the Plan Tracker shows it Delayed. Rejected.

## Consequences

The feed now moves when production is recorded (what is cut changes the added backlog), so the planner's copy of a week's workbook (named by the feed's hash) changes with it; a row with nothing added has no `added` key, so a week with no added backlog hashes as before. A plan built after this release plans the forgotten balance first. If the import ever sets `balance` (a planner's own balance figure), the planner writes that instead of the remark and the added phrases would not reach it: such a change must carry them.
