// A merged BOM row (one row standing for several MOs) on the Plan Tracker:
// what its spec columns and its Fins column show for the MOs under it.

/** One member of the group, in the order it is shown on screen. */
export interface GroupMember {
  mo: string;
  /** Pieces this MO can still ACCEPT at this stage — its chain headroom
   *  (painted ≤ shot blasted ≤ welded ≤ cut ≤ order qty, less OSP). Infinity when no
   *  quantity bounds it. */
  capAdd: number;
  /** Pieces that can be taken BACK off this MO without contradicting the
   *  stage after it. */
  capSub: number;
}

// ---- the spec columns on a merged BOM row ----

/**
 * What a group of MOs says about one spec column: the value when they agree,
 * `""` when none of them carries it, and `null` when they disagree.
 *
 * Setting a spec on the group row writes the SAME value to every MO under it,
 * so the three readings are what the row has to tell apart before that: a
 * value to show, an empty cell to fill, or a genuine disagreement the planner
 * is about to overwrite.
 */
export function agreedSpec(values: readonly (string | null | undefined)[]): string | null {
  const seen = [...new Set(values.map((v) => v?.trim() ?? "").filter((v) => v !== ""))];
  return seen.length === 0 ? "" : seen.length === 1 ? seen[0] : null;
}


// ---- FINS on a merged row ----

/** One member of a merged BOM, as the Fins column sees it. */
export interface FinsRow {
  mo: string;
  /** The order quantity — the most tanks this MO could ever have finned. */
  required: number;
  /** The Fins column as it stands. Free text, so it may be anything. */
  fins: string | null;
}

/**
 * Fins is not a spec, it is a COUNT: how many of the order's tanks carry fins.
 * The registry writes it at or below the order quantity on every BOM that has
 * it (39 tanks, 28 finned; 36 tanks, 32 finned), so a merged row spreads a
 * typed total exactly as it spreads a stage quantity — each MO filled to its
 * own quantity before the next is touched, a correction off the last MOs
 * first.
 *
 * Null when any MO's Fins is written as text rather than a number: there is no
 * arithmetic to do then, and guessing would overwrite what the planner wrote.
 * Those groups stay per-MO.
 */
export function finsGroup(rows: readonly FinsRow[]): { members: GroupMember[]; current: number } | null {
  const members: GroupMember[] = [];
  let current = 0;
  for (const r of rows) {
    const raw = (r.fins ?? "").trim();
    const n = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0) return null;
    current += n;
    members.push({ mo: r.mo, capAdd: Math.max(0, r.required - n), capSub: n });
  }
  return { members, current };
}
