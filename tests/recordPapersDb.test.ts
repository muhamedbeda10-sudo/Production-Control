import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Cell } from "@/lib/tracking/engine";

// Confirm of Read papers against a real PostgreSQL (audit LOG-8 / DATA-2 / DATA-11 / DATA-14 / LOG-3 / DATA-12): two
// Confirms of one paper at the same moment record it once; a flagged row needs its own tick; a ticked attendance row
// replaces the department's figures (the old row voided, kept); the paper is noted read with its recording in the same
// transaction; the stamp only moves forward; a typed save over figures someone changed since is refused.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("recordPapers on a real database", () => {
  let T: typeof import("@/lib/server/tracking");
  let db: typeof import("@/lib/db").prisma;
  const by = { id: null, name: "Test" };
  const ALL = new Set(["TR", "LV", "MB"] as const);
  const sha = (c: string) => c.repeat(64);
  const files = [{ sha256: sha("a"), name: "laser.jpg", size: 10, url: null }, { sha256: sha("b"), name: "mb.pdf", size: 20, url: null }];
  // a TR laser paper (parts # 1 and 2 of one Core = 8 each) and an LV/MB paper, with their attendance
  const trLog: Cell[] = [46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Core", 8, "read by AI from laser.jpg", "1", "", ""];
  const trLog2: Cell[] = [46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Core", 8, "read by AI from laser.jpg", "2", "", ""];
  const lvLog: Cell[] = [46365, "Night", "Cutting", "Punch 2", "FG-SUSA-8567020", "ENCLOSURE", 2, "read by AI from mb.pdf", "", "SF01/MO/16503-001", ""];
  const lvAtt: Cell[] = [46365, "Night", "Welding USS/LV", 25, 1, "", "", 3, "", "read by AI from mb.pdf"];
  const paper = (anyway = false) => ({
    log: [{ cells: trLog, file: 0, anyway }, { cells: trLog2, file: 0, anyway }, { cells: lvLog, file: 1, anyway }],
    att: [{ cells: lvAtt, file: 1, anyway }],
    files,
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    T = await import("@/lib/server/tracking");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "ImportFile", "AuditLog" RESTART IDENTITY CASCADE`);
    await db.trackMeta.create({ data: { id: 1, rd: 46364, shift: "Shift: Day + Night", source: "file", rows: 1, engineVer: "test", importedAt: new Date(Date.now() + 60_000) } });
    // the attendance the paper's LV row meets: typed earlier on Shifts
    await db.trackRow.create({ data: { tab: "att", rowNo: 1, cells: [46365, "Night", "Welding USS/LV", 20, 0, "", "", 0, "", "typed on Shifts"] } });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("two Confirms of one paper at once: one records it, the other finds every row already recorded", async () => {
    const was = (await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime();
    const both = await Promise.all([T.recordPapers(paper(), by, "laser.jpg, mb.pdf"), T.recordPapers(paper(), by, "laser.jpg, mb.pdf")]);
    // the LV attendance meets the typed row: the first Confirm too is refused until it is ticked (replace)
    expect(both.every((r) => !r.ok)).toBe(true);
    const flags = (both[0] as { flags: import("@/lib/tracking/intake").PaperFlags }).flags;
    expect(flags.log).toEqual([null, null, null]);
    expect(flags.att[0]).toMatchObject({ replaces: true, hard: false });
    expect(await db.trackRow.count()).toBe(1);

    const tick = { ...paper(), att: [{ cells: lvAtt, file: 1, anyway: true }] };
    const [a, b] = await Promise.all([T.recordPapers(tick, by, "laser.jpg, mb.pdf"), T.recordPapers(tick, by, "laser.jpg, mb.pdf")]);
    const okOne = [a, b].filter((r) => r.ok);
    expect(okOne).toHaveLength(1);
    expect(okOne[0]).toMatchObject({ log: 3, att: 1, replaced: 1 });
    const lost = [a, b].find((r) => !r.ok) as { flags: import("@/lib/tracking/intake").PaperFlags };
    expect(lost.flags.log.map((f) => f?.why)).toEqual([["already recorded", "this paper was recorded before"], ["already recorded", "this paper was recorded before"], ["already recorded", "this paper was recorded before"]]);
    // the typed row the paper replaced is voided and kept; the paper's row is the department's one live row
    const att = await db.trackRow.findMany({ where: { tab: "att" }, orderBy: { rowNo: "asc" } });
    expect(att.map((r) => [r.voidedAt !== null, (r.cells as Cell[])[3]])).toEqual([[true, 20], [false, 25]]);
    expect(att[0].voidReason).toMatch(/^replaced by the papers recorded \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(recording \d+\)$/);
    expect(await db.trackRow.count({ where: { tab: "log", voidedAt: null } })).toBe(3);
    // the papers are noted read in the same transaction, with the recording (DATA-14); the stamp moved forward (DATA-11)
    const imports = await db.importFile.findMany({ orderBy: { id: "asc" } });
    expect(imports.map((f) => [f.sha256[0], f.lines, f.recordingId])).toEqual([["a", 2, (okOne[0] as { recording: number }).recording], ["b", 2, (okOne[0] as { recording: number }).recording]]);
    expect((await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime()).toBeGreaterThan(was);
    const rec = await db.trackRecording.findFirstOrThrow();
    expect((rec.files as { sha256: string }[]).map((f) => f.sha256[0])).toEqual(["a", "b"]);
    // putting the replaced row back on the Log would count the shift twice: refused while the paper's row is live
    expect(await T.reviewLogChange({ kind: "restore", ids: [att[0].id] }, ALL)).toEqual({ error: expect.stringMatching(/is recorded again since: void that row first/) });
  });

  it("a row ticked 'record anyway' is counted again, the others of the paper are not let through with it", async () => {
    const one = { log: [{ cells: trLog, file: 0, anyway: true }, { cells: trLog2, file: 0, anyway: false }], att: [], files };
    const r = await T.recordPapers(one, by, "laser.jpg");
    expect(r.ok).toBe(false);
    expect(await db.trackRow.count({ where: { tab: "log" } })).toBe(3);
  });

  it("a paper whose recording was voided on the Log may be read again", async () => {
    expect([...(await T.recordedPapers(db, [sha("a"), sha("b"), sha("c")]))].sort()).toEqual([sha("a"), sha("b")]);
    await db.trackRow.updateMany({ where: { recordingId: { not: null } }, data: { voidedAt: new Date() } });
    expect(await T.recordedPapers(db, [sha("a"), sha("b")])).toEqual(new Set());
    const again = await T.recordPapers({ log: [{ cells: trLog, file: 0, anyway: false }], att: [], files }, by, "laser.jpg");
    expect(again).toMatchObject({ ok: true, log: 1 });
  });

  it("typed attendance over figures someone changed since the form opened is refused (DATA-12)", async () => {
    // the live LV row is now voided (above); a typing that saw 25 present is stale, one that saw nothing is not
    const t = { date: "2026-12-09", shift: "Night" as const, dept: "Welding USS/LV", present: 22, absent: null, overtime: null };
    expect(await T.saveTypedAttendance([{ ...t, was: { present: 25, absent: 1, overtime: 3 } }], by)).toEqual({ stale: ["Welding USS/LV"] });
    expect(await T.saveTypedAttendance([{ ...t, was: null }], by)).toEqual({ added: 1, changed: 0, cleared: 0 });
    expect(await T.saveTypedAttendance([{ ...t, present: 23, was: null }], by)).toEqual({ stale: ["Welding USS/LV"] });
    expect(await T.saveTypedAttendance([{ ...t, present: 23, was: { present: 22, absent: null, overtime: null } }], by)).toEqual({ added: 0, changed: 1, cleared: 0 });
  });

  it("typed attendance voids the paper's row it replaces: the Log shows it, and it can be put back (REC-2)", async () => {
    const paperAtt: Cell[] = [46365, "Day", "Painting", 12, 0, "", "", 2, "", "read by AI from paint.jpg"];
    const got = await T.recordPapers({ log: [], att: [{ cells: paperAtt, file: 0, anyway: false }], files: [{ sha256: sha("d"), name: "paint.jpg", size: 5, url: null }] }, by, "paint.jpg");
    expect(got).toMatchObject({ ok: true, att: 1 });
    const t = { date: "2026-12-09", shift: "Day" as const, dept: "Painting", present: 14, absent: 0, overtime: 2 };
    expect(await T.saveTypedAttendance([{ ...t, was: { present: 12, absent: 0, overtime: 2 } }], by)).toEqual({ added: 0, changed: 1, cleared: 0 });
    const rows = await db.trackRow.findMany({ where: { tab: "att", cells: { array_contains: ["Painting"] } }, orderBy: { rowNo: "asc" } });
    expect(rows.map((r) => [(r.cells as Cell[])[3], r.voidedAt !== null, r.voidReason])).toEqual([[12, true, "replaced by typed on Shifts"], [14, false, null]]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow", rowId: String(rows[0].id), action: "update" } });
    expect(audit.changed).toEqual(["voided"]);
    // the Log lists the paper's row, struck through
    const view = await T.logView("2026-12-09");
    expect(view?.att.find((a) => a.id === rows[0].id)?.voided?.reason).toBe("replaced by typed on Shifts");
    // put back: refused while the typed row is live, done once it is voided
    expect(await T.reviewLogChange({ kind: "restore", ids: [rows[0].id] }, ALL)).toEqual({ error: expect.stringMatching(/is recorded again since/) });
    // a row on a line whose Plan Tracker is not opened for the person: refused (#635), an attendance row by its shop
    const box = new Set(["LV", "MB"] as const);
    expect(await T.reviewLogChange({ kind: "void", ids: [rows[1].id], reason: "typed by mistake" }, box)).toEqual({ error: expect.stringMatching(/^Row \d+ \(Attendance .*Painting\): on a line whose Plan Tracker is not opened/) });
    const lv = await db.trackRow.findFirstOrThrow({ where: { tab: "log", cells: { array_contains: ["FG-SUSA-8567020"] } } });
    const lvChange = lv.voidedAt ? { kind: "restore" as const, ids: [lv.id], anyway: [] } : { kind: "void" as const, ids: [lv.id], reason: "x" };
    expect(await T.reviewLogChange(lvChange, new Set(["TR"] as const))).toEqual({ error: expect.stringMatching(/not opened for your account/) });
    expect(await T.reviewLogChange(lvChange, box)).toMatchObject({ rows: 1 });
    // the box shop's attendance: a void (its after blank) by an LV / MB person passes, a TR person's is refused
    const boxAtt = await db.trackRow.findFirstOrThrow({ where: { tab: "att", voidedAt: null, cells: { array_contains: ["Welding USS/LV"] } } });
    const boxChange = { kind: "void" as const, ids: [boxAtt.id], reason: "x" };
    expect(await T.reviewLogChange(boxChange, box)).toMatchObject({ rows: 1 });
    expect(await T.reviewLogChange(boxChange, new Set(["TR"] as const))).toEqual({ error: expect.stringMatching(/^Row \d+ \(Attendance .*Welding USS\/LV\): on a line/) });
    const v = await T.reviewLogChange({ kind: "void", ids: [rows[1].id], reason: "typed by mistake" }, ALL);
    expect(await T.saveLogChange({ kind: "void", ids: [rows[1].id], reason: "typed by mistake" }, ALL, (v as { at: number }).at, by, "typed by mistake")).toEqual({ rows: 1 });
    const r = await T.reviewLogChange({ kind: "restore", ids: [rows[0].id] }, ALL);
    expect(await T.saveLogChange({ kind: "restore", ids: [rows[0].id] }, ALL, (r as { at: number }).at, by, "")).toEqual({ rows: 1 });
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: rows[0].id } })).voidedAt).toBeNull();
    // a blank Present clears: the row is voided, not deleted
    const n = await db.trackRow.count();
    expect(await T.saveTypedAttendance([{ ...t, present: null, absent: null, overtime: null }], by)).toEqual({ added: 0, changed: 0, cleared: 1 });
    expect(await db.trackRow.count()).toBe(n);
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: rows[0].id } })).voidReason).toBe("cleared on Shifts");
  });

  it("putting back a voided recording after its paper was read again flags each row, saved only with its own tick (REC-3)", async () => {
    const line: Cell[] = [46365, "Day", "Cutting", "Bodor 2", "TX-12007", "Yoke", 4, "read by AI from yoke.jpg", "", "", ""];
    const yoke = { log: [{ cells: line, file: 0, anyway: false }], att: [], files: [{ sha256: sha("e"), name: "yoke.jpg", size: 7, url: null }] };
    const a = await T.recordPapers(yoke, by, "yoke.jpg");
    expect(a).toMatchObject({ ok: true, log: 1 });
    const aIds = (await db.trackRow.findMany({ where: { recordingId: (a as { recording: number }).recording } })).map((r) => r.id);
    const v = await T.reviewLogChange({ kind: "void", ids: aIds, reason: "bad read" }, ALL);
    expect(await T.saveLogChange({ kind: "void", ids: aIds, reason: "bad read" }, ALL, (v as { at: number }).at, by, "bad read")).toEqual({ rows: 1 });
    // the same paper read again as B: A's rows are voided, so it is not flagged
    expect(await T.recordPapers(yoke, by, "yoke.jpg")).toMatchObject({ ok: true, log: 1 });
    // A put back would count the line twice: each row is flagged, as Confirm flags it
    const r = await T.reviewLogChange({ kind: "restore", ids: aIds }, ALL);
    expect(r).toMatchObject({ rows: 1, flags: [{ id: aIds[0], what: "4 × Yoke at Cutting, 2026-12-09 Day", why: ["already recorded", "this paper was recorded before"] }] });
    const at = (r as { at: number }).at;
    expect(await T.saveLogChange({ kind: "restore", ids: aIds }, ALL, at, by, "")).toEqual({ error: expect.stringMatching(/Tick each row you mean to count again/) });
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: aIds[0] } })).voidedAt).not.toBeNull();
    expect(await T.saveLogChange({ kind: "restore", ids: aIds, anyway: aIds }, ALL, at, by, "")).toEqual({ rows: 1 });
    // a put-back that meets nothing recorded since is not flagged
    const b = await db.trackRow.findFirstOrThrow({ where: { tab: "log", recordingId: { not: null }, voidedAt: null }, orderBy: { id: "desc" } });
    const vb = await T.reviewLogChange({ kind: "void", ids: [b.id], reason: "twice" }, ALL);
    await T.saveLogChange({ kind: "void", ids: [b.id], reason: "twice" }, ALL, (vb as { at: number }).at, by, "twice");
    const va = await T.reviewLogChange({ kind: "void", ids: aIds, reason: "again" }, ALL);
    await T.saveLogChange({ kind: "void", ids: aIds, reason: "again" }, ALL, (va as { at: number }).at, by, "again");
    expect(await T.reviewLogChange({ kind: "restore", ids: aIds }, ALL)).toMatchObject({ rows: 1, flags: [] });
  });

  it("a fix on the Log meets the rules of Read papers, and a duplicate of a live line needs its own tick (REC-4)", async () => {
    // the lists the rules read (the Lists tab: stages, machines, FGs, parts)
    await db.trackRow.createMany({ data: [
      { tab: "lists", rowNo: 1, cells: ["", "Stage", "Machine", "", "FG", "", "Part"] },
      { tab: "lists", rowNo: 2, cells: ["", "Cutting", "Bodor 1 (B4-09)", "", "TX-12006", "", "Coil"] },
      { tab: "lists", rowNo: 3, cells: ["", "Bending", "", "", "", "", "Tank"] },
    ] });
    await db.trackMeta.update({ where: { id: 1 }, data: { importedAt: new Date(Date.now() + 120_000) } });
    const l1: Cell[] = [46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Coil", 5, "read by AI from coil.jpg", "", "", ""];
    const l2: Cell[] = [46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Tank", 6, "read by AI from coil.jpg", "", "", ""];
    const got = await T.recordPapers({ log: [{ cells: l1, file: 0, anyway: false }, { cells: l2, file: 0, anyway: false }], att: [], files: [{ sha256: sha("f"), name: "coil.jpg", size: 3, url: null }] }, by, "coil.jpg");
    const id = (await db.trackRow.findMany({ where: { recordingId: (got as { recording: number }).recording }, orderBy: { rowNo: "asc" } }))[1].id;
    const fix = { day: "2026-12-09", shift: "Day", stage: "Cutting", machine: "Bodor 1 (B4-09)", fg: "TX-12006", part: "Tank", qty: 6 as number | null, mo: "", bom: "" };
    const review = (f: Partial<typeof fix>, anyway?: number[]) => T.reviewLogChange({ kind: "fix", id, fix: { ...fix, ...f }, anyway }, ALL);
    expect(await review({ stage: "Cuting" })).toEqual({ error: "The row: stage not in the list." });
    expect(await review({ qty: 0 })).toEqual({ error: "The row: quantity must be a whole number above 0." });
    expect(await review({ qty: 2.5 })).toEqual({ error: "The row: quantity must be a whole number above 0." });
    expect(await review({ qty: 1_000_000 })).toEqual({ error: "The row: quantity above 99,999." });
    expect(await review({ qty: null })).toEqual({ error: "The row: no quantity." });
    expect(await review({ part: "" })).toEqual({ error: "The row: no part." });
    expect(await review({ machine: "" })).toEqual({ error: "The row: no machine." });
    expect(await review({ day: "2026-13-01" })).toEqual({ error: "The row: not a day on the calendar." });
    expect(await review({ shift: "Evening" })).toEqual({ error: "The row: no shift." });
    // the same line and quantity as another live row: flagged, saved only with its tick
    const dup = await review({ part: "Coil", qty: 5 });
    expect(dup).toMatchObject({ rows: 1, flags: [{ id, what: "5 × Coil at Cutting, 2026-12-09 Day", why: ["already recorded"] }] });
    const at = (dup as { at: number }).at;
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, part: "Coil", qty: 5 } }, ALL, at, by, "")).toEqual({ error: expect.stringMatching(/Tick each row/) });
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, qty: 7 } }, ALL, at, by, "")).toEqual({ rows: 1 });
    expect(((await db.trackRow.findUniqueOrThrow({ where: { id } })).cells as Cell[]).slice(0, 7)).toEqual([46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Tank", 7]);
    const again = await review({ part: "Coil", qty: 5 });
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, part: "Coil", qty: 5 }, anyway: [id] }, ALL, (again as { at: number }).at, by, "two coils")).toEqual({ rows: 1 });
  });

  it("the Log lists the No production ticks with the day's attendance, an untick struck through; a day with only a tick is a Log day (#335)", async () => {
    const at = new Date("2026-12-10T05:00:00Z");
    const [live, gone] = await Promise.all([
      db.trackRow.create({ data: { tab: "zero", rowNo: 1_000_001, cells: [46365, "Night", "Painting", "", "No production · ticked on Shifts"], origin: "app", recordedBy: "Test", recordedAt: at, fromFile: "ticked on Shifts" } }),
      db.trackRow.create({ data: { tab: "zero", rowNo: 1_000_002, cells: [46365, "Day", "Bending TX", "", "No production · ticked on Shifts"], origin: "app", recordedBy: "Test", recordedAt: at, fromFile: "ticked on Shifts", voidedAt: at, voidedBy: "Test", voidReason: "No production unticked on Shifts" } }),
      db.trackRow.create({ data: { tab: "zero", rowNo: 1_000_003, cells: [46330, "Day", "Welding TX", "", "No production · ticked on Shifts"], origin: "app", recordedBy: "Test", recordedAt: at, fromFile: "ticked on Shifts" } }),
      db.trackRow.create({ data: { tab: "zero", rowNo: 1_000_004, cells: [46365, "Day", "Fin Folding", "", ""], origin: "sheet-gone" } }),
    ]);
    const view = await T.logView("2026-12-09");
    expect(view?.zero.map((z) => [z.id, z.shift, z.dept, z.voided?.reason ?? null])).toEqual([[live.id, "Night", "Painting", null], [gone.id, "Day", "Bending TX", "No production unticked on Shifts"]]);
    expect(view?.days).toContain("2026-11-04");
    expect((await T.logView("2026-11-04"))?.zero.map((z) => z.dept)).toEqual(["Welding TX"]);
  });
});
