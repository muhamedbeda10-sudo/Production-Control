import { beforeEach, describe, expect, it, vi } from "vitest";

// Two screens read by the assistant through their own loaders: the shift log's
// history and the Closing page's open rows — each shaped for the model and closed
// where the screen is hidden.

const h = vi.hoisted(() => ({ history: vi.fn(), openCloseout: vi.fn(), closeoutNotes: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/shifts", () => ({ getShiftHistory: h.history }));
vi.mock("@/lib/db", () => ({ prisma: { closeoutNote: { findMany: h.closeoutNotes } } }));
vi.mock("@/lib/server/closeout", () => ({ getOpenCloseoutRows: h.openCloseout }));

import type { User } from "@prisma/client";
import { getCloseoutOpenRowsTool, getShiftHistoryTool } from "@/lib/server/ai/tools/floorReads";
import { toolsFor } from "@/lib/server/ai/tools";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, perms: "", hiddenTabs: "", ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-11-03T08:00:00Z"), todayISO: "2026-11-03", conversationId: 3, ...o });

beforeEach(() => vi.clearAllMocks());

describe("get_shift_history", () => {
  it("lists the recorded days of the section over the period, newest first", async () => {
    h.history.mockResolvedValue([
      { dateISO: "2026-10-01", hours: 80, people: 10, day: 10, night: 0, entries: 10, stops: 0 },
      { dateISO: "2026-11-02", hours: 72.46, people: 9, day: 7, night: 2, entries: 9, stops: 1 },
      { dateISO: "2026-11-01", hours: 64, people: 8, day: 8, night: 0, legacyHours: 64 },
    ]);
    const j = JSON.parse((await getShiftHistoryTool.run({ section: "line:TR", days: 7 }, ctxOf())).text);
    // the factory's day, not the server's clock
    expect(j.since).toBe("2026-10-27");
    expect(j.departments).toEqual(["Cut", "Welding", "ShotBlast", "Painting"]);
    expect(h.history).toHaveBeenCalledWith(["Cut", "Welding", "ShotBlast", "Painting"]);
    expect(j.history.map((d: { date: string }) => d.date)).toEqual(["2026-11-02", "2026-11-01"]);
    expect(j.history[0]).toMatchObject({ manHours: 72.5, people: 9, dayShift: 7, nightShift: 2, rows: 9, stops: 1 });
    expect(j.history[1]).toMatchObject({ totalsOnly: 64 });
    expect(j).not.toHaveProperty("productivity");
    expect(await getShiftHistoryTool.run({ section: "nowhere" }, ctxOf())).toMatchObject({ ok: false });
  });
});

describe("get_closeout_open_rows", () => {
  const row = (id: number, closeoutMo: string, status = "MO to be close") =>
    ({ id, line: "TR", dateISO: "2026-11-01", soi: "S-1", bom: "B1", product: "Tank", closeoutMo, qty: 2, status, source: "painting" });
  beforeEach(() => h.closeoutNotes.mockResolvedValue([]));

  it("lists the rows waiting for an MO and those still to close, with their latest note", async () => {
    h.openCloseout.mockImplementation(async (kind: string) => (kind === "needsMo" ? [row(2, "")] : [row(1, "SF01/MO/1", "Pending")]));
    h.closeoutNotes.mockResolvedValue([{ entryId: 1, text: "waiting on QC" }, { entryId: 1, text: "older" }]);
    const out = JSON.parse((await getCloseoutOpenRowsTool.run({}, ctxOf())).text);
    expect(out.toClose).toMatchObject({ count: 1, rows: [{ id: 1, closeoutMo: "SF01/MO/1", bom: "B1", date: "2026-11-01", notes: 2, lastNote: "waiting on QC" }] });
    expect(out.needsMo).toMatchObject({ count: 1, rows: [{ id: 2, closeoutMo: null, source: "painting" }] });
    expect(out.needsMo.rows[0]).not.toHaveProperty("notes");
  });

  it("reads one list alone when asked", async () => {
    h.openCloseout.mockResolvedValue([row(2, "")]);
    const out = JSON.parse((await getCloseoutOpenRowsTool.run({ kind: "needsMo" }, ctxOf())).text);
    expect(out).not.toHaveProperty("toClose");
    expect(h.openCloseout).toHaveBeenCalledTimes(1);
    expect(h.openCloseout).toHaveBeenCalledWith("needsMo");
  });
});

describe("the floor's read tools", () => {
  it("are offered to everyone the assistant is opened to, closed with their screens", () => {
    const names = (hidden: string[]) => toolsFor({ hidden: new Set(hidden) }).map((t) => t.name);
    expect(names([])).toEqual(expect.arrayContaining(["get_shift_history", "get_closeout_open_rows"]));
    expect(names(["tracker", "shifts", "closeout"])).toEqual(expect.not.arrayContaining(["get_shift_history", "get_closeout_open_rows"]));
    expect(names([]).filter((n) => /closeout|mtr/.test(n))).toEqual(["get_closeout_open_rows"]);
    // the Floor's worklists, the 3D Floor, its reminders and the old records' data guard left with their screens
    for (const gone of ["get_cut_worklist", "get_dept_worklist", "get_lv_worklist", "get_floor_pieces", "get_floor_machines", "get_floor_reminders", "get_data_guard"]) expect(names([])).not.toContain(gone);
  });
});
