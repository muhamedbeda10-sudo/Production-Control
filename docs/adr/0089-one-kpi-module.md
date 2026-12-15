# One KPI module for the Management report and its Excel file

Phase 3 of the one-source-of-truth programme (#628). Beda 13-12: management sees only the Excel he exports, and the standard production KPIs must be right.

## Decision

1. **One module:** `lib/tracking/kpis.ts` (pure) works out the KPIs of a period per line; `lib/server/kpis.ts` reads its inputs. The Management report's page (`components/dashboard/KpiTable.tsx`) and the management Excel file's **KPIs** sheet (`managementSheets`, after Summary) show the same `KpiPeriod`; neither computes a figure. _(Both left with ADR 0107, #802: the Dashboard report's KPIs, source `kpis`, read the same `KpiPeriod`.)_
2. **Periods:** the week (from the factory week's Saturday) and the month (from the 1st) to the report day; working days skip the plant's off days.
3. **Figures, all from the engine or the records:** units made = done to date at the period's last recorded day less at the last recorded day before it (as the week's summary, #530); target = the line's management target a day (`LineTarget`, ADR 0088: TR = TX, LV = USS + PSS, MB = MB) × working days; output vs target = made ÷ target; plan attainment, done / planned and Delayed = the engine's (the Dashboard's line figures); at risk = the engine's `atRisk` (ADR 0062); man-hours = the attendance by the department's area (Factory settings), the one man-hours rule (#276), LV and MB sharing the box shop; units per 100 man-hours for TR only (panels and boxes do not add up); unplanned machine stops of the period, factory wide (top cause and machine).
4. **Quality** (scrap / rework) is shown as not tracked until the app records it.
