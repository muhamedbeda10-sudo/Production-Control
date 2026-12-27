# KPI dictionary

Every KPI the app shows, where it lives and how it is counted (brief part 14). One code place per KPI; screens only display.
Zero denominator = **Not applicable** ("Nothing due"); a line or input the factory does not record = **Not available**. No
target is invented: targets are the management targets in Factory settings › Targets, each day judged by the target valid on it (ADR 0088, ADR 0123).

## Delivery now — `lib/tracking/deliveryKpis.ts`, server `engineDelivery`

| KPI | Question · action | Formula (numerator ÷ denominator) | Grain · units | Source · effective time | Exclusions · missing data |
|---|---|---|---|---|---|
| On-time internal delivery by quantity ("On-time to plan") | Did we finish what the weekly sheet dated on time? → chase the components short | Σ min(qty due, units painted or delivered by the oven day, allocated) ÷ Σ qty due; receipts fill an MO's component lines oldest day first, each line capped | TR weekly sheets' component oven days (CF/TC/TN/CB) from the 1st of the month to yesterday, each (MO, component, day) from the first sheet that dated it · units | max(Painting, Delivery) of the component on a run as of each oven day: the weekly sheet's own "made" (the engine's delay rule; the oven day is the paint oven's); any MTR line (Ready or Done) counts | LV / MB: no receipt source and no dated sheet → Not available (never manufacturing progress). The Core has neither stage → unassessed. Nothing due → Not applicable. |
| Overdue quantity | How much is late now? → a delay note with its reason | Σ open units of the engine's Delayed orders; MOs + oldest due day beside | per line · units | Engine `status = Delayed`, `remaining` (units not made) | TR counts units not made, not units not delivered (the Delayed rule's own basis). |
| At-risk quantity | What will be late in 3 working days? → pull it forward | Σ open units of orders due within 3 working days projected after it (ADR 0062) | per line · units | Engine `atRisk`, `projectedFinish` | Open orders with no due day or no target a day → shown as *unassessed* units beside. |
| Kit readiness (due soon) | Are the kits there for what is due? → the first blocker | Σ min(balance due, kits made − transferred) ÷ Σ balance due; each kit counted once | orders due today .. 3 working days · units | Engine whole units (`done`), TR transfers = MTR | There is no frozen shift kit need in the app, so the need is the balance due in the window (labelled). LV / MB transfer is not recorded: kits made count as free. |
| Top blocker | What holds the next kit back? → make that step | The earliest-due open order's first blocking component and stage | per line | `assemblyReadinessOf` (brief phase 3) | — |

## Production KPIs of the week and the month (the reports' KPIs) — `lib/tracking/kpis.ts` (ADR 0089)

Units made, Target, Output vs target, Plan attainment (quantity-weighted), Done / planned, Delayed MOs, At risk, Work in
progress + oldest WIP age, Man-hours, TR units per 100 man-hours; per line, week and month to the report day. Each row's
formula is its `how` text (shown on hover). Quality (scrap / rework) has no KPI yet, "not tracked": its rows are extra work of kind Scrap / Rework since 27-12 (#1327).

## The five worst late orders — a table a report can hold (ADR 0107)

The five Delayed MOs of the day (source `orders`), longest past due first, then the larger shortage: due, shortage, cause
and corrective action (the delay note), deadline (expected completion). The rule is the report's definition (its query's
where, sort and limit), changed through the API like any report. Owner and verified resolution are not recorded:
"Not available".

## Data quality (Report › Data quality) — `lib/tracking/dataQuality.ts`

Separate, actionable counts: expected papers missing, rows not counted (invalid), rows on no order (unallocated), shifts
with no attendance, MTR freshness (stale after 3 h) and row problems, parts-map gaps, failed engine
consistency checks. No overall "data accuracy %" (no ground truth).

## Deferred (no evidence in the app)

OEE, customer OTIF (MTR is not customer receipt), first kit lead time, schedule adherence and plan stability (no frozen
plan snapshot yet), material utilisation / scrap rate / cost per kit, machine receipt lead time, ERP closing lead time,
skill coverage, corrective action closure.
