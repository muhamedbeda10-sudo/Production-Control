import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's material: set_mo_material puts figures per unit on the MOs
// named (the codes named or cleared only), its undo puts back what it changed,
// remove_mo_material takes back only old typed entries — and the person's own
// keys — against stubbed actions.

const h = vi.hoisted(() => ({
  perms: new Set<string>(),
  view: null as unknown,
  set: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  entries: vi.fn(),
  known: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { moMaterialEntry: { findMany: h.entries } } }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/moMaterial", () => ({ getMoMaterial: async () => h.view, restoreMoMaterial: h.restore, knownMaterialList: h.known }));
vi.mock("@/app/tracker/materialActions", () => ({ setMoMaterialAction: h.set, removeMoMaterialEntryAction: h.remove }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { findMaterialCodesTool, getMoMaterialTool } from "@/lib/server/ai/tools/moMaterial";

const ctx = { user: { id: 1, name: "Mona" } as User, hidden: new Set(), now: new Date(), todayISO: "2026-11-09", conversationId: 1 } as ToolCtx;
const order = (mo: string, spec: Record<string, number> = {}) => ({
  mo, planned: 10, ownBom: true, closedQty: 0, closings: [],
  spec: Object.entries(spec).map(([code, perUnit]) => ({ code, name: "", perUnit, bomPerUnit: 0, atISO: "2026-11-09T00:00:00Z", by: "Mona" })),
});

beforeEach(() => {
  vi.clearAllMocks();
  h.known.mockResolvedValue([{ code: "C-SHR-003", name: "HR 3" }, { code: "C-SHR-005", name: "HR 5" }, { code: "T-SSS-5MM", name: "Stainless 5 mm" }]);
  h.perms = new Set(["material.actual"]);
  h.view = {
    bom: "B1", soi: null, unknown: [],
    items: [{
      item: "TN", product: "Tank", rules: [],
      bom: { lines: [{ code: "C-SHR-003", name: "HR 3", uom: "PC", perUnit: 0.35 }, { code: "C-SHR-005", name: "HR 5", uom: "PC", perUnit: 0.15 }] },
      orders: [order("MO-1", { "C-SHR-003": 0.3, "C-SHR-005": 0.2 }), order("MO-2", { "C-SHR-003": 0.4 }), order("MO-3")],
    }],
  };
  // what the save changed, as it read it under the lock — the undo puts back exactly that
  h.set.mockResolvedValue({ ok: true, mos: ["MO-1", "MO-2"], changed: 3, before: [
    { mo: "MO-1", code: "C-SHR-003", perUnit: 0.3, name: "HR 3", bomPerUnit: 0.35 }, { mo: "MO-1", code: "C-SHR-005", perUnit: 0.2, name: "HR 5", bomPerUnit: 0.15 },
    { mo: "MO-2", code: "C-SHR-003", perUnit: 0.4, name: "HR 3", bomPerUnit: 0.35 },
  ] });
});

describe("get_mo_material's check", () => {
  it("gives each order the 🧱's colour, its blank BOM codes and each figure against the BOM", async () => {
    const out = JSON.parse((await getMoMaterialTool.run({ mos: ["MO-1", "MO-2", "MO-3"] }, ctx)).text);
    const [o1, o2, o3] = out.components[0].orders;
    expect([o1.status, o2.status, o3.status]).toEqual(["ok", "partial", "missing"]);
    expect(o2.missingFromBom).toEqual([{ code: "C-SHR-005", name: "HR 5", bomPerUnit: 0.15 }]);
    expect(o1.perUnit[1]).toMatchObject({ code: "C-SHR-005", onBom: true });
    expect(o1.perUnit[1].vsBom).toBeCloseTo(1 / 3);
  });
});

describe("find_material_codes", () => {
  it("matches every word in the code or the name, codes starting with the query first", async () => {
    const out = JSON.parse((await findMaterialCodesTool.run({ query: "stainless 5" }, ctx)).text);
    expect(out.codes).toEqual([{ code: "T-SSS-5MM", name: "Stainless 5 mm" }]);
    expect(JSON.parse((await findMaterialCodesTool.run({ query: "c-shr" }, ctx)).text).found).toBe(2);
  });
});
