"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser, requirePerm } from "@/lib/server/auth";
import { canTypeAtt } from "@/lib/server/attTyping";
import { saveTypedAttendance, trackingInputs } from "@/lib/server/tracking";
import { attKeyOf, factoryNow, intakeVocab, typedAttCells, typedAttIssue, type AttSeen, type TypedAtt } from "@/lib/tracking/intake";
import { shiftPermKey } from "@/lib/domain/permissions";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import { DEFAULT_SHIFT, ROSTER_DEPTS, isRosterDept, overtimeFits, overtimeHoursFor, overtimeTime, roundOvertime, isShiftCode, isWorkCentre, workerCentres, type RosterDept, type ShiftCode } from "@/lib/domain/shifts";
import { WORKER_DEPT_LABEL } from "@/lib/domain/workerSections";
import { parseWorkerSections, workerDepts } from "@/lib/domain/workers";
import { syncDeptDayHours } from "@/lib/server/shifts";
import { getShiftHours } from "@/lib/server/data";
import { getDeptAttendanceDay, writeDeptDay } from "@/lib/server/deptAttendance";
import { userMessage } from "@/lib/server/errors";
import { attendanceIssue, dayManpower } from "@/lib/domain/dailySheet";

// The shift roster's writes. A day is saved whole per department: every
// worker of the department gets a row (present or not), so the day's
// man-hours are a plain sum and a worker added to the list later does not
// silently change a day already recorded.

export interface ShiftActionResult {
  ok: boolean;
  error?: string;
}

const PATHS = ["/shifts", "/tracker", "/"];

function revalidate() {
  for (const p of PATHS) revalidatePath(p);
}

function readDate(fd: FormData): Date | { error: string } {
  const date = parseISODate(String(fd.get("date") ?? ""));
  if (!date) return { error: "Pick a day." };
  // the factory's own day (Cairo): a night shift recorded at 01:00 is today's
  if (toISODate(date) > factoryDayISO(new Date())) return { error: "That day has not come yet." };
  return date;
}

type Line = { dept: RosterDept; workerId: number; present: boolean; shift: string; overtimeH: number; center: string | null; note: string | null };

/** Save the day: `lines` is the JSON the page built — one entry per worker
 *  and department with present / shift / overtime / note. Every department
 *  in it needs its own permission; each is rewritten whole. */
export async function saveShiftRoster(fd: FormData): Promise<ShiftActionResult> {
  const date = readDate(fd);
  if (!(date instanceof Date)) return { ok: false, error: date.error };

  let parsed: unknown;
  try {
    parsed = JSON.parse(String(fd.get("lines") ?? "[]"));
  } catch {
    return { ok: false, error: "The day could not be read — reload the page and try again." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { ok: false, error: "There is nobody on the list yet — add workers first." };

  // a worker the page still shows as not set is never saved as absent
  const unset = (parsed as Record<string, unknown>[]).filter((raw) => raw?.recorded === false).length;
  if (unset > 0) return { ok: false, error: `${unset} worker(s) are not set yet — pick Day, Night or Absent for everyone, then save.` };

  const shiftHours = await getShiftHours();
  const lines: Line[] = [];
  for (const raw of parsed as Record<string, unknown>[]) {
    const workerId = Number(raw.workerId);
    const dept = String(raw.dept ?? "");
    if (!Number.isInteger(workerId) || !isRosterDept(dept)) return { ok: false, error: "A row names no worker or department — reload the page." };
    const shift = String(raw.shift ?? DEFAULT_SHIFT);
    if (!isShiftCode(shift)) return { ok: false, error: `Unknown shift "${shift}".` };
    const overtimeH = Number(raw.overtimeH ?? 0);
    if (!Number.isFinite(overtimeH) || overtimeH < 0 || overtimeH > 12) return { ok: false, error: "Overtime must be between 0 and 12 hours." };
    // to the hundredth, the precision Settings keeps (a 2.25 h period is one);
    // whether it is the fixed period is judged against the day's own rows below
    const roundedOvertime = roundOvertime(overtimeH);
    const present = raw.present !== false;
    // the work centre, where the department has several; anything else is none
    const rawCenter = String(raw.center ?? "");
    const own = workerCentres(dept);
    const center = own && isWorkCentre(rawCenter) && own.includes(rawCenter) ? rawCenter : null;
    if (rawCenter && own && !center) return { ok: false, error: `"${rawCenter}" is not a work centre of this department.` };
    lines.push({ dept, workerId, present, shift, overtimeH: present ? roundedOvertime : 0, center, note: String(raw.note ?? "").trim() || null });
  }

  const depts = [...new Set(lines.map((l) => l.dept))];
  let by: string | null = null;
  for (const d of depts) {
    const guard = await requirePerm(shiftPermKey(d));
    if (guard.error) return { ok: false, error: guard.error };
    by = guard.user?.name ?? by;
  }
  const workerIds = [...new Set(lines.map((l) => l.workerId))];
  const refused = await prisma.$transaction(async (tx) => {
    // A row is saved under a department the worker is registered in (and he
    // is still active) — the permission is per department — or under one the
    // day already has his row in: a worker moved or retired since keeps the
    // rows recorded then (getShiftRoster shows them). Checked with the writes.
    const workers = await tx.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, empId: true, name: true, active: true, depts: true } });
    const byId = new Map(workers.map((w) => [w.id, { ...w, depts: new Set<string>(w.active ? workerDepts(parseWorkerSections(w.depts)) : []) }]));
    // a worker's overtime is the fixed period of Settings — or what his row
    // already holds, when the period changed after the day was first saved:
    // re-saving the day to mark one man absent must not fail on the others
    const stored = await tx.shiftEntry.findMany({ where: { date, dept: { in: depts }, workerId: { in: workerIds } }, select: { dept: true, workerId: true, overtimeH: true } });
    const storedOt = new Map(stored.map((r) => [`${r.dept}|${r.workerId}`, r.overtimeH]));
    for (const l of lines) {
      if (l.overtimeH <= 0) continue;
      const fixed = overtimeHoursFor(l.shift as ShiftCode, shiftHours);
      if (!overtimeFits(l.overtimeH, fixed, storedOt.get(`${l.dept}|${l.workerId}`))) {
        return `Overtime is the fixed ${fixed}-hour period (${overtimeTime(l.shift as ShiftCode)}).`;
      }
    }
    const outside = lines.filter((l) => !byId.get(l.workerId)?.depts.has(l.dept));
    if (outside.length > 0) {
      const key = (r: { dept: string; workerId: number }) => `${r.dept}|${r.workerId}`;
      const recorded = await tx.shiftEntry.findMany({
        where: { date, dept: { in: [...new Set(outside.map((l) => l.dept))] }, workerId: { in: [...new Set(outside.map((l) => l.workerId))] } },
        select: { dept: true, workerId: true },
      });
      const keys = new Set(recorded.map(key));
      const bad = outside.find((l) => !keys.has(key(l)));
      if (bad) {
        const w = byId.get(bad.workerId);
        if (!w?.active) return "A worker on the page is no longer on the list — reload the page.";
        return `${w.empId} — ${w.name} is not registered in ${WORKER_DEPT_LABEL[bad.dept]} — reload the page.`;
      }
    }
    for (const l of lines) {
      await tx.shiftEntry.upsert({
        where: { date_dept_workerId: { date, dept: l.dept, workerId: l.workerId } },
        create: { date, dept: l.dept, workerId: l.workerId, present: l.present, shift: l.shift, overtimeH: l.overtimeH, center: l.center, note: l.note, recordedBy: by },
        update: { present: l.present, shift: l.shift, overtimeH: l.overtimeH, center: l.center, note: l.note, recordedBy: by },
      });
    }
    for (const d of depts) await syncDeptDayHours(tx, date, d);
    return null;
  });
  if (refused) return { ok: false, error: refused };
  revalidate();
  return { ok: true };
}

/** Forget the given departments' day entirely — their rows and man-hours. */
export async function clearShiftDay(fd: FormData): Promise<ShiftActionResult> {
  const date = readDate(fd);
  if (!(date instanceof Date)) return { ok: false, error: date.error };
  const depts = String(fd.get("depts") ?? "").split(",").map((s) => s.trim()).filter(isRosterDept);
  if (depts.length === 0) return { ok: false, error: "Pick a department." };
  for (const d of depts) {
    const guard = await requirePerm(shiftPermKey(d));
    if (guard.error) return { ok: false, error: guard.error };
  }
  await prisma.$transaction(async (tx) => {
    await tx.shiftEntry.deleteMany({ where: { date, dept: { in: depts } } });
    for (const d of depts) await syncDeptDayHours(tx, date, d);
  });
  revalidate();
  return { ok: true };
}

/** The day typed by department, as the daily report keeps it (Shifts tab →
 *  Attendance): each department's total man-power, present, absent and the
 *  people on overtime, behind its own shift-log key. `rows` is JSON; each
 *  department's day is written whole (lib/server/deptAttendance.ts) —
 *  replacing a total saved before, or an older day recorded worker by worker.
 *  The man-power is not taken from the page: it is the day's own figure, or
 *  the workers registered in the department (dayManpower). */
export async function saveDeptAttendance(fd: FormData): Promise<ShiftActionResult & { saved?: string[] }> {
  const date = readDate(fd);
  if (!(date instanceof Date)) return { ok: false, error: date.error };
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(fd.get("rows") ?? "[]"));
  } catch {
    return { ok: false, error: "The day could not be read — reload the page and try again." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { ok: false, error: "Nothing to save." };
  if (parsed.length > ROSTER_DEPTS.length) return { ok: false, error: "Too many departments — reload the page." };
  const nn = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const rows: { dept: RosterDept; roster: number | null; present: number; absent: number | null; overtime: number }[] = [];
  const day = await getDeptAttendanceDay(toISODate(date));
  for (const raw of parsed as Record<string, unknown>[]) {
    const dept = String(raw?.dept ?? "");
    if (!isRosterDept(dept)) return { ok: false, error: "A row names no department — reload the page." };
    if (rows.some((r) => r.dept === dept)) return { ok: false, error: `${WORKER_DEPT_LABEL[dept]} is on the page twice — reload the page.` };
    const known = day.rows.find((r) => r.dept === dept);
    const row = { dept, roster: known ? dayManpower(known) : null, present: Number(raw.present), absent: nn(raw.absent), overtime: Number(raw.overtime ?? 0) };
    const issue = attendanceIssue(row, [dept]);
    if (issue) return { ok: false, error: `${WORKER_DEPT_LABEL[dept]}: ${issue}` };
    rows.push(row);
  }
  let by: string | null = null;
  for (const r of rows) {
    const guard = await requirePerm(shiftPermKey(r.dept));
    if (guard.error) return { ok: false, error: guard.error };
    by = guard.user?.name ?? by;
  }
  try {
    const hrs = await getShiftHours();
    await prisma.$transaction(async (tx) => {
      for (const r of rows) await writeDeptDay(tx, { date, ...r, source: "manual", by }, hrs);
    });
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the attendance") };
  }
  revalidate();
  return { ok: true, saved: rows.map((r) => r.dept) };
}

// ---------- attendance typed into the tracking engine's count (Beda 09-12 18:01: manual and Read papers both) ----------

export async function saveTypedAtt(input: { rows: TypedAtt[] }): Promise<{ ok: true; added: number; changed: number; cleared: number } | { ok: false; error: string; stale?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const rows = Array.isArray(input?.rows) ? input.rows : [];
  if (!rows.length) return { ok: false, error: "Nothing to save." };
  if (rows.length > 60) return { ok: false, error: "Too many departments in one save — reload the page." };
  const inp = await trackingInputs();
  if (!inp) return { ok: false, error: "The tracking data is not loaded yet — try again in a minute." };
  const depts = intakeVocab(inp).depts, now = factoryNow(new Date());
  const n = (v: unknown) => (v === null ? null : Number(v));
  // the figures the form started from (DATA-12): the save is refused when they moved since
  const seen = (v: unknown): AttSeen | null => {
    if (v === null || typeof v !== "object") return null;
    const o = v as Record<string, unknown>, f = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    return { present: f(o.present), absent: f(o.absent), overtime: f(o.overtime) };
  };
  const clean = rows.map((r): TypedAtt => ({ date: String(r.date), shift: r.shift, dept: String(r.dept), present: n(r.present), absent: n(r.absent), overtime: n(r.overtime), was: seen(r.was) }));
  const keys = new Set(clean.map((r) => attKeyOf(typedAttCells(r))));
  if (keys.size !== clean.length) return { ok: false, error: "A department is in the list twice — reload the page." };
  const bad = clean.map((r) => typedAttIssue(r, depts, now)).filter(Boolean);
  if (bad.length) return { ok: false, error: `Fix these first: ${bad.slice(0, 4).join("; ")}.` };
  const denied = clean.filter((r) => !canTypeAtt(user, r.dept)).map((r) => r.dept);
  if (denied.length) return { ok: false, error: `You do not record ${denied.join(", ")} — ask the admin.` };
  try {
    const res = await saveTypedAttendance(clean, { id: user.id, name: user.name ?? user.email ?? null });
    if ("stale" in res) return { ok: false, stale: true, error: `${res.stale.join(", ")}: recorded by someone else since you opened the form (typed or from a paper). Nothing was saved: reload to see the figures now, then type again.` };
    revalidate();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the attendance") };
  }
}
