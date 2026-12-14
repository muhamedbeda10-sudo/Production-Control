// The BoM map (#536, ADR 0065): every BoM active now, and one BoM drawn down to each part: its MOs -> components with
// their stage pipeline and what each stage waits on -> each Parts # of its parts map, done at every stage -> the cut parts
// of the Planning library the line links to -> the papers that made them. A feed (docs/architecture.md): it reshapes
// what the engine and its shared rules already give (the Parts window's blocks, `orderPartsOf` / `partsOfBom`; the
// stage waits, lib/domain/rules/stageWaits.ts; Trace's lines; the parts map's lines; the orders' status and due day) and
// adds no figure of its own: sums, filters and a state word only. Pure, server side; the screen and the assistant read
// the same model.
import type { OrderParts, OrderPartsStage } from "./engine/types";
import { partNos } from "./engine/inputs/text";
import { STAGE_ORDER } from "./engine/layout";
import { partsOfBom } from "./orderParts";
import { partsState, partsSummary, type PartsState } from "./orderPartsSummary";
import type { LinkedPart } from "./partsMap";
import { stageWaits, type StageWait } from "@/lib/domain/rules/stageWaits";
import { normMo } from "@/lib/domain/mo";
import { cellKey as lc, cellText } from "./cells";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import type { MbKind } from "@/lib/domain/meterBox";
import { boxVersionOf } from "@/lib/domain/boxModel";
import { hasPartsMap, mappedModels, norm, PMAP_LINES } from "./partsMap";
import type { Grid, OrderFigures } from "./engine";
import { monthName } from "./oldTracker";
import { isoOf } from "@/lib/domain/dates";
import type { LvTrackerRow, MasterTrackerRow } from "./trackerRows";

/** A node's state on the map: Done, Missing (holds the next whole unit back), In progress, Not started. */
export type MapState = PartsState;

/** An MO of the BoM as the server gives it: the Plan Tracker's row, the engine's status and due day, and the days of
 *  the weekly sheet in force that ask for it (TR; none on the box lines, which have no weekly sheet). */
export interface MapMo {
  mo: string; qty: number; complete: number; open: boolean; months: string[];
  /** The engine's status of the order: Delayed, In Progress, Completed ('' when it has no quantity). */
  status: string;
  /** Its due day (ISO) and the delay reason typed on the plan, as the engine reads them. */
  due: string | null; delayReason: string;
  week: { iso: string; label: string; items: string[]; req: number }[];
  /** A meter box order's kind (Single / Double, the Plan Tracker row's) and the version its product names, for its 3D
   *  box (#734); none on TR. */
  boxKind?: MbKind | null; boxVersion?: string | null;
}

/** A live line of the parts map that answers the BoM's papers (its own map, or its line's generic one). */
export interface MapLine {
  id: number; model: string; component: string; partNo: number | null; name: string; pcs: number | null; key: boolean; bent: boolean;
  /** The library cut parts it links to (TR; none on the box lines). */
  cut: LinkedPart[];
}

/** One Trace line of the BoM's MOs (a paper, or where the rest of a figure comes from). */
export interface MapPaper {
  day: string | null; shift: string; stage: string; component: string; mo: string;
  partNos: number[]; partsNo: string; pieces: number | null; qty: number; machine: string; kind: string;
}

/** A part at one stage. */
export interface MapPartStage { stage: string; needed: number; done: number; left: number; next: number | null; missing: boolean; state: MapState }
/** A Parts # (or a meter-box part counted in pieces) of a component, at every stage it is recorded by Parts #. */
export interface MapPart {
  /** The node's key on the map (component | part # or name | pieces per unit). */
  id: string;
  no: number | null; name: string; keyPart: boolean; perUnit: number;
  state: MapState;
  stages: MapPartStage[];
  /** Its parts map line (null when the figures name a part no live line of the map has). */
  line: MapLine | null;
  /** Papers (Trace lines with a Parts #) that name it. */
  papers: number;
}
export interface MapStage { stage: string; plan: number; done: number; left: number; state: MapState; wait: StageWait }
export interface MapComponent {
  component: string; state: MapState;
  /** Its stages in route order; none when every stage is done (the engine's "All stages done" line). */
  stages: MapStage[];
  parts: MapPart[];
  /** Map lines of this component that no stage is recorded by yet (no paper names them). */
  unrecorded: MapPart[];
  /** Library cut parts of the BoM that no live map line takes, on this component (TR): papers never count them. */
  untaken: LinkedPart[];
  /** Papers of the component with no Parts # (whole components). */
  papers: number;
}
export interface BomMap {
  line: ProductLine; bom: string;
  /** The MO the map is narrowed to, or null for the BoM over all its MOs. */
  mo: string | null;
  mos: MapMo[];
  plan: number; complete: number;
  delayed: number; missing: number; left: number;
  state: MapState;
  components: MapComponent[];
  papers: MapPaper[];
  /** The parts map model a new line goes on (TR: the BoM; LV / MB: the line's generic map its lines are on); null when
   *  the BoM has no map at all. */
  model: string | null;
  hasMap: boolean;
  countedTo: string | null;
  /** The box kind its MOs share (S / D) and the version they name, whose 3D box the map can draw (#734); kind null when
   *  none or mixed (an MO of no kind does not count). */
  boxKind: MbKind | null; boxVersion: string | null;
  /** A TR BoM's drawn library parts no line of the map takes, under the component their assembly is (#763): the 3D
   *  draws them as "Not on the map". */
  offMap?: { component: string; part: LinkedPart }[];
}

/** A part's node key. */
const partKey = (component: string, p: { no: number | null; name: string; perUnit: number }) => `${lc(component)}|${p.no !== null ? `#${p.no}` : lc(p.name)}|${p.perUnit}`;
/** The state of a node made of others: Done when all are, Missing when one is, In progress once one moved. */
function stateOf(states: readonly MapState[]): MapState {
  if (!states.length || states.every((s) => s === "done")) return "done";
  if (states.includes("missing")) return "missing";
  return states.some((s) => s !== "idle") ? "started" : "idle";
}

/** The blocks' parts as one: an MO on one plan row is its block as the engine gave it; anything else is pooled by the
 *  Parts window's own BoM sum (`partsOfBom`). */
function pooled(bom: string, blocks: readonly OrderParts[]): OrderParts | null {
  return blocks.length === 1 ? blocks[0] : partsOfBom(bom, blocks);
}

/** The map of one BoM (or of one of its MOs: `mo`). `blocks` = the Parts window's blocks of those MOs; `lines` = the live
 *  lines of the maps that answer its papers; `papers` = Trace's lines of its MOs. */
export function bomMapOf(a: {
  line: ProductLine; bom: string; mo?: string | null; mos: readonly MapMo[]; blocks: readonly OrderParts[];
  lines: readonly MapLine[]; untaken: readonly LinkedPart[]; offMap?: readonly LinkedPart[]; papers: readonly MapPaper[]; model: string | null; countedTo: string | null;
  componentOf: (assembly: string) => string;
}): BomMap {
  const want = a.mo ? normMo(a.mo) : null;
  const mos = want ? a.mos.filter((m) => normMo(m.mo) === want) : [...a.mos];
  const blocks = want ? a.blocks.filter((b) => normMo(b.mo) === want) : [...a.blocks];
  const papers = want ? a.papers.filter((p) => normMo(p.mo) === want) : [...a.papers];
  const total = pooled(a.bom, blocks);

  // the map's lines by component and part #, its own model's first (a BoM's map answers before its line's generic one)
  const byPart = new Map<string, MapLine>();
  for (const l of [...a.lines].sort((x, y) => Number(lc(y.model) === lc(a.bom)) - Number(lc(x.model) === lc(a.bom)))) {
    const k = `${lc(l.component)}|${l.partNo ?? lc(l.name)}`;
    if (!byPart.has(k)) byPart.set(k, l);
  }
  const lineOf = (component: string, p: { no: number | null; name: string }) => byPart.get(`${lc(component)}|${p.no ?? lc(p.name)}`) ?? null;
  // the papers counted once: by component and Parts #, and the whole-unit ones (no Parts #) by component
  const byNo = new Map<string, number>(), whole = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const p of papers) {
    if (p.partNos.length) for (const no of new Set(p.partNos)) bump(byNo, `${lc(p.component)}|${no}`);
    else if (p.kind === "paper" && !p.partsNo.trim()) bump(whole, lc(p.component));
  }
  const papersOf = (component: string, no: number | null) => (no === null ? 0 : byNo.get(`${lc(component)}|${no}`) ?? 0);

  const seen = new Set<number>();
  const components: MapComponent[] = (total?.components ?? []).map((c) => {
    const real = c.stages.filter((s) => s.stage);
    const waits = stageWaits(real);
    const stages: MapStage[] = real.map((s, k) => ({ stage: s.stage, plan: s.plan, done: s.done, left: s.left, state: partsState(s), wait: waits[k] }));
    const parts = new Map<string, MapPart>();
    for (const s of real as OrderPartsStage[]) for (const p of s.parts) {
      const id = partKey(c.component, p);
      let part = parts.get(id);
      if (!part) {
        const line = lineOf(c.component, p);
        parts.set(id, part = { id, no: p.no, name: p.name || line?.name || "", keyPart: p.key, perUnit: p.perUnit, state: "idle", stages: [], line, papers: papersOf(c.component, p.no) });
        if (line) seen.add(line.id);
      }
      part.stages.push({ stage: s.stage, needed: p.needed, done: p.done, left: Math.max(p.left, 0), next: p.next, missing: p.missing, state: partsState(p) });
    }
    for (const p of parts.values()) p.state = stateOf(p.stages.map((s) => s.state));
    // a component done at every stage keeps its parts' figures out of the engine's blocks: it is Done
    const done = !real.length;
    return {
      component: c.component, state: done ? "done" : stateOf([...stages.map((s) => s.state), ...[...parts.values()].map((p) => p.state)]),
      stages, parts: [...parts.values()].sort(byPartNo), unrecorded: [], untaken: [], papers: whole.get(lc(c.component)) ?? 0,
    };
  });

  // the map's lines no figure names yet, under their component (one the plan does not list is added at the end)
  const byName = new Map(components.map((c) => [lc(c.component), c]));
  const comp = (name: string) => {
    let got = byName.get(lc(name));
    if (!got) { components.push(got = { component: name, state: "idle", stages: [], parts: [], unrecorded: [], untaken: [], papers: 0 }); byName.set(lc(name), got); }
    return got;
  };
  for (const l of a.lines) {
    if (seen.has(l.id) || lc(l.model) !== lc(a.model ?? "")) continue;
    if (!byName.has(lc(l.component)) && blocks.length) continue; // another plan's component
    const c = comp(l.component);
    // a component done at every stage is done with all its parts
    const done = c.state === "done" && !c.stages.length;
    c.unrecorded.push({ id: partKey(l.component, { no: l.partNo, name: l.name, perUnit: l.pcs ?? 0 }), no: l.partNo, name: l.name, keyPart: l.key, perUnit: l.pcs ?? 0, state: done ? "done" : "idle", stages: [], line: l, papers: papersOf(l.component, l.partNo) });
  }
  for (const p of a.untaken) {
    const name = a.componentOf(p.assembly);
    if (name) comp(name).untaken.push(p);
  }
  for (const c of components) c.unrecorded.sort(byPartNo);

  const sum = total ? partsSummary(total) : { left: 0, missing: 0, partLines: 0 };
  return {
    line: a.line, bom: a.bom, mo: a.mo ?? null, mos,
    plan: mos.reduce((n, m) => n + m.qty, 0), complete: mos.reduce((n, m) => n + Math.min(m.complete, m.qty), 0),
    delayed: mos.filter((m) => m.status === "Delayed").length, missing: sum.missing, left: sum.left,
    state: mos.length && mos.every((m) => !m.open || m.complete >= m.qty) ? "done" : stateOf(components.map((c) => c.state)),
    components, papers: [...papers].sort((x, y) => (y.day ?? "").localeCompare(x.day ?? "")),
    model: a.model, hasMap: a.lines.length > 0, countedTo: a.countedTo, ...boxOf(mos),
    ...(a.offMap?.length ? { offMap: a.offMap.map((part) => ({ component: a.componentOf(part.assembly) || "Other", part })) } : {}),
  };
}

/** The box kind and version every MO that names one shares, else null. */
function boxOf(mos: readonly MapMo[]): { boxKind: MbKind | null; boxVersion: string | null } {
  const one = <T,>(xs: (T | null | undefined)[]) => { const s = new Set(xs.filter((x): x is T => x != null)); return s.size === 1 ? [...s][0] : null; };
  const kind = one(mos.map((m) => m.boxKind));
  const versions = new Set(mos.map((m) => m.boxVersion ?? null));
  // a version named by some MOs and not others reads as the named one; two named versions draw none
  const named = [...versions].filter((v): v is string => v !== null);
  return { boxKind: named.length > 1 ? null : kind, boxVersion: named[0] ?? null };
}

const byPartNo = (x: MapPart, y: MapPart) => (x.no ?? Infinity) - (y.no ?? Infinity) || x.name.localeCompare(y.name);

/** Trace's lines as the map keeps them (the Parts # read the engine's way: "1, 3-5"). */
export function mapPaperOf(e: { day: string | null; shift: string; stage: string; part: string; mo: string; partsNo: string; pieces: number | null; qty: number; machine: string; kind: string }): MapPaper {
  return { day: e.day, shift: e.shift, stage: e.stage, component: e.part, mo: e.mo, partNos: e.partsNo ? partNos(e.partsNo) ?? [] : [], partsNo: e.partsNo, pieces: e.pieces, qty: e.qty, machine: e.machine, kind: e.kind };
}

/* ------------------------------------------------------------------ the active BoMs */

/** Add to a group of a map (one array per key, grown in place). */
export function groupPush<T>(m: Map<string, T[]>, k: string, v: T): void {
  const g = m.get(k);
  if (g) g.push(v); else m.set(k, [v]);
}

/** An order of a line's plan as the active list reads it. */
/** `fg`: a box order's FG (its design's own map is named by it, #731). */
export interface ActiveOrder { bom: string; fg?: string; mo: string; qty: number; complete: number; open: boolean; months: string[]; status: string; due: string | null }
/** One BoM on the active list. */
export interface ActiveBom {
  bom: string; mos: number; openMos: number; qty: number; complete: number;
  delayed: number; missing: number; left: number;
  /** The earliest stage with work left over its components (where it is held now), '' when none is left. */
  at: string;
  /** Its MOs are on the plan month in force / on the weekly sheet in force. */
  inMonth: boolean; inWeek: boolean;
  hasMap: boolean;
  /** Its orders' FGs (box lines: the maps of its design, #731). */
  fgs: string[];
  /** The earliest due day of its open MOs (ISO). */
  due: string | null;
  state: MapState;
}

/** Index a single line once. Matching by MO alone would mix revisions
 * and pull a closed month's pieces into the open plan. */
export function orderBlocks(blocks: readonly OrderParts[]) {
  const index = new Map<string, OrderParts[]>();
  for (const b of blocks) groupPush(index, normMo(b.mo), b);
  return (o: ActiveOrder) => (index.get(normMo(o.mo)) ?? []).filter((b) =>
    (!b.bom || lc(b.bom) === lc(o.bom)) &&
    (!o.months.length || !b.month || o.months.includes(monthName(b.month) ?? b.month)));
}

/** Every BoM with an open MO on the line's plans, or on the weekly sheet in force: its MOs and figures, the parts holding
 *  its next units back and the earliest stage with work left (the Parts window's own sums), most urgent first (Delayed,
 *  then Missing, then the earliest due). */
export function activeBoms(a: {
  orders: readonly ActiveOrder[]; blocks: readonly OrderParts[]; month: string; weekBoms: ReadonlySet<string>; hasMap: (o: ActiveOrder) => boolean;
}): ActiveBom[] {
  const by = new Map<string, ActiveOrder[]>();
  for (const o of a.orders) if (o.bom.trim()) groupPush(by, lc(o.bom), o);
  const byOrder = orderBlocks(a.blocks);
  const out: ActiveBom[] = [];
  for (const [k, os] of by) {
    const open = os.filter((o) => o.open && o.qty > 0);
    const inWeek = a.weekBoms.has(k);
    if (!open.length && !inWeek) continue;
    // Multiple plan months can refer to one MO. Count each engine block once.
    const blocks = [...new Set(open.flatMap(byOrder))];
    const total = pooled(os[0].bom, blocks);
    const sum = total ? partsSummary(total) : { left: 0, missing: 0 };
    const leftStages = (total?.components ?? []).flatMap((c) => c.stages.filter((s) => s.stage && s.left > 0).map((s) => s.stage));
    const at = [...STAGE_ORDER, ...leftStages].find((s) => leftStages.includes(s)) ?? "";
    const dues = open.map((o) => o.due).filter((d): d is string => !!d).sort();
    const qty = open.reduce((n, o) => n + o.qty, 0), complete = open.reduce((n, o) => n + Math.min(o.complete, o.qty), 0);
    const delayed = new Set(open.filter((o) => o.status === "Delayed").map((o) => normMo(o.mo))).size;
    out.push({
      bom: os[0].bom.trim(), mos: new Set(os.map((o) => normMo(o.mo))).size, openMos: new Set(open.map((o) => normMo(o.mo))).size, qty, complete, delayed, missing: sum.missing, left: sum.left, at,
      inMonth: open.some((o) => o.months.includes(a.month)), inWeek, hasMap: os.some(a.hasMap), fgs: fgsOf(os), due: dues[0] ?? null,
      state: qty > 0 && complete >= qty ? "done" : sum.missing ? "missing" : blocks.some((b) => b.components.some((c) => c.stages.some((s) => s.done > 0))) ? "started" : "idle",
    });
  }
  const rank = (b: ActiveBom) => (b.delayed ? 0 : b.missing ? 1 : 2);
  return out.sort((x, y) => rank(x) - rank(y) || (x.due ?? "9").localeCompare(y.due ?? "9") || x.bom.localeCompare(y.bom));
}

/** An order's status and due day as the engine gives them (`out.result.orders`), keyed by line and MO (`dueKey`): an MO
 *  planned on two months has a record per plan row, the Delayed one wins. Read by every order on the line's plans, so
 *  an order with no Parts-window block keeps its status too. */
export type OrderDue = { status: string; due: string | null; delayReason: string };
const dueKey = (line: ProductLine, mo: string) => `${line}|${normMo(mo)}`;
export function orderDuesOf(orders: readonly Pick<OrderFigures, "mo" | "tab" | "status" | "dueDate" | "delayReason">[]): Map<string, OrderDue> {
  const dues = new Map<string, OrderDue>();
  for (const o of orders) {
    const line = screenLineOf(o.tab), mo = cellText(o.mo);
    if (!line || !mo) continue;
    const k = dueKey(line, mo);
    if (dues.get(k)?.status === "Delayed") continue;
    dues.set(k, { status: o.status, due: typeof o.dueDate === "number" ? isoOf(o.dueDate) : null, delayReason: cellText(o.delayReason) });
  }
  return dues;
}

/** The line's orders (the Plan Tracker's rows: TR, or the box line's of the LV / MB plans) with the engine's status and
 *  due day (`orderDuesOf`). */
export function lineOrders(t: { tr: readonly MasterTrackerRow[]; lv: readonly LvTrackerRow[]; dues: ReadonlyMap<string, OrderDue> }, line: ProductLine): (ActiveOrder & Pick<MapMo, "delayReason" | "boxKind" | "boxVersion">)[] {
  const rows = line === "TR"
    ? t.tr.map((r) => ({ bom: r.bom, mo: r.mo, qty: r.required, complete: r.complete, open: r.status === "open", months: r.months }))
    : rowsOfLine(t.lv, line).map((r) => ({ bom: r.bom, fg: r.fgCode ?? "", mo: r.mo, qty: r.state.required, complete: r.complete, open: r.status === "open", months: r.months, boxKind: r.mbKind, boxVersion: boxVersionOf(r.product) }));
  return rows.map((r) => {
    const due = t.dues.get(dueKey(line, r.mo));
    return { ...r, status: due?.status ?? "", due: due?.due ?? null, delayReason: due?.delayReason ?? "" };
  });
}

/** Whether an order's papers find a parts map: its BoM's own, its FG's (a box design's, #731), or on a box line its
 *  line's generic one (the engine's look-up, `hasPartsMap`). */
export function hasMapOf(pmap: Grid, line: ProductLine): (o: Pick<ActiveOrder, "bom" | "fg">) => boolean {
  const models = mappedModels(pmap);
  const generic = line !== "TR" && PMAP_LINES[line].some((m) => models.has(norm(m)));
  return (o) => generic || hasPartsMap(models, o);
}

/** The orders' FGs, each once (original spelling). */
export const fgsOf = (os: readonly Pick<ActiveOrder, "fg">[]): string[] => [...new Map(os.filter((o) => o.fg?.trim()).map((o) => [norm(o.fg), o.fg!.trim()])).values()];
