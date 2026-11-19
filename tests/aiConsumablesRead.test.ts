import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's read of the Consumables tab: the hand-outs of a period, the
// items' totals, and the ones that took a limit over.

const h = vi.hoisted(() => ({ data: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: () => true }));
vi.mock("@/app/consumables/catalogueActions", () => ({}));
vi.mock("@/app/consumables/powderActions", () => ({}));
vi.mock("@/lib/server/consumables", () => ({ getCustomDepartments: async () => [], getConsumablesData: h.data }));
vi.mock("@/lib/server/consumableLimits", () => ({ getCatalogue: vi.fn(), getCurrentStandings: vi.fn() }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getConsumablesTool } from "@/lib/server/ai/tools/catalogue";

const ctx = { user: { id: 1 } as User, hidden: new Set(), now: new Date(), todayISO: "2026-11-10", conversationId: 1, automationId: null } as ToolCtx;
const entry = (id: number, o: Record<string, unknown> = {}) => ({
  id, item: "Gloves", qty: 2, department: "WeldingTX", departmentLabel: "Welding TX", worker: { id: 3, empId: "E3", name: "Omar", active: true }, group: null, notes: null,
  issuedAtLabel: "", issuedAtISO: `2026-11-0${id}T08:00:00.000Z`, recordedBy: "Store", itemId: 1, uom: "PR", overLimit: null,
  delivery: { ref: `WH/OUT/${id}`, recipient: "Omar" }, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.data.mockResolvedValue({
    entries: [
      entry(1),
      entry(2, { department: "PaintingTX", departmentLabel: "Painting TX", worker: null, delivery: null }),
      entry(3, { item: "Mask", overLimit: { reason: null, note: "3 of 2 this week" } }),
    ],
    departments: { sections: [], custom: [] }, workers: [],
  });
});

describe("get_consumables", () => {
  it("reads this month so far by default, with the hand-outs over a limit and the hand-outs", async () => {
    const out = JSON.parse((await getConsumablesTool.run({}, ctx)).text);
    expect(h.data).toHaveBeenCalledWith("2026-11-01", "2026-11-10");
    expect(out).not.toHaveProperty("closeoutRead");
    expect(out.overLimit).toMatchObject([{ id: 3, item: "Mask", note: "3 of 2 this week" }]);
    expect(out.handouts.rows[0]).toMatchObject({ id: 1, worker: "E3 Omar", delivery: { ref: "WH/OUT/1", recipient: "Omar" } });
    expect(out.handouts.rows[1].delivery).toBeUndefined();
    expect(out.items).toHaveLength(2);
  });
  it("narrows by item and department, and reads only the problems when asked", async () => {
    const byItem = JSON.parse((await getConsumablesTool.run({ item: "mask" }, ctx)).text);
    expect(byItem.handouts.rows.map((r: { id: number }) => r.id)).toEqual([3]);
    expect(byItem.items).toMatchObject([{ item: "Mask", issues: 1, qty: 2 }]);
    const byDept = JSON.parse((await getConsumablesTool.run({ department: "PaintingTX" }, ctx)).text);
    expect(byDept.handouts.rows.map((r: { id: number }) => r.id)).toEqual([2]);
    // the totals follow the narrowing
    expect(byDept.items).toMatchObject([{ item: "Gloves", issues: 1, qty: 2 }]);
    const only = JSON.parse((await getConsumablesTool.run({ problemsOnly: true }, ctx)).text);
    expect(only).not.toHaveProperty("handouts");
    expect(only).not.toHaveProperty("items");
    expect(only.overLimit).toHaveLength(1);
  });
  it("refuses a period the wrong way round or too long", async () => {
    expect((await getConsumablesTool.run({ from: "2026-11-10", to: "2026-11-01" }, ctx)).ok).toBe(false);
    expect((await getConsumablesTool.run({ from: "2024-01-01", to: "2026-11-01" }, ctx)).ok).toBe(false);
  });
});
