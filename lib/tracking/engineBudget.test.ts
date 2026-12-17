import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, type TrackInputs } from "./engine";
import { readInputsFile } from "./numberLock";

// Performance budget of the engine (docs/performance.md, #281): computeAll on the repo fixture, the best of 10 runs, may
// take at most 1.3x its stored baseline. Time is machine-dependent, so it is CPU time measured against a fixed workload
// run beside it in the same process (the ratio engine / workload is stored; other processes do not count). Raising the
// baseline needs an ADR (docs/performance.md); re-take it with ENGINE_BUDGET_WRITE=1 npx vitest run lib/tracking/engineBudget.test.ts.

const at = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const BASELINE = at("tests/guards/baseline/engineBudget.json");
const BUDGET = 1.3;
const inputs = readInputsFile(at("tests/fixtures/tracking/inputs-2026-12-09.json.gz"));

/** A fixed workload of the engine's own kind (copy the inputs, key and sort the rows); its time is the machine's unit. */
function workload(inp: TrackInputs): number {
  let sum = 0;
  for (let k = 0; k < 40; k++) {
    const rows = structuredClone(inp.log) as unknown[][];
    const byKey = new Map<string, number>();
    for (const r of rows) {
      const key = r.map(String).join("|");
      byKey.set(key, (byKey.get(key) ?? 0) + 1);
    }
    sum += [...byKey.keys()].sort().length;
  }
  return sum;
}

/** CPU time of this process in ms (user + system). */
function ms(fn: () => unknown): number {
  const t = process.cpuUsage();
  fn();
  const d = process.cpuUsage(t);
  return (d.user + d.system) / 1000;
}

/** The engine's time over the machine's unit: the lowest of 10 runs, since noise (another process, a GC) only adds; the
 *  first runs after the warm-up pay its GC and read high, so 3 runs were noise on a slow runner (#1179). */
const RUNS = 10;
function measure(): { ratio: number; engineMs: number } {
  let best = { ratio: Infinity, engineMs: 0 };
  for (let i = 0; i < RUNS; i++) {
    const unit = ms(() => workload(inputs));
    const run = ms(() => ENG.computeAll(structuredClone(inputs)));
    if (run / unit < best.ratio) best = { ratio: run / unit, engineMs: run };
  }
  return best;
}

describe("engine time budget (docs/performance.md)", () => {
  it(`computeAll on the fixture: the best of ${RUNS} runs <= ${BUDGET}x the baseline, against the machine's unit`, () => {
    for (let i = 0; i < 2; i++) { // warm up (JIT), so the measured runs are steady
      ENG.computeAll(structuredClone(inputs));
      workload(inputs);
    }
    const old: { ratio: number } | null = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : null, now = measure();
    if (old && !process.env.ENGINE_BUDGET_WRITE) {
      expect(now.ratio, `engine ${Math.round(now.engineMs)} ms of CPU = ${now.ratio.toFixed(2)}x the machine's unit; baseline ${old.ratio}x, budget ${BUDGET}x (docs/performance.md)`)
        .toBeLessThanOrEqual(old.ratio * BUDGET);
      return;
    }
    expect(!!process.env.CI && !old, "no engine budget baseline: run the test once and commit it").toBe(false);
    // a slower engine raises the budget only with its ADR (docs/performance.md); noise of a few percent is no raise
    const adr = process.env.ENGINE_BUDGET_ADR;
    if (old && now.ratio > old.ratio * 1.1 && !adr) expect.fail(`the engine is ${(now.ratio / old.ratio).toFixed(2)}x slower than its budget: name the ADR that accepts it (ENGINE_BUDGET_ADR=NNNN)`);
    writeFileSync(BASELINE, JSON.stringify({ ratio: Number(now.ratio.toFixed(3)), engineMs: Math.round(now.engineMs), takenAt: new Date().toISOString().slice(0, 10), ...(adr ? { adr } : {}) }, null, 2) + "\n");
  }, 120_000);
});
