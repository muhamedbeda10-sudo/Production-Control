import { beforeEach, expect, it, vi } from "vitest";
import type { AttHistoryDay } from "@/lib/tracking/oldTracker";

// The Shifts history and its 30-day strip (lib/server/shifts.ts): the engine's attendance (papers and typed on Shifts)
// beside the machine stops; the old roster tables are not read.
const h = vi.hoisted(() => ({ att: vi.fn(), stops: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { machineDowntime: { groupBy: h.stops } } }));
vi.mock("@/lib/server/data", () => ({ getShiftHours: async () => ({ short: 8, long: 11, overtime: 3, nightOvertime: 3 }) }));
vi.mock("@/lib/server/tracking", () => ({ engineAttendanceHistory: h.att }));
import { getShiftHistory } from "@/lib/server/shifts";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const att = (dateISO: string, o: Partial<AttHistoryDay>): [string, AttHistoryDay] => [dateISO, { dateISO, day: 0, night: 0, absent: 0, overtime: 0, hours: 0, depts: new Set(), ...o }];
beforeEach(() => { vi.resetAllMocks(); h.att.mockResolvedValue(new Map()); h.stops.mockResolvedValue([]); });

it("each engine attendance day with its present, absent and man-hours, the stop-only days beside them, newest first", async () => {
  h.att.mockResolvedValue(new Map([att("2026-12-09", { day: 30, night: 10, absent: 2, overtime: 5, hours: 335, depts: new Set(["Welding", "Cut"]) })]));
  h.stops.mockResolvedValue([{ date: day("2026-12-10"), _count: { _all: 2 } }, { date: day("2026-12-09"), _count: { _all: 1 } }]);
  expect(await getShiftHistory(["Cut", "Welding"])).toEqual([
    { dateISO: "2026-12-10", hours: 0, people: 0, day: 0, night: 0, entries: 0, stops: 2 },
    { dateISO: "2026-12-09", hours: 335, people: 40, day: 30, night: 10, entries: 42, stops: 1, depts: ["Cut", "Welding"] },
  ]);
  expect(h.att).toHaveBeenCalledWith(["Cut", "Welding"], { short: 8, long: 11, overtime: 3, nightOvertime: 3 });
  expect(h.stops.mock.calls[0][0].where).toEqual({ OR: [{ machine: { dept: { in: ["Cut", "Welding"] } } }, { machineId: null, customDept: { in: ["Cut", "Welding"] } }] });
});

it("nothing recorded: no days", async () => {
  expect(await getShiftHistory(["Punching"])).toEqual([]);
});

it("does not read an empty department scope", async () => {
  expect(await getShiftHistory([])).toEqual([]);
  expect(h.att).not.toHaveBeenCalled();
  expect(h.stops).not.toHaveBeenCalled();
});
