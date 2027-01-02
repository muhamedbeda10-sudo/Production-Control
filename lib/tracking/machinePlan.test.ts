import { describe, expect, it } from "vitest";
import { isRough, workKey, type ApprovedJob, type Placed, type Resource, type Speed, type Work } from "@/lib/domain/machinePlan";
import { approvedKey, byProposal, dayJobs, machinePlanOf, makersOf, outcomeOf, routeMachines, speedsOf, stillOf, type MadeRow, type PlanInput } from "./machinePlan";

// Orders, models and quantities are made up.
const DAYS = ["2027-01-03", "2027-01-04", "2027-01-05"];
const machine = (key: string, more: Partial<Resource> = {}): Resource => ({ key, kind: "machine", centre: "Cutting", line: null, stage: "", crew: { day: null, night: null }, stopped: null, ...more });
const work = (mo: string, left: number, more: Partial<Work> = {}): Work => {
  const w = { line: "TR" as const, mo, month: "January 2027", component: "Tank", stage: "Cutting", ...more };
  return { bom: `B-${mo}`, unit: "pcs", parts: [{ key: "", name: "", left }], units: 1, coming: 0, daysLate: null, due: null, urgent: false, begun: false, rank: 1, ...w, key: workKey(w) };
};
const at = (perDay: number): Speed => ({ perDay, days: 10, byTarget: false });
const plan = (works: Work[], more: Partial<PlanInput> & { speed?: Record<string, number> } = {}) => {
  const resources = more.resources ?? [machine("L1")], names = resources.map((r) => r.key), speed = more.speed ?? Object.fromEntries(names.map((n) => [n, 100]));
  return machinePlanOf({ days: DAYS, resources, works, mayOf: () => names, routeOf: () => names, speedOf: (r) => (speed[r.key] ? at(speed[r.key]) : null), speeds: () => ({ pcs: null, units: null }), placed: new Map(), approved: new Map(), ...more });
};
const days = (p: ReturnType<typeof plan>, r = 0) => p.resources[r].jobs.map((j) => [j.mo, ...j.days, j.later]);
const made = (day: string, m: string, amount: number, more: Partial<MadeRow> = {}): MadeRow => ({ day, machine: m, unit: "pcs", line: "TR", component: "Tank", part: "1", amount, ...more });

describe("ADR 0153: how fast a machine goes (R043)", () => {
  it("is the middle one of its last ten worked days, both shifts together", () => {
    const rows = [90, 100, 110, 400, 95].flatMap((n, i) => [made(`2027-01-0${i + 1}`, "L1", n - 10), made(`2027-01-0${i + 1}`, "L1 (big)", 10)]);
    expect(speedsOf(rows)("L1")).toEqual({ pcs: { perDay: 100, days: 5, byTarget: false }, units: null });
  });
  it("counts units by line, so that one line's never stand in for another's", () => {
    const of = speedsOf([made("2027-01-01", "L1", 40, { unit: "units", line: "LV" }), made("2027-01-02", "L1", 50, { unit: "units", line: "LV" })]);
    expect([of("L1", "LV").units?.perDay, of("L1", "TR").units, of("L1").units?.perDay]).toEqual([45, null, 45]);
  });
  it("is rough under five days, a target's where one is set, and not known with neither", () => {
    const rows = [made("2027-01-01", "L1", 80)];
    expect(isRough(speedsOf(rows)("L1").pcs)).toBe(true);
    expect(speedsOf(rows, () => 120)("L1").pcs).toEqual({ perDay: 120, days: 1, byTarget: true });
    expect(speedsOf(rows)("L2")).toEqual({ pcs: null, units: null });
  });
  it("keeps pieces and whole units apart", () => {
    const rows = [made("2027-01-01", "P3", 160), made("2027-01-02", "P3", 4, { unit: "units", line: "LV" })];
    expect([speedsOf(rows)("P3").pcs?.perDay, speedsOf(rows)("P3").units?.perDay]).toEqual([160, 4]);
  });
});

describe("ADR 0153: which machine takes it (R044)", () => {
  it("is one of its route that did make the part; a part none made goes to any of them", () => {
    const may = makersOf([made("2027-01-01", "L1", 60), made("2027-01-01", "L2", 40), made("2027-01-01", "Saw", 2)]);
    expect(may({ line: "TR", component: "Tank", part: "1" }, ["L1", "L2", "Saw", "Tube"])).toEqual(["L1", "L2"]);
    expect(may({ line: "TR", component: "Core", part: "9" }, ["L1", "Saw"])).toEqual(["L1", "Saw"]);
  });
  it("reads a route's words as the papers write a machine", () => {
    expect(routeMachines(["Laser 1", "B4-10"], ["Laser 1 (B4-09)", "Laser 2 (B4-10)", "Saw"])).toEqual(["Laser 1 (B4-09)", "Laser 2 (B4-10)"]);
  });
  it("goes, where nobody made the part yet, to who made its component", () => {
    const may = makersOf([made("2027-01-01", "L1", 60), made("2027-01-01", "L2", 40)]), route = ["L1", "L2", "Saw"];
    expect(may({ line: "TR", component: "Tank", part: "9" }, route)).toEqual(["L1", "L2"]);
    expect(may({ line: "TR", component: "Core", part: "9" }, route)).toEqual(route);
  });
  it("goes to the machine that has it finished first", () => {
    const p = plan([work("A", 300, { rank: 1 }), work("B", 100, { rank: 2 }), work("C", 50, { rank: 3 })], { resources: [machine("L1"), machine("L2")], speed: { L1: 100, L2: 50 } });
    expect(p.resources.map((r) => r.jobs.map((j) => j.mo))).toEqual([["A"], ["B", "C"]]);
  });
  it("gives nothing to a machine that stands still while another can take it", () => {
    const p = plan([work("A", 100)], { resources: [machine("L1", { stopped: "2027-01-02" }), machine("L2")] });
    expect(p.resources.map((r) => r.jobs.length)).toEqual([0, 1]);
    const alone = plan([work("A", 100)], { resources: [machine("L1", { stopped: "2027-01-02" })] });
    expect(alone.resources[0].jobs[0]).toMatchObject({ days: [0, 0, 0], later: 100, noSpeed: true });
    expect(alone.resources[0].daysToClear).toBeNull();
  });
  it("gives a stopped machine's work to the rest of its route, though no other made it lately (R044)", () => {
    const makers = makersOf([made("2027-01-01", "L1", 95), made("2027-01-01", "L2", 5)]), route = ["L1", "L2", "Fast"], a = work("A", 100, { parts: [{ key: "1", name: "Wall", left: 100 }] });
    const on = (stopped: string | null, placed = new Map<string, Placed[]>()) => plan([a], { resources: [machine("L1", { stopped }), machine("L2"), machine("Fast")], speed: { L1: 100, L2: 50, Fast: 900 }, routeOf: () => route, mayOf: (_, x, among) => makers({ line: "TR", component: "Tank", part: x.key }, among ?? route), placed }).resources.map((r) => r.jobs.length);
    expect(on(null)).toEqual([1, 0, 0]);
    expect(on("2027-01-02")).toEqual([0, 1, 0]);
    expect(on("2027-01-02", new Map([["L1", [{ work: a.key, parts: "" }]]]))).toEqual([0, 1, 0]);
  });
  it("keeps a component together where its parts may go to one machine", () => {
    const w = work("A", 0, { parts: [{ key: "1", name: "Wall", left: 50 }, { key: "2", name: "Lug", left: 30 }] });
    const p = plan([work("Z", 10, { urgent: true }), w], { resources: [machine("L1"), machine("L2")], mayOf: (_, x) => (x.key === "1" ? ["L1"] : ["L1", "L2"]) });
    expect(p.resources.map((r) => r.jobs.filter((j) => j.mo === "A").map((j) => j.amount))).toEqual([[80], []]);
  });
  it("says so where no machine in use is on the route", () => {
    expect(plan([work("A", 100)], { mayOf: () => [], routeOf: () => [] }).nowhere.map((x) => x.work.mo)).toEqual(["A"]);
  });
  it("splits a component whose parts go to different machines", () => {
    const w = work("A", 0, { parts: [{ key: "1", name: "Wall", left: 50 }, { key: "6", name: "Angle", left: 30 }] });
    const p = plan([w], { resources: [machine("L1"), machine("Tube")], mayOf: (_, x) => (x.key === "6" ? ["Tube"] : ["L1"]) });
    expect(p.resources.map((r) => r.jobs.map((j) => [j.parts, j.amount, j.partNames]))).toEqual([[["1", 50, "Wall 50"]], [["6", 30, "Angle 30"]]]);
  });
});

describe("ADR 0153: the turn (R045)", () => {
  it("is urgent, then the latest, then the nearest due day, then what has begun, then the plan", () => {
    const list = [work("plan", 1, { rank: 1 }), work("begun", 1, { begun: true, rank: 9 }), work("due", 1, { due: "2027-01-05" }), work("late3", 1, { daysLate: 3 }), work("late9", 1, { daysLate: 9 }), work("urgent", 1, { urgent: true, rank: 9 })];
    expect([...list].sort(byProposal).map((w) => w.mo)).toEqual(["urgent", "late9", "late3", "due", "begun", "plan"]);
  });
  it("is what a person put it to, whatever is later; what came since stands after it", () => {
    const a = work("A", 50), b = work("B", 50, { daysLate: 30 }), placed = new Map<string, Placed[]>([["L1", [{ work: a.key, parts: "" }]]]);
    const p = plan([a, b], { placed });
    expect(p.resources[0].jobs.map((j) => [j.mo, j.byHand])).toEqual([["A", true], ["B", false]]);
    expect(p.resources[0].byHand).toBe(1);
  });
  it("forgets a placed job that is finished, or whose machine left its route", () => {
    const a = work("A", 50), placed = new Map<string, Placed[]>([["L1", [{ work: "TR|GONE|January 2027|Tank|Cutting", parts: "" }, { work: a.key, parts: "" }]]]);
    expect(plan([a], { placed }).resources[0].jobs).toHaveLength(1);
    const off = plan([a], { placed, resources: [machine("L1"), machine("L2")], routeOf: () => ["L2"], mayOf: () => ["L2"] });
    expect(off.resources.map((r) => r.jobs.length)).toEqual([0, 1]);
  });
});

describe("ADR 0153: the days", () => {
  it("runs the queue at the machine's speed, the next job in the same day", () => {
    const p = plan([work("A", 130, { rank: 1 }), work("B", 100, { rank: 2 })]);
    expect(days(p)).toEqual([["A", 100, 30, 0, 0], ["B", 0, 70, 30, 0]]);
    expect(p.resources[0].load.map((x) => Math.round(x * 100))).toEqual([100, 100, 30]);
    expect(p.resources[0].daysToClear).toBeCloseTo(2.3);
  });
  it("adds up to what is left, whole pieces, whatever the speed", () => {
    const p = plan([work("A", 7, { rank: 1 }), work("B", 11, { rank: 2 }), work("C", 50, { rank: 3 })], { speed: { L1: 8.5 } });
    for (const j of p.resources[0].jobs) { expect(j.days.reduce((a, b) => a + b, 0) + j.later).toBe(j.amount); expect(j.days.every(Number.isInteger)).toBe(true); }
  });
  it("says no days of work where nothing says how long it takes", () => {
    const first = { approved: new Map([[approvedKey("L1", DAYS[0]), [{ ...dayJobs(plan([work("X", 10)]), DAYS[0])[0].jobs[0] }]]]) };
    expect(plan([work("A", 50)], { resources: [machine("L1", { stopped: "2027-01-02" })], ...first }).resources[0].daysToClear).toBeNull();
    expect(plan([work("A", 50)], { speed: {}, ...first }).resources[0]).toMatchObject({ daysToClear: null, noDays: 1 });
  });
  it("calls a station's day full when every component whose pace is known is", () => {
    const station = machine("Painting MB", { kind: "station", stage: "Painting", line: "MB" }), part = (component: string) => work("A", 30, { unit: "units", component, stage: "Painting" });
    expect(plan([part("BODY"), part("BOTT")], { resources: [station], speedOf: (_, w) => (w.component === "BODY" ? at(10) : null) }).resources[0].load).toEqual([1, 1, 1]);
  });
  it("a station runs its components side by side, each at its own pace", () => {
    const station = machine("Welding TR", { kind: "station", stage: "Welding", line: "TR" });
    const p = plan([work("A", 30, { unit: "units", component: "Tank", stage: "Welding" }), work("A", 10, { unit: "units", component: "Top Cover", stage: "Welding" })], { resources: [station], speedOf: (_, w) => at(w.component === "Tank" ? 20 : 10) });
    expect(days(p)).toEqual([["A", 20, 10, 0, 0], ["A", 10, 0, 0, 0]]);
  });
});

describe("ADR 0153: an approved day (R046)", () => {
  const a = work("A", 130, { rank: 1 }), b = work("B", 100, { rank: 2, daysLate: 40 });
  const kept = (w: Work, amount: number): ApprovedJob => ({ work: w.key, line: "TR", mo: w.mo, bom: w.bom, component: w.component, stage: w.stage, parts: "", partNames: "", amount, unit: "pcs" });
  it("stays as it was approved when a later order comes, and the days after it go around it", () => {
    const p = plan([a, b], { approved: new Map([[approvedKey("L1", DAYS[0]), [kept(a, 100)]]]) });
    expect(days(p)).toEqual([["A", 100, 30, 0, 0], ["B", 0, 70, 30, 0]]);
    expect(p.resources[0].jobs[0].fixed).toEqual([true, false, false]);
  });
  it("can give what is left of a job to another machine, the approved part staying", () => {
    const p = plan([a], { resources: [machine("L1"), machine("L2")], approved: new Map([[approvedKey("L1", DAYS[0]), [kept(a, 100)]]]), placed: new Map([["L2", [{ work: a.key, parts: "" }]]]) });
    expect([days(p, 0), days(p, 1)]).toEqual([[["A", 100, 0, 0, 0]], [["A", 0, 30, 0, 0]]]);
  });
  it("adds up when one part's days are approved on two machines, whichever stands first", () => {
    const w = work("A", 0, { parts: [{ key: "1", name: "Wall", left: 150 }, { key: "2", name: "Lug", left: 230 }] });
    for (const names of [["L1", "L2"], ["L2", "L1"]]) {
      const resources = names.map((n) => machine(n)), on = (m: string) => new Map<string, Placed[]>([[m, [{ work: w.key, parts: "" }]]]), total = (p: ReturnType<typeof plan>) => p.resources.flatMap((r) => r.jobs).reduce((n, j) => n + j.amount, 0);
      const one = dayJobs(plan([w], { resources, placed: on("L1") }), DAYS[0]).find((r) => r.resource === "L1")!.jobs, first = new Map([[approvedKey("L1", DAYS[0]), one]]), moved = plan([w], { resources, placed: on("L2"), approved: first });
      const two = dayJobs(moved, DAYS[1]).find((r) => r.resource === "L2")!.jobs, both = plan([w], { resources, placed: on("L2"), approved: new Map([...first, [approvedKey("L2", DAYS[1]), two]]) });
      expect([total(moved), total(both)]).toEqual([380, 380]);
    }
  });
  it("finishes what is left of an approved job before a later order", () => {
    const late = work("N", 100, { daysLate: 90 }), h = work("H", 300);
    expect(days(plan([h, late], { approved: new Map([[approvedKey("L1", DAYS[0]), [kept(h, 100)]]]) }))).toEqual([["H", 100, 100, 100, 0], ["N", 0, 0, 0, 100]]);
    expect(days(plan([h, late], { placed: new Map([["L1", [{ work: late.key, parts: "" }]]]), approved: new Map([[approvedKey("L1", DAYS[0]), [kept(h, 100)]]]) }))).toEqual([["H", 100, 0, 100, 100], ["N", 0, 100, 0, 0]]);
  });
  it("holds no more and no less than a half-read day still owes, whichever parts its papers showed first", () => {
    // approved: 60 walls and 40 lugs; the day's paper has 30 walls and 40 lugs, the night's is out
    const w = work("A", 0, { parts: [{ key: "1", name: "Wall", left: 30 }, { key: "2", name: "Lug", left: 0 }] });
    expect(plan([w], { awaited: [stillOf({ ...kept(a, 100), each: [["1", 60], ["2", 40]] }, 70)] }).resources[0].jobs).toEqual([]);
  });
  it("shows what was approved on a machine that left the list, and plans it on no other", () => {
    const p = plan([a], { resources: [machine("L2"), machine("L1", { gone: true })], mayOf: () => ["L2"], routeOf: () => ["L2"], approved: new Map([[approvedKey("L1", DAYS[0]), [kept(a, 130)]]]) });
    expect(p.resources.map((r) => r.jobs.map((j) => [j.mo, ...j.days]))).toEqual([[], [["A", 130, 0, 0]]]);
  });
  it("holds for a machine that was given nothing on it too", () => {
    const p = plan([a, b], { resources: [machine("L1"), machine("L2")], approved: new Map([[approvedKey("L1", DAYS[0]), [kept(a, 100)]]]) });
    expect(p.resources.flatMap((r) => r.jobs.filter((j) => j.mo !== a.mo).map((j) => j.days[0]))).toEqual([0]);
  });
  it("still names the parts of what was approved, and the next day keeps only its own", () => {
    const w = work("A", 0, { parts: [{ key: "1", name: "Wall", left: 100 }, { key: "2", name: "Lug", left: 30 }] }), all = plan([w]), first = dayJobs(all, DAYS[0])[0].jobs;
    expect(first[0]).toMatchObject({ partNames: "Wall 100", parts: "1", amount: 100 });
    const p = plan([w], { approved: new Map([[approvedKey("L1", DAYS[0]), first]]) });
    expect(p.resources[0].jobs[0].partNames).toBe("Wall 100; then Lug 30");
    expect(dayJobs(p, DAYS[1])[0].jobs[0].partNames).toBe("Lug 30");
  });
  it("takes an approved day whose papers are not in as made, so that nothing is given twice", () => {
    expect(days(plan([a], { awaited: [kept(a, 100)] }))).toEqual([["A", 30, 0, 0, 0]]);
    expect(plan([a], { awaited: [kept(a, 130)] }).resources[0].jobs).toEqual([]);
  });
  it("still shows a job that is finished since", () => {
    const p = plan([b], { approved: new Map([[approvedKey("L1", DAYS[0]), [kept(a, 100)]]]) });
    expect(days(p)).toEqual([["A", 100, 0, 0, 0], ["B", 0, 100, 0, 0]]);
  });
  it("keeps what stands on the day, and no job with nothing on it", () => {
    expect(dayJobs(plan([a, b]), DAYS[0]).map((r) => r.jobs.map((j) => [j.mo, j.amount]))).toEqual([[["B", 100]]]);
    expect(dayJobs(plan([a, b]), "2027-02-01")).toEqual([]);
  });
});

describe("ADR 0153: an approved day beside its papers (R047)", () => {
  const job = (mo: string, bom: string, amount: number): ApprovedJob => ({ work: mo, line: "TR", mo, bom, component: "Tank", stage: "Cutting", parts: "", partNames: "", amount, unit: "pcs" });
  it("gives what was made of a BoM to its jobs in their turn, and names the rest", () => {
    const m = (bom: string, amount: number) => ({ resource: "L1", line: "TR", bom, component: "Tank", stage: "Cutting", unit: "pcs" as const, amount, what: `${bom} Tank` });
    const r = outcomeOf([{ resource: "L1", jobs: [job("1", "X", 50), job("2", "X", 50), job("3", "Y", 20)] }], [m("X", 70), m("Z", 15), m("Z", 5)]);
    expect(r.jobs.map((j) => j.made)).toEqual([50, 20, 0]);
    expect(r.beside).toEqual([{ resource: "L1", what: "Z Tank", amount: 20, unit: "pcs" }]);
  });
  it("says more than planned where more was made", () => {
    expect(outcomeOf([{ resource: "L1", jobs: [job("1", "X", 50)] }], [{ resource: "l1", line: "TR", bom: "x", component: "tank", stage: "cutting", unit: "pcs", amount: 80, what: "" }]).jobs[0].made).toBe(80);
  });
});
