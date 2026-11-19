import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- who may correct the Daily log --------------------------------------------
// The Daily log is the record of what the floor recorded: output is recorded
// on the departments' worklists alone, and a supervisor takes a mistake back
// there (a minus on the weekly plan). A row of the log is edited, re-dated or
// deleted by an admin only — whatever stage keys an account holds. These drive
// the real actions through the REAL guard — the session, the account's ticks —
// with only the cookie jar and the database standing in.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      session: { findUnique: fn() },
      handoverEntry: { findUnique: fn(), findMany: fn(), updateMany: fn() },
      masterOrder: { findUnique: fn() },
      plan: { findUnique: fn() },
      returnEntry: { findMany: fn(), findFirst: fn() },
      $transaction: fn(),
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "session-token" }) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: async () => null, recheckChainLocked: async () => {}, ChainRefused: class extends Error {}, lockOrder: async () => {}, lockOrders: async () => {}, orderLockKey: (r: { mo?: string | null; bom: string }) => (r.mo ?? "").trim() || `bom:${r.bom}`, sameTotal: (a: number, b: number) => Math.abs(a - b) < 1e-6 }));

vi.mock("@/lib/server/closeoutMirror", () => ({ mirrorLedgerToCloseoutLog: async () => {}, syncMirroredCloseoutLog: async () => ({ stuck: 0, closedMos: [] }), closedOnCloseoutNotice: () => undefined }));
vi.mock("@/lib/server/takeBack", () => ({ settleBoxRowsOf: async () => {}, takeBackRecorded: async () => {} }));

import { bulkDeleteHandover, bulkSetHandoverDate, bulkSetHandoverShift, deleteHandover, updateHandover } from "@/app/handover/actions";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** Signed in as an account holding exactly these keys — no admin, no owner. */
function holding(...keys: string[]) {
  h.prisma.session.findUnique.mockResolvedValue({
    expiresAt: new Date(Date.now() + 86_400_000),
    user: { id: 1, name: "tester", isAdmin: false, isOwner: false, perms: keys.join(","), hiddenTabs: "", active: true },
  });
}

/** Signed in as an admin. */
function admin() {
  h.prisma.session.findUnique.mockResolvedValue({
    expiresAt: new Date(Date.now() + 86_400_000),
    user: { id: 2, name: "admin", isAdmin: true, isOwner: false, perms: "", hiddenTabs: "", active: true },
  });
}

const NO = { ok: false, error: "You do not have permission for this action — ask the admin." };

/** A panel's row on the log, at one stage. */
const panelRow = (dept: string, id = 7) => ({ id, date: new Date("2026-10-05"), dept, bom: "FG-LV-1", mo: "MO-LV", item: "PNL", qty: 4, note: null, planNo: 1 });

/** Every ledger write the actions made, in order. */
const writes: string[] = [];
/** What each update wrote, and on which rows. */
const updates: { where: unknown; data: Record<string, unknown> }[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  updates.length = 0;
  h.prisma.$transaction.mockImplementation((body: (tx: unknown) => Promise<unknown>) =>
    body({
      handoverEntry: {
        create: async () => { writes.push("create"); return { id: 99 }; },
        update: async (a: { where: unknown; data: Record<string, unknown> }) => { writes.push("update"); updates.push(a); },
        delete: async () => { writes.push("delete"); },
        deleteMany: async () => { writes.push("deleteMany"); },
        updateMany: async (a: { where: unknown; data: Record<string, unknown> }) => { writes.push("updateMany"); updates.push(a); return { count: 2 }; },
      },
      returnEntry: { deleteMany: async () => ({ count: 0 }) },
    })
  );
  h.prisma.handoverEntry.updateMany.mockImplementation(async () => { writes.push("updateMany"); return { count: 2 }; });
  // none of these rows is a return's
  h.prisma.returnEntry.findMany.mockResolvedValue([]);
});

describe("a row of the Daily log is corrected by an admin only", () => {
  it.each([
    // a panel's stage with its LV key, and a transformer's with its department's
    ["a panel's Punching row", panelRow("Punching"), "lv.punching"],
    ["a panel's Welding row", panelRow("Welding"), "lv.welding"],
    ["a transformer's Welding row", { ...panelRow("Welding"), bom: "25301", mo: "MO/1", item: "TN" }, "welding.edit"],
    ["a transformer's Painting row", { ...panelRow("Painting"), bom: "25301", mo: "MO/1", item: "TC" }, "painting.edit"],
  ])("%s: not with the stage's own key, only as an admin", async (_what, row, key) => {
    h.prisma.handoverEntry.findUnique.mockResolvedValue(row);

    holding(key);
    expect(await updateHandover(form({ id: "7", qty: "3" }))).toEqual(NO);
    expect(await deleteHandover(form({ id: "7" }))).toEqual(NO);
    expect(writes).toEqual([]);

    admin();
    expect(await updateHandover(form({ id: "7", qty: "3" }))).toEqual({ ok: true });
    expect(await deleteHandover(form({ id: "7" }))).toEqual({ ok: true });
    expect(writes).toEqual(["update", "delete"]);
  });

  it("keeps a panel whole — a fraction is refused before any write, even for an admin", async () => {
    h.prisma.handoverEntry.findUnique.mockResolvedValue(panelRow("Punching"));
    admin();
    expect(await updateHandover(form({ id: "7", qty: "2.5" }))).toEqual({ ok: false, error: "Panels are recorded by the piece — enter a whole number." });
    expect(writes).toEqual([]);
    expect(await updateHandover(form({ id: "7", qty: "2" }))).toEqual({ ok: true });
    expect(writes).toEqual(["update"]);
  });

  it("is re-dated and deleted in bulk only by an admin", async () => {
    h.prisma.handoverEntry.findMany.mockResolvedValue([panelRow("Welding", 7), panelRow("Painting", 8)]);
    const selection = form({ ids: "7,8", date: "2026-10-06" });
    holding("lv.welding", "lv.painting", "welding.edit", "painting.edit");
    expect(await bulkSetHandoverDate(selection)).toEqual(NO);
    expect(await bulkDeleteHandover(selection)).toEqual(NO);
    expect(writes).toEqual([]);
    admin();
    expect(await bulkSetHandoverDate(selection)).toEqual({ ok: true, updated: 2 });
    expect(await bulkDeleteHandover(selection)).toEqual({ ok: true, deleted: 2 });
    // re-dating groups the rows by their resulting note (both carry none here), so one write
    expect(writes).toEqual(["updateMany", "deleteMany"]);
  });
});

describe("the shift a row's pieces were made on is the admin's to correct", () => {
  const weld = (id: number, shift: string | null, dept = "Welding") => ({ ...panelRow(dept, id), bom: "25301", mo: "MO/1", item: "TN", shift });

  it("sets a row's shift with its edit, clears it, and leaves it alone when the form does not name it", async () => {
    admin();
    h.prisma.handoverEntry.findUnique.mockResolvedValue(weld(7, "S9"));
    expect(await updateHandover(form({ id: "7", qty: "4", shift: "S11" }))).toEqual({ ok: true });
    expect(await updateHandover(form({ id: "7", qty: "4", shift: "none" }))).toEqual({ ok: true });
    expect(await updateHandover(form({ id: "7", qty: "4" }))).toEqual({ ok: true });
    expect(await updateHandover(form({ id: "7", qty: "4", shift: "S9" }))).toEqual({ ok: true });
    expect(updates.map((u) => ("shift" in u.data ? u.data.shift : "kept"))).toEqual(["S11", null, "kept", "kept"]);
    expect(await updateHandover(form({ id: "7", qty: "4", shift: "evening" }))).toEqual({ ok: false, error: "Choose the day or the night shift." });
  });

  it("puts the ticked rows on one shift — an admin only, the rows already on it and Delivered left as they are", async () => {
    h.prisma.handoverEntry.findMany.mockResolvedValue([weld(7, "S9"), weld(8, null), weld(9, "S11"), weld(10, "S9", "Delivered")]);
    const selection = form({ ids: "7,8,9,10", shift: "S11" });
    holding("welding.edit", "painting.edit");
    expect(await bulkSetHandoverShift(selection)).toEqual(NO);
    expect(writes).toEqual([]);
    admin();
    expect(await bulkSetHandoverShift(selection)).toEqual({ ok: true, updated: 2 });
    expect(updates).toEqual([{ where: { id: { in: [7, 8] } }, data: { shift: "S11", note: "edited by admin" } }]);
    // nothing to change, and a shift that is none
    h.prisma.handoverEntry.findMany.mockResolvedValue([weld(9, "S11")]);
    expect(await bulkSetHandoverShift(form({ ids: "9", shift: "S11" }))).toEqual({ ok: false, error: "The selected rows are on the night shift already." });
    expect(await bulkSetHandoverShift(form({ ids: "9", shift: "" }))).toEqual({ ok: false, error: "Choose the day or the night shift." });
    expect(await bulkSetHandoverShift(form({ ids: "9", shift: "none" }))).toEqual({ ok: true, updated: 1 });
    expect(updates.at(-1)?.data).toMatchObject({ shift: null });
  });
});
