import type { Cell, DashHeatRow, DashLine, TrackOutput } from "./engine";
import { cellNum as num, cellNumber as share } from "./cells";

// The Dashboard page (Beda 09-12 17:23: its own page, the sheet Dashboard's concept in the app's look, every figure a
// link): the engine's Dashboard figures by name (out.result.dashboard) read into the page's figures. A plan month picked =
// the plan blocks of the MOs planned in that month only (D120); the report day's figures stay the day's.

export type { DashLine };
export const DASH_LINES: readonly { key: DashLine; name: string }[] = [
  { key: "TX", name: "Transformers" },
  { key: "LV", name: "LV panels" },
  { key: "MB", name: "Meter boxes" },
];
export const DASH_STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"] as const;
/** The making stages the report day counts pieces at, with their done-word. */
export const DAY_STEPS = [["Cutting", "cut"], ["Bending", "bent"], ["Welding", "welded"], ["Painting", "painted"]] as const;
/** The Plan Tracker's Dept pick behind a Dashboard stage: the transformers' departments, the panels' and meter boxes'
 *  (their Weld column rides with Bending, as on the tracker); "" where the line has no such column. */
export function trackerStagePick(line: DashLine, stage: string): string {
  const s = stage.toLowerCase();
  if (line === "TX") return s.startsWith("cut") || s.startsWith("bend") ? "Cut" : s.startsWith("weld") ? "Welding" : s.startsWith("paint") ? "Painting" : s.startsWith("deliver") ? "Delivered" : "";
  return s.startsWith("cut") || s.startsWith("punch") ? "Punching" : s.startsWith("bend") || s.startsWith("weld") ? "Bending" : s.startsWith("paint") ? "Painting" : "";
}
export interface DashLineView {
  key: DashLine; name: string; none: boolean;
  planned: number; mos: number; open: number; done: number; remaining: number; achievement: number | null;
  /** Whole units done ÷ planned: the share of units complete, apart from the components' achievement (#782). */
  complete: number | null;
  delayed: number; inProgress: number; finished: number;
  madeToday: number; madeDay: number; madeNight: number; target: number;
}
export interface DashStage { share: number | null; text: string }
export interface DashHeatView { line: DashLine; rows: { name: string; cells: (number | null)[] }[]; stages: string[] }
export interface DashDelayed { key: DashLine; mo: string; soi: string; line: string; planned: number; done: number; left: number; due: string; daysLate: number | null; achieved: number | null; product: string; why: string; open: string }
export interface DashView {
  month: string | null;
  lines: DashLineView[];
  stages: { line: DashLine; name: string; cells: DashStage[] }[];
  heat: DashHeatView[];
  delayed: DashDelayed[];
  day: { machines: number; entries: number; issues: number; pcs: Record<string, number>; pcsDay: Record<string, number>; pcsNight: Record<string, number>; weldSteps: number; supplied: number; mtrLines: number; present: number; presentTR: number; presentLV: number; absent: number };
}

const str = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c));

/** The plan months the Dashboard can show ('Dec-2026', 'Nov-2026'), newest first. */
export function dashMonths(out: TrackOutput, sort: (labels: string[]) => string[]): string[] {
  return sort(Object.keys(out.result.dashboard.months));
}

/** All delayed MOs of the view, the lines' Delayed tiles added up (= the engine's delayed count); the list below
 *  them holds the oldest DASH_DEL only (#274). */
export function delayedCount(v: Pick<DashView, "lines">): number {
  return v.lines.reduce((s, l) => s + l.delayed, 0);
}

export function dashView(out: TrackOutput, month: string | null): DashView {
  const { day: dayScope, months, today } = out.result.dashboard;
  const scope = (month && months[month]) || dayScope;
  const lines = DASH_LINES.map(({ key, name }): DashLineView => {
    const L = scope.lines[key], day = dayScope.lines[key];
    const planned = L.req, made = month ? L : day; // made on the report day: of the picked month's MOs when a month is picked
    return {
      key, name, none: L.none || planned === 0,
      planned, mos: L.nMO, open: L.open, done: L.dn, remaining: L.left,
      achievement: planned > 0 ? (L.ach ?? L.dn) / planned : null, // the scope's achieved units (or done) over planned
      complete: planned > 0 ? L.dn / planned : null,
      delayed: L.del, inProgress: L.prog, finished: L.done,
      madeToday: made.mk, madeDay: made.mkD, madeNight: made.mkN,
      target: num(today.target[key]),
    };
  });
  const stages = DASH_LINES.map(({ key }) => scope.stages[key])
    .map((r) => ({ line: r.line, name: r.name, cells: r.cells.map((c) => ({ share: share(c.share), text: c.text })) }))
    .filter((s) => s.name);
  const heatOf = (line: DashLine, rows: DashHeatRow[], stages: string[]): DashHeatView => ({
    line, stages, rows: rows.filter((r) => r.name).map((r) => ({ name: r.name, cells: stages.map((_, k) => share(r.cells[k])) })),
  });
  const heat = [
    heatOf("TX", scope.heat.TX, ["Cut", "Bend", "Weld", "Paint", "Delivery"]),
    heatOf("MB", scope.heat.MB, ["Cut", "Bend", "Weld", "Paint"]),
    heatOf("LV", scope.heat.LV, ["Cut", "Bend", "Weld", "Paint"]),
  ].filter((h) => h.rows.length);
  const delayed: DashDelayed[] = scope.delayed.mos.filter((m) => m.mo).map((m) => ({
    key: m.key, mo: m.mo, soi: str(m.soi), line: str(m.line), planned: m.planned, done: m.done, left: m.remaining, due: m.due,
    daysLate: typeof m.daysLate === "number" ? m.daysLate : null, achieved: share(m.achievement), product: m.product, why: m.why, open: m.open,
  }));
  const sh = (s: string, k: 0 | 1) => today.pcsByShift[s]?.[k] ?? 0;
  return {
    month, lines, stages, heat, delayed,
    day: {
      machines: today.machines, entries: today.entries, issues: today.issues, pcs: today.pcs,
      pcsDay: Object.fromEntries(DAY_STEPS.map(([s]) => [s, sh(s, 0)])), pcsNight: Object.fromEntries(DAY_STEPS.map(([s]) => [s, sh(s, 1)])),
      weldSteps: today.weldSteps, supplied: today.supplied, mtrLines: today.mtrLines,
      present: today.att.TR[0] + today.att.LV[0], presentTR: today.att.TR[0], presentLV: today.att.LV[0], absent: today.att.TR[1] + today.att.LV[1],
    },
  };
}
