# Performance

1. Every screen usable in <= 2 s on a mid phone over 4G (Lighthouse mobile LCP <= 2.5 s).
2. The engine's `computeAll` on the fixture stays within 1.3x its stored baseline (about 0.3-0.5 s today); server time <= 800 ms warm, <= 2.5 s cold.
3. First-load JS <= 250 KB gzipped per route (Plan Tracker and the assistant <= 300 KB); client code imports engine types only.
4. Big libraries load on demand (`components/LazyCharts.tsx`, ExcelJS on Export); slow data streams in `Suspense`; tables over 200 rows are windowed (`useRowLimit`).
5. Raising a budget needs an ADR.

## Enforced by

- `lib/tracking/engineBudget.test.ts`: the engine's CPU time on the fixture (best of 3), measured against a fixed workload so a slower or busier machine does not fail it (baseline `tests/guards/baseline/engineBudget.json`; re-take with `ENGINE_BUDGET_WRITE=1`).
- Target: `scripts/bundle-budget.mjs` and `Server-Timing` (#291).
