
import { formatFigure } from "@/lib/domain/format";
import type { How } from "@/lib/domain/how";
import type { PaperChip } from "./paperChecks";

export interface MissingPaper { dept: string; line: string; shift: "Day" | "Night" }
export interface PapersOfDay { day: string; expected: number; received: number; missing: MissingPaper[] }

export function papersOfDayOf(day: string, chips: readonly PaperChip[]): PapersOfDay {
  const missing: MissingPaper[] = [];
  let expected = 0;
  for (const c of chips) {
    for (const [shift, s] of [["Day", c.day], ["Night", c.night]] as const) {
      if (s === "none") continue;
      expected++;
      if (s === "missing") missing.push({ dept: c.dept, line: c.line, shift });
    }
  }
  return { day, expected, received: expected - missing.length, missing };
}

export const papersHow = (p: Omit<PapersOfDay, "day">): How => ({
  counts: "One paper for each department and shift that is expected to hand one in on the day.",
  lines: [{ label: "Expected", value: formatFigure(p.expected) }, { label: "Missing", value: formatFigure(0 - p.missing.length) }, { label: "In", value: formatFigure(p.received) }],
  rule: "A shift with no work, or ticked No production, expects none.", source: "Recorded papers",
});
