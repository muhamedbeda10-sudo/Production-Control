import "server-only";
import { getLvTracker, type LvTrackerRow } from "./lvTracker";
import { LV_ITEM, LV_PRESS, lvStepOf, lvWaiting, lvWorklistBucket, type LvMakeStep, type LvStage, type LvState } from "@/lib/domain/lv";
import { mbPartNameCounted, type MbPart } from "@/lib/domain/meterBox";

// An LV stage's worklist. The transformer worklists are cut from the WEEKLY
// schedule, which promises each component a date; the panels have no weekly
// plan, so a stage's list is the monthly plan read against the ledger: every
// open panel order the stage before has fed and this stage has not finished,
// urgent first, the plan's order otherwise. A meter box made part by part
// lands once per part — each part is worked on its own. A part pressed
// after its punch (the box, the bottom cover) lands on Punching twice: once
// for its punch and once for its press, which takes what is punched.

export interface LvWorklistRow extends LvTrackerRow {
  /** The row's key on the list: the MO, or the MO and part — and the press, on a press row. */
  key: string;
  /** What the row records: the list's stage — or, on Punching, a pressed part's press. */
  step: LvMakeStep;
  /** What the row records: the panel / whole box (PNL) or one part's code. */
  item: string;
  /** The part this row is, on a meter box made part by part. */
  part: MbPart | null;
  /** The part's name ("DM Box assy", "Hinge cover ×3" where a box takes several), or null for a panel. */
  partName: string | null;
  /** The row's own position — the part's, or the order's. */
  rowState: LvState;
  /** Panels this stage still owes: what the stage before finished, less
   *  what this one has — a part's in its own pieces. */
  waiting: number;
  /** Panels done at this stage. */
  done: number;
}

export interface LvWorklist {
  stage: LvStage;
  /** Orders with something to do at this stage. */
  rows: LvWorklistRow[];
  /** Orders waiting on the stage before — it has not fed them yet, or this
   *  stage has done everything it handed over so far. */
  upstream: LvWorklistRow[];
  /** Orders finished at this stage, still open. */
  finished: LvWorklistRow[];
  /** Orders with no quantity yet that nothing has reached — no plan to work from. */
  unplanned: LvWorklistRow[];
  /** ⏸ open orders the planner paused — out of every list above, named once. */
  held: LvWorklistRow[];
}

/** One row of a stage's list: the whole order (a panel), or one part — at
 *  the stage, or at its press. */
function rowOf(r: LvTrackerRow, step: LvMakeStep, part: { item: string; part: MbPart; state: LvState } | null = null): LvWorklistRow {
  const s = part?.state ?? r.state;
  const key = part ? `${r.mo}|${part.item}` : r.mo;
  return {
    ...r, key: step === LV_PRESS ? `${key}|${LV_PRESS}` : key, step, item: part?.item ?? LV_ITEM, part: part?.part ?? null,
    partName: part ? mbPartNameCounted(part.part, r.mbKind) : null, rowState: s, waiting: lvWaiting(s, step), done: lvStepOf(s, step),
  };
}

/** The rows one order puts on a stage's list: itself, or each of its parts —
 *  on Punching, a pressed part's punch and its press. */
function rowsOf(r: LvTrackerRow, stage: LvStage): LvWorklistRow[] {
  if (!r.parts) return [rowOf(r, stage)];
  return r.parts.flatMap((p) => (stage === "Punching" && p.state.punched !== undefined ? [rowOf(r, stage, p), rowOf(r, LV_PRESS, p)] : [rowOf(r, stage, p)]));
}

export async function getLvWorklist(stage: LvStage): Promise<LvWorklist> {
  const open = (await getLvTracker()).filter((r) => r.status === "open");
  const all = open.filter((r) => !r.hold.onHold);

  const buckets = { rows: [] as LvWorklistRow[], upstream: [] as LvWorklistRow[], finished: [] as LvWorklistRow[], unplanned: [] as LvWorklistRow[] };
  // a held order is named once, whole — not once per part
  const held: LvWorklistRow[] = open.filter((r) => r.hold.onHold).map((r) => rowOf(r, stage));
  for (const r of all) for (const row of rowsOf(r, stage)) buckets[lvWorklistBucket(row.rowState, row.step)].push(row);
  // the side lists name ORDERS, so a box's parts leave them as one entry: not
  // there at all while a part is on the list, waiting on the stage before
  // while any part is, finished only once every part is
  const seen = new Set(buckets.rows.map((row) => row.mo));
  for (const k of ["upstream", "unplanned", "finished"] as const) {
    buckets[k] = buckets[k].filter((row) => (seen.has(row.mo) ? false : (seen.add(row.mo), true)));
  }
  const byUrgency = (a: LvWorklistRow, b: LvWorklistRow) => Number(b.urgent) - Number(a.urgent) || Number(b.priority) - Number(a.priority);
  buckets.rows.sort(byUrgency);
  return { stage, ...buckets, held };
}
