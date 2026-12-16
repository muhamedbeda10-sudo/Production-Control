import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf } from "./engine";
import { factsOf } from "./facts";

// The facts (#974) are the run's figures flattened: the Parts window's, and every paper of the day once at least.
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const days = ENG.logDays(inp).slice(0, 3);

describe("factsOf (ADR 0119)", () => {
  for (const rd of days) it(`day ${rd}: the Parts window's figures and the day's papers`, () => {
    const out = ENG.computeAll({ ...inp, rd, shift: "" });
    const f = factsOf(out, inp.log, rd);
    const blocks = orderPartsOf(out);
    const stages = blocks.flatMap((b) => b.components.flatMap((c) => c.stages));
    expect(f.stages.length).toBe(stages.length);
    expect(f.stages.reduce((n, s) => n + s.done + s.madeDay + s.madeNight, 0)).toBe(stages.reduce((n, s) => n + s.done + s.madeDay + s.madeNight, 0));
    expect(f.parts.length).toBe(stages.reduce((n, s) => n + s.parts.length, 0));
    // every Log row of the day is there, at least once (once per MO it went on)
    const dayRows = inp.log.map((r, i) => [r, i] as const).filter(([r]) => typeof r[0] === "number" && Math.floor(r[0]) === rd && r[6] !== "").map(([, i]) => i);
    expect(new Set(f.papers.map((p) => p.logRow))).toEqual(new Set(dayRows));
    // a counted row is one the engine checked ✓; units only on rows placed on an MO
    for (const p of f.papers) { expect(p.counted).toBe(p.check.startsWith("✓")); if (!p.mo) expect(p.units).toBeNull(); }
    // the whole day's shift facts are the run's production figures (#1104)
    expect(f.whole.depts.length).toBe(out.result.production.depts.length);
    expect(f.whole.machines.reduce((n, m) => n + m.dayPcs + m.nightPcs, 0)).toBe(out.result.production.machines.reduce((n, m) => n + m.day + m.night, 0));
    expect(f.whole.records.length).toBe(out.result.production.records.length);
  });
});
