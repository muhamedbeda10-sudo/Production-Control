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
/** What the notes of an order hold, as the engine reads them. */
let holds: { delayReason?: string; recoveryAction?: string; expectedTyped?: string | number } = {};
const orders = () => KEYS.map((moKey, i) => ({ ...holds, mo: moKey.split(" | ")[0], moKey, status: status.get(moKey) ?? "Delayed", lineLabel: LINES[i] }));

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
    status.clear(); moved = 0; holds = {};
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

  it("the card of one note (API, assistant): what was not said stays, a day reads as a day, and it is out of date once the notes moved", async () => {
    const { AI_ACTIONS } = await import("@/lib/server/ai/tools"), card = AI_ACTIONS.get("propose_delay_note")!;
    holds = { delayReason: "Material", recoveryAction: "Sheets due Sunday", expectedTyped: 46370 };
    const input = { day: DAY, mo: "MO-1", reason: "Manpower" };
    const made = await card.prepare(input, {} as never);
    if (typeof made === "string") throw new Error(made);
    expect(made.changes).toEqual([
      { label: "Delay reason", before: "Material", after: "Manpower" }, { label: "Recovery plan", after: "Sheets due Sunday" },
      { label: "Expected completion", after: "2026-12-14" }, { label: "Noted on", after: DAY },
    ]);
    // kept and read back as a card is: the database gives the fields of a json in an order of its own
    const [{ kept }] = await db.$queryRaw<{ kept: Record<string, unknown> }[]>`SELECT ${JSON.stringify(made.snapshot)}::jsonb AS kept`;
    expect(await card.recheck!(input, kept)).toBeNull();
    await card.execute(input, { id: null, name: "Test" } as never, kept);
    expect((await notes()).map((c) => [c[MOF_COLS.delayReason], c[MOF_COLS.action], c[MOF_COLS.expectedDelivery]])).toEqual([["Manpower", "", ""]]);
    holds = { ...holds, delayReason: "Drawing" };
    expect(await card.recheck!(input, kept)).toMatch(/notes changed/);
  });
});
