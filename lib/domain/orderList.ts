// The new Orders page, By order (ADR 0134): a line's orders, a row each, with why each is late, whether it will be, and
// what holds it. The cells, the holding stage and the units are the board's (lib/domain/orderBoard.ts, the engine's); the
// late orders are the one late list; the parts are the engine's Parts window. No figure of its own. Pure.
import { componentName } from "./componentName";
import { boardGroups, planRowKey, toDeliver, type BoardRow, type GroupBy, type HeldAt, type OrderBoard } from "./orderBoard";
import { atStations, type LateWord, type Station } from "./stationList";
import { endKey, type OrderEnd } from "./orderEnd";
import type { OrderParts } from "@/lib/tracking/engine";

/** What a held component waits for: the parts its next unit lacks while pieces of its others are cut already. */
export interface WaitsFor {
  /** How many units those others make up beyond the units done; 0 when not even one is whole without the missing part. */
  units: number;
  parts: string[];
}
export interface OrderRow extends Omit<BoardRow, "late" | "daysLate"> {
  late: LateWord | null;
  /** The day it is expected, when that is after its due day (R015); null = no worry, or late already. */
  expected: string | null;
  /** Its one expected finish (R035); null = finished, or not read yet. */
  end: OrderEnd | null;
  waits: WaitsFor | null;
  /** The held component's larger pile further on: more of it waits there than is short where the order is held. */
  most: { station: Station; units: number } | null;
  /** Units short at the stage that holds an order whose units all count as made, or made and not delivered. */
  after: { units: number; at: HeldAt } | null;
  /** The week plan in work promises it. */
  inWeek: boolean;
}
export interface OrderList extends Omit<OrderBoard, "rows"> { rows: OrderRow[] }

/** A board stage as the engine's Parts window names it. */
const ENGINE_STAGE: Partial<Record<HeldAt, string>> = { idle: "cutting", Cut: "cutting", Pressing: "pressing", Bending: "bending", Welding: "welding", ShotBlast: "shot blasting", Painting: "painting" };
/** Whether two spellings name one component ("Core" of the engine, "Core frame" of the page). */
export const sameComponent = (a: string, b: string) => { const k = (s: string) => componentName(s).toLowerCase().replace(/^core.*/, "core"); return k(a) === k(b); };

type Stages = OrderParts["components"][number]["stages"][number];
/** A component's stage in the Parts window when pieces of some of its parts are ahead of its whole units there. */
function aheadAt(held: HeldAt, part: string, parts: Pick<OrderParts, "components"> | undefined): Stages | null {
  const stage = parts?.components.find((c) => sameComponent(c.component, part))?.stages.find((s) => s.stage.toLowerCase() === ENGINE_STAGE[held]);
  return stage && stage.left > 0 && stage.parts.some((p) => p.done > stage.done * p.perUnit) ? stage : null;
}
/** The parts a component's next unit lacks at a station while pieces of its other parts wait for them; null when no part
 *  is behind the others. */
export function partsShort(held: HeldAt, part: string, parts: Pick<OrderParts, "components"> | undefined): Stages["parts"] | null {
  const lacks = aheadAt(held, part, parts)?.parts.filter((p) => p.missing) ?? [];
  return lacks.length ? lacks : null;
}
/** The parts a held component's next unit lacks, when pieces of its other parts wait for them. */
export function waitsFor(r: Pick<BoardRow, "held" | "heldPart">, parts: Pick<OrderParts, "components"> | undefined): WaitsFor | null {
  const stage = aheadAt(r.held, r.heldPart, parts), lacks = partsShort(r.held, r.heldPart, parts);
  if (!stage || !lacks) return null;
  const others = stage.parts.filter((p) => p.key && !p.missing && p.perUnit > 0).map((p) => Math.floor(p.done / p.perUnit) - stage.done);
  return { units: others.length ? Math.max(0, Math.min(stage.left, ...others)) : 0, parts: lacks.map((p) => (p.no === null ? p.name : String(p.no))) };
}
/** "3 wait for parts 125 and 2 more". */
export function waitsWords(w: WaitsFor): string {
  const [a, b] = w.parts, n = w.parts.length;
  return `${w.units > 0 ? `${w.units} wait${w.units === 1 ? "s" : ""}` : "Waits"} for ${n === 1 ? "part" : "parts"} ${n === 1 ? a : n === 2 ? `${a} and ${b}` : `${a} and ${n - 1} more`}`;
}

/** A row of the page: an order in one month's plan. */
export const rowKeyOf = (r: Pick<BoardRow, "mo" | "months" | "bom">) => `${planRowKey(r.mo, r.months[0])}|${r.bom}`;

const heldCell = (r: BoardRow) => Object.values(r.cells).find((c) => c.holds);

export function orderListOf(board: OrderBoard, late: ReadonlyMap<string, LateWord>, more: { /** What will be late, with its day (R015). */ expected: ReadonlyMap<string, string>; ends?: ReadonlyMap<string, OrderEnd>; parts: ReadonlyMap<string, Pick<OrderParts, "components">>; week?: ReadonlySet<string> }): OrderList {
  return { ...board, rows: board.rows.map((r) => {
    const mo = r.mo.toUpperCase(), cell = heldCell(r);
    const piles = cell ? atStations(cell) : [], at = piles.find((p) => p.station === r.held), top = piles.filter((p) => p !== at).sort((a, b) => b.ready - a.ready)[0];
    const undelivered = toDeliver(r), short = cell ? at?.ready ?? 0 : 0, isLate = late.get(mo) ?? null;
    return { ...r, late: isLate, expected: isLate ? null : more.expected.get(mo) ?? null, end: more.ends?.get(endKey(board.line, mo)) ?? null, waits: waitsFor(r, more.parts.get(planRowKey(mo, r.months[0]))),
      most: at && top && top.ready > at.ready ? { station: top.station, units: top.ready } : null,
      after: r.left > 0 ? null : short > 0 ? { units: short, at: r.held } : undelivered !== null ? { units: undelivered, at: "made" as const } : null,
      inWeek: !!more.week?.has(mo) };
  }) };
}

export const CHIPS = ["late", "soon", "unsaid", "week", "nomap"] as const;
export type Chip = (typeof CHIPS)[number];
export const chipHolds: Record<Chip, (r: OrderRow) => boolean> = {
  late: (r) => !!r.late, soon: (r) => !!r.expected, unsaid: (r) => !!r.late && !r.late.reason, week: (r) => r.inWeek, nomap: (r) => r.noMap && r.held !== "closed",
};

/** The rows in the page's order: grouped, or as one list with the latest first, or with those closest to finished first
 *  (most of their work made, then the fewest units left); each with its group's words. */
export function inOrder(rows: readonly OrderRow[], by: GroupBy | "near" | null): { row: OrderRow; group: string }[] {
  if (by === "near") return [...rows].sort((a, b) => Number(a.left <= 0) - Number(b.left <= 0) || (b.progress ?? 0) - (a.progress ?? 0) || a.left - b.left || a.mo.localeCompare(b.mo)).map((row) => ({ row, group: "" }));
  const back = new Map(rows.map((r) => [rowKeyOf(r), r]));
  const plain: BoardRow[] = rows.map((r) => ({ ...r, late: !!r.late, daysLate: r.late?.daysLate ?? null }));
  const list = boardGroups(plain, by ?? "held").flatMap((g) => g.rows.map((r) => ({ row: back.get(rowKeyOf(r))!, group: g.label })));
  return by ? list : list.sort(({ row: a }, { row: b }) => (b.late?.daysLate ?? -1) - (a.late?.daysLate ?? -1) || (a.due ?? "9").localeCompare(b.due ?? "9") || a.mo.localeCompare(b.mo));
}
/** An order that holds every word typed. */
export const orderHas = (r: OrderRow, text: string): boolean => {
  const all = `${r.mo} ${r.bom} ${r.soi} ${r.kva} ${r.late?.reason ?? ""} ${r.facts.map((f) => f.value).join(" ")}`.toLowerCase();
  return text.toLowerCase().split(/\s+/).every((w) => all.includes(w));
};
