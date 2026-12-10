// A BOM group row's Achv. on the Plan Tracker (both lines): the same measure as its MO rows, weighted by their
// quantities — each MO row shows the plan's own progress (the engine's Achievement), so the group shows their
// quantity-weighted mean, never units finished over units ordered (audit 09-12: MOs at 86% read 0% as a group).
/** An order's Achievement as every screen shows it (the one fallback, #276): the engine's own when it gives one, else
 *  units done over units planned; null with none planned. */
export function achievementOr(engine: unknown, complete: number, required: number): number | null {
  return typeof engine === "number" ? engine : required > 0 ? complete / required : null;
}
/** An order's Remaining as every screen shows it: the engine's own when it gives one, else planned less done (never below 0). */
export function remainingOr(engine: unknown, complete: number, required: number): number {
  return typeof engine === "number" ? engine : Math.max(0, required - complete);
}

export function groupAchievement(members: readonly { required: number; complete: number; achievement: number | null }[]): number | null {
  let req = 0, got = 0;
  for (const m of members) {
    if (m.required <= 0) continue;
    req += m.required;
    got += achievementOr(m.achievement, m.complete, m.required)! * m.required;
  }
  return req > 0 ? got / req : null;
}
