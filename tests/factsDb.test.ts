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

  const dayRow = (rd: number) => db.factDay.findUniqueOrThrow({ where: { day: new Date(`${iso(rd)}T00:00:00Z`) } });
  /** A paper's row recorded on a day (a copy of one that stands on it), the stamp moved as a recording moves it. */
  const record = async (rd: number, minutes: number) => {
    const rows = await db.trackRow.findMany({ where: { tab: "log" }, orderBy: { rowNo: "asc" } }), like = rows.find((r) => (r.cells as unknown[])[0] === rd)!;
    await db.trackRow.create({ data: { tab: "log", rowNo: 900_000 + minutes, cells: like.cells as never, origin: "app" } });
    const at = new Date(Date.now() + minutes * 60_000);
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: at } });
    return at.getTime();
  };

  it("a current day is read as it is; a paper of the day makes it stale and the next read builds it again", async () => {
    const [newest] = days, at = (await dayRow(newest)).createdAt.getTime();
    await F.factStageRows(iso(newest), iso(newest));
    expect((await dayRow(newest)).createdAt.getTime()).toBe(at);
    const stamp = await record(newest, 2);
    await F.factStageRows(iso(newest), iso(newest));
    expect((await dayRow(newest)).ver.getTime()).toBe(stamp);
  }, 120_000);

  it("a paper of the newest day leaves the days before it readable at once, exact when a file asks (#1423)", async () => {
    const { factsOf } = await import("@/lib/tracking/facts");
    const [newest, before] = days, was = (await dayRow(before)).ver.getTime(), stamp = await record(newest, 4), epoch = F.factsEpoch();
    const lent = await F.factStageRows(iso(before), iso(newest));
    expect((await dayRow(newest)).ver.getTime()).toBe(stamp);
    expect((await dayRow(before)).ver.getTime()).toBe(was); // read as it stood, not waited for
    await F.factDaysExact(new Set([iso(before)]), false);
    expect((await dayRow(before)).ver.getTime()).toBe(stamp);
    const { inp, out } = await runOf(before), want = factsOf(out, inp.log, before);
    const of = (rows: { mo: string; component: string; stage: string; done: number }[]) => rows.map((r) => [r.mo, r.component, r.stage, r.done]);
    const exact = (await F.factStageRows(iso(before), iso(before)));
    expect(of(exact)).toEqual(of(want.stages));
    // what was lent was already the exact figure, so nothing worked out from it is asked again
    expect(of(lent.filter((r) => r.day.toISOString().slice(0, 10) === iso(before)))).toEqual(of(want.stages));
    expect(F.factsEpoch()).toBe(epoch);
  }, 120_000);

  it("a paper of an older day has every day from it on built before it is read, and a change of the plans every day", async () => {
    const [newest, before] = days, stamp = await record(before, 6);
    await F.factStageRows(iso(before), iso(newest));
    for (const rd of [newest, before]) expect((await dayRow(rd)).ver.getTime()).toBe(stamp);
    const plan = await db.trackRow.findFirstOrThrow({ where: { tab: "plan:TX" }, orderBy: { rowNo: "desc" } });
    await db.trackRow.update({ where: { id: plan.id }, data: { voidedAt: new Date() } });
    const later = new Date(Date.now() + 8 * 60_000);
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: later } });
    await F.factStageRows(iso(before), iso(before));
    expect((await dayRow(before)).ver.getTime()).toBe(later.getTime());
  }, 120_000);

  it("a table whose rows came out the same is not written again", async () => {
    const [newest, before] = days, ids = async () => (await db.factStage.findMany({ where: { day: new Date(`${iso(before)}T00:00:00Z`) }, select: { id: true }, orderBy: { id: "asc" } })).map((r) => r.id);
    const held = await ids();
    await record(newest, 10);
    await F.factDaysExact(new Set([iso(before)]), true);
    expect(await ids()).toEqual(held);
    const d = await dayRow(before);
    expect(d.shiftVer?.getTime()).toBe(d.ver.getTime());
  }, 120_000);

  it("what was read of a day that then came out otherwise is read again, and its shifts are built with it (#1423)", async () => {
    const [newest, before] = days, day = new Date(`${iso(before)}T00:00:00Z`);
    await F.factDaysExact(new Set([iso(before)]), true);
    // a day stored otherwise than the coming build makes it, as when a newer paper takes the place of an older one's
    const spoil = async (table: string) => { const d = await dayRow(before); await db.factDay.update({ where: { day }, data: { hash: JSON.stringify({ ...JSON.parse(d.hash!), [table]: "other" }) } }); };
    await spoil("papers");
    await record(newest, 12);
    let epoch = F.factsEpoch();
    await F.factPaperRows(iso(before), iso(before));
    await F.factDaysExact(new Set([iso(before)]), false);
    expect(F.factsEpoch()).toBe(epoch + 1);
    expect((await dayRow(before)).shiftVer).not.toBeNull(); // only where a paper went: the shifts stand
    await F.factDaysExact(new Set([iso(before)]), true);
    await spoil("day.records");
    await record(newest, 14);
    epoch = F.factsEpoch();
    await F.shiftFacts(iso(before), "Day");
    await F.shiftFacts(iso(before), "");
    await F.factDaysExact(new Set([iso(before)]), false);
    expect(F.factsEpoch()).toBe(epoch + 1);
    expect((await dayRow(before)).shiftVer).toBeNull(); // never beside a whole day that moved
    await F.shiftFacts(iso(before), "Day");
    const d = await dayRow(before);
    expect(d.shiftVer?.getTime()).toBe(d.ver.getTime());
  }, 120_000);

  it("the orders as they stand now are the newest recorded day's (#1423)", async () => {
    const [newest] = days, now = await F.factStagesNow(["TR", "LV", "MB"]), own = await F.factStageRows(iso(newest), iso(newest));
    expect(now.map((r) => r.done)).toEqual(own.filter((r) => r.line).map((r) => r.done));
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
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: new Date(Date.now() + 20 * 60_000) } });
    const [inp, rows, meta] = await Promise.all([T.trackingInputs(), db.trackRow.findMany({ where: { ...COUNTED, tab: { not: "lists" } } }), db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })]);
    const want = fromRows({ rd: meta.rd ?? "", shift: meta.shift, mtrError: meta.mtrError }, rows as unknown as Parameters<typeof fromRows>[1], inp!.settings);
    expect(inp).toEqual(want);
    expect(inp!.log[0].every((c) => c === "")).toBe(true);
  }, 60_000);
});
