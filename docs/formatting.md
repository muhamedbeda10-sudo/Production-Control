# Formatting

1. Every figure's text comes from `lib/domain/format.ts` (`formatNumber`, `formatQty`, `formatFigure`, `formatPercent`, `formatShare`, `formatDate`, `formatDayShort`, `formatDateTime`); no raw `toLocaleString`, `toFixed` or `Intl` elsewhere. It stays in `lib/domain` (#287): pure, and every layer may import it. The factory clock is read through `factoryClock` (`lib/domain/dates.ts`), month and weekday names are `MONTH_NAMES` / `MONTH_SHORT` / `WEEKDAY_SHORT` there.
2. Counts: integers with a thousands separator and a unit word ("1,284 units", "pcs").
3. kg 2 dp, mm 0 dp, hours and man-hours 1 dp (`FIELD_DP`). Percent 0 dp, no space, over 100 shown as is; empty = "—" (`formatPercent`).
4. Screens "Sun 4 Oct" (+ year when not this year); Excel real dates `d-mmm-yyyy`; exports ISO.
5. Factory clock Asia/Riyadh (Africa/Cairo before 19 Dec 2026, kept for older moments; `factoryZoneAt`, ADR 0045), 24 h. Week = plan week Saturday to Friday, "Week 47". Shifts "Day" / "Night".
6. Excel percent cells are numbers with a % format, never text.

## Enforced by

- ESLint warning on `toLocaleString` / `toFixed` / `Intl.*` outside `lib/domain/format.ts`.
- `tests/guards/formatting.test.ts`: a ratchet of those calls per file.
