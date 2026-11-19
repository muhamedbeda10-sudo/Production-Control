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
import { fillMoMaterialFromBomTool, findMaterialCodesTool, getMoMaterialTool, parseBefore, removeMoMaterialTool, setMoMaterialTool, undoSetMoMaterialTool } from "@/lib/server/ai/tools/moMaterial";

const ctx = { user: { id: 1, name: "Mona" } as User, hidden: new Set(), now: new Date(), todayISO: "2026-11-09", conversationId: 1, automationId: null } as ToolCtx;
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

describe("set_mo_material", () => {
  it("sets the codes named and cleared on the MOs named, and offers to put back what it changed", async () => {
    const input = { mos: ["MO-1", "MO-2"], item: "TN", perUnit: [{ code: "c-shr-003", qty: 0.45 }], clear: ["C-SHR-005"] };
    const card = await setMoMaterialTool.describe(input, ctx);
    expect(card).toMatchObject({ title: "Tank: material per unit on 2 MOs" });
    // the MOs differ on C-SHR-003 now: the card says so
    expect((card as { changes: unknown[] }).changes).toEqual([
      { label: "C-SHR-003 per unit", before: "mixed", after: "0.45" },
      { label: "C-SHR-005 per unit", before: "mixed", after: "not set" },
    ]);
    const out = await setMoMaterialTool.execute(input, ctx);
    expect(h.set).toHaveBeenCalledWith({ mos: ["MO-1", "MO-2"], item: "TN", lines: [{ code: "C-SHR-003", value: 0.45 }, { code: "C-SHR-005", value: null }], names: {} });
    const undo = (out as unknown as { undo: { tool: string; input: { item: string; before: string } } }).undo;
    expect(undo.tool).toBe("undo_set_mo_material");
    expect(parseBefore(undo.input.before)).toEqual([
      { mo: "MO-1", code: "C-SHR-003", perUnit: 0.3, name: "HR 3", bomPerUnit: 0.35 }, { mo: "MO-1", code: "C-SHR-005", perUnit: 0.2, name: "HR 5", bomPerUnit: 0.15 },
      { mo: "MO-2", code: "C-SHR-003", perUnit: 0.4, name: "HR 3", bomPerUnit: 0.35 },
    ]);
  });

  it("refuses without the person's own key, an MO not of the BOM, a code twice or nothing to set", async () => {
    expect(await setMoMaterialTool.describe({ mos: ["MO-9"], item: "TN", perUnit: [{ code: "A-1", qty: 1 }] }, ctx)).toEqual({ error: expect.stringMatching(/MO-9/) });
    expect(await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN" }, ctx)).toEqual({ error: expect.stringMatching(/at least one/) });
    expect(await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "C-SHR-003", qty: 1 }], clear: ["c-shr-003"] }, ctx)).toEqual({ error: expect.stringMatching(/twice/) });
    h.perms.clear();
    expect(await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "C-SHR-003", qty: 1 }] }, ctx)).toEqual({ error: expect.stringMatching(/Material — actual/) });
    expect(h.set).not.toHaveBeenCalled();
  });

  it("offers no undo when nothing changed", async () => {
    h.set.mockResolvedValue({ ok: true, mos: ["MO-1"], changed: 0, before: [] });
    const out = await setMoMaterialTool.execute({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "C-SHR-003", qty: 0.3 }] }, ctx);
    expect(out).toMatchObject({ ok: true, message: expect.stringMatching(/nothing changed/) });
    expect(out).not.toHaveProperty("undo");
  });
});

describe("undo_set_mo_material", () => {
  it("puts back every figure, or refuses input it cannot read", async () => {
    const before = JSON.stringify([{ mo: "MO-1", code: "A", perUnit: 0.3 }, { mo: "MO-2", code: "A", perUnit: null }]);
    expect(await undoSetMoMaterialTool.execute({ item: "TN", before }, ctx)).toMatchObject({ ok: true });
    expect(h.restore).toHaveBeenCalledWith("TN", [{ mo: "MO-1", code: "A", perUnit: 0.3, name: "", bomPerUnit: 0 }, { mo: "MO-2", code: "A", perUnit: null, name: "", bomPerUnit: 0 }], ctx.user);
    expect(parseBefore("[{\"mo\":\"MO-1\",\"code\":\"A\",\"perUnit\":-1}]")).toBeNull();
    expect(parseBefore("not json")).toBeNull();
    h.perms.clear();
    expect(await undoSetMoMaterialTool.execute({ item: "TN", before }, ctx)).toMatchObject({ ok: false });
  });
});

describe("remove_mo_material", () => {
  it("removes live typed entries only — never a closing", async () => {
    const rows = [{ id: 9, mo: "MO-1", item: "TN", units: 12, voidedAt: null, source: "typed" }, { id: 10, mo: "MO-1", item: "TN", units: 2, voidedAt: null, source: "closed" }];
    h.entries.mockImplementation(async (a: { where: { id: { in: number[] } } }) => rows.filter((r) => a.where.id.in.includes(r.id)));
    h.remove.mockResolvedValue({ ok: true });
    // setting alone does not remove: the key of its own
    expect(await removeMoMaterialTool.describe({ ids: [9] }, ctx)).toEqual({ error: expect.stringMatching(/Material — remove an entry/) });
    h.perms.add("material.remove");
    expect(await removeMoMaterialTool.describe({ ids: [9] }, ctx)).toMatchObject({ title: "Remove 1 material entry" });
    expect(await removeMoMaterialTool.describe({ ids: [9, 10] }, ctx)).toEqual({ error: expect.stringMatching(/10/) });
    expect(await removeMoMaterialTool.execute({ ids: [9] }, ctx)).toMatchObject({ ok: true });
    expect(h.remove).toHaveBeenCalledWith(9);
  });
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

describe("set_mo_material with a substitute", () => {
  it("refuses a code that is not a material code, names a known one and warns of one never seen", async () => {
    expect(await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "steel plate!", qty: 1 }] }, ctx)).toEqual({ error: expect.stringMatching(/not a material code/) });
    const card = await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "T-SSS-5MM", qty: 0.5 }, { code: "X-NEW-1", qty: 1 }] }, ctx);
    expect((card as { summary: string }).summary).toMatch(/X-NEW-1 is on no BOM nor entry yet/);
    await setMoMaterialTool.execute({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "T-SSS-5MM", qty: 0.5 }] }, ctx);
    expect(h.set.mock.calls[0][0].names).toEqual({ "T-SSS-5MM": "Stainless 5 mm" });
  });
});

describe("fill_mo_material_from_bom", () => {
  it("fills only the blank BOM codes, each group of MOs with its own blanks, and undoes all of it", async () => {
    const input = { mos: ["MO-1", "MO-2", "MO-3"], item: "TN" };
    const card = await fillMoMaterialFromBomTool.describe(input, ctx);
    expect(card).toMatchObject({ title: "Tank: fill the blank material from the BOM on 2 MOs" });
    expect((card as { changes: unknown[] }).changes).toEqual([
      { label: "C-SHR-005 per unit · MO-2", before: "not set", after: "0.15" },
      { label: "C-SHR-003 per unit · MO-3", before: "not set", after: "0.35" },
      { label: "C-SHR-005 per unit · MO-3", before: "not set", after: "0.15" },
    ]);
    h.set.mockResolvedValueOnce({ ok: true, mos: ["MO-2"], changed: 1, before: [{ mo: "MO-2", code: "C-SHR-005", perUnit: null, name: "HR 5", bomPerUnit: 0.15 }] })
      .mockResolvedValueOnce({ ok: true, mos: ["MO-3"], changed: 2, before: [{ mo: "MO-3", code: "C-SHR-003", perUnit: null, name: "HR 3", bomPerUnit: 0.35 }, { mo: "MO-3", code: "C-SHR-005", perUnit: null, name: "HR 5", bomPerUnit: 0.15 }] });
    const out = await fillMoMaterialFromBomTool.execute(input, ctx);
    expect(h.set.mock.calls.map((c) => c[0])).toEqual([
      { mos: ["MO-2"], item: "TN", lines: [{ code: "C-SHR-005", value: 0.15 }] },
      { mos: ["MO-3"], item: "TN", lines: [{ code: "C-SHR-003", value: 0.35 }, { code: "C-SHR-005", value: 0.15 }] },
    ]);
    expect(out.ok).toBe(true);
    expect(parseBefore((out.undo!.input as { before: string }).before)).toHaveLength(3);
  });
  it("refuses with nothing blank, no BOM kept, or without the key", async () => {
    expect(await fillMoMaterialFromBomTool.describe({ mos: ["MO-1"], item: "TN" }, ctx)).toEqual({ error: expect.stringMatching(/nothing blank/) });
    (h.view as { items: { bom: unknown }[] }).items[0].bom = null;
    expect(await fillMoMaterialFromBomTool.describe({ mos: ["MO-3"], item: "TN" }, ctx)).toEqual({ error: expect.stringMatching(/no BOM kept/) });
    h.perms.clear();
    expect(await fillMoMaterialFromBomTool.describe({ mos: ["MO-3"], item: "TN" }, ctx)).toEqual({ error: expect.stringMatching(/Material — actual/) });
    expect(h.set).not.toHaveBeenCalled();
  });
});

describe("find_material_codes", () => {
  it("matches every word in the code or the name, codes starting with the query first", async () => {
    const out = JSON.parse((await findMaterialCodesTool.run({ query: "stainless 5" }, ctx)).text);
    expect(out.codes).toEqual([{ code: "T-SSS-5MM", name: "Stainless 5 mm" }]);
    expect(JSON.parse((await findMaterialCodesTool.run({ query: "c-shr" }, ctx)).text).found).toBe(2);
  });
});

describe("fill_mo_material_from_bom when a save is refused", () => {
  it("puts back the MOs it filled before and offers no undo", async () => {
    h.set.mockResolvedValueOnce({ ok: true, mos: ["MO-2"], changed: 1, before: [{ mo: "MO-2", code: "C-SHR-005", perUnit: null, name: "HR 5", bomPerUnit: 0.15 }] })
      .mockResolvedValueOnce({ ok: false, error: "Busy." });
    const out = await fillMoMaterialFromBomTool.execute({ mos: ["MO-2", "MO-3"], item: "TN" }, ctx);
    expect(out).toEqual({ ok: false, error: expect.stringMatching(/^Busy\. — nothing was filled/) });
    expect(h.restore).toHaveBeenCalledWith("TN", [{ mo: "MO-2", code: "C-SHR-005", perUnit: null, name: "HR 5", bomPerUnit: 0.15 }], ctx.user);
  });
});

describe("the code checks", () => {
  it("lets a BOM code of any form be set or cleared, and refuses a blank query", async () => {
    (h.view as { items: { bom: { lines: unknown[] } }[] }).items[0].bom.lines.push({ code: "OLD CODE 1", name: "Odd", uom: "PC", perUnit: 1 });
    expect(await setMoMaterialTool.describe({ mos: ["MO-1"], item: "TN", perUnit: [{ code: "OLD CODE 1", qty: 1 }] }, ctx)).toMatchObject({ changes: [{ label: "OLD CODE 1 per unit" }] });
    expect((await findMaterialCodesTool.run({ query: "   " }, ctx)).ok).toBe(false);
  });
});
