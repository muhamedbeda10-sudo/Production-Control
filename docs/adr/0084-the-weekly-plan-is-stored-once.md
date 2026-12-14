# The weekly plan is stored once: the engine's weekly rows

Phase 1 of the one-source-of-truth programme (#628, Beda 13-12). Issue #630. Builds on ADR 0029.

## Context

Since ADR 0029 one import on Orders wrote the TR weekly plan twice, in one transaction: the plan's orders and oven days (`Plan` / `PlanOrder` / `PlanSchedule`) for the Orders registry, the planner's feed (`/api/planning/weekly-plan`, `weekPlanFeed`), Trace and the plan picks; and the engine's Weekly Plan rows (`TrackRow` tab `weekly`) for Delayed, the Weekly view, Capacity's due day and the backlog the engine adds (ADR 0049). Two stores of one plan can drift (a fix by hand in one, a failed import of an old image in the other), and the review of 13-12 asked for one.

## Decision

1. The engine's weekly rows are the plan's one store. A row the app writes carries three more cells after the engine's eight (`WEEKLY_PLAN_COLS`, `lib/tracking/weeklyRows.ts`): the order row's description and required quantity and the plan's first oven day (a day serial). The engine does not read them, so no figure and no lock changes.
2. The plan is read back from the rows: `weeklyPlansOf` rebuilds the sheet's order rows (consecutive rows of one MO, BoM, SOI, description and required quantity; a `BAL` row ends its row) and makes the orders and oven days with the import's own function (`ordersOfLines`, `lib/domain/importPlan.ts`), so what the import shows and what is read back cannot differ. Only weeks the app imported are plans (a row with a first oven day); the sheet's weeks 31-49 never were. Read once per inputs (`lib/server/weeklyPlans.ts`) by the Orders registry, the planner's feed, Trace and the plan picks (`getPlanNos`, `getCurrentPlanNo`).
3. The import writes the rows only, in one transaction under the tracking lock, with a Change history row per row and one for the plan (entity `Plan`: its first oven day, orders and oven days before and after). With no tracking inputs yet it writes nothing and says so (before, the plan went in alone).
4. Migration `20261225090000_weekly_plan_one_store` gives the imported weeks' rows in force their three cells from the plan tables (the MO's first description and largest required quantity, as the import merged them; the plan's start). Checked on the live W50 first: its 142 rows read back as the 220 orders and 102 oven days of `PlanOrder` / `PlanSchedule`, in the same order.
5. `Plan` / `PlanOrder` / `PlanSchedule` are no longer read or written. Expand only: they stay, so an image rolled back still finds them, and are dropped after a backup in the cleanup of Phase 4.

## Considered Options

- The engine reads `PlanOrder` / `PlanSchedule` (ADR 0029's rejected option): still rejected; the order rows lose the sheet's row-by-row balances the engine reads, and every number lock input would change.
- A line number cell to keep the sheet's rows apart exactly: not needed; two rows of one MO with the same head make the same orders whether read as one row or two (the oven days are kept one by one either way).

## Consequences

- A weekly plan changes in one place; the planner, Orders, Trace and the engine read the same rows, and a Log void of a weekly row (should one ever be needed) takes it out of all of them at once.
- Supersedes ADR 0029's "the plan's orders as before" (the plan tables); the rest of ADR 0029 stands.
