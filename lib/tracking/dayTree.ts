// A day's production as a tree (#1398): each BoM worked on, its components, the parts the papers made of them, the whole
// units those came to and what the next unit still waits for. The rows are the recorded ones with the engine's own
// verdict on where their pieces went (rowPlaces.ts), the units the day's facts, what is missing the order page's own
// (orderNeeds.ts); nothing is counted a second time. Pure.
import { componentName } from "@/lib/domain/componentName";
import { sameComponent } from "@/lib/domain/orderList";
import { partNos, recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { ProductLine } from "@/lib/domain/lines";
import { madeOf, PAPERS_KEPT, type TreePaper } from "./bomTree";
import type { NeedRow, NeedStage } from "./orderNeeds";
import { nameOf } from "./orderSays";
import type { LogEntry } from "./recordingLog";
import type { Went } from "./rowPlaces";
import { sumWent } from "./rowPlaces";

/** Units of a component a day took through a stage, off the day's facts. */
export interface DayMade { line: string; bom: string; component: string; stage: string; units: number }
export interface DayPart { id: string; no: number | null; name: string; pieces: number; stages: string[]; went: Record<Went, number>; papers: TreePaper[]; paperRows: number }
/** What one machine made on a shift, on one paper: its rows of the component at a station together. */
export interface DayWork { /** The first of its rows. */ id: number; machine: string; shift: string; recording: number | null; pieces: number; /** Where that row stands on the paper. */ place: LogEntry["place"] | null }
/** What the next whole unit still waits for at its first open stage. */
export interface DayLack { no: string; name: string; short: number; done: number; plan: number }
export interface DayComponent {
  key: string; name: string;
  /** Stage by stage: the pieces the papers wrote and the whole units they came to. */ stages: { stage: string; pieces: number; units: number; /** A step counted by another stage: it makes no unit of its own. */ step: boolean; /** Who made them. */ work: DayWork[] }[];
  parts: DayPart[]; went: Record<Went, number>; pieces: number;
  /** To date, on every order of the BoM. */ need: number; made: number; holds: NeedStage | null; lacks: DayLack[];
}
export interface DayBom { key: string; line: ProductLine; bom: string; ordered: number; finished: number; pieces: number; units: number; components: DayComponent[] }
export interface DayTree { day: string; boms: DayBom[]; /** Rows with no BoM or FG: standard parts and the like. */ standard: { name: string; pieces: number; stage: string; papers: TreePaper[] }[] }

export interface DayTreeIn { day: string; rows: readonly LogEntry[]; made: readonly DayMade[]; needs: ReadonlyMap<string, { ordered: number; finished: number; needs: readonly NeedRow[] }>; /** A row's BoM: written on it, else of the order it was placed on. */ bomOf: (e: LogEntry) => string }

export const dayKey = (line: string, bom: string) => `${line}|${bom.trim().toUpperCase()}`;
const paperOf = (e: LogEntry): TreePaper => ({ id: e.id, day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, pieces: e.qty ?? 0, recording: e.recording });
const piecesOf = (es: readonly LogEntry[]) => es.reduce((n, e) => n + (recordedPieces(e) ?? e.qty ?? 0), 0);
/** The rows of a station by machine, shift and paper, the most pieces first. */
const workOf = (rows: readonly LogEntry[]): DayWork[] => [...Map.groupBy(rows, (e) => `${e.machine}|${e.shift}|${e.recording ?? ""}`).values()]
  .map((es) => ({ id: es[0].id, machine: es[0].machine, shift: es[0].shift, recording: es[0].recording, pieces: piecesOf(es), place: es[0].place ?? null })).sort((x, y) => y.pieces - x.pieces);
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
    const bom = a.bomOf(e), to = bom ? by : standard, key = bom ? dayKey(e.line, bom) : `${e.part}|${e.stage}`;
    to.set(key, [...(to.get(key) ?? []), e]);
  }
  const boms = [...by].map(([key, rows]): DayBom => {
    const bom = a.bomOf(rows[0]), line = rows[0].line, of = a.needs.get(key), made = a.made.filter((m) => dayKey(m.line, m.bom) === key);
    const components = [...Map.groupBy(rows, (e) => componentName(e.part))].map(([name, own]): DayComponent => {
      const need = of?.needs.find((r) => sameComponent(r.name, name)), units = made.filter((m) => sameComponent(m.component, own[0].part));
      const stages = [...Map.groupBy(own, (e) => e.stage)].sort(([x], [y]) => order(x) - order(y)).map(([stage, es]) => ({ stage, pieces: piecesOf(es), units: units.filter((u) => u.stage === stage).reduce((n, u) => n + u.units, 0), step: es.every((e) => e.went?.at === "step" || e.went?.at === "already"), work: workOf(es) }));
      const parts = new Map<string, LogEntry[]>();
      for (const e of own) for (const n of partNos(e.partsNo) ?? []) parts.set(String(n), [...(parts.get(String(n)) ?? []), e]);
      return {
        key: `${key}|${name}`, name: need?.name ?? name, stages, went: sumWent(own), pieces: piecesOf(own),
        need: need?.need ?? 0, made: need ? need.need - need.left : 0, holds: need?.holds ?? null, lacks: lacksOf(need),
        parts: [...parts].map(([no, es]): DayPart => ({ id: `${key}|${name}|${no}`, no: Number(no), name: partName(es, Number(no)), pieces: madeOf(es), stages: [...new Set(es.map((e) => e.stage))], went: sumWent(es), papers: es.map(paperOf).slice(0, PAPERS_KEPT), paperRows: es.length })).sort((x, y) => x.no! - y.no!),
      };
    }).sort((x, y) => y.pieces - x.pieces);
    return { key, line, bom, ordered: of?.ordered ?? 0, finished: of?.finished ?? 0, pieces: components.reduce((n, c) => n + c.pieces, 0), units: components.reduce((n, c) => n + Math.max(0, ...c.stages.map((s) => s.units)), 0), components };
  }).sort((x, y) => y.pieces - x.pieces);
  return { day: a.day, boms, standard: [...standard.values()].map((es) => ({ name: es[0].part || "No part name", stage: es[0].stage, pieces: piecesOf(es), papers: es.map(paperOf).slice(0, PAPERS_KEPT) })).sort((x, y) => y.pieces - x.pieces) };
}

/** The part's name off the rows' own words ("3 Top plate · 5 Side wall"). */
function partName(rows: readonly LogEntry[], no: number): string {
  for (const e of rows) for (const w of (e.partsName ?? "").split(" · ")) { const m = /^(\d+)\s+(.+)$/.exec(w.trim()); if (m && Number(m[1]) === no) return m[2]; }
  return "";
}
