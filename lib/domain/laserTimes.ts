// How long the lasers really take (#526, ADR 0068; Beda 12-12 card: "Separate handling time per laser"). The planner
// times a laser row by ONE rule (planner cut_time.py):
//     minutes = cut length / (cut speed x speed setting) + pierces x time per pierce + sheets x handling per sheet
// The cut speeds and pierce times are the machines' own (the Planning library); the speed setting and the handling per
// sheet are Plant setup's. This sets the pieces the cutting papers recorded on a laser, timed by that rule, against the
// hours the laser worked, one day at a time, and learns the two Plant setup figures from them:
//     worked minutes - stops - pierce minutes = cutting minutes at 100 % / setting + sheets x handling
// Least squares over the days, no intercept. The handling is learned with the setting held at Plant setup's figure (the
// setting is a machine setting the owner reads off the laser); the setting is proposed only when the days, fitted for
// both, pin it down. Nothing is saved here: a proposal goes on a card, and Plant setup changes only once approved.
// Pure: no server, no database.
import { MAX_HANDLING_MIN, MAX_SPEED_PCT } from "./plant";

/** One laser's day as the papers and the shifts give it. */
export interface LaserDay {
  day: string;
  /** The shifts it cut on (a paper row on it) and their minutes (the shift, with its overtime when the department's
   *  attendance paper has overtime). */
  shifts: number;
  workMin: number;
  /** Its stops that day (Shifts › machine stops). */
  stopMin: number;
  /** The planner's figures of the pieces it timed: cutting at the parameter speed (100 %), pierces, 1220 x 2440 sheets. */
  cutMin: number;
  pierceMin: number;
  sheets: number;
  /** Paper rows on it that day, and those the planner could not time (no library part, no parts map name). */
  rows: number;
  untimed: number;
  /** Shifts it cut on with no attendance paper of its department: their minutes are not known, so the day is left out. */
  noAttendance: number;
}

/** A laser's two Plant setup figures (null = none typed: 100 % and no handling). */
export interface LaserSetting {
  speedPct: number | null;
  handlingMin: number | null;
}

/** What the days say of one laser. */
export interface LaserFit {
  days: number;
  used: number;
  /** The days left out, and why. */
  left: { day: string; why: string }[];
  /** Handling per sheet learned with the setting held at Plant setup's, its standard error and the days' own spread. */
  handling: { min: number; se: number; low: number; high: number } | null;
  /** Both learned together, when the days pin them down; null otherwise. */
  both: { speedPct: number; handlingMin: number; seSpeedPct: number; seHandlingMin: number } | null;
  /** The figures to put in Plant setup, or null when the days do not say enough (why). */
  propose: LaserSetting | null;
  why: string;
}

/** The fewest usable days a proposal rests on. */
export const MIN_DAYS = 10;
/** A day whose untimed paper rows are more than this share of its rows is left out: its pieces would read short. */
export const MAX_UNTIMED = 0.1;
/** A figure is proposed only when its standard error is at most this share of it. */
const MAX_REL_SE_HANDLING = 0.25;
const MAX_REL_SE_SPEED = 0.15;
/** A setting is proposed only when it differs from Plant setup's by at least this (percentage points). */
const MIN_SPEED_STEP = 5;

const round = (x: number, step: number) => Math.round(x / step) * step;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Why a day cannot be used, or null. */
function leftOut(d: LaserDay): string | null {
  if (d.noAttendance > 0) return "a shift with no attendance paper for the lasers (its hours are not known)";
  if (d.rows > 0 && d.untimed / d.rows > MAX_UNTIMED) return `${d.untimed} of ${d.rows} paper rows could not be timed (no library part)`;
  if (d.sheets <= 0) return "no piece the planner could time";
  if (d.workMin - d.stopMin <= 0) return "stopped the whole day";
  return null;
}

/** The days of one laser against its Plant setup figures. */
export function fitLaser(days: readonly LaserDay[], now: LaserSetting): LaserFit {
  const left: LaserFit["left"] = [];
  const use = days.filter((d) => {
    const why = leftOut(d);
    if (why) left.push({ day: d.day, why });
    return !why;
  });
  const out: LaserFit = { days: days.length, used: use.length, left, handling: null, both: null, propose: null, why: "" };
  if (use.length < 2) {
    out.why = `Only ${use.length} usable day${use.length === 1 ? "" : "s"}: at least ${MIN_DAYS} are needed.`;
    return out;
  }
  const y = use.map((d) => d.workMin - d.stopMin - d.pierceMin);
  const s = use.map((d) => d.sheets), t = use.map((d) => d.cutMin);
  const n = use.length;

  // handling, the setting held at Plant setup's
  const k = (now.speedPct ?? 100) / 100;
  const r = y.map((v, i) => v - t[i] / k);
  const ss = sum(s.map((x) => x * x));
  const h = sum(r.map((v, i) => v * s[i])) / ss;
  const seH = Math.sqrt(sum(r.map((v, i) => (v - h * s[i]) ** 2)) / (n - 1) / ss);
  const each = r.map((v, i) => v / s[i]);
  out.handling = { min: h, se: seH, low: Math.min(...each), high: Math.max(...each) };

  // both together: y = a·t + h·s, the setting = 1 / a
  const tt = sum(t.map((x) => x * x)), ts = sum(t.map((x, i) => x * s[i])), ty = sum(t.map((x, i) => x * y[i])), sy = sum(s.map((x, i) => x * y[i]));
  const det = tt * ss - ts * ts;
  if (n >= 3 && det > 1e-9 * tt * ss) {
    const a = (ty * ss - ts * sy) / det, hb = (tt * sy - ts * ty) / det;
    const v = sum(y.map((yy, i) => (yy - a * t[i] - hb * s[i]) ** 2)) / (n - 2);
    const seA = Math.sqrt(v * ss / det), seHb = Math.sqrt(v * tt / det);
    if (a > 0) out.both = { speedPct: 100 / a, handlingMin: hb, seSpeedPct: (100 * seA) / (a * a), seHandlingMin: seHb };
  }

  if (n < MIN_DAYS) {
    out.why = `${n} usable days: at least ${MIN_DAYS} are needed before a figure is proposed.`;
    return out;
  }
  const b = out.both;
  const speedHolds = b && b.handlingMin > 0 && b.speedPct <= MAX_SPEED_PCT && b.seSpeedPct <= MAX_REL_SE_SPEED * b.speedPct
    && b.seHandlingMin <= MAX_REL_SE_HANDLING * b.handlingMin && Math.abs(b.speedPct - (now.speedPct ?? 100)) >= MIN_SPEED_STEP;
  if (!speedHolds && h <= 0) {
    out.why = "At the speed setting in Plant setup the pieces alone take the whole day: no time is left for handling. The setting, the papers or the shift hours read wrong.";
    return out;
  }
  if (!speedHolds && seH > MAX_REL_SE_HANDLING * h) {
    out.why = `The days disagree too much (handling ${round(h, 0.5)} ± ${round(seH, 0.5)} min a sheet): more days are needed.`;
    return out;
  }
  const pick = speedHolds ? { speedPct: round(b.speedPct, 1), handlingMin: round(b.handlingMin, 0.5) } : { speedPct: now.speedPct, handlingMin: round(h, 0.5) };
  if (pick.handlingMin <= 0) {
    out.why = `The days give ${round(speedHolds ? b.handlingMin : h, 0.05)} min a sheet: under half a minute, nothing to put in Plant setup.`;
    return out;
  }
  if (pick.handlingMin > MAX_HANDLING_MIN) {
    out.why = `${pick.handlingMin} min a sheet is more than Plant setup takes (${MAX_HANDLING_MIN}): the papers or the shift hours read wrong.`;
    return out;
  }
  if (pick.speedPct === now.speedPct && now.handlingMin !== null && Math.abs(pick.handlingMin - now.handlingMin) < 0.5) {
    out.why = "Plant setup already holds what the days say.";
    return out;
  }
  out.propose = pick;
  out.why = speedHolds ? "The days pin down both the speed setting and the handling." : "The handling per sheet, with the speed setting kept as it is.";
  return out;
}

/** How a laser's time went over its usable days (#628 phase 5, laser utilisation): its worked minutes, the stops, the
 *  minutes its pieces take by the Plant setup figures (cut at the speed setting + pierces + sheets × handling), and two
 *  shares: availability = (worked − stops) ÷ worked, utilisation = the pieces' minutes ÷ (worked − stops). The days the
 *  fit leaves out (no attendance, too many untimed rows) are left out here too. Null when no day is usable. */
export interface LaserUse { days: number; workMin: number; stopMin: number; busyMin: number; availability: number; utilisation: number }

export function laserUse(days: readonly LaserDay[], now: LaserSetting): LaserUse | null {
  const use = days.filter((d) => !leftOut(d));
  const workMin = sum(use.map((d) => d.workMin));
  if (use.length === 0 || workMin <= 0) return null;
  const k = (now.speedPct ?? 100) / 100, h = now.handlingMin ?? 0;
  const stopMin = sum(use.map((d) => d.stopMin)), busyMin = sum(use.map((d) => d.cutMin / k + d.pierceMin + d.sheets * h));
  const up = workMin - stopMin;
  return { days: use.length, workMin, stopMin, busyMin, availability: up / workMin, utilisation: up > 0 ? busyMin / up : 0 };
}
