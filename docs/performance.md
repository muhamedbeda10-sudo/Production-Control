# Performance

1. Every screen usable in <= 2 s on a mid phone over 4G (Lighthouse mobile LCP <= 2.5 s).
2. The engine's `computeAll` on the fixture stays within 1.3x its stored baseline (about 0.3-0.5 s today); server time <= 800 ms warm, <= 2.5 s cold.
3. First-load JS <= 290 KB gzipped per route (ADR 0137): Hadi's shell, menus, dialogs and dates are shared by every page and kept by the browser. Client code imports engine types only; a server component takes its parts from `components/pages/kit.ts`.
4. The engine runs on worker threads (ADR 0138, `lib/server/enginePool.ts`): a server file asks it with `engineRun` / `engineJob` and says whose turn it is (`page`, `later`, `background`), never `ENG.computeAll` on a request. What several pages read is worked out once per change of the inputs (`oncePerInputs`, `storedRead`).
5. Big libraries load on demand (a report's charts, ExcelJS on Export); slow data streams in `Suspense`; a long table draws the rows in view (Hadi's `DataTable`, `fill`).
6. Raising a budget needs an ADR.
7. A page opens at once and moves without a stop (#1414):
   - **No `loading.tsx`.** React keeps a waiting mark that was shown on the screen for 300 ms, however soon the page is ready. A page's default export is `opened(page(props))` and a part of it `ready(part, wait)` (`components/pages/opened.tsx`): ready within 200 ms it is sent whole (a whole page has 350 ms), only what takes longer goes behind a waiting mark.
   - **A write makes only the days it can move be built again** (#1423): a page reads the older days as they stand (`stand` in `lib/server/facts.ts`, ADR 0119); a new input the engine reads says in `movedFrom` (`lib/tracking/inputsMoved.ts`) from which day it counts, else every day waits.
   - **Seconds of pure work go to a thread** (ADR 0138): the engine's runs, a report's Excel file (`bookThread.ts`). A look every cell shares is one object before a file is written (`shareStyles`), a figure is written by a kept `Intl.NumberFormat`, never `toLocaleString`.
   - **What reads many days of facts comes later** (`soonEnough`, `useLater`): after a write they are worked out again, and the page does not wait for them (Plans' queues of the stations, an order's expected finish).
   - **A link is read ahead only while the mouse rests on it** (`useAhead`, `ahead.ts`), kept 30 s; `PageLink` reads nothing by coming into view. A write clears what was kept: the router's pages (`refreshFigures()`), and the panels and cards whenever the frame is read again (`readAgain`).
   - **No `:has()` that looks down from a table's row or ends in `> *`.** The browser works such a rule out again for every element drawn: one of them cost 3 s on a long report. What a cell knows about its row is said on the row by `RowMark` (`data-row-…`).

## Enforced by

- `tests/guards/openFast.test.ts`: no `loading.tsx` in the pages, every page of the frame opens through `opened`, no `tr:has(` in the app's own styles; `tests/opened.test.ts`: how `ready` waits.
- `lib/tracking/engineBudget.test.ts`: the engine's CPU time on the fixture (best of 10, #1179), measured against a fixed workload so a slower or busier machine does not fail it (baseline `tests/guards/baseline/engineBudget.json`; re-take with `ENGINE_BUDGET_WRITE=1`).
- `scripts/bundle-budget.mjs` (after `next build`; both run in `npm run check:premerge`): each route's first-load JS (the root chunks + every chunk its page tree loads, gzipped) within its budget; a route over it when the baseline was taken (`tests/guards/baseline/bundleBudget.json`) may only shrink; `--write` re-takes the baseline and refuses to raise one. It also fails when a client chunk carries the engine's core.
- Client code and the engine: ESLint errors on a value import of the engine in a `"use client"` file (`no-restricted-syntax`, `eslint.config.mjs`); `tests/guards/architecture.test.ts` (`engine-run-in-client-bundle`) follows each client file's imports through `lib/` and fails when one reaches the engine's entry or core (feeds the browser loads import the engine's inner files, e.g. `engine/layout`, `engine/inputs/tables`).
- Server time: `timed(name, load)` (`lib/server/timing.ts`) on the main loaders; a route handler wrapped in `withServerTiming` answers with a `Server-Timing` header; a loader over 800 ms is logged (`[slow] name;dur=…`). What reads slow facts never holds a page: one order opens at once and its expected finish follows. Pages cannot set a header in the App Router, so their loaders are logged only.
