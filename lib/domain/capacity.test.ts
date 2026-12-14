import { describe, expect, it } from "vitest";
import {
  itemTargets,
  dailyCapacity, labourHoursPerDay, lvItemCode, machineHoursPerDay, parseKva, parseSimInput, routeFor, setupGaps, simulateLoad, whatIfDemands, stepRefusal, machineCapRefusal, readCapNumber, loadTone,
  trOrderDemands, workDays, lvOrderDemand, parseMix, finRateFor, withFinRate, type CapItemIn, type CapMachineIn, type CapModel, type CapStepIn,
} from "./capacity";

const machine = (over: Partial<CapMachineIn>): CapMachineIn => ({
  id: 1, code: "B4-10", name: "Bodor", workCenterId: 1, active: true, units: 1, shiftsPerDay: 2, shiftHours: 8, otHours: 3, availPct: 100, ...over,
});
let sid = 0;
const step = (over: Partial<CapStepIn>): CapStepIn => ({
  id: ++sid, seq: 1, workCenterId: null, machineCodes: "", labourPool: "Cut", kvaFrom: null, fgCode: null, setupMin: 0,
  loadMin: null, runMin: null, finishMin: null, ratePerDay: null, operators: 1, helpers: 0, manMin: null, confidence: "Medium", source: "test", note: null, active: true, ...over,
});
const item = (over: Partial<CapItemIn>): CapItemIn => ({ id: 1, line: "TR", code: "TN", name: "Tank", active: true, targetPerDay: 30, steps: [], ...over });

// Two Bodors (44 h a day), a fin machine (22 h), 100 man-hours of fabrication
// people, 50 of welders.
function model(items: CapItemIn[]): CapModel {
  return {
    centers: [{ id: 1, code: "CUT-CUTTING", name: "Laser & punch cutting", dept: "Cut" }, { id: 2, code: "CUT-FINS", name: "Fin folding", dept: "Cut" }],
    machines: [machine({ id: 1, code: "B4-10" }), machine({ id: 2, code: "B4-09" }), machine({ id: 3, code: "B4-06", name: "Punch" }), machine({ id: 4, code: "B5-02", name: "Fins", workCenterId: 2 })],
    items,
    labour: [
      { pool: "Cut", mhPerDay: 100, measured: null },
      { pool: "Welding", mhPerDay: null, measured: 50 },
    ],
  };
}

describe("hours a day", () => {
  it("a machine: units × shifts × (shift + OT) × availability; none when stopped", () => {
    expect(machineHoursPerDay(machine({}))).toBe(22);
    expect(machineHoursPerDay(machine({ units: 4, availPct: 50 }))).toBe(44);
    expect(machineHoursPerDay(machine({ active: false }))).toBe(0);
  });
  it("labour: set, else measured from the attendance, else none (no head count of a workers list, ADR 0088)", () => {
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: 90, measured: 70 })).toEqual({ hours: 90, basis: "set" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: null, measured: 70 })).toEqual({ hours: 70, basis: "measured" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: null, measured: null })).toEqual({ hours: 0, basis: "none" });
    expect(labourHoursPerDay(undefined)).toEqual({ hours: 0, basis: "none" });
    // a day's own attendance comes first when the capacity is read for that day (#531), nobody present included
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: 90, measured: 70, day: 51 })).toEqual({ hours: 51, basis: "day" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: 90, measured: 70, day: 0 })).toEqual({ hours: 0, basis: "day" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: 90, measured: 70, day: null })).toEqual({ hours: 90, basis: "set" });
  });

  it("the day's attendance squeezes the plan: fewer people, the same mix, a higher load (#531)", () => {
    const m: CapModel = {
      centers: [], machines: [],
      items: [{ id: 1, line: "TR", code: "TN", name: "Tank", active: true, targetPerDay: 10, steps: [step({ labourPool: "Welding", manMin: 480 })] }],
      labour: [{ pool: "Welding", mhPerDay: 100, measured: null }],
    };
    const util = (model: CapModel) => dailyCapacity(model, [{ line: "TR", code: "TN", qty: 10, kva: 500 }]).resources.find((r) => r.key.includes("Welding"))!.util;
    expect(util(m)).toBeCloseTo(0.8);
    expect(util({ ...m, labour: [{ ...m.labour[0], day: 64 }] })).toBeCloseTo(1.25);
    expect(util({ ...m, labour: [{ ...m.labour[0], day: 0 }] })).toBeNull(); // nobody came: no hours to load (shown as "no capacity")
  });
});

describe("parseKva / lvItemCode", () => {
  it("reads a kVA out of the order's text", () => {
    expect(parseKva("1,500 KVA")).toBe(1500);
    expect(parseKva("630kVA")).toBe(630);
    expect(parseKva("-")).toBeNull();
  });
  it("names the LV item by meter-box kind, then product", () => {
    expect(lvItemCode({ mbKind: "D", product: null })).toBe("DMB");
    expect(lvItemCode({ mbKind: "S", product: "SMB 2.1" })).toBe("SMB");
    expect(lvItemCode({ mbKind: null, product: "LSS 1000" })).toBe("USS");
    expect(lvItemCode({ mbKind: null, product: "G panel" })).toBeNull();
  });
});

describe("routeFor", () => {
  const tn = item({
    steps: [
      step({ seq: 1, kvaFrom: 100, runMin: 10 }), step({ seq: 1, kvaFrom: 500, runMin: 20 }), step({ seq: 1, kvaFrom: 1000, runMin: 30 }),
      step({ seq: 2, fgCode: "FG-1", runMin: 5 }), step({ seq: 2, runMin: 7 }),
      step({ seq: 3, fgCode: "FG-2", runMin: 9 }),
    ],
  });
  it("takes the smallest kVA band at or above the order's (above every band: the largest)", () => {
    expect(routeFor(tn, 800, null).steps[0].runMin).toBe(30);
    expect(routeFor(tn, 1000, null).steps[0].runMin).toBe(30);
    expect(routeFor(tn, 400, null).steps[0].runMin).toBe(20);
    expect(routeFor(tn, 50, null).steps[0].runMin).toBe(10);
    expect(routeFor(tn, 2500, null).steps[0].runMin).toBe(30);
  });
  it("an order with no kVA is costed at 500 and says so", () => {
    const r = routeFor(tn, null, null);
    expect(r.steps[0].runMin).toBe(20);
    expect(r.usedDefaultKva).toBe(true);
  });
  it("the FG's own step, else the general one; a step with neither is missing", () => {
    expect(routeFor(tn, 500, "fg-1").steps[1].runMin).toBe(5);
    const r = routeFor(tn, 500, "FG-9");
    expect(r.steps[1].runMin).toBe(7);
    expect(r.missingSeqs).toEqual([3]);
  });
});

describe("dailyCapacity", () => {
  // TN: 60 min on the Bodors (crew 2 → 120 man-min) + fins at 30 a day (44 min of the fin machine, 30 man-min)
  const tn = item({
    steps: [
      step({ seq: 1, workCenterId: 1, machineCodes: "B4-10,B4-09", runMin: 60, operators: 1, helpers: 1 }),
      step({ seq: 2, workCenterId: 2, ratePerDay: 30, manMin: 30 }),
    ],
  });
  const set = item({ id: 2, code: "SET", name: "Set", steps: [step({ seq: 1, labourPool: "Welding", manMin: 120 })] });

  it("loads each resource with the mix, finds the bottleneck and what each item can make", () => {
    const r = dailyCapacity(model([tn, set]), [{ line: "TR", code: "TN", qty: 30 }, { line: "TR", code: "SET", qty: 30 }]);
    const by = (label: string) => r.resources.find((x) => x.label.startsWith(label))!;
    expect(by("Laser").hoursPerDay).toBe(44);
    expect(by("Laser").loadHours).toBe(30);
    expect(by("Fin").loadHours).toBeCloseTo(22, 5);
    expect(by("Fabrication").loadHours).toBe(75); // 30 × (120 + 30) min
    expect(by("Welders").hoursPerDay).toBe(50); // 5 heads × 10 h
    expect(by("Welders").util).toBe(1.2); // 60 h on 50
    expect(r.bottleneck?.label).toBe("Welders (TR)");
    const set1 = r.items.find((i) => i.code === "SET")!;
    expect(set1.expected).toBe(25); // 30 / 1.2
    expect(set1.maxAlone).toBe(25);
    expect(r.items.find((i) => i.code === "TN")!.maxAlone).toBe(30); // the fin machine
    expect(r.complete[0]).toEqual({ line: "TR", maxPerDay: 25, limitedBy: "Welders (TR)" });
  });

  it("an item with no route in the setup is not costed, not its full target", () => {
    const r = dailyCapacity(model([item({ steps: [] })]), [{ line: "TR", code: "TN", qty: 30 }]);
    expect(r.items[0].expected).toBeNull();
  });

  it("one setup a day for each item, and the most alone after it", () => {
    const one = item({ steps: [step({ workCenterId: 1, machineCodes: "B4-10", runMin: 10, setupMin: 10, manMin: 0 })] });
    const r = dailyCapacity(model([one]), [{ line: "TR", code: "TN", qty: 30 }]);
    expect(r.resources[0].loadHours).toBe(5.17); // 300 min + one setup of 10
    expect(r.items[0].maxAlone).toBe(131); // (1320 − 10) / 10
  });

  it("a resource with no capacity is reported, not left out", () => {
    const m = model([item({ steps: [step({ labourPool: "Painting", manMin: 60 })] })]);
    const r = dailyCapacity(m, [{ line: "TR", code: "TN", qty: 10 }]);
    expect(r.noCapacity).toEqual(["Painters (TR)"]);
    expect(r.bottleneck).toBeNull();
  });
});

describe("simulateLoad", () => {
  it("works the orders in their order and says when each is done and what overflows", () => {
    // 22 h of Bodor a day (one machine), 11 h per unit-of-ten
    const tn = item({ steps: [step({ workCenterId: 1, machineCodes: "B4-10", runMin: 66, manMin: 0 })] });
    const r = simulateLoad(model([tn]), [
      { ref: "MO-1", line: "TR", code: "TN", kva: 500, fg: null, qty: 20 }, // 22 h → day 1
      { ref: "MO-2", line: "TR", code: "TN", kva: 500, fg: null, qty: 30 }, // +33 h → 55 h → day 3
      { ref: "MO-3", line: "TR", code: "TN", kva: 500, fg: null, qty: 10 }, // +11 h → 66 h → day 3
      { ref: "MO-4", line: "TR", code: "TN", kva: 500, fg: null, qty: 1 }, // day 4
    ], "2026-12-03", 3, { "MO-2": "2026-12-05", "MO-3": "2026-12-06" }); // Thu, (Fri off), Sat, Sun
    expect(r.days).toEqual(["2026-12-03", "2026-12-05", "2026-12-06"]);
    expect(r.orders.map((o) => [o.ref, o.finishDay, o.finishISO, o.fits])).toEqual([
      ["MO-1", 1, "2026-12-03", true], ["MO-2", 3, "2026-12-06", true], ["MO-3", 3, "2026-12-06", true], ["MO-4", 4, "2026-12-07", false],
    ]);
    expect(r.overflow).toEqual(["MO-4"]);
    expect(r.orders.map((o) => o.state)).toEqual(["onTime", "late", "onTime", "pastHorizon"]);
    expect(r.late).toEqual(["MO-2"]); // promised Sat, done Sun
    expect(r.resources[0].daysNeeded).toBe(3.1);
    expect(r.bottleneck?.util).toBeCloseTo(67.1 / 66, 2);
  });

  it("one setup per order on each step's machines", () => {
    const tn = item({ steps: [step({ workCenterId: 1, machineCodes: "B4-10", kvaFrom: 100, runMin: 0, setupMin: 60, manMin: 0 })] });
    const r = simulateLoad(model([tn]), [{ ref: "MO-1", line: "TR", code: "TN", kva: null, fg: null, qty: 11 }, { ref: "MO-2", line: "TR", code: "TN", kva: 100, fg: null, qty: 3 }], "2026-12-05", 1);
    expect(r.resources[0].loadHours).toBe(2);
    expect(r.warnings[0]).toMatch(/no kVA/);
  });

  it("an order on a resource with no capacity has no finish day", () => {
    const r = simulateLoad(model([item({ steps: [step({ labourPool: "Painting", manMin: 60 })] })]), [{ ref: "MO-1", line: "TR", code: "TN", kva: 500, fg: null, qty: 1 }], "2026-12-05", 6);
    expect(r.orders[0]).toMatchObject({ finishDay: null, fits: false });
  });

  it("an unknown item is a gap, and an order with nothing costed gets no date", () => {
    const r = simulateLoad(model([]), [{ ref: "W1", line: "LV", code: "USS", kva: null, fg: null, qty: 1 }], "2026-12-05", 6, { W1: "2026-12-06" });
    expect(r.gaps).toEqual([{ ref: "W1", item: "LV USS", why: "no such item in the capacity setup" }]);
    expect(r.orders[0]).toMatchObject({ uncosted: true, finishDay: null, finishISO: null, fits: false, late: false });
    expect(r.uncosted).toEqual(["W1"]);
    expect(r.overflow).toEqual([]);
  });

  it("a finish years out is given no date, without walking the calendar to it", () => {
    const m = model([item({ steps: [step({ labourPool: "Cut", manMin: 60 })] })]);
    m.labour[0] = { ...m.labour[0], mhPerDay: 0.01 };
    const t = Date.now();
    const r = simulateLoad(m, [{ ref: "MO-1", line: "TR", code: "TN", kva: 500, fg: null, qty: 100000 }], "2026-12-05", 6, { "MO-1": "2026-12-10" });
    expect(Date.now() - t).toBeLessThan(1000);
    expect(r.orders[0]).toMatchObject({ finishDay: 10_000_000, finishISO: null, fits: false, late: true });
  });
});

describe("workDays", () => {
  it("skips Fridays", () => {
    expect(workDays("2026-12-04", 2)).toEqual(["2026-12-05", "2026-12-06"]);
    expect(workDays("bad", 2)).toEqual([]);
  });
});

describe("trOrderDemands", () => {
  it("each assembly's cutting left, and the set's later stages as the mean left", () => {
    const d = trOrderDemands({
      mo: "MO-1", kva: 500, planQty: 10,
      items: [
        { item: "CF", osp: 0, cut: 10, weld: 4, shp: 2, paint: 0, painted: false },
        { item: "TN", osp: 2, cut: 3, weld: 0, shp: 0, paint: 0, painted: true },
      ],
    });
    expect(d).toEqual([
      { ref: "MO-1", line: "TR", code: "TN", kva: 500, fg: null, qty: 5 },
      { ref: "MO-1", line: "TR", code: "SET", kva: 500, fg: null, qty: 7, qtyByPool: { Welding: 7, ShotBlast: 8, Painting: 8 } },
    ]);
  });
});

describe("setupGaps", () => {
  it("lists Low steps, steps with no time, empty machine groups and pools with no labour", () => {
    const g = setupGaps(model([item({ steps: [
      step({ seq: 1, confidence: "Low", source: "guess", runMin: 1, labourPool: "Welding" }),
      step({ seq: 2 }),
      step({ seq: 3, workCenterId: 1, machineCodes: "NOPE", runMin: 1 }),
      step({ seq: 4, labourPool: "Painting", manMin: 1 }),
    ] })]));
    expect(g.map((x) => x.why)).toEqual([
      "1 step(s) of Low confidence: guess",
      "no time given",
      "no running machine in Laser & punch cutting — NOPE",
      "no man-hours: set them, or record its attendance, or list its workers",
    ]);
  });
});

describe("parseMix", () => {
  it("reads the figures as typed and puts the transformers at the kVA given", () => {
    expect(parseMix([{ line: "TR", code: "TN", qty: "2,5", kva: 500 }, { line: "LV", code: "SMB", qty: "1,200" }], "630 kVA")).toEqual({
      kva: 630, mix: [{ line: "TR", code: "TN", qty: 2.5, kva: 630, fg: null }, { line: "LV", code: "SMB", qty: 1200, kva: null, fg: null }],
    });
    expect(parseMix(null, "")).toEqual({ mix: null, kva: null });
    expect(parseMix([{ line: "TR", code: "TN", qty: "x" }], null)).toMatch(/TN a day/);
  });
  it("takes a whole transformer as its steps, and codes in any case", () => {
    const m = parseMix([{ line: "TR", code: "tx", qty: 30 }, { line: "LV", code: " uss ", qty: 10 }], 630);
    expect(typeof m !== "string" && m.mix?.map((x) => `${x.code}:${x.qty}:${x.kva}`)).toEqual(["CF:30:630", "TC:30:630", "TN:30:630", "CB:30:630", "SET:30:630", "USS:10:null"]);
  });
});

describe("lvOrderDemand", () => {
  it("loads each stage with what it still has to do of the order", () => {
    const d = lvOrderDemand({ mo: "LV-1", mbKind: "S", product: "Meter box", fgCode: null, remaining: 300, state: { required: 300, punch: 300, bend: 100, paint: 0 } });
    expect(d).toMatchObject({ ref: "LV-1", code: "SMB", qty: 300, qtyByPool: { Punching: 0, Bending: 200, PaintingLV: 300 } });
    expect(lvOrderDemand({ mo: "LV-2", mbKind: null, product: "Cable", fgCode: null, remaining: 5, state: { required: 5, punch: 0, bend: 0, paint: 0 } })).toBeNull();
  });
});

describe("parseSimInput / whatIfDemands", () => {
  it("tidies the plan week as the Plan Tracker does", () => {
    expect((parseSimInput({ planWeek: "w2" }, "2026-12-05") as { planWeek: string }).planWeek).toBe("WEEK 2");
    expect((parseSimInput({ planWeek: "-" }, "2026-12-05") as { planWeek: null }).planWeek).toBeNull();
  });
  it("defaults to the three lines, today and a week", () => {
    expect(parseSimInput({}, "2026-12-05")).toEqual({ lines: ["TR", "LV", "MB"], planWeek: null, urgentOnly: false, mos: [], whatIf: [], whatIfFirst: false, startISO: "2026-12-05", days: 6 });
  });
  it("refuses a bad horizon, date or what-if", () => {
    expect(parseSimInput({ days: 0 }, "2026-12-05")).toMatch(/horizon/);
    expect(parseSimInput({ startISO: "x" }, "2026-12-05")).toMatch(/date/);
    expect(parseSimInput({ whatIf: [{ line: "TR", code: "TX", qty: -1 }] }, "2026-12-05")).toMatch(/quantity/);
  });
  it("a what-if transformer is its four assemblies and its set", () => {
    const i = parseSimInput({ lines: [], whatIf: [{ line: "TR", code: "tx", qty: 5, kva: "1000 kVA" }] }, "2026-12-05");
    expect(typeof i).toBe("object");
    const d = whatIfDemands((i as Exclude<typeof i, string>).whatIf);
    expect(d.map((x) => x.code)).toEqual(["CF", "TC", "TN", "CB", "SET"]);
    expect(d[0]).toMatchObject({ ref: "What-if 1", kva: 1000, qty: 5 });
  });
});

describe("setup checks", () => {
  const ok = { seq: 1, workCenterId: 1, machineCodes: "", labourPool: "Cut", kvaFrom: null, fgCode: null, setupMin: 10, loadMin: null, runMin: 5, finishMin: null, ratePerDay: null, operators: 1, helpers: 0, manMin: null, confidence: "Low", source: "Beda" };
  it("a step needs a time, a pool, a source; a rate needs machines", () => {
    expect(stepRefusal(ok)).toBeNull();
    expect(stepRefusal({ ...ok, runMin: null })).toMatch(/time/);
    expect(stepRefusal({ ...ok, labourPool: "X" })).toMatch(/labour/);
    expect(stepRefusal({ ...ok, source: " " })).toMatch(/source/);
    expect(stepRefusal({ ...ok, workCenterId: null, ratePerDay: 30 })).toMatch(/work centre/);
    expect(stepRefusal({ ...ok, kvaFrom: 500, fgCode: "FG" })).toMatch(/not both/);
    expect(stepRefusal({ ...ok, runMin: NaN })).toMatch(/numbers/);
  });
  it("a machine's day holds in 24 hours", () => {
    expect(machineCapRefusal({ units: 1, shiftsPerDay: 2, shiftHours: 8, otHours: 3, availPct: 100 })).toBeNull();
    expect(machineCapRefusal({ units: 1, shiftsPerDay: 3, shiftHours: 8, otHours: 3, availPct: 100 })).toMatch(/24/);
    expect(machineCapRefusal({ units: 1, shiftsPerDay: 2, shiftHours: 8, otHours: 3, availPct: 120 })).toMatch(/Availability/);
  });
  it("reads numbers off a form", () => {
    expect(readCapNumber("", 0, 10)).toBeNull();
    expect(readCapNumber("2,5", 0, 10)).toBe(2.5);
    expect(readCapNumber("1,200", 0, 5000)).toBe(1200);
    expect(readCapNumber("1,200.5", 0, 5000)).toBe(1200.5);
    expect(readCapNumber("11", 0, 10)).toBeNaN();
  });
  it("tones a load", () => {
    expect([loadTone(1.2), loadTone(0.9), loadTone(0.5), loadTone(null)]).toEqual(["over", "tight", "ok", "none"]);
  });
});

describe("fin rates (ADR 0043 step 5: the planning library's, one figure with the planner)", () => {
  const rates = [{ kvaMin: 0, kvaMaxExcl: 500, unitsPerDay: 37 }, { kvaMin: 500, kvaMaxExcl: 1000, unitsPerDay: 30 }, { kvaMin: 1000, kvaMaxExcl: null, unitsPerDay: 25 }];
  const withFin = (items: CapItemIn[]): CapModel => ({ ...model(items), fin: { rates, machines: ["B5-02"] } });

  it("finRateFor picks the band that holds the kVA (bottom in, top out)", () => {
    expect([100, 499, 500, 630, 999, 1000, 4000].map((k) => finRateFor(rates, k))).toEqual([37, 37, 30, 30, 30, 25, 25]);
    expect(finRateFor([{ kvaMin: 100, kvaMaxExcl: 200, unitsPerDay: 9 }], 50)).toBeNull();
  });

  it("a step on the fin machine takes the order's fin rate; other steps and rate-less steps stay", () => {
    const m = withFin([]);
    const fin = step({ workCenterId: 2, machineCodes: "B5-02", ratePerDay: 25 });
    expect(withFinRate(m, fin, 630).ratePerDay).toBe(30);
    expect(withFinRate(m, step({ workCenterId: 2, ratePerDay: 25 }), 630).ratePerDay).toBe(30); // whole center = the fin machine
    const bodor = step({ workCenterId: 1, machineCodes: "B4-10", ratePerDay: 25 });
    expect(withFinRate(m, bodor, 630)).toBe(bodor);
    const timed = step({ workCenterId: 2, machineCodes: "B5-02", runMin: 10 });
    expect(withFinRate(m, timed, 630)).toBe(timed);
    expect(withFinRate(model([]), fin, 630)).toBe(fin); // no library rates: as set on the step
    const mixed: CapModel = { ...m, machines: [...m.machines, machine({ id: 5, code: "B5-03", workCenterId: 2 })] };
    expect(withFinRate(mixed, step({ workCenterId: 2, ratePerDay: 25 }), 630).ratePerDay).toBe(25); // a centre shared with another machine
    expect(withFinRate(m, step({ workCenterId: 2, machineCodes: "B5-02", ratePerDay: 0, runMin: 12 }), 630).ratePerDay).toBe(0); // no rate given
  });

  it("the load of a 630 kVA order is costed at 30 fin sets a day, not its band's 25", () => {
    const tn = item({ steps: [step({ workCenterId: 2, machineCodes: "B5-02", labourPool: "Cut", ratePerDay: 25, manMin: 0 })] });
    const demand = [{ ref: "MO-1", line: "TR" as const, code: "TN", kva: 630, fg: null, qty: 30 }];
    const fin = (m: CapModel) => simulateLoad(m, demand, "2026-12-05", 3).resources.find((r) => r.key.includes("2"))?.loadHours;
    expect(fin(withFin([tn]))).toBe(22); // 30 / 30 a day = one 22 h day
    expect(fin(model([tn]))).toBe(26.4);
  });
});

describe("itemTargets (ADR 0088: one line target)", () => {
  it("gives each item its line's management target: TR assemblies the TX target, MB shared by its active items, none 0", () => {
    const items = [
      { id: 1, line: "TR", code: "TN", active: true }, { id: 2, line: "TR", code: "CF", active: true },
      { id: 3, line: "LV", code: "USS", active: true }, { id: 4, line: "LV", code: "DMB", active: true },
      { id: 5, line: "LV", code: "SMB", active: true }, { id: 6, line: "LV", code: "FP", active: true }, { id: 7, line: "LV", code: "PSS", active: false },
    ];
    const t = itemTargets(items, { TX: 40, USS: 3, PSS: 1, MB: 300 });
    expect(Object.fromEntries(t)).toEqual({ 1: 40, 2: 40, 3: 3, 4: 150, 5: 150, 6: 0, 7: 0 });
    expect(itemTargets(items, {}).get(1)).toBe(0);
  });
});

it("uses the full daily demand when a tank occurs separately and inside a set", () => {
  const result = dailyCapacity(model([item({ steps: [step({ manMin: 60 })] })]), [
    { line: "TR", code: "TN", qty: 50 }, { line: "TR", code: "TN", qty: 75 },
  ]);
  expect(result.items[0]).toMatchObject({ target: 125, expected: 100 });
});

it("rejects misleading simulation filters and quantities instead of broadening or truncating the load", () => {
  for (const planWeek of ["54", "bad", "W49-50"]) expect(parseSimInput({ planWeek }, "2026-12-13")).toMatch(/weekly plan/);
  expect(parseMix(null, "-630")).toMatch(/positive/);
  expect(parseSimInput({ whatIf: Array(51).fill({ line: "LV", code: "USS", qty: 1 }) }, "2026-12-13")).toMatch(/50/);
  expect(parseSimInput({ whatIf: [{ line: "TR", code: "TN", qty: "1,200", kva: "630 kVA" }] }, "2026-12-13")).toMatchObject({ whatIf: [{ qty: 1200, kva: 630 }] });
});

describe("resource load in minutes (brief part 14)", () => {
  it("600 required on 480 available reads 125 % and 120 minutes short; no availability = no capacity", () => {
    const m: CapModel = { ...model([item({ steps: [step({ labourPool: "Welding", manMin: 60 })] })]), labour: [{ pool: "Welding", mhPerDay: 8, measured: null }] };
    const r = dailyCapacity(m, [{ line: "TR", code: "TN", qty: 10, kva: 500 }]).resources.find((x) => x.key.includes("Welding"))!;
    expect(r).toMatchObject({ requiredMin: 600, availableMin: 480, deficitMin: 120, util: 1.25 });
    const none = dailyCapacity({ ...m, labour: [{ pool: "Welding", mhPerDay: 0, measured: null }] }, [{ line: "TR", code: "TN", qty: 10, kva: 500 }]).resources.find((x) => x.key.includes("Welding"))!;
    expect(none.util).toBeNull();
    expect(none.deficitMin).toBe(600);
  });
});
