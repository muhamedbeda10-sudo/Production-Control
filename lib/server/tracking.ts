import "server-only";
import type { Prisma } from "@prisma/client";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { accessToken, batchValues, sheetGet } from "@/lib/server/googleSheets";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";
import { ENG, type Cell, type TrackInputs, type TrackOutput } from "@/lib/tracking/engine";
import { APP_ROW0, TYPED_NOTE, attKeyOf, intakeVocab, logCells, typedAttCells, type AttFigures, type LogDraft, type TypedAtt } from "@/lib/tracking/intake";
import { expectedPapers, stageWarnings, type PaperChip } from "@/lib/tracking/paperChecks";
import { engineWeeklyTracker } from "@/lib/tracking/engineWeekly";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { attendanceDays, engineAttendance, type EngineAttRow, lvTrackerRows, trTrackerRows } from "@/lib/tracking/oldTracker";
import type { RosterDept } from "@/lib/domain/shifts";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import type { LvTrackerRow } from "@/lib/server/lvTracker";
import { COUNTED, fromRows, toRows, voidedCells, type InputRow } from "@/lib/tracking/inputs";
import { addedView, applyTxPlanDiff, monthTotals, movedOrders, txPlanDiff, type MovedOrder, type TxPlanDiff, type TxPlanFile } from "@/lib/tracking/planUpload";
import { attEntries, fixedFields, fixedLogCells, logEntries, movedMos, rowSubject, type AttEntry, type LogEntry, type LogFix, type LogSourceRow, type MovedMo } from "@/lib/tracking/recordingLog";
import { INPUT_RANGES, META_CELLS, a1Of, inputsFromSheet } from "@/lib/tracking/sheetInputs";
import { LIST_MAX, MTR_GONE, MTR_RANGE, MTR_SHEET, MtrSyncRefused, mtrDates, mtrFromSheet, mtrPlan, mtrRefusal, type MtrCounts, type MtrDetails, type MtrRead } from "@/lib/tracking/mtrSync";
import { SHIFTS, isoOf, serialOf, shiftOf } from "@/lib/tracking/views";
import { bookCheckFailed, bookRun, monthLabel, reportBook, type BookRun } from "@/lib/tracking/excelReport";

// The tracking engine's inputs in the database, and the engine run on them (app cutover from the planning sheet, S1).
// The inputs are taken whole from the sheet (or an inputs file) and replace the sheet's rows before; rows recorded in
// the app (the AI intake, origin "app") are kept beside them.

/** The planning sheet (Google Sheets id). */
const PLANNING_SHEET = process.env.PLANNING_SHEET_ID ?? "19lcGOLgDNhf7TnLhKJZJ-W0G_84zOhzo7qelKZ1jmTs";
const CHUNK = 1000;
/** One write into the tracking inputs at a time (papers, typed attendance, plan uploads): they take row numbers. */
const TRACK_LOCK = 7381001;
/** One MTR sync at a time, from before the sheet is read to the write (a second one meanwhile: 409 busy). */
const MTR_SYNC_LOCK = 7381002;

/** Replaces the inputs in force with these, in one transaction. The rows recorded in the app after the sheet's rows
 *  (APP_ROW0 on: papers, typed attendance) stay, so the sheet's row numbers are its own; app rows among the sheet's
 *  (an uploaded plan's orders and stage rows) go with them, the new inputs being the whole list.
 *  The MTR rows are the hourly MTR sync's (Codex's review 10-12): they stay as they are, with its watermark
 *  (TrackMeta.mtrReadAt), and the inputs' own 'mtr' rows are not taken, unless `replaceMtr` says so; then the inputs'
 *  'mtr' rows replace them all (gone ones too) and the watermark becomes `mtrReadAt`, when those rows were read (null:
 *  none, the next sync is taken whatever its read time). */
export async function saveInputs(inp: TrackInputs, source: "sheet" | "file", by: string | null, opt: { replaceMtr?: boolean; mtrReadAt?: Date | null } = {}): Promise<{ rows: number; appRows: number; mtrKept: number }> {
  const { meta, rows: all } = toRows(inp);
  const keepMtr = !opt.replaceMtr, rows = keepMtr ? all.filter((r) => r.tab !== "mtr") : all;
  let appRows = 0, mtrKept = 0;
  await prisma.$transaction(async (tx) => {
    // the same lock as a paper's Confirm and the MTR sync (Codex's review 10-12): neither writes into rows being replaced.
    // Its callers (the first start's seed, the tracking:sync script) hold no lock: none waits on another here.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    // a sheet row voided or fixed on the Log (H4) would come back as it was: refused, never undone quietly
    const touched = await tx.trackRow.count({ where: { origin: "sheet", OR: [{ voidedAt: { not: null } }, { changedAt: { not: null } }] } });
    if (touched) throw new Error(`${touched} sheet row(s) were voided or fixed on the Log; reloading the sheet would undo that. Refused.`);
    // the sheet's rows, and app rows placed among them (a plan upload's orders): the new rows take those numbers
    const old = { OR: [{ origin: { in: ["sheet", MTR_GONE] } }, { rowNo: { lt: APP_ROW0 } }] };
    await tx.trackRow.deleteMany({ where: keepMtr ? { ...old, tab: { not: "mtr" } } : old });
    appRows = await tx.trackRow.count({ where: { origin: "app" } });
    if (keepMtr) mtrKept = await tx.trackRow.count({ where: { tab: "mtr", origin: { in: ["sheet", MTR_GONE] } } });
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.trackRow.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ tab: r.tab, rowNo: r.rowNo, cells: r.cells })) });
    }
    const m = { rd: meta.rd === "" ? null : meta.rd, shift: meta.shift, source, rows: rows.length + appRows + mtrKept, engineVer: ENG.VER, importedAt: new Date(), importedBy: by };
    // the MTR state (its rows' error flag, the watermark) is the sync's, unless its rows are replaced here
    const mtr = keepMtr ? {} : { mtrError: meta.mtrError, mtrReadAt: opt.mtrReadAt ?? null };
    await tx.trackMeta.upsert({ where: { id: 1 }, create: { id: 1, ...m, ...mtr }, update: { ...m, ...mtr } });
  }, { timeout: 120_000, maxWait: 30_000 }); // may wait behind a paper's Confirm on the lock
  inputsChanged();
  return { rows: rows.length, appRows, mtrKept };
}

/** The MTR sync's result (POST /api/tracking/mtr-sync): the counts (mtrSync.ts MtrCounts), the rows listed, and
 *  whether anything was written. */
interface MtrSyncResult extends MtrCounts { written: boolean; details: MtrDetails }

/** The MTR rows read (`sheet`, or read here: the read function), taken into the 'mtr' rows from the sheet by key
 *  (mtrSync.ts mtrPlan), in one transaction (Codex's reviews 10-12):
 *  - the sync's lock first (another sync meanwhile: refused, 409 busy), then the rows read: `readAt` = when (none: now,
 *    the lock taken, before the sheet is read), then the inputs' lock to write;
 *  - a run whose rows were read at or before the last run taken (TrackMeta.mtrReadAt, the watermark) is refused (409
 *    stale): an older read never overwrites a newer one; every run taken moves the watermark, unchanged ones too;
 *  - a new key is inserted after the last MTR row, a row whose cells differ is updated in place (its rowNo kept), a live
 *    row the sheet no longer has becomes MTR_GONE (kept, never deleted, left out of the engine), a gone row back in the
 *    sheet is live again in place; a key with a row the engine cannot count is held as it is. No other tab and no app
 *    row is touched.
 *  Column A is made day serials first (mtrDates). Refused (MtrSyncRefused, nothing written) by the guards. Nothing new
 *  = only the watermark moves; otherwise TrackMeta moves (importedAt, rows, importedBy, mtrError cleared; rd, shift and
 *  source as they were) and the cache is dropped and loaded again at once (inputsChanged, as every write of the inputs). */
export async function saveMtrRows(sheet: MtrRead | (() => Promise<MtrRead>), now = new Date(), readAt?: Date): Promise<MtrSyncResult> {
  const res = await prisma.$transaction(async (tx) => {
    const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${MTR_SYNC_LOCK}) AS ok`;
    if (!lock?.ok) throw new MtrSyncRefused("An MTR sync is already running: this one stopped (the next one takes the sheet).", 409, "busy");
    const at = readAt ?? new Date(); // the sheet: read from now on
    // the sheet read under the sync's lock, not the inputs' (a paper's Confirm is not kept waiting on Google)
    const today = serialOf(factoryDayISO(now))!;
    const dated = mtrDates(typeof sheet === "function" ? await sheet() : sheet, today), read = dated.read;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`; // the same lock as a paper's Confirm
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { mtrError: true, mtrReadAt: true } });
    if (!meta) throw new MtrSyncRefused("The app has no tracking inputs yet: nothing to add the MTR rows to.", 409, "no-inputs");
    if (meta.mtrReadAt && at <= meta.mtrReadAt) {
      throw new MtrSyncRefused(`These rows were read at ${at.toISOString()}, not after those of the last run taken (read at ${meta.mtrReadAt.toISOString()}): not taken.`, 409, "stale");
    }
    // every origin from the sheet, gone ones too: the sync revives them and keeps their rowNo
    const held = await tx.trackRow.findMany({ where: { tab: "mtr", origin: { in: ["sheet", MTR_GONE] } }, select: { rowNo: true, cells: true, origin: true }, orderBy: { rowNo: "asc" } });
    const plan = mtrPlan(held.map((r) => ({ rowNo: r.rowNo, cells: r.cells as Cell[], gone: r.origin === MTR_GONE })), read.rows, read.sheetRows, today);
    const seen = { ...plan.counts, ...dated.counts, added: undefined, changed: undefined, gone: undefined, revived: undefined }; // a refused run: nothing written
    const refused = mtrRefusal(read, seen.stored);
    if (refused) {
      const left = refused.reason === "below-98pct" && plan.counts.gone ? ` (${plan.counts.gone} of the live rows stored are not in the sheet)` : "";
      throw new MtrSyncRefused(refused.message + left, 422, refused.reason, seen);
    }
    const details = { ...plan.details, corrected: dated.corrected.slice(0, LIST_MAX), skipped: dated.skipped.slice(0, LIST_MAX) };
    const result = { ...plan.counts, ...dated.counts, details, written: false };
    if (!plan.insert.length && !plan.update.length && !plan.revive.length && !plan.gone.length && !meta.mtrError) {
      await tx.trackMeta.update({ where: { id: 1 }, data: { mtrReadAt: at } }); // taken: the watermark moves, the cache stays
      return result;
    }
    for (const u of plan.update) await tx.trackRow.update({ where: { tab_rowNo: { tab: "mtr", rowNo: u.rowNo } }, data: { cells: u.cells } });
    for (const u of plan.revive) await tx.trackRow.update({ where: { tab_rowNo: { tab: "mtr", rowNo: u.rowNo } }, data: { cells: u.cells, origin: "sheet" } });
    if (plan.gone.length) await tx.trackRow.updateMany({ where: { tab: "mtr", rowNo: { in: plan.gone } }, data: { origin: MTR_GONE } });
    if (plan.insert.length) {
      // after the last MTR row among the sheet's numbers (an app row there too: none today), before the app's own
      // every origin: a new row's rowNo comes after every stored one, gone ones too
      const last = await tx.trackRow.aggregate({ where: { tab: "mtr", rowNo: { lt: APP_ROW0 } }, _max: { rowNo: true } });
      const from = (last._max.rowNo ?? -1) + 1;
      if (from + plan.insert.length > APP_ROW0) throw new MtrSyncRefused(`No row numbers left for ${plan.insert.length} new MTR rows.`, 409, "full", seen);
      for (let i = 0; i < plan.insert.length; i += CHUNK) {
        await tx.trackRow.createMany({ data: plan.insert.slice(i, i + CHUNK).map((cells, k) => ({ tab: "mtr", rowNo: from + i + k, cells, origin: "sheet" })) });
      }
    }
    const by = `mtr sync ${factoryDayISO(now)} ${factoryClockHHMM(now)}`;
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, importedBy: by, mtrError: false, mtrReadAt: at, rows: { increment: plan.insert.length } } });
    return { ...result, written: true };
  }, { timeout: 120_000, maxWait: 30_000 }); // the sheet read, and may wait behind a paper's Confirm on the lock
  if (res.written) inputsChanged();
  return res;
}

/** One MTR sync run as its log keeps it (MtrSyncRun). */
export type MtrRunEntry = { source: "sheet" | "body"; result: string; tookMs: number; message?: string | null; details?: MtrDetails | null } & Partial<MtrCounts>;

/** Keeps a run in the log. Never throws: a log that cannot be written must not turn a sync into a failure. */
export async function logMtrRun(e: MtrRunEntry, at = new Date()): Promise<void> {
  try {
    await prisma.mtrSyncRun.create({
      data: {
        at, source: e.source, result: e.result.slice(0, 100), tookMs: e.tookMs, message: e.message?.slice(0, 1000) ?? null,
        read: e.read ?? null, stored: e.stored ?? null, added: e.added ?? null, changed: e.changed ?? null, gone: e.gone ?? null, revived: e.revived ?? null, missing: e.missing ?? null, badQty: e.badQty ?? null,
        textDates: e.textDates ?? null, textDatesConverted: e.textDatesConverted ?? null, datesCorrected: e.datesCorrected ?? null, datesSkipped: e.datesSkipped ?? null,
        ...(e.details ? { details: e.details as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  } catch (err) {
    console.error("mtr sync: the run could not be logged", err);
  }
}

/** The last runs of the MTR sync, newest first. */
export async function mtrSyncRuns(take = 20) {
  return prisma.mtrSyncRun.findMany({ orderBy: [{ at: "desc" }, { id: "desc" }], take });
}

/** The MTR sheet's rows now, read with the app's service account (it must be shared with it: SheetReadError). */
export async function readMtrSheet(): Promise<MtrRead> {
  const token = await accessToken();
  const sheet = process.env.MTR_SHEET_ID || MTR_SHEET.id, what = `the MTR sheet ('${MTR_SHEET.name}')`;
  const [[raw = []], [shown = []]] = await Promise.all([
    batchValues(sheet, token, [MTR_RANGE], "UNFORMATTED_VALUE", what),
    batchValues(sheet, token, [MTR_RANGE], "FORMATTED_VALUE", what),
  ]);
  // two reads: a row added or removed between them would pair a row's values with another's formats
  if (raw.length !== shown.length) throw new MtrSyncRefused("The MTR sheet changed while it was read: try again.", 503, "sheet-moved");
  return mtrFromSheet(raw, shown);
}

/** A paper kept with its recording (H4): its name, and where it is served (null: not kept). */
export interface RecordedFile { name: string; url: string | null; size: number }

/** Rows recorded in the app (a paper the AI read, checked and confirmed): one recording (who, when, the papers kept),
 *  the rows added after the last row of their tab, a Change history row each, in one transaction, and the report
 *  recomputed from them (TrackMeta.importedAt moves, the cache follows it). */
export async function appendAppRows(add: { log: Cell[][]; att: Cell[][] }, by: { id: number | null; name: string | null }, fromFile: string, files: readonly RecordedFile[] = []): Promise<{ log: number; att: number; recording: number | null }> {
  if (!add.log.length && !add.att.length) return { log: 0, att: 0, recording: null };
  const now = new Date();
  const recording = await prisma.$transaction(async (tx) => {
    // one record at a time: two Confirms at once would both take the same next row numbers
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const rec = await tx.trackRecording.create({ data: { kind: "papers", at: now, byId: by.id, byName: by.name, files: files as unknown as object[] } });
    for (const tab of ["log", "att"] as const) {
      const cells = add[tab];
      if (!cells.length) continue;
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab, rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      const from = (last._max.rowNo ?? APP_ROW0 - 1) + 1;
      const made = await tx.trackRow.createManyAndReturn({
        data: cells.map((c, i) => ({ tab, rowNo: from + i, cells: c, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: fromFile.slice(0, 300), recordingId: rec.id })),
        select: { id: true, cells: true },
      });
      await tx.auditLog.createMany({ data: made.map((r) => ({ table: "TrackRow", rowId: String(r.id), action: "insert", actorId: by.id, actorName: by.name, subject: rowSubject(tab, r.cells as Cell[]), after: { cells: r.cells as Cell[], file: fromFile.slice(0, 300) } })) });
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: add.log.length + add.att.length } } });
    return rec.id;
  }, { timeout: 60_000, maxWait: 30_000 });
  inputsChanged();
  return { log: add.log.length, att: add.att.length, recording };
}

/** After a write: the cache goes, and the new inputs are loaded (and their runs made) at once, while the screen that
 *  wrote is still answering, not when the next screen asks. */
function inputsChanged() {
  S.cache = null;
  const inNextServer = Boolean(process.env.NEXT_RUNTIME); // a script (tracking:sync) has nobody to read it
  if (inNextServer) void warmTracking();
}

/** Attendance typed on the Shifts tab (Beda 09-12 18:01: manual and Read papers both). A department's rows of that day +
 *  shift (from the sheet, a paper or an earlier typing; two of them would be counted twice) give way to one row typed
 *  here, an app row after the app's rows, so a sheet sync never takes it back; a blank Present clears them. One
 *  transaction, a Change history row per row written or removed, and the report recomputed (TrackMeta.importedAt). */
export async function saveTypedAttendance(rows: readonly TypedAtt[], by: { id: number | null; name: string | null }): Promise<{ added: number; changed: number; cleared: number }> {
  let added = 0, changed = 0, cleared = 0;
  if (!rows.length) return { added, changed, cleared };
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`; // the same lock as a paper's Confirm
    const held = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: { id: true, rowNo: true, cells: true, voidedAt: true }, orderBy: { rowNo: "asc" } });
    const byKey = new Map<string, typeof held>();
    // a row voided on the Log counts for nothing and is kept, struck through: typing gives way to the live rows only
    for (const r of held) if (!r.voidedAt) { const k = attKeyOf(r.cells as Cell[]), list = byKey.get(k); if (list) list.push(r); else byKey.set(k, [r]); }
    let next = Math.max(APP_ROW0 - 1, ...held.map((r) => r.rowNo)) + 1, removed = 0;
    for (const t of rows) {
      const keyCells = typedAttCells(t), subject = rowSubject("att", keyCells);
      const same = byKey.get(attKeyOf(keyCells)) ?? [];
      const cells = t.present === null ? null : typedAttCells(t, same[0]?.cells as Cell[] | undefined);
      if (cells && same.length === 1 && JSON.stringify(same[0].cells) === JSON.stringify(cells)) continue;
      for (const r of same) {
        await tx.trackRow.delete({ where: { id: r.id } });
        await tx.auditLog.create({ data: { table: "TrackRow", rowId: String(r.id), action: "delete", actorId: by.id, actorName: by.name, subject, before: r.cells as Cell[] } });
        removed++;
      }
      if (!cells) { if (same.length) cleared++; continue; }
      const row = await tx.trackRow.create({ data: { tab: "att", rowNo: next++, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "typed on Shifts" } });
      await tx.auditLog.create({ data: { table: "TrackRow", rowId: String(row.id), action: "insert", actorId: by.id, actorName: by.name, subject, before: same[0]?.cells as Cell[] | undefined, after: cells } });
      if (same.length) changed++; else added++;
    }
    if (added + changed + cleared) await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: added + changed - removed } } });
  }, { timeout: 60_000, maxWait: 30_000 }); // may wait behind a paper's Confirm on the lock
  inputsChanged();
  return { added, changed, cleared };
}

/** A day's attendance rows by "shift|department" (lower case, as attKeyOf): the figures the Shifts form starts from, and
 *  who gave them; `at` = the inputs' load time (the form starts again when it moves). */
export async function attOfDay(dayISO: string): Promise<{ at: number; depts: string[]; rows: Record<string, AttFigures> }> {
  const held = await inputsInForce(), rd = serialOf(dayISO);
  if (!held || rd === null) return { at: 0, depts: [], rows: {} };
  const n = (c: Cell | undefined) => (typeof c === "number" ? c : null);
  return { at: held.at, depts: intakeVocab(held.inp).depts, rows: Object.fromEntries((held.inp.att ?? []).filter((r) => typeof r[0] === "number" && Math.floor(r[0]) === rd).map((r) => [
    `${String(r[1]).trim().toLowerCase()}|${String(r[2]).trim().toLowerCase()}`,
    { present: n(r[3]), absent: n(r[4]), overtime: n(r[7]), from: String(r[9] ?? "") === TYPED_NOTE ? "Typed" : "From the papers" },
  ])) };
}

/** The inputs in force as a meta row reads them: the MTR rows the sheet no longer has (MTR_GONE) left out. */
async function loadInputs(meta: { rd: number | null; shift: string; mtrError: boolean }): Promise<TrackInputs> {
  // the rows counted (COUNTED: an MTR row gone from the sheet is kept, not counted); fromRows blanks a voided row (H4)
  const rows = await prisma.trackRow.findMany({ where: COUNTED, select: { tab: true, rowNo: true, cells: true, origin: true, voidedAt: true } });
  return fromRows({ rd: meta.rd ?? "", shift: meta.shift, mtrError: meta.mtrError }, rows as unknown as InputRow[]);
}

// The inputs in force and the engine's result for a few report days + shifts (a run takes about half a second), kept
// in memory until the inputs change (TrackMeta.importedAt): reading 20,000 input rows again per screen is the slow part.
// A load or a run already under way is shared by the requests that arrive meanwhile.
type Held = { at: number; inp: TrackInputs; days: number[]; runs: Map<string, Promise<TrackOutput>>; warmed?: boolean };
type TrackerRows = { at: number; got: Promise<{ tr: MasterTrackerRow[]; lv: LvTrackerRow[] }> };
type TrackState = { ver: string; cache: Held | null; loading: { at: number; got: Promise<Held> } | null; trackerRows: TrackerRows | null; seeding: Promise<boolean> | null };
// One copy per server process: Next builds the pages, the API routes and the start-up hook as separate bundles, each
// with its own copy of this file, and they must share what is loaded (a new engine version starts it afresh).
const G = globalThis as { __tracking?: TrackState };
if (G.__tracking?.ver !== ENG.VER) G.__tracking = { ver: ENG.VER, cache: null, loading: null, trackerRows: null, seeding: null };
const S = G.__tracking!;
const KEEP = 10; // the last runs used (a hit moves to the back): the screens' day, its day and night shifts and the Dashboard's recent days (warmed below), a Shifts day, the Read papers checks (about 7 MB each)

/** The planning sheet's last state (Beda 09-12: the app is the source from now on), shipped with the app: a database
 *  with no inputs yet (the server's first start) takes it once, by itself. */
const SHEET_FINAL = path.join(process.cwd(), "data/tracking/sheet-final-2026-12-09.json.gz");
function seedFromSheetFinal(): Promise<boolean> {
  S.seeding ??= (async () => {
    try {
      const inp = JSON.parse(gunzipSync(await readFile(SHEET_FINAL)).toString("utf8")) as TrackInputs;
      if (await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { id: true } })) return true;
      // a database with no inputs has no MTR rows either: the state's own are taken (no watermark: the first sync is)
      const r = await saveInputs(inp, "file", "the sheet's last state (09-12)", { replaceMtr: true, mtrReadAt: null });
      console.log(`tracking: took the sheet's last state (${r.rows} rows)`);
      return true;
    } catch (e) {
      console.error("tracking: the sheet's last state could not be taken", e);
      return false;
    } finally {
      S.seeding = null;
    }
  })();
  return S.seeding;
}

async function inputsInForce(): Promise<Held | null> {
  const meta = async () => prisma.trackMeta.findUnique({ where: { id: 1 }, select: { rd: true, shift: true, mtrError: true, importedAt: true } });
  let m = await meta();
  if (!m && (await seedFromSheetFinal())) m = await meta();
  if (!m) return null;
  const at = m.importedAt.getTime();
  if (S.cache?.at === at) return S.cache;
  if (S.loading?.at !== at) {
    const got = loadInputs(m).then((inp): Held => ({ at, inp, days: ENG.logDays(inp), runs: new Map() }));
    S.loading = { at, got };
    // a load overtaken by a newer write is dropped, not cached
    got.then((h) => { if (S.loading?.got === got && (S.cache === null || S.cache.at <= h.at)) S.cache = h; }, () => {}).finally(() => { if (S.loading?.got === got) S.loading = null; });
  }
  return S.loading.got;
}

const WHOLE_DAY = SHIFTS[0].engine; // the screens' own run; the engine's Paper gaps result is a whole-day one

// The report screens' day picker (the Dashboard's above all) moves back a day at a time: once one is opened on a set of
// inputs, the previous days' whole-day runs are made in the background, one at a time with a pause between them (a run
// holds the server for about half a second), so a picked day finds its run ready instead of waiting for it.
const PREVIOUS_DAYS = 5, WARM_GAP_MS = 250;
function warmRecentDays(held: Held) {
  if (held.warmed) return;
  held.warmed = true;
  // the newest day's day and night shifts (the Dashboard's Shift filter), then the previous days' whole days
  const runs = [
    ...(held.days[0] !== undefined ? SHIFTS.slice(1).map((sh) => ({ rd: held.days[0], shift: sh.engine as string })) : []),
    ...held.days.slice(1, 1 + PREVIOUS_DAYS).map((rd) => ({ rd, shift: WHOLE_DAY as string })),
  ].filter((r) => !held.runs.has(`${r.rd}|${r.shift}`));
  const next = (i: number) => {
    if (S.cache !== held || i >= runs.length) return;
    void runOf(held, runs[i]).out.catch(() => {}).finally(() => setTimeout(() => next(i + 1), WARM_GAP_MS));
  };
  setTimeout(() => next(0), WARM_GAP_MS);
}

/** Loads the inputs and makes the newest day's run, which every screen opens on (app/api/tracking/warm: the server's
 *  start, so the first screen opened after a deploy does not wait for it). */
export async function warmTracking(): Promise<void> {
  await engineTracker().catch(() => null);
}

// ---------- the TX monthly plan file into the plan list (Beda 09-12 18:01, D219) ----------

/** What the review shows before Confirm. */
export interface TxPlanReview {
  at: number;
  month: string;
  added: { mo: string; bom: string; qty: number; remark: string; marked: string[]; unknownBom: boolean }[];
  changed: { mo: string; set: { field: string; was: Cell; now: Cell }[]; kept: { field: string; was: Cell; now: Cell }[] }[];
  notInFile: { mo: string; qty: Cell }[];
  otherMonth: { mo: string; month: string }[];
  moved: MovedOrder[];
  /** The month's orders and units in the list, before and after. */
  units: { mos: [number, number]; qty: [number, number] };
}

/** The file against the list in force, and the engine run on both: what Confirm would change, and the orders whose
 *  figures it moves. Nothing is written. */
export async function reviewTxPlan(file: TxPlanFile): Promise<TxPlanReview | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const { inp } = held;
  const diff = txPlanDiff(file, inp.plans.TX, inp.calc, inp.pmap);
  const after = applyTxPlanDiff(inp.plans.TX, inp.calc, diff);
  const before = await runOf(held, { shift: WHOLE_DAY }).out;
  const now = diff.added.length || diff.changed.some((c) => c.set.length) ? ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: after.plan }, calc: after.calc, shift: WHOLE_DAY }) : before;
  const [m0, q0] = monthTotals(inp.plans.TX, diff.month), [m1, q1] = monthTotals(after.plan, diff.month);
  return {
    at: held.at,
    month: diff.month,
    added: diff.added.map(addedView),
    changed: diff.changed.map((c) => ({ mo: c.mo, set: c.set.map(({ field, was, now }) => ({ field, was, now })), kept: c.kept })),
    notInFile: diff.notInFile,
    otherMonth: diff.otherMonth,
    moved: movedOrders(inp.plans.TX, before.plans.TX, after.plan, now.plans.TX),
    units: { mos: [m0, m1], qty: [q0, q1] },
  };
}

/** Confirm: the reviewed file written into the list, refused when the list changed since the review (`at`). New orders
 *  go in after their month's last order (the rows after them move down), changed quantities in place, the new orders'
 *  stage rows after the last; a Change history row per order, the report recomputed. */
export async function saveTxPlan(file: TxPlanFile, at: number, by: { id: number | null; name: string | null }, fromFile: string): Promise<{ added: number; changed: number } | { stale: true }> {
  const held = await inputsInForce();
  if (!held || held.at !== at) return { stale: true };
  const diff: TxPlanDiff = txPlanDiff(file, held.inp.plans.TX, held.inp.calc, held.inp.pmap);
  const set = diff.changed.filter((c) => c.set.length);
  if (!diff.added.length && !set.length) return { added: 0, changed: 0 };
  const now = new Date(), subject = (mo: string) => `Plan ${diff.month} ${mo}`;
  const stale = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (meta?.importedAt.getTime() !== at) return true;
    const rows = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "plan:TX" }, select: { id: true, rowNo: true, cells: true }, orderBy: { rowNo: "asc" } });
    for (const c of set) {
      const r = rows[c.at], cells = [...(r.cells as Cell[])];
      for (const s of c.set) cells[s.col] = s.now;
      await tx.trackRow.update({ where: { id: r.id }, data: { cells } });
      await tx.auditLog.create({ data: { table: "TrackRow", rowId: String(r.id), action: "update", actorId: by.id, actorName: by.name, subject: subject(c.mo), changed: c.set.map((x) => x.field), before: r.cells as Cell[], after: { cells, file: fromFile } } });
    }
    if (diff.added.length) {
      const n = diff.added.length, from = rows[diff.insertAt]?.rowNo ?? (rows.at(-1)?.rowNo ?? 0) + 1, PARK = 500_000;
      // the rows after the new ones move down by n (through a free range: the row numbers are unique)
      await tx.trackRow.updateMany({ where: { tab: "plan:TX", rowNo: { gte: from } }, data: { rowNo: { increment: PARK } } });
      await tx.trackRow.updateMany({ where: { tab: "plan:TX", rowNo: { gte: from + PARK } }, data: { rowNo: { decrement: PARK - n } } });
      const made = await tx.trackRow.createManyAndReturn({ data: diff.added.map((a, i) => ({ tab: "plan:TX", rowNo: from + i, cells: a.cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile })), select: { id: true, rowNo: true } });
      const idAt = new Map(made.map((m) => [m.rowNo, m.id]));
      await tx.auditLog.createMany({ data: diff.added.map((a, i) => ({ table: "TrackRow", rowId: String(idAt.get(from + i)), action: "insert", actorId: by.id, actorName: by.name, subject: subject(a.mo), after: { cells: a.cells, file: fromFile } })) });
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "calc" }, _max: { rowNo: true } });
      const c0 = (last._max.rowNo ?? 0) + 1;
      await tx.trackRow.createMany({ data: diff.calc.map((cells, i) => ({ tab: "calc", rowNo: c0 + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile })) });
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: diff.added.length + diff.calc.length } } });
    return false;
  }, { timeout: 60_000, maxWait: 30_000 });
  if (stale) return { stale: true };
  inputsChanged();
  return { added: diff.added.length, changed: set.length };
}

/** The inputs in force (no engine run): what the AI intake checks its rows against. */
export async function trackingInputs(): Promise<TrackInputs | null> {
  return (await inputsInForce())?.inp ?? null;
}

function runOf(held: Held, opts: { rd?: number; shift?: string }): { out: Promise<TrackOutput>; inp: TrackInputs } {
  const inp: TrackInputs = { ...held.inp, ...(opts.rd !== undefined ? { rd: opts.rd } : {}), ...(opts.shift ? { shift: opts.shift } : {}) };
  const key = `${inp.rd}|${inp.shift}`;
  let out = held.runs.get(key);
  if (out) { held.runs.delete(key); held.runs.set(key, out); } // the oldest unused goes first
  else {
    out = Promise.resolve().then(() => ENG.computeAll(inp));
    held.runs.set(key, out);
    out.catch(() => held.runs.delete(key));
    if (held.runs.size > KEEP) held.runs.delete(held.runs.keys().next().value as string);
  }
  return { out, inp };
}

// ---------- reading the planning sheet (a Google service account, key in GOOGLE_SA_KEY) ----------

const PLANNING = "the planning sheet";

/** The engine's inputs read from the planning sheet now (Code.gs readInputs_). */
export async function readSheetInputs(): Promise<TrackInputs> {
  const token = await accessToken();
  const info = await sheetGet<{ sheets: { properties: { title: string } }[] }>(PLANNING_SHEET, "?fields=sheets.properties.title", token, PLANNING);
  const have = new Set(info.sheets.map((s) => s.properties.title));
  const ranges = INPUT_RANGES.filter((r) => have.has(r.tab));
  const a1 = ranges.map(a1Of);
  const [raw, shown, meta, metaShown] = await Promise.all([
    batchValues(PLANNING_SHEET, token, a1, "UNFORMATTED_VALUE", PLANNING),
    batchValues(PLANNING_SHEET, token, a1, "FORMATTED_VALUE", PLANNING),
    batchValues(PLANNING_SHEET, token, [META_CELLS.rd, META_CELLS.mtrA1], "UNFORMATTED_VALUE", PLANNING),
    batchValues(PLANNING_SHEET, token, [META_CELLS.shift], "FORMATTED_VALUE", PLANNING),
  ]);
  const tabs = Object.fromEntries(ranges.map((r, i) => [r.key, { raw: raw[i], shown: shown[i] }]));
  return inputsFromSheet(tabs, { rd: meta[0]?.[0]?.[0], shift: metaShown[0]?.[0]?.[0], mtrA1: meta[1]?.[0]?.[0] });
}

/** The report a screen asks for by its address: ?day= (ISO; a recorded day, else the newest recorded, else the one
 *  the inputs were taken with) and ?shift= (full | day | night). Null when no inputs were taken yet. */
export async function reportFor(day?: string | null, shift?: string | null) {
  const held = await inputsInForce();
  if (!held) return null;
  const asked = day ? serialOf(day) : null;
  // default: the newest recorded day (the app records after the sheet's report day, Beda 09-12)
  const own = typeof held.inp.rd === "number" ? held.inp.rd : null;
  const rd = asked !== null && held.days.includes(asked) ? asked : held.days[0] ?? own;
  const sh = shiftOf(shift);
  const r = runOf(held, { ...(rd !== null ? { rd } : {}), shift: sh.engine });
  const out = await r.out;
  warmRecentDays(held);
  return { out, inp: r.inp, rd, shift: sh, days: held.days, importedAt: new Date(held.at) };
}

// ---------- the old Plan Tracker's rows, from the engine (Beda 09-12 15:29) ----------


/** The Plan Tracker's rows (transformers; panels and meter boxes) from the engine's plans, to date (the newest recorded
 *  day, whole day: the screens' own run). Made once per change of the inputs. Null when there are no inputs. */
export async function engineTracker(): Promise<{ tr: MasterTrackerRow[]; lv: LvTrackerRow[] } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  if (S.trackerRows?.at !== held.at) {
    const rd = held.days[0] ?? (typeof held.inp.rd === "number" ? held.inp.rd : undefined);
    const run = runOf(held, { ...(rd !== undefined ? { rd } : {}), shift: WHOLE_DAY });
    const got = run.out.then((out) => ({ tr: trTrackerRows(run.inp, out), lv: lvTrackerRows(run.inp, out) }));
    S.trackerRows = { at: held.at, got };
    got.catch(() => { if (S.trackerRows?.got === got) S.trackerRows = null; });
  }
  return S.trackerRows.got;
}

/** The Plan Tracker's Weekly view from the sheet's Weekly Plan tab (lib/tracking/engineWeekly.ts): one week, by delivery
 *  day, each MO's engine progress filling the week's promises. `week` = the sheet's week number (?plan=), null = the
 *  week in force today. Null when there are no inputs or the tab has no week. */
export async function engineWeekly(week: number | null): Promise<WeeklyPlanTracker | null> {
  const [held, t] = await Promise.all([inputsInForce(), engineTracker()]);
  if (!held || !t) return null;
  const w = engineWeeklyTracker(held.inp.weekly, t.tr, week, serialOf(factoryDayISO(new Date())) ?? 0);
  return w.planNo === null ? null : w;
}

/** Every order on the Plan Tracker (both lines) with its line, code, SOI and status, from the engine's plans: the
 *  order links and Trace find an order here (the old registry is empty since 09-12). */
export async function engineOrders(): Promise<{ line: "TR" | "LV"; mo: string; bom: string; soi: string | null; status: string }[]> {
  const t = await engineTracker();
  if (!t) return [];
  return [
    ...t.tr.map((r) => ({ line: "TR" as const, mo: r.mo, bom: r.bom, soi: r.soi, status: r.status })),
    ...t.lv.map((r) => ({ line: "LV" as const, mo: r.mo, bom: r.bom, soi: r.soi, status: r.status })),
  ];
}

/** The Log rows (the papers recorded) of an order or a code, oldest first: an MO's own rows, or a BOM's. */
export async function engineLogOf(scope: { mo?: string; bom?: string }): Promise<Cell[][]> {
  const held = await inputsInForce();
  const mo = (scope.mo ?? "").trim().toUpperCase(), bom = (scope.bom ?? "").trim().toUpperCase();
  if (!held || (!mo && !bom)) return [];
  const up = (c: Cell | undefined) => String(c ?? "").trim().toUpperCase();
  return held.inp.log.filter((r) => typeof r[0] === "number" && r[6] !== "" && r[6] !== null && (mo ? up(r[9]) === mo : up(r[10]) === bom));
}

// ---------- the old Shifts screen's attendance, from the engine (Beda 09-12 15:48) ----------

/** The Shifts screen's attendance of a day (the engine's whole-day Daily Report) and the days each old roster department
 *  has its own rows. Null when there are no inputs or the day is not a day. */
let attDays: { at: number; days: Map<string, Set<RosterDept>> } | null = null; // the inputs' attendance days, per load
export async function engineShifts(dayISO: string): Promise<{ groups: { line: "TR" | "LV"; rows: EngineAttRow[] }[]; days: Map<string, Set<RosterDept>> } | null> {
  const held = await inputsInForce(), rd = serialOf(dayISO);
  if (!held || rd === null) return null;
  if (attDays?.at !== held.at) attDays = { at: held.at, days: attendanceDays(held.inp) };
  const days = attDays.days;
  // every day runs (Beda 09-12 18:01): its departments are the ones the form types into, a day with no paper included
  const run = runOf(held, { rd, shift: WHOLE_DAY });
  return { groups: engineAttendance(run.inp, await run.out, rd), days };
}

// ---------- Read papers: the day's expected papers and the stage warnings (Beda 09-12 15:25, D208) ----------

const STAGE_CHECK_DAYS = 3; // a review holds one paper day, two at most: more days are not checked (half a second each)

/** The papers the day expects and which of them are recorded (the engine's Paper gaps table of the day). */
export async function papersOfDay(dayISO: string): Promise<PaperChip[] | null> {
  const held = await inputsInForce(), rd = serialOf(dayISO);
  if (!held || rd === null) return null;
  return expectedPapers(await runOf(held, { rd, shift: WHOLE_DAY }).out);
}

/** Per production row under review: the stages it would push past the stage before them (warnings, never a block). */
export async function intakeStageWarnings(log: LogDraft[]): Promise<string[][]> {
  const res = log.map((): string[] => []);
  const held = await inputsInForce();
  if (!held) return res;
  const ok = log.filter((r) => serialOf(r.date) !== null && r.stage && r.part && typeof r.qty === "number" && r.qty > 0);
  const cells = ok.map((r) => logCells(r, ""));
  const dates = [...new Set(ok.map((r) => r.date))].sort().slice(-STAGE_CHECK_DAYS);
  for (const date of dates) {
    const rd = serialOf(date)!;
    const before = await runOf(held, { rd, shift: WHOLE_DAY }).out;
    await new Promise((r) => setImmediate(r));
    const after = ENG.computeAll({ ...held.inp, log: [...held.inp.log, ...cells], rd, shift: WHOLE_DAY });
    stageWarnings(before, after, log, date).forEach((w, i) => res[i].push(...w));
  }
  return res;
}

// ---------- the report file (Excel), as the sheet's (Beda 09-12 13:07; the button is on the Dashboard, card 13:37) ----------

const TEMPLATE = path.join(process.cwd(), "data/tracking/report-template.xlsx");
/** A safety stop: a month of days takes about a minute (three runs of half a second a day). Days cut by it are left out
 *  of the file (its name then says 'part'), never summed short silently. */
const BOOK_BUDGET_MS = 240_000;
let book: { key: string; got: Promise<{ name: string; bytes: Uint8Array }> } | null = null;

/** The report file of a day (the one on screen; the newest recorded day when none or not a recorded day): every
 *  recorded day of its month x every shift, as the sheet's file was made for the day on screen (Code.gs makeReportFile_).
 *  Made once per day and change of the inputs, then served from memory. Null when there are no inputs. */
export async function reportWorkbook(dayISO?: string | null): Promise<{ name: string; bytes: Uint8Array } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const want = dayISO ? serialOf(dayISO) : null;
  const rd = want !== null && held.days.includes(want) ? want : held.days[0] ?? (typeof held.inp.rd === "number" ? held.inp.rd : null);
  if (rd === null) throw new Error("No recorded day to put in the report file.");
  const key = `${held.at}|${rd}`;
  if (book?.key !== key) {
    const got = makeBook(held, rd);
    book = { key, got };
    got.catch(() => { if (book?.got === got) book = null; });
  }
  return book.got;
}

async function makeBook(held: Held, rd: number): Promise<{ name: string; bytes: Uint8Array }> {
  const days = held.days.filter((d) => monthLabel(d) === monthLabel(rd));
  if (!days.includes(rd)) days.unshift(rd);
  const newest = await runOf(held, { rd, shift: WHOLE_DAY }).out; // the run the screens share
  const runs: BookRun[] = [], t0 = Date.now();
  let partial = false;
  for (const day of days) { // newest first
    if (day !== rd && Date.now() - t0 > BOOK_BUDGET_MS) { partial = true; break; }
    for (const s of SHIFTS) {
      await new Promise((r) => setImmediate(r)); // each run blocks for its half second: let other requests in between
      if (book && !book.key.startsWith(`${held.at}|`)) { const now = await reportWorkbook(isoOf(rd)); if (now) return now; } // the data changed: the new file instead
      const out = day === rd && s === SHIFTS[0] ? newest : ENG.computeAll({ ...held.inp, rd: day, shift: s.engine }); // not cached: the screens keep theirs
      runs.push(bookRun(day, s.engine, out));
    }
  }
  if (partial) console.warn(`report file: ${runs.length / SHIFTS.length} of ${days.length} days of the month (time limit)`);
  const bytes = await reportBook({ template: await readFile(TEMPLATE), inp: held.inp, runs, newest, allDays: held.days });
  const failed = bookCheckFailed(runs);
  if (failed) console.warn(`report file ${isoOf(rd)}: the consistency check failed (see the Rules check)`);
  return { name: `ATC_Daily_Production_Report_${isoOf(rd)}${partial ? "_part" : ""}${failed ? "_CHECK_FAILED" : ""}.xlsx`, bytes };
}

// ---------- the recording log (H4): the Log page, and fixing / voiding a recorded row ----------

const LOG_ROW_SELECT = { id: true, rowNo: true, cells: true, origin: true, recordedBy: true, recordedAt: true, fromFile: true, recordingId: true, changedAt: true, voidedAt: true, voidedBy: true, voidReason: true } as const;

/** The Log page: a day's production rows (with the MO the engine placed each on) and attendance rows, the papers of
 *  their recordings, and the days that hold a row (newest first). The newest recorded day when none is asked. */
export async function logView(day: string | null): Promise<{ at: number; day: string; days: string[]; entries: LogEntry[]; att: AttEntry[]; files: Record<number, RecordedFile[]>; live: Record<number, number[]> } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const [rows, attRows, out] = await Promise.all([
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "log" }, select: LOG_ROW_SELECT }),
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: LOG_ROW_SELECT, orderBy: { rowNo: "asc" } }),
    runOf(held, { shift: WHOLE_DAY }).out,
  ]);
  const all = logEntries(rows as unknown as LogSourceRow[], out.logIJ as Cell[][] | undefined);
  const allAtt = attEntries(attRows as unknown as LogSourceRow[]);
  const days = [...new Set([...all, ...allAtt].map((e) => e.day).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().reverse();
  const shown = day && days.includes(day) ? day : days[0] ?? "";
  const entries = all.filter((e) => e.day === shown).reverse();
  const att = allAtt.filter((e) => e.day === shown);
  const recs = [...new Set([...entries, ...att].map((e) => e.recording).filter((x): x is number => x !== null))];
  const files = recs.length ? Object.fromEntries((await prisma.trackRecording.findMany({ where: { id: { in: recs } }, select: { id: true, files: true } })).map((r) => [r.id, r.files as unknown as RecordedFile[]])) : {};
  // each of the day's papers' rows still counted, on every day it holds (one paper may hold a night that began the day before)
  const live: Record<number, number[]> = {};
  const ofDay = new Set(recs);
  for (const e of [...all, ...allAtt]) if (e.recording !== null && ofDay.has(e.recording) && !e.voided) (live[e.recording] ??= []).push(e.id);
  return { at: held.at, day: shown, days, entries, att, files, live };
}

/** A change to recorded production rows: fix one row, void rows (one or a whole recording), or put voided rows back. */
export type LogChange = { kind: "fix"; id: number; fix: LogFix } | { kind: "void"; ids: number[]; reason: string } | { kind: "restore"; ids: number[] };

/** The Log rows a change touches, with their place in the engine's Log (rowNo order) and the cells each would hold. */
type PlannedRow = { id: number; tab: RecordedTab; at: number; before: Cell[]; after: Cell[] };
type RecordedTab = "log" | "att";
async function logChangePlan(change: LogChange): Promise<{ rows: PlannedRow[] } | { error: string }> {
  const ids = change.kind === "fix" ? [change.id] : change.ids;
  if (!ids.length || ids.length > 500) return { error: "Pick the rows to change." };
  // a fix is a production row's; a void or a put-back may also take attendance rows (the day's summary)
  const tabs: RecordedTab[] = change.kind === "fix" ? ["log"] : ["log", "att"];
  // the engine's rows (COUNTED), so a row's place here is its place in the engine's Log
  const order = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: { in: tabs } }, select: { id: true, tab: true, cells: true, voidedAt: true }, orderBy: { rowNo: "asc" } });
  const place = new Map<number, { tab: RecordedTab; at: number; r: (typeof order)[number] }>();
  const seen: Record<string, number> = {};
  for (const r of order) { const n = seen[r.tab] ?? 0; seen[r.tab] = n + 1; place.set(r.id, { tab: r.tab as RecordedTab, at: n, r }); }
  const rows: PlannedRow[] = [];
  for (const id of ids) {
    const p = place.get(id);
    if (!p) return { error: "A row is no longer in the Log: refresh the page." };
    const { r, tab, at } = p, cells = r.cells as Cell[], voided = r.voidedAt !== null;
    if (change.kind === "fix") {
      if (voided) return { error: "Put the row back before fixing it." };
      const serial = serialOf(change.fix.day);
      if (serial === null) return { error: "Pick the row's day." };
      rows.push({ id, tab, at, before: cells, after: fixedLogCells(cells, change.fix, serial) });
    } else if (change.kind === "void") {
      if (!voided) rows.push({ id, tab, at, before: cells, after: voidedCells(cells) });
    } else if (voided) rows.push({ id, tab, at, before: voidedCells(cells), after: cells });
  }
  return { rows };
}

/** What a change would do, before it is saved: the MOs whose figures move, from -> to (the engine run with and
 *  without it, on the newest day, whole day). Nothing is written. `at` = the inputs it was reviewed on. */
export async function reviewLogChange(change: LogChange): Promise<{ at: number; rows: number; moved: MovedMo[] } | { error: string } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const plan = await logChangePlan(change);
  if ("error" in plan) return plan;
  if (!plan.rows.length) return { at: held.at, rows: 0, moved: [] };
  const before = await runOf(held, { shift: WHOLE_DAY }).out;
  const log = [...held.inp.log], att = [...held.inp.att];
  for (const r of plan.rows) (r.tab === "log" ? log : att)[r.at] = r.after;
  const after = ENG.computeAll({ ...held.inp, log, att, shift: WHOLE_DAY });
  return { at: held.at, rows: plan.rows.length, moved: movedMos(before, after) };
}

/** Saves a reviewed change: refused when the inputs moved since the review (`at`). Never deletes: a fix keeps the old
 *  cells in Change history, a void marks the row (who, when, why) and the engine reads a blank row in its place. */
export async function saveLogChange(change: LogChange, at: number, by: { id: number | null; name: string | null }, reason: string): Promise<{ rows: number } | { stale: true } | { error: string }> {
  const plan = await logChangePlan(change);
  if ("error" in plan) return plan;
  if (!plan.rows.length) return { rows: 0 };
  const now = new Date(), why = reason.trim().slice(0, 300) || null;
  const stale = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (meta?.importedAt.getTime() !== at) return true;
    const audit = { table: "TrackRow", action: "update", actorId: by.id, actorName: by.name };
    if (change.kind === "fix") {
      const [r] = plan.rows;
      await tx.trackRow.update({ where: { id: r.id }, data: { cells: r.after, changedAt: now } });
      await tx.auditLog.create({ data: { ...audit, rowId: String(r.id), subject: rowSubject(r.tab, r.after), changed: fixedFields(r.before, r.after), before: { cells: r.before }, after: { cells: r.after, reason: why } } });
    } else {
      // a void keeps the row's own cells (struck through, left out of the figures); a put-back clears the mark
      const voiding = change.kind === "void", own = (r: PlannedRow) => (voiding ? r.before : r.after);
      await tx.trackRow.updateMany({ where: { id: { in: plan.rows.map((r) => r.id) } }, data: voiding ? { voidedAt: now, voidedBy: by.name, voidReason: why } : { voidedAt: null, voidedBy: null, voidReason: null } });
      await tx.auditLog.createMany({ data: plan.rows.map((r) => ({
        ...audit, rowId: String(r.id), subject: rowSubject(r.tab, own(r)), changed: [voiding ? "voided" : "restored"],
        before: voiding ? { cells: own(r) } : { cells: own(r), voided: true },
        after: voiding ? { cells: own(r), voided: true, reason: why } : { cells: own(r) },
      })) });
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now } });
    return false;
  }, { timeout: 60_000, maxWait: 30_000 });
  if (stale) return { stale: true };
  inputsChanged();
  return { rows: plan.rows.length };
}
