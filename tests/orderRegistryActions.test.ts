import { beforeEach, describe, expect, it, vi } from "vitest";

// The Orders Registry's own actions (app/orders/actions.ts): the
// monthly import says which orders it closed, and a row edit only lands on
// the row as it was read — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = { worklistPush: { deleteMany: fn(), createMany: fn() } };
  return {
    tx,
    prisma: {
      masterOrder: { findUnique: fn(), findMany: fn(), update: fn(), updateMany: fn() },
      handoverEntry: { groupBy: fn() },
      $transaction: vi.fn(async (f: ((t: typeof tx) => Promise<unknown>) | Promise<unknown>[]) => (typeof f === "function" ? f(tx) : Promise.all(f))),
    },
    guard: fn(),
    me: fn(),
    getActiveLine: fn(),
    importMonthlyPlan: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ requirePerm: h.guard, requireAdmin: h.guard, getCurrentUser: h.me, hasPerm: (u: { perms: string[] }, key: string) => !u.perms || u.perms.includes(key) }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.getActiveLine }));
vi.mock("@/lib/server/orderDelete", () => ({ orderDeletePreview: vi.fn() }));
vi.mock("@/lib/server/importMonthly", () => ({ importMonthlyPlan: h.importMonthlyPlan }));

import { decidePlanQty, importMonthlyAction, pushOrderToWorklist, setOrderHold, setOrderPriority, setOrderQty, setOrderStatus, updateOrder } from "@/app/orders/actions";

const SEEN = new Date("2026-10-20T08:00:00.000Z");
const order = {
  mo: "SF01/MO/1", bom: "12011E16M13", planQty: 10, urgent: false, soi: null, customer: "EEHC", fgCode: null, kva: "1000", rating: null,
  colorRal: null, remarks: null, product: null, secItem: null, materialsRemarks: null, ospEncloser: 0, updatedAt: SEEN,
};
const editForm = (extra: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ mo: order.mo, bom: order.bom, planQty: "12", customer: "SEC", kva: "1000", ...extra })) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.guard.mockResolvedValue({ user: { id: 1, name: "Sara", isAdmin: true } });
  h.getActiveLine.mockResolvedValue("TR");
  h.tx.worklistPush.deleteMany.mockResolvedValue({ count: 0 });
  h.prisma.masterOrder.updateMany.mockResolvedValue({ count: 1 });
  h.prisma.masterOrder.findUnique.mockResolvedValue(order);
});

describe("importMonthlyAction", () => {
  const importForm = (preview = false) => {
    const fd = new FormData();
    fd.set("file", new File([new Uint8Array([1, 2, 3])], "plan.xlsx"));
    fd.set("month", "2026-10");
    fd.set("missing", "takeOut");
    if (preview) fd.set("preview", "on");
    return fd;
  };

  it("hands back what the import did, the orders it took out included", async () => {
    h.importMonthlyPlan.mockResolvedValue({
      ok: true, added: 3, updatedMos: 1, preview: false,
      removed: [{ mo: "SF01/MO/7", action: "closed" }, { mo: "SF01/MO/8", action: "deleted" }, { mo: "SF01/MO/9", action: "closed" }],
    });
    expect(await importMonthlyAction(importForm())).toMatchObject({ ok: true, added: 3, removed: [{ mo: "SF01/MO/7" }, { mo: "SF01/MO/8" }, { mo: "SF01/MO/9" }] });
  });

  it("refuses a sheet the form sent under the other line than the page's address", async () => {
    h.getActiveLine.mockResolvedValue("TR");
    const fd = importForm();
    fd.set("line", "LV");
    expect(await importMonthlyAction(fd)).toEqual({ ok: false, error: "This form was for LV Panels, but the page is now on Transformers. Reload the page and import again." });
    expect(h.importMonthlyPlan).not.toHaveBeenCalled();
  });

  it("imports when the form's line is the page's", async () => {
    h.getActiveLine.mockResolvedValue("TR");
    h.importMonthlyPlan.mockResolvedValue({ ok: true, added: 1, updatedMos: 0, preview: true, removed: [] });
    const fd = importForm(true);
    fd.set("line", "TR");
    expect(await importMonthlyAction(fd)).toMatchObject({ ok: true });
    expect(h.importMonthlyPlan).toHaveBeenCalled();
  });
});

describe("updateOrder", () => {
  it("writes only while the row still reads as the form saw it", async () => {
    expect(await updateOrder(editForm({ updatedAt: SEEN.toISOString() }))).toEqual({ ok: true });
    expect(h.prisma.masterOrder.updateMany).toHaveBeenCalledTimes(1);
    const call = h.prisma.masterOrder.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ mo: order.mo, updatedAt: SEEN });
    expect(call.data).toMatchObject({ bom: order.bom, planQty: 12, customer: "SEC", kva: "1000", urgent: false, remarks: null });
    expect(h.prisma.masterOrder.update).not.toHaveBeenCalled();
  });

  it("refuses a save from a row someone else changed meanwhile", async () => {
    h.prisma.masterOrder.updateMany.mockResolvedValue({ count: 0 });
    expect(await updateOrder(editForm({ updatedAt: new Date("2026-10-20T07:00:00.000Z").toISOString() }))).toEqual({
      ok: false,
      error: "This order was changed by someone else meanwhile — reload and try again.",
    });
    expect(h.prisma.masterOrder.update).not.toHaveBeenCalled();
    // a form whose stamp is not a date is from a broken page: refused, nothing written
    h.prisma.masterOrder.updateMany.mockClear();
    expect(await updateOrder(editForm({ updatedAt: "yesterday" }))).toEqual({ ok: false, error: "This page is out of date — reload and try again." });
    expect(h.prisma.masterOrder.updateMany).not.toHaveBeenCalled();
  });

  it("refuses an over-long text field in the planner's words, writing nothing", async () => {
    expect(await updateOrder(editForm({ materialsRemarks: "x".repeat(401) }))).toEqual({ ok: false, error: "Keep Materials remarks under 400 characters." });
    expect(h.prisma.masterOrder.updateMany).not.toHaveBeenCalled();
  });

  it("a form without the stamp (an older page) writes as before", async () => {
    expect(await updateOrder(editForm())).toEqual({ ok: true });
    expect(h.prisma.masterOrder.updateMany.mock.calls[0][0].where).toEqual({ mo: order.mo });
  });
});

describe("pushOrderToWorklist", () => {
  const pushForm = () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ mo: "P1", dept: "Cut", qtyTC: "3" })) fd.set(k, v);
    return fd;
  };
  const open = (o: Record<string, unknown>) => ({ ...order, mo: "P1", status: "open", line: "TR", ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, includedItems: null, ...o });

  it("refuses an LV panel order and writes no push", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue(open({ line: "LV" }));
    expect(await pushOrderToWorklist(pushForm())).toEqual({ ok: false, error: "MO P1 is an LV panel order — panels are not pushed to the transformer worklists." });
    expect(h.guard).toHaveBeenCalledWith("tracker.push");
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.tx.worklistPush.deleteMany).not.toHaveBeenCalled();
    expect(h.tx.worklistPush.createMany).not.toHaveBeenCalled();
  });

  it("pushes a transformer order's pieces (the same form, so the refusal above is the line's)", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue(open({}));
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ item: "TC", _sum: { qty: 2 } }]);
    expect(await pushOrderToWorklist(pushForm())).toEqual({ ok: true });
    expect(h.tx.worklistPush.deleteMany).toHaveBeenCalledWith({ where: { dept: "Cut", mo: "P1" } });
    expect(h.tx.worklistPush.createMany).toHaveBeenCalledWith({
      data: [{ dept: "Cut", bom: "12011E16M13", mo: "P1", item: "TC", qty: 3, baseDone: 2, createdBy: "Sara" }],
    });
  });
});

describe("setOrderHold — a hold stops every record on the order, so a release must reach it", () => {
  const form = (fields: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); return fd; };
  const at = new Date("2026-11-10T08:00:00Z");

  it("puts only the open orders on hold", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([{ mo: "A", status: "open", line: "TR", holdAt: null }, { mo: "B", status: "closed", line: "TR", holdAt: null }]);
    expect(await setOrderHold(form({ mos: "A,B", hold: "true", note: "no steel" }))).toEqual({ ok: true });
    expect(h.prisma.masterOrder.updateMany).toHaveBeenCalledWith({ where: { mo: { in: ["A"] } }, data: { holdAt: expect.any(Date), holdNote: "no steel", holdBy: "Sara" } });
  });

  it("a release also lifts the hold of an order closed since, and leaves a closed order that was never held alone", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([{ mo: "A", status: "closed", line: "TR", holdAt: at }, { mo: "B", status: "closed", line: "TR", holdAt: null }, { mo: "C", status: "open", line: "TR", holdAt: at }]);
    expect(await setOrderHold(form({ mos: "A,B,C", hold: "false" }))).toEqual({ ok: true });
    expect(h.prisma.masterOrder.updateMany).toHaveBeenCalledWith({ where: { mo: { in: ["A", "C"] } }, data: { holdAt: null, holdNote: null, holdBy: null } });
  });
});

describe("setOrderStatus — closing and reopening by hand", () => {
  const form = (status: string, mos = "SF01/MO/1") => {
    const fd = new FormData();
    fd.set("mos", mos);
    fd.set("status", status);
    return fd;
  };
  it("reopens and closes every MO it is given in one write", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([{ mo: "SF01/MO/1", line: "TR" }, { mo: "SF01/MO/2", line: "TR" }]);
    await setOrderStatus(form("open", "SF01/MO/1,SF01/MO/2"));
    expect(h.prisma.masterOrder.updateMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { mo: { in: ["SF01/MO/1", "SF01/MO/2"] } }, data: { status: "open", closedAt: null, autoCloseOff: false, autoClosedAt: null } },
    ]);

    h.prisma.masterOrder.updateMany.mockClear();
    await setOrderStatus(form("closed"));
    expect(h.prisma.masterOrder.updateMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { mo: { in: ["SF01/MO/1", "SF01/MO/2"] } }, data: { status: "closed", closedAt: expect.any(Date), autoCloseOff: false, autoClosedAt: null } },
    ]);
  });
});

describe("an order's quantity and priority — each line by its own key", () => {
  const form = (o: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(o)) fd.set(k, v);
    return fd;
  };
  const refuse = (keys: string[]) => h.guard.mockImplementation(async (key: string) => (keys.includes(key) ? { user: { id: 1 } } : { error: "You do not have permission for this action — ask the admin." }));

  it("a panel order's quantity needs lv.qty, a transformer's tracker.qty", async () => {
    h.prisma.masterOrder.update.mockResolvedValue({});
    h.prisma.masterOrder.findUnique.mockResolvedValue({ ...order, mo: "LV/1", line: "LV" });
    refuse(["tracker.qty"]);
    expect(await setOrderQty(form({ mo: "LV/1", qty: "5" }))).toMatchObject({ ok: false });
    expect(h.guard).toHaveBeenLastCalledWith("lv.qty");
    expect(h.prisma.masterOrder.update).not.toHaveBeenCalled();
    refuse(["lv.qty"]);
    expect(await setOrderQty(form({ mo: "LV/1", qty: "5" }))).toEqual({ ok: true });
    expect(h.prisma.masterOrder.update).toHaveBeenCalledWith({ where: { mo: "LV/1" }, data: { planQty: 5 } });
    // the panels' key opens nothing on a transformer's order
    h.prisma.masterOrder.findUnique.mockResolvedValue({ ...order, line: "TR" });
    expect(await setOrderQty(form({ mo: order.mo, qty: "5" }))).toMatchObject({ ok: false });
    expect(h.guard).toHaveBeenLastCalledWith("tracker.qty");
  });

  it("flags priority only with the key of every line among the orders", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([{ line: "LV" }]);
    refuse(["tracker.priority"]);
    expect(await setOrderPriority(form({ mos: "LV/1,LV/2", priority: "true" }))).toMatchObject({ ok: false });
    expect(h.prisma.masterOrder.updateMany).not.toHaveBeenCalled();
    refuse(["lv.priority"]);
    expect(await setOrderPriority(form({ mos: "LV/1,LV/2", priority: "true" }))).toEqual({ ok: true });
    expect(h.prisma.masterOrder.updateMany).toHaveBeenCalledWith({ where: { mo: { in: ["LV/1", "LV/2"] } }, data: { priority: true } });
    // both lines among them: both keys
    h.prisma.masterOrder.findMany.mockResolvedValue([{ line: "LV" }, { line: "TR" }]);
    expect(await setOrderPriority(form({ mos: "LV/1,SF01/MO/1", priority: "false" }))).toMatchObject({ ok: false });
  });

  it("answers a held-back quantity with the order's own line's qty or import key", async () => {
    const pending = [{ mo: "LV/1", pendingPlanQty: 8, line: "LV" }];
    h.prisma.masterOrder.findMany.mockResolvedValue(pending);
    h.prisma.masterOrder.update.mockResolvedValue({});
    // the transformers' qty key alone does not decide a panel order's quantity
    h.me.mockResolvedValue({ id: 1, perms: ["tracker.qty"] });
    expect(await decidePlanQty(form({ decision: "use", mos: "LV/1" }))).toMatchObject({ ok: false });
    expect(h.prisma.masterOrder.update).not.toHaveBeenCalled();
    for (const key of ["lv.qty", "lv.import"]) {
      h.me.mockResolvedValue({ id: 1, perms: [key] });
      expect(await decidePlanQty(form({ decision: "use", mos: "LV/1" })), key).toMatchObject({ ok: true, done: 1 });
    }
  });
});
