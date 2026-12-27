// What an order hangs on, drawn (#1318): the station a component is held at, the parts it is missing there, the component
// and the order. Read off what the order's page already says of each component (orderNeeds.ts); nothing is counted. Pure.
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { DONE_LABEL, type NeedPart, type NeedRow, type NeedStage } from "./orderNeeds";
import { furthestBehind, nameOf, type Expected } from "./orderSays";

type Tone = "danger" | "warning" | "success";
export interface OrderMapPiece {
  id: string; column: 0 | 1 | 2 | 3; name: string; under: string; tone: Tone; holds: boolean; worst: boolean;
  /** The component it belongs to; null for the station and the order. */ of: string | null;
}
export interface OrderMap { title: string; pieces: OrderMapPiece[]; ties: { from: string; to: string; tone: Tone; holds: boolean }[] }

const STATION: Record<NeedStage, string> = { Cut: "Cutting", Press: "Pressing", Bend: "Bending", Weld: "Welding", Blast: "Shot blasting", Paint: "Painting", Delivered: "Delivery" };
/** The parts drawn of one component before the rest stand together. */
const PARTS = 3;

export function orderMapOf(name: string, f: { ordered: number; finished: number }, rows: readonly NeedRow[], expected: Record<string, Expected>, daysLate: number | null): OrderMap {
  const top = furthestBehind(rows), pieces: OrderMapPiece[] = [], ties: OrderMap["ties"] = [], stations = new Map<NeedStage, NeedRow[]>();
  const held = (r: NeedRow) => (r.left > 0 ? r.holds : null), order = [...rows].sort((a, b) => Number(b === top) - Number(a === top) || b.left / b.need - a.left / a.need);
  for (const r of order) {
    const at = held(r), worst = r === top, tone: Tone = !at ? "success" : worst ? "danger" : "warning", id = `component|${r.key}`;
    const done = r.stages.find((s) => s.stage === at)?.done ?? r.need, sent = r.stages.find((s) => s.stage === "Delivered"), toDeliver = sent ? r.need - sent.done : 0, day = expected[r.key]?.day;
    pieces.push({ id, column: 2, name: r.name, under: at ? `${formatFigure(done)} of ${formatFigure(r.need)} ${DONE_LABEL[at]}${day ? `, expected ${formatDayShort(day)}` : ""}` : toDeliver > 0 ? `Done here, ${formatFigure(toDeliver)} to deliver` : "Finished", tone, holds: !!at, worst, of: r.key });
    ties.push({ from: id, to: "order", tone, holds: !!at });
    if (!at) continue;
    stations.set(at, [...(stations.get(at) ?? []), r]);
    const lacks = r.parts.filter((p) => (p.cells[at]?.short ?? 0) > 0), shown = lacks.length > PARTS ? lacks.slice(0, PARTS - 1) : lacks, more = lacks.length - shown.length;
    const under = (p: NeedPart) => `${formatFigure(p.cells[at]!.done)} of ${formatFigure(p.cells[at]!.plan)} pieces`;
    const drawn = [...shown.map((p) => ({ key: p.label, name: `Part ${nameOf(p)}`, under: under(p) })), ...(more ? [{ key: "more", name: `${formatFigure(more)} more parts`, under: "short here too" }] : [])];
    for (const [i, p] of drawn.entries()) {
      const pid = `part|${r.key}|${p.key}`, first = worst && i === 0;
      pieces.push({ id: pid, column: 1, name: p.name, under: p.under, tone, holds: true, worst: first, of: r.key });
      ties.push({ from: `station|${at}`, to: pid, tone, holds: true }, { from: pid, to: id, tone, holds: true });
    }
    if (!drawn.length) ties.push({ from: `station|${at}`, to: id, tone, holds: true });
  }
  for (const [stage, of] of stations) {
    const worst = !!top && of.includes(top);
    pieces.push({ id: `station|${stage}`, column: 0, name: STATION[stage], under: of.length === 1 ? `holds the ${of[0].name.toLowerCase()}` : `holds ${formatFigure(of.length)} components`, tone: worst ? "danger" : "warning", holds: true, worst, of: null });
  }
  const at = top && held(top), open = !!at;
  pieces.push({ id: "order", column: 3, name, under: `${formatFigure(f.finished)} of ${formatFigure(f.ordered)} finished${daysLate ? `, ${formatFigure(daysLate)} day${daysLate === 1 ? "" : "s"} late` : ""}`, tone: open ? "danger" : "success", holds: open, worst: open, of: null });
  return { title: at ? `The ${top.name.toLowerCase()} holds it the most, at ${STATION[at].toLowerCase()}` : "Every component is through its last step here", pieces, ties };
}
