// The line a production row under review is on, for the recording right (#271, audit PERM-2): known for sure only from
// the plan its MO is on, else from an FG named for a line (fgLine). Null when neither says: such a row needs only a Plan
// Tracker the person sees. Pure: the inputs' plans in, the lines out.
import type { TrackInputs } from "./engine";
import { PLAN } from "./engine/layout";
import { moNo } from "./paperChecks";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

/** The line an FG code names: FG-MB… the meter boxes', FG-LV… / FG-SUSA… / FG-SBSA… the panels', FG-<digits> the
 *  transformers'; null for any other (a standard part, a blank). The Log's lineOfLog reads it too. */
export function fgLine(fg: string): ProductLine | null {
  const f = fg.trim();
  return /^FG-MB/i.test(f) ? "MB" : /^FG-(LV|SUSA|SBSA)/i.test(f) ? "LV" : /^FG-\d/i.test(f) ? "TR" : null;
}

/** Each plan MO's number and the line whose Plan Tracker shows it. */
export function moLines(inp: Pick<TrackInputs, "plans">): Map<string, ProductLine> {
  const out = new Map<string, ProductLine>();
  for (const tab of ["TX", "LV", "MB"] as const) {
    const line = screenLineOf(tab)!;
    for (const r of inp.plans[tab] ?? []) { const n = moNo(String(r[PLAN[tab].mo] ?? "")); if (n) out.set(n, line); }
  }
  return out;
}

/** The refusal's words for a row on a line the person may not record or fix on (Record papers, the Log's fixes). */
export const OFF_LINE = "on a line whose Plan Tracker is not opened for your account";

/** Whether a row whose line(s) are known lies off the person's lines (none of them theirs). A row whose line nothing
 *  says is never off: the right on some line was asked already. */
export function offLine(lines: ProductLine | readonly ProductLine[] | null, may: ReadonlySet<ProductLine>): boolean {
  const ls = lines === null ? [] : typeof lines === "string" ? [lines] : lines;
  return ls.length > 0 && !ls.some((l) => may.has(l));
}

/** The line of a row under review when it is known for sure (its MO's plan, else its FG), else null. */
export function paperRowLine(row: { mo: string; fg: string }, mos: ReadonlyMap<string, ProductLine>): ProductLine | null {
  return mos.get(moNo(row.mo)) ?? fgLine(row.fg);
}
