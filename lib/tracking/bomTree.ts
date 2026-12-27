// A BoM as a tree (#1398): the BoM, its components, the parts of each off its parts map with their pieces a unit, and how
// far each one is. The units and pieces are what the order's own page says (orderNeeds.ts), the lines the map's own
// (partsMap.ts), the papers the recorded rows; nothing is counted a second time. What looks wrong on the map stands on
// the tree where it is, each with what can be done about it. Pure.
import { componentName } from "@/lib/domain/componentName";
import { sameComponent } from "@/lib/domain/orderList";
import { partNos } from "@/lib/domain/rules/partNumbers";
import type { ProductLine } from "@/lib/domain/lines";
import { lookKindOf, missingPartOf } from "./logReview";
import { TR_NAME, type NeedPart, type NeedRow, type NeedStage } from "./orderNeeds";
import { holdsMost } from "./orderSays";
import { machineName } from "./machineDays";
import type { LogEntry } from "./recordingLog";

/** The name other maps give a number, as the rows carry it ("7 Rod rib · 9 Foot"); "" when none does. */
const namedOn = (rows: readonly LogEntry[], no: number) => rows.flatMap((e) => (e.partsName ?? "").split(" · ")).find((x) => x.startsWith(`${no} `))?.slice(String(no).length + 1) ?? "";

/** A recorded row under a part (or under its component, when it names no part). */
export interface TreePaper { id: number; day: string; shift: string; stage: string; machine: string; pieces: number; recording: number | null }
export type TreeFaultKind = "offMap" | "noLines" | "badLine";
export interface TreeFault {
  kind: TreeFaultKind;
  /** The line's own check in words (`badLine`); "" for the others, whose words are the drawing's. */ says: string;
  /** Pieces and rows recorded that the map does not explain. */ pieces: number; rows: number;
}
export interface TreePart {
  id: string; no: number | null; name: string;
  /** Pieces a unit; null on a part that is on papers only. */ per: number | null;
  /** The unit waits for it. */ key: boolean;
  /** Pieces the orders take of it. */ need: number;
  /** Pieces made at each stage the papers name it at; none = its papers write the whole component. */
  cells: { stage: NeedStage; done: number; plan: number }[];
  /** The first stage with pieces left. */ at: NeedStage | null;
  /** Pieces the next unit waits for. */ short: number;
  /** The Part group it stands under on the map, by its name (panels have many small lines). */ group: string | null;
  /** Its component has nothing left, so neither has it (its own pieces may be on no paper). */ done: boolean;
  fault: TreeFault | null; papers: TreePaper[]; paperRows: number;
  /** Its line on the map, to edit; null on a part no map line has. */ lineId: number | null;
}
export interface TreeComponent {
  key: string; /** As the map and the papers write it. */ component: string; name: string;
  /** The plan counts it; what follows is 0 when it does not. */ counted: boolean;
  need: number; /** Units through its last step here. */ made: number; left: number;
  stages: NeedRow["stages"]; holds: NeedStage | null; holdsMost: boolean;
  parts: TreePart[]; fault: TreeFault | null; papers: TreePaper[]; paperRows: number;
}
export interface BomTree {
  line: ProductLine; /** What was asked for. */ name: string; bom: string; scope: "mo" | "bom";
  /** The map its papers count by; null = it has none. */ map: string | null;
  /** Asked by a map's name: the BoMs made by it, when they are several (one is shown itself). */ madeBy: string[];
  day: string; orders: { mo: string; ordered: number; finished: number; due: string | null }[];
  ordered: number; finished: number;
  components: TreeComponent[];
  /** Parts named on its papers and missing from its map, and lines the map's own check refuses. */ faults: number;
}

/** A live line of the map, as the tree needs it. */
export interface TreeLine { id: number; component: string; partNo: number | null; name: string; pcs: number | null; key: boolean; group: readonly number[] }
export interface BomTreeIn {
  line: ProductLine; name: string; bom: string; scope: "mo" | "bom"; map: string | null; day: string;
  orders: BomTree["orders"]; needs: readonly NeedRow[]; lines: readonly TreeLine[]; rows: readonly LogEntry[];
  /** Every row of the BoM, for what its map does not explain: an order's own rows miss those placed on none. */ mapRows?: readonly LogEntry[];
  /** The share of a row's pieces the order asked about took; whole when not given. */ share?: (e: LogEntry) => number;
  madeBy?: string[];
  /** The refused lines of the map: what is wrong with each, by its id. */ refused: Readonly<Record<number, string>>;
}

/** The last papers kept under a part. */
export const PAPERS_KEPT = 8;
export const paperOf = (e: LogEntry, share = 1): TreePaper => ({ id: e.id, day: e.day, shift: e.shift, stage: e.stage, machine: machineName(e.machine), pieces: Math.round((e.qty ?? 0) * share), recording: e.recording });
const newest = (a: TreePaper, b: TreePaper) => b.day.localeCompare(a.day) || b.id - a.id;
/** The pieces some rows made: the most of any one stage, since a piece cut and then bent is one piece. */
export function madeOf(rows: readonly Pick<LogEntry, "stage" | "qty">[]): number {
  const by = new Map<string, number>();
  for (const e of rows) by.set(e.stage, (by.get(e.stage) ?? 0) + (e.qty ?? 0));
  return Math.max(0, ...by.values());
}
const cellsOf = (p: NeedPart | undefined): TreePart["cells"] => Object.entries(p?.cells ?? {}).map(([stage, c]) => ({ stage: stage as NeedStage, done: c.done, plan: c.plan }));
const noOf = (p: NeedPart): number | null => { const m = /^#(\d+)/.exec(p.label); return m ? Number(m[1]) : null; };

function partOf(id: string, x: Pick<TreePart, "no" | "name" | "per" | "key" | "group" | "lineId">, need: number, p: NeedPart | undefined, papers: TreePaper[], fault: TreeFault | null): TreePart {
  const cells = cellsOf(p);
  return {
    id, ...x, need: cells.length ? Math.max(...cells.map((c) => c.plan)) : need, cells, at: cells.find((c) => c.done < c.plan)?.stage ?? null,
    short: Math.max(0, ...Object.values(p?.cells ?? {}).map((c) => c.short)), done: cells.length > 0 && cells.every((c) => c.done >= c.plan), fault, papers: papers.sort(newest).slice(0, PAPERS_KEPT), paperRows: papers.length,
  };
}

/** Which of a component's parts come first: the wrong ones, those the next unit waits for, the key ones, then by number. */
const first = (a: TreePart, b: TreePart) => Number(!!b.fault) - Number(!!a.fault) || Number(b.short > 0) - Number(a.short > 0) || Number(b.key) - Number(a.key) || (a.no ?? 1e9) - (b.no ?? 1e9);

export function bomTreeOf(a: BomTreeIn): BomTree {
  const counts = (e: LogEntry) => !e.voided && e.extra === undefined, live = a.rows.filter(counts), wide = (a.mapRows ?? a.rows).filter(counts), took = (e: LogEntry) => paperOf(e, a.share?.(e)), top = holdsMost(a.needs);
  const names: { component: string; row: NeedRow | null }[] = a.needs.map((row) => ({ component: a.lines.find((l) => sameComponent(l.component, row.name) || l.component === row.key)?.component ?? (a.line === "TR" ? TR_NAME[row.key] ?? row.key : row.key), row }));
  const known = (c: string) => names.some((n) => sameComponent(n.component, c));
  for (const c of [...a.lines.map((l) => l.component), ...wide.filter((e) => lookKindOf(e) === "Missing from a parts map").map((e) => e.part)]) if (c && !known(c)) names.push({ component: c, row: null });
  const units = a.orders.reduce((n, o) => n + o.ordered, 0);
  const components = names.map(({ component, row }): TreeComponent => {
    const mine = live.filter((e) => sameComponent(e.part, component)), read = wide.filter((e) => sameComponent(e.part, component)), need = row?.need ?? units;
    const lines = a.lines.filter((l) => sameComponent(l.component, component)), groups = lines.filter((l) => l.group.length > 0);
    const byNo = new Map<number, TreePaper[]>(), whole: TreePaper[] = [];
    for (const e of mine) {
      const nos = partNos(e.partsNo);
      if (!nos?.length) whole.push(took(e)); else for (const n of nos) byNo.set(n, [...(byNo.get(n) ?? []), took(e)]);
    }
    const single = lines.filter((l) => !l.group.length), used = new Set<NeedPart>();
    const parts = single.map((l) => {
      const p = row?.parts.find((x) => !used.has(x) && (l.partNo === null ? x.label === l.name : noOf(x) === l.partNo));
      if (p) used.add(p);
      const under = l.partNo === null ? undefined : groups.find((g) => g.group.includes(l.partNo!)), says = a.refused[l.id];
      return partOf(String(l.id), { no: l.partNo, name: l.name, per: l.pcs, key: l.key, group: under?.name ?? null, lineId: l.id }, row ? (l.pcs ?? 0) * need : 0, p, l.partNo === null ? [] : byNo.get(l.partNo) ?? [], says ? { kind: "badLine", says, pieces: 0, rows: 0 } : null);
    });
    // a group whose own number a paper names has its pieces on its parts; its papers stand under each of them
    for (const g of groups) if (g.partNo !== null && !g.group.includes(g.partNo)) for (const t of parts) if (t.no !== null && g.group.includes(t.no)) { const more = byNo.get(g.partNo) ?? []; if (more.length) { t.papers = [...t.papers, ...more].sort(newest).slice(0, PAPERS_KEPT); t.paperRows += more.length; } }
    // what the papers cut under a number this map does not have
    const off = new Map<number, LogEntry[]>();
    for (const e of read) for (const n of (e.review ?? []).flatMap((w) => missingPartsOf(w))) if (!lines.some((l) => l.partNo === n)) off.set(n, [...(off.get(n) ?? []), e]);
    for (const [no, rows] of off) parts.push(partOf(`off|${component}|${no}`, { no, name: namedOn(rows, no), per: null, key: false, group: null, lineId: null }, 0, undefined, rows.map((e) => paperOf(e)), { kind: "offMap", says: "", pieces: madeOf(rows), rows: rows.length }));
    const lost = lines.length ? [] : read.filter((e) => (e.review ?? []).some((w) => /^no parts map/i.test(w)));
    const last = row?.stages.filter((s) => s.stage !== "Delivered").at(-1)?.done;
    return {
      key: row?.key ?? component, component, name: row?.name ?? componentName(component), counted: !!row, need, made: row ? Math.min(need, last ?? need) : 0, left: row?.left ?? 0, stages: row?.stages ?? [],
      holds: row?.holds ?? null, holdsMost: !!row && row === top, parts: parts.map((p) => (row && row.left <= 0 && !p.cells.length ? { ...p, done: true } : p)).sort(first), papers: whole.sort(newest).slice(0, PAPERS_KEPT), paperRows: whole.length,
      fault: lost.length ? { kind: "noLines", says: "", pieces: madeOf(lost), rows: lost.length } : null,
    };
  });
  return {
    line: a.line, name: a.name, bom: a.bom, scope: a.scope, map: a.map, madeBy: a.madeBy ?? [], day: a.day, orders: a.orders, ordered: units, finished: a.orders.reduce((n, o) => n + o.finished, 0), components,
    faults: components.reduce((n, c) => n + (c.fault ? 1 : 0) + c.parts.filter((p) => p.fault).length, 0),
  };
}

/** Every Parts # a reason says its map misses ("Part # 1, 2, 7 not in the parts map of ..."). */
export function missingPartsOf(why: string): number[] {
  const m = /^Part # (.+?) not in the parts map/.exec(why);
  if (!m) return [];
  const all = partNos(m[1]);
  return all ?? [missingPartOf(why)].filter((n): n is number => n !== null);
}
