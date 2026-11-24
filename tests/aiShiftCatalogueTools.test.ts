import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's tools for the shift roster and the consumables catalogue,
// limits and powder scrap: what each card says, that it runs the tab's own
// action with the fields the tab posts, and how it is undone — against
// stubbed actions.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      consumableItem: { findUnique: fn(), findMany: fn(), findFirst: fn() },
      consumableLimit: { findUnique: fn(), findMany: fn(), groupBy: fn() },
      powderScrap: { findUnique: fn() },
    },
    perms: new Set<string>(),
    roster: fn(),
    snap: { readShiftState: fn(), restoreShiftState: fn() },
    shifts: { saveShiftRoster: fn(), clearShiftDay: fn() },
    catalogue: { saveCatalogueItem: fn(), saveConsumableLimit: fn(), deleteConsumableLimit: fn() },
    powder: { createPowderScrap: fn(), updatePowderScrap: fn(), deletePowderScrap: fn(), restorePowderScrap: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/deptAttendance", () => ({ getDeptAttendanceDay: h.roster }));
vi.mock("@/lib/server/rowSnapshots", () => h.snap);
vi.mock("@/app/shifts/actions", () => h.shifts);
vi.mock("@/app/consumables/catalogueActions", () => h.catalogue);
vi.mock("@/app/consumables/powderActions", () => h.powder);
vi.mock("@/lib/server/consumables", () => ({ getCustomDepartments: async () => ["Maintenance"], getConsumablesData: vi.fn() }));
vi.mock("@/lib/server/consumableLimits", () => ({ getCatalogue: vi.fn(), getCurrentStandings: vi.fn() }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getShiftDayTool } from "@/lib/server/ai/tools/shifts";
import { limitsView } from "@/lib/server/ai/tools/catalogue";

const user = (o: Partial<User> = {}) => ({ id: 1, name: "Sara", isAdmin: false, isOwner: false, ...o }) as User;
const ctxOf = (u: User): ToolCtx => ({ user: u, hidden: new Set(), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1 });
const ctx = ctxOf(user());

// ------------------------------------------------------------------ shifts

const dept = (o: Record<string, unknown>) => ({ dept: "Welding", line: "TR", roster: null, present: null, absent: null, overtime: null, hours: null, source: null, perWorker: 0, listed: 0, recordedBy: null, ...o });
const roster = (rows = [dept({})]) => ({ dateISO: "2026-10-12", rows, shiftHours: { short: 8, long: 11, overtime: 3 } });
const EMPTY = { rows: [], dayHours: [] };

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  for (const group of [h.shifts, h.catalogue, h.powder]) for (const f of Object.values(group)) f.mockResolvedValue({ ok: true });
  h.roster.mockResolvedValue(roster());
  h.snap.readShiftState.mockResolvedValue(EMPTY);
  h.snap.restoreShiftState.mockResolvedValue({ ok: true });
  h.prisma.consumableLimit.groupBy.mockResolvedValue([]);
});

describe("the shift roster", () => {

  it("reads the day by department, as the tab and the daily report keep it", async () => {
    h.roster.mockResolvedValue(roster([
      dept({ roster: 36, present: 34, absent: 2, overtime: 30, hours: 362, source: "sheet", listed: 35, recordedBy: "Sara" }),
      dept({ dept: "Cut", listed: 37 }),
    ]));
    const out = await getShiftDayTool.run({ date: "2026-10-12", depts: ["Welding"] }, ctx);
    const days = JSON.parse((out as { text: string }).text).departments;
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ dept: "Welding", recorded: "sheet", roster: 36, present: 34, absent: 2, overtimePeople: 30, manHours: 362, listed: 35, recordedBy: "Sara" });
  });
});

describe("the consumables catalogue", () => {

  it("reads every limit with its id and where it stands, narrowed by item and to those over", () => {
    const items = [
      { id: 3, code: "C-CON-GLV", name: "Cotton gloves", uom: "PAIR", remark: null, active: true, limits: [{ id: 8, departments: ["WeldingTX"], departmentsLabel: "Welding TX", basis: "each" as const, period: "month" as const, qty: 20 }] },
      { id: 4, code: null, name: "Helmet", uom: "PC", remark: null, active: true, limits: [{ id: 11, departments: "*" as const, departmentsLabel: "All departments", basis: "pool" as const, period: "quarter" as const, qty: 4 }] },
      { id: 5, code: null, name: "Old gloves", uom: "PC", remark: null, active: false, limits: [] },
    ];
    const standings = {
      8: { windowLabel: "Nov 2026", used: 24, limit: 20, worstRatio: 1.2, over: 1, departments: [{ department: "WeldingTX", label: "Welding TX", used: 24, limit: 20, workers: null }] },
      11: { windowLabel: "Oct–Dec 2026", used: 1, limit: 4, worstRatio: 0.25, over: 0, departments: [] },
    };
    const all = limitsView(items, standings, {});
    expect(all.map((i) => i.item)).toEqual(["Cotton gloves", "Helmet"]);
    expect(all[0].limits[0]).toEqual({
      id: 8, reads: "20 PAIR a month — Welding TX, each department its own", departments: ["WeldingTX"], basis: "each", period: "month", qty: 20,
      window: "Nov 2026", departmentsOver: 1, byDepartment: [{ department: "Welding TX", used: 24, of: 20, left: -4 }],
    });
    expect(all[1].limits[0]).toMatchObject({ departments: ["*"], used: 1, of: 4, left: 3, reads: "4 PC every 3 months — All departments, shared by the departments" });
    expect(all[1].limits[0]).not.toHaveProperty("isOver");
    expect(limitsView(items, standings, { item: "glove" }).map((i) => i.item)).toEqual(["Cotton gloves"]);
    expect(limitsView(items, standings, { item: "glove", includeRetired: true }).map((i) => i.item)).toEqual(["Cotton gloves", "Old gloves"]);
    expect(limitsView(items, standings, { overOnly: true }).map((i) => i.item)).toEqual(["Cotton gloves"]);
  });
});
