# One weekly plan: the import on Orders writes the engine's weekly rows

> ADR 0084 (#630): the plan tables are no longer written; the weekly rows are the plan's one store and the orders and oven days are read back from them.

Beda, 10-12 (#253, review finding FLOW-1). The transformers' weekly plan imported on Orders wrote the plan's orders and oven days (`Plan` / `PlanOrder` / `PlanSchedule`, which the planner reads) only, while the engine's Delayed (ADR 0049), the Plan Tracker's Weekly view and Capacity's due day read the engine's Weekly Plan rows (`TrackRow` tab `weekly`), which nothing wrote after the first start's seed: the screens stayed on week 49 while the planner moved on. Now one import writes both, in one transaction under the tracking lock: the plan's orders as before, and the week's rows as the planning sheet's Weekly Plan tab held them (`lib/tracking/weeklyRows.ts`: a row per day cell with a quantity; a `BAL` row with the required quantity and the remark for an order row with a remark or with no day cell). The week's rows in force (the sheet's or an earlier import's) are voided and kept with why; other weeks are untouched; a Change history row for each row voided or added. A sheet with no oven day is refused (the engine dates a week by its oven days). The planner and the engine read the same file, so they show the same week.

A week imported changes Delayed on live data from its Saturday on, as the sheet's weekly tab did.

## Considered Options

- The engine reads `PlanOrder` / `PlanSchedule`: rejected for now; it would change every reader of the weekly rows and the number lock's inputs, and the order rows lose the sheet's row-by-row balances the engine reads.
- A banner "weekly plan in force: W49 (stale)" only: kept as the fallback had the fix not landed before Sat 12-12.
