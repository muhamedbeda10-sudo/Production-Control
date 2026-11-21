import "server-only";
import { prisma } from "@/lib/db";
import { factoryDayISO, toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { itemCentreHoursFor, tierForOrder } from "@/lib/domain/stdEngine";
import {
  SHIFT_DEPTS, WORK_CENTRES, centreOf, deptCentre, isWorkCentre, shiftCodeOr, lineHours, machineWorkCentre, type WorkCentre,
} from "@/lib/domain/shifts";
import { sectionDept } from "@/lib/domain/workerSections";
import { parseWorkerSections } from "@/lib/domain/workers";
import { isDowntimeCode, type DowntimeCode } from "@/lib/domain/downtime";
import { downtimeWindowWhere, splitDowntimeDays } from "@/lib/domain/downtimePeriods";
import { emptyShift, type ShiftPart } from "@/lib/domain/productionDashboard";
import { FACTOR_MAX, FACTOR_MIN, MIN_CALIBRATION_DAYS } from "@/lib/domain/calibration";
import {
  RECENT_DAYS, centreStat, earnedOfRecord, zeroCentres, type CentreDay, type CentreHours,
} from "@/lib/domain/kpis";
import {
  ledgerGroups, type FloorAttendance, type LedgerPieces,
} from "@/lib/domain/floorKpis";
import { getStdData } from "./standardTimes";
import { getShiftHours } from "./data";
import { loadMasterOrdersOf } from "./loads";
import { CALIBRATION_WINDOW_DAYS } from "./calibration";
import { earnedLvByShiftOnDays } from "./lvStd";
import { shiftNameOf } from "@/lib/domain/recordingSlot";
import { ledgerItemWhere } from "./line";


// How each work centre has worked against its standard over the calibration's
// window, read from what the floor records — the shift log's hours by work
// centre and the Daily log's output priced in standard hours (the standard-times
// screen shows it beside the typed figures).

const dayStart = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Every centre's recorded days from `fromISO` to `toISO` (today when left
 *  out) — worked man-hours from the shift log, earned standard hours from the
 *  Daily log, machine hours and stops — with what the cockpit's other figures
 *  need from the same reads. Both ends bound the reads, so a past period reads
 *  only its own days. */
async function readCentreDays(fromISO: string, toISO?: string, now = new Date(), ordersOfTr: ReturnType<typeof loadMasterOrdersOf> = loadMasterOrdersOf("TR")) {
  const from = dayStart(fromISO);
  const stopNow = now, stopToday = toISO ?? factoryDayISO(stopNow);
  // up to the end of the last day, whatever time a row's date carries
  const until = { gte: from, lt: dayStart(addDaysISO(stopToday, 1)) };
  const [std, hrs, orders, shiftRows, ledger, stops, machines, lvShotBlast] = await Promise.all([
    getStdData(),
    getShiftHours(),
    ordersOfTr,
    // the transformers' four departments only: the panels' rows are read by lib/server/lvKpis.ts
    prisma.shiftEntry.findMany({ where: { date: until, dept: { in: [...SHIFT_DEPTS] } }, select: { date: true, dept: true, present: true, shift: true, overtimeH: true, center: true, worker: { select: { depts: true } } } }),
    prisma.handoverEntry.findMany({ where: { date: until, ...ledgerItemWhere("TR") }, select: { date: true, dept: true, mo: true, bom: true, item: true, qty: true, shift: true } }),
    prisma.machineDowntime.findMany({ where: downtimeWindowWhere(fromISO, stopToday), select: { date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true, reasonCode: true, reason: true, customName: true, customDept: true, customCentre: true, machine: { select: { code: true, name: true, dept: true, center: true } } } }),
    prisma.machine.findMany({ where: { active: true }, select: { dept: true, center: true, hoursPerDay: true } }),
    // the one shot-blast crew blasts the LV panels as well — its booked hours
    // cover both, so the panels' shot-blast hours count on its side (as the calibration does)
    lvShotBlastSince(fromISO, stopToday),
  ]);

  // ---- an order's KVA class, and the hours a piece per centre for it ----
  const tierByMo = new Map(orders.map((o) => [o.mo, tierForOrder(std, o)]));
  const tierByBom = new Map<string, number | null>();
  for (const o of orders) {
    const t = tierByMo.get(o.mo) ?? null;
    if (!tierByBom.has(o.bom)) tierByBom.set(o.bom, t);
    else if (tierByBom.get(o.bom) !== t) tierByBom.set(o.bom, null);
  }
  const perTier = new Map<number, Record<string, CentreHours>>();
  const perPiece = (tier: number | null, item: string): CentreHours | undefined => {
    if (tier === null) return undefined;
    if (!perTier.has(tier)) perTier.set(tier, itemCentreHoursFor(std, tier));
    return perTier.get(tier)![item];
  };
  // an order's class by its number, else by its project's — a plan line or a
  // record whose order is not on the master list yet is still priced
  const tierOf = (mo: string | null | undefined, bom: string) => (mo ? tierByMo.get(mo) : undefined) ?? tierByBom.get(bom) ?? null;

  // ---- each recorded day, centre by centre ----
  const days = new Map<string, Map<WorkCentre, CentreDay>>();
  const cell = (iso: string, c: WorkCentre): CentreDay => {
    if (!days.has(iso)) days.set(iso, new Map());
    const m = days.get(iso)!;
    if (!m.has(c)) m.set(c, { dateISO: iso, centre: c, workedH: 0, people: 0, earnedH: 0, machineH: 0, downtimeH: 0 });
    return m.get(c)!;
  };
  // the shift log's rows per centre-day — who came and the overtime — for the floor's period figures
  const attendance = new Map<string, FloorAttendance>();
  let absent = 0, rowsRecent = 0, overtimeH = 0;
  // what the loss waterfall needs beside: absence and overtime hours, stops by cause
  const losses = new Map<string, { absentH: number; overtimeH: number; stops: Partial<Record<DowntimeCode, number>> }>();
  const lossCell = (iso: string, c: WorkCentre) => {
    const k = `${iso}|${c}`;
    if (!losses.has(k)) losses.set(k, { absentH: 0, overtimeH: 0, stops: {} });
    return losses.get(k)!;
  };
  // each centre-day's people, hours and overtime by shift, and what the records of each
  // shift earned — the Production dashboard's Day / Night
  const split = new Map<string, { day: ShiftPart; night: ShiftPart }>();
  const splitOf = (iso: string, c: WorkCentre) => {
    const k = `${iso}|${c}`;
    if (!split.has(k)) split.set(k, { day: emptyShift(), night: emptyShift() });
    return split.get(k)!;
  };
  const recordedDates = [...new Set(shiftRows.map((r) => toISODate(r.date)))].sort();
  const recentDates = new Set(recordedDates.slice(-RECENT_DAYS));
  for (const r of shiftRows) {
    const iso = toISODate(r.date);
    // the worker's sections in this row's department (legacy codes translated, unknown ones dropped)
    const sections = parseWorkerSections(r.worker.depts).filter((s) => sectionDept(s) === r.dept);
    const c = centreOf(r.dept, sections, r.center) ?? deptCentre(r.dept);
    if (!c) continue; // the LV panels — not the transformers' figures
    const shift = shiftCodeOr(r.shift);
    const a = attendance.get(`${iso}|${c}`) ?? { dateISO: iso, centre: c, rows: 0, absent: 0, overtimeH: 0 };
    a.rows += 1;
    if (!r.present) a.absent += 1;
    else if (r.overtimeH > 0) a.overtimeH += r.overtimeH;
    attendance.set(`${iso}|${c}`, a);
    if (recentDates.has(iso)) {
      rowsRecent += 1;
      if (!r.present) absent += 1;
      // Both day and night overtime contribute to resource effort.
      else if (r.overtimeH > 0) overtimeH += r.overtimeH;
    }
    if (!r.present) {
      // the hours an absent worker's shift would have given (the cockpit's
      // own days stay those with someone present)
      lossCell(iso, c).absentH += lineHours({ present: true, shift, overtimeH: 0 }, hrs);
      continue;
    }
    const d = cell(iso, c);
    const h = lineHours({ present: true, shift, overtimeH: r.overtimeH }, hrs);
    d.workedH += h;
    d.people += 1;
    if (r.overtimeH > 0) lossCell(iso, c).overtimeH += r.overtimeH;
    const sp = splitOf(iso, c);
    const part = shift === "S11" ? sp.night : sp.day;
    part.people += 1;
    part.hours += h;
    if (r.overtimeH > 0) part.overtimeH += r.overtimeH;
  }
  let pricedQty = 0, recentQty = 0;
  // each record's pieces, the departments whose output they are, and whether they carry standard hours
  const pieces: LedgerPieces[] = [];
  for (const e of ledger) {
    const iso = toISODate(e.date);
    const per = perPiece(tierOf(e.mo, e.bom), e.item);
    const got = earnedOfRecord(e.dept, e.qty, per);
    const groups = ledgerGroups(e.dept);
    if (groups.length > 0 && recentDates.has(iso)) {
      recentQty += e.qty;
      if (per) pricedQty += e.qty;
    }
    if (groups.length > 0) pieces.push({ dateISO: iso, groups, pieces: e.qty, priced: !!per });
    // the shift the record's pieces were made on (the Daily log's own) — none on an import or a transfer
    const on = shiftNameOf(e.shift);
    for (const c of WORK_CENTRES) {
      if (got[c] === 0) continue;
      cell(iso, c).earnedH += got[c];
      if (on) splitOf(iso, c)[on].earnedH += got[c];
    }
  }
  for (const [iso, h] of lvShotBlast) {
    cell(iso, "ShotBlast").earnedH += h.all;
    if (h.day !== 0) splitOf(iso, "ShotBlast").day.earnedH += h.day;
    if (h.night !== 0) splitOf(iso, "ShotBlast").night.earnedH += h.night;
  }
  const machineH = zeroCentres();
  for (const m of machines) {
    const c = machineWorkCentre(m.dept, m.center);
    if (c) machineH[c] += m.hoursPerDay ?? 0;
  }
  for (const s of stops) {
    const c = stopCentre(s);
    if (!c) continue;
    const code: DowntimeCode = s.reasonCode && isDowntimeCode(s.reasonCode) ? s.reasonCode : "OTHER";
    for (const day of splitDowntimeDays(s, fromISO, stopToday, stopNow)) {
      const iso = toISODate(day.date);
      cell(iso, c).downtimeH += day.hours;
      const l = lossCell(iso, c);
      l.stops[code] = (l.stops[code] ?? 0) + day.hours;
    }
  }
  const all: CentreDay[] = [];
  for (const [, m] of days) for (const [, d] of m) {
    if (d.workedH > 0) d.machineH = machineH[d.centre];
    all.push(d);
  }
  return { std, orders, stops, days, all, losses, recordedDates, tierByBom, tierOf, perPiece, absent, rowsRecent, overtimeH, pricedQty, recentQty, lvShotBlast, attendance: [...attendance.values()], pieces, ledger, split };
}

/** The centre a stop belongs to: its machine's, else the one typed on it. */
function stopCentre(s: { machine: { dept: string; center: string } | null; customCentre: string | null }): WorkCentre | null {
  return s.machine ? machineWorkCentre(s.machine.dept, s.machine.center) : s.customCentre && isWorkCentre(s.customCentre) ? s.customCentre : null;
}

/** The LV panels' shot-blast std-hours by day from `fromISO` to `toISO`. */
async function lvShotBlastSince(fromISO: string, toISO: string): Promise<Map<string, { all: number; day: number; night: number }>> {
  // groupBy: Prisma's `distinct` dedupes in memory after reading every row
  const rows = await prisma.handoverEntry.groupBy({ by: ["date"], where: { date: { gte: dayStart(fromISO), lt: dayStart(addDaysISO(toISO, 1)) }, ...ledgerItemWhere("LV") } });
  const earned = await earnedLvByShiftOnDays([...new Set(rows.map((r) => toISODate(r.date)))]);
  const out = new Map<string, { all: number; day: number; night: number }>();
  for (const [iso, lv] of earned) if (lv.all.ShotBlast) out.set(iso, { all: lv.all.ShotBlast, day: lv.day.ShotBlast ?? 0, night: lv.night.ShotBlast ?? 0 });
  return out;
}

/** The pace a centre's measured efficiency may stand for — the calibration's own sanity limits. */
const clampPace = (e: number) => Math.min(1 / FACTOR_MIN, Math.max(1 / FACTOR_MAX, e));

export interface CentrePace {
  centre: WorkCentre;
  days: number;
  workedH: number;
  earnedH: number;
  /** earned ÷ worked over the window — the floor's pace against the hours a
   *  piece now in force; null until the centre has the calibration's minimum
   *  of recorded days. Held to the calibration's limits. */
  efficiency: number | null;
}

/** How each centre has worked against its hours a piece over the
 *  calibration's window — what the standard-times screen shows beside the
 *  typed figures: a piece takes about (hours a piece ÷ efficiency) on the floor. */
export async function getCentrePace(now = new Date()): Promise<{ fromISO: string; centres: CentrePace[] }> {
  const fromISO = addDaysISO(factoryDayISO(now), -CALIBRATION_WINDOW_DAYS);
  const { all } = await readCentreDays(fromISO);
  return {
    fromISO,
    centres: WORK_CENTRES.map((c) => {
      const s = centreStat(c, all);
      const efficiency = s.days >= MIN_CALIBRATION_DAYS && s.efficiency !== null && s.efficiency > 0 ? clampPace(s.efficiency) : null;
      return { centre: c, days: s.days, workedH: s.workedH, earnedH: s.earnedH, efficiency };
    }),
  };
}
