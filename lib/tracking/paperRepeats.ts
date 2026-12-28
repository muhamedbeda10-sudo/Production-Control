// The same production on another paper (#1419). A department's sheet and the day's final report, or a message and the
// paper after it, write one piece of work in two ways: another step name, no machine, the order in place of the model. A
// row that says nothing against one recorded already, its quantity the same, is held back and shown with it; the person
// puts it back with a press. What only may be the same is recorded and marked. Within a paper one recorded row
// answers for one row: a paper does not write a piece of work twice. For another paper it answers again. The same line of the same paper is `paperFlags`' (intake.ts); nothing here changes a figure.

import { partNos } from "@/lib/domain/rules/partNumbers";
import { machineKeys, planStageOf } from "@/lib/domain/rules/routing";

/** A row of production as it is compared: recorded, or on a paper still waiting. */
export interface WorkRow {
  day: string; shift: string; stage: string; machine: string; part: string; partsNo: string; qty: number;
  mo: string; /** The model, of its order where the paper wrote the order alone. */ bom: string; fg: string;
  /** Where it stands, for the person: its paper, and what it says. */ where: string;
  /** The card of the paper it waits on; none: it is recorded. */ card?: number;
}
/** What a row was met with: the rows it repeats, or one that may be the same work. */
export interface Met { same: WorkRow[] | null; maybe: WorkRow | null; /** One may be the total the other is in. */ total: WorkRow | null }

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
/** Both say it and they differ. A cell that one of them leaves empty is no difference. */
const against = (a: string, b: string): boolean => !!key(a) && !!key(b) && key(a) !== key(b);
const machineAgainst = (a: string, b: string): boolean => against(a, b) && !machineKeys(a).some((x) => machineKeys(b).includes(x));
/** Whether they may be of one order. `unsure`: each names one, the model here and the FG there, and nothing compares them. */
function orders(a: WorkRow, b: WorkRow): "one" | "unsure" | "two" {
  const mo = !!a.mo && !!b.mo, bom = !!a.bom && !!b.bom;
  // the FG says something only where neither the order nor the model can be compared: one FG has several models
  if (against(a.mo, b.mo) || against(a.bom, b.bom) || (!mo && !bom && against(a.fg, b.fg))) return "two";
  return mo || bom || (a.fg && b.fg) || !(a.mo || a.bom || a.fg) || !(b.mo || b.bom || b.fg) ? "one" : "unsure";
}

/** A row that can still answer for others: the part numbers of it that no row has taken yet (null: it names none). */
interface Free { row: WorkRow; left: number[] | null; whole: boolean }
const freeOf = (row: WorkRow): Free => ({ row, left: partNos(row.partsNo)?.length ? partNos(row.partsNo)! : null, whole: true });

/** How a row stands to a free one, their quantity aside. `one`: the same work, or a part of its numbers; `inside`: the
 *  free one is some of the row's numbers; `maybe`: they share numbers only, or nothing says whether the order is one. */
function stands(a: WorkRow, f: Free): "one" | "inside" | "maybe" | null {
  const b = f.row, order = orders(a, b);
  if (a.day !== b.day || key(a.shift) !== key(b.shift) || !key(a.part) || key(a.part) !== key(b.part) || key(String(planStageOf(a.stage))) !== key(String(planStageOf(b.stage)))) return null;
  if (machineAgainst(a.machine, b.machine) || order === "two") return null;
  const mine = partNos(a.partsNo), sure = order === "one";
  if (!mine?.length || !f.left) return against(a.partsNo, b.partsNo) || !f.whole ? null : sure ? "one" : "maybe";
  if (mine.every((n) => f.left!.includes(n))) return sure ? "one" : "maybe";
  if (f.left.every((n) => mine.includes(n))) return sure ? "inside" : "maybe";
  return mine.some((n) => f.left!.includes(n)) ? "maybe" : null;
}
/** How much both of them say, the same: the fuller match is taken first. */
const closeness = (a: WorkRow, b: WorkRow): number =>
  [a.mo && b.mo, a.bom && b.bom, a.fg && b.fg, a.machine && b.machine, a.partsNo && b.partsNo, key(a.stage) === key(b.stage)].filter(Boolean).length;
/** Whether `a` names what `b` leaves empty: its machine or its part numbers. */
const finer = (a: WorkRow, b: WorkRow): boolean => (!!key(a.machine) && !key(b.machine)) || (!!key(a.partsNo) && !key(b.partsNo));
/** A figure with no machine or no part number and a smaller one that names it, all else the same: the one may be the total
 *  the other is in. Their sum is met where all its lines stand together; here some stand on another paper, or were left. */
const within = (a: WorkRow, f: Free): boolean => { const b = f.row; return f.whole && finer(a, b) !== finer(b, a) && (finer(a, b) ? a.qty < b.qty : a.qty > b.qty) && ["one", "inside"].includes(stands(a, f) ?? ""); };
/** A quantity is of each part number its row names, so only lines of the same numbers (or of none) add up to one. */
const sameNumbers = (a: WorkRow, b: WorkRow): boolean => { const n = (r: WorkRow) => { const of = partNos(r.partsNo); return of?.length ? [...new Set(of)].sort((x, y) => x - y).join() : key(r.partsNo); }; return n(a) === n(b); };
const sum = (rows: readonly WorkRow[]) => rows.reduce((n, r) => n + r.qty, 0);

/** Meets rows of one paper with those that can be repeated: what a row was met with answers for no other row of it, so a
 *  second real piece of work of the same size is not lost. Another paper is met by a function of its own. */
export function meetRows(known: readonly WorkRow[]): (rows: readonly WorkRow[]) => Met[] {
  let free = known.map(freeOf);
  const spend = (f: Free, by?: WorkRow) => {
    const taken = by && f.left ? partNos(by.partsNo) ?? [] : [];
    f.left = taken.length ? f.left!.filter((n) => !taken.includes(n)) : f.left; f.whole = false;
    if (!taken.length || !f.left!.length) free = free.filter((x) => x !== f);
  };
  return (rows) => {
    const same: (WorkRow[] | null)[] = rows.map(() => null);
    const pairs = rows.flatMap((r, i) => free.flatMap((f, j) => (r.qty === f.row.qty && stands(r, f) === "one" ? [{ i, j, f, by: closeness(r, f.row) }] : []))).sort((a, b) => b.by - a.by || a.i - b.i || a.j - b.j);
    for (const { i, f } of pairs) if (!same[i] && free.includes(f) && stands(rows[i], f) === "one") { same[i] = [f.row]; spend(f, rows[i]); }
    rows.forEach((r, i) => {
      if (same[i]) return;
      // one line whose part numbers the other paper wrote line by line, each with this quantity
      const own = partNos(r.partsNo) ?? [], got: Free[] = [];
      for (const f of free) if (f.row.qty === r.qty && stands(r, f) === "inside" && !got.some((g) => g.left!.some((n) => f.left!.includes(n)))) got.push(f);
      // or that is the sum of all the lines of the other paper
      const lines = free.filter((f) => f.whole && sameNumbers(r, f.row) && stands(r, f) === "one");
      const of = got.length > 1 && got.reduce((n, f) => n + f.left!.length, 0) === new Set(own).size ? got : lines.length > 1 && sum(lines.map((f) => f.row)) === r.qty ? lines : [];
      if (of.length) { same[i] = of.map((f) => f.row); of.forEach((f) => spend(f)); }
    });
    // and the lines whose sum the other paper wrote
    for (const f of [...free]) {
      const of = f.whole ? rows.flatMap((r, i) => (!same[i] && sameNumbers(r, f.row) && stands(r, f) === "one" ? [i] : [])) : [];
      if (of.length > 1 && sum(of.map((i) => rows[i])) === f.row.qty) { for (const i of of) same[i] = [f.row]; spend(f); }
    }
    return rows.map((r, i) => ({ same: same[i], maybe: same[i] ? null : free.find((f) => f.row.qty === r.qty && ["maybe", "inside"].includes(stands(r, f) ?? ""))?.row ?? null, total: same[i] ? null : free.find((f) => within(r, f))?.row ?? null }));
  };
}

const wheres = (of: readonly WorkRow[]) => [...new Set(of.map((o) => o.where))].slice(0, 3).join("; ");
/** Why a row is held back, and why one is only to be looked at, in the words of its card. */
export const repeatSaid = (of: readonly WorkRow[]): string => `Recorded already: ${wheres(of)}`;
export const maybeSaid = (of: WorkRow): string => `May be the same work as ${of.where}`;
export const totalSaid = (r: WorkRow, of: WorkRow): string => `${r.qty < of.qty ? "May be in the total" : "May be the total that holds the row"} of ${of.where}`;
