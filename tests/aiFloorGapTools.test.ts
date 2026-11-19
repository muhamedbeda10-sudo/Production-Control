import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's tools for the floor actions it lacked: Fabrication's work
// outside the weekly plan, a pushed line taken off, a machine stop corrected
// and an LV order's make-up — what each card says and refuses, that it runs the
// screen's own action with the fields the screen posts, and how it is undone.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      masterOrder: { findUnique: fn() },
      plan: { findFirst: fn() },
      planSchedule: { findFirst: fn() },
      handoverEntry: { aggregate: fn(), count: fn() },
      worklistPush: { findUnique: fn() },
      machineDowntime: { findUnique: fn() },
      worker: { findUnique: fn(), findMany: fn() },
      materialUsage: { count: fn() },
    },
    perms: new Set<string>(),
    snap: { readWorklistPush: fn() },
    worklist: { addOutsidePlanWork: fn(), removeWorklistPush: fn() },
    downtime: { updateDowntime: fn() },
    lv: { setMeterBoxKind: fn() },
    material: { linkMaterialParentsAction: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/rowSnapshots", () => h.snap);
vi.mock("@/app/worklist/actions", () => h.worklist);
vi.mock("@/app/shifts/downtimeActions", () => h.downtime);
vi.mock("@/app/lv/actions", () => h.lv);

import type { MachineDowntime, User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { checkToolInput } from "@/lib/server/ai/input";
import {
  FLOOR_GAP_TOOLS, addOutsidePlanWorkTool, editMachineStopTool, removeWorklistLineTool, setMeterBoxKindTool,
} from "@/lib/server/ai/tools/floorGaps";

const user = (o: Partial<User> = {}) => ({ id: 1, name: "Sara", isAdmin: false, isOwner: false, ...o }) as User;
const ctxOf = (u: User, hidden: string[] = []): ToolCtx => ({ user: u, hidden: new Set(hidden), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1, automationId: null });
const ctx = ctxOf(user());
const fdOf = (m: ReturnType<typeof vi.fn>, call = 0) => Object.fromEntries((m.mock.calls[call][0] as FormData).entries());
const parsed = <I,>(tool: Parameters<typeof checkToolInput<I>>[0], raw: unknown): I => {
  const c = checkToolInput<I>(tool, raw);
  if (!c.ok) throw new Error(c.error);
  return c.input;
};

const ORDER = { mo: "PF01/MO/100", bom: "BOM-A", line: "TR", status: "open", holdAt: null, planQty: 10, ospTN: 2, kva: null, rating: null, includedItems: null, excludedItems: null };
const PUSHED = [{ item: "TN", qty: 3, baseDone: 1, createdBy: "Ali", createdAt: "2026-10-01T00:00:00.000Z" }];

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  for (const group of [h.worklist, h.downtime, h.lv]) for (const f of Object.values(group)) f.mockResolvedValue({ ok: true });
  h.snap.readWorklistPush.mockResolvedValue(PUSHED);
  h.prisma.masterOrder.findUnique.mockResolvedValue(ORDER);
  h.prisma.plan.findFirst.mockResolvedValue({ planNo: 7 });
  h.prisma.planSchedule.findFirst.mockResolvedValue(null);
  h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 2 } });
  h.prisma.handoverEntry.count.mockResolvedValue(0);
  h.prisma.worklistPush.findUnique.mockResolvedValue(null);
  h.prisma.worker.findUnique.mockResolvedValue(null);
  h.prisma.worker.findMany.mockResolvedValue([]);
});

it("every tool has a unique snake_case name", () => {
  const names = FLOOR_GAP_TOOLS.map((t) => t.name);
  expect(new Set(names).size).toBe(names.length);
  for (const n of names) expect(n).toMatch(/^[a-z]+(_[a-z]+)+$/);
});

// ------------------------------------------------- outside the weekly plan

describe("add_outside_plan_work", () => {
  const input = () => parsed(addOutsidePlanWorkTool, { mo: "pf01/mo/100", item: "TN", qty: 3 });

  it("needs the fabrication worklist's key", async () => {
    expect(await addOutsidePlanWorkTool.describe(input(), ctx)).toEqual({ error: expect.stringContaining("fabrication worklist needs its key") });
  });

  it("shows what is still to cut and what is on the list; refuses more than is owed", async () => {
    h.perms.add("cut.edit");
    // 10 ordered − 2 OSP − 2 cut = 6 still to cut; the line pushed 3 when 1 was cut: 3 − (2 − 1) = 2 open
    h.prisma.worklistPush.findUnique.mockResolvedValue({ qty: 3, baseDone: 1 });
    const p = await addOutsidePlanWorkTool.describe(input(), ctx);
    expect(p).toMatchObject({
      summary: "Put 3 × TN of PF01/MO/100 on Fabrication's work outside the weekly plan — 6 still to cut, 2 already on the list.",
      changes: [{ label: "PF01/MO/100 TN — outside the weekly plan", before: "2 open on the list", after: "5 open on the list (of 6 still to cut)" }],
    });
    const more = parsed(addOutsidePlanWorkTool, { mo: "PF01/MO/100", item: "TN", qty: 5 });
    expect(await addOutsidePlanWorkTool.describe(more, ctx)).toEqual({ error: "Only 6 TN of PF01/MO/100 are still to cut, and 2 are already on the list." });
  });

  it("refuses what the action refuses: a line on this week's plan, a held, closed or LV order", async () => {
    h.perms.add("cut.edit");
    h.prisma.planSchedule.findFirst.mockResolvedValueOnce({ id: 1 });
    expect(await addOutsidePlanWorkTool.describe(input(), ctx)).toEqual({ error: expect.stringContaining("is on this week's plan (plan 7)") });
    h.prisma.masterOrder.findUnique.mockResolvedValueOnce({ ...ORDER, holdAt: new Date() });
    expect(await addOutsidePlanWorkTool.describe(input(), ctx)).toEqual({ error: expect.stringContaining("is on hold") });
    h.prisma.masterOrder.findUnique.mockResolvedValueOnce({ ...ORDER, status: "closed" });
    expect(await addOutsidePlanWorkTool.describe(input(), ctx)).toEqual({ error: "PF01/MO/100 is closed." });
    h.prisma.masterOrder.findUnique.mockResolvedValueOnce({ ...ORDER, line: "LV" });
    expect(await addOutsidePlanWorkTool.describe(input(), ctx)).toEqual({ error: expect.stringContaining("LV panel order") });
  });

  it("posts the worklist's fields; the undo restores the push only for someone with the push key", async () => {
    h.perms.add("cut.edit");
    const out = await addOutsidePlanWorkTool.execute(input(), ctx);
    expect(fdOf(h.worklist.addOutsidePlanWork)).toEqual({ mo: "PF01/MO/100", item: "TN", qty: "3" });
    expect(out).toMatchObject({ ok: true, message: expect.stringContaining("Plan Tracker's push, or an admin's") });
    expect(out.undo).toBeUndefined();
    h.perms.add("tracker.push");
    const again = await addOutsidePlanWorkTool.execute(input(), ctx);
    expect(again.undo).toEqual({ tool: "restore_worklist_push", input: { mo: "PF01/MO/100", dept: "Cut", rows: JSON.stringify(PUSHED) } });
  });
});

// ------------------------------------------------- a pushed line taken off

describe("remove_worklist_line", () => {
  const input = () => parsed(removeWorklistLineTool, { dept: "Welding", mo: "PF01/MO/100", item: "TN" });

  it("is an admin's, on a worklist in sight, and a line that is pushed", async () => {
    expect(await removeWorklistLineTool.describe(input(), ctx)).toEqual({ error: expect.stringContaining("Only an admin") });
    const admin = user({ isAdmin: true });
    expect(await removeWorklistLineTool.describe(input(), ctxOf(admin, ["worklist.welding"]))).toEqual({ error: expect.stringContaining("not opened for you") });
    expect(await removeWorklistLineTool.describe(input(), ctxOf(admin))).toEqual({ error: "TN of PF01/MO/100 is not pushed to the Welding worklist." });
  });

  it("is a deletion; its card shows the push and its undo puts the rows back exactly", async () => {
    expect(removeWorklistLineTool.risk).toBe("destructive");
    h.perms.add("tracker.push");
    h.prisma.worklistPush.findUnique.mockResolvedValue({ qty: 3, baseDone: 1 });
    const admin = ctxOf(user({ isAdmin: true }));
    expect(await removeWorklistLineTool.describe(input(), admin)).toMatchObject({
      changes: [{ label: "PF01/MO/100 TN on Welding", before: "3 pushed, 2 open", after: "taken off" }],
      snapshot: PUSHED,
    });
    const out = await removeWorklistLineTool.execute(input(), admin);
    expect(fdOf(h.worklist.removeWorklistPush)).toEqual({ dept: "Welding", mo: "PF01/MO/100", item: "TN" });
    expect(out.undo).toEqual({ tool: "restore_worklist_push", input: { mo: "PF01/MO/100", dept: "Welding", rows: JSON.stringify(PUSHED) } });
  });
});

// ------------------------------------------------- a machine stop corrected

const stop = (o: Partial<MachineDowntime> = {}) => ({
  id: 5, date: new Date("2026-10-12T00:00:00Z"), machineId: 3, machine: { code: "LSR-1", dept: "Cut" }, customName: null, customDept: null, customCentre: null,
  startTime: "08:00", endTime: "09:30", endsNextDay: false, isOpen: false, endDate: new Date("2026-10-12T00:00:00Z"), hours: 1.5, reasonCode: "MECH", reason: null, recordedBy: "Ali", ...o,
});

describe("edit_machine_stop", () => {
  it("needs the department's shift-log permission", async () => {
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop());
    const input = parsed(editMachineStopTool, { id: 5, reason: "ELEC" });
    expect(await editMachineStopTool.describe(input, ctx)).toEqual({ error: expect.stringContaining("shift-log permission") });
  });

  it("shows only what changes, refuses a no-op, and posts the Shifts tab's fields with the row as `before`", async () => {
    h.perms.add("shifts.cut");
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop());
    expect(await editMachineStopTool.describe(parsed(editMachineStopTool, { id: 5, reason: "MECH" }), ctx)).toEqual({ error: expect.stringContaining("reads so already") });
    const input = parsed(editMachineStopTool, { id: 5, endTime: "10:00", reason: "ELEC" });
    const p = await editMachineStopTool.describe(input, ctx);
    expect(p).toMatchObject({
      changes: [
        { label: "LSR-1 2026-10-12 — Time", before: "08:00 → 09:30", after: "08:00 → 10:00" },
        { label: "LSR-1 2026-10-12 — Duration", before: "1 h 30 min", after: "2 h" },
        { label: "LSR-1 2026-10-12 — Reason", before: "Breakdown — mechanical", after: "Breakdown — electrical" },
      ],
    });
    h.downtime.updateDowntime.mockResolvedValue({ ok: true, id: 5, hours: 2 });
    const out = await editMachineStopTool.execute(input, ctx);
    const fd = fdOf(h.downtime.updateDowntime);
    expect(fd).toMatchObject({ id: "5", startTime: "08:00", endTime: "10:00", endDate: "2026-10-12", endsNextDay: "false", isOpen: "false", reasonCode: "ELEC", reason: "" });
    expect(JSON.parse(String(fd.before))).toEqual({ hours: 1.5, isOpen: false, endDate: "2026-10-12", reasonCode: "MECH", reason: null, startTime: "08:00", endTime: "09:30", endsNextDay: false });
    expect(out.undo).toEqual({ tool: "edit_machine_stop", input: { id: 5, reason: "MECH", note: null, startTime: "08:00", endTime: "09:30", endDate: "2026-10-12" } });
  });

  it("keeps a stop's end day when only its start is corrected", async () => {
    h.perms.add("shifts.cut");
    // 1 Oct 08:00 → 4 Oct 10:00
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop({ date: new Date("2026-10-01T00:00:00Z"), endTime: "10:00", endDate: new Date("2026-10-04T00:00:00Z"), endsNextDay: true, hours: 74 }));
    h.downtime.updateDowntime.mockResolvedValue({ ok: true, id: 5, hours: 73.5 });
    await editMachineStopTool.execute(parsed(editMachineStopTool, { id: 5, startTime: "08:30" }), ctx);
    expect(fdOf(h.downtime.updateDowntime)).toMatchObject({ startTime: "08:30", endTime: "10:00", endDate: "2026-10-04" });
  });

  it("resolves an open stop, refuses an end still to come, and its undo opens it again", async () => {
    h.perms.add("shifts.cut");
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop({ endTime: null, endDate: null, isOpen: true, hours: 0 }));
    const later = parsed(editMachineStopTool, { id: 5, endTime: "23:00" });
    expect(await editMachineStopTool.describe(later, ctx)).toEqual({ error: expect.stringContaining("has not come yet") });
    const input = parsed(editMachineStopTool, { id: 5, endTime: "09:00" });
    expect(await editMachineStopTool.describe(input, ctx)).toMatchObject({ changes: [{ before: "08:00 → still open", after: "08:00 → 09:00" }, { before: "open", after: "1 h" }] });
    const out = await editMachineStopTool.execute(input, ctx);
    expect(fdOf(h.downtime.updateDowntime)).toMatchObject({ isOpen: "false", endTime: "09:00", endDate: "2026-10-12" });
    expect(out.undo).toEqual({ tool: "edit_machine_stop", input: { id: 5, reason: "MECH", note: null, startTime: "08:00", endTime: null } });
    expect(checkToolInput(editMachineStopTool, out.undo!.input).ok).toBe(true);
  });

  it("a stop from before the clock times keeps to its hours", async () => {
    h.perms.add("shifts.cut");
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop({ startTime: null, endTime: null, endDate: null, hours: 2 }));
    expect(await editMachineStopTool.describe(parsed(editMachineStopTool, { id: 5, hours: 3 }), ctx)).toMatchObject({ changes: [{ before: "2 h", after: "3 h" }] });
    const out = await editMachineStopTool.execute(parsed(editMachineStopTool, { id: 5, hours: 3 }), ctx);
    expect(fdOf(h.downtime.updateDowntime)).toMatchObject({ hours: "3", reasonCode: "MECH" });
    expect(out.undo).toEqual({ tool: "edit_machine_stop", input: { id: 5, reason: "MECH", note: null, hours: 2 } });
    h.prisma.machineDowntime.findUnique.mockResolvedValue(stop());
    expect(await editMachineStopTool.describe(parsed(editMachineStopTool, { id: 5, hours: 3 }), ctx)).toEqual({ error: expect.stringContaining("has clock times") });
  });
});

// ------------------------------------------------- an LV order's make-up

describe("set_meter_box_kind", () => {
  const MB = { line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null };

  it("needs the LV status key and refuses what the action refuses", async () => {
    const input = parsed(setMeterBoxKindTool, { mo: "LV/MO/1", kind: "S" });
    expect(await setMeterBoxKindTool.describe(input, ctx)).toEqual({ error: expect.stringContaining("LV status key") });
    h.perms.add("lv.status");
    h.prisma.masterOrder.findUnique.mockResolvedValue(MB);
    expect(await setMeterBoxKindTool.describe(parsed(setMeterBoxKindTool, { mo: "LV/MO/1", kind: "U" }), ctx)).toEqual({ error: "LV/MO/1 is a meter box, not a USS panel." });
    expect(await setMeterBoxKindTool.describe(parsed(setMeterBoxKindTool, { mo: "LV/MO/1", kind: "" }), ctx)).toEqual({ error: "LV/MO/1 is made so already." });
    h.prisma.handoverEntry.count.mockResolvedValueOnce(3);
    expect(await setMeterBoxKindTool.describe(parsed(setMeterBoxKindTool, { mo: "LV/MO/1", kind: "N" }), ctx)).toEqual({ error: expect.stringContaining("3 record(s) on parts") });
  });

  it("shows before → after and its undo sets the earlier choice back", async () => {
    h.perms.add("lv.status");
    h.prisma.masterOrder.findUnique.mockResolvedValue(MB);
    const input = parsed(setMeterBoxKindTool, { mo: "LV/MO/1", kind: "S" });
    expect(await setMeterBoxKindTool.describe(input, ctx)).toMatchObject({
      changes: [{ label: "LV/MO/1 — made of", before: "as the product says (Double meter box, part by part)", after: "Single meter box, part by part" }],
    });
    const out = await setMeterBoxKindTool.execute(input, ctx);
    expect(fdOf(h.lv.setMeterBoxKind)).toEqual({ mo: "LV/MO/1", kind: "S" });
    expect(out.undo).toEqual({ tool: "set_meter_box_kind", input: { mo: "LV/MO/1", kind: "" } });
    expect(checkToolInput(setMeterBoxKindTool, out.undo!.input).ok).toBe(true);
  });
});

