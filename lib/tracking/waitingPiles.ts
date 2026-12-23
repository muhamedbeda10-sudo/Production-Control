// "Where the work is waiting" (#1256, Today): a line's planned units by the station each one needs next, off the
// Dashboard's units through each stage (`dashView().stages`). One subtraction per step, nothing counted here: the piles
// add up to the plan except where a later stage is ahead of the one before (papers missing), which is said, never hidden.
// Bending is folded into "to weld", as the plans fold it (a unit bent is still on its way to welding). Pure.
import { formatFigure } from "@/lib/domain/format";
import type { How } from "@/lib/domain/how";
import { DASH_STAGES, type DashLine, type DashStage, type DashView } from "./dashboard";

export interface Pile { key: "cut" | "weld" | "paint" | "deliver" | "done"; qty: number | null; label: string; note: string | null; stage: string }
export interface LinePiles { key: DashLine; planned: number; piles: Pile[] }

/** Units through a stage, out of its "863 / 1,359" words (the engine's own count); null where the line has no such stage. */
export function throughStage(cell: DashStage | undefined): number | null {
  if (!cell || cell.share === null) return null;
  const n = Number(cell.text.split("/")[0].replace(/[^\d.-]/g, ""));
  return cell.text.trim() && Number.isFinite(n) ? n : null;
}

const WORD = { Cutting: "cut", Welding: "weld", Painting: "paint", Delivery: "delivery" } as const;
type Step = keyof typeof WORD;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function linePiles(view: Pick<DashView, "lines" | "stages">, line: DashLine): LinePiles {
  const planned = view.lines.find((l) => l.key === line)?.planned ?? 0;
  const cells = view.stages.find((s) => s.line === line)?.cells ?? [];
  const at = (s: Step) => throughStage(cells[DASH_STAGES.indexOf(s)]) ?? 0;
  const cut = at("Cutting"), weld = at("Welding"), paint = at("Painting");
  const pile = (key: Pile["key"], before: number, after: number, a: Step, b: Step, label: string): Pile => {
    const gap = before - after;
    return { key, qty: Math.max(0, gap), label, stage: b, note: gap < 0 ? `${cap(WORD[b])} is ${-gap} ahead of ${WORD[a]}: check papers` : null };
  };
  const first: Pile[] = [
    { key: "cut", qty: Math.max(0, planned - cut), label: "to cut", stage: "Cutting", note: null },
    pile("weld", cut, weld, "Cutting", "Welding", "to weld"),
    pile("paint", weld, paint, "Welding", "Painting", line === "TX" ? "to blast and paint" : "to paint"),
  ];
  if (line !== "TX") return { key: line, planned, piles: [...first, { key: "done", qty: paint, label: "painted", stage: "Painting", note: null }, { key: "deliver", qty: null, label: "delivery not recorded", stage: "Delivery", note: null }] };
  const sent = at("Delivery");
  return { key: line, planned, piles: [...first, pile("deliver", paint, sent, "Painting", "Delivery", "to deliver"), { key: "done", qty: sent, label: "delivered", stage: "Delivery", note: null }] };
}

/** How a line's piles add up to its plan; what a later stage counts ahead of the one before stands in two piles, and is taken off once. */
export function pilesHow(l: LinePiles): How {
  const known = l.piles.filter((p) => p.qty !== null), twice = known.reduce((n, p) => n + p.qty!, 0) - l.planned;
  return {
    counts: "Whole units of the line's plans, each at the station it needs next. A bent unit still waits to weld.",
    lines: [...known.map((p) => ({ label: cap(p.label), value: formatFigure(p.qty!) })), ...(twice ? [{ label: "A stage ahead of the one before", value: formatFigure(0 - twice) }] : []), { label: "Planned", value: formatFigure(l.planned) }],
    source: "Plan files, shift papers" + (l.key === "TX" ? " and the MTR" : ""),
  };
}
