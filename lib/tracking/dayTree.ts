// A day's production as a tree (#1398): each BoM worked on, its components, the parts the papers made of them, the whole
// units those came to and what the next unit still waits for. The rows are the recorded ones with the engine's own
// verdict on where their pieces went (rowPlaces.ts), the units the day's facts, what is missing the order page's own
// (orderNeeds.ts); nothing is counted a second time. Pure.
import { componentName } from "@/lib/domain/componentName";
import { sameComponent } from "@/lib/domain/orderList";
import { partNos, recordedPieces } from "@/lib/domain/rules/partNumbers";
import { planStageOf } from "@/lib/domain/rules/routing";
import type { ProductLine } from "@/lib/domain/lines";
import { madeOf, paperOf, PAPERS_KEPT, type TreePaper } from "./bomTree";
import type { NeedRow, NeedStage } from "./orderNeeds";
import { nameOf } from "./orderSays";
import type { LogEntry } from "./recordingLog";
import type { Went } from "./rowPlaces";
import { partedBy, sumWent } from "./rowPlaces";

/** Units of a component a day took through a stage, off the day's facts. */
export interface DayMade { line: string; bom: string; component: string; stage: string; units: number }
export interface DayPart { id: string; no: number | null; name: string; pieces: number; stages: string[]; went: Record<Went, number>; papers: TreePaper[]; paperRows: number }
/** What one machine made on a shift, on one paper: its rows of the component at a station together. */
export interface DayWork { /** The first of its rows. */ id: number; machine: string; shift: string; recording: number | null; pieces: number; /** Where that row stands on the paper. */ place: LogEntry["place"] | null }
/** What the next whole unit still waits for at its first open stage. */
export interface DayLack { no: string; name: string; short: number; done: number; plan: number }
export interface DayComponent {
  key: string; name: string;
  /** Stage by stage: the pieces the papers wrote and the whole units they came to. */ stages: { stage: string; pieces: number; units: number; /** No unit stands here and none is missing: a step inside another stage, or units the day gave another stage or order. */ step: boolean; /** Who made them. */ work: DayWork[] }[];
  parts: DayPart[]; went: Record<Went, number>; pieces: number;
  /** To date, on every order of the BoM. */ need: number; made: number; holds: NeedStage | null; lacks: DayLack[];
}
export interface DayBom { key: string; line: ProductLine; bom: string; ordered: number; finished: number; pieces: number; units: number; components: DayComponent[] }
export interface DayTree { day: string; boms: DayBom[]; /** Rows with no BoM or FG: standard parts and the like. */ standard: { line: ProductLine; name: string; pieces: number; stage: string; papers: TreePaper[] }[]; /** Work outside the plans, a line at a time: it is no part of a BoM. */ extra: { line: ProductLine; rows: number; pieces: number }[] }

export interface DayTreeIn { day: string; rows: readonly LogEntry[]; made: readonly DayMade[]; needs: ReadonlyMap<string, { ordered: number; finished: number; needs: readonly NeedRow[] }>; /** A row's BoM and its line: written on it, else of the order it was placed on. */ bomOf: (e: LogEntry) => { line: ProductLine; bom: string };
  /** Of a panel project counted by its cutting programs (ADR 0150): the row is a program's runs, or whole units its paper wrote beside them, only compared. */ programOf?: (e: LogEntry) => "run" | "said" | null;
  /** What the next unit of such a BoM still waits for, by its key. */ programLacks?: ReadonlyMap<string, DayLack[]> }

/** The branch the programs of a project stand on together: they cut the whole unit, not one component. */
export const PROGRAMS = "Cutting programs";

export const dayKey = (line: string, bom: string) => `${line}|${bom.trim().toUpperCase()}`;
const piecesOf = (es: readonly LogEntry[]) => es.reduce((n, e) => n + (recordedPieces(e) ?? e.qty ?? 0), 0);
/** The rows of a station by machine, shift and paper, the most pieces first. */
const workOf = (rows: readonly LogEntry[]): DayWork[] => [...Map.groupBy(rows, (e) => `${e.machine}|${e.shift}|${e.recording ?? ""}`).values()]
  .map((es) => ({ id: es[0].id, machine: es[0].machine, shift: es[0].shift, recording: es[0].recording, pieces: piecesOf(es), place: es[0].place ?? null })).sort((x, y) => y.pieces - x.pieces);
const WENTS: readonly Went[] = ["orders", "waiting", "outside", "nothing", "step", "already"];
const STAGES = ["Cutting", "Pressing", "Bending", "Welding", "Grinding", "Shot Blasting", "Painting"];
const order = (s: string) => { const i = STAGES.findIndex((x) => x.toLowerCase() === s.toLowerCase()); return i < 0 ? STAGES.length : i; };

/** The parts the next whole unit waits for, at the first stage the component is short at. */
export function lacksOf(r: NeedRow | undefined): DayLack[] {
  if (!r?.holds) return [];
  return r.parts.flatMap((p) => { const c = p.cells[r.holds!]; return c && c.short > 0 ? [{ no: nameOf(p), name: p.label.replace(/^#\S+\s*/, ""), short: c.short, done: c.done, plan: c.plan }] : []; });
}

export function dayTreeOf(a: DayTreeIn): DayTree {
  const live = a.rows.filter((e) => !e.voided && e.extra === undefined), by = new Map<string, LogEntry[]>(), standard = new Map<string, LogEntry[]>();
  for (const e of live) {
    const { line, bom } = a.bomOf(e), to = bom ? by : standard, key = bom ? dayKey(line, bom) : `${e.line}|${e.part}|${e.stage}`;
    to.set(key, [...(to.get(key) ?? []), e]);
  }
  const boms = [...by].map(([key, rows]): DayBom => {
    const { line, bom } = a.bomOf(rows[0]), of = a.needs.get(key), made = a.made.filter((m) => dayKey(m.line, m.bom) === key);
    const cut = rows.filter((e) => a.programOf?.(e)), components = [...Map.groupBy(rows.filter((e) => !a.programOf?.(e)), (e) => componentName(e.part))].map(([name, own]): DayComponent => {
      const need = of?.needs.find((r) => sameComponent(r.name, name)), units = made.filter((m) => sameComponent(m.component, own[0].part));
      const papers = [...Map.groupBy(own, (e) => e.stage)].sort(([x], [y]) => order(x) - order(y)), slots = [...new Set(units.map((u) => u.stage))];
      // pressing and bending are one stage of the plan, and so are welding, grinding and (up to a day) stud welding: its
      // units stand once, on the papers that placed the most of them, as the engine read each paper's stage
      const slotOf = (e: LogEntry) => e.planStage || planStageOf(e.stage);
      const hostOf = new Map(slots.map((slot) => [slot, papers.map(([stage, es]) => ({ stage, mine: es.filter((e) => slotOf(e) === slot) })).filter((x) => x.mine.length > 0).map((x) => ({ stage: x.stage, on: x.mine.reduce((n, e) => n + (e.placedOn ?? []).reduce((k, p) => k + (p.units ?? 0), 0), 0) })).reduce<{ stage: string; on: number } | null>((best, x) => (!best || x.on >= best.on ? x : best), null)?.stage ?? null] as const));
      const stages = papers.map(([stage, es]) => {
        const n = units.filter((u) => hostOf.get(u.stage) === stage).reduce((k, u) => k + u.units, 0);
        return { stage, pieces: piecesOf(es), units: n, step: !n && es.every(settled), work: workOf(es) };
      });
      const parts = new Map<string, LogEntry[]>();
      for (const e of own) for (const n of partNos(e.partsNo) ?? []) parts.set(String(n), [...(parts.get(String(n)) ?? []), e]);
      return {
        key: `${key}|${name}`, name: need?.name ?? name, stages, went: sumWent(own), pieces: piecesOf(own),
        need: need?.need ?? 0, made: need ? need.need - need.left : 0, holds: need?.holds ?? null, lacks: lacksOf(need),
        parts: [...parts].map(([no, es]): DayPart => ({ id: `${key}|${name}|${no}`, no: Number(no), name: partName(es, Number(no)), pieces: madeOf(es), stages: [...new Set(es.map((e) => e.stage))], went: partWent(es, Number(no)), papers: es.map((e) => paperOf(e)).slice(0, PAPERS_KEPT), paperRows: es.length })).sort((x, y) => x.no! - y.no!),
      };
    }).concat(cut.length ? [programsOf(key, cut, a, made)] : []).sort((x, y) => y.pieces - x.pieces);
    return { key, line, bom, ordered: of?.ordered ?? 0, finished: of?.finished ?? 0, pieces: components.reduce((n, c) => n + c.pieces, 0), units: components.reduce((n, c) => n + Math.max(0, ...c.stages.map((s) => s.units)), 0), components };
  }).sort((x, y) => y.pieces - x.pieces);
  return { day: a.day, boms, standard: [...standard.values()].map((es) => ({ line: es[0].line, name: es[0].part || "No part name", stage: es[0].stage, pieces: piecesOf(es), papers: es.map((e) => paperOf(e)).slice(0, PAPERS_KEPT) })).sort((x, y) => y.pieces - x.pieces),
    extra: [...Map.groupBy(a.rows.filter((e) => !e.voided && e.extra !== undefined), (e) => e.line)].map(([line, es]) => ({ line, rows: es.length, pieces: es.reduce((n, e) => n + (e.qty ?? 0), 0) })) };
}

/** The day's program runs of a project as one branch: a leaf a program, the whole units they came to once, and the whole
 *  units a paper wrote as leaves of their own, in no sum. */
function programsOf(key: string, rows: readonly LogEntry[], a: DayTreeIn, made: readonly DayMade[]): DayComponent {
  const runs = rows.filter((e) => a.programOf!(e) === "run"), pieces = piecesOf(runs), units = Math.max(0, ...[...Map.groupBy(made.filter((m) => m.stage === "Cutting"), (m) => m.component).values()].map((ms) => ms.reduce((n, m) => n + m.units, 0)));
  const leaves = Map.groupBy(rows, (e) => (a.programOf!(e) === "said" ? `${componentName(e.part)}${e.partsNo ? ` parts ${e.partsNo}` : ", written as whole units"}: only compared` : e.part));
  return {
    key: `${key}|${PROGRAMS}`, name: PROGRAMS, stages: [{ stage: "Cutting", pieces, units, step: false, work: workOf(runs) }], went: sumWent(runs), pieces, need: 0, made: 0, holds: null, lacks: a.programLacks?.get(key) ?? [],
    parts: [...leaves].map(([name, es]): DayPart => ({ id: `${key}|${PROGRAMS}|${name}`, no: null, name, pieces: piecesOf(es), stages: ["Cutting"], went: sumWent(es), papers: es.map((e) => paperOf(e)).slice(0, PAPERS_KEPT), paperRows: es.length })).sort((x, y) => y.pieces - x.pieces),
  };
}

/** Nothing of the row still waits or stands outside. */
const settled = (e: LogEntry) => !!e.went && !e.went.waiting && !e.went.outside && !e.went.nothing;

/** Where one part's pieces went: a row of several parts gives each its share, and the shares add up to the row's. */
function partWent(rows: readonly LogEntry[], no: number): Record<Went, number> {
  return sumWent(rows.map((e) => { const nos = partNos(e.partsNo) ?? [], w = e.went; return !w || nos.length < 2 ? e : { ...e, went: { ...w, ...Object.fromEntries(WENTS.map((k) => [k, partedBy(w[k], nos.map(() => 1))[nos.indexOf(no)]])) } }; }));
}

/** A row placed on orders of several BoMs, as one row a BoM with its own share of the pieces; every other row as it is. */
export function byBom(e: LogEntry, bomOf: DayTreeIn["bomOf"]): LogEntry[] {
  const on = [...Map.groupBy(e.placedOn ?? [], (p) => { const at = bomOf({ ...e, placedOn: [p] }); return dayKey(at.line, at.bom); }).values()];
  if (on.length < 2) return [e];
  const weights = on.map((ps) => ps.reduce((n, p) => n + (p.units ?? 0), 0)), qty = partedBy(e.qty ?? 0, weights);
  const went = e.went && Object.fromEntries(WENTS.map((k) => [k, partedBy(e.went![k], weights)])) as Record<Went, number[]> | undefined;
  return on.map((placedOn, i) => ({ ...e, qty: e.qty === null ? null : qty[i], placedOn, went: e.went && went && { ...e.went, ...Object.fromEntries(WENTS.map((k) => [k, went[k][i]])) } }));
}

/** The part's name off the rows' own words ("3 Top plate · 5 Side wall"). */
function partName(rows: readonly LogEntry[], no: number): string {
  for (const e of rows) for (const w of (e.partsName ?? "").split(" · ")) { const m = /^(\d+)\s+(.+)$/.exec(w.trim()); if (m && Number(m[1]) === no) return m[2]; }
  return "";
}
