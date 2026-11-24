import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's read of a day's attendance: each department's figures as
// the Shifts tab and the daily report keep them — against a stubbed loader.

const h = vi.hoisted(() => ({ day: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/deptAttendance", () => ({ getDeptAttendanceDay: h.day }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getShiftDayTool } from "@/lib/server/ai/tools/shifts";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1 };
const dept = (o: Record<string, unknown>) => ({ dept: "Welding", line: "TR", roster: null, present: null, absent: null, overtime: null, hours: null, source: null, perWorker: 0, listed: 0, recordedBy: null, ...o });

beforeEach(() => vi.clearAllMocks());

describe("get_shift_day", () => {
  it("reads the day by department, as the tab and the daily report keep it", async () => {
    h.day.mockResolvedValue({
      dateISO: "2026-10-12",
      shiftHours: { short: 8, long: 11, overtime: 3 },
      rows: [dept({ roster: 36, present: 34, absent: 2, overtime: 30, hours: 362, source: "sheet", listed: 35, recordedBy: "Sara" }), dept({ dept: "Cut", listed: 37 })],
    });
    const out = await getShiftDayTool.run({ date: "2026-10-12", depts: ["Welding"] }, ctx);
    const days = JSON.parse((out as { text: string }).text).departments;
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ dept: "Welding", recorded: "sheet", roster: 36, present: 34, absent: 2, overtimePeople: 30, manHours: 362, listed: 35, recordedBy: "Sara" });
  });
});
