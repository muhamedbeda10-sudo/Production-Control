import { describe, expect, it } from "vitest";
import {
  dailyCapacity, labourHoursPerDay, lvItemCode, machineHoursPerDay, parseKva, routeFor, setupGaps, simulateLoad,
  trOrderDemands, workDays, type CapItemIn, type CapMachineIn, type CapModel, type CapStepIn,
} from "./capacity";

const machine = (over: Partial<CapMachineIn>): CapMachineIn => ({
  id: 1, code: "B4-10", name: "Bodor", workCenterId: 1, active: true, units: 1, shiftsPerDay: 2, shiftHours: 8, otHours: 3, availPct: 100, ...over,
});
let sid = 0;
const step = (over: Partial<CapStepIn>): CapStepIn => ({
  id: ++sid, seq: 1, workCenterId: null, machineCodes: "", labourPool: "Cut", kvaFrom: null, fgCode: null, setupMin: 0, batchQty: 1,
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
      { pool: "Cut", mhPerDay: 100, measured: null, headcount: 0, shiftHours: 8 },
      { pool: "Welding", mhPerDay: null, measured: null, headcount: 5, shiftHours: 10 },
    ],
  };
}

describe("hours a day", () => {
  it("a machine: units × shifts × (shift + OT) × availability; none when stopped", () => {
    expect(machineHoursPerDay(machine({}))).toBe(22);
    expect(machineHoursPerDay(machine({ units: 4, availPct: 50 }))).toBe(44);
    expect(machineHoursPerDay(machine({ active: false }))).toBe(0);
  });
  it("labour: set, else measured, else head count × shift", () => {
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: 90, measured: 70, headcount: 3, shiftHours: 8 })).toEqual({ hours: 90, basis: "set" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: null, measured: 70, headcount: 3, shiftHours: 8 })).toEqual({ hours: 70, basis: "measured" });
    expect(labourHoursPerDay({ pool: "Cut", mhPerDay: null, measured: null, headcount: 3, shiftHours: 8 })).toEqual({ hours: 24, basis: "headcount" });
    expect(labourHoursPerDay(undefined)).toEqual({ hours: 0, basis: "none" });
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
  it("takes the kVA band the order falls in (below every band: the lowest)", () => {
    expect(routeFor(tn, 800, null).steps[0].runMin).toBe(20);
    expect(routeFor(tn, 1000, null).steps[0].runMin).toBe(30);
    expect(routeFor(tn, 50, null).steps[0].runMin).toBe(10);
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

  it("setups are a share of a batch a day", () => {
    const one = item({ steps: [step({ workCenterId: 1, machineCodes: "B4-10", runMin: 10, setupMin: 10, batchQty: 10, manMin: 0 })] });
    const r = dailyCapacity(model([one]), [{ line: "TR", code: "TN", qty: 30 }]);
    expect(r.resources[0].loadHours).toBe(5.5); // 300 min + 3 setups × 10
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
    ], "2026-12-03", 3); // Thu, (Fri off), Sat, Sun
    expect(r.days).toEqual(["2026-12-03", "2026-12-05", "2026-12-06"]);
    expect(r.orders.map((o) => [o.ref, o.finishDay, o.finishISO, o.fits])).toEqual([
      ["MO-1", 1, "2026-12-03", true], ["MO-2", 3, "2026-12-06", true], ["MO-3", 3, "2026-12-06", true], ["MO-4", 4, "2026-12-07", false],
    ]);
    expect(r.overflow).toEqual(["MO-4"]);
    expect(r.resources[0].daysNeeded).toBe(3.1);
    expect(r.bottleneck?.util).toBeCloseTo(67.1 / 66, 2);
  });

  it("whole setups per order", () => {
    const tn = item({ steps: [step({ workCenterId: 1, machineCodes: "B4-10", kvaFrom: 100, runMin: 0, setupMin: 60, batchQty: 10, manMin: 0 })] });
    const r = simulateLoad(model([tn]), [{ ref: "MO-1", line: "TR", code: "TN", kva: null, fg: null, qty: 11 }], "2026-12-05", 1);
    expect(r.resources[0].loadHours).toBe(2);
    expect(r.warnings[0]).toMatch(/no kVA/);
  });

  it("an order on a resource with no capacity has no finish day", () => {
    const r = simulateLoad(model([item({ steps: [step({ labourPool: "Painting", manMin: 60 })] })]), [{ ref: "MO-1", line: "TR", code: "TN", kva: 500, fg: null, qty: 1 }], "2026-12-05", 6);
    expect(r.orders[0]).toMatchObject({ finishDay: null, fits: false });
  });

  it("an unknown item is a gap", () => {
    const r = simulateLoad(model([]), [{ ref: "W1", line: "LV", code: "USS", kva: null, fg: null, qty: 1 }], "2026-12-05", 6);
    expect(r.gaps).toEqual([{ ref: "W1", item: "LV USS", why: "no such item in the capacity setup" }]);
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
      "no man-hours: set them, or record the shift log, or list its workers",
    ]);
  });
});
