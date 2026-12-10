// The line a production row under review is on, for the recording right (#271, audit PERM-2): known for sure only from
// the plan its MO is on, else from an FG named for a line (FG-LV… / FG-SUSA… / FG-SBSA… / FG-MB… the panels' and the
// boxes', FG-<digits> the transformers'). Null when neither says: such a row needs only a Plan Tracker the person sees.
// Pure: the inputs' plans in, the lines out.
import { ENG, type TrackInputs } from "./engine";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

const moNo = (s: unknown) => /\d{4,}(-\d+)?/.exec(String(s ?? ""))?.[0] ?? "";

/** Each plan MO's number (48034-001, however it is typed) and the line whose Plan Tracker shows it. */
export function moLines(inp: Pick<TrackInputs, "plans">): Map<string, ProductLine> {
  const out = new Map<string, ProductLine>();
  for (const tab of ["TX", "LV", "MB"] as const) {
    const line = screenLineOf(tab)!;
    for (const r of inp.plans[tab] ?? []) { const n = moNo(r[ENG.PLAN[tab].mo]); if (n) out.set(n, line); }
  }
  return out;
}

/** The line of a row under review when it is known for sure, else null. */
export function paperRowLine(row: { mo: string; fg: string }, mos: ReadonlyMap<string, ProductLine>): ProductLine | null {
  const byMo = mos.get(moNo(row.mo));
  if (byMo) return byMo;
  const fg = row.fg.trim();
  return /^FG-(LV|SUSA|SBSA|MB)/i.test(fg) ? "LV" : /^FG-\d/i.test(fg) ? "TR" : null;
}
