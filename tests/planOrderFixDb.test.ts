import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ENG, type Cell } from "@/lib/tracking/engine";
import { orderOf, typedOrderFile } from "@/lib/tracking/planUpload";

// An order of the TX plan corrected and cancelled by hand against a real PostgreSQL (#400): the row changes in place
// (its BoM, then its quantity to 0), the reason is kept on its Change history row, and a change that cancels or
// corrects the model is refused without one.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("#400: an order corrected and cancelled on a real database", () => {
  let T: typeof import("@/lib/server/tracking");
  let db: typeof import("@/lib/db").prisma;
  const P = ENG.PLAN.TX, by = { id: null, name: "Test" };
  const head: Cell[][] = [[], [], []];
  const order = (): Cell[] => {
    const c: Cell[] = Array(P.key + 1).fill("");
    c[P.month] = "Dec-2026"; c[P.mo] = "PF01/MO/90001"; c[P.bom] = "14005E17M14"; c[P.qty] = 12; c[P.key] = "TX-1"; c[P.fg] = "FG-1";
    return c;
  };
  const plan = async () => (await db.trackRow.findMany({ where: { tab: "plan:TX" }, orderBy: { rowNo: "asc" } })).map((r) => r.cells as Cell[]);
  const stamp = async () => (await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime();

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    T = await import("@/lib/server/tracking");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
    await db.trackMeta.create({ data: { id: 1, rd: 46364, shift: "Shift: Day + Night", source: "file", rows: 4, engineVer: "test" } });
    await db.trackRow.createMany({ data: [...head, order()].map((cells, rowNo) => ({ tab: "plan:TX", rowNo, cells })) });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("the BoM corrected: asked why, then the row in place with the reason in Change history", async () => {
    const inp = (await T.trackingInputs())!;
    const was = orderOf(inp.plans.TX, "90001")!;
    const file = typedOrderFile({ ...was, bom: "14005E19M16" }, was);
    expect(await T.savePlanFile(file, await stamp(), by, "typed on the Plan Tracker")).toEqual({ why: "Say why the order's model is corrected." });
    expect(await T.savePlanFile(file, await stamp(), by, "typed on the Plan Tracker", { reason: "wrong BoM in the plan file" })).toEqual({ added: 0, changed: 1 });
    const row = (await plan())[3];
    expect([row[P.bom], row[P.qty], row[P.key], row[P.fg]]).toEqual(["14005E19M16", 12, "TX-1", "FG-1"]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow" }, orderBy: { id: "desc" } });
    expect([audit.subject, audit.changed, audit.reason]).toEqual(["Plan Dec-2026 PF01/MO/90001", ["BoM"], "wrong BoM in the plan file"]);
  });

  it("cancelled: quantity 0, the reason kept; a stale review refused", async () => {
    const inp = (await T.trackingInputs())!;
    const was = orderOf(inp.plans.TX, "90001")!;
    const file = typedOrderFile({ ...was, qty: 0 }, was);
    expect(await T.savePlanFile(file, await stamp(), by, "typed on the Plan Tracker", { reason: "  " })).toEqual({ why: "Say why the order is cancelled." });
    expect(await T.savePlanFile(file, 1, by, "typed on the Plan Tracker", { reason: "x" })).toEqual({ stale: true });
    expect(await T.savePlanFile(file, await stamp(), by, "typed on the Plan Tracker", { reason: "customer cancelled the SO" })).toEqual({ added: 0, changed: 1 });
    expect((await plan())[3][P.qty]).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow" }, orderBy: { id: "desc" } });
    expect([audit.changed, audit.reason]).toEqual([["Quantity"], "customer cancelled the SO"]);
    // a quantity typed again: no reason asked
    const now = orderOf((await T.trackingInputs())!.plans.TX, "90001")!;
    expect(await T.savePlanFile(typedOrderFile({ ...now, qty: 5 }, now), await stamp(), by, "typed on the Plan Tracker")).toEqual({ added: 0, changed: 1 });
  });
});
