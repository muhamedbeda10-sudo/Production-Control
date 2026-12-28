// A panel project's cut units from the runs of its cutting programs (ADR 0150): the units each slot (date, Day before
// Night) completes, as effects on Cutting of every component the project's orders cut there.
import { programsState, projectOf, projectsOf, type Project } from "../../domain/rules/cuttingPrograms";
import type { CutPrograms, Effect, LogRow, LogExtra, Order, OrderStage, ReportDay } from "./types";
import { eq, isNum, lc, str, col, type Cell } from "./values";
import { PLAN } from "./layout";
import { isoDay } from "./dates";
import { slotOf } from "./stages";
import type { TrackSettings } from "./inputs/tables";

export interface ProgramUnitsOfDeps extends ReportDay {
  calc: OrderStage[];
  programs: TrackSettings["programs"];
  log: LogRow[];
  logX: LogExtra[];
}

export function programUnitsOf({ RD, rdNum, calc, programs, log, logX }: ProgramUnitsOfDeps) {
  const projects = projectsOf(programs ?? []);
  const cutsOf: Record<string, OrderStage[]> = {};
  if (projects.size) calc.forEach(function (c) { if (c.order.tab === "LV" && eq(c.stage, "Cutting")) (cutsOf[lc(str(c.fg))] = cutsOf[lc(str(c.fg))] || []).push(c); });
  const runs = new Map<Project, { fg: Cell; line: Cell; rows: number[]; said: number[] }>();
  function at(p: Project, fg: Cell, line: Cell) { let r = runs.get(p); if (!r) runs.set(p, r = { fg, line, rows: [], said: [] }); return r; }

  /** What a Cutting row of a panel is on its day (ISO): runs of its project's programs, whole units kept to compare, or
   *  neither (no list, before its first day, work that is no program and no component). */
  function read(fg: Cell, stage: Cell, part: Cell, iso: string): { project: Project; of: number[]; parts: Cell[] } | "compared" | null {
    const project = eq(stage, "Cutting") ? projectOf(projects, fg) : undefined, cuts = project && cutsOf[lc(str(fg))];
    if (!project || !cuts || !iso || iso < project.from) return null;
    const of = project.named(part), parts = cuts.map(function (c) { return c.part; }).filter(function (x, i, a) { return a.findIndex(function (y) { return eq(x, y); }) === i; });
    return of.length ? { project, of, parts } : parts.some(function (x) { return eq(x, part); }) ? "compared" : null;
  }
  function take(i: number, line: Cell) { const x = logX[i]; if (x.programs) at(x.programs.project, log[i].fg, line).rows.push(i); }
  function compare(i: number, line: Cell) { const p = projectOf(projects, log[i].fg); if (p) at(p, log[i].fg, line).said.push(i); }

  function through(p: Project, rows: number[], slot: number) {
    return programsState(p.programs.length, rows.flatMap(function (i) { const s = slotOf(log[i]), q = log[i].qty; return s === null || s > slot || !isNum(q) ? [] : [{ of: logX[i].programs!.of, runs: q }]; }));
  }
  const slots = (rows: number[]) => [...new Set(rows.flatMap(function (i) { const s = slotOf(log[i]); return s === null ? [] : [s]; }))].sort(function (a, b) { return a - b; });
  /** The units each slot completes, on the order its last paper names (none named: the project's orders, oldest first). */
  function steps(push: (e: Effect) => void) {
    runs.forEach(function (r, p) {
      let was = 0;
      slots(r.rows).forEach(function (s) {
        const units = through(p, r.rows, s).units, here = r.rows.filter(function (i) { return slotOf(log[i]) === s; }), made = units - was;
        was = units;
        if (!made) return;
        const pin = here.map(function (i) { return logX[i].pinMO; }).filter(Boolean).at(-1) ?? "";
        logX[here[0]].programs!.parts.forEach(function (part, k) { // the papers are placed once, by the first component
          push({ date: Math.floor(s / 2), shift: s % 2 ? "Night" : "Day", stage: "Cutting", fg: r.fg, part, qty: made, line: r.line, pinMO: pin, pinBOM: "", programs: true, mirrored: k > 0, rows: here });
        });
      });
    });
  }
  /** Each project with an order on the plan, from its list's first day, through the report day. */
  function states(): CutPrograms[] {
    const end = rdNum ? RD * 2 + 1 : Infinity;
    return [...projects.values()].flatMap(function (p) {
      const cuts = cutsOf[lc(p.fg)] || [], r = runs.get(p) ?? { rows: [], said: [] };
      if (!cuts.length || (rdNum && isoDay(RD) < p.from)) return [];
      const rows = r.rows.filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= end; }), said = r.said.filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= end; });
      const st = through(p, rows, end), lacks = new Set(st.lacking), days = [...new Set(slots([...rows, ...said]).map(function (s) { return Math.floor(s / 2); }))];
      const mos = [...new Set(cuts.map(function (c) { return moOf(c.order); }))];
      return [{
        fg: str(cuts[0].fg), line: str(cuts[0].order.lineLabel), from: p.from, units: st.units, mos,
        programs: p.programs.map(function (x, i) { return { no: x.no, name: x.name, thickness: x.thickness, minutes: x.minutes, machine: x.machine, runs: st.runs[i], lacking: lacks.has(i) }; }),
        days: days.map(function (d) { return { day: d, units: through(p, rows, d * 2 + 1).units - through(p, rows, d * 2 - 1).units, said: saidOn(said, d) }; }),
      }];
    });
  }
  /** The whole units a day's papers wrote: a unit is written once a component, so the component written most. */
  function saidOn(rows: number[], day: number): number | null {
    const by: Record<string, number> = {};
    rows.forEach(function (i) { const r = log[i]; if (isNum(r.date) && Math.floor(r.date) === day && isNum(r.qty)) by[lc(str(r.part))] = (by[lc(str(r.part))] || 0) + r.qty; });
    const all = Object.values(by);
    return all.length ? Math.max(...all) : null;
  }
  return { read, take, compare, steps, states };
}
const moOf = (o: Order) => str(col(o.row, PLAN[o.tab].mo));
