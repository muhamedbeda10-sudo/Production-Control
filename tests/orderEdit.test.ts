import { beforeEach, describe, expect, it, vi } from "vitest";

// "Edit order" (app/orders/actions.ts — getOrderForEdit / editOrder): the one
// place an order's own data is changed, on both lines. Each part of the form is
// written only for whom it is open; a rename moves every record filed under the
// old MO in the same transaction; a Required quantity below what is recorded is
// asked first; the Closed (Odoo) totals are written in the same transaction and
// taken back with it — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = { masterOrder: { updateMany: fn(), findMany: fn() } };
  return {
    tx,
    prisma: {
      masterOrder: { findUnique: fn(), count: fn() },
      handoverEntry: { groupBy: fn() },
      $transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)),
    },
    me: fn(),
    moTaken: fn(),
    moveOrderRecords: fn(),
    lockOrder: fn(),
    readOdooLines: fn(),
    writeOdooTotals: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({
  requirePerm: vi.fn(), requireAdmin: vi.fn(), getCurrentUser: h.me,
  hasPerm: (u: { perms?: string[] }, key: string) => !!u.perms?.includes(key),
}));
vi.mock("@/lib/server/line", () => ({ getActiveLine: vi.fn() }));
vi.mock("@/lib/server/orderDelete", () => ({ orderDeletePreview: vi.fn() }));
vi.mock("@/lib/server/orderRename", () => ({ moTaken: h.moTaken, moveOrderRecords: h.moveOrderRecords }));
vi.mock("@/lib/server/outputGuard", () => ({ lockOrder: h.lockOrder }));
vi.mock("@/lib/server/odooClosed", () => ({ readOdooLines: h.readOdooLines, writeOdooTotals: h.writeOdooTotals }));

import { editOrder, getOrderForEdit } from "@/app/orders/actions";
import { UserError } from "@/lib/server/errors";

const SEEN = new Date("2026-11-20T08:00:00.000Z");
const order = {
  id: 7, mo: "PF01/MO/100", line: "TR", bom: "12011E16M13", planQty: 10, urgent: false, soi: null, customer: "EEHC", fgCode: null, kva: "1000", rating: null,
  colorRal: null, remarks: null, product: null, secItem: null, materialsRemarks: null, ospEncloser: 0, fins: null, crcSize: null, sfm: null,
  forceItems: null, excludedItems: null, source: "import", createdAt: SEEN, updatedAt: SEEN,
};
const lvOrder = { ...order, mo: "LV/1", line: "LV", bom: "PNL-1", product: "MDB" };
// an admin follows their ticks like everyone else: this one holds every key of the form
const admin = { id: 1, name: "Sara", isAdmin: true, perms: ["tracker.qty", "tracker.components", "closeout.edit", "lv.qty", "lv.closeout"] };
const holder = (...perms: string[]) => ({ id: 2, name: "Omar", isAdmin: false, perms });
const form = (extra: Record<string, string> = {}, mo = order.mo) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ mo, newMo: mo, updatedAt: SEEN.toISOString(), bom: order.bom, planQty: "12", customer: "SEC", kva: "1000", fins: "4", ...extra })) fd.set(k, v);
  return fd;
};
const written = () => h.tx.masterOrder.updateMany.mock.calls[0]?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue(admin);
  h.prisma.masterOrder.findUnique.mockResolvedValue(order);
  h.prisma.masterOrder.count.mockResolvedValue(2);
  h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
  h.tx.masterOrder.updateMany.mockResolvedValue({ count: 1 });
  h.tx.masterOrder.findMany.mockResolvedValue([]);
  h.moTaken.mockResolvedValue([]);
  h.moveOrderRecords.mockResolvedValue(undefined);
  h.readOdooLines.mockResolvedValue([{ item: "TN", label: "Tank", closed: 3, required: 10 }]);
  h.writeOdooTotals.mockResolvedValue(1);
});

describe("getOrderForEdit", () => {
  it("reads the order, its components, its Closed figures and what is recorded — with what the account may change", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { item: "TN", dept: "Welding", _sum: { qty: 11 } }, { item: "TC", dept: "Cut", _sum: { qty: 4 } },
    ]);
    const res = await getOrderForEdit(order.mo);
    expect(res).toMatchObject({
      ok: true,
      order: { mo: order.mo, line: "TR", bom: order.bom, fins: null, updatedAt: SEEN.toISOString() },
      rights: { all: true, qty: true, specs: true, components: true, odoo: true },
      odoo: [{ item: "TN", closed: 3, required: 10 }],
      recorded: { qty: 11, item: "TN", dept: "Welding" },
      bomMates: 2,
    });
    expect(res.ok && res.components?.map((c) => c.item)).toEqual(["CF", "TC", "TN", "CB", "AR", "MB"]);
  });

  it("opens only the parts the account's keys open — and nothing without one", async () => {
    h.me.mockResolvedValue(holder("tracker.qty"));
    expect(await getOrderForEdit(order.mo)).toMatchObject({ ok: true, rights: { all: false, qty: true, specs: true, components: false, odoo: false } });
    h.me.mockResolvedValue(holder("closeout.edit"));
    expect(await getOrderForEdit(order.mo)).toMatchObject({ ok: true, rights: { all: false, qty: false, specs: false, components: false, odoo: true } });
    // the transformers' keys open nothing on a panel order — it has its own
    h.prisma.masterOrder.findUnique.mockResolvedValue(lvOrder);
    expect(await getOrderForEdit(lvOrder.mo)).toEqual({ ok: false, error: "You do not have permission to edit orders — ask the admin." });
    h.me.mockResolvedValue(holder("lv.qty", "lv.closeout"));
    expect(await getOrderForEdit(lvOrder.mo)).toMatchObject({ ok: true, components: null, rights: { all: false, qty: true, specs: false, components: false, odoo: true } });
    // an admin without the ticks: the order's fields, quantity and specs — not the components, not the Closed quantities
    h.prisma.masterOrder.findUnique.mockResolvedValue(order);
    h.me.mockResolvedValue({ ...admin, perms: [] });
    expect(await getOrderForEdit(order.mo)).toMatchObject({ ok: true, rights: { all: true, qty: true, specs: true, components: false, odoo: false } });
    h.me.mockResolvedValue(null);
    expect(await getOrderForEdit(order.mo)).toEqual({ ok: false, error: "You are not logged in — refresh the page." });
  });
});

describe("editOrder — an admin", () => {
  it("writes only what differs, on the row as it was read, and moves nothing", async () => {
    expect(await editOrder(form())).toEqual({ ok: true, mo: order.mo });
    expect(h.lockOrder).toHaveBeenCalledWith(h.tx, order.mo);
    expect(written().where).toEqual({ mo: order.mo, updatedAt: SEEN });
    expect(written().data).toEqual({ planQty: 12, customer: "SEC", fins: "4" });
    expect(h.moTaken).not.toHaveBeenCalled();
    expect(h.moveOrderRecords).not.toHaveBeenCalled();
    expect(h.writeOdooTotals).not.toHaveBeenCalled();
  });

  it("leaves the order — and its history — alone when nothing changed", async () => {
    expect(await editOrder(form({ planQty: "10", customer: "EEHC", fins: "" }))).toEqual({ ok: true, mo: order.mo });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("renames the order and moves its records with it, in one transaction", async () => {
    expect(await editOrder(form({ newMo: " PF01/MO/200 " }))).toEqual({ ok: true, mo: "PF01/MO/200" });
    expect(h.moTaken).toHaveBeenCalledWith("PF01/MO/200");
    expect(written().data).toMatchObject({ mo: "PF01/MO/200" });
    expect(h.moveOrderRecords).toHaveBeenCalledWith(h.tx, order.mo, "PF01/MO/200");
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("refuses an MO already in use, naming what holds it, and writes nothing", async () => {
    h.moTaken.mockResolvedValue(["an order in the registry", "3 Daily log entries"]);
    expect(await editOrder(form({ newMo: "PF01/MO/300" }))).toEqual({ ok: false, error: "PF01/MO/300 is already in use: an order in the registry, 3 Daily log entries. Pick another MO." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a save on a row someone else changed meanwhile — and then moves nothing", async () => {
    h.tx.masterOrder.updateMany.mockResolvedValue({ count: 0 });
    expect(await editOrder(form({ newMo: "PF01/MO/200" }))).toEqual({ ok: false, error: "This order was changed by someone else meanwhile — reload and try again." });
    expect(h.moveOrderRecords).not.toHaveBeenCalled();
    // the form's stamp is older than the row: refused before anything is opened
    h.prisma.$transaction.mockClear();
    expect(await editOrder(form({ updatedAt: new Date("2026-11-20T07:00:00.000Z").toISOString() }))).toEqual({ ok: false, error: "This order was changed by someone else meanwhile — reload and try again." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a bad MO, an empty BOM, a bad quantity, an over-long spec and a broken page, writing nothing", async () => {
    expect(await editOrder(form({ newMo: "PF01/MO/1,PF01/MO/2" }))).toEqual({ ok: false, error: "The MO cannot hold a comma or a line break." });
    expect(await editOrder(form({ newMo: "  " }))).toEqual({ ok: false, error: "The MO cannot be empty." });
    expect(await editOrder(form({ bom: " " }))).toEqual({ ok: false, error: "The BOM cannot be empty." });
    expect(await editOrder(form({ planQty: "-1" }))).toEqual({ ok: false, error: "Required quantity must be a whole number, 0 or more." });
    expect(await editOrder(form({ planQty: "2.5" }))).toEqual({ ok: false, error: "Required quantity must be a whole number, 0 or more." });
    expect(await editOrder(form({ fins: "x".repeat(41) }))).toEqual({ ok: false, error: "Keep Fins under 40 characters." });
    expect(await editOrder(form({ updatedAt: "" }))).toEqual({ ok: false, error: "This page is out of date — reload and try again." });
    h.me.mockResolvedValue(null);
    expect(await editOrder(form())).toEqual({ ok: false, error: "You are not logged in — refresh the page." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("asks before the Required quantity goes below what is already recorded", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ item: "TN", dept: "Welding", _sum: { qty: 9 } }]);
    const refused = await editOrder(form({ planQty: "6" }));
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/^9 × TN are already recorded at Welding — more than the 6 required\..* Confirm the lower quantity to save it\.$/);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(await editOrder(form({ planQty: "6", confirmLower: "true" }))).toEqual({ ok: true, mo: order.mo });
    expect(written().data).toMatchObject({ planQty: 6 });
    // not below what is recorded: nothing to ask
    h.tx.masterOrder.updateMany.mockClear();
    expect(await editOrder(form({ planQty: "9" }))).toEqual({ ok: true, mo: order.mo });
  });

  it("sets which components the order needs, against the KVA rule", async () => {
    expect(await editOrder(form({ planQty: "10", customer: "EEHC", fins: "", components: "CF,TC,TN" }))).toEqual({ ok: true, mo: order.mo });
    expect(Object.keys(written().data).sort()).toEqual(expect.arrayContaining(["excludedItems"]));
    expect(await editOrder(form({ components: "" }))).toEqual({ ok: false, error: "An order needs at least one component." });
    expect(await editOrder(form({ components: "CF,XX" }))).toEqual({ ok: false, error: "Invalid component." });
  });

  it("puts the transformer's specs on every MO of the BOM that differs — Fins stays each MO's own", async () => {
    h.tx.masterOrder.findMany.mockResolvedValue([
      { mo: "PF01/MO/101", colorRal: "7035", crcSize: null, sfm: null }, { mo: "PF01/MO/102", colorRal: "7033", crcSize: "2", sfm: null },
    ]);
    expect(await editOrder(form({ colorRal: "7033", crcSize: "2", specAll: "true" }))).toEqual({ ok: true, mo: order.mo });
    const mates = h.tx.masterOrder.updateMany.mock.calls[1][0];
    expect(mates).toEqual({ where: { mo: { in: ["PF01/MO/101"] } }, data: { colorRal: "7033", crcSize: "2", sfm: null } });
  });
});

describe("editOrder — the Closed (Odoo) quantities", () => {
  it("writes the typed totals in the order's transaction, under the MO its records still carry", async () => {
    expect(await editOrder(form({ newMo: "PF01/MO/200", odoo_TN: "5", odooBase_TN: "3" }))).toEqual({ ok: true, mo: "PF01/MO/200" });
    const [tx, o, typed, by] = h.writeOdooTotals.mock.calls[0];
    expect(tx).toBe(h.tx);
    expect(o).toMatchObject({ mo: order.mo, planQty: 12 });
    expect(typed).toEqual([{ item: "TN", base: 3, total: 5 }]);
    expect(by).toBe("Sara");
    // before the rename moves the order's records
    expect(h.writeOdooTotals.mock.invocationCallOrder[0]).toBeLessThan(h.moveOrderRecords.mock.invocationCallOrder[0]);
  });

  it("a total alone is saved without touching the order's row", async () => {
    h.me.mockResolvedValue(holder("closeout.edit"));
    expect(await editOrder(form({ odoo_TN: "5", odooBase_TN: "3" }))).toEqual({ ok: true, mo: order.mo });
    expect(h.writeOdooTotals).toHaveBeenCalledTimes(1);
    expect(h.tx.masterOrder.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a bad total or a form that lost the figure it showed", async () => {
    expect(await editOrder(form({ odoo_TN: "-2", odooBase_TN: "3" }))).toEqual({ ok: false, error: "TN: the closed quantity must be a number, 0 or more." });
    expect(await editOrder(form({ odoo_TN: "5" }))).toEqual({ ok: false, error: "This page is out of date — reload and try again." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("gives the reason back when the totals are refused — the transaction rolls back with it", async () => {
    h.writeOdooTotals.mockRejectedValue(new UserError("Tank: the closed quantity is now 4, not the 3 on your screen — someone closed meanwhile. Reload and type it again."));
    expect(await editOrder(form({ odoo_TN: "5", odooBase_TN: "3" }))).toEqual({ ok: false, error: "Tank: the closed quantity is now 4, not the 3 on your screen — someone closed meanwhile. Reload and type it again." });
    expect(h.tx.masterOrder.updateMany).not.toHaveBeenCalled();
  });
});

describe("editOrder — each part of the form by its own key", () => {
  it("the order-quantity key writes the Required quantity and the specs, nothing else", async () => {
    h.me.mockResolvedValue(holder("tracker.qty"));
    expect(await editOrder(form({ newMo: "PF01/MO/999", bom: "OTHER", components: "CF", odoo_TN: "9", odooBase_TN: "3" }))).toEqual({ ok: true, mo: order.mo });
    expect(written().data).toEqual({ planQty: 12, fins: "4" });
    expect(h.moTaken).not.toHaveBeenCalled();
    expect(h.writeOdooTotals).not.toHaveBeenCalled();
  });

  it("the components key writes only the components; the Close-out key only the Closed totals", async () => {
    h.me.mockResolvedValue(holder("tracker.components"));
    expect(await editOrder(form({ components: "CF,TC,TN" }))).toEqual({ ok: true, mo: order.mo });
    expect(written().data).not.toHaveProperty("planQty");
    expect(written().data).not.toHaveProperty("customer");
    expect(written().data).toHaveProperty("excludedItems");
  });

  it("a panel order: its own keys, no specs and no components", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue(lvOrder);
    h.me.mockResolvedValue(holder("tracker.qty", "tracker.components", "closeout.edit"));
    expect(await editOrder(form({}, lvOrder.mo))).toEqual({ ok: false, error: "You do not have permission to edit orders — ask the admin." });
    h.me.mockResolvedValue(holder("lv.qty"));
    expect(await editOrder(form({ components: "CF", fins: "9" }, lvOrder.mo))).toEqual({ ok: true, mo: lvOrder.mo });
    expect(written().data).toEqual({ planQty: 12 });
  });
});
