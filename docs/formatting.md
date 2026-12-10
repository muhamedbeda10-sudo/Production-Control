# Formatting

1. Every figure's text comes from `lib/domain/format.ts` (`formatNumber`, `formatQty`, `formatFigure`, `formatShare`, `formatDate`, `formatDayShort`, `formatDateTime`); no raw `toLocaleString`, `toFixed` or `Intl` elsewhere. Target home `lib/format` (#287).
2. Counts: integers with a thousands separator and a unit word ("1,284 units", "pcs").
3. kg 2 dp, mm 0 dp, hours and man-hours 1 dp (`FIELD_DP`). Percent 0 dp, no space, over 100 shown as is; empty = "—".
4. Screens "Sun 4 Oct" (+ year when not this year); Excel real dates `d-mmm-yyyy`; exports ISO.
5. Factory clock Africa/Cairo, 24 h. Week = plan week Saturday to Friday, "Week 47". Shifts "Day" / "Night".
6. Excel percent cells are numbers with a % format, never text.

## Enforced by

- ESLint warning on `toLocaleString` / `toFixed` / `Intl.*` outside `lib/domain/format.ts`.
- `tests/guards/formatting.test.ts`: a ratchet of those calls per file.
