// The same production on another paper (#1419). A department's sheet and the day's final report, or a message and the
// paper after it, write one piece of work in two ways: another step name, no machine, the FG in place of the model. A row
// that says nothing against one recorded already is held back and shown with it; the person puts it back with a press.
// The same line of the same paper is `paperFlags`' (intake.ts); nothing here changes a figure.

import { partNos } from "@/lib/domain/rules/partNumbers";
import { machineKeys, planStageOf } from "@/lib/domain/rules/routing";

/** A row of production as it is compared: recorded, or on a paper still waiting. */
export interface WorkRow {
  day: string; shift: string; stage: string; machine: string; part: string; partsNo: string; qty: number;
  mo: string; /** The model, of its order where the paper wrote the order alone. */ bom: string; fg: string;
  /** Where it stands, for the person: its paper, and what it says. */ where: string;
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
/** Both say it and they differ. A cell that one of them leaves empty is no difference. */
const against = (a: string, b: string): boolean => !!key(a) && !!key(b) && key(a) !== key(b);
const machineAgainst = (a: string, b: string): boolean => against(a, b) && !machineKeys(a).some((x) => machineKeys(b).includes(x));
const partsAgainst = (a: string, b: string): boolean => {
  const x = partNos(a), y = partNos(b);
  return x?.length && y?.length ? !x.some((n) => y.includes(n)) : against(a, b);
};
const orderAgainst = (a: WorkRow, b: WorkRow): boolean =>
  // the FG says something only where neither the order nor the model can be compared: one FG has several models
  against(a.mo, b.mo) || against(a.bom, b.bom) || (!(a.mo && b.mo) && !(a.bom && b.bom) && against(a.fg, b.fg));

/** Whether two rows may be one piece of work, their quantity aside. */
function alike(a: WorkRow, b: WorkRow): boolean {
  return a.day === b.day && key(a.shift) === key(b.shift) && !!key(a.part) && key(a.part) === key(b.part) && key(String(planStageOf(a.stage))) === key(String(planStageOf(b.stage)))
    && !machineAgainst(a.machine, b.machine) && !partsAgainst(a.partsNo, b.partsNo) && !orderAgainst(a, b);
}
/** How much both of them say, the same: the fuller match is taken first. */
const closeness = (a: WorkRow, b: WorkRow): number =>
  [a.mo && b.mo, a.bom && b.bom, a.fg && b.fg, a.machine && b.machine, a.partsNo && b.partsNo, key(a.stage) === key(b.stage)].filter(Boolean).length;

const sum = (rows: readonly WorkRow[]) => rows.reduce((n, r) => n + r.qty, 0);

/** For each row, the rows of `others` it repeats, or null. One of the others answers for one row alone, so a second real
 *  piece of work of the same size is not lost; a total is met by the lines it is the sum of, and lines by their total. */
export function repeatsOf(rows: readonly WorkRow[], others: readonly WorkRow[]): (WorkRow[] | null)[] {
  const out: (WorkRow[] | null)[] = rows.map(() => null), free = new Set(others.keys());
  const pairs = rows.flatMap((r, i) => others.flatMap((o, j) => (r.qty === o.qty && alike(r, o) ? [{ i, j, by: closeness(r, o) }] : []))).sort((a, b) => b.by - a.by || a.i - b.i || a.j - b.j);
  for (const { i, j } of pairs) if (!out[i] && free.has(j)) { out[i] = [others[j]]; free.delete(j); }
  // one line that is the sum of all the lines of the other paper
  rows.forEach((r, i) => {
    if (out[i]) return;
    const of = [...free].filter((j) => alike(r, others[j]));
    if (of.length > 1 && sum(of.map((j) => others[j])) === r.qty) { out[i] = of.map((j) => others[j]); of.forEach((j) => free.delete(j)); }
  });
  // and the lines whose sum the other paper wrote
  for (const j of [...free]) {
    const of = rows.flatMap((r, i) => (!out[i] && alike(r, others[j]) ? [i] : []));
    if (of.length > 1 && sum(of.map((i) => rows[i])) === others[j].qty) { for (const i of of) out[i] = [others[j]]; free.delete(j); }
  }
  return out;
}

/** Why a row is held back, in the words of its card. */
export const repeatSaid = (of: readonly WorkRow[]): string => `Recorded already: ${[...new Set(of.map((o) => o.where))].slice(0, 3).join("; ")}`;
