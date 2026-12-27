import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// What is asked of a department (#1345, ADR 0146) on a real PostgreSQL: units that close by the papers, asked again, ended
// and taken back, two presses at once, each change in Change history; an order of each line.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
const done = { TR: 8, LV: 3, MB: 5 };
let missOn: string | null = null;
let months = ["Dec 2026"];
let missing: { dept: string; line: string; shift: "Day" | "Night" }[] = [];
vi.mock("@/lib/server/tracking", async (original) => ({
  ...(await original<typeof import("@/lib/server/tracking")>()),
  engineTracker: async () => ({ papersTo: "2026-12-26", finsLeft: new Map([["9-TR|Dec 2026", 4]]) }),
}));
vi.mock("@/lib/server/orderBoard", () => ({ boardOfRun: (_: unknown, line: "TR" | "LV" | "MB") => ({ closed: 0, board: {
  line, day: "", reads: "", columns: [{ key: "TC", label: "Top cover" }],
  rows: [{ mo: `9-${line}`, bom: "M1", months, required: 30, cells: { TC: { need: 30, segments: [{ stage: "Painting", done: done[line] }] } } }],
} }) }));
vi.mock("@/lib/server/machinePapers", () => ({ owedPapers: async (day: string) => ({ day }), notIn: (o: { day: string }) => (missOn && o.day !== missOn ? [] : missing) }));

const AT = new Date("2026-12-27T09:00:00Z"), LATER = new Date("2026-12-29T09:00:00Z");
const by = { id: null, name: "Test" };

describe.skipIf(!URL)("requests to a department on a real database", () => {
  let A: typeof import("@/lib/server/deptAsks");
  let db: typeof import("@/lib/db").prisma;
  const units = (x: object = {}) => ({ line: "TR" as const, mo: "9-tr", month: "", part: "TC", station: "Painting" as const, qty: 10, words: "", due: "2026-12-28", again: null, ...x });
  const states = async (at = AT) => (await A.deptAsks({}, at)).rows.map((r) => [r.id, r.state, r.came]);

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    A = await import("@/lib/server/deptAsks");
    db = (await import("@/lib/db")).prisma;
  }, 60_000);
  beforeEach(async () => {
    await db.$executeRawUnsafe(`TRUNCATE "DeptAsk", "FactStage", "AuditLog" RESTART IDENTITY CASCADE`);
    Object.assign(done, { TR: 8, LV: 3, MB: 5 }); missing = []; missOn = null; months = ["Dec 2026"];
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("is kept with what was done then, on the three lines, and closes once the papers cover it", async () => {
    for (const line of ["TR", "LV", "MB"] as const) await A.askUnits(units({ line, mo: `9-${line}` }), by, AT);
    const row = await db.deptAsk.findUniqueOrThrow({ where: { id: 1 } });
    expect([row.mo, row.month, row.bom, row.qty, row.doneAt, row.createdBy]).toEqual(["9-TR", "Dec 2026", "M1", 10, 8, "Test"]);
    expect(await states()).toEqual([[3, "open", 0], [2, "open", 0], [1, "open", 0]]);
    done.TR = 18;
    await db.factStage.create({ data: { day: new Date("2026-12-27"), line: "TR", month: "Dec 2026", orderKey: "k", mo: "9-TR", soi: "", fg: "", bom: "M1", status: "", planned: 30, component: "Top Cover", stage: "Painting", plan: 30, done: 18, left: 12, madeDay: 10, madeNight: 0 } });
    const got = (await A.deptAsks({ line: "TR" }, AT)).rows[0];
    expect([got.state, got.reached]).toEqual(["done", "2026-12-27"]);
    expect(await db.auditLog.count({ where: { table: "DeptAsk", action: "insert" } })).toBe(3);
  });

  it("past its day: waits for the department's own paper of its line, then missed", async () => {
    await A.askUnits(units(), by, AT);
    done.TR = 12;
    missing = [{ dept: "Transformer Painting", line: "TX", shift: "Night" }, { dept: "Welding TX", line: "TX", shift: "Day" }];
    const waits = (await A.deptAsks({}, LATER)).rows[0];
    expect([waits.state, waits.came, waits.short]).toEqual(["paper", 4, 6]);
    expect(waits.beside).toMatch(/^Painting night of/);
    missing = missing.slice(1);
    expect((await A.deptAsks({}, LATER)).rows[0].state).toBe("missed");
  });

  it("a paper of a day before its own is waited for too", async () => {
    await A.askUnits(units({ due: "2026-12-28" }), by, AT);
    missing = [{ dept: "Transformer Painting", line: "TX", shift: "Day" }]; missOn = "2026-12-27";
    expect((await A.deptAsks({}, LATER)).rows[0]).toMatchObject({ state: "paper", beside: expect.stringMatching(/^Painting day of 27 Dec/) });
    missOn = "2026-12-20"; // before it was asked
    expect((await A.deptAsks({}, LATER)).rows[0].state).toBe("missed");
  });

  it("an order moved to another month keeps its one request", async () => {
    await A.askUnits(units(), by, AT);
    months = ["Jan 2027"];
    await expect(A.askUnits(units(), by, AT)).rejects.toThrow(/^Asked already/);
    expect((await A.askOpening("TR", { mo: "9-TR", month: "Jan 2027" }, AT)).waiting.map((r) => r.id)).toEqual([1]);
    await A.askUnits(units({ again: 1, qty: 5 }), by, AT);
    await expect(A.reopenAsk(1)).rejects.toThrow(/asked again/);
  });

  it("asked again: the missed one ends, the new one starts from what is done now", async () => {
    await A.askUnits(units(), by, AT);
    done.TR = 12;
    const { id } = await A.askUnits(units({ qty: 6, due: "2026-12-30", again: 1 }), by, LATER);
    const rows = await db.deptAsk.findMany({ orderBy: { id: "asc" } });
    expect(rows.map((r) => [r.id, r.ended, r.doneAt, r.againOf])).toEqual([[1, "again", 8, null], [id, null, 12, 1]]);
    await expect(A.reopenAsk(1)).rejects.toThrow(/asked again/);
  });

  it("refuses what cannot be asked, in a sentence", async () => {
    await expect(A.askUnits(units({ qty: 23 }), by, AT)).rejects.toThrow("Only 22 are left at painting.");
    await expect(A.askUnits(units({ due: "2026-12-26" }), by, AT)).rejects.toThrow(/day is over/);
    await expect(A.askUnits(units({ mo: "nope" }), by, AT)).rejects.toThrow(/not in this line's plans/);
    await expect(A.askUnits(units({ station: "Welding" }), by, AT)).rejects.toThrow(/does not pass welding/);
    await A.askUnits(units({ part: "fins", station: "Welding", qty: 4 }), by, AT);
    await A.askUnits(units(), by, AT);
    await expect(A.askUnits(units({ qty: 2 }), by, AT)).rejects.toThrow(/^Asked already: 10 top covers/);
    // the first is met: the same may be asked for more
    done.TR = 18;
    await A.askUnits(units({ qty: 2 }), by, AT);
    expect(await db.deptAsk.count()).toBe(3);
  });

  it("two presses at once are one request", async () => {
    const both = await Promise.allSettled([A.askUnits(units(), by, AT), A.askUnits(units(), by, AT)]);
    expect(both.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.deptAsk.count()).toBe(1);
  });

  it("ended by hand with its reason, and taken back", async () => {
    await A.askUnits(units(), by, AT);
    await expect(A.endAsk({ id: 1, as: "done", reason: "" }, by, AT)).rejects.toThrow(/close by themselves/);
    await A.endAsk({ id: 1, as: "cancelled", reason: "Order moved" }, by, AT);
    expect((await db.auditLog.findFirstOrThrow({ where: { table: "DeptAsk", action: "update" } })).reason).toBe("Order moved");
    await expect(A.endAsk({ id: 1, as: "cancelled", reason: "" }, by, AT)).rejects.toThrow(/ended already/);
    await A.reopenAsk(1);
    expect(await states()).toEqual([[1, "open", 0]]);
  });

  it("a sentence for a department or about an order, closed by hand", async () => {
    await A.askWords({ line: "TR", mo: "", station: "Cut", words: "Send the drawing of the base", due: "2026-12-28" }, by, AT);
    const { message } = await A.askWords({ line: "MB", mo: "9-mb", station: null, words: "Photo of the door", due: "2026-12-28" }, by, AT);
    expect((await A.askWords({ line: "TR", mo: "m1", station: null, words: "By its BoM", due: "2026-12-28" }, by, AT)).mo).toBe("9-TR");
    await A.endAsk({ id: 3, as: "cancelled", reason: "" }, by, AT);
    await expect(A.askWords({ line: "TR", mo: "nope", station: null, words: "x", due: "2026-12-28" }, by, AT)).rejects.toThrow(/not in this line/);
    expect(message).toContain("BoM M1\nOrder 9-MB");
    expect((await A.deptAsks({}, LATER)).rows.map((r) => r.state)).toEqual(["past", "past", "cancelled"]);
    await A.endAsk({ id: 1, as: "done", reason: "" }, by, LATER);
    expect((await A.deptAsks({}, LATER)).rows.map((r) => [r.id, r.state])).toEqual([[2, "past"], [1, "done"], [3, "cancelled"]]);
  });
});
