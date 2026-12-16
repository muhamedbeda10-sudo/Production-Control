// The production report as the assistant reads it (lib/server/ai/tools/productionReport.ts): pure, so the screen lock
// (screenLock.ts) pins it like the screens.
import { shownText } from "./days";
import { delayedExtras } from "./paperChecks";
import type { Cell, Grid, TrackOutput } from "./engine";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { formatPercent } from "@/lib/domain/format";
import type { FactShiftWord, ShiftFacts } from "./facts";

/** Each plan's name, as the assistant names it. */
const PLAN_NAME = { TX: "Transformers", LV: "LV panels (USS / PSS)", MB: "Meter boxes" } as const;
const PLANS = ["TX", "LV", "MB"] as const;

export const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
export type Part = (typeof PARTS)[number];

/** A view's rows as the screen shows its cells (a link is its shown text), trailing blanks off, blank rows dropped. */
export function shownRows(rows: Grid): string[][] {
  return rows.flatMap((r) => {
    const c = r.map(shownText);
    while (c.length && c[c.length - 1] === "") c.pop();
    return c.length ? [c] : [];
  });
}

/** The report day's shift figures the assistant reads (#1104): the facts of the shift asked ('' = Day + Night). */
export type ShiftFactsView = Pick<ShiftFacts, "shift" | "summary" | "stages" | "machines" | "attendance"> & { depts: (Omit<ShiftFacts["depts"][number], "group"> & { group: string })[] };

/** The Dashboard from the engine's own numbers (not its laid-out tiles): per line the plan to date (the whole day's run)
 *  and the shift's complete units against the target, then the report day itself (pieces per stage, machines, log,
 *  supply, workers) from the shift's facts. */
export function dashboardOf(out: TrackOutput, sf: ShiftFactsView) {
  const { day } = out.result.dashboard;
  const lines = PLANS.map((key) => {
    const l = day.lines[key], line = PLAN_NAME[key];
    return l.none ? { line, orders: 0 } : {
      line, plannedUnits: l.req, doneUnits: l.dn, remainingUnits: l.left,
      achievement: l.req ? formatPercent((l.ach ?? l.dn ?? 0) / l.req) : "0%",
      mos: l.nMO, openMos: l.open, delayedMos: l.del, notLateMos: l.prog, finishedMos: l.done,
      reportDay: { completeUnits: sf.shift === "Day" ? l.mkD : sf.shift === "Night" ? l.mkN : l.mk, targetPerDay: l.tg },
    };
  });
  const stages = Object.fromEntries(sf.stages.map((x) => [x.stage, { pieces: x.pieces, day: x.dayPieces, night: x.nightPieces }]));
  const att = (area: string) => sf.attendance.filter((a) => a.area === area).reduce((t, a) => [t[0] + a.present, t[1] + a.absent], [0, 0]);
  const m = sf.summary;
  return {
    title: shiftTitle(out.dash.top, sf.shift), lines,
    reportDay: { stages, machinesWorked: m.machines, logEntries: m.entries, logEntriesWithIssues: m.issues, suppliedToArea2: m.supplied, workersPresent: { TR: att("TR"), LV: att("LV") } },
  };
}

/** The whole day's Dashboard title for the shift asked (as the engine titles a shift's run). */
const shiftTitle = (top: string, shift: FactShiftWord) => (shift ? top.replace(/   ·   day \+ night$/, `   ·   ${shift} shift`) : top);

/** Whether the reader sees a line's Plan Tracker (all lines when not given). */
export type SeesLine = (line: ProductLine) => boolean;

/** The line whose Plan Tracker shows each plan of the Dashboard (ADR 0026: three lines). */
const PLAN_LINE = { TX: "TR", LV: "LV", MB: "MB" } as const satisfies Record<(typeof PLANS)[number], ProductLine>;

/** A row's kind (its first cell), banded rows (lower case) read as their kind. */
const kind = (r: readonly Cell[]) => String(r[0] ?? "").toUpperCase();
/** A row that lays a list out (section, header, blank, none, totals) rather than one record of it. */
const LAYOUT = new Set(["S", "SA", "H", "HA", "E", "N", "T", "Z", "M"]);
const isRecord = (r: readonly Cell[]) => !LAYOUT.has(kind(r));
/** A record whose line cell (at `col`) names a line the reader does not see goes; layout rows and lineless records stay. */
const onLines = (rows: Grid, col: number, sees: SeesLine): Grid =>
  rows.filter((r) => { const l = isRecord(r) ? screenLineOf(r[col]) : null; return !l || sees(l); });

/** The Delayed MOs on the reader's lines: the list (line cell 3; up to its first blank row — the FOR REVIEW log rows
 *  under it carry no line), the TX supplied with no painting record (the transformers' alone) and the stages recorded
 *  below a later one (line cell 3; its title's all-lines totals dropped), each saying "none" when nothing is left. */
function delayedOn(out: TrackOutput, sees: SeesLine) {
  const end = out.dl.rows.findIndex((r) => kind(r) === "E");
  const list = onLines(end < 0 ? out.dl.rows : out.dl.rows.slice(0, end), 3, sees), count = list.filter(isRecord).length;
  if (!count && !list.some((r) => kind(r) === "N")) list.push(["N", "No delayed MOs"]);
  const below = onLines(out.result.papers.belowRows, 3, sees);
  const belowLeft = !below.length ? [] : [["S", "RECORDED BELOW A LATER STAGE"], ...(below.some(isRecord) ? below.slice(1) : [["N", "No stage is recorded below a later one"]])];
  return { count, title: `${count} delayed MOs`, rows: [...list, ...delayedExtras(out, { supplied: sees("TR") ? undefined : [], belowRows: belowLeft })] };
}

/** The attendance area of a line's departments (LV and MB share one paper). */
const AREA_OF: Record<ProductLine, string> = { TR: "TR", LV: "LV", MB: "LV" };

/** The machine logs of the shift on the reader's lines (#1104: the shift's facts, a row per machine x line x FG / BoM x
 *  MO x part #), with the machines worked and the pieces of the shift asked (both when Day + Night) in the title. */
function machinesOf(sf: ShiftFactsView, sees: SeesLine | null) {
  const rows = sf.machines.filter((m) => { const l = screenLineOf(m.line); return !sees || !l || sees(l); });
  const worked = new Set(rows.map((m) => m.machine)), day = rows.reduce((t, m) => t + m.dayPcs, 0), night = rows.reduce((t, m) => t + m.nightPcs, 0);
  return {
    title: `${worked.size} machines / stations worked${sf.shift !== "Night" ? `   ·   Day ${day} pcs` : ""}${sf.shift !== "Day" ? `   ·   Night ${night} pcs` : ""}`,
    rows: rows.map((m) => ({
      stage: m.stage, machine: m.machine, line: m.line, fgBom: m.fgBom, mo: m.mo, component: m.part, parts: m.partNames ?? (m.parts || "whole"),
      day: m.dayPcs, night: m.nightPcs, total: m.dayPcs + m.nightPcs,
    })),
  };
}

/** The Daily report's department cells of the shift on the reader's lines (#1104: the shift's facts), and the
 *  attendance beside them for whom sees Shifts. */
function departmentsOf(sf: ShiftFactsView, sees: SeesLine | null, attendance: boolean) {
  const lineOf = (g: string) => PLAN_LINE[g as (typeof PLANS)[number]] ?? null;
  const rows = sf.depts.filter((d) => { const l = lineOf(d.group); return !sees || !l || sees(l); }).map((d) => ({
    line: lineOf(d.group), dept: d.dept, component: d.label, made: d.shownNum ?? d.shownText, units: d.units, pieces: d.pieces || null, targetPerDay: d.target, achieved: d.achieved === null ? null : formatPercent(d.achieved),
  }));
  if (!attendance) return { rows };
  const areas = new Set(PRODUCT_LINES.filter((l) => !sees || sees(l)).map((l) => AREA_OF[l]));
  return { rows, attendance: sf.attendance.filter((a) => areas.has(a.area)) };
}

/** The parts asked for, in PARTS order. `attendance: false` (Shifts hidden from the reader) leaves the workers out of
 *  the dashboard and the attendance out of the departments' table; `seesLine` (the reader's Plan Trackers, audit SCR-3)
 *  keeps the dashboard's lines, the Delayed MOs, the machine logs and the departments to the lines the reader sees. */
export function reportParts(out: TrackOutput, sf: ShiftFactsView, want: ReadonlySet<Part>, { attendance = true, seesLine }: { attendance?: boolean; seesLine?: SeesLine } = {}): Partial<Record<Part, unknown>> {
  const view = (rows: Grid, top: unknown) => ({ title: (typeof top === "string" && top) || undefined, rows: shownRows(rows) });
  // every line seen: the screens' own rows, as the screen lock pins them
  const sees = seesLine && !PRODUCT_LINES.every(seesLine) ? seesLine : null;
  const read: Record<Part, () => unknown> = {
    dashboard: () => {
      const d = dashboardOf(out, sf);
      // the report day's pieces, machines, log and supply are every line's at once: only for whom sees every line
      if (sees) return { title: d.title, lines: d.lines.filter((_, i) => sees(PLAN_LINE[PLANS[i]])) };
      if (attendance) return d;
      const reportDay: Partial<typeof d.reportDay> = { ...d.reportDay };
      delete reportDay.workersPresent;
      return { ...d, reportDay };
    },
    // the Delayed MOs tab + what Paper gaps lists (D208)
    delayed: () => {
      const d = sees ? delayedOn(out, sees) : { count: out.dl.n, title: out.dl.top, rows: [...out.dl.rows, ...delayedExtras(out)] };
      return { count: d.count, ...view(d.rows, d.title) };
    },
    machines: () => machinesOf(sf, sees),
    departments: () => departmentsOf(sf, sees, attendance),
  };
  return Object.fromEntries(PARTS.filter((p) => want.has(p)).map((p) => [p, read[p]()]));
}
