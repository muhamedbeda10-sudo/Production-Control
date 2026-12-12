import "server-only";
import { prisma } from "@/lib/db";
import { isoOf, serialOf, toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { downtimeHoursInRange, downtimeWindowWhere } from "@/lib/domain/downtimePeriods";
import { fitLaser, type LaserDay, type LaserFit, type LaserSetting } from "@/lib/domain/laserTimes";
import { attendanceRecords } from "@/lib/tracking/engine";
import { cellKey, cellNum } from "@/lib/tracking/cells";
import { rowOrders } from "@/lib/tracking/cutPlanFeed";
import { shiftNow } from "@/lib/tracking/intake";
import { attDeptOf } from "@/lib/tracking/recordingLog";
import { paperFeed } from "./cutPlan";
import { machineInputOf, saveMachineRecord } from "./plant";
import { plannerPost } from "./plannerApi";
import { getRecordingSlot } from "./recordingSlot";
import { UserError } from "./errors";

// How long the lasers really take (#526, ADR 0068): the TR cutting papers of each laser, timed by the planner's one rule
// (POST /api/cut_time/pieces), set against the hours it worked day by day, and the Plant setup figures that fit them
// (lib/domain/laserTimes.ts). Read by the assistant (get_laser_times); its card (propose_laser_times) writes the fit's
// figures to Plant setup through setLaserFigures, nothing else.

/** The attendance department of the lasers' crews (the Log's reading of a TR Cutting row), compared as attendance rows
 *  are read (lower case, spaces as one). */
const LASER_DEPT = attDeptOf({ stage: "Cutting", machine: "", line: "TR", part: "" }).toLowerCase();
/** The default period, and the most the planner is asked to time at once. */
export const DEFAULT_DAYS = 60;
const MAX_DAYS = 366, MAX_ROWS = 5000;

/** A piece row sent to the planner (planner/97_App/core/piece_times.py). */
interface PieceRow { machine: string; model: string; item: string; qty: number; names?: string[] }
interface PieceTime { found: boolean; cut_min?: number; pierce_min?: number; sheets?: number; how?: string[]; why?: string }

export interface LaserTimes {
  /** The laser: its plan code, asset code, name, and the figures Plant setup holds now. */
  code: string;
  machine: { id: number; code: string; name: string; updatedAt: string };
  now: LaserSetting;
  days: LaserDay[];
  fit: LaserFit;
}

export interface LaserTimesView {
  from: string;
  to: string;
  lasers: LaserTimes[];
  /** What the planner said it read from a neighbour row (a thickness with no laser parameters of its own). */
  estimated: string[];
}

const minutesOfShift = (m: { shiftHours: number; otHours: number }, ot: boolean) => (m.shiftHours + (ot ? m.otHours : 0)) * 60;

/** The lasers' days over a period (ISO, both ends; default the last 60 days to today) and what they say of each laser's
 *  speed setting and handling per sheet. A string when nothing can be read. */
export async function laserTimes(o: { from?: string; to?: string } = {}, signal?: AbortSignal): Promise<LaserTimesView | string> {
  const to = o.to ?? toISODate((await getRecordingSlot()).date);
  const from = o.from ?? addDaysISO(to, -(DEFAULT_DAYS - 1));
  const lo = serialOf(from), hi = serialOf(to);
  if (lo === null || hi === null || lo > hi) return "The period reads wrong: give from and to as YYYY-MM-DD, from first.";
  if (hi - lo >= MAX_DAYS) return `At most ${MAX_DAYS} days at once.`;

  const [feed, machines] = await Promise.all([
    paperFeed(),
    prisma.libLaserCutParam.findMany({ distinct: ["machineCode"], select: { machineCode: true } }).then((codes) => prisma.machine.findMany({
      where: { planCode: { in: codes.map((c) => c.machineCode) } },
      select: { id: true, code: true, name: true, planCode: true, cutSpeedPct: true, handlingMinPerSheet: true, shiftHours: true, otHours: true, updatedAt: true },
      orderBy: { planCode: "asc" },
    })),
  ]);
  if (!feed) return "The app has no recorded papers yet.";
  if (machines.length === 0) return "No machine in Plant setup has the plan code of a laser in the Planning library's laser cut parameters.";
  const lasers = new Set(machines.map((m) => m.planCode!));

  // each paper row on a laser in the period, a piece row per part number (a whole component: one row of its units),
  // grouped by laser and day
  type Sent = { shift: string; row: PieceRow | null; time?: PieceTime };
  const byDay = new Map<string, Sent[]>();
  for (const r of feed.rows) {
    if (r.day < lo || r.day > hi) continue;
    const code = feed.ctx.planCodeOf(r.machine);
    if (!code || !lasers.has(code)) continue;
    const { bom: model } = rowOrders(r, feed.ctx.bomOfMo);
    const k = `${code}|${isoOf(r.day)}`, shift = cellKey(r.shift);
    const day = byDay.get(k) ?? byDay.set(k, []).get(k)!;
    if (!model) day.push({ shift, row: null });
    else if (!r.parts) day.push({ shift, row: { machine: code, model, item: r.item, qty: r.qty } });
    else for (const no of r.parts) {
      const names = feed.ctx.partNames(model, r.item, no);
      day.push({ shift, row: names.length ? { machine: code, model, item: r.item, qty: r.qty, names } : null });
    }
  }
  const asked = [...byDay.values()].flat().filter((s) => s.row);
  if (asked.length > MAX_ROWS) return `${asked.length} paper rows in the period: at most ${MAX_ROWS} at once — ask for a shorter period.`;

  // the stops, read while the planner times the pieces: each counts whole in the shift it started in (the factory's
  // shift times, intake shiftNow; one with no start time on its day), and only in a shift the laser is counted for
  const now = new Date(), since = addDaysISO(from, -1);
  const [timed, stopRows] = await Promise.all([
    asked.length ? piecesTimed(asked.map((s) => s.row!), signal) : Promise.resolve([]),
    prisma.machineDowntime.findMany({
      where: { machineId: { in: machines.map((m) => m.id) }, ...downtimeWindowWhere(since, to) },
      select: { machineId: true, date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true },
    }),
  ]);
  asked.forEach((s, i) => { s.time = timed[i]; });
  const estimated = [...new Set(timed.flatMap((t) => t?.how ?? []))].sort();
  const stopMin = new Map<string, number>();
  for (const x of stopRows) {
    const day = toISODate(x.date), at = x.startTime ? shiftNow({ today: day, hhmm: x.startTime }) : null;
    const k = `${x.machineId}|${at ? `${at.date}|${at.shift.toLowerCase()}` : `${day}|`}`;
    stopMin.set(k, (stopMin.get(k) ?? 0) + 60 * downtimeHoursInRange(x, since, to, now));
  }

  // the hours each laser's days had: its shifts (with overtime when its crew's attendance paper has it), less its stops
  const ot = new Map<string, boolean>();
  for (const a of attendanceRecords(feed.inp.att)) {
    if (cellKey(a.dept).replace(/\s+/g, " ") !== LASER_DEPT || typeof a.date !== "number") continue;
    ot.set(`${isoOf(a.date)}|${cellKey(a.shift)}`, (cellNum(a.overtime) ?? 0) > 0);
  }

  return {
    from, to, estimated,
    lasers: machines.map((m) => {
      const code = m.planCode!;
      const days: LaserDay[] = [...byDay].filter(([k]) => k.startsWith(`${code}|`)).map(([k, rows]) => {
        const day = k.slice(code.length + 1);
        const shifts = [...new Set(rows.map((s) => s.shift))];
        const known = shifts.filter((sh) => ot.has(`${day}|${sh}`));
        const d: LaserDay = {
          day, shifts: shifts.length, workMin: 0, cutMin: 0, pierceMin: 0, sheets: 0, rows: rows.length, untimed: 0, noAttendance: shifts.length - known.length,
          stopMin: known.reduce((a, sh) => a + (stopMin.get(`${m.id}|${day}|${sh}`) ?? 0), known.length ? stopMin.get(`${m.id}|${day}|`) ?? 0 : 0),
        };
        for (const sh of known) d.workMin += minutesOfShift(m, ot.get(`${day}|${sh}`)!);
        for (const s of rows) {
          if (!s.time?.found) { d.untimed++; continue; }
          d.cutMin += s.time.cut_min ?? 0; d.pierceMin += s.time.pierce_min ?? 0; d.sheets += s.time.sheets ?? 0;
        }
        return d;
      }).sort((a, b) => a.day.localeCompare(b.day));
      const setting = { speedPct: m.cutSpeedPct, handlingMin: m.handlingMinPerSheet };
      return { code, machine: { id: m.id, code: m.code, name: m.name, updatedAt: m.updatedAt.toISOString() }, now: setting, days, fit: fitLaser(days, setting) };
    }),
  };
}

/** The planner's timing of the piece rows, the last answer kept: the card asks again for what the read just timed (one
 *  planner run instead of two while the papers stay the same). */
let lastTimed: { key: string; rows: Promise<PieceTime[]> } | null = null;
function piecesTimed(rows: PieceRow[], signal?: AbortSignal): Promise<PieceTime[]> {
  const key = JSON.stringify(rows);
  if (lastTimed?.key !== key) {
    const got = plannerPost<{ rows: PieceTime[] }>("/api/cut_time/pieces", { rows }, { timeoutMs: 200_000, signal }).then((r) => r.rows);
    got.catch(() => { if (lastTimed?.rows === got) lastTimed = null; });
    lastTimed = { key, rows: got };
  }
  return lastTimed.rows;
}

/** A laser's speed setting and handling per sheet put in Plant setup (the card's approved figures) by Plant setup's own
 *  save, checked as its form checks them, only while the machine is as it was read (`updatedAt`, else a "stale"
 *  refusal). The audit trigger on Machine keeps it in Change history, by the person the assistant acts for. */
export async function saveLaserFigures(id: number, to: LaserSetting, updatedAt: string): Promise<void> {
  const m = await prisma.machine.findUnique({ where: { id } });
  if (!m) throw new UserError("That machine is no longer in Plant setup.", "stale");
  await saveMachineRecord(machineInputOf({ ...m, cutSpeedPct: to.speedPct, handlingMinPerSheet: to.handlingMin }), new Date(updatedAt));
}
