import "server-only";
import { logError } from "@/lib/server/errorLog";
import { deliveryRiskOf, type DeliveryRisk } from "@/lib/tracking/deliveryRisk";
import { stuckWorkOf, wipAgingOf, type StuckWork, type WipAging } from "@/lib/tracking/stuckWork";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audited, changedKeys, type AuditEntry } from "@/lib/server/audited";
import { partsNamesOf } from "@/lib/tracking/partsMap";
import { RIGHT_MARKS, openReasons, placeOf, reviewReasons, unusualQtyOf, weekPlanMosOf, type Reviewed, type RowPlace } from "@/lib/tracking/logReview";
import { paperGridOf, rowDept } from "@/lib/tracking/paperGrid";
import { extraWent, wentOf } from "@/lib/tracking/rowPlaces";
import type { PaperGroup } from "@/lib/domain/paperCells";
import { papersOfDayOf, type MissingPaper } from "@/lib/tracking/papersNudge";
import { downtimeWindowWhere } from "@/lib/domain/downtimePeriods";
import { offRouteOf } from "@/lib/tracking/routingCheck";
import { cutProjectsOf, programsMoved, type CutProject } from "@/lib/tracking/cutPrograms";
import { routingOf } from "@/lib/domain/rules/routing";
import { WEEKLY_PLAN_COLS, weeklyPlansOf } from "@/lib/tracking/weeklyRows";
import { weekPlanCheck, weekPlanDiff, weekPlanRisk, type WeekPlanCheck, type WeeklyPlanReview } from "@/lib/tracking/weeklyPlanCheck";
import { isSha256 } from "@/lib/domain/importGuard";
import { accessToken, batchValues } from "@/lib/server/googleSheets";
import { factoryClockHHMM, factoryDayISO, isoOf, serialOf, toISODate } from "@/lib/domain/dates";
import { downtimeLabel } from "@/lib/domain/downtime";
import { ATT_COLS, dashboardPieceRows, ENG, LOG_COLS, logRowsOf as engineLogRows, type LogRowRead, isOff, WEEKLY_COLS, orderPartsOf, cutProgramsOf, type Cell, type Grid, type LogCheck, type NoAttendance, type OrderParts, type TrackInputs, type TrackOutput, weeklyPlanLines, RISK_WORKDAYS, workdayIntl, mtrDetailsOf, MTR_COLS } from "@/lib/tracking/engine";
import { PACE } from "@/lib/tracking/workRules";
import { TREND_DAYS } from "@/lib/tracking/dashboardTrend";
import { dashView, type DashLineView, type DashView } from "@/lib/tracking/dashboard";
import { orderDuesOf, type OrderDue } from "@/lib/tracking/bomMap";
import { blocksOfBom, bomOfMo, partsOfBom, partsOfMo } from "@/lib/tracking/orderParts";
import { APP_ROW0, TYPED_NOTE, attendanceDeptNames, attFiguresOf, attKeyOf, attRepeat, isTypedAtt, sumFigures, factoryNow, flagStops, PAPER_AGAIN, sameFigures, intakeVocab, logCells, logIssues, paperFlags, typedAttCells, type AttFigures, type LogDraft, type MachineName, type PaperFlags, type TypedAtt } from "@/lib/tracking/intake";
import { assemblyReadinessOf, withShotWait, type AssemblyReadiness } from "@/lib/tracking/assemblyReadiness";
import { dueDays, lineDeliveryOf, weekDueLines, type LineDelivery } from "@/lib/tracking/deliveryKpis";
import { notSuppliedOf, type NotSupplied } from "@/lib/tracking/notSupplied";
import { expectedPapers, namesOrder, noAttendanceOf, overPlanOf, stageWarnings, type IntakeStageChecks, type PaperChip } from "@/lib/tracking/paperChecks";
import { engineWeeklyTracker } from "@/lib/tracking/engineWeekly";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { finsLeftOf, attendanceDays, attendanceHistory, engineAttendance, lastMtrDay, lvTrackerRows, toDateDay, trTrackerRows, txShotPlacement, type AttHistoryDay, type EngineAttRow, type ShotBlast } from "@/lib/tracking/oldTracker";
import { engineAllocation, traceEntries, type EngineAllocation, type TraceEntry } from "@/lib/tracking/placedLog";
import type { RosterDept } from "@/lib/domain/shifts";
import type { MasterTrackerRow, LvTrackerRow } from "@/lib/tracking/trackerRows";
import { COUNTED, fromRows, inputsOfFile, isBlankRow, LISTS_TAB, toRows, voidedCells, type InputRow } from "@/lib/tracking/inputs";
import { movedBetween, movedFrom, type InputsMove } from "@/lib/tracking/inputsMoved";
import { plantSettings, seedPlantSettings } from "@/lib/server/plantSettings";
import { addedView, applyTxPlanDiff, changeKinds, doneOf, monthTotals, reasonAskedOf, movedOrders, txPlanDiff, type MovedOrder, type PlanDiff, type TxPlanFile } from "@/lib/tracking/planUpload";
import { boxAddedView, boxMonthTotals, boxMovedOrders, boxPlanDiff, type BoxPlanFile } from "@/lib/tracking/boxPlanUpload";
import { EXTRA_TAB, extraCells, extraEntries, extraFlags, extraKindOf, extraWords, withKind, type ExtraDraft, type ExtraKind } from "@/lib/tracking/extraWork";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { paperFlags as logPaperFlags, attEntries, attFixIssue, attFixOf, attFixedCells, attFixedFields, auditLineOf, rowLines, fixedFields, fixDraft, fixedLogCells, logEntries, logFixOf, movedSince, logRowWords, movedMos, movedStages, rowSubject, zeroEntries, type AttEntry, type AttFix, type LogEntry, type LogFix, type LogSourceRow, type MovedMo, type MovedStage, type PaperStop, type ZeroEntry } from "@/lib/tracking/recordingLog";
import { LIST_MAX, MTR_GONE, MTR_RANGE, MTR_SHEET, MtrSyncRefused, mtrColsOf, mtrDates, mtrFromSheet, mtrKeyOf, mtrPlan, mtrRefusal, type MtrCounts, type MtrDetails, type MtrRead } from "@/lib/tracking/mtrSync";
import { UserError } from "@/lib/server/errors";
import { SHIFTS, shiftOf } from "@/lib/tracking/days";
import { isOutputRow } from "@/lib/tracking/machineOutput";
import { mtrEntries, mtrInPeriod, type MtrEntry, type StoredMtrRow } from "@/lib/tracking/mtrView";
import { doneOnlyDiffs, mtrAllocationOf, mtrBalanceOf, mtrStatusSplit, type DoneOnlyDiff, type MtrAllocRow, type MtrBalance, type MtrStatusSplit } from "@/lib/tracking/mtrReconcile";
import { boxLineOf, rowsOfLine } from "@/lib/domain/lv";
import { normMo } from "@/lib/domain/mo";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { moLines, OFF_LINE, offLine } from "@/lib/tracking/paperLine";
import { timed } from "@/lib/server/timing";
import { engineJob, engineRun, type EngineTurn } from "@/lib/server/enginePool";
import { figuresOfRun, type DayFigures } from "@/lib/tracking/engineJobs";
import type { AttSource } from "@/lib/domain/attSources";

// The tracking engine's inputs in the database, and the engine run on them (app cutover from the planning sheet, S1).
// The sheet's last state (an inputs file, taken once at cutover) and the rows recorded in the app since (papers, typed
// attendance, plan uploads: origin "app"). The sheet is a sandbox now: nothing is read from it but the MTR (D224).

const CHUNK = 1000;
/** One write into the tracking inputs at a time (papers, typed attendance, plan uploads): they take row numbers. */
const TRACK_LOCK = 7381001;
/** One MTR sync at a time, from before the sheet is read to the write (a second one meanwhile: 409 busy). */
const MTR_SYNC_LOCK = 7381002;
/** A write's transaction: it may wait on TRACK_LOCK behind another process's write (a deploy's overlap). */
const WRITE_TX = { timeout: 60_000, maxWait: 30_000 };

/** The writes that take TRACK_LOCK, one at a time in this process (audit DATA-10): a second Confirm waits here, holding
 *  no database connection, instead of in pg_advisory_xact_lock holding one of the pool's; the lock still orders the
 *  writes of several processes. A failed write lets the next one go. */
function oneWriter<T>(write: () => Promise<T>): Promise<T> {
  const run = (S.writing ?? Promise.resolve()).then(write, write); // ?? : a state kept from before this field (dev reload)
  S.writing = run.catch(() => undefined);
  return run;
}

/** A write into the tracking inputs from outside this file (parts maps, "No production" ticks): one at a time in this
 *  process, in one transaction holding TRACK_LOCK, given the stamp in force (`prev`, ms; null: nothing loaded) and the
 *  new one (`now`, stampOf). The caller calls inputsChanged() once it wrote. */
export function trackingWrite<T>(write: (tx: Tx, stamp: { prev: number | null; now: Date }) => Promise<T>): Promise<T> {
  return oneWriter(() => prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const m = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    return write(tx, { prev: m?.importedAt.getTime() ?? null, now: nextStamp(m?.importedAt) });
  }, WRITE_TX));
}

/** Replaces the inputs in force with these, in one transaction. The rows recorded in the app after the sheet's rows
 *  (APP_ROW0 on: papers, typed attendance) stay, so the sheet's row numbers are its own. Refused when the app changed
 *  anything among the sheet's rows — a row voided or fixed on the Log, a plan quantity changed, a plan order added (an
 *  uploaded plan's orders and stage rows, an order typed by hand): the sheet would take those back with no trace, and
 *  the app is the source now (Beda 09-12; audit DATA-7).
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
    // Its caller (the first start's seed) holds no lock: none waits on another here.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    // a sheet row voided or fixed on the Log (H4), or changed by a plan upload, would come back as it was: refused, never undone quietly
    const touched = await tx.trackRow.count({ where: { origin: "sheet", OR: [{ voidedAt: { not: null } }, { changedAt: { not: null } }] } });
    if (touched) throw new Error(`${touched} sheet row(s) were voided, fixed or changed in the app; reloading the sheet would undo that. Refused.`);
    // rows the app added among the sheet's (plan orders and their stage rows) would be deleted: refused
    const added = await tx.trackRow.count({ where: { origin: "app", rowNo: { lt: APP_ROW0 } } });
    if (added) throw new Error(`${added} row(s) were added to the plans in the app; reloading the sheet would delete them. Refused.`);
    // the sheet's rows, and app rows placed among them (a plan upload's orders): the new rows take those numbers
    const old = { OR: [{ origin: { in: ["sheet", MTR_GONE] } }, { rowNo: { lt: APP_ROW0 } }] };
    // approved-delete: #341 the first start's seed replaces the sheet's own rows; refused above once any was voided, fixed or added in the app
    await tx.trackRow.deleteMany({ where: keepMtr ? { ...old, tab: { not: "mtr" } } : old });
    appRows = await tx.trackRow.count({ where: { origin: "app" } });
    if (keepMtr) mtrKept = await tx.trackRow.count({ where: { tab: "mtr", origin: { in: ["sheet", MTR_GONE] } } });
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.trackRow.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ tab: r.tab, rowNo: r.rowNo, cells: r.cells })) });
    }
    const m = { rd: meta.rd === "" ? null : meta.rd, shift: meta.shift, source, rows: rows.length + appRows + mtrKept, engineVer: ENG.VER, importedAt: await stampOf(tx), importedBy: by };
    // the MTR state (its rows' error flag, the watermark) is the sync's, unless its rows are replaced here
    const mtr = keepMtr ? {} : { mtrError: meta.mtrError, mtrReadAt: opt.mtrReadAt ?? null };
    // the inputs' settings, into Plant setup and the library only while they hold none (ADR 0083)
    await seedPlantSettings(tx, inp.settings);
    await tx.trackMeta.upsert({ where: { id: 1 }, create: { id: 1, ...m, ...mtr }, update: { ...m, ...mtr } });
  }, { timeout: 120_000, maxWait: 30_000 }); // may wait behind a paper's Confirm on the lock
  inputsChanged();
  return { rows: rows.length, appRows, mtrKept };
}

/** The MTR sync's result (POST /api/tracking/mtr-sync): the counts (mtrSync.ts MtrCounts), the rows listed, and
 *  whether anything was written. */
interface MtrSyncResult extends MtrCounts { written: boolean; details: MtrDetails }

/** Who an MTR run's changes are kept under when no account sent its rows (n8n's token). */
export const MTR_SYNC_ACTOR = { id: null, name: "MTR sync" } as const satisfies { id: number | null; name: string | null };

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
export async function saveMtrRows(sheet: MtrRead | (() => Promise<MtrRead>), now = new Date(), readAt?: Date, actor: { id: number | null; name: string | null } = MTR_SYNC_ACTOR): Promise<MtrSyncResult> {
  const res = await prisma.$transaction(async (tx) => {
    const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${MTR_SYNC_LOCK}) AS ok`;
    if (!lock?.ok) throw new MtrSyncRefused("An MTR sync is already running: this one stopped (the next one takes the sheet).", 409, "busy");
    const at = readAt ?? new Date(); // the sheet: read from now on
    // the sheet read under the sync's lock, not the inputs' (a paper's Confirm is not kept waiting on Google)
    const today = serialOf(factoryDayISO(now))!;
    const dated = mtrDates(typeof sheet === "function" ? await sheet() : sheet, today), read = dated.read;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`; // the same lock as a paper's Confirm
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { mtrError: true, mtrReadAt: true, importedAt: true } });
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
    // a row updated in place keeps its old cells in Change history (REC-5): what the MTR said before the sheet changed
    const was = new Map(held.map((r) => [r.rowNo, r.cells as Cell[]])), audits: AuditEntry[] = [];
    const keep = (id: number, u: { rowNo: number; cells: Cell[] }, reason: string) => {
      const before = was.get(u.rowNo) ?? [];
      if (JSON.stringify(before) === JSON.stringify(u.cells)) return; // revived as it was: nothing changed
      audits.push({ entity: "TrackRow", id, action: "update", subject: `MTR ${mtrKeyOf(u.cells)}`, changed: mtrColsOf(u.cells, before), before: { cells: before }, after: { cells: u.cells }, reason, line: "TR" });
    };
    for (const u of plan.update) keep((await tx.trackRow.update({ where: { tab_rowNo: { tab: "mtr", rowNo: u.rowNo } }, data: { cells: u.cells }, select: { id: true } })).id, u, "changed in the MTR sheet");
    for (const u of plan.revive) keep((await tx.trackRow.update({ where: { tab_rowNo: { tab: "mtr", rowNo: u.rowNo } }, data: { cells: u.cells, origin: "sheet" }, select: { id: true } })).id, u, "back in the MTR sheet");
    await audited(tx, audits, actor);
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
    const by = `mtr sync ${factoryDayISO(now)} ${factoryClockHHMM(now)}${actor === MTR_SYNC_ACTOR ? "" : ` by ${actor.name}`}`;
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: nextStamp(meta.importedAt, now.getTime()), importedBy: by, // a stamp that moves: the reviews' stale checks see the change
      mtrError: false, mtrReadAt: at, rows: { increment: plan.insert.length } } });
    return { ...result, written: true };
  }, { timeout: 120_000, maxWait: 30_000 }); // the sheet read, and may wait behind a paper's Confirm on the lock
  if (res.written) inputsChanged();
  return res;
}

/** One MTR sync run as its log keeps it (MtrSyncRun). */
export type MtrRunEntry = { source: "sheet" | "body" | "api"; by?: string | null; result: string; tookMs: number; message?: string | null; details?: MtrDetails | null } & Partial<MtrCounts>;

/** Keeps a run in the log. Never throws: a log that cannot be written must not turn a sync into a failure. */
export async function logMtrRun(e: MtrRunEntry, at = new Date()): Promise<void> {
  try {
    await prisma.mtrSyncRun.create({
      data: {
        at, source: e.source, by: e.by?.slice(0, 200) ?? null, result: e.result.slice(0, 100), tookMs: e.tookMs, message: e.message?.slice(0, 1000) ?? null,
        read: e.read ?? null, stored: e.stored ?? null, added: e.added ?? null, changed: e.changed ?? null, gone: e.gone ?? null, revived: e.revived ?? null, missing: e.missing ?? null, badQty: e.badQty ?? null,
        textDates: e.textDates ?? null, textDatesConverted: e.textDatesConverted ?? null, datesCorrected: e.datesCorrected ?? null, datesSkipped: e.datesSkipped ?? null,
        ...(e.details ? { details: e.details as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  } catch (err) {
    logError("mtr sync: the run could not be logged", err);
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

/** A paper kept with its recording (H4): its name, and where it is served (null: not kept); sha256 = the file's hash
 *  (the "same paper again" check), absent on recordings made before it was kept. */
/** A recording's kept file; `turn`: degrees right it is turned to read upright (#930). */
export interface RecordedFile { name: string; url: string | null; size: number; sha256?: string; turn?: number }

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

/** The inputs' new version stamp (TrackMeta.importedAt), taken once the tracking lock is held: never behind the stamp in
 *  force, never equal to it, so two writes always commit in the order of their stamps (audit DATA-11). */
async function stampOf(tx: Tx): Promise<Date> {
  const m = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  return nextStamp(m?.importedAt);
}

/** The stamp after `prev`: now, or a millisecond past it when the clock is not past it yet. */
const nextStamp = (prev: Date | undefined, now = Date.now()): Date => new Date(Math.max(now, (prev?.getTime() ?? 0) + 1));

/** Voids recorded rows (ADR 0007: kept, struck through on the Log, read as blank by the engine), a Change history row
 *  each. Inside a write that holds the tracking lock. */
async function voidRows(tx: Tx, tab: RecordedTab, rows: readonly { id: number; cells: Cell[] }[], by: { id: number | null; name: string | null }, now: Date, why: string): Promise<void> {
  await tx.trackRow.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { voidedAt: now, voidedBy: by.name, voidReason: why } });
  await audited(tx, rows.map((r) => ({ entity: "TrackRow", id: r.id, action: "update", subject: rowSubject(tab, r.cells), changed: ["voided"], before: { cells: r.cells }, after: { cells: r.cells, voided: true }, reason: why, line: auditLineOf(tab, r.cells) })), by);
}

/** The papers (file hashes) of the production report recorded before whose rows still count: a paper whose recording
 *  was voided on the Log may be read again (ImportFile rows from before recordings were linked always count). `except`:
 *  recordings left out (a put-back is checked against the others). */
export async function recordedPapers(db: Db, hashes: readonly string[], except: readonly number[] = []): Promise<Set<string>> {
  const want = [...new Set(hashes.filter(isSha256))];
  if (!want.length) return new Set();
  const rows = await db.$queryRaw<{ sha256: string }[]>`
    SELECT DISTINCT f.sha256 FROM "ImportFile" f
    WHERE f.kind = 'report' AND f.sha256 = ANY(${want}::text[])
      AND (f."recordingId" IS NULL OR (NOT f."recordingId" = ANY(${[...except]}::int[])
        AND EXISTS (SELECT 1 FROM "TrackRowLive" r WHERE r."recordingId" = f."recordingId")))`;
  return new Set(rows.map((r) => r.sha256));
}

/** The live (not voided) Log and Attendance rows of some days, as they are in the database now: what a Confirm is
 *  checked against under the lock. Raw SQL (the day is a JSON cell) on the view of the rows counted (TrackRowLive:
 *  COUNTED's rule, voided rows out; migration 20261211090000). */
async function liveRowsOf(tx: Tx, days: readonly number[]): Promise<{ id: number; tab: string; cells: Cell[] }[]> {
  if (!days.length) return [];
  return tx.$queryRaw<{ id: number; tab: string; cells: Cell[] }[]>`
    SELECT id, tab, cells FROM "TrackRowLive"
    WHERE tab IN ('log', 'att', 'extra')
      AND (CASE WHEN jsonb_typeof(cells->0) = 'number' THEN floor((cells->>0)::numeric)::int END) = ANY(${[...days]}::int[])
    ORDER BY "rowNo"`;
}

/** A paper's rows as Confirm sends them to be recorded (cells checked), with the paper each came from and whether the
 *  person ticked "record anyway" on it. */
/** A row of a paper to record: its cells, the paper (file index) it was read from, the person's yes on a flagged one and
 *  where the reader saw it on the photo (#931). */
export interface PaperRow { cells: Cell[]; file: number; anyway: boolean; /** an attendance row's other yes: it replaces the figure typed on Shifts */ replace?: boolean; place?: RowPlace | null }
export interface PaperRows {
  log: PaperRow[];
  att: PaperRow[];
  /** Extra work (ADR 0090): kept with the recording, never an engine input. */
  extra?: PaperRow[];
  files: { sha256: string; name: string; size: number; url: string | null }[];
  /** The words the rows were read from, kept with the recording (#673). */
  text?: string | null;
  /** Rows typed on the Log beside an open paper (#941): they join that recording, its files and words kept as they are. */
  into?: number | null;
}
export type PaperRecord = { ok: true; log: number; att: number; extra: number; recording: number; replaced: number } | { ok: false; flags: PaperFlags };

/** A Confirm may wait for the tracking lock behind another write that holds it up to a minute (a plan upload, a typed
 *  attendance of every department, another Confirm): it waits up to 15 s for a database connection and has 120 s in
 *  all, then fails with a message while the review stays on screen (audit DATA-4). */
const CONFIRM_TX = { maxWait: 15_000, timeout: 120_000 } as const;

const daysOf = (rows: readonly { cells: Cell[] }[]) => [...new Set(rows.map((r) => r.cells[0]).filter((c): c is number => typeof c === "number").map(Math.floor))];

/** The machine list as an attendance note is read by (`noteMachines`): every machine, a switched-off one too. */
const machineNames = (db: Pick<Tx, "machine">): Promise<MachineName[]> => db.machine.findMany({ select: { name: true, code: true } });
/** The machine list, as an attendance row's note is read against it. */
export const paperMachines = (): Promise<MachineName[]> => machineNames(prisma);

/** The flags of rows under review, before Confirm: against the inputs in force and the papers recorded before. */
export async function reviewPaperFlags(rows: Omit<PaperRows, "files"> & { hashes: readonly string[] }): Promise<PaperFlags | null> {
  const [held, recorded, machines] = await Promise.all([inputsInForce(), recordedPapers(prisma, rows.hashes), machineNames(prisma)]);
  if (!held) return null;
  const again = againOf(recorded, (i) => rows.hashes[i]);
  return paperFlags({ log: held.inp.log, att: held.inp.att, machines }, rows.log.map((r) => r.cells), rows.att.map((r) => r.cells), { log: rows.log.map(again), att: rows.att.map(again) });
}

/** Whether a row's paper (its file index) was recorded before. */
const againOf = (recorded: ReadonlySet<string>, hashOf: (file: number) => string | undefined) => (r: { file: number }): boolean =>
  r.file >= 0 && recorded.has(hashOf(r.file) ?? "");

/** Confirm of Record papers (H4 + audit LOG-1, LOG-3, LOG-8, DATA-2, DATA-4, DATA-11, DATA-14), in one transaction under
 *  the tracking lock: the rows are checked again against the database as it is now (two Confirms of one paper at once:
 *  the second finds the first's rows), a flagged row the person did not tick refuses the whole Confirm (nothing written,
 *  the flags returned); else one recording (who, when, the papers kept), the rows after the last row of their tab, a
 *  Change history row each, the department attendance a ticked row replaces voided (kept, struck through, with the
 *  recording that replaced it), the papers noted as read with their recording, and the inputs' stamp moved. */
export async function recordPapers(add: PaperRows, by: { id: number | null; name: string | null }, fromFile: string): Promise<PaperRecord> {
  const from300 = fromFile.slice(0, 300);
  const out = await oneWriter(() => prisma.$transaction(async (tx): Promise<PaperRecord> => {
    // one write into the inputs at a time: the check below sees every row committed before it
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const now = await stampOf(tx);
    const extra = add.extra ?? [];
    const all = [...add.log, ...add.att], days = daysOf([...all, ...extra]), used = new Set([...all, ...extra].map((r) => r.file));
    const live = await liveRowsOf(tx, days);
    const recorded = await recordedPapers(tx, add.files.map((f) => f.sha256));
    const again = againOf(recorded, (i) => add.files[i]?.sha256);
    const flags = paperFlags(
      { log: live.filter((r) => r.tab === "log").map((r) => r.cells), att: live.filter((r) => r.tab === "att").map((r) => r.cells), machines: add.att.length ? await machineNames(tx) : [] },
      add.log.map((r) => r.cells), add.att.map((r) => r.cells), { log: add.log.map(again), att: add.att.map(again) },
    );
    // extra work: the same line twice is refused too (never the same work twice), recorded only when ticked
    flags.extra = extraFlags(live.filter((r) => r.tab === EXTRA_TAB).map((r) => r.cells), extra.map((r) => r.cells)).map((why) => why && { why, again: true, replaces: false });
    if (add.log.some((r, i) => flagStops(flags.log[i], r)) || add.att.some((r, i) => flagStops(flags.att[i], r)) || extra.some((r, i) => flagStops(flags.extra![i], r))) return { ok: false, flags };

    const joined = add.into ? await tx.trackRecording.findUnique({ where: { id: add.into }, select: { id: true, kind: true, places: true, reviewedAt: true } }) : null;
    if (add.into && joined?.kind !== "papers") throw new UserError("That paper is no longer recorded: refresh the page.");
    // rows added to a paper already reviewed put it back among the papers to review
    if (joined?.reviewedAt) await tx.trackRecording.update({ where: { id: joined.id }, data: { reviewedAt: null, reviewedBy: null } });
    const rec = joined ?? await tx.trackRecording.create({ data: { kind: "papers", at: now, byId: by.id, byName: by.name, text: add.text?.trim() || null, files: add.files.filter((_, i) => used.has(i)).map((f) => ({ name: f.name, url: f.url, size: f.size, sha256: f.sha256 })) } });
    // each paper's attendance adds to the others' (ADR 0120); a department shift's figure typed on Shifts stood in for
    // the papers and gives way to a paper's, voided, not deleted
    const keys = new Set(add.att.flatMap((r, i) => (flags.att[i]?.replaces ? [attKeyOf(r.cells)] : [])));
    const replaced = live.filter((r) => r.tab === "att" && keys.has(attKeyOf(r.cells)) && isTypedAtt(r.cells));
    if (replaced.length) {
      const why = `replaced by the papers recorded ${factoryDayISO(now)} ${factoryClockHHMM(now)} (recording ${rec.id})`;
      await voidRows(tx, "att", replaced, by, now, why);
    }
    const had = (joined?.places ?? {}) as unknown as Record<string, RowPlace>, places: Record<string, RowPlace> = { ...had };
    for (const tab of ["log", "att", EXTRA_TAB] as const) {
      const of = tab === EXTRA_TAB ? extra : add[tab], cells = of.map((r) => r.cells);
      if (!cells.length) continue;
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab, rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      const first = (last._max.rowNo ?? APP_ROW0 - 1) + 1;
      const made = await tx.trackRow.createManyAndReturn({
        data: cells.map((c, i) => ({ tab, rowNo: first + i, cells: c, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: from300, recordingId: rec.id })),
        select: { id: true, cells: true },
      });
      await audited(tx, made.map((r) => ({ entity: "TrackRow", id: r.id, action: "insert", subject: rowSubject(tab, r.cells as Cell[]), after: { cells: r.cells as Cell[], file: from300 }, line: auditLineOf(tab, r.cells as Cell[]) })), by);
      // createManyAndReturn keeps the order of its rows: the k-th made is the k-th sent
      made.forEach((r, k) => { const p = placeOf(of[k]?.place); if (p) places[r.id] = p; });
    }
    if (Object.keys(places).length > Object.keys(had).length) await tx.trackRecording.update({ where: { id: rec.id }, data: { places: places as unknown as Prisma.InputJsonObject } });
    // each paper whose rows were recorded is noted as read, with its recording (a paper the AI could not read can be sent again)
    const dayList = [...days].sort((a, b) => a - b).map(isoOf);
    const imports = add.files.flatMap((f, i) => {
      const mine = [...all, ...extra].filter((r) => r.file === i);
      return isSha256(f.sha256) && mine.length ? [{
        kind: "report", sha256: f.sha256, fileName: f.name.slice(0, 200), size: f.size, line: null, about: `Production report ${dayList.join(", ")}`.slice(0, 300),
        lines: mine.length, again: recorded.has(f.sha256) || [...add.log.map((r, k) => r.file === i && !!flags.log[k]), ...add.att.map((r, k) => r.file === i && !!flags.att[k]), ...extra.map((r, k) => r.file === i && !!flags.extra?.[k])].some(Boolean),
        byId: by.id, by: by.name, recordingId: rec.id,
      }] : [];
    });
    if (imports.length) await tx.importFile.createMany({ data: imports });
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: add.log.length + add.att.length } } });
    return { ok: true, log: add.log.length, att: add.att.length, extra: extra.length, recording: rec.id, replaced: replaced.length };
  }, CONFIRM_TX));
  if (out.ok) inputsChanged();
  return out;
}

/** After a write: the cache goes, and the new inputs are loaded (and their runs made) at once, while the screen that
 *  wrote is still answering, not when the next screen asks. */
export function inputsChanged() {
  S.cache = null;
  const inNextServer = Boolean(process.env.NEXT_RUNTIME); // a script has nobody to read it
  if (inNextServer) void warmTracking();
}

/** Attendance typed on the Shifts tab (Beda 09-12 18:01: manual and Record papers both). A department's rows of that day +
 *  shift (from the sheet, a paper or an earlier typing; two of them would be counted twice) give way to one row typed
 *  here, an app row after the app's rows; a blank Present clears them. The rows given way are voided, never deleted
 *  (REC-2, ADR 0007: kept, struck through on the Log, can be put back). One transaction, a Change history row per row
 *  written or voided, and the report recomputed (TrackMeta.importedAt).
 *  A row that carries the figures its form started from (`was`) is refused when the department's recorded figures moved
 *  since (someone else saved it, or a paper was recorded): the last writer never wins without seeing it (DATA-12). */
export async function saveTypedAttendance(rows: readonly TypedAtt[], by: { id: number | null; name: string | null }): Promise<{ added: number; changed: number; cleared: number } | { stale: string[] } | { papers: string[] }> {
  let added = 0, changed = 0, cleared = 0;
  if (!rows.length) return { added, changed, cleared };
  const stale = await oneWriter(() => prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`; // the same lock as a paper's Confirm
    const now = await stampOf(tx);
    const held = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: { id: true, rowNo: true, cells: true, voidedAt: true, recordingId: true }, orderBy: { rowNo: "asc" } });
    const byKey = new Map<string, typeof held>(), onPapers = new Set<string>();
    // a row voided on the Log counts for nothing and is kept, struck through: typing gives way to the live rows only;
    // a department shift with papers is the sum of its papers' rows (ADR 0120), each fixed on its paper, never typed over
    for (const r of held) if (!r.voidedAt) {
      const k = attKeyOf(r.cells as Cell[]);
      if (r.recordingId !== null) { onPapers.add(k); continue; }
      const list = byKey.get(k); if (list) list.push(r); else byKey.set(k, [r]);
    }
    const papered = rows.filter((t) => onPapers.has(attKeyOf(typedAttCells(t))));
    if (papered.length) return { papers: papered.map((t) => t.dept) };
    // the figures each form started from, against the department's row now (its last one, as the form showed it)
    const moved = rows.filter((t) => {
      if (t.was === undefined) return false;
      // the form shows the sum of the department shift's rows (attOfDay)
      const list = byKey.get(attKeyOf(typedAttCells(t))) ?? [];
      return !sameFigures(list.length ? sumFigures(list.map((r) => attFiguresOf(r.cells as Cell[]))) : null, t.was);
    });
    if (moved.length) return { stale: moved.map((t) => t.dept) };
    let next = Math.max(APP_ROW0 - 1, ...held.map((r) => r.rowNo)) + 1;
    for (const t of rows) {
      const keyCells = typedAttCells(t), subject = rowSubject("att", keyCells);
      const same = byKey.get(attKeyOf(keyCells)) ?? [];
      const cells = t.present === null ? null : typedAttCells(t, same[0]?.cells as Cell[] | undefined);
      if (cells && same.length === 1 && JSON.stringify(same[0].cells) === JSON.stringify(cells)) continue;
      // the rows it replaces (a paper's too) are voided, not deleted (ADR 0007): the Log shows them and can put one back
      if (same.length) await voidRows(tx, "att", same.map((r) => ({ id: r.id, cells: r.cells as Cell[] })), by, now, cells ? "replaced by typed on Shifts" : "cleared on Shifts");
      if (!cells) { if (same.length) cleared++; continue; }
      const row = await tx.trackRow.create({ data: { tab: "att", rowNo: next++, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "typed on Shifts" } });
      await audited(tx, { entity: "TrackRow", id: row.id, action: "insert", subject, before: same.length ? { cells: same[0].cells as Cell[] } : null, after: { cells }, line: auditLineOf("att", cells) }, by);
      if (same.length) changed++; else added++;
    }
    if (added + changed + cleared) await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: added + changed } } });
    return null;
  }, { timeout: 60_000, maxWait: 30_000 })); // may wait behind a paper's Confirm on the lock
  if (stale) return stale;
  inputsChanged();
  return { added, changed, cleared };
}

/** A day's attendance rows by "shift|department" (lower case, as attKeyOf): the figures the Shifts form starts from, and
 *  who gave them; `at` = the inputs' load time (the form starts again when it moves). */
export async function attOfDay(dayISO: string): Promise<{ at: number; depts: string[]; rows: Record<string, AttFigures> }> {
  const held = await inputsInForce(), rd = serialOf(dayISO);
  if (!held || rd === null) return { at: 0, depts: [], rows: {} };
  // a department shift's figures = the sum of its rows (each paper's own, ADR 0120), as the engine counts them
  const rows: Record<string, AttFigures> = {};
  for (const r of held.inp.att ?? []) {
    const d = r[ATT_COLS.date];
    if (typeof d !== "number" || Math.floor(d) !== rd) continue;
    const k = `${String(r[ATT_COLS.shift]).trim().toLowerCase()}|${String(r[ATT_COLS.dept]).trim().toLowerCase()}`, f = attFiguresOf(r), was = rows[k];
    rows[k] = was ? { ...sumFigures([was, f]), from: "From the papers" } : { ...f, from: isTypedAtt(r) ? "Typed" : "From the papers" };
  }
  return { at: held.at, depts: attendanceDeptNames(held.inp), rows };
}

/** The inputs in force as a meta row reads them: the MTR rows the sheet no longer has (MTR_GONE) left out. The rows come
 *  as one text a tab: 28,000 of them one by one take five times as long. */
type LoadedRow = { rowNo: number; cells: Cell[]; origin: string; recordedAt: Date | null; voidedAt: Date | null };
async function loadInputs(meta: { rd: number | null; shift: string; mtrError: boolean }, asOf: (r: LoadedRow) => LoadedRow = (r) => r): Promise<TrackInputs> {
  // the rows counted (COUNTED's rule: an MTR row gone from the sheet is kept, not counted); fromRows blanks a voided row
  // (H4); the 'lists' rows an older database still holds are not read: the settings are their own tables, ADR 0083
  const [tabs, settings] = await Promise.all([
    prisma.$queryRaw<{ tab: InputRow["tab"]; rows: string }[]>`
      SELECT "tab", '[' || string_agg(json_build_array("rowNo", "cells", "origin", extract(epoch from "recordedAt") * 1000, extract(epoch from "voidedAt") * 1000)::text, ',' ORDER BY "rowNo") || ']' AS "rows"
      FROM "TrackRow" WHERE "origin" <> ${MTR_GONE} AND "tab" <> ${LISTS_TAB} GROUP BY "tab"`,
    plantSettings(),
  ]);
  const at = (ms: number | null) => (ms === null ? null : new Date(ms));
  const rows = tabs.flatMap(({ tab, rows }) => (JSON.parse(rows) as [number, Cell[], string, number | null, number | null][])
    .map(([rowNo, cells, origin, recordedAt, voidedAt]): InputRow => ({ tab, ...asOf({ rowNo, cells, origin, recordedAt: at(recordedAt), voidedAt: at(voidedAt) }) })));
  return fromRows({ rd: meta.rd ?? "", shift: meta.shift, mtrError: meta.mtrError }, rows, settings);
}

// The inputs in force and the engine's result for a few report days + shifts (a run takes about half a second), kept
// in memory until the inputs change (TrackMeta.importedAt): reading 20,000 input rows again per screen is the slow part.
// A load or a run already under way is shared by the requests that arrive meanwhile.
type Held = { at: number; inp: TrackInputs; days: number[]; runs: Map<string, Promise<TrackOutput>>; whatIf: Map<string, Promise<TrackOutput>>; warmed?: boolean; dayFigures: Map<number, Promise<DayFigures>>; dayRows?: Map<number, Promise<TrackerRun>>; reads?: Map<string, Promise<unknown>> };
/** The Plan Tracker's run, as engineTracker keeps it. */
/** An order's status and due day as the engine reads them (by its plan key, as the Parts window's blocks carry it). */
export type TrackerRun = { dashboard: DashLineView[]; stages: DashView["stages"]; tr: MasterTrackerRow[]; lv: LvTrackerRow[]; finsLeft: ReadonlyMap<string, number>; shot: ShotBlast; placed: EngineAllocation; log: Cell[][]; checks: LogCheck[]; /** Each Log row as the engine read it, in the order of `checks`. */ readAs: readonly LogRowRead[]; parts: readonly OrderParts[]; /** The panel projects counted by their cutting programs (ADR 0150). */ programs: readonly CutProject[]; dues: ReadonlyMap<string, OrderDue>; pmap: Grid; mtrTo: string | null; papersTo: string | null; countedTo: string | null };
type TrackerRows = { at: number; got: Promise<TrackerRun> };
type TrackState = { ver: string; cache: Held | null; loading: { at: number; got: Promise<Held> } | null; /** The inputs loaded last and the changes seen since the server started (#1423). */ last: Pick<Held, "at" | "inp" | "dayFigures"> | null; moves: InputsMove[]; trackerRows: TrackerRows | null; seeding: Promise<boolean> | null; writing: Promise<unknown>; seedRefused?: boolean };
// One copy per server process: Next builds the pages, the API routes and the start-up hook as separate bundles, each
// with its own copy of this file, and they must share what is loaded (a new engine version starts it afresh).
const G = globalThis as { __tracking?: TrackState };
if (G.__tracking?.ver !== ENG.VER) G.__tracking = { ver: ENG.VER, cache: null, loading: null, last: null, moves: [], trackerRows: null, seeding: null, writing: Promise.resolve() };
const S = G.__tracking!;
const KEEP = 10; // the last runs used (a hit moves to the back): the screens' day, its day and night shifts and the Dashboard's recent days (warmed below), a Shifts day, the Record papers checks (about 7 MB each)

/** The planning sheet's last state (Beda 09-12: the app is the source from now on), for a local or test copy of the
 *  app: a database that is truly empty — no inputs, no tracking rows, no recordings — takes it once, by itself. It is
 *  not in the server's image (.dockerignore: it holds the factory's data), so there it never seeds; and a database
 *  that holds any tracking row (its meta row lost, a partial restore) is never seeded over (audit DATA-7). */
const SHEET_FINAL = path.join(process.cwd(), "data/tracking/sheet-final-2026-12-09.json.gz");
function seedFromSheetFinal(): Promise<boolean> {
  if (S.seedRefused) return Promise.resolve(false);
  S.seeding ??= (async () => {
    try {
      let buf: Buffer;
      try {
        buf = await readFile(SHEET_FINAL);
      } catch {
        S.seedRefused = true; // no file (the server): nothing to seed from, asked once
        return false;
      }
      if (await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { id: true } })) return true;
      // every origin: any row at all (a gone MTR row too) means the database is not empty
      const [rows, recordings] = await Promise.all([prisma.trackRow.count(), prisma.trackRecording.count()]);
      if (rows || recordings) {
        S.seedRefused = true;
        console.error(`tracking: NOT SEEDED — the inputs' meta row (TrackMeta id 1) is missing but the database holds ${rows} tracking rows and ${recordings} recordings. Nothing was written: restore the meta row from a backup.`);
        return false;
      }
      const inp = inputsOfFile(JSON.parse(gunzipSync(buf).toString("utf8")));
      // a database with no inputs has no MTR rows either: the state's own are taken (no watermark: the first sync is)
      const r = await saveInputs(inp, "file", "the sheet's last state (09-12)", { replaceMtr: true, mtrReadAt: null });
      console.warn(`tracking: SEEDED an empty database with the sheet's last state (09-12, ${r.rows} rows) from ${SHEET_FINAL}`);
      return true;
    } catch (e) {
      logError("tracking: the sheet's last state could not be taken", e);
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
    const got = timed("inputs", () => loadInputs(m)).then((inp): Held => ({ at, inp, days: ENG.logDays(inp), runs: new Map(), whatIf: new Map(), dayFigures: new Map() }));
    S.loading = { at, got };
    // a load overtaken by a newer write is dropped, not cached
    got.then((h) => { noteMove(h); if (S.loading?.got === got && (S.cache === null || S.cache.at <= h.at)) S.cache = h; }, () => {}).finally(() => { if (S.loading?.got === got) S.loading = null; });
  }
  return S.loading.got;
}

/** What each new load of the inputs moved, against the one before it (#1423): a stored day it cannot have moved is read
 *  as it stands (lib/server/facts.ts), and such a day's figures come over with no run of the engine, until the facts'
 *  pass puts its own in their place. */
const MOVES_KEPT = 300;
function noteMove(h: Held): void {
  const was = S.last;
  if (was && was.at >= h.at) return;
  if (was) {
    const day = movedFrom(was.inp, h.inp);
    S.moves = [...S.moves, { from: was.at, at: h.at, day }].slice(-MOVES_KEPT);
    for (const [rd, got] of was.dayFigures) if (rd < day) { h.dayFigures.set(rd, got); got.catch(() => { if (h.dayFigures.get(rd) === got) h.dayFigures.delete(rd); }); }
  }
  S.last = { at: h.at, inp: h.inp, dayFigures: h.dayFigures };
}

const WHOLE_DAY = SHIFTS[0].engine; // the screens' own run; the engine's Paper gaps result is a whole-day one

// The report screens' day picker (the Dashboard's above all) moves back a day at a time: once one is opened on a set of
// inputs, the previous days' whole-day runs are made in the background, one at a time with a pause between them (a run
// holds the server for about half a second), so a picked day finds its run ready instead of waiting for it.
const PREVIOUS_DAYS = 5, WARM_GAP_MS = 250, RECENT_WAIT_MS = 5_000;
function warmRecentDays(held: Held) {
  if (held.warmed) return;
  held.warmed = true;
  // the previous days' whole days (a day's Day / Night figures are the facts', #1104: their pass runs those shifts)
  const runs = held.days.slice(1, 1 + PREVIOUS_DAYS).map((rd) => ({ rd, shift: WHOLE_DAY as string })).filter((r) => !held.runs.has(`${r.rd}|${r.shift}`));
  const next = (i: number) => {
    if (S.cache !== held || i >= runs.length) return;
    void runOf(held, runs[i], "background").out.catch(() => {}).finally(() => setTimeout(() => next(i + 1), WARM_GAP_MS));
  };
  setTimeout(() => next(0), RECENT_WAIT_MS);
}

/** Loads the inputs and makes the newest day's run, which every screen opens on (app/api/tracking/warm: the server's
 *  start, so the first screen opened after a deploy does not wait for it; and after every write). The engine's own
 *  consistency checks of that run are logged as an error when one fails (H5 S5; no screen for it yet). */
export async function warmTracking(): Promise<void> {
  const held = await inputsInForce().catch(() => null), rd = held?.days[0];
  if (!held || rd === undefined) return;
  const [out] = await Promise.all([runOf(held, { rd, shift: WHOLE_DAY }).out.catch(() => null), engineTracker().catch(() => null)]);
  const failed = out?.result.checks.filter((c) => !c.ok) ?? [];
  if (failed.length) console.error(`tracking ${isoOf(rd)}: ${failed.length} of the engine's consistency checks failed: ${failed.map((c) => `${c.name} (${c.what})`).join("; ")}`);
  void warmToday(held);
  // the facts follow the inputs (#974): rebuilt in the background once the writes settle (imported here: facts.ts reads this file)
  void import("./facts").then((f) => f.factsChanged()).catch(() => {});
}

/** What Today reads of the past days (its trend's and its pace's), made at once after a write, two side by side, so the
 *  page opens on them made; a newer write stops them. */
async function warmToday(held: Held): Promise<void> {
  const week = held.days.filter((d) => d > held.days[0] - TREND_DAYS), rest = [...new Set([...week, ...held.days.slice(PACE, PACE + 1)])];
  const one = async () => { for (let rd = rest.shift(); rd !== undefined && S.cache === held; rd = rest.shift()) await dayFigures(held, rd, "later").catch(() => {}); };
  await Promise.all([one(), one()]);
}

/** The background runs that can wait until the writes settle (#1187): the day figures' oven days with no paper. The
 *  facts' pass calls it at its end (it waits for the writes to be quiet), so a run of writes does not run them after
 *  each one. */
export async function warmAfterWrites(): Promise<void> {
  const held = await inputsInForce().catch(() => null);
  if (held) warmDayFigures(held);
}

/** What the facts are built from (#974, lib/server/facts.ts): the inputs' stamp, the recorded days (newest first), and a
 *  day's facts (its whole day's, its two shifts') with their fingerprint, worked out beside the server (ADR 0138). A
 *  paper's fact carries the stored row number of its Log row (none when the rows moved since the inputs were loaded).
 *  Null when there are no inputs. */
export async function factsSource() {
  const held = await inputsInForce();
  if (!held) return null;
  // read when a day is built, once for all of them: most readers find their days stored (#1423)
  let rowNosRead: Promise<number[]> | undefined;
  const rowNosNow = async () => {
    const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: "log" }, select: { rowNo: true }, orderBy: { rowNo: "asc" } });
    return rows.length === held.inp.log.length ? rows.map((r) => r.rowNo) : [];
  };
  const facts = async (rd: number, turn: EngineTurn) => {
    const rowNos = await (rowNosRead ??= rowNosNow());
    const got = await timed("engine-day", () => engineJob("facts", held.inp, { rd, rowNos }, { base: held.inp, turn }));
    // the same run gives the day's figures Today reads (#976): one run of a day per inputs serves both
    held.dayFigures.set(rd, Promise.resolve(got.figures));
    return got;
  };
  // a run of each shift (#1104): their facts are what the report day's Day / Night figures read
  const shifts = (rd: number, turn: EngineTurn) => timed("engine-shift", () => engineJob("shifts", held.inp, { rd }, { base: held.inp, turn }));
  /** The first day the changes since a stamp may have moved. */
  const movedSince = (ver: number) => movedBetween(S.moves, ver, held.at);
  return { at: held.at, days: held.days, facts, shifts, movedSince };
}

// ---------- a monthly plan file into the plan list (TX: Beda 09-12 18:01, D219; LV / MB: #243) ----------

/** A plan file of any line: the TX file, or an LV / MB one. */
export type PlanFile = TxPlanFile | BoxPlanFile;

/** What the review shows before Confirm. */
export interface PlanReview {
  at: number;
  /** The plan the file goes into. */
  line: PlanFile["line"];
  month: string;
  added: { mo: string; bom: string; qty: number; remark: string; marked: string[]; unknownBom: boolean }[];
  /** Orders of the list the file (or the typed order) changes; `cancel`: its quantity goes to 0; `model`: its BoM / FG
   *  (product, design) corrected; `done`: its units done to date before the change (they move, #400). */
  changed: { mo: string; set: { field: string; was: Cell; now: Cell }[]; kept: { field: string; was: Cell; now: Cell }[]; cancel: boolean; model: boolean; done: number }[];
  notInFile: { mo: string; qty: Cell }[];
  otherMonth: { mo: string; month: string }[];
  moved: MovedOrder[];
  /** The month's orders and units in the list, before and after. */
  units: { mos: [number, number]; qty: [number, number] };
  /** What Confirm will ask a typed order to say why (#400): it cancels an order or corrects its model; null otherwise. */
  reasonAsked: string | null;
  /** The file's orders of products the line does not track (meter boxes: CT MB, Remote MB …): left out. */
  skipped: { mo: string; product: string; qty: Cell }[];
}

/** A field change as the review shows it (its plan cell left out). */
const shown = ({ field, was, now }: { field: string; was: Cell; now: Cell }) => ({ field, was, now });

/** The file against its line's plan in the inputs; `fix` = the MOs whose model differences are applied (#400). */
function planDiffOf(file: PlanFile, inp: TrackInputs, fix: ReadonlySet<string>): PlanDiff {
  return file.line === "TX" ? txPlanDiff(file, inp.plans.TX, inp.calc, inp.pmap, fix) : boxPlanDiff(file, inp.plans[file.line], inp.calc, fix);
}

/** The file against the list in force, and the engine run on both: what Confirm would change, and the orders whose
 *  figures it moves. Nothing is written. `fix`: the MOs whose model differences the person ticked (#400). */
export async function reviewPlanFile(file: PlanFile, fix: ReadonlySet<string> = new Set()): Promise<PlanReview | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const { inp } = held, { line } = file, plan = inp.plans[line];
  const diff = planDiffOf(file, inp, fix);
  const after = applyTxPlanDiff(plan, inp.calc, diff);
  const run = toDateRun(held), before = await run.out;
  const now = diff.added.length || diff.changed.some((c) => c.set.length)
    ? await whatIfRun(held, `plan|${JSON.stringify(file)}|${[...fix].sort().join(",")}`, () => ({ ...run.inp, plans: { ...inp.plans, [line]: after.plan }, calc: after.calc }))
    : before;
  const box = file.line === "TX" ? null : file.line;
  const [m0, q0] = box ? boxMonthTotals(box, plan, diff.month) : monthTotals(plan, diff.month);
  const [m1, q1] = box ? boxMonthTotals(box, after.plan, diff.month) : monthTotals(after.plan, diff.month);
  return {
    at: held.at,
    line,
    month: diff.month,
    added: diff.added.map((a) => (box ? boxAddedView(box, a) : addedView(a))),
    changed: diff.changed.map((c) => ({
      mo: c.mo, set: c.set.map(shown), kept: c.kept.map(shown),
      ...changeKinds(c.set), done: doneOf(before.plans[line], c.at),
    })),
    notInFile: diff.notInFile,
    otherMonth: diff.otherMonth,
    moved: box ? boxMovedOrders(box, plan, before.plans[box], after.plan, now.plans[box]) : movedOrders(plan, before.plans.TX, after.plan, now.plans.TX),
    units: { mos: [m0, m1], qty: [q0, q1] },
    reasonAsked: reasonAskedOf(diff.changed),
    skipped: file.line === "TX" ? [] : file.skipped ?? [],
  };
}

/** Confirm: the reviewed file written into its line's list, refused when the list changed since the review (`at`). New
 *  orders go in after their month's last order (the rows after them move down), changed orders in place (quantity,
 *  remark, a model ticked or typed: `fix`), the new orders' stage rows after the last; a Change history row per order
 *  (with `reason`: why an order was cancelled or its model corrected, #400), the report recomputed. */
export async function savePlanFile(file: PlanFile, at: number, by: { id: number | null; name: string | null }, fromFile: string, opts: { fix?: ReadonlySet<string>; reason?: string } = {}): Promise<{ added: number; changed: number } | { stale: true } | { why: string }> {
  const held = await inputsInForce();
  if (!held || held.at !== at) return { stale: true };
  const tab = `plan:${file.line}`, line = screenLineOf(file.line);
  const diff = planDiffOf(file, held.inp, opts.fix ?? new Set());
  // an order cancelled or its model corrected says why (#400): on the list the save is checked against
  const why = opts.reason?.trim() ? null : reasonAskedOf(diff.changed);
  if (why) return { why };
  const set = diff.changed.filter((c) => c.set.length);
  if (!diff.added.length && !set.length) return { added: 0, changed: 0 };
  const subject = (mo: string) => `Plan ${diff.month} ${mo}`;
  const stale = await oneWriter(() => prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (meta?.importedAt.getTime() !== at) return true;
    const now = await stampOf(tx);
    const rows = await tx.trackRow.findMany({ where: { ...COUNTED, tab }, select: { id: true, rowNo: true, cells: true }, orderBy: { rowNo: "asc" } });
    for (const c of set) {
      const r = rows[c.at], cells = c.next;
      // changedAt: a sheet reload would take this back (saveInputs refuses while it is set)
      await tx.trackRow.update({ where: { id: r.id }, data: { cells, changedAt: now } });
      await audited(tx, { entity: "TrackRow", id: r.id, action: "update", subject: subject(c.mo), changed: c.set.map((x) => x.field), before: { cells: r.cells as Cell[] }, after: { cells, file: fromFile }, reason: opts.reason, line }, by);
    }
    if (diff.added.length) {
      const n = diff.added.length, from = rows[diff.insertAt]?.rowNo ?? (rows.at(-1)?.rowNo ?? 0) + 1, PARK = 500_000;
      // the rows after the new ones move down by n (through a free range: the row numbers are unique)
      await tx.trackRow.updateMany({ where: { tab, rowNo: { gte: from } }, data: { rowNo: { increment: PARK } } });
      await tx.trackRow.updateMany({ where: { tab, rowNo: { gte: from + PARK } }, data: { rowNo: { decrement: PARK - n } } });
      const made = await tx.trackRow.createManyAndReturn({ data: diff.added.map((a, i) => ({ tab, rowNo: from + i, cells: a.cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile })), select: { id: true, rowNo: true } });
      const idAt = new Map(made.map((m) => [m.rowNo, m.id]));
      await audited(tx, diff.added.map((a, i) => ({ entity: "TrackRow", id: idAt.get(from + i)!, action: "insert", subject: subject(a.mo), after: { cells: a.cells, file: fromFile }, line })), by);
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "calc" }, _max: { rowNo: true } });
      const c0 = (last._max.rowNo ?? 0) + 1;
      await tx.trackRow.createMany({ data: diff.calc.map((cells, i) => ({ tab: "calc", rowNo: c0 + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile })) });
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: diff.added.length + diff.calc.length } } });
    return false;
  }, WRITE_TX));
  if (stale) return { stale: true };
  inputsChanged();
  return { added: diff.added.length, changed: set.length };
}

/** A weekly plan imported on Orders: the engine's Weekly Plan rows of that week, the plan's one store (ADR 0029, ADR
 *  0084), in one transaction under the tracking lock. The week's rows in force (the sheet's or an earlier import's) are
 *  voided, kept with why, and `rows` (lib/tracking/weeklyRows.ts) go in after the last; a Change history row each and
 *  one for the plan (its first oven day, orders and oven days before and after), the inputs' stamp moved. No inputs
 *  yet: nothing is written, null (the first start's seed brings the weeks the sheet had; the week is imported after
 *  it). */
export async function saveWeeklyPlan(week: number, rows: Cell[][], by: { id: number | null; name: string | null }, fromFile: string): Promise<{ replaced: number; added: number } | null> {
  const file = fromFile.slice(0, 300), subject = (c: Cell[]) => rowSubject("weekly", c);
  const out = await oneWriter(() => prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (!meta) return null;
    const now = nextStamp(meta.importedAt);
    const live = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "weekly", voidedAt: null }, select: { id: true, cells: true } });
    const old = live.filter((r) => (r.cells as Cell[])[WEEKLY_COLS.week] === week);
    const why = `replaced by weekly plan ${week} imported ${factoryDayISO(now)} ${factoryClockHHMM(now)}`;
    if (old.length) {
      await tx.trackRow.updateMany({ where: { id: { in: old.map((r) => r.id) } }, data: { voidedAt: now, voidedBy: by.name, voidReason: why } });
      await audited(tx, old.map((r) => ({ entity: "TrackRow", id: r.id, action: "update", subject: subject(r.cells as Cell[]), changed: ["voided"], before: { cells: r.cells as Cell[] }, after: { cells: r.cells as Cell[], voided: true }, reason: why, line: "TR" })), by);
    }
    // every origin: a new row's rowNo comes after every stored one
    const last = await tx.trackRow.aggregate({ where: { tab: "weekly", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
    const first = (last._max.rowNo ?? APP_ROW0 - 1) + 1;
    const made = await tx.trackRow.createManyAndReturn({ data: rows.map((cells, i) => ({ tab: "weekly", rowNo: first + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: file })), select: { id: true, cells: true } });
    await audited(tx, made.map((r) => ({ entity: "TrackRow", id: r.id, action: "insert", subject: subject(r.cells as Cell[]), after: { cells: r.cells as Cell[], file }, line: "TR" })), by);
    const plan = (cells: Cell[][]) => {
      const p = weeklyPlansOf(cells)[0];
      return p ? { startDate: toISODate(p.startDate), orders: p.orders.length, ovenDays: p.schedules.length } : null;
    };
    // a week the sheet wrote (no first oven day on its rows) is no plan of the app's: its rows are counted instead
    const before = plan(old.map((r) => r.cells as Cell[])) ?? (old.length ? { rows: old.length } : null), after = plan(rows), changed = changedKeys(before, after);
    await audited(tx, {
      entity: "Plan", id: week, action: old.length ? "update" : "insert", subject: `Week ${week}`, line: "TR",
      // the orders are replaced even when their counts are the same
      changed: changed.length ? changed : ["orders"], before, after,
      reason: file ? `Imported from ${file}` : "Imported",
    }, by);
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: rows.length } } });
    return { replaced: old.length, added: rows.length };
  }, WRITE_TX));
  if (out) inputsChanged();
  return out;
}

/** A TR weekly plan before it goes in (brief phase 8): what it changes against the week as stored, its daily targets,
 *  days off and cutting due days, and the TR orders it turns Delayed / at risk (a run with the week's rows replaced,
 *  as `saveWeeklyPlan` replaces them). Null when there are no inputs or the rows date no oven day. */
export async function reviewWeeklyPlan(week: number, rows: Cell[][]): Promise<WeeklyPlanReview | null> {
  const held = await inputsInForce();
  const plan = weeklyPlansOf(rows)[0], today = serialOf(factoryDayISO(new Date()));
  if (!held || !plan || today === null) return null;
  const stored = held.inp.weekly.filter((r) => r[WEEKLY_COLS.week] === week);
  const firstDay = rows[0][WEEKLY_PLAN_COLS.firstDay] as number;
  const run = toDateRun(held), before = await run.out;
  const diff = weekPlanDiff(weeklyPlansOf(stored)[0] ?? null, plan);
  const after = diff.same ? before : await whatIfRun(held, `weekly|${week}|${JSON.stringify(rows)}`, () => ({ ...run.inp, weekly: [...run.inp.weekly.filter((r) => r[WEEKLY_COLS.week] !== week), ...rows] }));
  return { diff, sheetRows: stored.length && !weeklyPlansOf(stored).length ? stored.length : 0, check: weekPlanCheck(plan, firstDay, held.inp.settings.offDays, today), risk: weekPlanRisk(before.result.orders, after.result.orders) };
}

/** A stored TR weekly plan's check (brief phase 8): its daily targets and sum, days off and cutting due days. `planNo`
 *  left out = the newest week imported. Null when there are no inputs or no such week. */
export async function storedWeekPlanCheck(planNo?: number): Promise<{ planNo: number; firstDay: string; weeks: number[]; check: WeekPlanCheck } | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(new Date()));
  if (!held || today === null) return null;
  const plans = weeklyPlansOf(held.inp.weekly), plan = planNo === undefined ? plans[plans.length - 1] : plans.find((p) => p.planNo === planNo);
  if (!plan) return null;
  const firstDay = toISODate(plan.startDate);
  return { planNo: plan.planNo, firstDay, weeks: plans.map((p) => p.planNo), check: weekPlanCheck(plan, serialOf(firstDay)!, held.inp.settings.offDays, today) };
}

/** The inputs in force (no engine run): what the AI intake checks its rows against. */
export async function trackingInputs(): Promise<TrackInputs | null> {
  return (await inputsInForce())?.inp ?? null;
}

function runOf(held: Held, opts: { rd?: number; shift?: string }, turn: EngineTurn = "page"): { out: Promise<TrackOutput>; inp: TrackInputs } {
  const inp: TrackInputs = { ...held.inp, ...(opts.rd !== undefined ? { rd: opts.rd } : {}), ...(opts.shift ? { shift: opts.shift } : {}) };
  const key = `${inp.rd}|${inp.shift}`;
  let out = held.runs.get(key);
  if (out) { held.runs.delete(key); held.runs.set(key, out); } // the oldest unused goes first
  else {
    out = timed("engine", () => engineRun(inp, { base: held.inp, turn }));
    held.runs.set(key, out);
    out.catch(() => held.runs.delete(key));
    if (held.runs.size > KEEP) held.runs.delete(held.runs.keys().next().value as string);
  }
  return { out, inp };
}

/** The screens' "to date" run: the newest recorded day, whole day (the Plan Tracker's, which every screen opens on).
 *  The reviews (a plan file, a Log fix) and the Log page compare against it, so they show the Plan Tracker's figures
 *  and share its run instead of making one of their own (audit DATA-9). */
function toDateRun(held: Held): { out: Promise<TrackOutput>; inp: TrackInputs } {
  // to the newest paper day, or past it to the MTR's last delivery (never after today): Delivered counts every delivery
  const rd = toDateDay(held.days[0], lastMtrDay(held.inp), serialOf(factoryDayISO(new Date()))!) ?? (typeof held.inp.rd === "number" ? held.inp.rd : undefined);
  return runOf(held, { ...(rd !== undefined ? { rd } : {}), shift: WHOLE_DAY });
}

const WHAT_IF_KEEP = 2; // a few: a review is opened, looked at, confirmed (or asked again from a second tab)
/** A run on the inputs in force with a change (a plan file, papers under review, a Log fix), kept by what the change
 *  is: a review asked twice (a second click, two tabs, two people at once) makes one run, and a run under way is
 *  shared (audit DATA-9). */
function whatIfRun(held: Held, change: string, inp: () => TrackInputs): Promise<TrackOutput> {
  const key = createHash("sha1").update(change).digest("base64");
  let out = held.whatIf.get(key);
  if (out) { held.whatIf.delete(key); held.whatIf.set(key, out); return out; }
  out = timed("engine-review", () => engineRun(inp(), { base: held.inp }));
  held.whatIf.set(key, out);
  out.catch(() => held.whatIf.delete(key));
  if (held.whatIf.size > WHAT_IF_KEEP) held.whatIf.delete(held.whatIf.keys().next().value as string);
  return out;
}

/** A past day's figures (lib/tracking/engineJobs.ts), kept per inputs: read from the screens' run of the day when it is
 *  there, else from a run made for them and not kept (#976). */
function dayFigures(held: Held, rd: number, turn: EngineTurn = "page"): Promise<DayFigures> {
  const kept = held.dayFigures;
  let got = kept.get(rd);
  if (!got) {
    const out = held.runs.get(`${rd}|${WHOLE_DAY}`);
    got = out ? out.then((o) => figuresOfRun(o, rd)) : timed("engine-day", () => engineJob("figures", held.inp, { rd }, { base: held.inp, turn }));
    kept.set(rd, got);
    got.catch(() => kept.delete(rd));
  }
  return got;
}

/** Each line's units done to date as of recorded day `rd`, whole day (its pace). Null for a day with no production row. */
export async function doneOnRecordedDay(rd: number): Promise<Partial<Record<ProductLine, number>> | null> {
  const held = await inputsInForce();
  return held?.days.includes(rd) ? (await dayFigures(held, rd)).done : null;
}

/** Each line's units made on recorded day `rd`, whole day (the Dashboard's made on the day). Null for a day with no
 *  production row. */
export async function madeOnRecordedDay(rd: number): Promise<Partial<Record<ProductLine, number>> | null> {
  const held = await inputsInForce();
  if (!held?.days.includes(rd)) return null;
  return (await dayFigures(held, rd)).made;
}

/** The recorded days the facts' pass keeps current (#974, lib/server/facts.ts), newest first. */
export const FACTS_EAGER_DAYS = 45;

/** The past days the Dashboard reads a run each of, made one after another in the background once the writes after a
 *  change of the inputs settle (the facts' pass, warmAfterWrites, #1187), so it opens on them made (#976): the last 7 days of the newest recorded day
 *  (its trend), the delivery KPIs' oven days of the month, then the rest of the month to date (the Production report's
 *  month-to-date chart). A newer change of the inputs stops the chain; a screen asking a day meanwhile shares its run. */
function warmDayFigures(held: Held, now = new Date()) {
  const newest = held.days[0], todayISO = factoryDayISO(now), today = serialOf(todayISO), monthStart = serialOf(`${todayISO.slice(0, 7)}-01`);
  if (newest === undefined || today === null || monthStart === null) return;
  const ownMonth = serialOf(`${isoOf(newest).slice(0, 7)}-01`) ?? newest;
  const week = held.days.filter((d) => d > newest - 7);
  const due = dueDays(weekDueLines(weeklyPlanLines(held.inp.weekly)), monthStart, today).slice().reverse();
  const month = held.days.filter((d) => d >= ownMonth);
  // a recorded day's run is the facts' pass's (#974), which fills its figures from the run it flattens: only the oven
  // days with no paper are run here
  const recorded = new Set(held.days.slice(0, FACTS_EAGER_DAYS));
  const days = [...new Set([...week, ...due, ...month])].filter((d) => !recorded.has(d) && !held.dayFigures.has(d));
  const next = (i: number) => {
    if (S.cache !== held || i >= days.length) return;
    void dayFigures(held, days[i], "background").catch(() => {}).finally(() => setTimeout(() => next(i + 1), WARM_GAP_MS));
  };
  setTimeout(() => next(0), WARM_GAP_MS);
}

/** The recorded days, newest first (serials), without a run of the engine; null when no inputs were taken yet. */
export async function recordedDays(): Promise<readonly number[] | null> {
  return (await inputsInForce())?.days ?? null;
}

/** The day whose papers stand on a day: itself when it has papers, else the last recorded one before it. */
export async function paperDay(day: string): Promise<string> {
  const at = serialOf(day), last = at === null ? undefined : (await recordedDays())?.find((x) => x <= at);
  return last === undefined ? day : isoOf(last);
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
 *  day, whole day: the screens' own run), with what Trace and the notes beside the figures read off the same run: where
 *  the engine placed each paper (`placed`), where the app put the shot blasting (`shot`), the Log and the engine's
 *  words on it, and the last day the MTR has a delivery on (`mtrTo`, ISO). Made once per change of the inputs. `day` =
 *  a day before the newest recorded one: that day's own run (the last few kept). Null when there are no inputs. */
export async function engineTracker(day?: string | null): Promise<TrackerRun | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const past = day ? serialOf(day) : null;
  // an older day (the five pages carry one day, #1256) reads that day's own run; the newest, or none, reads to date
  if (past !== null && held.days[0] !== undefined && past < held.days[0]) {
    const kept = (held.dayRows ??= new Map());
    let got = kept.get(past);
    if (!got) {
      got = trackerRunOf(held, runOf(held, { rd: past, shift: WHOLE_DAY }));
      kept.set(past, got);
      got.catch(() => kept.delete(past));
      if (kept.size > DAY_ROWS_KEEP) kept.delete(kept.keys().next().value as number);
    }
    return got;
  }
  if (S.trackerRows?.at !== held.at) {
    const got = trackerRunOf(held, toDateRun(held));
    S.trackerRows = { at: held.at, got };
    got.catch(() => { if (S.trackerRows?.got === got) S.trackerRows = null; });
  }
  return S.trackerRows.got;
}

const DAY_ROWS_KEEP = 3;
/** One run read as the Plan Tracker's rows. */
const trackerRunOf = (held: Held, run: { out: Promise<TrackOutput>; inp: TrackInputs }): Promise<TrackerRun> => run.out.then((out): TrackerRun => {
  const mtr = lastMtrDay(run.inp);
  const dash = dashView(out, null);
  return { dashboard: dash.lines, stages: dash.stages, tr: trTrackerRows(out), lv: lvTrackerRows(out), finsLeft: finsLeftOf(out), shot: txShotPlacement(run.inp, out), placed: engineAllocation(out), log: run.inp.log, checks: out.result.logChecks, readAs: engineLogRows(out), parts: orderPartsOf(out), programs: cutProjectsOf(cutProgramsOf(out), orderPartsOf(out)), dues: orderDuesOf(out.result.orders), pmap: run.inp.pmap, mtrTo: mtr === null ? null : isoOf(mtr), papersTo: held.days[0] !== undefined ? isoOf(held.days[0]) : null, countedTo: typeof run.inp.rd === "number" ? isoOf(run.inp.rd) : null };
});

/** The Plan Tracker's rows as recorded before a moment (Closing's cutover, #275, taken once): the last recorded day
 *  before `before` (a serial), whole day, from the rows as they were at `recordedBefore` as far as the rows tell: an app
 *  row (a paper, a typed day) recorded since is blank in its place, whatever day it is dated; a row voided since counts
 *  as it was. A sheet row keeps no time and counts as it is now, and so does a row fixed since (its old cells are only
 *  in the audit log). Null when there are no inputs; no rows when no day before `before` is recorded. Not kept: it runs
 *  once. */
export async function engineTrackerRecordedBefore(before: number, recordedBefore: Date): Promise<{ tr: MasterTrackerRow[]; lv: LvTrackerRow[] } | null> {
  const meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { rd: true, shift: true, mtrError: true } });
  if (!meta) return null;
  const inp = await loadInputs(meta, (r) => ({
    ...r,
    voidedAt: r.origin === "app" && r.recordedAt && r.recordedAt >= recordedBefore ? recordedBefore : r.voidedAt && r.voidedAt >= recordedBefore ? null : r.voidedAt,
  }));
  const rd = ENG.logDays(inp).find((d) => d < before);
  if (rd === undefined) return { tr: [], lv: [] };
  const out = await engineRun({ ...inp, rd, shift: WHOLE_DAY }, { base: inp });
  return { tr: trTrackerRows(out), lv: lvTrackerRows(out) };
}

/** The Plan Tracker's Weekly view from the sheet's Weekly Plan tab (lib/tracking/engineWeekly.ts): one week, by delivery
 *  day, each MO's engine progress filling the week's promises. `week` = the sheet's week number (?plan=), null = the
 *  week in force today (or on day `asOf`, ISO). Null when there are no inputs or the tab has no week. */
export async function engineWeekly(week: number | null, asOf?: string): Promise<WeeklyPlanTracker | null> {
  const [held, t] = await Promise.all([inputsInForce(), engineTracker()]);
  if (!held || !t) return null;
  const w = engineWeeklyTracker(weeklyPlanLines(held.inp.weekly), t.tr, week, serialOf(asOf ?? factoryDayISO(new Date())) ?? 0);
  return w.planNo === null ? null : w;
}

/** The orders at risk of missing their due day (ADR 0062, #522), judged by the engine as of today on the factory clock
 *  (the papers to date, whole day; the window starts today, not on the newest paper day). Null when there are no inputs. */
export async function engineDeliveryRisk(now = new Date()): Promise<DeliveryRisk | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(now));
  if (!held || today === null) return null;
  return deliveryRiskOf(await runOf(held, { rd: today, shift: WHOLE_DAY }).out, today);
}

/** The transformer orders finished in full on the papers that the MTR has not supplied in full (#628 phase 5), as of
 *  today on the factory clock, as `engineDeliveryRisk`. Null when there are no inputs. */
export async function engineNotSupplied(now = new Date()): Promise<NotSupplied | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(now));
  if (!held || today === null) return null;
  return notSuppliedOf(await runOf(held, { rd: today, shift: WHOLE_DAY }).out);
}

/** What each TR MO's components had finished by each oven day (`receivedKey`), from each day's own run (`dayFigures`). */
async function receivedOf(held: Held, days: readonly number[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const d of days) for (const [k, v] of (await dayFigures(held, d)).finished) out.set(k, v);
  return out;
}

/** The Executive overview's four readings per line (brief phase 5): on-time internal delivery by quantity over the
 *  month to today (TR: the weekly sheets' oven days against the MTR, LV / MB: not available), overdue, at risk with the
 *  unassessed beside it, and kit readiness for the orders due in the next working days; as of today on the factory
 *  clock. Null when there are no inputs. */
export async function engineDelivery(now = new Date()): Promise<{ asOf: string; periodFrom: string; riskTo: string; lines: LineDelivery[] } | null> {
  const held = await inputsInForce();
  const todayISO = factoryDayISO(now), today = serialOf(todayISO), periodFrom = serialOf(`${todayISO.slice(0, 7)}-01`);
  if (!held || today === null || periodFrom === null) return null;
  const out = await runOf(held, { rd: today, shift: WHOLE_DAY }).out;
  const due = weekDueLines(weeklyPlanLines(held.inp.weekly));
  const received = await receivedOf(held, dueDays(due, periodFrom, today));
  const riskTo = workdayIntl(today, RISK_WORKDAYS, held.inp.settings.offDays);
  return { asOf: todayISO, periodFrom: isoOf(periodFrom), riskTo: isoOf(riskTo), lines: lineDeliveryOf(out.result.orders, { periodFrom, today, riskTo, due, received }) };
}

/** Every open order's assembly readiness (brief phase 3): kits made, free for transfer, the first step holding the
 *  next kit back and each component's stage balance, read off the engine's run as of today on the factory clock, as
 *  `engineDeliveryRisk`. Null when there are no inputs. */
export async function engineAssemblyReadiness(now = new Date()): Promise<AssemblyReadiness | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(now));
  if (!held || today === null) return null;
  const out = await runOf(held, { rd: today, shift: WHOLE_DAY }).out, routing = routingOf(held.inp.settings.routing);
  return assemblyReadinessOf(out, withShotWait(out, orderPartsOf(out), routing, isoOf(today)), today, (line, component) => routing.finishOf(line, component));
}

/** The screens' to-date run (the newest paper day, whole day) with its inputs, for Data Quality (brief phase 4): the
 *  engine's paper gaps, its check of each Log row and its consistency checks. Null when there are no inputs. */
export async function engineQualityRun(): Promise<{ out: TrackOutput; log: Grid; routing: TrackInputs["settings"]["routing"]; paperDay: string | null } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const run = toDateRun(held);
  return { out: await run.out, log: run.inp.log, routing: run.inp.settings.routing, paperDay: held.days[0] !== undefined ? isoOf(held.days[0]) : null };
}

/** The last working day before the factory day (ISO), by Plant setup's off days. Null when there are no inputs. */
export async function lastWorkingDayBefore(now = new Date()): Promise<string | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(now));
  if (!held || today === null) return null;
  let d = today - 1;
  for (let i = 0; i < 7 && isOff(d, held.inp.settings.offDays); i++) d--;
  return isoOf(d);
}

/** Whether a factory day is off by Plant setup's off days, as the engine counts working days. Null when there are no inputs. */
export async function engineDayOff(now = new Date()): Promise<boolean | null> {
  const held = await inputsInForce();
  const today = serialOf(factoryDayISO(now));
  return !held || today === null ? null : isOff(today, held.inp.settings.offDays);
}

/** The orders that stopped (#523): started, not finished, no paper placed on them on their line's last recorded days,
 *  with the stage they wait at, all from the Plan Tracker's own run (its rows, Log and placements: one snapshot). Null
 *  when there are no inputs. */
export async function engineStuckWork(now = new Date()): Promise<StuckWork | null> {
  const [t, today] = [await engineTracker(), serialOf(factoryDayISO(now))];
  return t && today !== null ? stuckWorkOf(t, today) : null;
}

/** The work in progress (#628 phase 5): open orders a paper started, aged from their first paper, from the Plan Tracker's
 *  run. Null when there are no inputs. */
export async function engineWipAging(now = new Date()): Promise<WipAging | null> {
  const [t, today] = [await engineTracker(), serialOf(factoryDayISO(now))];
  return t && today !== null ? wipAgingOf(t, today) : null;
}

/** Every order on the Plan Tracker (the three lines) with its line, code, SOI and status, from the engine's plans: the
 *  order links and Trace find an order here (the old registry is empty since 09-12). */
export async function engineOrders(): Promise<{ line: ProductLine; mo: string; bom: string; soi: string | null; customer: string | null; status: string }[]> {
  const t = await engineTracker();
  if (!t) return [];
  return [
    ...t.tr.map((r) => ({ line: "TR" as const, mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer, status: r.status })),
    ...t.lv.map((r) => ({ line: boxLineOf(r.family), mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer, status: r.status })),
  ];
}

/** The order a name leads to: itself, or the plan row that holds it with others ("A + B", one order of the plan). Its line
 *  is its own; null when no plan names it. */
export async function orderNamed(mo: string): Promise<{ line: ProductLine; mo: string } | null> {
  const want = mo.trim().toUpperCase(), all = want ? await engineOrders() : [];
  return all.find((o) => o.mo.toUpperCase() === want) ?? all.find((o) => o.mo.includes("+") && o.mo.toUpperCase().split(/\s*\+\s*/).includes(want)) ?? null;
}

/** An MO's Parts window (#390): its components, stages and parts to date on a line's plan, from the Plan Tracker's own
 *  run; with the day the papers are counted to. Null when there are no inputs. */
export async function engineOrderParts(line: ProductLine, mo: string, day?: string | null): Promise<{ blocks: OrderParts[]; bom: string | null; countedTo: string | null } | null> {
  const t = await engineTracker(day);
  return t && { blocks: partsOfMo(t.parts, line, mo), bom: bomOfMo(lineRows(t, line), mo), countedTo: t.countedTo };
}

/** The Plan Tracker's rows of a line (TR's, or the box shop's of LV or MB). */
const lineRows = (t: TrackerRun, line: ProductLine): readonly { mo: string; bom: string }[] => (line === "TR" ? t.tr : rowsOfLine(t.lv, line));

/** A BoM's Parts window (#404): its MOs' blocks on a line's plan and their sum, from the Plan Tracker's own run (its rows
 *  say which MOs are the BoM's); with the day the papers are counted to. Null when there are no inputs. */
export async function engineBomParts(line: ProductLine, bom: string, day?: string | null): Promise<{ total: OrderParts | null; blocks: OrderParts[]; countedTo: string | null } | null> {
  const t = await engineTracker(day);
  if (!t) return null;
  const blocks = blocksOfBom(t.parts, line, bom, lineRows(t, line));
  return { total: partsOfBom(bom, blocks), blocks, countedTo: t.countedTo };
}

/** Trace's lines of some orders of one side (upper-case MOs): the papers the engine placed on them (the transformers'
 *  shot blasting as the engine places it, txShotPlacement), and where the rest of each figure comes from, so they add
 *  up to the Plan Tracker's figures (audit LOG-5; lib/tracking/placedLog.ts). The order's own run: the Plan Tracker's. */
export async function engineTraceLines(mos: ReadonlySet<string>, side: "TX" | "LV", day?: string | null): Promise<TraceEntry[]> {
  const t = await engineTracker(day);
  if (!t || !mos.size) return [];
  const shot = side === "TX" ? t.shot.placed.map((p) => ({ i: p.i, mo: p.mo, part: String(t.log[p.i]?.[LOG_COLS.part] ?? ""), qty: p.qty })) : [];
  return traceEntries(t.placed, t.log, t.checks, mos, side, shot);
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

/** The engine's attendance rows by day (papers and typed on Shifts) for some old roster departments: the Shifts history
 *  and its 30-day strip (lib/server/shifts.ts). Empty when there are no inputs. Reads the inputs only (no engine run). */
export async function engineAttendanceHistory(depts: readonly RosterDept[], hrs: { short: number; overtime: number }): Promise<Map<string, AttHistoryDay>> {
  const held = await inputsInForce();
  return held ? attendanceHistory(held.inp, new Set(depts), hrs) : new Map();
}

// ---------- Record papers: the day's expected papers and the stage warnings (Beda 09-12 15:25, D208) ----------

const STAGE_CHECK_DAYS = 3; // the live check: a review holds one paper day, two at most (half a second each); Confirm checks every day

/** The day's whole-day run (Paper gaps is a whole-day result), or null: no inputs, or not a day. */
async function wholeDayOut(dayISO: string): Promise<TrackOutput | null> {
  const held = await inputsInForce(), rd = serialOf(dayISO);
  return held && rd !== null ? runOf(held, { rd, shift: WHOLE_DAY }).out : null;
}

/** The department shifts of the day (of one shift: "Day" / "Night") with production and no attendance paper, counted 0
 *  people (#402); the Dashboard's own run may be one shift, so this reads the whole-day one (cached). */
export async function noAttendanceOfDay(dayISO: string, shift?: string): Promise<NoAttendance[]> {
  const out = await wholeDayOut(dayISO);
  return out ? noAttendanceOf(out).filter((g) => !shift || g.shift === shift) : [];
}

/** The papers the day expects and which of them are recorded (the engine's Paper gaps table of the day). */
export async function papersOfDay(dayISO: string): Promise<PaperChip[] | null> {
  const out = await wholeDayOut(dayISO);
  return out && expectedPapers(out);
}

/** Per production row under review, from a whole-day run with and without the rows (IntakeStageChecks). */
export async function intakeStageWarnings(log: LogDraft[], days = STAGE_CHECK_DAYS): Promise<IntakeStageChecks> {
  const res: IntakeStageChecks = { ahead: log.map(() => []), warn: log.map(() => []) };
  const held = await inputsInForce();
  if (!held) return res;
  const ok = log.filter((r) => serialOf(r.date) !== null && r.stage && r.part && typeof r.qty === "number" && r.qty > 0);
  const cells = ok.map((r) => logCells(r, ""));
  const dates = [...new Set(ok.map((r) => r.date))].sort().slice(-days);
  // the same papers checked again (the review re-asks after an edit elsewhere, a second tab, Confirm) find their runs made
  const added = JSON.stringify(cells);
  for (const date of dates) {
    const rd = serialOf(date)!;
    const before = await runOf(held, { rd, shift: WHOLE_DAY }).out;
    const after = await whatIfRun(held, `papers|${rd}|${added}`, () => ({ ...held.inp, log: [...held.inp.log, ...cells], rd, shift: WHOLE_DAY }));
    stageWarnings(before, after, log, date).forEach((w, i) => {
      if (namesOrder(log[i])) res.ahead[i].push(...w);
      else res.warn[i].push(...w);
    });
    // more than the order still needs (audit AI-5, a warning only): the engine's own word on the row, as the Log shows it
    const n0 = held.inp.log.length, checks = after.result.logChecks;
    ok.forEach((r, k) => {
      if (r.date !== date) return;
      const over = overPlanOf(checks[n0 + k]?.check);
      if (over) res.warn[log.indexOf(r)].push(over);
    });
  }
  return res;
}

// ---------- the recording log (H4): the Log page, and fixing / voiding a recorded row ----------

const LOG_ROW_SELECT = { id: true, rowNo: true, cells: true, origin: true, recordedBy: true, recordedAt: true, fromFile: true, recordingId: true, changedAt: true, voidedAt: true, voidedBy: true, voidReason: true } as const;

/** Every Log, attendance, "No production" and extra work row as the Log page reads it on the to-date run: what each row
 *  needs a look for, its parts by name, the engine's words on it. Once per change of the inputs (every write of a
 *  recorded row moves their stamp); a page takes the days it shows. */
async function readLog(held: Held) {
  const run = toDateRun(held);
  const [rows, attRows, zeroRows, extraRows, out] = await Promise.all([
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "log" }, select: LOG_ROW_SELECT }),
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: LOG_ROW_SELECT, orderBy: { rowNo: "asc" } }),
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "zero" }, select: LOG_ROW_SELECT, orderBy: { rowNo: "asc" } }),
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: EXTRA_TAB }, select: LOG_ROW_SELECT }),
    run.out,
  ]);
  const all = logEntries(rows as unknown as LogSourceRow[], out.result.logChecks);
  // a quantity far above its machine's usual for the part, against every live row recorded (#1003)
  const unusual = unusualQtyOf(all);
  // what needs a look (#931): the engine's check of each row (the n-th Log row of the run's inputs is the n-th entry, as
  // logEntries orders them), the paper flags and the route check, read off the same run as Data quality reads them
  const checks = out.result.logChecks, routing = routingOf(run.inp.settings.routing);
  const flagged = new Map<number, string[]>(), named = partsNamesOf(run.inp.pmap);
  for (const f of logPaperFlags(run.inp.log, checks)) (flagged.get(f.row) ?? flagged.set(f.row, []).get(f.row)!).push(f.reason === "Possible duplicate" ? "Possible duplicate: the same row twice" : f.reason);
  all.forEach((e, n) => {
    if (e.partsNo) e.partsName = named(e);
    e.review = reviewReasons({
      check: e.voided ? "" : checks[n]?.check ?? "", note: e.note, voided: !!e.voided, fixed: e.changed, flags: flagged.get(n),
      offRoute: e.voided ? null : offRouteOf(routing, { line: checks[n]?.line || null, part: e.part, partsNo: e.partsNo, stage: e.stage, machine: e.machine }),
    });
    const odd = unusual.get(e.id);
    if (odd) e.review.push(odd);
  });
  const att = attEntries(attRows as unknown as LogSourceRow[]), zero = zeroEntries(zeroRows as unknown as LogSourceRow[]), extra = extraEntries(extraRows as unknown as LogSourceRow[]);
  for (const e of [...extra, ...att]) e.review = reviewReasons({ check: "", note: e.note, voided: !!e.voided });
  const days = [...new Set([...all, ...att, ...zero, ...extra].map((e) => e.day).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().reverse();
  return { run, all, att, zero, extra, days, checkOf: new Map(all.map((e, n) => [e.id, checks[n]])) };
}
type LogRead = Awaited<ReturnType<typeof readLog>>;

/** The stored MTR rows as the MTR page lists them, the gone ones too (marked, never counted). */
async function readMtr(): Promise<MtrEntry[]> {
  // every origin: the rows the sheet no longer has are listed too, marked gone (mtrEntries), and counted nowhere
  const stored = await prisma.trackRow.findMany({ where: { tab: "mtr" }, select: { id: true, rowNo: true, cells: true, origin: true, voidedAt: true, voidReason: true } });
  return mtrEntries(stored as unknown as StoredMtrRow[]);
}

/** Every recorded row, production and extra work, as the papers wrote it. */
async function readRecorded(): Promise<LogEntry[]> {
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: { in: ["log", EXTRA_TAB] } }, select: { ...LOG_ROW_SELECT, tab: true } });
  const of = (extra: boolean) => rows.filter((r) => (r.tab === EXTRA_TAB) === extra) as unknown as LogSourceRow[];
  return [...logEntries(of(false), []), ...extraEntries(of(true))];
}

/** The stored rows read once per change of the inputs, shared by the pages that list them; a reader never changes them. */
interface StoredReads { log: LogRead; mtr: MtrEntry[]; recorded: LogEntry[] }
const READS: { [K in keyof StoredReads]: (held: Held) => Promise<StoredReads[K]> } = { log: readLog, mtr: readMtr, recorded: readRecorded };
function storedRead<K extends keyof StoredReads>(held: Held, name: K): Promise<StoredReads[K]> {
  const kept = (held.reads ??= new Map()) as Map<K, Promise<StoredReads[K]>>;
  let got = kept.get(name);
  if (!got) { kept.set(name, (got = READS[name](held))); got.catch(() => kept.delete(name)); }
  return got;
}

/** The Log page: a day's production rows (with the MO the engine placed each on), attendance rows and "No production"
 *  ticks (Zero Papers, #335), the papers of their recordings, and the days that hold a row (newest first). The newest
 *  recorded day when none is asked; a period (`day` to `toDay`, #455) lists every day of it, newest first. */
export async function logView(day: string | null, toDay: string | null = day, output?: string): Promise<{ counted?: Record<number, number>; at: number; from: string; to: string; days: string[]; entries: LogEntry[]; att: AttEntry[]; zero: ZeroEntry[]; extra: LogEntry[]; stops: PaperStop[]; files: Record<number, RecordedFile[]>; texts: Record<number, string>; reviewed: Record<number, Reviewed>; missing: MissingPaper[]; grid: PaperGroup[] } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const [saidRight, read] = await Promise.all([
    prisma.qualityAccepted.findMany({ where: { OR: RIGHT_MARKS.map((m) => ({ mark: { startsWith: m } })) }, select: { mark: true } }).then((ms) => new Set(ms.map((m) => m.mark))),
    storedRead(held, "log"),
  ]);
  const { run, all, days, checkOf } = read;
  // the rows of the days asked, each its own copy: what this page adds to a row is not kept with the read; what a person
  // said is right is asked about no more (#1257, #1270)
  const own = (e: LogEntry): LogEntry => ({ ...e, review: openReasons(e, saidRight) });
  // The dashboard counts pieces, while the Log keeps each paper's original quantity.
  // Join by position BEFORE filtering or reversing. Only a dashboard link needs this run.
  const rd = output && day && day === toDay ? serialOf(day) : null;
  let counted: Record<number, number> | undefined;
  if (rd !== null && held.days.includes(rd)) {
    const result = await runOf(held, { rd, shift: WHOLE_DAY }).out;
    counted = {};
    for (const row of dashboardPieceRows(result)) {
      if (row.stage === output && all[row.index]) counted[all[row.index].id] = row.pieces;
    }
  }
  // Only an unspecified day defaults to the newest. An explicit empty day must stay empty.
  const period = !!day && !!toDay && toDay > day;
  const from = day && serialOf(day) !== null ? day : days[0] ?? "", to = period ? toDay! : from;
  const inPeriod = (d: string) => d >= from && d <= to;
  // newest first: by day, and in a day the latest recorded first (as one day always listed them)
  const entries = all.filter((e) => inPeriod(e.day)).map(own).reverse().sort((a, b) => b.day.localeCompare(a.day));
  const att = read.att.filter((e) => inPeriod(e.day)).map((e) => ({ ...e })).sort((a, b) => b.day.localeCompare(a.day));
  const zero = read.zero.filter((e) => inPeriod(e.day)).sort((a, b) => b.day.localeCompare(a.day));
  const extra = read.extra.filter((e) => inPeriod(e.day)).map(own).reverse().sort((a, b) => b.day.localeCompare(a.day));
  const recs = [...new Set([...entries, ...att, ...extra].map((e) => e.recording).filter((x): x is number => x !== null))];
  const [kept, stopRows] = await Promise.all([
    recs.length ? prisma.trackRecording.findMany({ where: { id: { in: recs } }, select: { id: true, files: true, text: true, reviewedAt: true, reviewedBy: true, places: true } }) : [],
    // the machine stops read from these papers (#969), shown with their paper
    recs.length ? prisma.machineDowntime.findMany({ where: { recordingId: { in: recs } }, orderBy: { id: "asc" },
      select: { id: true, recordingId: true, date: true, startTime: true, endTime: true, isOpen: true, hours: true, reasonCode: true, reason: true, customName: true, machine: { select: { name: true } } } }) : [],
  ]);
  const stops: PaperStop[] = stopRows.map((s) => ({ id: s.id, recording: s.recordingId!, day: toISODate(s.date), machine: s.machine?.name ?? s.customName ?? "", start: s.startTime, end: s.endTime, open: s.isOpen, hours: s.hours, why: downtimeLabel(s.reasonCode, s.reason) }));
  const reviewed: Record<number, Reviewed> = Object.fromEntries(kept.flatMap((r) => (r.reviewedAt ? [[r.id, { at: r.reviewedAt.toISOString(), by: r.reviewedBy }]] : [])));
  // where each row was written on its photo (#931): the reader's places, kept with the recording
  const places = new Map(kept.flatMap((r) => Object.entries((r.places ?? {}) as Record<string, unknown>).flatMap(([id, p]) => {
    const place = placeOf(p as Parameters<typeof placeOf>[0]);
    return place ? [[Number(id), place] as const] : [];
  })));
  for (const e of [...entries, ...att, ...extra]) { const p = places.get(e.id); if (p) e.place = p; }
  // a TR row whose MO is not on the week's weekly plan in force on its day (#1003): work off the week's plan
  const weeks = weeklyPlansOf(run.inp.weekly).map((w) => ({ start: toISODate(w.startDate), mos: w.orders.map((o) => o.mo) }));
  for (const e of entries) {
    const mo = (e.mo || e.placedMo).trim().toUpperCase(), mos = e.line === "TR" && mo && !e.voided ? weekPlanMosOf(weeks, e.day) : null;
    if (mos && !mos.has(mo)) e.offWeek = true;
  }
  // the papers the day still misses (one day only): the departments and shifts with no paper (#1003, papersNudge)
  const dayOut = !period && from ? await wholeDayOut(from).catch(() => null) : null;
  const missing: MissingPaper[] = dayOut ? papersOfDayOf(from, expectedPapers(dayOut)).missing : [];
  const grid = dayOut ? paperGridOf(dayOut.result.papers.expected) : [];
  for (const e of [...entries, ...extra]) e.dept = rowDept(e);
  for (const e of entries) if (!e.voided) {
    const check = checkOf.get(e.id), on = check?.placements ?? [];
    e.went = wentOf(check, recordedPieces(e) ?? e.qty ?? 0);
    if (on.length > 1 || (on.length === 1 && on[0].mo !== e.placedMo)) e.placedOn = on.map(({ mo, units }) => ({ mo, units }));
  }
  for (const e of extra) if (!e.voided) e.went = extraWent(e.qty ?? 0);
  const files: Record<number, RecordedFile[]> = Object.fromEntries(kept.map((r) => [r.id, r.files as unknown as RecordedFile[]]));
  // the words each paper's rows were read from (#673), shown in the Log's paper viewer
  const texts: Record<number, string> = Object.fromEntries(kept.filter((r) => r.text?.trim()).map((r) => [r.id, r.text!]));
  return { at: held.at, from, to, days, entries, att, zero, extra, stops, files, texts, counted, reviewed, missing, grid };
}

/** One day's work outside the plans, the voided rows aside. */
export async function extraRowsOf(day: string): Promise<LogEntry[]> {
  const held = await inputsInForce();
  return held ? (await storedRead(held, "log")).extra.filter((e) => !e.voided && e.day === day) : [];
}

/** The live rows of some orders or their BoM up to a day, each with where its pieces went and what it still asks (the
 *  Log's own words, as `logView` reads them): for the tree of a BoM and the rows on no order (#1398). `of` picks them.
 *  Where they went is the run of that day's own, as its figures are (ADR 0143): the newest may have moved them since. */
export async function logRowsOf(to: string, of: (e: LogEntry) => boolean, from = ""): Promise<LogEntry[]> {
  const held = await inputsInForce();
  if (!held) return [];
  const [marks, { all }, run] = await Promise.all([
    prisma.qualityAccepted.findMany({ where: { OR: RIGHT_MARKS.map((m) => ({ mark: { startsWith: m } })) }, select: { mark: true } }), storedRead(held, "log"), engineTracker(to),
  ]);
  const said = new Set(marks.map((m) => m.mark));
  // the n-th entry is the n-th row of the run, voided ones too
  return all.flatMap((e, n) => {
    if (e.voided || e.day > to || e.day < from) return [];
    const check = run?.checks[n], on = check?.placements ?? [];
    const row: LogEntry = { ...e, placedMo: e.mo || (on[0]?.mos[0] ?? ""), placedOn: on.map(({ mo, units }) => ({ mo, units })), planStage: run?.readAs[n]?.stage };
    return of(row) ? [{ ...row, review: openReasons(e, said), went: wentOf(check, recordedPieces(e) ?? e.qty ?? 0) }] : [];
  });
}

/** Every recorded row, production and extra work, as the papers wrote it: no engine run (Records › Machines, #1287). */
export async function recordedRows(): Promise<readonly LogEntry[]> {
  const held = await inputsInForce();
  return held ? storedRead(held, "recorded") : readRecorded();
}

/** The Log's tabs' counts (#1003): its live production + extra work rows over the days shown, the attendance rows and
 *  the machine stops of the day those tabs open (`day`), and the same per paper (what a tab shows with a paper open).
 *  Cheap: counted in the database, no engine run. */
export interface LogTabCount { prod: number; att: number; stops: number }
export async function logTabCounts(from: string, to: string, day: string): Promise<LogTabCount & { byPaper: Record<number, LogTabCount> }> {
  const [a, b, d] = [serialOf(from), serialOf(to), serialOf(day)];
  const zero = (): LogTabCount => ({ prod: 0, att: 0, stops: 0 });
  const out = { ...zero(), byPaper: {} as Record<number, LogTabCount> };
  if (a === null || b === null || d === null) return out;
  const [rows, stops] = await Promise.all([
    prisma.$queryRaw<{ tab: string; rec: number | null; day: number; n: number }[]>`
      SELECT tab, "recordingId" AS rec, floor((cells->>0)::numeric)::int AS day, count(*)::int AS n FROM "TrackRowLive"
      WHERE tab IN ('log', 'extra', 'att') AND jsonb_typeof(cells->0) = 'number'
        AND floor((cells->>0)::numeric)::int BETWEEN ${Math.min(a, d)} AND ${Math.max(b, d)}
      GROUP BY 1, 2, 3`,
    prisma.machineDowntime.groupBy({ by: ["recordingId"], where: downtimeWindowWhere(day, day), _count: { _all: true } }),
  ]);
  const add = (rec: number | null, k: keyof LogTabCount, n: number) => {
    out[k] += n;
    if (rec !== null) (out.byPaper[rec] ??= zero())[k] += n;
  };
  for (const r of rows) {
    if (r.tab === "att") { if (r.day === d) add(r.rec, "att", r.n); }
    else if (r.day >= a && r.day <= b) add(r.rec, "prod", r.n);
  }
  for (const s of stops) add(s.recordingId, "stops", s._count._all);
  return out;
}

/** A recording's review mark on the Log (#931): set (who, now) or taken off; kept in Change history. No figure moves. */
export const markPaperReviewed = (recording: number, on: boolean, by: { id: number | null; name: string | null }): Promise<boolean> =>
  prisma.$transaction((tx) => setReviewed(tx, recording, on, by));

async function setReviewed(tx: Tx, recording: number, on: boolean, by: { id: number | null; name: string | null }): Promise<boolean> {
  const was = await tx.trackRecording.findUnique({ where: { id: recording }, select: { reviewedAt: true, reviewedBy: true } });
  if (!was) return false;
  if (!!was.reviewedAt === on) return true;
  const now = on ? new Date() : null;
  await tx.trackRecording.update({ where: { id: recording }, data: { reviewedAt: now, reviewedBy: on ? by.name : null } });
  await audited(tx, {
    entity: "TrackRecording", id: recording, action: "update", subject: `Paper reviewed (recording ${recording})`, changed: ["reviewed"],
    before: { reviewedAt: was.reviewedAt?.toISOString() ?? null, reviewedBy: was.reviewedBy }, after: { reviewedAt: now?.toISOString() ?? null, reviewedBy: on ? by.name : null },
  }, by);
  return true;
}

/** The photo an answered row is on, marked reviewed when none of its rows asks anything any more (R011). Returns the
 *  recording it marked; null when a question is still open, the row has no photo, or it was reviewed already. */
export async function closePhotoOf(rowId: number, by: { id: number | null; name: string | null }): Promise<number | null> {
  // every origin: the row just answered, by its id
  const row = await prisma.trackRow.findUnique({ where: { id: rowId }, select: { recordingId: true, recording: { select: { reviewedAt: true } } } });
  if (!row?.recordingId || row.recording?.reviewedAt) return null;
  // every origin: the photo's own rows
  const rows = await prisma.trackRow.findMany({ where: { recordingId: row.recordingId, tab: { in: ["log", EXTRA_TAB] } }, select: { cells: true } });
  const days = rows.map((r) => (r.cells as unknown[])[0]).filter((d): d is number => typeof d === "number").map((d) => isoOf(Math.floor(d))).sort();
  if (!days.length) return null;
  const view = await logView(days[0], days.at(-1)!);
  const open = !view || [...view.entries, ...view.extra].some((e) => e.recording === row.recordingId && (e.review?.length ?? 0) > 0);
  return !open && (await markPaperReviewed(row.recordingId, true, by)) ? row.recordingId : null;
}

/** The papers of a day (#673): each recording that holds a live row of the day, with who recorded it and when, the words
 *  its rows were read from, its kept papers and those rows; the day's rows of no recording (typed on Shifts, the sheet's)
 *  under recording null. The Log's own rows (logView): no figure of its own. */
export async function dayPapers(day: string) {
  const v = await logView(day, day);
  if (!v) return null;
  const log = v.entries.filter((e) => !e.voided), att = v.att.filter((a) => !a.voided), extra = v.extra.filter((e) => !e.voided);
  const ids = [...new Set([...log, ...att, ...extra].map((e) => e.recording).filter((x): x is number => x !== null))];
  const recs = new Map((await prisma.trackRecording.findMany({ where: { id: { in: ids } }, select: { id: true, at: true, byName: true, text: true, files: true } })).map((r) => [r.id, r]));
  return [...ids, null].flatMap((id) => {
    const of = <T extends { recording: number | null }>(xs: T[]) => xs.filter((e) => e.recording === id);
    const [l, a, x] = [of(log), of(att), of(extra)];
    if (!l.length && !a.length && !x.length) return [];
    const r = id === null ? null : recs.get(id);
    return [{ recording: id, at: r?.at ?? null, by: r?.byName ?? null, text: r?.text ?? null, files: (r?.files ?? []) as unknown as RecordedFile[], log: l, att: a, extra: x }];
  });
}

/** Where a day's attendance came from (#914): each department shift's live attendance row, keyed `shift|dept` (trimmed,
 *  inner spaces collapsed, any case: as the engine matches them), with its recording and its note (who counted it, a
 *  copy from another day); and those recordings' papers (kept files, words, who recorded them, when). Shifts shows them
 *  beside the engine's count. Reads the rows only, no engine run. */
export interface RecordingPapers { files: RecordedFile[]; text: string | null; by: string | null; at: string }
export const attSourceKey = (shift: string, dept: string) => `${shift.trim().toLowerCase()}|${dept.trim().replace(/\s+/g, " ").toLowerCase()}`;
export async function attSourcesOf(day: string): Promise<{ sources: Record<string, AttSource[]>; papers: Record<number, RecordingPapers> }> {
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: "att", voidedAt: null }, select: LOG_ROW_SELECT, orderBy: { rowNo: "asc" } });
  const sources: Record<string, AttSource[]> = {};
  for (const e of attEntries(rows as unknown as LogSourceRow[])) {
    if (e.day === day) (sources[attSourceKey(e.shift, e.dept)] ??= []).push({ recording: e.recording, note: e.note === TYPED_NOTE ? "" : e.note, present: e.present, absent: e.absent, overtime: e.overtime });
  }
  return { sources, papers: await recordingPapersOf(Object.values(sources).flat().map((s) => s.recording)) };
}

/** What the page's paper panel opens for these recordings: their kept files, words, who and when. */
export async function recordingPapersOf(recordings: readonly (number | null)[]): Promise<Record<number, RecordingPapers>> {
  const ids = [...new Set(recordings.filter((x): x is number => x !== null))];
  const kept = ids.length ? await prisma.trackRecording.findMany({ where: { id: { in: ids } }, select: { id: true, files: true, text: true, byName: true, at: true } }) : [];
  return Object.fromEntries(kept.map((r) => [r.id, { files: r.files as unknown as RecordedFile[], text: r.text?.trim() ? r.text : null, by: r.byName, at: r.at.toISOString() }]));
}

/** Log › Attendance (#977, ADR 0120): the day's attendance rows as recorded, one per paper's row (voided ones kept,
 *  struck through), Day before Night, then by department. No engine run. */
export async function attRowsOfDay(day: string): Promise<AttEntry[]> {
  const rd = serialOf(day);
  if (rd === null) return [];
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: LOG_ROW_SELECT, orderBy: { rowNo: "asc" } });
  const order = (s: string) => (s.toLowerCase() === "night" ? 1 : 0);
  return attEntries(rows as unknown as LogSourceRow[]).filter((e) => e.day === day)
    .sort((a, b) => order(a.shift) - order(b.shift) || a.dept.localeCompare(b.dept) || a.id - b.id);
}

/** Machine output (#454; its screen left the Log 16-12, #910, the report source `machineOutput` reads it): the counted production rows of a period (not voided, a number, dated), summed on the screen
 *  by machine and part (lib/tracking/machineOutput.ts), and the days that hold one (the date filter's dots). */
export async function machineOutputView(from: string | null, to: string | null): Promise<{ entries: LogEntry[]; days: string[] } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const [rows, extraRows] = await Promise.all([
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: "log", voidedAt: null }, select: LOG_ROW_SELECT }),
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: EXTRA_TAB, voidedAt: null }, select: LOG_ROW_SELECT }),
  ]);
  // no engine run: the machine, the part and the Parts # are the paper's own cells, not where the engine placed them;
  // extra work (ADR 0090) is the machine's work too, each its own part line marked with its kind
  const all = [...logEntries(rows as unknown as LogSourceRow[], []), ...extraEntries(extraRows as unknown as LogSourceRow[])].filter(isOutputRow);
  return {
    entries: all.filter((e) => (!from || e.day >= from) && (!to || e.day <= to)),
    days: [...new Set(all.map((e) => e.day))].sort(), // isOutputRow keeps real days only
  };
}

/** The extra-work rows already recorded (live) on the rows' days, or twice among them: flagged as Confirm flags them. */
export async function extraRowFlags(extra: readonly ExtraDraft[]): Promise<(string[] | null)[]> {
  return extra.length ? extraFlags(await extraRecorded(extra), extra.map((r) => extraCells(r, ""))) : [];
}
/** The live extra-work lines of these rows' days. */
export async function extraRecorded(extra: readonly ExtraDraft[]): Promise<Cell[][]> {
  const days = [...new Set(extra.map((r) => extraCells(r, "")[0]).filter((c): c is number => typeof c === "number"))];
  const held = days.length ? await prisma.trackRow.findMany({ where: { ...COUNTED, tab: EXTRA_TAB, voidedAt: null }, select: { cells: true } }) : [];
  return held.map((r) => r.cells as Cell[]).filter((c) => days.includes(Math.floor(Number(c[0]))));
}
/** Whether one of these files is the paper of a recording that still counts. */
export const paperRecorded = async (hashes: readonly string[]): Promise<boolean> => hashes.length > 0 && (await recordedPapers(prisma, hashes)).size > 0;

/** Extra work (ADR 0090) of a period (days as YYYY-MM-DD, both ends kept), voided rows left out. */
export async function extraWorkOf(from: string, to: string): Promise<LogEntry[]> {
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: EXTRA_TAB, voidedAt: null }, select: LOG_ROW_SELECT });
  return extraEntries(rows as unknown as LogSourceRow[]).filter((e) => e.day >= from && e.day <= to);
}

/** The live extra work (ADR 0090) that names one of `mos` (normalised): shown on the orders' Trace, counted in no
 *  figure (#1156). */
export async function extraWorkOfMos(mos: ReadonlySet<string>): Promise<LogEntry[]> {
  if (!mos.size) return [];
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: EXTRA_TAB, voidedAt: null }, select: LOG_ROW_SELECT });
  return extraEntries(rows as unknown as LogSourceRow[]).filter((e) => mos.has(normMo(e.mo)));
}

/** The MTR page (#456): the stored MTR rows of a period, the gone ones too (marked, never counted), and the hourly
 *  sync's last runs. */
export async function mtrPageView(from: string | null, to: string | null): Promise<{ rows: MtrEntry[]; days: string[]; readAt: string | null; runs: MtrRunView[] }> {
  const held = await inputsInForce();
  const [all, meta, runs] = await Promise.all([
    held ? storedRead(held, "mtr") : readMtr(),
    prisma.trackMeta.findFirst({ select: { mtrReadAt: true } }),
    prisma.mtrSyncRun.findMany({ orderBy: { at: "desc" }, take: 20, select: { id: true, at: true, source: true, by: true, result: true, read: true, added: true, changed: true, gone: true, revived: true, missing: true, badQty: true, datesSkipped: true, tookMs: true, message: true } }),
  ]);
  return {
    rows: mtrInPeriod(all, from, to),
    days: [...new Set(all.map((e) => e.day).filter(Boolean))].sort(),
    readAt: meta?.mtrReadAt?.toISOString() ?? null,
    runs: runs.map((r) => ({ ...r, at: r.at.toISOString() })),
  };
}

/** The MTR views beside the rows (brief phase 6): the engine's allocation of the supply, its disjoint balance at the
 *  cutoff (the screens' to-date run), the Ready / Done split over every stored row, and the TR MOs whose delivered units
 *  would change if only Done rows counted (a what-if run: information, the counting rule is unchanged). Null when there
 *  are no inputs. */
export async function mtrReconcileView(): Promise<{ cutoff: string; alloc: MtrAllocRow[]; balance: MtrBalance; status: MtrStatusSplit; doneOnly: DoneOnlyDiff[] } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  const run = toDateRun(held), out = await run.out, d = mtrDetailsOf(out);
  if (!d || typeof run.inp.rd !== "number") return null;
  const entries = await storedRead(held, "mtr");
  const done = run.inp.mtr.filter((r) => /^done$/i.test(String(r[MTR_COLS.status] ?? "").trim()));
  const doneOut = await whatIfRun(held, `mtr-done-only|${run.inp.rd}`, () => ({ ...run.inp, mtr: done }));
  const deliveredOf = (o: TrackOutput) => new Map(o.result.orders.filter((x) => x.tab === "TX" && x.mo).map((x) => [x.mo, Number(x.deliveredToDate) || 0] as const));
  return {
    cutoff: isoOf(run.inp.rd), alloc: mtrAllocationOf(d), balance: mtrBalanceOf(d, entries, isoOf(run.inp.rd)), status: mtrStatusSplit(entries),
    doneOnly: doneOnlyDiffs(deliveredOf(out), deliveredOf(doneOut)),
  };
}

/** One run of the hourly MTR sync, as the MTR page lists it. */
export interface MtrRunView {
  id: number; at: string; source: string; by: string | null; result: string; read: number | null; added: number | null; changed: number | null;
  gone: number | null; revived: number | null; missing: number | null; badQty: number | null; datesSkipped: number | null; tookMs: number; message: string | null;
}

/** A change to recorded production rows: fix one row, void rows (one or a whole recording), or put voided rows back.
 *  `anyway`: the flagged rows the person ticked to count again (one tick per row, as Confirm of Record papers).
 *  `was`: the row as the page held it, so a change made meanwhile is not put back (#1291). */
export type LogChange = { kind: "fix"; id: number; fix: LogFix; was?: LogFix; anyway?: number[] } | { kind: "void"; ids: number[]; reason: string } | { kind: "restore"; ids: number[]; anyway?: number[] }
  /** Several production rows fixed together (#931): the Log's rows picked and edited as one, or an undo of a fix. */
  | { kind: "fixes"; fixes: { id: number; fix: LogFix; was?: LogFix }[]; anyway?: number[] }
  /** A paper's own attendance row's figures and note (ADR 0120, #977). */
  | { kind: "att"; id: number; fix: AttFix; was?: AttFix; anyway?: number[] }
  /** What kind of work extra work rows were (#1327): its item, quantity and day stay; `was` = each row's
   *  kind as its page held it (#1291). */
  | { kind: "extra"; ids: number[]; to: ExtraKind; was?: { id: number; kind: string }[]; anyway?: number[] };
/** A change's fixes by row id: one fix, several, or none (a void, a put-back). */
const fixesOf = (c: LogChange): Map<number, LogFix> => new Map(c.kind === "fix" ? [[c.id, c.fix]] : c.kind === "fixes" ? c.fixes.map((f) => [f.id, f.fix]) : []);
/** The rows of a change as its page held them. */
const heldOf = (c: LogChange): Map<number, LogFix> => new Map((c.kind === "fix" ? [c] : c.kind === "fixes" ? c.fixes : []).flatMap((f) => (f.was ? [[f.id, f.was] as const] : [])));
/** A row of a change that meets what is recorded (already recorded, a possible re-read, its paper recorded again). */
export type LogFlag = { id: number; what: string; why: string[] };

/** The Log rows a change touches, with their place in the engine's Log (rowNo order) and the cells each would hold. */
type PlannedRow = { id: number; tab: RecordedTab; at: number; before: Cell[]; after: Cell[] };
/** The tabs a void / put-back takes (an MTR row too, #1135: an older batch's supply the SOI would count on a newer MO). */
type RecordedTab = "log" | "att" | "mtr" | typeof EXTRA_TAB;
/** Why a change is not made; `moved`: its row changed since the page was read, so the page is read again. */
type LogRefusal = { error: string; moved?: boolean };
type LogPlan = { rows: PlannedRow[]; flags: LogFlag[] };
async function logChangePlan(change: LogChange, may: ReadonlySet<ProductLine>): Promise<LogPlan | LogRefusal> {
  if (change.kind === "att") return attChangePlan(change, may);
  const fixes = fixesOf(change), pageHeld = heldOf(change), fixing = change.kind === "fix" || change.kind === "fixes";
  const ids = fixing ? [...fixes.keys()] : change.ids;
  if (!ids.length || ids.length > 500) return { error: "Pick the rows to change." };
  // the inputs a fix is checked against, and the plans that say a row's line (only when the person lacks a line)
  const partial = PRODUCT_LINES.some((l) => !may.has(l));
  const held = fixing || partial ? await inputsInForce() : null;
  // a fix is a production row's; a void or a put-back may also take attendance rows (the day's summary), extra work and
  // MTR rows (#1135)
  const tabs: RecordedTab[] = fixing ? ["log"] : change.kind === "extra" ? [EXTRA_TAB] : ["log", "att", EXTRA_TAB, "mtr"];
  // the engine's rows (COUNTED), so a row's place here is its place in the engine's Log
  const order = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: { in: tabs } }, select: { id: true, tab: true, cells: true, voidedAt: true, recordingId: true }, orderBy: { rowNo: "asc" } });
  const place = new Map<number, { tab: RecordedTab; at: number; r: (typeof order)[number] }>();
  const seen: Record<string, number> = {};
  for (const r of order) { const n = seen[r.tab] ?? 0; seen[r.tab] = n + 1; place.set(r.id, { tab: r.tab as RecordedTab, at: n, r }); }
  const rows: PlannedRow[] = [], flags: LogFlag[] = [];
  let rules: { vocab: ReturnType<typeof intakeVocab>; now: ReturnType<typeof factoryNow> } | undefined; // a fix's lists, read once
  for (const id of ids) {
    const p = place.get(id);
    if (!p) return { error: "A row is no longer in Records: refresh the page." };
    const { r, tab, at } = p, cells = r.cells as Cell[], voided = r.voidedAt !== null;
    if (fixing) {
      const fix = fixes.get(id)!;
      if (voided) return { error: "Put the row back before fixing it." };
      const was = pageHeld.get(id), moved = was ? movedSince(logFixOf(cells), was) : null;
      if (moved) return { error: moved, moved: true };
      // the rules a row of Record papers meets (REC-4): the lists, a machine on Cutting, a whole quantity above 0…
      if (!rules) {
        if (!held) return { error: "The report has no inputs yet." };
        rules = { vocab: intakeVocab(held.inp), now: factoryNow(new Date()) };
      }
      const { block } = logIssues(fixDraft(cells, fix), rules.vocab, rules.now);
      if (block.length) return { error: `${ids.length > 1 ? logRowWords(cells) : "The row"}: ${block.join(", ")}.` };
      const after = fixedLogCells(cells, fix, serialOf(fix.day)!);
      // a row the fix leaves as it is stays out: no write, no Fixed mark, no empty history entry
      if (JSON.stringify(after) === JSON.stringify(cells)) continue;
      // and the same line on another live row (the rows fixed with it as they will be): flagged as Confirm flags it,
      // saved with its own tick
      const others = [...order.filter((o) => o.tab === "log" && !o.voidedAt && !fixes.has(o.id)).map((o) => o.cells as Cell[]), ...rows.map((r) => r.after)];
      rows.push({ id, tab, at, before: cells, after });
      const f = paperFlags({ log: others, att: [] }, [after], []).log[0];
      if (f) flags.push({ id, what: logRowWords(after), why: f.why });
    } else if (change.kind === "extra") {
      if (voided) return { error: "Put the row back before changing its kind." };
      const was = change.was?.find((r) => r.id === id)?.kind, now = extraKindOf(cells);
      if (was !== undefined && was !== now) return { error: `This row changed after the page was read: its kind is ${now} now. Close this and change the row as it stands now.`, moved: true };
      const after = withKind(cells, change.to);
      if (JSON.stringify(after) !== JSON.stringify(cells)) rows.push({ id, tab, at, before: cells, after });
    } else if (change.kind === "void") {
      if (!voided) rows.push({ id, tab, at, before: cells, after: voidedCells(cells) });
    } else if (voided) rows.push({ id, tab, at, before: voidedCells(cells), after: cells });
  }
  if ((fixing || change.kind === "extra") && !rows.length) return { error: "Nothing to change: the rows already read so." };
  const off = partial ? rowsOffLines(rows, may, held ? moLines(held.inp) : new Map()) : null;
  if (off) return { error: off };
  if (change.kind === "restore") flags.push(...(await restoreFlags(rows, order)));
  return { rows, flags };
}

/** An attendance row's fix (ADR 0120): a live row of the Log's attendance, its figures checked as a paper's. */
async function attChangePlan(change: Extract<LogChange, { kind: "att" }>, may: ReadonlySet<ProductLine>): Promise<LogPlan | LogRefusal> {
  const issue = attFixIssue(change.fix);
  if (issue) return { error: `The attendance: ${issue}.` };
  const [order, machines] = await Promise.all([prisma.trackRow.findMany({ where: { ...COUNTED, tab: "att" }, select: { id: true, voidedAt: true, cells: true }, orderBy: { rowNo: "asc" } }), machineNames(prisma)]);
  const at = order.findIndex((r) => r.id === change.id), r = order[at];
  if (!r) return { error: "That attendance row is no longer in Records: refresh the page." };
  if (r.voidedAt) return { error: "Put the row back before fixing it." };
  const before = r.cells as Cell[], after = attFixedCells(before, change.fix), moved = change.was ? movedSince(attFixOf(before), change.was) : null;
  if (moved) return { error: moved, moved: true };
  if (JSON.stringify(after) === JSON.stringify(before)) return { error: "Nothing to change: the row already reads so." };
  const rows: PlannedRow[] = [{ id: r.id, tab: "att", at, before, after }];
  // the same line check as a void of the row (its department's line)
  const off = PRODUCT_LINES.some((l) => !may.has(l)) ? rowsOffLines(rows, may, new Map()) : null;
  if (off) return { error: off };
  // the fix asks only when it makes the row look like one it did not look like before (ADR 0133)
  const others = order.filter((o) => o.id !== r.id && !o.voidedAt).map((o) => o.cells as Cell[]);
  const why = [...new Set(others.flatMap((o) => (attRepeat(before, o, machines) ? [] : attRepeat(after, o, machines) ?? [])))];
  return { rows, flags: why.length ? [{ id: r.id, what: rowSubject("att", after), why }] : [] };
}

/** A counted attendance row's cells, by its id. */
export async function attRowCells(id: number): Promise<Cell[] | null> {
  const r = await prisma.trackRow.findFirst({ where: { ...COUNTED, id, tab: "att" }, select: { cells: true } });
  return r ? (r.cells as Cell[]) : null;
}

/** The refusal of rows on a line the person may not fix (#635): a row whose lines are known (its cells before and, fixed,
 *  after; a voided side is blank and says nothing) and none of them theirs. */
function rowsOffLines(rows: readonly PlannedRow[], may: ReadonlySet<ProductLine>, mos: ReadonlyMap<string, ProductLine>): string | null {
  const off = rows.flatMap((r) => {
    const sides = [r.before, r.after].filter((c) => !isBlankRow(c));
    return sides.some((c) => offLine(rowLines(r.tab, c, mos), may)) ? [`Row ${r.id} (${rowSubject(r.tab, sides[0])})`] : [];
  });
  return off.length ? `${off.join(", ")}: ${OFF_LINE}. Leave ${off.length === 1 ? "it" : "them"} out, or ask the owner.` : null;
}

/** A put-back meets what was recorded while its rows were voided (REC-3): each production or attendance row is checked as
 *  a Confirm of Record papers checks it, against the live rows (the same line, a possible re-read; the attendance rule,
 *  ADR 0133) and, by its recording's papers, against the papers recorded since by another recording. An attendance row
 *  also meets the rows put back with it, and another row of its own paper for the shift. */
async function restoreFlags(rows: readonly PlannedRow[], order: readonly { id: number; tab: string; cells: unknown; voidedAt: Date | null; recordingId: number | null }[]): Promise<LogFlag[]> {
  const back = rows.filter((r) => r.tab === "log" || r.tab === "att");
  if (!back.length) return [];
  const recOf = new Map(order.map((r) => [r.id, r.recordingId]));
  const recs = [...new Set(back.map((r) => recOf.get(r.id)).filter((x): x is number => typeof x === "number"))];
  const papers = recs.length ? await prisma.importFile.findMany({ where: { kind: "report", recordingId: { in: recs } }, select: { recordingId: true, sha256: true } }) : [];
  const again = await recordedPapers(prisma, papers.map((f) => f.sha256), recs);
  const recAgain = new Set(papers.filter((f) => again.has(f.sha256)).map((f) => f.recordingId));
  // the live rows of the days put back (a line's identity holds its day)
  const days = new Set(daysOf(back.map((r) => ({ cells: r.after }))));
  const held = { log: order.filter((r) => r.tab === "log" && !r.voidedAt && days.has(Math.floor((r.cells as Cell[])[LOG_COLS.date] as number))).map((r) => r.cells as Cell[]), att: [] };
  const atts = back.filter((r) => r.tab === "att"), machines = atts.length ? await machineNames(prisma) : [];
  const beside = order.filter((r) => r.tab === "att" && !r.voidedAt).map((r) => ({ id: r.id, cells: r.cells as Cell[] }));
  const attFlags = atts.flatMap((r, i) => {
    const rec = recOf.get(r.id) ?? null, key = attKeyOf(r.after);
    const why = [...beside, ...atts.slice(0, i).map((x) => ({ id: x.id, cells: x.after }))].filter((o) => attKeyOf(o.cells) === key)
      .flatMap((o) => attRepeat(r.after, o.cells, machines) ?? ((recOf.get(o.id) ?? null) === rec ? "its paper has another row for this shift" : []));
    if (recAgain.has(rec)) why.push(PAPER_AGAIN);
    return why.length ? [{ id: r.id, what: rowSubject("att", r.after), why: [...new Set(why)] }] : [];
  });
  // row by row: production rows put back together were recorded together (checked then), not flagged against each other
  return [...attFlags, ...back.filter((r) => r.tab === "log").flatMap((r) => {
    const f = paperFlags(held, [r.after], [], { log: [recAgain.has(recOf.get(r.id) ?? null)], att: [] }).log[0];
    return f ? [{ id: r.id, what: logRowWords(r.after), why: f.why }] : [];
  })];
}

/** What a change to the inputs would move before it is saved (a Parts Map line, #386): the MOs whose figures differ
 *  between the screens' to-date run and the same run on `change`'s inputs, kept by `key` (what the change is). Nothing
 *  is written. `at` = the inputs it was reviewed on, which a save sends back. Null when no inputs were taken yet. */
export async function reviewInputsChange(key: string, change: (inp: TrackInputs) => Partial<TrackInputs>, added = 0): Promise<{ at: number; moved: MovedMo[]; stages: MovedStage[]; checks: LogCheck[]; programs: ReturnType<typeof programsMoved> } | null> {
  const held = await inputsInForce();
  if (!held) return null;
  // rows of a day newer than the pages stand on: both runs stand on that day, or the rows would move nothing (#1433)
  const run = toDateRun(held), next = { ...run.inp, ...change(run.inp) }, days = added ? next.log.slice(-added).flatMap((r) => (typeof r[LOG_COLS.date] === "number" ? [r[LOG_COLS.date] as number] : [])) : [];
  const rd = Math.max(typeof run.inp.rd === "number" ? run.inp.rd : 0, ...days.map(Math.floor)), newer = rd > 0 && rd !== run.inp.rd;
  const before = newer ? await whatIfRun(held, `day|${rd}`, () => ({ ...run.inp, rd })) : await run.out;
  const after = await whatIfRun(held, key, () => (newer ? { ...next, rd } : next));
  // `added`: the change's last rows are new Log rows; their checks are the engine's own verdict on each (placed or why not)
  const parts = orderPartsOf(after), codes = new Map(parts.map((b) => [b.mo, b.bom || b.fgBom]));
  return { at: held.at, moved: movedMos(before, after).map((m) => { const bom = codes.get(m.mo); return bom ? { ...m, bom } : m; }), stages: movedStages(orderPartsOf(before), parts), checks: added ? after.result.logChecks.slice(-added) : [],
    programs: programsMoved(cutProjectsOf(cutProgramsOf(before), orderPartsOf(before)), cutProjectsOf(cutProgramsOf(after), parts)) };
}

/** What a change would do, before it is saved: the MOs whose figures move, from -> to (the engine run with and
 *  without it, on the newest day, whole day). Nothing is written. `at` = the inputs it was reviewed on. */
export async function reviewLogChange(change: LogChange, may: ReadonlySet<ProductLine>): Promise<{ at: number; rows: number; moved: MovedMo[]; flags: LogFlag[]; /** a row's paper was reviewed: the change needs its reason */ reviewed?: boolean; lines?: { id: number; before: string; after: string }[] } | LogRefusal | null> {
  const plan = await logChangePlan(change, may);
  if ("error" in plan) return plan;
  if (!plan.rows.length) { const held = await inputsInForce(); return held && { at: held.at, rows: 0, moved: [], flags: [] }; }
  const r = await reviewInputsChange(`log|${JSON.stringify(plan.rows.map((x) => [x.tab, x.at, x.after]))}`, (inp) => {
    const grids = { log: [...inp.log], att: [...inp.att], mtr: [...inp.mtr] };
    // extra work is no engine input: its void moves no figure
    for (const x of plan.rows) if (x.tab !== EXTRA_TAB) grids[x.tab][x.at] = x.after;
    return grids;
  });
  return r && { ...r, rows: plan.rows.length, flags: plan.flags, reviewed: await onReviewedPaper(plan.rows), lines: plan.rows.map((x) => ({ id: x.id, before: rowWords(x.tab, x.before), after: rowWords(x.tab, x.after) })) };
}

/** Whether a row of the change is a reviewed paper's (its day marked reviewed, #1003): it changes only with its reason. */
const onReviewedPaper = async (rows: readonly PlannedRow[]): Promise<boolean> =>
  // every origin: the rows being changed, by their ids
  (await prisma.trackRow.findFirst({ where: { id: { in: rows.map((r) => r.id) }, recording: { reviewedAt: { not: null } } }, select: { id: true } })) !== null;

/** A changed quantity on a reviewed photo takes the review mark off, so the row asks again (R011, R012). */
async function asksAgain(tx: Tx, rows: readonly number[], by: { id: number | null; name: string | null }): Promise<void> {
  if (!rows.length) return;
  // every origin: the rows just changed, by their ids
  const held = await tx.trackRow.findMany({ where: { id: { in: [...rows] }, recordingId: { not: null } }, select: { recordingId: true }, distinct: ["recordingId"] });
  for (const h of held) await setReviewed(tx, h.recordingId!, false, by);
}

/** A recorded row in words, as a review lists it (a voided row's blank cells: "voided"). */
const rowWords = (tab: RecordedTab, cells: readonly Cell[]): string => (isBlankRow(cells) ? "voided" : tab === "log" ? logRowWords(cells) : tab === EXTRA_TAB ? extraWords(cells) : rowSubject(tab, cells));

/** A counted production row's cells, by its id (voided or not: a fix is refused on a voided one by its review). */
export async function logRowCells(id: number): Promise<Cell[] | null> {
  const r = await prisma.trackRow.findFirst({ where: { ...COUNTED, id, tab: "log" }, select: { cells: true } });
  return r ? (r.cells as Cell[]) : null;
}

/** The stamp of the inputs in force (a review's `at`): moved by every write into them. Null before the first. */
export async function inputsStamp(): Promise<number | null> {
  const m = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  return m?.importedAt.getTime() ?? null;
}

/** Saves a reviewed change: refused when the inputs moved since the review (`at`). Never deletes: a fix keeps the old
 *  cells in Change history, a void marks the row (who, when, why) and the engine reads a blank row in its place. */
export async function saveLogChange(change: LogChange, at: number, by: { id: number | null; name: string | null }, reason: string, may: ReadonlySet<ProductLine>): Promise<{ rows: number } | { stale: true } | LogRefusal> {
  const plan = await logChangePlan(change, may);
  if ("error" in plan) return plan;
  if (!plan.rows.length) return { rows: 0 };
  // a flagged row is saved only with its own tick (the inputs cannot have moved since: the stale check below)
  const ticked = new Set(change.kind === "void" ? [] : change.anyway);
  const untick = plan.flags.filter((f) => !ticked.has(f.id));
  const why = reason.trim().slice(0, 300) || null;
  // the tick and the reason a change still needs, asked in one answer
  const needs = [
    ...(untick.length ? [`${untick.map((f) => `${f.what}: ${f.why.join(", ")}`).join("; ")}. Tick each row you mean to count again.`] : []),
    ...(!why && (await onReviewedPaper(plan.rows)) ? ["Its paper was reviewed: say why it changes (kept in Change history)."] : []),
  ];
  if (needs.length) return { error: needs.join(" ") };
  const stale = await oneWriter(() => prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (meta?.importedAt.getTime() !== at) return true;
    const now = await stampOf(tx);
    if (change.kind === "fix" || change.kind === "fixes" || change.kind === "att" || change.kind === "extra") {
      for (const r of plan.rows) await tx.trackRow.update({ where: { id: r.id }, data: { cells: r.after, changedAt: now } });
      await audited(tx, plan.rows.map((r) => ({ entity: "TrackRow" as const, id: r.id, action: "update" as const, subject: rowSubject(r.tab, r.after), changed: r.tab === EXTRA_TAB ? ["kind"] : r.tab === "att" ? attFixedFields(r.before, r.after) : fixedFields(r.before, r.after), before: { cells: r.before }, after: { cells: r.after }, reason: why, line: auditLineOf(r.tab, r.after) })), by);
      await asksAgain(tx, plan.rows.filter((r) => r.tab === "log" && r.before[LOG_COLS.qty] !== r.after[LOG_COLS.qty]).map((r) => r.id), by);
    } else {
      // a void keeps the row's own cells (struck through, left out of the figures); a put-back clears the mark
      const voiding = change.kind === "void", own = (r: PlannedRow) => (voiding ? r.before : r.after);
      await tx.trackRow.updateMany({ where: { id: { in: plan.rows.map((r) => r.id) } }, data: voiding ? { voidedAt: now, voidedBy: by.name, voidReason: why } : { voidedAt: null, voidedBy: null, voidReason: null } });
      await audited(tx, plan.rows.map((r) => ({
        entity: "TrackRow", id: r.id, action: "update", subject: rowSubject(r.tab, own(r)), changed: [voiding ? "voided" : "restored"],
        before: voiding ? { cells: own(r) } : { cells: own(r), voided: true },
        after: voiding ? { cells: own(r), voided: true } : { cells: own(r) },
        reason: why, line: auditLineOf(r.tab, own(r)),
      })), by);
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now } });
    return false;
  }, WRITE_TX));
  if (stale) return { stale: true };
  inputsChanged();
  return { rows: plan.rows.length };
}
