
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
