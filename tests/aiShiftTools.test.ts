import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's shift roster read: what it says about a day — against
// stubbed actions.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {},
    perms: new Set<string>(),
    roster: fn(),
    snap: { readShiftState: fn(), restoreShiftState: fn() },
    shifts: { saveShiftRoster: fn(), clearShiftDay: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/shifts", () => ({ getShiftRoster: h.roster }));
vi.mock("@/lib/server/rowSnapshots", () => h.snap);
vi.mock("@/app/shifts/actions", () => h.shifts);

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getShiftDayTool } from "@/lib/server/ai/tools/shifts";

const user = (o: Partial<User> = {}) => ({ id: 1, name: "Sara", isAdmin: false, isOwner: false, ...o }) as User;
const ctxOf = (u: User): ToolCtx => ({ user: u, hidden: new Set(), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1 });
const ctx = ctxOf(user());

// ------------------------------------------------------------------ shifts

const line = (workerId: number, empId: string, name: string, o: Record<string, unknown> = {}) => ({
  workerId, empId, name, jobTitle: null, dept: "Welding", sections: ["WeldingTX"], sectionLabels: ["Welding TX"],
  onVacation: false, usualShift: "S9", present: false, shift: "S9", overtimeH: 0, center: null, note: "", recorded: false, ...o,
});
const roster = (lines = [line(1, "100", "Ahmed"), line(2, "101", "Mohamed"), line(3, "102", "Sayed", { onVacation: true }), line(9, "200", "Ali", { dept: "Cut" })]) => ({
  dateISO: "2026-10-12", lines, totals: null, savedDepts: [], recordedBy: null, capacityMh: {}, shiftHours: { short: 8, long: 11, overtime: 3 },
});
const EMPTY = { rows: [], dayHours: [] };

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  for (const group of [h.shifts]) for (const f of Object.values(group)) f.mockResolvedValue({ ok: true });
  h.roster.mockResolvedValue(roster());
  h.snap.readShiftState.mockResolvedValue(EMPTY);
  h.snap.restoreShiftState.mockResolvedValue({ ok: true });
});

describe("the shift roster", () => {

  it("reads the day as the tab shows it: day, night, absent and not set", async () => {
    h.roster.mockResolvedValue(roster([
      line(1, "100", "Ahmed", { recorded: true, present: true, overtimeH: 3 }),
      line(2, "101", "Mohamed", { recorded: true, present: true, shift: "S11" }),
      line(3, "102", "Sayed", { recorded: true }),
      line(4, "103", "Ali"),
    ]));
    const out = await getShiftDayTool.run({ date: "2026-10-12", depts: ["Welding"] }, ctx);
    const day = JSON.parse((out as { text: string }).text).departments[0];
    expect(day).toMatchObject({ dept: "Welding", workers: 4, dayShift: 1, nightShift: 1, absent: 1, notSet: 1, manHours: 22, overtimeH: 3 });
    expect(day.columns).toEqual(["badge", "name", "sections", "attendance", "overtimeH", "center", "note", "onVacation", "usualShift"]);
    expect(day.rows.map((r: unknown[]) => r[3])).toEqual(["day", "night", "absent", "unset"]);
  });
});
