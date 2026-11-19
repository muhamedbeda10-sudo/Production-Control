import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdmin, requireOwner, requirePerm } from "@/lib/server/auth";
import { ChainRefused, checkOutputChain, lockOrder, orderHoldError, orderLockKey, recheckChainLocked } from "@/lib/server/outputGuard";
import { deptPermKey, linePermKey, shiftPermKey } from "@/lib/domain/permissions";
import { MANUAL_BOM, MANUAL_ITEM, manualMo } from "@/lib/domain/manualJob";
import type { RosterDept } from "@/lib/domain/shifts";
import { userMessage } from "@/lib/server/errors";

// Rows of the Close-out log, the physical stock, the shift roster, the standard
// times and the accounts' access exactly as they stand — what the assistant's
// change card compares before a change runs, and what its undo writes back,
// every column and a close-out row's notes included. The screens' own actions
// stamp things as they go (the moment a row was closed, who recorded it),
// and some leave no way back at all
// (a stage's capacity cannot be unset, an account's assistant not taken
// away), so the opposite action would not put a row back as it was; this does.
//
// Not a server action: no page can call it. Only the assistant's undo
// reaches it — an internal tool whose rows the app itself read when the
// change ran, stored on the change's record, and run only while the rows
// still read as the change left them. It checks the permission each table's
// own screen checks, for the person the undo runs as.

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const date = (s: string | null) => (s === null ? null : new Date(s));

/** A row as a snapshot keeps it: every column (a column added later comes
 *  along by itself), the first-recorded time as text, and not the moment it
 *  was last touched — the database stamps that on every write. */
function snapshotOf<T extends { createdAt: Date; updatedAt: Date }>(r: T): Omit<T, "createdAt" | "updatedAt"> & { createdAt: string } {
  const { createdAt, updatedAt, ...rest } = r;
  void updatedAt;
  return { ...rest, createdAt: createdAt.toISOString() };
}

export type RestoreResult = { ok: true } | { ok: false; error: string };

// ------------------------------------------------------------------ Close-out

export interface CloseoutNoteSnapshot {
  id: number;
  text: string;
  recordedBy: string | null;
  at: string;
  /** The log's own trail — absent on a snapshot taken before there was one. */
  auto?: boolean;
}

export interface CloseoutRowSnapshot {
  id: number;
  line: string;
  date: string;
  soi: string | null;
  fgCode: string;
  product: string;
  closeoutMo: string;
  qty: number;
  status: string;
  doneAt: string | null;
  recordedBy: string | null;
  source: string;
  ledgerId: number | null;
  fgGuessed: boolean;
  /** The order and item a Done row kept after its closing was deleted, and
   *  the rows it was split from or made beside — absent on an older snapshot. */
  orderMo?: string | null;
  orderItem?: string | null;
  splitFromId?: number | null;
  skidOfId?: number | null;
  createdAt: string;
  notes: CloseoutNoteSnapshot[];
}

/** The rows of these ids, in id order, with their notes — the ones gone are
 *  simply not there. */
export async function readCloseoutRows(ids: readonly number[]): Promise<CloseoutRowSnapshot[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.closeoutEntry.findMany({ where: { id: { in: [...ids] } }, orderBy: { id: "asc" }, include: { notes: { orderBy: { id: "asc" } } } });
  return rows.map((r) => ({
    id: r.id, line: r.line, date: r.date.toISOString(), soi: r.soi, fgCode: r.fgCode, product: r.product, closeoutMo: r.closeoutMo, qty: r.qty,
    status: r.status, doneAt: iso(r.doneAt), recordedBy: r.recordedBy, source: r.source, ledgerId: r.ledgerId, fgGuessed: r.fgGuessed,
    orderMo: r.orderMo, orderItem: r.orderItem, splitFromId: r.splitFromId, skidOfId: r.skidOfId,
    createdAt: r.createdAt.toISOString(),
    notes: r.notes.map((n) => ({ id: n.id, text: n.text, recordedBy: n.recordedBy, at: n.at.toISOString(), auto: n.auto })),
  }));
}

/** Put Close-out rows back exactly as snapshotted — a row deleted since comes back
 *  under its own id, with its notes; a row's notes become the snapshot's. */
export async function restoreCloseoutRows(rows: readonly CloseoutRowSnapshot[]): Promise<RestoreResult> {
  for (const line of new Set(rows.map((r) => r.line))) {
    const guard = await requirePerm(linePermKey(line, "closeout"));
    if (guard.error) return { ok: false, error: guard.error };
  }
  try {
    await prisma.$transaction(async (tx) => {
      for (const r of rows) {
        const data = {
          line: r.line, date: date(r.date)!, soi: r.soi, fgCode: r.fgCode, product: r.product, closeoutMo: r.closeoutMo, qty: r.qty, status: r.status,
          doneAt: date(r.doneAt), recordedBy: r.recordedBy, source: r.source, ledgerId: r.ledgerId, fgGuessed: r.fgGuessed,
          orderMo: r.orderMo ?? null, orderItem: r.orderItem ?? null, splitFromId: r.splitFromId ?? null, skidOfId: r.skidOfId ?? null,
        };
        await tx.closeoutEntry.upsert({ where: { id: r.id }, create: { id: r.id, ...data, createdAt: date(r.createdAt)! }, update: data });
        await tx.closeoutNote.deleteMany({ where: { entryId: r.id, id: { notIn: r.notes.map((n) => n.id) } } });
        for (const n of r.notes) {
          await tx.closeoutNote.upsert({
            where: { id: n.id },
            create: { id: n.id, entryId: r.id, text: n.text, recordedBy: n.recordedBy, at: date(n.at)!, auto: n.auto ?? false },
            update: { entryId: r.id, text: n.text, recordedBy: n.recordedBy, at: date(n.at)!, auto: n.auto ?? false },
          });
        }
      }
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the rows back") };
  }
  revalidatePath("/closeout");
  revalidatePath("/tracker");
  return { ok: true };
}

// --------------------------------------------------------------- PHYSICAL

export interface PhysicalRowSnapshot {
  id: number;
  code: string;
  name: string;
  uom: string;
  physical: number;
  system: number;
  sortOrder: number;
  note: string | null;
  updatedBy: string | null;
  createdAt: string;
}

export async function readPhysicalRows(ids: readonly number[]): Promise<PhysicalRowSnapshot[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.physicalStock.findMany({ where: { id: { in: [...ids] } }, orderBy: { id: "asc" } });
  return rows.map(snapshotOf);
}

/** Put physical-stock items back exactly as snapshotted — an item deleted
 *  since comes back under its own id. */
export async function restorePhysicalRows(rows: readonly PhysicalRowSnapshot[]): Promise<RestoreResult> {
  const guard = await requirePerm("stock.edit");
  if (guard.error) return { ok: false, error: guard.error };
  try {
    await prisma.$transaction(async (tx) => {
      for (const { id, createdAt, ...data } of rows) {
        await tx.physicalStock.upsert({ where: { id }, create: { id, ...data, createdAt: date(createdAt)! }, update: data });
      }
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the items back") };
  }
  revalidatePath("/physical");
  return { ok: true };
}

// ------------------------------------------------------------------ SHIFTS

/** One worker's recorded day, as the roster keeps it. */
export interface ShiftRowSnapshot {
  dept: string;
  workerId: number;
  present: boolean;
  shift: string;
  overtimeH: number;
  machineId: number | null;
  /** The work centre (absent in snapshots taken before centres were recorded). */
  center?: string | null;
  note: string | null;
  recordedBy: string | null;
}

/** A department's man-hours for the day, as the calibration reads them. */
export interface DayHoursSnapshot {
  dept: string;
  hours: number;
  people: number | null;
  hoursEach: number | null;
  source: string;
  recordedBy: string | null;
}

/** Some departments' day on the roster: every worker's row and the summed
 *  man-hours — the row the calibration and the capacity check read. */
export interface ShiftState {
  rows: ShiftRowSnapshot[];
  dayHours: DayHoursSnapshot[];
}

const shiftDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export async function readShiftState(dateISO: string, depts: readonly string[]): Promise<ShiftState> {
  const date = shiftDay(dateISO);
  const [rows, hours] = await Promise.all([
    prisma.shiftEntry.findMany({ where: { date, dept: { in: [...depts] } }, orderBy: [{ dept: "asc" }, { workerId: "asc" }] }),
    prisma.deptDayHours.findMany({ where: { date, dept: { in: [...depts] } }, orderBy: { dept: "asc" } }),
  ]);
  return {
    rows: rows.map((r) => ({ dept: r.dept, workerId: r.workerId, present: r.present, shift: r.shift, overtimeH: r.overtimeH, machineId: r.machineId, center: r.center, note: r.note, recordedBy: r.recordedBy })),
    dayHours: hours.map((h) => ({ dept: h.dept, hours: h.hours, people: h.people, hoursEach: h.hoursEach, source: h.source, recordedBy: h.recordedBy })),
  };
}

/** Put these departments' day back exactly as snapshotted: the rows it had
 *  and nothing else, and its man-hours as they read — or no figure, when it
 *  had none. Each department needs its own shift-log permission. */
export async function restoreShiftState(dateISO: string, depts: readonly RosterDept[], state: ShiftState): Promise<RestoreResult> {
  for (const d of depts) {
    const guard = await requirePerm(shiftPermKey(d));
    if (guard.error) return { ok: false, error: guard.error };
  }
  const date = shiftDay(dateISO);
  try {
    await prisma.$transaction(async (tx) => {
      for (const dept of depts) {
        const rows = state.rows.filter((r) => r.dept === dept);
        await tx.shiftEntry.deleteMany({ where: { date, dept, workerId: { notIn: rows.map((r) => r.workerId) } } });
        for (const r of rows) {
          const data = { present: r.present, shift: r.shift, overtimeH: r.overtimeH, machineId: r.machineId, center: r.center ?? null, note: r.note, recordedBy: r.recordedBy };
          await tx.shiftEntry.upsert({ where: { date_dept_workerId: { date, dept, workerId: r.workerId } }, create: { date, dept, workerId: r.workerId, ...data }, update: data });
        }
        const h = state.dayHours.find((x) => x.dept === dept);
        if (!h) {
          await tx.deptDayHours.deleteMany({ where: { date, dept } });
          continue;
        }
        const data = { hours: h.hours, people: h.people, hoursEach: h.hoursEach, source: h.source, recordedBy: h.recordedBy };
        await tx.deptDayHours.upsert({ where: { date_dept: { date, dept } }, create: { date, dept, ...data }, update: data });
      }
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the day back") };
  }
  for (const p of ["/shifts", "/admin/standard-times", "/tracker", "/"]) revalidatePath(p);
  return { ok: true };
}

// --------------------------------------------------------- STANDARD TIMES

/** The rows of the standard-times tables a change touches, each as it
 *  stands — null where there is none. */
export interface StdState {
  tiers: { kva: number; row: { cutMh: number; weldMh: number; shbMh: number; paintMh: number } | null }[];
  capacity: { dept: string; mhPerDay: number | null }[];
  fgMap: { fg: string; kva: number | null }[];
  lv: { fg: string; row: { description: string | null; kind: string; cutH: number; bendH: number; shbH: number; paintH: number; totalH: number | null } | null }[];
}

export interface StdKeys {
  tiers?: readonly number[];
  capacity?: readonly string[];
  fgMap?: readonly string[];
  lv?: readonly string[];
}

export async function readStdState(k: StdKeys): Promise<StdState> {
  const [tiers, capacity, fgMap, lv] = await Promise.all([
    k.tiers?.length ? prisma.stdTime.findMany({ where: { kva: { in: [...k.tiers] } } }) : [],
    k.capacity?.length ? prisma.stageCapacity.findMany({ where: { dept: { in: [...k.capacity] } } }) : [],
    k.fgMap?.length ? prisma.stdFgMap.findMany({ where: { fg: { in: [...k.fgMap] } } }) : [],
    k.lv?.length ? prisma.lvStdTime.findMany({ where: { fg: { in: [...k.lv] } } }) : [],
  ]);
  return {
    tiers: [...new Set(k.tiers ?? [])].sort((a, b) => a - b).map((kva) => {
      const t = tiers.find((x) => x.kva === kva);
      return { kva, row: t ? { cutMh: t.cutMh, weldMh: t.weldMh, shbMh: t.shbMh, paintMh: t.paintMh } : null };
    }),
    capacity: [...new Set(k.capacity ?? [])].sort().map((dept) => ({ dept, mhPerDay: capacity.find((c) => c.dept === dept)?.mhPerDay ?? null })),
    fgMap: [...new Set(k.fgMap ?? [])].sort().map((fg) => ({ fg, kva: fgMap.find((f) => f.fg === fg)?.kva ?? null })),
    lv: [...new Set(k.lv ?? [])].sort().map((fg) => {
      const r = lv.find((x) => x.fg === fg);
      return { fg, row: r ? { description: r.description, kind: r.kind, cutH: r.cutH, bendH: r.bendH, shbH: r.shbH, paintH: r.paintH, totalH: r.totalH } : null };
    }),
  };
}

/** Put the standard-times rows back exactly as snapshotted — a row that was
 *  not there is removed, one that was comes back with every figure. The
 *  standard times are the admin's, as on their screen. */
export async function restoreStdState(s: StdState): Promise<RestoreResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  try {
    await prisma.$transaction(async (tx) => {
      for (const t of s.tiers) {
        if (t.row) await tx.stdTime.upsert({ where: { kva: t.kva }, create: { kva: t.kva, ...t.row }, update: t.row });
        else await tx.stdTime.deleteMany({ where: { kva: t.kva } });
      }
      for (const c of s.capacity) {
        if (c.mhPerDay !== null) await tx.stageCapacity.upsert({ where: { dept: c.dept }, create: { dept: c.dept, mhPerDay: c.mhPerDay }, update: { mhPerDay: c.mhPerDay } });
        else await tx.stageCapacity.deleteMany({ where: { dept: c.dept } });
      }
      for (const f of s.fgMap) {
        if (f.kva !== null) await tx.stdFgMap.upsert({ where: { fg: f.fg }, create: { fg: f.fg, kva: f.kva }, update: { kva: f.kva } });
        else await tx.stdFgMap.deleteMany({ where: { fg: f.fg } });
      }
      for (const l of s.lv) {
        // the table's welding column is kept and written by nothing (the panels are not welded)
        if (l.row) await tx.lvStdTime.upsert({ where: { fg: l.fg }, create: { fg: l.fg, weldH: 0, ...l.row }, update: l.row });
        else await tx.lvStdTime.deleteMany({ where: { fg: l.fg } });
      }
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the standard times back") };
  }
  for (const p of ["/admin/standard-times", "/tracker", "/shifts"]) revalidatePath(p);
  return { ok: true };
}

// ------------------------------------------------------------------ USERS

/** What an account may do and see, as Users & Permissions keeps it. */
export interface UserAccessSnapshot {
  id: number;
  isAdmin: boolean;
  perms: string;
  hiddenTabs: string;
  active: boolean;
  /** The assistant for them: null while they were never given it. The daily
   *  cap is absent from a snapshot taken before it existed (left as it is). */
  ai: { enabled: boolean; monthlyUsd: number; dailyUsd?: number } | null;
}

export async function readUserAccess(id: number): Promise<UserAccessSnapshot | null> {
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, isAdmin: true, perms: true, hiddenTabs: true, active: true, aiAccess: { select: { enabled: true, monthlyUsd: true, dailyUsd: true } } } });
  if (!u) return null;
  return { id: u.id, isAdmin: u.isAdmin, perms: u.perms, hiddenTabs: u.hiddenTabs, active: u.active, ai: u.aiAccess ? { enabled: u.aiAccess.enabled, monthlyUsd: u.aiAccess.monthlyUsd, dailyUsd: u.aiAccess.dailyUsd } : null };
}

/** Put an account's access back exactly as snapshotted — the owner's alone,
 *  as Users & Permissions is. The owner's own standing never moves, and an
 *  account put back to inactive is signed out at once, as deactivating does.
 *  Roles were removed: a snapshot taken while there were some still carries
 *  a roleId, which is not written back — the access it kept is the account's
 *  whole access. */
export async function restoreUserAccess(s: UserAccessSnapshot): Promise<RestoreResult> {
  const guard = await requireOwner();
  if (guard.error) return { ok: false, error: guard.error };
  const target = await prisma.user.findUnique({ where: { id: s.id }, select: { isOwner: true, isAdmin: true } });
  if (!target) return { ok: false, error: "That account is not there any more." };
  if (target.isOwner && (!s.active || s.isAdmin !== target.isAdmin)) return { ok: false, error: "The owner's own standing cannot be changed." };
  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: s.id }, data: { isAdmin: s.isAdmin, perms: s.perms, hiddenTabs: s.hiddenTabs, active: s.active } });
      if (s.ai) await tx.aiAccess.upsert({ where: { userId: s.id }, create: { userId: s.id, ...s.ai }, update: s.ai });
      else await tx.aiAccess.deleteMany({ where: { userId: s.id } });
      if (!s.active) await tx.session.deleteMany({ where: { userId: s.id } });
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the account back") };
  }
  revalidatePath("/admin/users");
  revalidatePath("/admin/ai");
  return { ok: true };
}

// ------------------------------------------------------- THE CUTTING FLOOR

/** A manual job's own rows in the machine queues — its line on each
 *  machine it sits on. */
export interface QueueRowOfJob {
  id: number;
  machineId: number;
  rank: number;
  running: boolean;
  qty: number | null;
  sheet: string;
  sheetDone: number;
  setBy: string | null;
}

const queueRowsOf = (dept: string, bom: string, mo: string, item: string) =>
  prisma.worklistMachine.findMany({ where: { dept, bom, mo, item }, orderBy: { id: "asc" } }).then((rows) =>
    rows.map((r) => ({ id: r.id, machineId: r.machineId, rank: r.rank, running: r.running, qty: r.qty, sheet: r.sheet, sheetDone: r.sheetDone, setBy: r.setBy })));

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** A job's queue rows put back as snapshotted — the rows it has now that the
 *  snapshot does not are taken off. */
async function putQueueRowsBack(tx: Tx, dept: string, key: { bom: string; mo: string; item: string }, rows: readonly QueueRowOfJob[]) {
  // a machine taken out of the plant since cannot take its row back
  const live = new Set((await tx.machine.findMany({ where: { id: { in: rows.map((r) => r.machineId) } }, select: { id: true } })).map((m) => m.id));
  const back = rows.filter((r) => live.has(r.machineId));
  await tx.worklistMachine.deleteMany({ where: { dept, ...key, id: { notIn: back.map((r) => r.id) } } });
  for (const r of back) {
    const data = { dept, ...key, machineId: r.machineId, rank: r.rank, running: r.running, qty: r.qty, sheet: r.sheet, sheetDone: r.sheetDone, setBy: r.setBy };
    await tx.worklistMachine.upsert({ where: { id: r.id }, create: { id: r.id, ...data }, update: data });
  }
}

export interface ManualJobSnapshot {
  id: number;
  dept: string;
  title: string;
  bom: string;
  item: string;
  qty: number;
  doneQty: number;
  bySheet: boolean;
  parts: { id: number; bom: string; item: string; part: string; pcs: number | null }[];
  material: string;
  thicknessMm: number | null;
  sheetSize: string;
  sheets: number | null;
  note: string | null;
  machineId: number | null;
  createdBy: string | null;
  createdAt: string;
  doneAt: string | null;
  queue: QueueRowOfJob[];
}

/** A manual job as it stands, with where it is queued — null once it is gone. */
export async function readManualJob(id: number): Promise<ManualJobSnapshot | null> {
  const j = await prisma.manualJob.findUnique({ where: { id }, include: { parts: { orderBy: { id: "asc" } } } });
  if (!j) return null;
  return {
    id: j.id, dept: j.dept, title: j.title, bom: j.bom, item: j.item, qty: j.qty, doneQty: j.doneQty,
    bySheet: j.bySheet, parts: j.parts.map((p) => ({ id: p.id, bom: p.bom, item: p.item, part: p.part, pcs: p.pcs })),
    material: j.material, thicknessMm: j.thicknessMm,
    sheetSize: j.sheetSize, sheets: j.sheets, note: j.note, machineId: j.machineId, createdBy: j.createdBy, createdAt: j.createdAt.toISOString(), doneAt: iso(j.doneAt),
    queue: await queueRowsOf(j.dept, MANUAL_BOM, manualMo(j.id), MANUAL_ITEM),
  };
}

/** Put a manual job back exactly as snapshotted — deleted since, it comes back
 *  under its own number, with its parts, on the machines it was queued on.
 *  The undo of a ✓ also takes that ✓'s row off the sheet cut log
 *  (`cutLogId`), so the log never shows sheets the job no longer counts. */
export async function restoreManualJob(s: ManualJobSnapshot, opts: { cutLogId?: number } = {}): Promise<RestoreResult> {
  const guard = await requirePerm(deptPermKey(s.dept));
  if (guard.error) return { ok: false, error: guard.error };
  try {
    await prisma.$transaction(async (tx) => {
      // a machine gone since is not one to put it back on
      const machineId = s.machineId !== null && (await tx.machine.count({ where: { id: s.machineId } })) > 0 ? s.machineId : null;
      const data = {
        dept: s.dept, title: s.title, bom: s.bom, item: s.item, qty: s.qty, doneQty: s.doneQty, bySheet: s.bySheet, material: s.material, thicknessMm: s.thicknessMm,
        sheetSize: s.sheetSize, sheets: s.sheets, note: s.note, machineId, createdBy: s.createdBy, doneAt: date(s.doneAt),
      };
      await tx.manualJob.upsert({ where: { id: s.id }, create: { id: s.id, ...data, createdAt: date(s.createdAt)! }, update: data });
      await tx.manualJobPart.deleteMany({ where: { jobId: s.id, id: { notIn: s.parts.map((p) => p.id) } } });
      for (const p of s.parts) {
        const part = { jobId: s.id, bom: p.bom, item: p.item, part: p.part, pcs: p.pcs };
        await tx.manualJobPart.upsert({ where: { id: p.id }, create: { id: p.id, ...part }, update: part });
      }
      const key = { bom: MANUAL_BOM, mo: manualMo(s.id), item: MANUAL_ITEM };
      await putQueueRowsBack(tx, s.dept, key, s.queue);
      // only this job's own row — never another job's under a wrong number;
      // a row gone already leaves the log and the job agreeing all the same
      if (opts.cutLogId !== undefined) await tx.sheetCutLog.deleteMany({ where: { id: opts.cutLogId, dept: s.dept, ...key } });
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "put the job back") };
  }
  for (const path of ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/machines", "/shifts"]) revalidatePath(path);
  return { ok: true };
}

// ---------------------------------------------------------- THE WORKLISTS

const QUEUE_PATHS = ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting"];

export interface QueueNoteSnapshot {
  id: number;
  bom: string;
  mo: string | null;
  item: string;
  dept: string;
  text: string;
  photos: string | null;
  status: string;
  createdAt: string;
}

/** A queue note as it stands — null once it is gone. */
export async function readQueueNote(id: number): Promise<QueueNoteSnapshot | null> {
  const n = await prisma.queueNote.findUnique({ where: { id } });
  return n ? snapshotOf(n) : null;
}

/** Put a queue note back as snapshotted. A note deleted since comes back
 *  under its own number without its photos — they were deleted with it. */
export async function restoreQueueNote(s: QueueNoteSnapshot): Promise<RestoreResult> {
  const guard = await requirePerm(deptPermKey(s.dept));
  if (guard.error) return { ok: false, error: guard.error };
  const there = await prisma.queueNote.findUnique({ where: { id: s.id }, select: { id: true } });
  const data = { bom: s.bom, mo: s.mo, item: s.item, dept: s.dept, text: s.text, photos: there ? s.photos : null, status: s.status };
  await prisma.queueNote.upsert({ where: { id: s.id }, create: { id: s.id, ...data, createdAt: new Date(s.createdAt) }, update: data });
  for (const p of QUEUE_PATHS) revalidatePath(p);
  return { ok: true };
}

const RETURN_PATHS = ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/handover", "/", "/tracker", "/trace"];

export interface ReturnSnapshot {
  id: number;
  date: string;
  fromDept: string;
  toDept: string;
  bom: string;
  mo: string | null;
  item: string;
  qty: number;
  reason: string;
  status: string;
  handoverId: number | null;
  createdAt: string;
}

/** A return to the upstream department as it stands — null once it is gone. */
export async function readReturn(id: number): Promise<ReturnSnapshot | null> {
  const r = await prisma.returnEntry.findUnique({ where: { id } });
  return r ? { ...snapshotOf(r), date: r.date.toISOString() } : null;
}

/** The undo of sending pieces back upstream: the return and the Daily log
 *  row that took them off the upstream department gone, as if never sent. */
export async function cancelReturn(id: number): Promise<RestoreResult> {
  const ret = await prisma.returnEntry.findUnique({ where: { id } });
  if (!ret) return { ok: false, error: "That return is gone." };
  if (ret.status !== "open") return { ok: false, error: "Those pieces were re-delivered since — the return stays." };
  const guard = await requirePerm(deptPermKey(ret.fromDept));
  if (guard.error) return { ok: false, error: guard.error };
  // on hold since: the pieces come back once it is released, like any record on it
  const holdError = await orderHoldError(ret.mo);
  if (holdError) return { ok: false, error: holdError };
  await prisma.$transaction(async (tx) => {
    // the pieces come back onto the order's ledger in its turn, like any record on it
    await lockOrder(tx, orderLockKey(ret));
    if (ret.handoverId !== null) await tx.handoverEntry.deleteMany({ where: { id: ret.handoverId, source: "return" } });
    await tx.returnEntry.delete({ where: { id } });
  });
  for (const p of RETURN_PATHS) revalidatePath(p);
  return { ok: true };
}

/** The undo of a re-delivery: the Daily log row that put the pieces back on
 *  the upstream department gone, and the return open again — refused when
 *  the department after it has used those pieces since. */
export async function reopenReturn(id: number, ledgerId: number): Promise<RestoreResult> {
  const ret = await prisma.returnEntry.findUnique({ where: { id } });
  if (!ret) return { ok: false, error: "That return is gone." };
  if (ret.status !== "resolved") return { ok: false, error: "That return is open already." };
  const guard = await requirePerm(deptPermKey(ret.toDept));
  if (guard.error) return { ok: false, error: guard.error };
  const row = await prisma.handoverEntry.findUnique({ where: { id: ledgerId } });
  if (!row || row.source !== "return" || row.dept !== ret.toDept || row.qty !== ret.qty || row.item !== ret.item || (row.mo ?? null) !== (ret.mo ?? null)) {
    return { ok: false, error: "The re-delivery's Daily log row is not as it was written." };
  }
  const chain = await checkOutputChain({ dept: row.dept, bom: row.bom, mo: row.mo, item: row.item, qty: 0, excludeId: row.id });
  if (chain) return { ok: false, error: chain };
  const refused = await prisma
    .$transaction(async (tx) => {
      // under the order's lock, judged again on what the ledger holds now
      await recheckChainLocked(tx, { dept: row.dept, bom: row.bom, mo: row.mo, item: row.item, qty: 0, excludeId: row.id });
      await tx.handoverEntry.delete({ where: { id: row.id } });
      await tx.returnEntry.update({ where: { id }, data: { status: "open" } });
    })
    .catch((e) => {
      if (e instanceof ChainRefused) return e.message;
      throw e;
    });
  if (refused) return { ok: false, error: refused };
  for (const p of RETURN_PATHS) revalidatePath(p);
  return { ok: true };
}

export interface WorklistDateSnapshot {
  id: number;
  origISO: string;
  newDate: string;
  qty: number | null;
  baseDone: number;
  createdBy: string | null;
  createdAt: string;
}

export interface WorklistLineKey {
  bom: string;
  mo: string;
  item: string;
}

/** A fabrication line's admin dates — every override of it, in id order. */
export async function readWorklistDates(line: WorklistLineKey): Promise<WorklistDateSnapshot[]> {
  const rows = await prisma.worklistDateOverride.findMany({ where: { bom: line.bom, mo: line.mo, item: line.item }, orderBy: { id: "asc" } });
  return rows.map((r) => ({ id: r.id, origISO: r.origISO, newDate: r.newDate.toISOString(), qty: r.qty, baseDone: r.baseDone, createdBy: r.createdBy, createdAt: r.createdAt.toISOString() }));
}

/** Put a line's admin dates back exactly: its overrides now replaced by the
 *  snapshotted ones, under their own numbers. */
export async function restoreWorklistDates(line: WorklistLineKey, rows: readonly WorklistDateSnapshot[]): Promise<RestoreResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const key = { bom: line.bom, mo: line.mo, item: line.item };
  await prisma.$transaction(async (tx) => {
    await tx.worklistDateOverride.deleteMany({ where: key });
    if (rows.length > 0) {
      await tx.worklistDateOverride.createMany({
        data: rows.map((r) => ({ id: r.id, ...key, origISO: r.origISO, newDate: new Date(r.newDate), qty: r.qty, baseDone: r.baseDone, createdBy: r.createdBy, createdAt: new Date(r.createdAt) })),
      });
    }
  });
  revalidatePath("/worklist/cut");
  return { ok: true };
}

// ------------------------------------------------------ WORKLIST PUSHES

export interface WorklistPushSnapshot {
  item: string;
  qty: number;
  /** The department's total when the push was made — output after it consumes the push. */
  baseDone: number;
  createdBy: string | null;
  createdAt: string;
}

/** An order's pushed lines on one worklist, as they stand. */
export async function readWorklistPush(dept: string, mo: string): Promise<WorklistPushSnapshot[]> {
  const rows = await prisma.worklistPush.findMany({ where: { dept, mo }, orderBy: { item: "asc" } });
  return rows.map((r) => ({ item: r.item, qty: r.qty, baseDone: r.baseDone, createdBy: r.createdBy, createdAt: r.createdAt.toISOString() }));
}

/** Put an order's pushed lines on one worklist back exactly — quantity AND
 *  the output already counted against them — under the push permission the
 *  tracker's panel asks for. */
export async function restoreWorklistPush(dept: string, mo: string, rows: readonly WorklistPushSnapshot[]): Promise<RestoreResult> {
  const guard = await requirePerm("tracker.push");
  if (guard.error) return { ok: false, error: guard.error };
  const order = await prisma.masterOrder.findUnique({ where: { mo }, select: { bom: true } });
  if (!order) return { ok: false, error: `MO ${mo} is not in the orders registry.` };
  await prisma.$transaction(async (tx) => {
    await tx.worklistPush.deleteMany({ where: { dept, mo } });
    if (rows.length > 0) {
      await tx.worklistPush.createMany({
        data: rows.map((r) => ({ dept, bom: order.bom, mo, item: r.item, qty: r.qty, baseDone: r.baseDone, createdBy: r.createdBy, createdAt: new Date(r.createdAt) })),
      });
    }
  });
  for (const p of ["/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting"]) revalidatePath(p);
  return { ok: true };
}

// ----------------------------------------------------------------- ORDERS

/** Put an order's plan months back as they were (the undo of taking one off). */
export async function restoreOrderMonths(mo: string, months: string): Promise<RestoreResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const r = await prisma.masterOrder.updateMany({ where: { mo }, data: { months } });
  if (r.count === 0) return { ok: false, error: `${mo} is not in the registry any more.` };
  for (const p of ["/tracker", "/orders"]) revalidatePath(p);
  return { ok: true };
}
