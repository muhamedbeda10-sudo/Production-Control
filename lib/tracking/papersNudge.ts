// The 10:00 missing-papers nudge (#628 phase 5): the papers the last working day expected (Plant setup's expected papers,
// the engine's Paper gaps) and did not get, per department and shift, and a data-quality figure: received of expected.
// Read off the day's chips (lib/tracking/paperChecks.ts expectedPapers), no rule of its own. Pure.
import { formatDayShort } from "@/lib/domain/format";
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

export function papersNudgeMarkdown(p: PapersOfDay): string {
  const head = `${p.received} of ${p.expected} expected papers of ${formatDayShort(p.day)} are recorded. Missing:`;
  return [head, "| Department | Line | Shift |", "|---|---|---|", ...p.missing.map((m) => `| ${m.dept} | ${m.line} | ${m.shift} |`),
    "Send the photos on WhatsApp, or tick No production on Shifts for a shift that made nothing."].join("\n");
}
