import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The plan of the machines (ADR 0153) on a real PostgreSQL: a queue put in order, a job moved, a crew, a day approved and
// taken back, two presses at once, and how an approved day went beside its papers.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
let papersTo = "2027-01-05", stamp = 0, left: Record<string, number> = {}, owed: { dept: string; line: string; shift: string }[] = [];
const DAYS = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-02", "2027-01-04"];
/** L1 cuts 10 panels a day and L2 cuts 5, each on six days. */
const row = (day: string, machine: string, qty: number, mo = "0") => ({ id: 0, day, shift: "Day", stage: "Cutting", machine, fg: "", part: "ENCLOSURE", partsNo: "", qty, mo: `9-${mo}`, bom: `B${mo}`, note: "", line: "LV", placed: "", placedOk: true, placedMo: `9-${mo}`, origin: "app", by: null, at: null, source: "", voided: false });
let log = DAYS.flatMap((d) => [row(d, "L1", 10), row(d, "L2", 5)]);
vi.mock("@/lib/server/tracking", async (original) => ({
  ...(await original<typeof import("@/lib/server/tracking")>()),
  engineTracker: async () => ({ papersTo, parts: [], finsLeft: new Map() }), trackingInputs: async () => ({ settings: { routing: [], targets: [], offDays: "0000100" } }), inputsStamp: async () => String(stamp),
  logView: async (from: string, to: string) => ({ entries: log.filter((e) => e.day >= from && e.day <= to) }),
}));
vi.mock("@/lib/server/orderBoard", () => ({ boardOfRun: (_: unknown, line: string) => ({ closed: 0, board: { line, day: "", reads: "", columns: [], rows: line === "LV" ? Object.keys(left).map((n) => ({ mo: `9-${n}`, bom: `B${n}`, months: ["Jan 2027"], cells: {} })) : [] } }) }));
vi.mock("@/lib/server/componentFlow", () => ({ bottlenecksView: async () => ({ rows: [] }) }));
vi.mock("@/lib/server/ordersByStation", () => ({ lateList: async () => [], wordsOf: () => new Map() }));
vi.mock("@/lib/server/planBoms", () => ({ planBomOf: () => (e: { line: string; bom: string }) => ({ line: e.line, bom: e.bom }) }));
vi.mock("@/lib/server/machinePapers", () => ({ owedPapers: async () => ({}), notIn: () => owed }));
vi.mock("@/lib/server/facts", async (original) => ({ ...(await original<typeof import("@/lib/server/facts")>()), factsEpoch: () => 0, factStageRows: async () => [] }));
vi.mock("@/lib/domain/stationList", async (original) => ({
  ...(await original<typeof import("@/lib/domain/stationList")>()),
  stationListOf: (board: { line: string; rows: { mo: string; bom: string }[] }) => ({ rows: board.line !== "LV" ? [] : board.rows.filter((r) => left[r.mo.slice(2)] > 0).map((r) => ({ station: "Cut", partKey: "CASE", part: "Case", mo: r.mo, month: "Jan 2027", bom: r.bom, ready: left[r.mo.slice(2)], coming: 0, due: null, late: null, priority: false, hold: false, product: "" })) }),
}));

const by = { id: null, name: "Test" };

describe.skipIf(!URL)("the plan of the machines on a real database", () => {
  let P: typeof import("@/lib/server/machinePlan");
  let db: typeof import("@/lib/db").prisma;
  const feed = async () => (await P.machinePlan())!;
  const on = async (machine: string) => ((await feed()).plan.resources.find((r) => r.key === machine)?.jobs ?? []).map((j) => j.bom).join(" ");
  const job = async (machine: string, bom: string) => { const j = (await feed()).plan.resources.find((r) => r.key === machine)!.jobs.find((x) => x.bom === bom)!; return { work: j.work, parts: j.parts }; };
  const approve = async () => { const { next } = await feed(); return P.approveDay({ day: next!.day, stamp: next!.stamp }, by); };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-06T09:00:00Z") });
    P = await import("@/lib/server/machinePlan");
    db = (await import("@/lib/db")).prisma;
  }, 60_000);
  beforeEach(async () => {
    await db.$executeRawUnsafe(`TRUNCATE "MachineQueue", "MachineDayPlan", "MachineDowntime", "Machine", "AuditLog" RESTART IDENTITY CASCADE`);
    await db.machine.createMany({ data: ["L1", "L2"].map((name, i) => ({ name, dept: "LV Cutting", sortOrder: i })) });
    papersTo = "2027-01-05"; stamp++; left = { 1: 40, 2: 20, 3: 10 }; owed = []; log = log.filter((e) => e.day < "2027-01-06");
  });
  afterAll(async () => { vi.useRealTimers(); await db?.$disconnect(); });

  it("shares the work out by what each machine makes, off the days off", async () => {
    const { plan, next } = await feed();
    expect(plan.days).toEqual(["2027-01-06", "2027-01-07", "2027-01-09", "2027-01-10", "2027-01-11"]);
    expect([await on("L1"), await on("L2")]).toEqual(["B1 B3", "B2"]);
    expect(next).toMatchObject({ day: "2027-01-06", jobs: 2 });
  });

  it("keeps a queue put in order, refuses one made on an older page, and gives it back to the app", async () => {
    const list = [await job("L1", "B3"), await job("L1", "B1")];
    await P.arrangeQueue({ machine: "L1", jobs: list, version: 0 }, by);
    expect(await on("L1")).toBe("B3 B1");
    const { version } = await P.arrangeQueue({ machine: "L1", jobs: list, version: (await feed()).versions.L1 }, by);
    await expect(P.arrangeQueue({ machine: "L1", jobs: list, version: version - 1 }, by)).rejects.toThrow(/Somebody changed/);
    await expect(P.arrangeQueue({ machine: "L1", jobs: [{ work: "gone", parts: "" }], version }, by)).rejects.toThrow(/None of these jobs/);
    await P.arrangeQueue({ machine: "L1", jobs: [], version }, by);
    expect(await on("L1")).toBe("B1 B3");
  });

  it("of two queues saved at once keeps one", async () => {
    const list = [await job("L1", "B3")], both = await Promise.allSettled([P.arrangeQueue({ machine: "L1", jobs: list, version: 0 }, by), P.arrangeQueue({ machine: "L1", jobs: list, version: 0 }, by)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("moves a job to another machine of its route alone, first there", async () => {
    await P.moveJob({ job: await job("L1", "B1"), from: "L1", to: "L2" }, by);
    expect(await on("L2")).toMatch(/^B1/);
    expect(await on("L1")).not.toMatch(/B1/);
    await expect(P.moveJob({ job: await job("L2", "B1"), from: "L2", to: "L9" }, by)).rejects.toThrow(/refresh/);
  });

  it("keeps the crew beside the queue", async () => {
    await P.setCrew({ machine: "L1", day: 3, night: null }, by);
    expect((await feed()).plan.resources.find((r) => r.key === "L1")!.crew).toEqual({ day: 3, night: null });
    await expect(P.setCrew({ machine: "L9", day: 1, night: 1 }, by)).rejects.toThrow(/not in the plan/);
  });

  it("gives a machine that stands still no work, and names it", async () => {
    const m = await db.machine.findFirstOrThrow({ where: { name: "L1" } });
    await db.machineDowntime.create({ data: { date: new Date("2027-01-05"), machineId: m.id, isOpen: true, reason: "Breakdown", hours: 0, startTime: "08:00" } });
    expect((await feed()).still).toEqual([{ machine: "L1", since: "2027-01-05" }]);
    expect(await on("L1")).toBe("");
  });

  it("holds an approved day still while the rest moves, and approves the days in their order", async () => {
    const before = (await feed()).plan.resources.find((r) => r.key === "L1")!.jobs[0];
    const old = (await feed()).next!;
    await approve();
    await expect(P.approveDay({ day: old.day, stamp: old.stamp }, by)).rejects.toThrow(/approved already/);
    await expect(P.approveDay({ day: "2027-01-09", stamp: "x" }, by)).rejects.toThrow(/first/);
    await P.arrangeQueue({ machine: "L1", jobs: [await job("L1", "B3")], version: 0 }, by);
    const after = (await feed()).plan.resources.find((r) => r.key === "L1")!;
    expect(after.jobs.find((j) => j.bom === "B1")!.days[0]).toBe(before.days[0]);
    expect(after.jobs.find((j) => j.bom === "B3")!.days.slice(0, 2)).toEqual([0, 10]);
    await expect(P.moveJob({ job: await job("L1", "B1"), from: "L1", to: "L2" }, by)).resolves.toBeUndefined();
    expect((await feed()).plan.resources.map((r) => [r.key, r.jobs.find((j) => j.bom === "B1")?.days.slice(0, 3)])).toEqual([["L1", [10, 0, 0]], ["L2", [0, 5, 5]]]);
    await expect(P.moveJob({ job: await job("L1", "B1"), from: "L1", to: "L2" }, by)).rejects.toThrow(/All of it is approved/);
  });

  it("refuses a day that moved since the page opened, and one of two approvals at once", async () => {
    const { next } = await feed();
    await P.arrangeQueue({ machine: "L1", jobs: [await job("L1", "B3")], version: 0 }, by);
    await expect(P.approveDay({ day: next!.day, stamp: next!.stamp }, by)).rejects.toThrow(/moved since/);
    const now = (await feed()).next!, both = await Promise.allSettled([P.approveDay({ day: now.day, stamp: now.stamp }, by), P.approveDay({ day: now.day, stamp: now.stamp }, by)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.machineDayPlan.count({ where: { machine: "L1" } })).toBe(1);
  });

  it("takes the last approval back, the days from the end, with its reason in Change history", async () => {
    await approve(); await approve();
    await expect(P.takeBackDay("2027-01-06")).rejects.toThrow(/first/);
    await P.takeBackDay("2027-01-07"); await P.takeBackDay("2027-01-06");
    expect((await feed()).approved).toEqual([]);
    expect(await db.auditLog.count({ where: { table: "MachineDayPlan", action: "delete", reason: "Approval taken back" } })).toBeGreaterThan(0);
  });

  it("keeps an approved day whose machine was switched off, and one made a day off since", async () => {
    await approve();
    const before = (await feed()).plan.resources.flatMap((r) => r.jobs.filter((j) => j.bom === "B1")).map((j) => j.days[0]);
    await db.machine.updateMany({ where: { name: "L1" }, data: { active: false } }); stamp++;
    const { plan } = await feed(), gone = plan.resources.find((r) => r.key === "L1")!;
    expect([gone.gone, gone.jobs.map((j) => j.days[0])]).toEqual([true, before]);
    expect(plan.resources.find((r) => r.key === "L2")!.jobs.find((j) => j.bom === "B1")!.amount).toBe(40 - before[0]);
    await db.machineDayPlan.updateMany({ data: { day: new Date("2027-01-08") } });
    expect((await feed()).plan.days).toContain("2027-01-08");
  });

  it("holds what a day's missing papers may still show, and gives it back once they are in", async () => {
    await approve();
    papersTo = "2027-01-06"; stamp++; left = { 1: 36, 2: 20, 3: 10 };
    log = [...log, row("2027-01-06", "L1", 4, "1")];
    const { rowDept } = await import("@/lib/tracking/paperGrid");
    owed = [{ dept: rowDept({ stage: "Cutting", machine: "L1", part: "ENCLOSURE", line: "LV" }), line: "LV", shift: "Night" }];
    expect((await P.machineDay("2027-01-06"))!.jobs.map((j) => [j.bom, j.made, j.waits])).toEqual([["B1", 4, true], ["B2", 0, true]]);
    const b1 = async () => (await feed()).plan.resources.flatMap((r) => r.jobs.filter((j) => j.bom === "B1")).reduce((n, j) => n + j.amount, 0);
    expect([await b1(), (await feed()).last!.waits]).toEqual([30, 2]);
    owed = [];
    expect([await b1(), (await feed()).last!.waits]).toEqual([36, 0]);
  });

  it("reads an approved day beside its papers, and plans again what was not finished", async () => {
    await approve();
    papersTo = "2027-01-06"; stamp++; left = { 1: 36, 2: 15, 3: 10 };
    log = [...log, row("2027-01-06", "L1", 4, "1"), row("2027-01-06", "L2", 5, "2"), row("2027-01-06", "L1", 2, "3")];
    const went = (await P.machineDay("2027-01-06"))!;
    expect(went).toMatchObject({ read: true, approvedBy: "Test" });
    expect(went.jobs.map((j) => [j.resource, j.bom, j.amount, j.made])).toEqual([["L1", "B1", 10, 4], ["L2", "B2", 5, 5]]);
    expect(went.beside).toMatchObject([{ resource: "L1", amount: 2 }]);
    const now = await feed();
    expect([now.last, now.plan.days[0]]).toEqual([{ day: "2027-01-06", planned: 2, met: 1, waits: 0 }, "2027-01-07"]);
    expect(now.plan.resources.find((r) => r.key === "L1")!.jobs.find((j) => j.bom === "B1")!.amount).toBe(36);
    await expect(P.takeBackDay("2027-01-06")).rejects.toThrow(/papers of that day are in/);
  });
});
