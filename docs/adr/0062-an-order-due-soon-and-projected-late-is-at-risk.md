# An open order due within three working days and projected after it is at risk

Builds on ADR 0049 (TR's due day is the weekly sheet in force; LV / MB the end of their plan month) and the engine's Expected delivery of a delayed MO (the line's queue over its target a day, D122).

Beda 12-12 (assistant ideas list, item 16, #522): "تنبيه قبل ميعاد التسليم بـ 3 أيام لو الأوردر مش ماشي صح". Today the app says an order is late only once its due day has passed (`Delayed`); nothing warns while there is still time to act.

## Decision

1. **Projected finish** (`projectedFinish`, every open or delayed order): the projection the engine already gives a delayed MO's Expected delivery, now for every open order: what the line (`lineLabel`) still has to make up to and including this order, by plan rank (an order the plan marks Finished has nothing left to make), over the line's target a day, counted forward on working days from the report day (`workdayIntl`, the Lists' weekend). A closed order, or a line with no target a day, has none (`''`). A delayed MO's Expected delivery reads it where nothing is typed and the weekly sheet has no day ahead, as before.
2. **At risk** (`atRisk`): an order still In Progress (not Delayed, not Completed, not Finished, something left), whose due day is from the report day to `RISK_WORKDAYS` (3) working days on, and whose projected finish falls after its due day. TR's due day is the weekly sheet in force (an MO not in it is not judged, as for Delayed); LV and MB the end of their plan month. No due day or no projection = not judged, never guessed. An MO on two plan rows (carried to the next month) is judged once, on its first row, as Delayed is.
3. The result's orders carry `tab`, `projectedFinish` and `atRisk` (`ORDER_FIELDS`). The Log's moved MOs leave the projection out: a paper on one order moves every later order's projected finish, which is not a figure of theirs that moved.
4. Read by `lib/tracking/deliveryRisk.ts` (per line, ISO days, links), on a run of the engine as of **today** on the factory clock (the papers to date; the window starts today, not on the newest paper day, which lags a day or more): the assistant's `get_delivery_risk` and the morning alert in the inbox + push (`lib/server/watchAlerts.ts`, 07:00 factory clock, not on a day off by the Lists' weekend, only when an order is at risk, to whom sees the line's Plan Tracker and the Dashboard). The alert claims its day in `AiSettings.alertsDayISO` (`AppState` since #593) (compare-and-set, a clock column left out of Change history): one run a day whoever ticks, a deleted inbox item is not sent again, a run that died is taken again after ten minutes.

One place: `lib/tracking/engine/weeklyPlan.ts` (`projected`, `RISK_WORKDAYS`).

## Considered Options

- **Remaining over the order's own share of the target** (ignore the queue ahead): an order behind ten others on the line looks on time when it is not. Rejected: the queue is how the line works and how the engine already projects.
- **A run rate measured from the last days' papers** instead of the Lists' target: closer to the floor, but a second pace beside the one Expected delivery uses, and noisy on a day off or a short day. Left for later (with #526's measured times).
- **Judge in the reader, not the engine:** the projection and the due day are the engine's; a second copy would drift. Rejected.

## Consequences

The engine version becomes `2026-12-12 B20`. The number lock is re-taken (every run's `orders` and `result` move by the three new fields and the version; a delayed MO's Expected delivery no longer counts plan-Finished orders in the queue, which moves none on the fixture); the screen and Excel locks are identical. Migration `20261217113000_alerts_day` adds the claim column. On the fixture's 08-12, five TR orders are at risk (none on LV / MB: their due day is the end of December). The projection is as good as the line's target a day: a line whose target is out of date warns too early or too late.
