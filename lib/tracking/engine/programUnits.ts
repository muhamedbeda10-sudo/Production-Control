// A panel project's cut units from the runs of its cutting programs (ADR 0150): the units each slot (date, Day before
// Night) completes, as effects on Cutting of every component the project's orders cut there.
import { programsState, projectOf, projectsOf, type Project } from "../../domain/rules/cuttingPrograms";
import type { CutPrograms, Effect, LogRow, LogExtra, Order, OrderStage, Placed, ReportDay } from "./types";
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
  const cutsOf = new Map<Project, OrderStage[]>(), given = new Map<Project, Effect[]>();
  if (projects.size) calc.forEach(function (c) { const p = c.order.tab === "LV" && eq(c.stage, "Cutting") ? projectOf(projects, c.fg) : undefined; if (p) cutsOf.set(p, [...(cutsOf.get(p) ?? []), c]); });
  const runs = new Map<Project, { fg: Cell; line: Cell; rows: number[]; said: number[] }>();
  function at(p: Project, fg: Cell, line: Cell) { let r = runs.get(p); if (!r) runs.set(p, r = { fg, line, rows: [], said: [] }); return r; }

  /** What a Cutting row of a panel is on its day (ISO): runs of its project's programs, whole units kept to compare, or
   *  neither (no list, before its first day, work that is no program and no component). */
  function read(fg: Cell, stage: Cell, part: Cell, iso: string): { project: Project; of: number[]; parts: Cell[] } | "compared" | null {
    const project = eq(stage, "Cutting") ? projectOf(projects, fg) : undefined, cuts = project && cutsOf.get(project);
    if (!project || !cuts || !iso || iso < project.from) return null;
    const of = project.named(part), parts = cuts.map(function (c) { return c.part; }).filter(function (x, i, a) { return a.findIndex(function (y) { return eq(x, y); }) === i; });
    return of.length ? { project, of, parts } : parts.some(function (x) { return eq(x, part); }) ? "compared" : null;
  }
  function take(i: number, line: Cell) { const x = logX[i]; if (x.programs) at(x.programs.project, log[i].fg, line).rows.push(i); }
  /** A row by Parts # writes pieces, not units: it is in no comparison either. */
  function compare(i: number, line: Cell) { const p = projectOf(projects, log[i].fg); if (p && !logX[i].partNos.length) at(p, log[i].fg, line).said.push(i); }

  function through(p: Project, rows: number[], slot: number) {
    return programsState(p.programs.length, rows.flatMap(function (i) { const s = slotOf(log[i]), q = log[i].qty; return s === null || s > slot || !isNum(q) ? [] : [{ of: logX[i].programs!.of, runs: q }]; }));
  }
  const slots = (rows: number[]) => [...new Set(rows.flatMap(function (i) { const s = slotOf(log[i]); return s === null ? [] : [s]; }))].sort(function (a, b) { return a - b; });
  /** The units each slot completes. An order has those its own papers' runs make, from any slot up to this one; what only
   *  the papers of several orders together complete goes on the order the last one names (none: the project's, oldest first). */
  function steps(push: (e: Effect) => void) {
    runs.forEach(function (r, p) {
      const has = new Map<string, number>(), pinOf = (i: number) => logX[i].pinMO; let was = 0;
      given.set(p, []);
      slots(r.rows).forEach(function (s) {
        const units = through(p, r.rows, s).units, here = r.rows.filter(function (i) { return slotOf(log[i]) === s; }), made = units - was;
        was = units;
        if (!made) return;
        const upTo = r.rows.filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= s; }), pins = [...new Set([...here, ...upTo].map(pinOf))], last = here.map(pinOf).filter(Boolean).at(-1) ?? "", on = new Map<string, number>(); let left = made;
        pins.forEach(function (pin) {
          const own = through(p, upTo.filter(function (i) { return pinOf(i) === pin; }), s).units, n = Math.min(left, Math.max(0, own - (has.get(pin) ?? 0)));
          if (n) on.set(pin, n); left -= n;
        });
        if (left) on.set(last, (on.get(last) ?? 0) + left);
        // each paper stands under its own order's units, one whose order completed none under the last one's; units no
        // paper of this slot is of stand beside the first (the same rows, so what is not placed is counted once)
        const rowsOf = new Map([...on.keys()].map(function (pin): [string, number[]] { return [pin, []]; })), rest = on.has(last) ? last : [...on.keys()][0];
        here.forEach(function (i) { rowsOf.get(on.has(pinOf(i)) ? pinOf(i) : rest)!.push(i); });
        const first = [...rowsOf.values()].find(function (x) { return x.length; })!;
        rowsOf.forEach(function (x, pin) { if (!x.length) rowsOf.set(pin, first); });
        on.forEach(function (n, pin) {
          has.set(pin, (has.get(pin) ?? 0) + n);
          const rows = rowsOf.get(pin)!;
          logX[here[0]].programs!.parts.forEach(function (part, k) { // the papers are placed once, by the first component
            const e: Effect = { date: Math.floor(s / 2), shift: s % 2 ? "Night" : "Day", stage: "Cutting", fg: r.fg, part, qty: n, line: r.line, pinMO: pin, pinBOM: "", programs: true, mirrored: k > 0, rows };
            push(e); if (!k) given.get(p)!.push(e);
          });
        });
      });
    });
  }
  /** Each project with an order on the plan, from its list's first day, through the report day. */
  function states(placedRow: readonly (Placed | null)[]): CutPrograms[] {
    const end = rdNum ? RD * 2 + 1 : Infinity;
    return [...projects.values()].flatMap(function (p) {
      const cuts = cutsOf.get(p) ?? [], r = runs.get(p) ?? { rows: [], said: [] };
      if (!cuts.length || (rdNum && isoDay(RD) < p.from)) return [];
      const rows = r.rows.filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= end; }), said = r.said.filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= end; });
      const st = through(p, rows, end), lacks = new Set(st.lacking), days = [...new Set(slots([...rows, ...said]).map(function (s) { return Math.floor(s / 2); }))];
      const mos = [...new Set(cuts.map(function (c) { return moOf(c.order); }))];
      return [{
        fg: str(cuts[0].fg), line: str(cuts[0].order.lineLabel), from: p.from, units: st.units, mos,
        over: [...new Set((given.get(p) ?? []).map(function (e) { return e.rows![0]; }))].filter(function (i) { return (slotOf(log[i]) ?? Infinity) <= end; }).reduce(function (n, i) { return n + (placedRow[i]?.notPlaced ?? 0); }, 0),
        written: [...new Set(r.rows.map(function (i) { return str(log[i].part); }))],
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
