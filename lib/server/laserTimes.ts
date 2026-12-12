import "server-only";
import { prisma } from "@/lib/db";
import { isoOf, serialOf, toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { downtimeHoursInRange, downtimeWindowWhere } from "@/lib/domain/downtimePeriods";
import { fitLaser, type LaserDay, type LaserFit, type LaserSetting } from "@/lib/domain/laserTimes";
import { machineRefusal } from "@/lib/domain/plant";
import { attendanceRecords } from "@/lib/tracking/engine";
import { cellKey, cellNum } from "@/lib/tracking/cells";
import { attDeptOf } from "@/lib/tracking/recordingLog";
import { paperFeed } from "./cutPlan";
import { plannerPost } from "./plannerApi";
import { getRecordingSlot } from "./recordingSlot";
import { UserError } from "./errors";

// How long the lasers really take (#526, ADR 0066): the TR cutting papers of each laser, timed by the planner's one rule
// (POST /api/cut_time/pieces), set against the hours it worked day by day, and the Plant setup figures that fit them
// (lib/domain/laserTimes.ts). Read by the assistant (get_laser_times); its card (propose_laser_times) writes the fit's
// figures to Plant setup through setLaserFigures, nothing else.

/** The attendance department of the lasers' crews: the Log's reading of a TR Cutting row (recordingLog attDeptOf). */
const LASER_DEPT = attDeptOf({ stage: "Cutting", machine: "", line: "TR", part: "" }).toLowerCase();
/** The default period, and the most the planner is asked to time at once. */
export const DEFAULT_DAYS = 60;
const MAX_DAYS = 366, MAX_ROWS = 5000;

/** A piece row sent to the planner (planner/97_App/core/piece_times.py). */
interface PieceRow { machine: string; model: string; item: string; qty: number; names?: string[] }
interface PieceTime { found: boolean; travel_min?: number; pierce_min?: number; sheets?: number; how?: string[]; why?: string }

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

  const [feed, codes] = await Promise.all([paperFeed(), prisma.libLaserCutParam.findMany({ distinct: ["machineCode"], select: { machineCode: true } })]);
  if (!feed) return "The app has no recorded papers yet.";
  const machines = await prisma.machine.findMany({
    where: { planCode: { in: codes.map((c) => c.machineCode) } },
    select: { id: true, code: true, name: true, planCode: true, cutSpeedPct: true, handlingMinPerSheet: true, shiftHours: true, otHours: true, updatedAt: true },
    orderBy: { planCode: "asc" },
  });
  if (machines.length === 0) return "No machine in Plant setup has the plan code of a laser in the Planning library's laser cut parameters.";
  const lasers = new Set(machines.map((m) => m.planCode!));

  // each paper row on a laser in the period, a piece row per part number (a whole component: one row of its units)
  type Sent = { code: string; day: string; shift: string; row: PieceRow | null };
  const sent: Sent[] = [];
  for (const r of feed.rows) {
    if (r.day < lo || r.day > hi) continue;
    const code = feed.ctx.planCodeOf(r.machine);
    if (!code || !lasers.has(code)) continue;
    const mos = [...new Set([...r.placed.map((p) => p.mo), ...(r.mo ? [r.mo] : [])])];
    const model = r.bom || mos.map(feed.ctx.bomOfMo).find(Boolean) || "";
    const base = { code, day: isoOf(r.day), shift: cellKey(r.shift) };
    if (!model) { sent.push({ ...base, row: null }); continue; }
    if (!r.parts) { sent.push({ ...base, row: { machine: code, model, item: r.item, qty: r.qty } }); continue; }
    for (const no of r.parts) {
      const names = feed.ctx.partNames(model, r.item, no);
      sent.push({ ...base, row: names.length ? { machine: code, model, item: r.item, qty: r.qty, names } : null });
    }
  }
  const asked = sent.filter((s) => s.row);
  if (asked.length > MAX_ROWS) return `${asked.length} paper rows in the period: at most ${MAX_ROWS} at once — ask for a shorter period.`;
  const timed = asked.length ? (await plannerPost<{ rows: PieceTime[] }>("/api/cut_time/pieces", { rows: asked.map((s) => s.row) }, { timeoutMs: 200_000, signal })).rows : [];
  const answer = new Map(asked.map((s, i) => [s, timed[i]]));
  const estimated = [...new Set(timed.flatMap((t) => t?.how ?? []))].sort();

  // the hours each laser's days had: its shifts (with overtime when its crew's attendance paper has it), less its stops
  const ot = new Map<string, boolean>();
  for (const a of attendanceRecords(feed.inp.att)) {
    if (cellKey(a.dept) !== LASER_DEPT || typeof a.date !== "number") continue;
    ot.set(`${isoOf(a.date)}|${cellKey(a.shift)}`, (cellNum(a.overtime) ?? 0) > 0);
  }
  const stops = await prisma.machineDowntime.findMany({
    where: { machineId: { in: machines.map((m) => m.id) }, ...downtimeWindowWhere(from, to) },
    select: { machineId: true, date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true },
  });
  const now = new Date();

  return {
    from, to, estimated,
    lasers: machines.map((m) => {
      const code = m.planCode!;
      const byDay = new Map<string, Sent[]>();
      for (const s of sent) if (s.code === code) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
      const days: LaserDay[] = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, rows]) => {
        const shifts = [...new Set(rows.map((s) => s.shift))];
        const known = shifts.filter((sh) => ot.has(`${day}|${sh}`));
        const got = rows.map((s) => answer.get(s)).filter((t): t is PieceTime => !!t?.found);
        return {
          day, shifts: shifts.length,
          workMin: known.reduce((a, sh) => a + minutesOfShift(m, ot.get(`${day}|${sh}`)!), 0),
          stopMin: 60 * stops.filter((x) => x.machineId === m.id).reduce((a, x) => a + downtimeHoursInRange(x, day, day, now), 0),
          travelMin: got.reduce((a, t) => a + (t.travel_min ?? 0), 0),
          pierceMin: got.reduce((a, t) => a + (t.pierce_min ?? 0), 0),
          sheets: got.reduce((a, t) => a + (t.sheets ?? 0), 0),
          rows: rows.length, untimed: rows.length - got.length, noAttendance: shifts.length - known.length,
        };
      });
      const setting = { speedPct: m.cutSpeedPct, handlingMin: m.handlingMinPerSheet };
      return { code, machine: { id: m.id, code: m.code, name: m.name, updatedAt: m.updatedAt.toISOString() }, now: setting, days, fit: fitLaser(days, setting) };
    }),
  };
}

/** A laser's speed setting and handling per sheet put in Plant setup (the card's approved figures), only while the
 *  machine is as it was read (`updatedAt`); checked as Plant setup checks them. The audit trigger on Machine keeps the
 *  change in Change history, by the person the assistant acts for. */
export async function setLaserFigures(id: number, to: LaserSetting, updatedAt: string): Promise<"stale" | null> {
  const m = await prisma.machine.findUnique({ where: { id } });
  if (!m || m.updatedAt.toISOString() !== updatedAt) return "stale";
  const why = machineRefusal({ code: m.code, name: m.name, planCode: m.planCode ?? "", thkMinMm: m.thkMinMm, thkMaxMm: m.thkMaxMm, cutSpeedPct: to.speedPct, handlingMinPerSheet: to.handlingMin, lines: m.productLines });
  if (why) throw new UserError(why);
  const done = await prisma.machine.updateMany({ where: { id, updatedAt: m.updatedAt }, data: { cutSpeedPct: to.speedPct, handlingMinPerSheet: to.handlingMin } });
  return done.count ? null : "stale";
}
