import { describe, expect, it } from "vitest";
import { crewByZone, floorMachines, floorTodaySeen, machineState, machineStates, zoneOfDept, type FloorMachineInput } from "./floorMachines";

const m = (code: string, over: Partial<FloorMachineInput> = {}): FloorMachineInput => ({ code, name: code, dept: "Cut", center: "Cutting", running: [], stop: null, crew: null, doneToday: 0, ...over });
const job = { mo: "MO-1", line: "TR" as const, label: "MO-1" };

describe("machineState", () => {
  it("is stopped while a stop is open, whatever runs on it", () => {
    expect(machineState({ running: [job], stop: { hours: 1.5, reason: "Breakdown" } }, true)).toBe("down");
    expect(machineState({ running: [], stop: { hours: 0, reason: null } }, false)).toBe("down");
  });
  it("runs with a line marked on it, and has no job without one — where the machines are planned", () => {
    expect(machineState({ running: [job], stop: null }, true)).toBe("running");
    expect(machineState({ running: [], stop: null }, true)).toBe("idle");
  });
  it("is not known with machine planning off and no stop", () => {
    expect(machineState({ running: [job], stop: null }, false)).toBeNull();
    expect(machineState({ running: [], stop: null }, false)).toBeNull();
  });
});

describe("zoneOfDept", () => {
  it("puts a department, a centre and the panels' stages in their bay", () => {
    expect([["Cut", "Cutting"], ["Cut", "Bending"], ["Cut", "Fins"], ["Punching", null], ["Bending", null], ["Welding", null], ["ShotBlast", "Line"], ["Painting", "Line"], ["PaintingLV", null]].map(([d, c]) => zoneOfDept(d!, c)))
      .toEqual(["Cut", "Bending", "Cut", "Cut", "Bending", "Welding", "ShotBlast", "Painting", "Painting"]);
    expect(zoneOfDept("Stores")).toBeNull();
  });
});

describe("floorMachines", () => {
  const all = [m("L1"), m("L2", { running: [job] }), m("BND", { center: "Bending", stop: { hours: 2, reason: "No material" } }), m("PL-1", { dept: "Painting", center: "Line", running: [job] })];
  it("lists the stopped first, then the running, each in its bay", () => {
    const out = floorMachines(all, true);
    expect(out.map((x) => [x.code, x.state, x.zone])).toEqual([["BND", "down", "Bending"], ["L2", "running", "Cut"], ["PL-1", "running", "Painting"], ["L1", "idle", "Cut"]]);
    expect(machineStates(out)).toEqual({ BND: "down", L2: "running", "PL-1": "running", L1: "idle" });
  });
  it("knows only the stops with machine planning off", () => {
    expect(machineStates(floorMachines(all, false))).toEqual({ BND: "down", L1: null, L2: null, "PL-1": null });
  });
});

describe("a machine's jobs", () => {
  it("are listed once each, however many sheets or parts of one run on the machine", () => {
    const sheet = { mo: null, line: null, label: "3 mm Steel 1500x3000" };
    const [x] = floorMachines([m("L1", { running: [job, job, sheet, { ...job, mo: "MO-2", label: "MO-2" }, sheet] })], true);
    expect(x.running.map((j) => j.label)).toEqual(["MO-1", "3 mm Steel 1500x3000", "MO-2"]);
  });
});

describe("a paint line's paint", () => {
  it("is its first running order's that names one — and no other machine's", () => {
    const jobs = [{ ...job, ral: null }, { mo: "MO-2", line: "TR" as const, label: "MO-2", ral: "7035" }];
    const [line, punch] = floorMachines([m("PL-1", { dept: "Painting", center: "Line", running: jobs }), m("B4-06", { running: jobs })], true);
    expect([line.ral, punch.ral]).toEqual(["7035", null]);
    expect(line.running).toEqual([job, { mo: "MO-2", line: "TR", label: "MO-2" }]);
  });
});

describe("floorTodaySeen", () => {
  it("shows the machines with the Machines worklist, and the shift log's figures with Shifts", () => {
    expect(floorTodaySeen(new Set())).toEqual({ machines: true, shifts: true });
    expect(floorTodaySeen(new Set(["shifts"]))).toEqual({ machines: true, shifts: false });
    expect(floorTodaySeen(new Set(["worklist.machines", "floor3d"]))).toEqual({ machines: false, shifts: true });
  });
});

describe("crewByZone", () => {
  it("counts the people in today by the bay their department and centre belong to", () => {
    const row = (dept: string, center: string | null, people: number, present = true) => ({ dept, center, present, people });
    expect(crewByZone([
      row("Cut", "Cutting", 6), row("Cut", "Bending", 3), row("Cut", null, 1), row("Cut", "Cutting", 2, false),
      row("Punching", null, 2), row("Bending", null, 4), row("Welding", null, 12),
      row("PaintingLV", null, 2), row("Painting", null, 5), row("Stores", null, 9),
    ])).toEqual({ Cut: 9, Bending: 7, Welding: 12, ShotBlast: null, Painting: 7 });
  });
  it("does not know a bay whose roster is not saved yet, and counts nobody in one saved with everyone out", () => {
    expect(crewByZone([{ dept: "Welding", center: null, present: false, people: 8 }])).toEqual({ Cut: null, Bending: null, Welding: 0, ShotBlast: null, Painting: null });
    expect(crewByZone([])).toEqual({ Cut: null, Bending: null, Welding: null, ShotBlast: null, Painting: null });
  });
});
