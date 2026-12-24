import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, type OrderParts, type TrackOutput } from "./engine";
import { DEFAULT_ROUTING, routingOf } from "@/lib/domain/rules/routing";
import { kitBlocker, withShotWait } from "./assemblyReadiness";
import { missingPartsOf } from "./missingParts";

const part = (no: number, done: number, next = 0) => ({ no, name: `P${no}`, key: true, perUnit: 1, needed: 6, done, left: 6 - done, next, missing: next > 0, loose: 0 });
const stage = (name: string, done: number, parts: ReturnType<typeof part>[] = []) => ({ stage: name, plan: 6, done, left: 6 - done, nextUnit: null, parts, madeDay: 0, madeNight: 0 });
const block = (key: string, line: OrderParts["line"], ...components: OrderParts["components"]): OrderParts =>
  ({ key, line, mo: key, soi: "", fgBom: "F", month: "Dec-2026", plannedQty: 6, status: "In Progress", bom: "", components, outside: [] });
const run = (orders: { key: string; tab: string; done: number; planStatus?: string }[]) =>
  ({ result: { orders: orders.map((o) => ({ mo: o.key, soi: "", fgCode: "", plannedQty: 6, status: "In Progress", dueDay: null, planStatus: "", ...o })) } }) as unknown as TrackOutput;

describe("missing parts (#1130)", () => {
  const started = block("A", "TX", { component: "Tank", stages: [stage("Cutting", 4, [part(1, 6), part(2, 4, 1)]), stage("Welding", 2), stage("Delivery", 0)] });
  const notStarted = block("B", "TX", { component: "Tank", stages: [stage("Cutting", 0, [part(1, 0)]), stage("Welding", 0)] });
  const lv = block("C", "LV", { component: "ENCLOSURE", stages: [stage("Cutting", 6), stage("Welding", 1)] });

  it("lists started, unfinished MOs only, stages with units left up to the finish step, parts with pieces left", () => {
    const got = missingPartsOf(run([{ key: "A", tab: "TX", done: 2 }, { key: "B", tab: "TX", done: 0 }, { key: "C", tab: "LV", done: 1 }]), [started, notStarted, lv], () => "Welding");
    expect(got.map((o) => o.mo)).toEqual(["A", "C"]);
    expect(got[0].components[0]).toMatchObject({ component: "Tank", waitsAt: "Cutting" });
    expect(got[0].components[0].stages.map((s) => [s.stage, s.left, s.parts.map((p) => p.no)])).toEqual([["Cutting", 2, [2]], ["Welding", 4, []]]);
    expect(got[1].components[0].stages.map((s) => s.stage)).toEqual(["Welding"]);
  });
  it("leaves out an order made in full and a TX order its plan marks Finished", () => {
    expect(missingPartsOf(run([{ key: "A", tab: "TX", done: 6 }]), [started])).toEqual([]);
    expect(missingPartsOf(run([{ key: "A", tab: "TX", done: 2, planStatus: "Finished" }]), [started])).toEqual([]);
  });
  it("never lists Delivery when no finish step is known", () => {
    const got = missingPartsOf(run([{ key: "A", tab: "TX", done: 2 }]), [started]);
    expect(got[0].components[0].stages.map((s) => s.stage)).toEqual(["Cutting", "Welding"]);
  });
});

describe("an order that waits only for its core frame's blasting (ADR 0135)", () => {
  const core = block("A", "TX", { component: "Core", stages: [stage("Cutting", 6), stage("Welding", 6), stage("Painting", 1), stage("Delivery", 1)] });
  const out = run([{ key: "A", tab: "TX", done: 4 }]);
  Object.assign(out.result, { plans: { TX: [{ orderKey: "A", qty: 6, status: "In Progress", parts: [{ part: "Core", stages: [{ stage: "Painting", mark: null }] }], shotBlast: { Core: 4 } }] } });
  const routing = routingOf(DEFAULT_ROUTING.map((s) => (s.line === "TX" && s.component === "Core" && s.stage === "Shot Blasting" ? { ...s, closesFrom: "2026-12-23" } : s)));
  const finish = (line: string, c: string) => routing.finishOf(line, c);

  it("names the blasting and its units left, from the day marked", () => {
    const parts = withShotWait(out, [core], routing, "2026-12-23");
    expect(missingPartsOf(out, parts, finish)[0].components).toMatchObject([{ component: "Core", waitsAt: "Shot Blasting", stages: [{ stage: "Shot Blasting", done: 4, left: 2 }] }]);
    expect(kitBlocker(parts[0], 4, 6, finish)).toMatchObject({ component: "Core", stage: "Shot Blasting", wholeOrder: 2, releases: 2 });
  });
  it("changes nothing on a day before it", () => {
    expect(withShotWait(out, [core], routing, "2026-12-22")).toEqual([core]);
  });
});

describe("on the recorded inputs", () => {
  const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
  const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
  const got = missingPartsOf(out, orderPartsOf(out));
  it("lists MOs of all three lines, each with a stage left", () => {
    for (const l of ["TR", "LV", "MB"] as const) expect(got.some((o) => o.line === l)).toBe(true);
    for (const o of got) expect(o.components.every((c) => c.stages.length > 0 && c.stages.every((s) => s.left > 0 && s.stage !== "Delivery"))).toBe(true);
  });
});
