import { beforeEach, describe, expect, it, vi } from "vitest";

// A total typed on a BOM's merged row fills its MOs down the plan sheet, top
// to bottom — whatever order the screen (or the assistant) sent them in.

const h = vi.hoisted(() => ({
  prisma: {
    masterOrder: { findMany: vi.fn() },
    handoverEntry: { groupBy: vi.fn() },
    planSchedule: { findFirst: vi.fn(), groupBy: vi.fn(async (): Promise<{ mo: string; _min: { ovenDate: Date | null } }[]> => []) },
    planOrder: { findFirst: vi.fn() },
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { loadGroupMembers, spreadGroupChange } from "@/lib/server/groupRecord";

const order = (mo: string, id: number, months: string, sheetRow: number) => ({
  mo, id, bom: "B1", line: "TR", planQty: 10, kva: "1000", rating: null, excludedItems: null, includedItems: null,
  ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, source: months.split(",")[0], months, family: "", sheetMonth: months.split(",")[0], sheetRow,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
});

describe("loadGroupMembers", () => {
  it("lists the members in the monthly plan sheet's order when no weekly plan promises them, the older month's first", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([
      order("PF01/MO/46207", 1, "November 2026", 12),
      order("PF01/MO/46235-002", 2, "November 2026", 3),
      order("PF01/MO/46221-002", 3, "October 2026,November 2026", 40),
    ]);
    const members = await loadGroupMembers("B1", "TN", ["PF01/MO/46207", "PF01/MO/46221-002", "PF01/MO/46235-002"]);
    expect(members?.map((m) => m.mo)).toEqual(["PF01/MO/46221-002", "PF01/MO/46235-002", "PF01/MO/46207"]);

    // so Cut's 15 fill the October order first, then the sheet's rows
    const spread = spreadGroupChange(members!, "Cut", "TN", 15);
    expect(spread.alloc).toEqual([{ mo: "PF01/MO/46221-002", qty: 10 }, { mo: "PF01/MO/46235-002", qty: 5 }]);
  });
});

describe("loadGroupMembers — the weekly plan first", () => {
  it("fills the MO the weekly plan promised first, then the monthly sheet's rows", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([
      order("PF01/MO/46207", 1, "November 2026", 12),
      order("PF01/MO/46235-002", 2, "November 2026", 3),
      order("PF01/MO/46221-002", 3, "October 2026,November 2026", 40),
    ]);
    h.prisma.planSchedule.groupBy.mockResolvedValueOnce([{ mo: "PF01/MO/46207", _min: { ovenDate: new Date("2026-11-05T00:00:00Z") } }]);
    const members = await loadGroupMembers("B1", "TN", ["PF01/MO/46221-002", "PF01/MO/46235-002", "PF01/MO/46207"]);
    expect(members?.map((m) => m.mo)).toEqual(["PF01/MO/46207", "PF01/MO/46221-002", "PF01/MO/46235-002"]);
  });
});
