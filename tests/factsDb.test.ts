import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The facts (#974) on a real PostgreSQL: a period's rows are the engine's of each recorded day, built when stale and
// read as they are when current; a write makes them stale and the next read builds them again.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("facts on a real database", () => {
  let F: typeof import("@/lib/server/facts");
  let db: typeof import("@/lib/db").prisma;
  let days: number[] = [];
  let iso: (d: number) => string;
  /** The engine's run of a day on the server's own inputs (its settings are the database's tables). */
  const runOf = async (rd: number, shift: 0 | 1 | 2 = 0) => {
    const [{ ENG }, { SHIFTS }, T] = await Promise.all([import("@/lib/tracking/engine"), import("@/lib/tracking/days"), import("@/lib/server/tracking")]);
    const inp = (await T.trackingInputs())!;
    return { inp, out: ENG.computeAll({ ...inp, rd, shift: SHIFTS[shift].engine }) };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    const T = await import("@/lib/server/tracking");
    F = await import("@/lib/server/facts");
    db = (await import("@/lib/db")).prisma;
    iso = (await import("@/lib/domain/dates")).isoOf;
    const { readInputsFile } = await import("@/lib/tracking/numberLock");
    const { ENG } = await import("@/lib/tracking/engine");
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "ImportFile", "AuditLog", "FactDay", "FactStage", "FactPart", "FactPaper", "FactShift", "FactShiftStage", "FactDept", "FactMachine", "FactRecord", "FactAttendance" RESTART IDENTITY CASCADE`);
    const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
    await T.saveInputs(inp, "file", "test", { replaceMtr: true, mtrReadAt: null });
    days = ENG.logDays(inp).slice(0, 2);
  }, 120_000);
  afterAll(async () => { await db?.$disconnect(); });

  it("a period's facts are the engine's run of each day, every paper with its Log row", async () => {
    const { factsOf } = await import("@/lib/tracking/facts");
    const [newest, before] = days;
    const stages = await F.factStageRows(iso(before), iso(newest));
    const want = await Promise.all([before, newest].map(async (rd) => { const { inp, out } = await runOf(rd); return factsOf(out, inp.log, rd); }));
    expect(stages.length).toBe(want[0].stages.length + want[1].stages.length);
    const sum = (rows: { done: number; madeDay: number; madeNight: number }[]) => rows.reduce((n, r) => n + r.done + r.madeDay + r.madeNight, 0);
    expect(sum(stages.filter((r) => r.day.toISOString().slice(0, 10) === iso(newest)))).toBe(sum(want[1].stages));
    const papers = await F.factPaperRows(iso(newest), iso(newest));
    expect(papers.length).toBe(want[1].papers.length);
    expect(papers.every((p) => p.rowNo !== null)).toBe(true);
    expect(await db.factDay.count()).toBe(2);
  }, 120_000);

  it("a current day is read as it is; a write makes it stale and the next read builds it again", async () => {
    const [newest] = days;
    const at = (await db.factDay.findMany({ orderBy: { day: "desc" } }))[0].createdAt.getTime();
    await F.factStageRows(iso(newest), iso(newest));
    expect((await db.factDay.findMany({ orderBy: { day: "desc" } }))[0].createdAt.getTime()).toBe(at);
    const stamp = new Date(Date.now() + 120_000);
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: stamp } });
    await F.factStageRows(iso(newest), iso(newest));
    const d = (await db.factDay.findMany({ orderBy: { day: "desc" } }))[0];
    expect(d.ver.getTime()).toBe(stamp.getTime());
  }, 120_000);

  it("a shift's facts are its own run's (#1104), and the whole day's come with the day", async () => {
    const { shiftFactsOf } = await import("@/lib/tracking/facts");
    const [newest] = days;
    for (const shift of ["", "Day", "Night"] as const) {
      const got = (await F.shiftFacts(iso(newest), shift))!;
      const { inp, out } = await runOf(newest, shift === "" ? 0 : shift === "Day" ? 1 : 2), want = shiftFactsOf(out, shift, inp.pmap);
      expect(got.depts.map((d) => [d.dept, d.component, d.units, d.shownNum ?? d.shownText])).toEqual(want.depts.map((d) => [d.dept, d.component, d.units, d.shownNum ?? d.shownText]));
      expect(got.machines.length).toBe(want.machines.length);
      expect(got.records.length).toBe(want.records.length);
      expect(got.summary.entries).toBe(want.summary.entries);
    }
    const d = (await db.factDay.findMany({ orderBy: { day: "desc" } }))[0];
    expect(d.shiftVer?.getTime()).toBe(d.ver.getTime());
  }, 120_000);

  it("the inputs' own raw read is COUNTED and fromRows: a gone row out, a voided one blank in its place", async () => {
    const [T, { COUNTED, fromRows }] = await Promise.all([import("@/lib/server/tracking"), import("@/lib/tracking/inputs")]);
    const [mtr, log] = await Promise.all(["mtr", "log"].map((tab) => db.trackRow.findFirstOrThrow({ where: { ...COUNTED, tab }, orderBy: { rowNo: "asc" } })));
    await db.trackRow.update({ where: { id: mtr.id }, data: { origin: "sheet-gone" } });
    await db.trackRow.update({ where: { id: log.id }, data: { voidedAt: new Date() } });
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: new Date(Date.now() + 240_000) } });
    const [inp, rows, meta] = await Promise.all([T.trackingInputs(), db.trackRow.findMany({ where: { ...COUNTED, tab: { not: "lists" } } }), db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })]);
    const want = fromRows({ rd: meta.rd ?? "", shift: meta.shift, mtrError: meta.mtrError }, rows as unknown as Parameters<typeof fromRows>[1], inp!.settings);
    expect(inp).toEqual(want);
    expect(inp!.log[0].every((c) => c === "")).toBe(true);
  }, 60_000);
});
