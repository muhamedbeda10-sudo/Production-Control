import { createHash } from "node:crypto";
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
    // the machine list the attendance notes are read by, as the plant's
    await db.machine.createMany({ skipDuplicates: true, data: ["Bodor 1 (B4-09)", "Bodor 2 (B4-10)", "B5-23", "B5-29", "Punch 2", "Punch 3"].map((name) => ({ name, dept: "Cut" })) });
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
    expect(flags.att[0]).toMatchObject({ replaces: true, again: false });
    expect(await db.trackRow.count()).toBe(1);

    const tick = { ...paper(), att: [{ cells: lvAtt, file: 1, anyway: false, replace: true }] };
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
    // putting the replaced row back on the Log would count the shift twice: asked about while the paper's row is live
    expect(await T.reviewLogChange({ kind: "restore", ids: [att[0].id] }, ALL)).toMatchObject({ rows: 1, flags: [{ id: att[0].id, why: ["a paper is recorded for this shift: 25 present"] }] });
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

  it("a paper's attendance is never typed over (ADR 0120); its row voided, a typed one stands in and each can be put back (REC-2)", async () => {
    const paperAtt: Cell[] = [46365, "Day", "Painting", 12, 0, "", "", 2, "", "read by AI from paint.jpg"];
    const got = await T.recordPapers({ log: [], att: [{ cells: paperAtt, file: 0, anyway: false }], files: [{ sha256: sha("d"), name: "paint.jpg", size: 5, url: null }] }, by, "paint.jpg");
    expect(got).toMatchObject({ ok: true, att: 1 });
    const t = { date: "2026-12-09", shift: "Day" as const, dept: "Painting", present: 14, absent: 0, overtime: 2 };
    expect(await T.saveTypedAttendance([{ ...t, was: { present: 12, absent: 0, overtime: 2 } }], by)).toEqual({ papers: ["Painting"] });
    const own = await db.trackRow.findFirstOrThrow({ where: { tab: "att", cells: { array_contains: ["Painting"] } } });
    const gone = await T.reviewLogChange({ kind: "void", ids: [own.id], reason: "bad read" }, ALL);
    expect(await T.saveLogChange({ kind: "void", ids: [own.id], reason: "bad read" }, (gone as { at: number }).at, by, "bad read", ALL)).toEqual({ rows: 1 });
    expect(await T.saveTypedAttendance([{ ...t, was: null }], by)).toEqual({ added: 1, changed: 0, cleared: 0 });
    const rows = await db.trackRow.findMany({ where: { tab: "att", cells: { array_contains: ["Painting"] } }, orderBy: { rowNo: "asc" } });
    expect(rows.map((r) => [(r.cells as Cell[])[3], r.voidedAt !== null, r.voidReason])).toEqual([[12, true, "bad read"], [14, false, null]]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow", rowId: String(rows[0].id), action: "update" } });
    expect(audit.changed).toEqual(["voided"]);
    // the Log lists the paper's row, struck through
    const view = await T.logView("2026-12-09");
    expect(view?.att.find((a) => a.id === rows[0].id)?.voided?.reason).toBe("bad read");
    // put back: asked about while the typed row is live, done plainly once it is voided
    expect(await T.reviewLogChange({ kind: "restore", ids: [rows[0].id] }, ALL)).toMatchObject({ flags: [{ id: rows[0].id, why: ["typed on Shifts for this shift: 14 present"] }] });
    // a row on a line whose Plan Tracker is not opened for the person: refused (#635), an attendance row by its shop
    const box = new Set(["LV", "MB"] as const);
    expect(await T.reviewLogChange({ kind: "void", ids: [rows[1].id], reason: "typed by mistake" }, box)).toEqual({ error: expect.stringMatching(/^Row \d+ \(Attendance .*Painting\): on a line whose Orders is not opened/) });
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
    expect(await T.saveLogChange({ kind: "void", ids: [rows[1].id], reason: "typed by mistake" }, (v as { at: number }).at, by, "typed by mistake", ALL)).toEqual({ rows: 1 });
    const r = await T.reviewLogChange({ kind: "restore", ids: [rows[0].id] }, ALL);
    expect(await T.saveLogChange({ kind: "restore", ids: [rows[0].id] }, (r as { at: number }).at, by, "", ALL)).toEqual({ rows: 1 });
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: rows[0].id } })).voidedAt).toBeNull();
    // two people on one attendance row (#1291): the page read before the first change is refused
    const held = { present: 12, absent: 0, vacation: null, rental: null, overtime: 2, leadman: null, note: ((await T.attRowCells(rows[0].id))![9] ?? "") as string };
    const first = { kind: "att" as const, id: rows[0].id, fix: { ...held, absent: 1 }, was: held };
    const ok = await T.reviewLogChange(first, ALL);
    expect(ok).toMatchObject({ rows: 1 });
    expect(await T.saveLogChange(first, (ok as { at: number }).at, by, "", ALL)).toEqual({ rows: 1 });
    expect(await T.reviewLogChange({ kind: "att", id: rows[0].id, fix: { ...held, vacation: 4 }, was: held }, ALL)).toEqual({ moved: true, error: expect.stringMatching(/absent is 1 now/) });
    // a blank Present clears a typed figure: the row is voided, not deleted
    const s = { ...t, dept: "Shot Blasting" };
    expect(await T.saveTypedAttendance([s], by)).toEqual({ added: 1, changed: 0, cleared: 0 });
    const n = await db.trackRow.count();
    expect(await T.saveTypedAttendance([{ ...s, present: null, absent: null, overtime: null }], by)).toEqual({ added: 0, changed: 0, cleared: 1 });
    expect(await db.trackRow.count()).toBe(n);
    expect((await db.trackRow.findFirstOrThrow({ where: { tab: "att", cells: { array_contains: ["Shot Blasting"] } } })).voidReason).toBe("cleared on Shifts");
  });

  // ---- ADR 0133: attendance is recorded once, a department of each line (its machine, another machine of it)
  const LINES = [["TR", "Laser Cutting TX", "B4-09", "B4-10"], ["LV", "Bending LV/MB", "B5-23", "B5-29"], ["MB", "Punching LV/MB", "Punch 2", "Punch 3"]] as const;
  const crew = (dept: string, note: string, day: number, present = 2): Cell[] => [day, "Day", dept, present, "", "", "", 2, "", note];
  const one = (cells: Cell[], c: string, yes: { anyway?: boolean; replace?: boolean } = {}) =>
    ({ log: [], att: [{ cells, file: 0, anyway: !!yes.anyway, replace: !!yes.replace }], files: [{ sha256: createHash("sha256").update(`${String(cells[2])} ${c}`).digest("hex"), name: `${c}.jpg`, size: 1, url: null }] });
  const liveOf = async (dept: string, day: number) => (await db.trackRow.findMany({ where: { tab: "att", voidedAt: null, cells: { array_contains: [dept] } }, orderBy: { id: "asc" } })).filter((r) => (r.cells as Cell[])[0] === day);
  const change = async (c: import("@/lib/server/tracking").LogChange, reason = "") => {
    const r = await T.reviewLogChange(c, ALL);
    return T.saveLogChange(c, (r as { at: number }).at, by, reason, ALL);
  };

  it.each(LINES)("%s: two photos of one attendance paper at once, one is in; its machine asks, another machine's crew does not", async (_l, dept, mine, other) => {
    const both = await Promise.all([T.recordPapers(one(crew(dept, `${mine} crew one`, 46370), "1"), by, "1.jpg"), T.recordPapers(one(crew(dept, `${mine} crew one`, 46370), "2"), by, "2.jpg")]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((both.find((r) => !r.ok) as { flags: import("@/lib/tracking/intake").PaperFlags }).flags.att[0]).toMatchObject({ again: true, replaces: false, why: [expect.stringMatching(/^possible repeat: .* already recorded for this shift, 2 present$/)] });
    expect((await T.recordPapers(one(crew(dept, `${other} crew two`, 46370), "3"), by, "3.jpg")).ok).toBe(true);
    expect((await T.recordPapers(one(crew(dept, `${mine} crew one`, 46370, 3), "4"), by, "4.jpg")).ok).toBe(false);
    expect((await T.recordPapers(one(crew(dept, `${mine} crew one`, 46370, 3), "4", { replace: true }), by, "4.jpg")).ok).toBe(false); // the other tick does not pass it
    expect((await T.recordPapers(one(crew(dept, `${mine} crew one`, 46370, 3), "4", { anyway: true }), by, "4.jpg")).ok).toBe(true);
    expect(await liveOf(dept, 46370)).toHaveLength(3);
  });

  it.each(LINES)("%s: a put-back that repeats a live row, or a row put back with it, asks; one that repeats nothing comes back", async (_l, dept, mine, other) => {
    const day = 46371;
    await T.recordPapers(one(crew(dept, `${mine} crew one`, day), "5"), by, "5.jpg");
    const [first] = await liveOf(dept, day);
    expect(await change({ kind: "void", ids: [first.id], reason: "bad read" }, "bad read")).toEqual({ rows: 1 });
    await T.recordPapers(one(crew(dept, `${mine} crew one`, day), "6"), by, "6.jpg");
    const [second] = await liveOf(dept, day);
    expect(await T.reviewLogChange({ kind: "restore", ids: [first.id] }, ALL)).toMatchObject({ rows: 1, flags: [{ id: first.id }] });
    expect(await change({ kind: "restore", ids: [first.id] })).toEqual({ error: expect.stringMatching(/Tick each row/) });
    // both voided, put back together: the second asks about the first
    await change({ kind: "void", ids: [second.id], reason: "x" }, "x");
    const pair = { kind: "restore" as const, ids: [first.id, second.id] };
    expect(((await T.reviewLogChange(pair, ALL)) as { flags: { id: number }[] }).flags.map((f) => f.id)).toEqual([second.id]);
    expect(await change({ ...pair, anyway: [second.id] })).toEqual({ rows: 2 });
    // another machine's crew: nothing repeated
    await T.recordPapers(one(crew(dept, `${other} crew two`, day), "7"), by, "7.jpg");
    const third = (await liveOf(dept, day)).at(-1)!;
    await change({ kind: "void", ids: [third.id], reason: "x" }, "x");
    expect(await T.reviewLogChange({ kind: "restore", ids: [third.id] }, ALL)).toMatchObject({ rows: 1, flags: [] });
  });

  it.each(LINES)("%s: a fix that makes a row repeat another asks, one agreed before does not; a reviewed paper's reason is asked with it", async (_l, dept, mine, other) => {
    const day = 46372, fix = { present: 2, absent: null, vacation: null, rental: null, overtime: 2, leadman: null, note: "" };
    await T.recordPapers(one(crew(dept, `${mine} crew one`, day), "8"), by, "8.jpg");
    await T.recordPapers(one(crew(dept, `${other} crew two`, day), "9"), by, "9.jpg");
    const row = (await liveOf(dept, day)).at(-1)!, to = (note: string, present = 2, anyway: number[] = []) => ({ kind: "att" as const, id: row.id, fix: { ...fix, present, note }, anyway });
    const flagsOf = async (c: import("@/lib/server/tracking").LogChange) => ((await T.reviewLogChange(c, ALL)) as { flags: { id: number }[] }).flags.map((f) => f.id);
    expect(await flagsOf(to(`${other} crew two`, 3))).toEqual([]); // its own figures, its own machine
    expect(await flagsOf(to(`${mine} crew two`, 3))).toEqual([row.id]); // the note now names the other row's machine
    expect(await flagsOf(to("night crew"))).toEqual([row.id]); // no machine now, the same figures
    expect(await change(to(`${mine} crew two`))).toEqual({ error: expect.stringMatching(/Tick each row/) });
    expect(await change(to(`${mine} crew two`, 2, [row.id]))).toEqual({ rows: 1 });
    expect(await flagsOf(to(`${mine} crew two`, 4))).toEqual([]); // it met that row before: agreed already
    await change(to(`${other} crew two`));
    await db.trackRecording.update({ where: { id: row.recordingId! }, data: { reviewedAt: new Date() } });
    expect(await T.reviewLogChange(to(`${mine} crew two`), ALL)).toMatchObject({ reviewed: true, flags: [{ id: row.id }] });
    expect(await change(to(`${mine} crew two`))).toEqual({ error: expect.stringMatching(/Tick each row.*Its paper was reviewed/) });
    expect(await change(to(`${mine} crew two`, 2, [row.id]), "machine misread")).toEqual({ rows: 1 });
  });

  it("putting back a voided recording after its paper was read again flags each row, saved only with its own tick (REC-3)", async () => {
    const line: Cell[] = [46365, "Day", "Cutting", "Bodor 2", "TX-12007", "Yoke", 4, "read by AI from yoke.jpg", "", "", ""];
    const yoke = { log: [{ cells: line, file: 0, anyway: false }], att: [], files: [{ sha256: sha("e"), name: "yoke.jpg", size: 7, url: null }] };
    const a = await T.recordPapers(yoke, by, "yoke.jpg");
    expect(a).toMatchObject({ ok: true, log: 1 });
    const aIds = (await db.trackRow.findMany({ where: { recordingId: (a as { recording: number }).recording } })).map((r) => r.id);
    const v = await T.reviewLogChange({ kind: "void", ids: aIds, reason: "bad read" }, ALL);
    expect(await T.saveLogChange({ kind: "void", ids: aIds, reason: "bad read" }, (v as { at: number }).at, by, "bad read", ALL)).toEqual({ rows: 1 });
    // the same paper read again as B: A's rows are voided, so it is not flagged
    expect(await T.recordPapers(yoke, by, "yoke.jpg")).toMatchObject({ ok: true, log: 1 });
    // A put back would count the line twice: each row is flagged, as Confirm flags it
    const r = await T.reviewLogChange({ kind: "restore", ids: aIds }, ALL);
    expect(r).toMatchObject({ rows: 1, flags: [{ id: aIds[0], what: "4 × Yoke at Cutting, 2026-12-09 Day", why: ["already recorded", "this paper was recorded before"] }] });
    const at = (r as { at: number }).at;
    expect(await T.saveLogChange({ kind: "restore", ids: aIds }, at, by, "", ALL)).toEqual({ error: expect.stringMatching(/Tick each row you mean to count again/) });
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: aIds[0] } })).voidedAt).not.toBeNull();
    expect(await T.saveLogChange({ kind: "restore", ids: aIds, anyway: aIds }, at, by, "", ALL)).toEqual({ rows: 1 });
    // a put-back that meets nothing recorded since is not flagged
    const b = await db.trackRow.findFirstOrThrow({ where: { tab: "log", recordingId: { not: null }, voidedAt: null }, orderBy: { id: "desc" } });
    const vb = await T.reviewLogChange({ kind: "void", ids: [b.id], reason: "twice" }, ALL);
    await T.saveLogChange({ kind: "void", ids: [b.id], reason: "twice" }, (vb as { at: number }).at, by, "twice", ALL);
    const va = await T.reviewLogChange({ kind: "void", ids: aIds, reason: "again" }, ALL);
    await T.saveLogChange({ kind: "void", ids: aIds, reason: "again" }, (va as { at: number }).at, by, "again", ALL);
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
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, part: "Coil", qty: 5 } }, at, by, "", ALL)).toEqual({ error: expect.stringMatching(/Tick each row/) });
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, qty: 7 } }, at, by, "", ALL)).toEqual({ rows: 1 });
    // a page read before that fix changes another field: refused, the figure is not put back (#1291)
    const old = { kind: "fix" as const, id, fix: { ...fix, shift: "Night" }, was: fix };
    expect(await T.reviewLogChange(old, ALL)).toEqual({ moved: true, error: expect.stringMatching(/quantity is 7 now/) });
    expect(await T.reviewLogChange({ ...old, fix: { ...fix, qty: 7, shift: "Night" }, was: { ...fix, qty: 7 } }, ALL)).toMatchObject({ rows: 1 });
    expect(((await db.trackRow.findUniqueOrThrow({ where: { id } })).cells as Cell[]).slice(0, 7)).toEqual([46365, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-12006", "Tank", 7]);
    const again = await review({ part: "Coil", qty: 5 });
    expect(await T.saveLogChange({ kind: "fix", id, fix: { ...fix, part: "Coil", qty: 5 }, anyway: [id] }, (again as { at: number }).at, by, "two coils", ALL)).toEqual({ rows: 1 });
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

  it("the kind of extra work changes alone: its item, quantity and day stay, the old one in Change history (#1327)", async () => {
    const cells: Cell[] = [46365, "Day", "MB", "Welding", "", "Re stud bolt", 215, "Other", "", "from a.jpg"];
    const row = await db.trackRow.create({ data: { tab: "extra", rowNo: 9_000_001, cells: cells as never, origin: "app" } });
    const change = { kind: "extra" as const, ids: [row.id], to: "Rework" as const };
    const seen = await T.reviewLogChange(change, ALL);
    expect(seen).toMatchObject({ rows: 1, moved: [], flags: [] });
    expect(await T.reviewLogChange(change, new Set(["TR"]))).toMatchObject({ error: expect.any(String) });
    expect((seen as { lines?: { before: string; after: string }[] }).lines?.[0]).toMatchObject({ before: expect.stringMatching(/Other$/), after: expect.stringMatching(/Rework$/) });
    // the page held another kind (#1291): someone changed it since
    expect(await T.reviewLogChange({ ...change, was: [{ id: row.id, kind: "Scrap" }] }, ALL)).toMatchObject({ moved: true });
    expect(await T.saveLogChange(change, (seen as { at: number }).at, by, "a rework on its paper", ALL)).toEqual({ rows: 1 });
    expect((await db.trackRow.findUniqueOrThrow({ where: { id: row.id } })).cells).toEqual(cells.map((c, i) => (i === 7 ? "Rework" : c)));
    const kept = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow", rowId: String(row.id) }, orderBy: { id: "desc" } });
    expect(kept).toMatchObject({ reason: "a rework on its paper", before: { cells } });
    expect(await T.reviewLogChange(change, ALL)).toMatchObject({ error: expect.stringMatching(/Nothing to change/) });
    // a production row has no kind
    const log = await db.trackRow.findFirstOrThrow({ where: { tab: "log" } });
    expect(await T.reviewLogChange({ ...change, ids: [log.id] }, ALL)).toMatchObject({ error: expect.any(String) });
  });
});
