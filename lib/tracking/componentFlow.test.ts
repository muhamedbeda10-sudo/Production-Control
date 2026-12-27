import { describe, expect, it } from "vitest";
import { serialOf } from "@/lib/domain/dates";
import { PACE_DAYS, accuracySummaryOf, bottlenecksOf, componentFinishesOf, corePace, finishRowsOf, finishedOf, forecastChecksOf, lateComponentsMarkdown, lateComponentsOf, pacesOf, planEnds, routesOf, spentDay, workdayAfter, type FlowFact, type FlowRules } from "./componentFlow";

const D = (iso: string) => serialOf(iso)!;
// Friday off (the plant's mask)
const isOff = (d: number) => new Date(Date.UTC(1899, 11, 30) + d * 86_400_000).getUTCDay() === 5;
const rules: FlowRules = { finishOf: (_l, c) => (c === "Core" ? "Welding" : c === "Mono Frame" ? "" : "Painting"), isOff };
const STAGES = ["Cutting", "Welding", "Painting", "Delivery"];
/** A component of an MO on a day: done per stage (Cutting, Welding, Painting, Delivery) and made that day. */
function fact(day: string, orderKey: string, component: string, done: number[], made: number[] = [], plan = 10, line: FlowFact["line"] = "TR"): FlowFact[] {
  return done.map((d, i) => ({ day: D(day), line, orderKey, mo: `MO-${orderKey}`, status: "In Progress", planned: plan, component, stage: STAGES[i], plan, done: d, made: made[i] ?? 0 }));
}
const order = (rank: number) => ({ rank, open: true });

describe("ADR 0125: a component's route", () => {
  it("stops at the finish step: Delivery (never recorded on LV / MB) is not part of it", () => {
    const [r] = routesOf(fact("2026-12-14", "a", "BODY", [10, 10, 10, 0], [], 10, "MB"), rules);
    expect(r.stages.map((s) => s.stage)).toEqual(["Cutting", "Welding", "Painting"]);
    expect(r.done).toBe(true);
  });
  it("the core finishes at welding; a component not made here is left out", () => {
    expect(routesOf(fact("2026-12-14", "a", "Core", [10, 10, 0, 0]), rules)[0].done).toBe(true);
    expect(routesOf(fact("2026-12-14", "a", "Mono Frame", [0, 0, 0, 0]), rules)).toEqual([]);
  });
});

describe("the pace", () => {
  it("is what the stage made over the line's recorded days, a day the stage made nothing counting 0", () => {
    const h = [...fact("2026-12-13", "a", "Tank", [4, 2, 0, 0], [4, 2]), ...fact("2026-12-14", "a", "Tank", [4, 4, 1, 0], [0, 2, 1])];
    const p = pacesOf(h, D("2026-12-14"));
    expect(p.get("TR\u0000tank\u0000cutting")).toEqual({ perDay: 2, days: 2, byTarget: false });
    expect(p.get("TR\u0000tank\u0000welding")!.perDay).toBe(2);
    expect(p.get("TR\u0000tank\u0000painting")!.perDay).toBe(0.5);
  });
  it("counts the day a component finishes every stage (one fact '' that day) from the day before", () => {
    const h = [...fact("2026-12-13", "a", "Tank", [10, 9, 8, 0], [1, 1, 1]), { ...fact("2026-12-14", "a", "Tank", [10])[0], stage: "", done: 10, made: 0 }];
    const p = pacesOf(h, D("2026-12-14"));
    expect(p.get("TR\u0000tank\u0000painting")!.perDay).toBe(1.5); // 1 + 2 over two days
    expect(p.get("TR\u0000tank\u0000delivery")!.perDay).toBe(5); // 10 supplied the day it finished
  });
  it("counts a finishing day once when the facts keep its own rows beside the '' one (#1141, #1334)", () => {
    const done = { ...fact("2026-12-14", "a", "Tank", [10])[0], stage: "", done: 10, made: 0 }, own = { ...fact("2026-12-14", "a", "Tank", [0, 0, 10], [0, 0, 2])[2] };
    const p = pacesOf([...fact("2026-12-13", "a", "Tank", [10, 9, 8, 0], [1, 1, 1]), done, own], D("2026-12-14"));
    expect(p.get("TR\u0000tank\u0000painting")!.perDay).toBe(1.5); // 1 + 2, not 1 + 2 + 2
  });
  it("ADR 0144: the core frame's shot blast is paced by its own papers, over the line's recorded days", () => {
    const h = [...fact("2026-12-13", "a", "Core", [4, 4, 0, 0], [4, 4]), ...fact("2026-12-14", "a", "Core", [6, 6, 0, 0], [2, 2])];
    expect(corePace(h, D("2026-12-14"), [{ day: D("2026-12-13"), qty: 3 }, { day: D("2026-12-14"), qty: 5 }, { day: D("2026-12-15"), qty: 90 }])).toBe(4);
    expect(corePace(h, D("2026-12-14"), [])).toBeNull();
  });
  it(`reads only the line's last ${PACE_DAYS} recorded days`, () => {
    const h: FlowFact[] = [];
    for (let i = 0; i < PACE_DAYS + 2; i++) h.push(...fact(`2026-12-${String(i + 1).padStart(2, "0")}`, "a", "Tank", [i, 0, 0, 0], [i < 2 ? 100 : 1]));
    expect(pacesOf(h, D("2026-12-12")).get("TR\u0000tank\u0000cutting")).toEqual({ perDay: 1, days: PACE_DAYS, byTarget: false });
  });
});

describe("the bottleneck", () => {
  const day = "2026-12-14";
  const h = [
    ...fact("2026-12-13", "a", "Tank", [8, 6, 2, 0], [2, 2, 1]),
    ...fact(day, "a", "Tank", [10, 6, 2, 0], [2, 0, 0]),
    ...fact(day, "b", "Tank", [5, 5, 0, 0], [0, 0, 0]),
  ];
  const rows = bottlenecksOf(h, D(day), rules, () => true);
  it("counts the units done at the stage before and not at it, over the open MOs", () => {
    expect(rows.find((r) => r.stage === "Welding")).toMatchObject({ from: "Cutting", step: "Cutting → Welding", waiting: 4, mos: 1 });
    expect(rows.find((r) => r.stage === "Painting")).toMatchObject({ from: "Welding", waiting: 9, mos: 2, mosList: "MO-b 5, MO-a 4" });
  });
  it("gives the days to clear at the pace and marks the slowest stage", () => {
    // 2 painted a day on four of the line's five recorded days
    const h4 = [9, 10, 11, 12].flatMap((x, i) => fact(`2026-12-${x}`, "a", "Tank", [20, 18, 2 * (i + 1), 0], [0, 0, 2], 20)), at = bottlenecksOf([...h4, ...fact(day, "a", "Tank", [20, 18, 8, 0], [1], 20)], D(day), rules, () => true);
    expect(at.find((r) => r.stage === "Painting")).toMatchObject({ pace: 1.6, paperDays: 4, ofDays: 5, daysToClear: 6.3, worst: true });
  });
  it("R023: papers on fewer than four days give no days, by the target neither, and are no bottleneck", () => {
    const p = rows.find((r) => r.stage === "Painting")!;
    expect(p.pace).toBe(0.5); // 1 painted over the line's two recorded days
    expect(p).toMatchObject({ paperDays: 1, ofDays: 2, daysToClear: null, worst: false });
    const byTarget = bottlenecksOf(h, D(day), { ...rules, targetOf: () => 3 }, () => true).find((r) => r.stage === "Delivery")!;
    expect(byTarget).toMatchObject({ pace: 3, byTarget: true, paperDays: 0, daysToClear: null });
    expect(p.lastMoved).toBe("2026-12-13");
    expect(p.stalledSince).toBeNull(); // MO b's painting never moved since the facts begin
  });

  it("TR's last step is the MTR: painted, not supplied, also when the component is finished", () => {
    const m = bottlenecksOf(fact(day, "c", "Top Cover", [10, 10, 10, 6], [0, 0, 0, 1]), D(day), rules, () => true);
    expect(m).toEqual([expect.objectContaining({ step: "Painting → MTR", waiting: 4 })]);
  });
});

describe("the component's finish (R035)", () => {
  // five recorded days, Friday 11-12 off; two units welded and two painted a day, all of MO a
  const day = "2026-12-14", days = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12", "2026-12-13"];
  const paced = (component: string) => days.flatMap((d) => fact(d, "z", component, [0, 0, 0, 0], [0, 2, 2]));
  const h = [
    ...paced("Tank"), ...fact(day, "z", "Tank", [100, 100, 100, 0], [0, 2, 2], 100),
    ...fact("2026-12-13", "a", "Tank", [0, 0, 0, 0], [0, 0, 0.001]), ...fact(day, "a", "Tank", [10, 10, 6, 0]),
    ...fact(day, "b", "Tank", [10, 2, 0, 0]),
  ];
  const ranks: Record<string, { rank: number; open: boolean }> = { a: order(9), b: order(1), z: order(0) };
  const at = (more: Partial<FlowRules> = {}, history: readonly FlowFact[] = h, from?: number) => componentFinishesOf(history, D(day), { ...rules, ...more }, (k) => ranks[k] ?? null, undefined, from);
  const of = (k: string, list = at()) => list.find((x) => x.orderKey === k)!;
  it("the order being worked on goes first, though the plan has it last; the next waits for its turn", () => {
    // a: 4 to paint, 2 a day. b: its 10 are painted after a's 4, 14 at 2 a day
    expect(of("a")).toMatchObject({ holdStage: "Painting", queue: 4, pace: 2, workdays: 2, basis: "pace", left: 4, done: 6 });
    expect(of("b")).toMatchObject({ holdStage: "Painting", queue: 14, workdays: 7 });
    expect(of("b").finish).toBe(workdayAfter(D(day), 7, isOff));
    expect(of("a").made!.slice(0, 3).map(Math.round)).toEqual([8, 10, 10]);
  });
  it("counts from the day that is spent, and skips the days off", () => {
    expect(of("a", at({}, h, D("2026-12-16"))).finish).toBe(D("2026-12-19")); // Thursday, then Saturday
    expect(workdayAfter(D("2026-12-17"), 1, isOff)).toBe(D("2026-12-19"));
  });
  it("gives no day where the papers are too few: a stage made on fewer than 4 of the line's days (R023)", () => {
    const few = [...h, ...fact("2026-12-13", "c", "Cable Box", [0, 0, 0, 0], [0, 5]), ...fact(day, "c", "Cable Box", [10, 5, 0, 0])];
    expect(of("c", at({}, few))).toMatchObject({ basis: "few papers", finish: null, made: null, holdStage: "Welding" });
    expect(of("c", at({ targetOf: () => 5 }, few))).toMatchObject({ basis: "target", workdays: 2 });
  });
  it("says no pace when a stage with units left made nothing at all", () => {
    const none = [...h, ...fact(day, "c", "Cable Box", [10, 5, 0, 0])];
    expect(of("c", at({}, none))).toMatchObject({ basis: "no pace", finish: null, holdStage: "Welding" });
  });
  it("a transformer's core frame ends at its shot blast, paced by its own papers", () => {
    const welded: FlowRules["finishOf"] = (_l, c) => (c === "Core" ? "Welding" : "Painting");
    const core = [...h, ...fact(day, "c", "Core", [10, 10, 4, 0])], blasted = [...days, day].map((d) => ({ day: D(d), qty: 3 }));
    expect(of("c", at({ finishOf: welded, blasted }, core))).toMatchObject({ left: 6, workdays: 2, holdStage: "Shot blasting" });
    expect(of("c", at({ finishOf: welded, blasted: blasted.slice(0, 2) }, core))).toMatchObject({ finish: null, basis: "few papers" });
  });
  it("marks a finish after its due day, in working days", () => {
    const rows = finishRowsOf(at(), () => D("2026-12-15"), isOff);
    expect(rows.find((r) => r.mo === "MO-a")).toMatchObject({ lateBy: 1, late: true });
  });
});

describe("the forecast's accuracy", () => {
  it("compares the forecast made 3 working days before with the day it finished", () => {
    const h: FlowFact[] = [];
    // painting 2 a day, 20 to paint: done on Tuesday 15-12 (Friday 11-12 is off)
    const days = ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"];
    days.forEach((d, i) => h.push(...fact(d, "a", "Tank", [20, 20, 2 * (i + 1), 0], [0, 0, 2], 20)));
    const checks = forecastChecksOf(h, D("2026-12-01"), D("2026-12-31"), rules, () => order(1));
    const three = checks.find((c) => c.horizon === 3)!;
    expect(three.finished).toBe("2026-12-15");
    expect(three.madeOn).toBe("2026-12-12"); // Tue 15 less 3 working days (Mon, Sun, Sat)
    expect(three.deviation).toBe(0); // 6 left that day, 2 a day
    const s = accuracySummaryOf(checks).find((x) => x.horizon === 3)!;
    expect(s).toMatchObject({ finished: 1, judged: 1 });
  });
});

describe("R035: whose turn it is", () => {
  // six recorded days, Saturday 5 to Thursday 10 December, a tank a day painted, on the order the day names
  const days = ["05", "06", "07", "08", "09", "10"].map((d) => `2026-12-${d}`), last = days[5];
  const history = (/** The order painted on each day. */ on: string[], more: FlowFact[] = []) => days.flatMap((d, i) => fact(d, on[i], "Tank", [10, 10, 5, 0], [0, 0, 1])).concat(more);
  const finish = (h: FlowFact[]) => new Map(componentFinishesOf(h, D(last), rules, () => order(1)).map((f) => [f.orderKey, f.workdays]));
  it("a paper on the line's last three recorded days puts an order first, one four days back does not", () => {
    const b = fact(last, "b", "Tank", [10, 10, 5, 0]);
    // both have five left at painting; `a` had its last paper three recorded days back (8 Dec), then four (7 Dec)
    const near = finish(history(["x", "x", "x", "a", "x", "x"], [...b, ...fact(last, "a", "Tank", [10, 10, 4, 0])]));
    expect(near.get("a")!).toBeLessThan(near.get("b")!); // it has more left and still goes first
    const far = finish(history(["x", "x", "a", "x", "x", "x"], [...b, ...fact(last, "a", "Tank", [10, 10, 4, 0])]));
    expect(far.get("a")!).toBeGreaterThan(far.get("b")!);
  });
  it("an order begun goes before one not begun, though it has more left", () => {
    const painted = history(["x", "x", "x", "x", "x", "x"]).map((f) => ({ ...f, made: f.stage === "Delivery" ? 0 : 1 }));
    const f = finish([...painted, ...fact(last, "begun", "Tank", [1, 0, 0, 0], [], 10), ...fact(last, "new", "Tank", [0, 0, 0, 0], [], 3)]);
    expect(f.get("begun")!).toBeLessThan(f.get("new")!);
  });
  it("a transformer's bending is written with its cutting and takes no day of its own; another line's does", () => {
    const of = (line: FlowFact["line"]) => days.flatMap((d) => ["Cutting", "Bending", "Painting"].map((stage, i): FlowFact => ({ day: D(d), line, orderKey: "a", mo: "A", status: "In Progress", planned: 4, component: "Tank", stage, plan: 4, done: i < 2 ? 2 : 0, made: 1 })));
    const at = (line: FlowFact["line"]) => componentFinishesOf(of(line), D(last), rules, () => order(1))[0].workdays;
    expect([at("TR"), at("LV")]).toEqual([4, 4]); // what stands ready keeps painting busy: the same day
    const none = (line: FlowFact["line"]) => componentFinishesOf(of(line).map((f) => ({ ...f, done: 0 })), D(last), rules, () => order(1))[0].workdays;
    expect([none("TR"), none("LV")]).toEqual([5, 6]);
  });
  it("counts from yesterday on the newest day with papers, from the day itself on an older one", () => {
    expect([spentDay(100, 100, 102), spentDay(100, 100, 101), spentDay(100, 100, 100), spentDay(98, 100, 105), spentDay(100, 100, null)]).toEqual([101, 100, 100, 98, 100]);
  });
  it("R022: a plan ends on the working day its last unit is made", () => {
    expect(planEnds("2026-12-09", 5, { made: 14, days: 7 }, isOff)).toBe("2026-12-13"); // 2.5 days at 2: the third, over Friday
    expect(planEnds("2026-12-09", 4, { made: 14, days: 7 }, isOff)).toBe("2026-12-12");
    expect([planEnds("2026-12-09", 0, { made: 14, days: 7 }, isOff), planEnds("2026-12-09", 5, null, isOff)]).toEqual([null, null]);
  });
  it("a component is finished only where its order holds it and nothing of it is left", () => {
    const h = [...fact(last, "a", "Core", [10, 10, 0, 0]), ...fact(last, "a", "Tank", [10, 10, 9, 0])];
    expect(finishedOf(h, D(last), rules).map((r) => r.component)).toEqual(["Core"]);
  });
  it("the morning alert says how many components have no day", () => {
    const rows = finishRowsOf(componentFinishesOf(fact(last, "a", "Tank", [2, 0, 0, 0], [1]), D(last), rules, () => order(1)), () => D(last), isOff), l = lateComponentsOf(rows, D(last));
    expect(l.noDay).toEqual({ TR: 1, LV: 0, MB: 0 });
    expect(lateComponentsMarkdown({ ...l, byLine: { ...l.byLine, TR: [{ line: "TR", mo: "A", href: "/", components: [] }] } }, ["TR"])).toContain("too few papers to give a day: TR 1 components");
  });
});
