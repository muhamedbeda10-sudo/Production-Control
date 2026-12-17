// Missing parts (#1130, Beda 17-12): every MO started and not finished, on all three lines, with what each of its
// components' stages still lacks to finish the order: the units left at the stage and, where the stage is recorded by
// Parts #, each part's pieces left and short for the next unit. Read off the engine's orders and its Parts window
// (`orderPartsOf`), never worked out here; the stages a component goes through end at its finish step (Routing, as
// kit readiness: `stagesToFinish`), so Delivery / the MTR is never listed. Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import { stagesToFinish, type FinishOf } from "./assemblyReadiness";
import type { OrderPart, OrderParts, TrackOutput } from "./engine";

/** A part of a stage with pieces left: the Parts window's figures. */
export type MissingPart = Pick<OrderPart, "no" | "name" | "key" | "perUnit" | "needed" | "done" | "left" | "next" | "missing">;
/** A stage of a component with units left to finish the order. */
export interface MissingStage { stage: string; plan: number; done: number; left: number; parts: MissingPart[] }
export interface MissingComponent { component: string; waitsAt: string; stages: MissingStage[] }
export interface MissingOrder {
  line: ProductLine; mo: string; soi: string; fgBom: string; month: string;
  /** The engine's order status: In Progress or Delayed. */
  status: string;
  planned: number; done: number; due: string | null; href: string;
  components: MissingComponent[];
}

/** Started = anything done at any stage of any component, by whole units or by pieces (the engine's plan status rule,
 *  ADR 0024, read on the Parts window so it holds for all three lines). */
const started = (p: OrderParts) => p.components.some((c) => c.stages.some((s) => s.done > 0 || s.parts.some((x) => x.done > 0)));

/** Every MO started and not finished, with its components' stages up to the finish step that still have units left
 *  (and their parts with pieces left), in the engine's order list order. */
export function missingPartsOf(out: TrackOutput, partsOf: readonly OrderParts[], finishOf?: FinishOf): MissingOrder[] {
  const byKey = new Map(partsOf.map((p) => [p.key, p]));
  const rows: MissingOrder[] = [];
  for (const o of out.result.orders) {
    const line = screenLineOf(o.tab), planned = Number(o.plannedQty) || 0, done = Number(o.done) || 0, parts = byKey.get(String(o.key));
    if (!line || !parts || planned <= 0 || done >= planned || o.planStatus === "Finished" || !started(parts)) continue;
    const components = parts.components.flatMap((c) => {
      const stages = stagesToFinish(parts.line, c, finishOf).filter((s) => s.stage && s.left > 0).map((s) => ({
        stage: s.stage, plan: s.plan, done: s.done, left: s.left,
        parts: s.parts.filter((x) => x.left > 0).map(({ no, name, key, perUnit, needed, done, left, next, missing }) => ({ no, name, key, perUnit, needed, done, left, next, missing })),
      }));
      return stages.length ? [{ component: c.component, waitsAt: stages[0].stage, stages }] : [];
    });
    if (!components.length) continue;
    const mo = text(o.mo) || text(o.key);
    rows.push({
      line, mo, soi: text(o.soi), fgBom: parts.fgBom || text(o.fgCode), month: parts.month, status: String(o.status ?? ""), planned, done,
      due: typeof o.dueDay === "number" ? isoOf(o.dueDay) : null, href: orderHref({ mo, line }), components,
    });
  }
  return rows;
}
