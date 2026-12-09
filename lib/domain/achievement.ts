// A BOM group row's Achv. on the Plan Tracker (both lines): the same measure as its MO rows, weighted by their
// quantities — each MO row shows the plan's own progress (the engine's Achievement), so the group shows their
// quantity-weighted mean, never units finished over units ordered (audit 09-12: MOs at 86% read 0% as a group).
export function groupAchievement(members: readonly { required: number; complete: number; achievement: number | null }[]): number | null {
  let req = 0, got = 0;
  for (const m of members) {
    if (m.required <= 0) continue;
    req += m.required;
    got += (m.achievement ?? m.complete / m.required) * m.required;
  }
  return req > 0 ? got / req : null;
}
