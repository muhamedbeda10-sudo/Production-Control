// What finishes an order (#1256, one order's page): its components with every stage's units, what each one needs next in
// words, and the sentence over them. The figures are the Plan Tracker's cells (lib/domain/orderBoard.ts) and the Parts
// window's grid (lib/tracking/orderPartsSummary.ts); nothing is counted here. Pure.
import { componentName, PLAN_PARTS } from "@/lib/domain/componentName";
import type { BoardCell, OrderBoard } from "@/lib/domain/orderBoard";
import { formatFigure } from "@/lib/domain/format";
import type { ShortPart } from "@/lib/domain/rules/stageWaits";
import type { GridPart, GridRow } from "./orderPartsSummary";

/** A stage column, by one name for the cells' words and the grid's. */
export type NeedStage = "Cut" | "Press" | "Bend" | "Weld" | "Blast" | "Paint" | "Delivered";
export const NEED_STAGES: readonly NeedStage[] = ["Cut", "Press", "Bend", "Weld", "Blast", "Paint", "Delivered"];
const OF_CELL: Record<string, NeedStage> = { Cut: "Cut", Punching: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint", Delivered: "Delivered" };
const OF_GRID: Record<string, NeedStage> = { Cutting: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", Grinding: "Weld", "Shot Blasting": "Blast", Painting: "Paint", Delivery: "Delivered" };
/** A unit through the stage, the stage it waits for, and the way to its end, in running words. */
export const DONE_LABEL: Record<NeedStage, string> = { Cut: "cut", Press: "pressed", Bend: "bent", Weld: "welded", Blast: "blasted", Paint: "painted", Delivered: "delivered" };
const FOR_WORD: Record<NeedStage, string> = { Cut: "cutting", Press: "pressing", Bend: "bending", Weld: "welding", Blast: "shot blasting", Paint: "painting", Delivered: "delivery" };

export interface NeedPart { label: string; perUnit: number; key: boolean; cells: Partial<Record<NeedStage, { done: number; plan: number; short: number }>> }
export interface NeedRow {
  key: string; name: string; need: number;
  /** Units through each of its stages, in route order. */
  stages: { stage: NeedStage; done: number }[];
  /** The first stage with units left; null when finished. */
  holds: NeedStage | null;
  /** Units not through its last making stage yet. */
  left: number;
  /** The component one order is held by, as Orders names it (R031); never set over several orders. */
  holdsOrder?: true;
  words: string; parts: NeedPart[];
}

const partLabel = (p: Pick<ShortPart, "no" | "name">) => (p.no !== null ? `part ${p.no}` : p.name);
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** What a component needs next: the pieces short for its next unit or the units still to cut, then what waits between
 *  two stages, the first stage it is held at first. */
export function needWords(stages: NeedRow["stages"], need: number, short: readonly ShortPart[]): string {
  const [first] = stages, out: string[] = [];
  if (!first || stages.every((s) => s.done >= need)) return "Finished";
  if (first.done < need) {
    const verb = first.stage === "Weld" ? "Weld" : "Cut";
    if (short.length === 1) out.push(`${verb} ${formatFigure(short[0].short)} more piece${short[0].short === 1 ? "" : "s"} of ${partLabel(short[0])} for the next unit`);
    else if (short.length > 1) out.push(`${verb} ${short.length > 3 ? `${formatFigure(short.length)} parts` : list(short.map(partLabel))} for the next unit`);
    else out.push(`${formatFigure(need - first.done)} still to ${verb.toLowerCase()}`);
  }
  stages.forEach((s, i) => {
    const prev = stages[i - 1], n = prev ? Math.min(prev.done, need) - s.done : 0;
    if (n <= 0) return;
    if (s.stage === "Delivered") out.push(`${formatFigure(n)} ${DONE_LABEL[prev.stage]}, not delivered`);
    else out.push(`${formatFigure(n)} ${n === 1 ? "is" : "are"} ${DONE_LABEL[prev.stage]}, waiting for ${FOR_WORD[s.stage]}`);
  });
  return out.join(". ");
}

function rowOf(key: string, name: string, need: number, stages: NeedRow["stages"], grid: GridRow | undefined): NeedRow {
  const making = stages.filter((s) => s.stage !== "Delivered");
  const w = grid?.wait, short = w?.kind === "waits" && OF_GRID[w.on] === stages[0]?.stage ? w.parts.filter((p) => p.short > 0) : [];
  return {
    key, name, need, stages, holds: stages.find((s) => s.done < need)?.stage ?? null, left: Math.max(0, need - (making.at(-1)?.done ?? need)),
    words: needWords(stages, need, short), parts: (grid?.parts ?? []).map(partOf),
  };
}

/** A part's pieces under the columns: two stages of one column (cutting and bending of a transformer) show the lesser. */
function partOf(p: GridPart): NeedPart {
  const cells: NeedPart["cells"] = {};
  for (const [stage, c] of Object.entries(p.cells)) {
    const k = OF_GRID[stage];
    if (k) cells[k] = { done: Math.min(cells[k]?.done ?? Infinity, c.done), plan: c.plan, short: Math.max(cells[k]?.short ?? 0, c.missing ? c.next ?? 0 : 0) };
  }
  return { label: `${p.no !== null ? `#${p.no} ` : ""}${p.name}`, perUnit: p.perUnit, key: p.key, cells };
}

/** The engine's component names of a board column ("CF" is "Core"). */
export const TR_NAME: Record<string, string> = { CF: "Core", TC: "Top Cover", TN: "Tank", CB: "Cable Box", AR: "Arrester Bracket", MB: "Mono Box" };

/** An order's (or a BoM's) components: the Plan Tracker's cells of its orders summed, the grid's parts under each; a
 *  component only the grid has (Fins) from the grid. The unfinished first, the most units left on top. */
export function needRows(board: Pick<OrderBoard, "line" | "columns">, cells: readonly Record<string, BoardCell>[], grid: readonly GridRow[]): NeedRow[] {
  const used = new Set<GridRow>();
  const rows = board.columns.flatMap((c): NeedRow[] => {
    const mine = cells.flatMap((r) => (r[c.key] ? [r[c.key]] : []));
    if (!mine.length) return [];
    const g = grid.find((x) => (board.line === "TR" ? x.component === TR_NAME[c.key] : PLAN_PARTS[x.component] === c.key));
    if (g) used.add(g);
    const by = new Map<NeedStage, number>();
    const own = mine.map((m) => new Map(m.segments.flatMap((s) => (OF_CELL[s.stage] ? [[OF_CELL[s.stage], s.done] as const] : []))));
    // an order whose part skips a stage (no pressing) is through it with what its stage before made
    for (const stage of NEED_STAGES) if (own.some((o) => o.has(stage))) {
      by.set(stage, own.reduce((n, o, i) => n + (o.get(stage) ?? NEED_STAGES.slice(0, NEED_STAGES.indexOf(stage)).reverse().map((s) => o.get(s)).find((x) => x !== undefined) ?? mine[i].need), 0));
    }
    const stages = NEED_STAGES.flatMap((stage) => (by.has(stage) ? [{ stage, done: by.get(stage)! }] : []));
    return [{ ...rowOf(c.key, c.label, mine.reduce((n, m) => n + m.need, 0), stages, g), ...(cells.length === 1 && mine[0].holds ? { holdsOrder: true as const } : {}) }];
  });
  for (const g of grid) {
    if (used.has(g)) continue;
    const at = Object.entries(g.cells).flatMap(([s, c]) => (OF_GRID[s] ? [{ stage: OF_GRID[s], done: Math.min(c.done, c.plan), plan: c.plan }] : []));
    const need = g.allDone?.plan ?? Math.max(0, ...at.map((s) => s.plan));
    if (need > 0) rows.push(rowOf(g.component, componentName(g.component), need, g.allDone ? [] : at.map(({ stage, done }) => ({ stage, done })), g));
  }
  return rows.map((r, i) => ({ r, i })).sort((a, b) => Number(!a.r.holds) - Number(!b.r.holds) || b.r.left - a.r.left || a.i - b.i).map((x) => x.r);
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** A component's name after a count: "2 cable boxes". */
export const plural = (name: string, n: number) => { const w = name.toLowerCase(); return n === 1 || /s$|assy$/.test(w) ? w : /x$/.test(w) ? `${w}es` : `${w}s`; };

/** The sentence over the table: how many components finish the order, and the way each one still has. */
export function finishWords(rows: readonly NeedRow[], what: "order" | "BoM" = "order"): { title: string; sub: string } {
  const open = rows.filter((r) => r.holds);
  if (!open.length) return { title: "Everything is finished", sub: "" };
  const say = open.map((r) => {
    if (r.left === 0) { const n = r.need - (r.stages.at(-1)?.done ?? 0); return `${formatFigure(n)} ${plural(r.name, n)} to deliver`; }
    const units = `${formatFigure(r.left)} ${plural(r.name, r.left)}`;
    if (r.holds === r.stages[0]?.stage) return `${units} from ${FOR_WORD[r.holds]} on`;
    const at = r.stages.findIndex((s) => s.stage === r.holds);
    return `${units} through ${list(r.stages.slice(at).filter((s) => s.stage !== "Delivered").map((s) => FOR_WORD[s.stage]))}`;
  });
  const n = open.length;
  return { title: `${NUMBERS[n] ?? formatFigure(n)} thing${n === 1 ? "" : "s"} finish${n === 1 ? "es" : ""} this ${what}`, sub: say.length > 3 ? `${say.slice(0, 3).join(", ")}, and ${formatFigure(say.length - 3)} more` : say.join(", ") };
}

/** What is painted, a component a word: "58 cable boxes, 57 tanks". */
export const paintedWords = (rows: readonly NeedRow[]): string =>
  rows.flatMap((r) => { const p = r.stages.find((s) => s.stage === "Paint"); return p ? [`${formatFigure(p.done)} ${plural(r.name, p.done)}`] : []; }).join(", ");

/** Units painted (the core: blasted) and not handed over yet, a component a word; "" when nothing waits. */
export const inAreaWords = (rows: readonly NeedRow[]): string =>
  rows.flatMap((r) => {
    const d = r.stages.find((s) => s.stage === "Delivered"), last = r.stages.filter((s) => s.stage !== "Delivered").at(-1);
    const n = d && last ? last.done - d.done : 0;
    return n > 0 ? [`${formatFigure(n)} ${plural(r.name, n)}`] : [];
  }).join(", ");
