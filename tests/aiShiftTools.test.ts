import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's read of a day's attendance: each department's figures as
// the Shifts tab shows them — the tracking engine's count — against a stubbed loader.

const h = vi.hoisted(() => ({ shifts: vi.fn(), hours: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ engineShifts: h.shifts }));
vi.mock("@/lib/server/data", () => ({ getShiftHours: h.hours }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getShiftDayTool } from "@/lib/server/ai/tools/shifts";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1 };
const row = (o: Record<string, unknown>) => ({ dept: "Welding TX", total: 0, present: 0, absent: 0, overtime: 0, shifts: [], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  h.hours.mockResolvedValue({ short: 8, long: 11, overtime: 3, nightOvertime: 3 });
});

describe("get_shift_day", () => {
  it("reads the engine's attendance by line and department, as the Shifts tab shows it", async () => {
    h.shifts.mockResolvedValue({
      groups: [
        { line: "TR", rows: [row({ total: 36, present: 34, absent: 2, overtime: 30, shifts: [{ shift: "Day", state: "papers" }, { shift: "Night", state: "noPaper" }] }), row({ dept: "Shot blasting", total: 5, present: 5, shifts: [{ shift: "Day", state: "typed" }] })] },
        { line: "LV", rows: [row({ dept: "Bending LV/MB", total: 9, present: 8, absent: 1 })] },
      ],
      days: new Map(),
    });
    const out = await getShiftDayTool.run({ date: "2026-10-12", line: "TR" }, ctx);
    const data = JSON.parse((out as { text: string }).text);
    expect(data.lines).toHaveLength(1);
    expect(data.lines[0].departments).toEqual([
      { dept: "Welding TX", roster: 36, present: 34, absent: 2, overtimePeople: 30, manHours: 362, shifts: ["Day: from the papers", "Night: production recorded, no attendance paper (counted 0)"] },
      { dept: "Shot blasting", roster: 5, present: 5, absent: 0, overtimePeople: 0, manHours: 40, shifts: ["Day: typed on Shifts"] },
    ]);
    expect(h.shifts).toHaveBeenCalledWith("2026-10-12");
  });

  it("says so when the engine has no data, rather than answering from the old roster tables", async () => {
    h.shifts.mockResolvedValue(null);
    const out = await getShiftDayTool.run({ date: "2026-10-12" }, ctx);
    expect(out.ok).toBe(false);
  });
});
