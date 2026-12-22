# The app is five pages and a Setup button

Supersedes ADR 0078 (the menu follows the two priorities) once its third part is in. Beda 22-12 approved a redesign and asked for all of it, built and released in three parts one after the other: #1256 (Today and Orders), #1257 (Records and Handover), #1258 (Report, the top bar, the old screens removed).

The menu had twelve entries, and one question needed several of them: whether the day can be closed took Shifts, Log, Data quality, Reports and Closing. Each page now answers one question, in the order the day is worked.

## Decision

1. **Five pages** (`lib/domain/appNav.ts`): **Today** (what is left to do, where the work is waiting, what is late), **Orders** (every open order by the station it waits at; one order's page keeps the address `/trace`), **Records** (the papers, the rows to check, attendance, stops), **Handover** (painted, on the MTR, logged, closed) and **Report** (its checks, the sheet, the export). **Setup** is one button: parts maps, factory settings, forms, users, change history.
2. **One day and shift** for all five, in the address (`?day=`, `?shift=`), read by `lib/server/pageDay.ts` and carried on every link by `dayHref` (`lib/domain/pageDay.ts`). A page opens on the newest recorded day.
3. **No figure of their own.** A page reads the engine's result and the feeds the old screens read; what is worked out for a page (the pile a unit waits in, the station that holds an order) is one pure module with its test (`lib/tracking/waitingPiles.ts`, `lib/domain/orderBoard.ts`, `lib/tracking/orderNeeds.ts`).
4. **An older day is that day's own run** of the engine (`engineTracker(day)`), the newest day the run to date. The deliveries on the MTR can run a day ahead of the papers, so the same day's Production report, which stops at its day, may show an order more as late.
5. **The look** is `docs/design-system.md`, "The five pages": a white page, thin rules, no cards, no shadows, large condensed figures; colour only where it means made, needs action or late.
6. **An old address opens its new place** with the same day, line and search. A screen is removed only when each of its functions has a place in the new pages.

## Considered Options

- **Restyle the twelve screens.** Rejected: the steps of one task stay on several screens.
- **All in one release.** Rejected: the old screens stay beside the new ones until the figures are compared, part by part.

## Consequences

- Between the parts the menu holds both the new pages and the old ones they do not replace yet.
- `/shifts` is over its first-load budget by 0.3 kB with the new menu entries (250.9 kB): its figure in `tests/guards/baseline/bundleBudget.json` is raised for that time; the route goes with #1258.
