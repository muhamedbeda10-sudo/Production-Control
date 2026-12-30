import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { LV_BENDS_ALONE_FROM } from "@/lib/domain/rules/lvBending";
import { ENG, orderPartsOf } from "./engine";
import { designStages, factsOf, reportBending } from "./facts";

// The facts (#974) are the run's figures flattened: the Parts window's, and every paper of the day once at least.
const base = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const inp = base, ALONE = serialOf(LV_BENDS_ALONE_FROM)!;
const days = ENG.logDays(inp).slice(0, 3);

describe("factsOf (ADR 0119)", () => {
  // the same days moved past the day a panel's bending stands by itself (ADR 0151)
  const by = ENG.logDays(inp)[0] < ALONE ? ALONE + 3 - ENG.logDays(inp)[0] : 0, later = { ...inp, log: inp.log.map((r) => (typeof r[0] === "number" ? [r[0] + by, ...r.slice(1)] : r)) };
  for (const [inp, rd] of [...days.map((d) => [base, d] as const), ...days.map((d) => [later, d + by] as const)]) it(`day ${rd}: the Parts window's figures and the day's papers`, () => {
    const out = ENG.computeAll({ ...inp, rd, shift: "" });
    const f = factsOf(out, inp.log, rd);
    const blocks = orderPartsOf(out);
    const stages = blocks.flatMap((b) => b.components.flatMap((c) => c.stages));
    // a component done at every stage: its '' row, and a row of each stage the day added units at (#1141)
    const made = (m: { madeDay: number; madeNight: number }) => m.madeDay + m.madeNight;
    const atStages = stages.flatMap((s) => (s.stage === "" ? s.madeAt ?? [] : []).filter((m) => made(m) > 0).map((m) => ({ ...m, plan: s.plan })));
    expect(f.stages.length).toBe(stages.length + atStages.length);
    expect(f.stages.reduce((n, s) => n + s.done + made(s), 0)).toBe(stages.reduce((n, s) => n + s.done + (s.stage === "" && s.madeAt ? 0 : made(s)), 0) + atStages.reduce((n, m) => n + m.plan + made(m), 0));
    // the day's units per line x stage x component, MO rows + the Daily Report's over plan = the Daily Report's cell
    const cellOf = new Map<string, number>(), mosOf = new Map<string, number>();
    const DASH: Record<string, string> = { TX: "TR", LV: "LV", MB: "MB" };
    for (const d of out.result.production.depts) if (d.units !== null && d.stage !== "Delivery" && d.dept !== "Shot Blasting") cellOf.set([DASH[d.group], d.stage, d.component].join("|"), d.units);
    for (const d of f.whole.depts) { const k = [DASH[d.group], d.stage, d.component].join("|"); if (cellOf.has(k)) mosOf.set(k, (mosOf.get(k) ?? 0) + d.overDay + d.overNight + d.noOrder.reduce((n, u) => n + u.day + u.night, 0)); }
    const label = new Map(out.result.orders.map((o) => [String(o.key), String(o.lineLabel)]));
    for (const s of reportBending(f.stages, (k) => label.get(k) ?? "", isoOf(rd))) { const k = [s.line, s.stage, s.component].join("|"); if (cellOf.has(k)) mosOf.set(k, (mosOf.get(k) ?? 0) + made(s)); }
    for (const [k, v] of cellOf) expect([k, mosOf.get(k) ?? 0]).toEqual([k, v]);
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

describe("reportBending (ADR 0104, #1243): a Bending figure's rows sum to it", () => {
  const row = (orderKey: string, stage: string, madeDay: number) => ({ line: "LV" as const, orderKey, component: "ENCLOSURE", stage, madeDay, madeNight: 0 });
  const read = (rows: ReturnType<typeof row>[], day = "2026-12-28") => reportBending(rows, (k) => (k === "u" ? "USS" : "PSS"), day).map((r) => `${r.orderKey} ${r.stage} ${r.madeDay}`);
  it("reads a USS order's bending off its cutting, a PSS order's as it is", () => {
    expect(read([row("u", "Cutting", 10), row("u", "Bending", 3), row("p", "Cutting", 5), row("p", "Bending", 2)])).toEqual(["u Cutting 10", "u Bending 10", "p Cutting 5", "p Bending 2"]);
  });
  it("leaves a USS order's bending as it is from 29-12 on (ADR 0151)", () => {
    expect(read([row("u", "Cutting", 15), row("u", "Bending", 0), row("p", "Bending", 5)], "2026-12-29")).toEqual(["u Cutting 15", "u Bending 0", "p Bending 5"]);
  });
  it("adds the row to a USS order done at every stage", () => {
    expect(read([row("u", "", 0), row("u", "Cutting", 1)])).toEqual(["u  0", "u Cutting 1", "u Bending 1"]);
  });
});

describe("designStages (#1250): a stage's units over every MO of a BoM", () => {
  const row = (orderKey: string, bom: string, stage: string, plan: number, done: number) => ({ orderKey, bom, fg: `FG-${bom || "BOX"}`, component: "Core", stage, plan, done, left: plan - done });
  const of = designStages([row("a", "X1", "Cutting", 40, 19), row("a", "X1", "Welding", 40, 0), row("b", "x1", "", 10, 10), row("c", "X1", "", 5, 5), row("c", "X1", "Cutting", 5, 5), row("d", "", "Cutting", 7, 2)]);
  it("adds the MOs done at every stage once, and reads an order with no BoM by its FG", () => {
    expect(of({ bom: "X1", fg: "", component: "Core", stage: "Cutting" })).toEqual({ plan: 55, done: 34, left: 21 });
    expect(of({ bom: null, fg: "FG-BOX", component: "Core", stage: "Cutting" })).toEqual({ plan: 7, done: 2, left: 5 });
  });
});
