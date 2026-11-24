import { beforeEach, describe, expect, it, vi } from "vitest";

// "Edit order" from the Plan Tracker's right-click (app/orders/actions.ts —
// editOrder): every field at once, the MO included. A rename moves every
// record filed under the old MO in the same transaction and never merges
// into an MO already in use — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = { masterOrder: { updateMany: fn() } };
  return {
    tx,
    prisma: {
      masterOrder: { findUnique: fn(), updateMany: fn() },
      $transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)),
    },
    guard: fn(),
    moTaken: fn(),
    moveOrderRecords: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ requirePerm: h.guard, requireAdmin: h.guard, getCurrentUser: vi.fn(), hasPerm: () => true }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: vi.fn() }));
vi.mock("@/lib/server/orderDelete", () => ({ orderDeletePreview: vi.fn() }));
vi.mock("@/lib/server/orderRename", () => ({ moTaken: h.moTaken, moveOrderRecords: h.moveOrderRecords }));

import { editOrder, getOrderForEdit } from "@/app/orders/actions";

const SEEN = new Date("2026-11-20T08:00:00.000Z");
const order = {
  id: 7, mo: "PF01/MO/100", line: "TR", bom: "12011E16M13", planQty: 10, urgent: false, soi: null, customer: "EEHC", fgCode: null, kva: "1000", rating: null,
  colorRal: null, remarks: null, product: null, secItem: null, materialsRemarks: null, ospEncloser: 0, fins: null, crcSize: null, sfm: null,
  source: "import", createdAt: SEEN, updatedAt: SEEN,
};
const form = (extra: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ mo: order.mo, newMo: order.mo, updatedAt: SEEN.toISOString(), bom: order.bom, planQty: "12", customer: "SEC", kva: "1000", fins: "4", ...extra })) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.guard.mockResolvedValue({ user: { id: 1, name: "Sara", isAdmin: true } });
  h.prisma.masterOrder.findUnique.mockResolvedValue(order);
  h.tx.masterOrder.updateMany.mockResolvedValue({ count: 1 });
  h.moTaken.mockResolvedValue([]);
  h.moveOrderRecords.mockResolvedValue(undefined);
});

describe("getOrderForEdit", () => {
  it("reads the order with every field and the moment it was written — admins only", async () => {
    const res = await getOrderForEdit(order.mo);
    expect(res).toMatchObject({ ok: true, order: { mo: order.mo, line: "TR", bom: order.bom, fins: null, updatedAt: SEEN.toISOString() } });
    h.guard.mockResolvedValue({ error: "Admins only." });
    expect(await getOrderForEdit(order.mo)).toEqual({ ok: false, error: "Admins only." });
  });
});

describe("editOrder", () => {
  it("saves every field on the row as it was read, the tracker's specs too, and moves nothing", async () => {
    expect(await editOrder(form())).toEqual({ ok: true, mo: order.mo });
    const call = h.tx.masterOrder.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ mo: order.mo, updatedAt: SEEN });
    expect(call.data).toMatchObject({ bom: order.bom, planQty: 12, customer: "SEC", kva: "1000", fins: "4", crcSize: null, urgent: false });
    expect(call.data).not.toHaveProperty("mo");
    expect(h.moTaken).not.toHaveBeenCalled();
    expect(h.moveOrderRecords).not.toHaveBeenCalled();
  });

  it("renames the order and moves its records with it, in one transaction", async () => {
    expect(await editOrder(form({ newMo: " PF01/MO/200 " }))).toEqual({ ok: true, mo: "PF01/MO/200" });
    expect(h.moTaken).toHaveBeenCalledWith("PF01/MO/200");
    expect(h.tx.masterOrder.updateMany.mock.calls[0][0].data).toMatchObject({ mo: "PF01/MO/200" });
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
  });

  it("refuses a bad MO, an empty BOM, a broken page and a non-admin, writing nothing", async () => {
    expect(await editOrder(form({ newMo: "PF01/MO/1,PF01/MO/2" }))).toEqual({ ok: false, error: "The MO cannot hold a comma or a line break." });
    expect(await editOrder(form({ newMo: "  " }))).toEqual({ ok: false, error: "The MO cannot be empty." });
    expect(await editOrder(form({ bom: " " }))).toEqual({ ok: false, error: "The BOM cannot be empty." });
    expect(await editOrder(form({ fins: "x".repeat(41) }))).toEqual({ ok: false, error: "Keep Fins under 40 characters." });
    expect(await editOrder(form({ updatedAt: "" }))).toEqual({ ok: false, error: "This page is out of date — reload and try again." });
    h.guard.mockResolvedValue({ error: "Admins only." });
    expect(await editOrder(form())).toEqual({ ok: false, error: "Admins only." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });
});
