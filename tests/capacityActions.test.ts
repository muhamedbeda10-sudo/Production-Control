import { describe, it, expect, vi, beforeEach } from "vitest";

// Capacity's setup writes (app/capacity/actions.ts): each behind
// capacity.manage, each checked before it is written.

const h = vi.hoisted(() => ({
  prisma: {
    machine: { update: vi.fn() },
    capLabour: { upsert: vi.fn() },
    capItem: { update: vi.fn(), create: vi.fn(), aggregate: vi.fn() },
    capStep: { update: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    capScenario: { create: vi.fn(), deleteMany: vi.fn() },
  },
  requirePerm: vi.fn(),
  me: vi.fn(),
  runSimulation: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ requirePerm: h.requirePerm, getCurrentUser: h.me, hiddenTabsOf: vi.fn() }));
vi.mock("@/lib/server/capacity", () => ({ runSimulation: h.runSimulation, getDailyView: vi.fn(), canSeeCapacity: vi.fn(), todayISO: () => "2026-12-05" }));

import { deleteStep, saveItem, saveLabour, saveMachineCapacity, saveScenario, saveStep } from "@/app/capacity/actions";

/** A refusal's sentence ("" when it was done). */
const error = (r: { ok: true } | { ok: false; error: string }) => (r.ok ? "" : r.error);
const DONE = { ok: true, data: undefined };

const form = (f: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(f)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 1, name: "Beda" });
  h.requirePerm.mockResolvedValue({ user: { name: "Beda" } });
});

describe("capacity setup actions", () => {
  it("refuse without capacity.manage and write nothing", async () => {
    h.requirePerm.mockResolvedValue({ error: "Not allowed." });
    expect(await saveMachineCapacity(form({ id: "1", units: "1", shiftsPerDay: "2", shiftHours: "8", otHours: "3", availPct: "100" }))).toEqual({ ok: false, code: "forbidden", error: "Not allowed." });
    expect(await deleteStep({ id: 4 })).toEqual({ ok: false, code: "forbidden", error: "Not allowed." });
    expect(h.requirePerm).toHaveBeenCalledWith("capacity.manage");
    expect(h.prisma.machine.update).not.toHaveBeenCalled();
    expect(h.prisma.capStep.deleteMany).not.toHaveBeenCalled();
  });

  it("save a machine's shifts, and refuse a day over 24 h", async () => {
    expect(await saveMachineCapacity(form({ id: "1", units: "4", shiftsPerDay: "2", shiftHours: "8", otHours: "3", availPct: "90" }))).toEqual(DONE);
    expect(h.prisma.machine.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { units: 4, shiftsPerDay: 2, shiftHours: 8, otHours: 3, availPct: 90 } });
    expect(error(await saveMachineCapacity(form({ id: "1", units: "1", shiftsPerDay: "3", shiftHours: "8", otHours: "3", availPct: "90" })))).toMatch(/24/);
  });

  it("a blank labour figure goes back to measured", async () => {
    expect(await saveLabour(form({ pool: "Welding", mhPerDay: "" }))).toEqual(DONE);
    expect(h.prisma.capLabour.upsert).toHaveBeenCalledWith({ where: { pool: "Welding" }, create: { pool: "Welding", mhPerDay: null, note: null }, update: { mhPerDay: null, note: null } });
    expect(error(await saveLabour(form({ pool: "Nobody" })))).toMatch(/pool/);
  });

  it("an item's target is a number", async () => {
    expect(error(await saveItem(form({ id: "3", name: "Tank", targetPerDay: "x" })))).toMatch(/Target/);
    expect(await saveItem(form({ id: "3", name: "Tank", targetPerDay: "30" }))).toEqual(DONE);
    expect(h.prisma.capItem.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { targetPerDay: 30, name: "Tank", active: true } });
  });

  it("a new item takes its line and code, and an unticked one goes out of use", async () => {
    h.prisma.capItem.aggregate.mockResolvedValue({ _max: { sortOrder: 3 } });
    expect(error(await saveItem(form({ line: "XX", code: "BSS", name: "BSS panel", targetPerDay: "5" })))).toMatch(/line/);
    expect(await saveItem(form({ line: "LV", code: "bss", name: "BSS panel", targetPerDay: "5" }))).toEqual(DONE);
    expect(h.prisma.capItem.create).toHaveBeenCalledWith({ data: { targetPerDay: 5, name: "BSS panel", active: true, line: "LV", code: "BSS", sortOrder: 4 } });
    const off = form({ id: "3", name: "Tank", targetPerDay: "30" });
    off.append("active", "false");
    await saveItem(off);
    expect(h.prisma.capItem.update).toHaveBeenLastCalledWith({ where: { id: 3 }, data: { targetPerDay: 30, name: "Tank", active: false } });
  });

  it("a new step is checked and created on its item", async () => {
    const base = { itemId: "2", seq: "1", workCenterId: "5", machineCodes: "b4-10, B4-09", labourPool: "Cut", setupMin: "10", runMin: "12", operators: "1", helpers: "0", confidence: "Low", source: "Beda" };
    expect(error(await saveStep(form({ ...base, source: "" })))).toMatch(/source/);
    expect(await saveStep(form(base))).toEqual(DONE);
    expect(h.prisma.capStep.create).toHaveBeenCalledWith({ data: expect.objectContaining({ itemId: 2, workCenterId: 5, machineCodes: "B4-09,B4-10", runMin: 12, setupMin: 10, kvaFrom: null, active: true }) });
  });

  it("saving a simulation needs a name and keeps its inputs and result", async () => {
    expect(error(await saveScenario({ name: " ", sim: {} }))).toMatch(/name/);
    h.runSimulation.mockResolvedValue({ input: { days: 6 }, orders: [], overflow: [] });
    expect(await saveScenario({ name: "Week 50", sim: { days: 6 } })).toEqual(DONE);
    expect(h.prisma.capScenario.create).toHaveBeenCalledWith({ data: { name: "Week 50", input: { days: 6 }, result: { orders: [], overflow: [] }, createdBy: "Beda" } });
  });
});
