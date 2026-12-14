// The route check of a paper row (#762): whether its stage and machine are on its part's route (Routing, the one rule in
// lib/domain/rules/routing.ts). Read by the recording card (a warning on the row) and by Log › Data quality (Off route).
// Pure.
import { partNos } from "@/lib/domain/rules/partNumbers";
import type { Routing } from "@/lib/domain/rules/routing";

/** A paper row as written: its line (TR / LV / MB, or the engine's TX / LV / MB; null: not known), component, Parts #,
 *  stage and machine. */
export interface PaperRowRoute { line: string | null; part: string; partsNo: string; stage: string; machine: string }

/** Why the row is off its route, or null (on it, its line not known, no route for its part, an unreadable Parts #). */
export function offRouteOf(routing: Routing, r: PaperRowRoute): string | null {
  const nos = partNos(r.partsNo);
  if (!r.line || nos === null) return null;
  return routing.offRoute({ line: r.line, component: r.part.trim(), partNos: nos, stage: r.stage.trim(), machine: r.machine.trim() });
}
