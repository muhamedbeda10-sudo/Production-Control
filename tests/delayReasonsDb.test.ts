import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MOF_COLS } from "@/lib/tracking/engine/inputs/tables";

// One reason for several late orders at once (ADR 0134) on a real PostgreSQL: all of them or none, the same press twice
// adds nothing, an order no longer late is refused by name, each note in Change history. An order of each line.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
const DAY = "2026-12-08", RD = 46364;
const KEYS = ["MO-1 | S1", "MO-2 | S2", "MO-3 | S3"], LINES = ["TR", "USS", "MB"];
const status = new Map<string, string>();
let moved = 0; // the inputs move this many times between the check and the lock
vi.mock("@/lib/server/tracking", async (original) => {
  const real = await original<typeof import("@/lib/server/tracking")>();
  const { prisma } = await import("@/lib/db");
  return { ...real, reportFor: async () => {
    const { importedAt } = await prisma.trackMeta.findUniqueOrThrow({ where: { id: 1 } });
    if (moved > 0) { moved--; return { rd: RD, importedAt: new Date(importedAt.getTime() - 1), out: { result: { orders: orders() } } }; }
    return { rd: RD, importedAt, out: { result: { orders: orders() } } };
  } };
});
const orders = () => KEYS.map((moKey, i) => ({ moKey, status: status.get(moKey) ?? "Delayed", lineLabel: LINES[i] }));

describe.skipIf(!URL)("one delay reason for several orders on a real database", () => {
  let M: typeof import("@/lib/server/managementReport");
  let db: typeof import("@/lib/db").prisma;
  const by = { id: null, name: "Test" };
  const notes = async () => (await db.trackRow.findMany({ where: { tab: "mof" }, orderBy: { rowNo: "asc" } })).map((r) => r.cells as unknown[]);

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    M = await import("@/lib/server/managementReport");
    db = (await import("@/lib/db")).prisma;
  }, 60_000);
  beforeEach(async () => {
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
    await db.trackMeta.create({ data: { id: 1, rd: RD, shift: "Shift: Day + Night", source: "file", rows: 0, engineVer: "test" } });
    status.clear(); moved = 0;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("a note each, in Change history; the same press again adds nothing", async () => {
    expect(await M.saveDelayReasons({ day: DAY, moKeys: [...KEYS, KEYS[0]], reason: "Material" }, by)).toEqual({ saved: 3 });
    expect((await notes()).map((c) => [c[MOF_COLS.moKey], c[MOF_COLS.delayReason], c[MOF_COLS.action]])).toEqual(KEYS.map((k) => [k, "Material", ""]));
    expect(await db.auditLog.count({ where: { table: "TrackRow", action: "insert" } })).toBe(3);
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Material" }, by)).toEqual({ saved: 0 });
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS.slice(0, 1), reason: "Manpower" }, by)).toEqual({ saved: 1 });
    expect(await notes()).toHaveLength(4);
  });

  it("one recovery text for the group goes on each order's note, and is a new note though the reason was said", async () => {
    await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Material" }, by);
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Material", action: "Sheets due Sunday" }, by)).toEqual({ saved: 3 });
    expect((await notes()).slice(3).map((c) => c[MOF_COLS.action])).toEqual(KEYS.map(() => "Sheets due Sunday"));
  });

  it("one that is not late any more: nothing is saved, and it is named", async () => {
    status.set(KEYS[1], "Completed");
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Material" }, by)).toEqual({ error: "Nothing was saved: MO-2 is Completed on that day, not late. Refresh the page." });
    expect(await notes()).toEqual([]);
  });

  it("papers recorded in between: checked again once, then refused", async () => {
    moved = 1;
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Material" }, by)).toEqual({ saved: 3 });
    moved = 2;
    expect(await M.saveDelayReasons({ day: DAY, moKeys: KEYS, reason: "Drawing" }, by)).toEqual({ error: "Papers were being recorded while you saved: save again." });
    expect(await notes()).toHaveLength(3);
  });
});
