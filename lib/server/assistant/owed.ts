import "server-only";
import { type OwedCell, type OwedShown } from "@/lib/domain/assistant/owed";
import { owedPapers } from "@/lib/server/machinePapers";
import { papersOfDay } from "@/lib/server/tracking";

// The papers a day still owes, as the chat shows them (#1419): what the pages say (R025), read anew each time it is
// looked at.

export async function owedShown(day: string): Promise<OwedShown | null> {
  const [owed, chips] = await Promise.all([owedPapers(day), papersOfDay(day)]);
  if (!owed || !chips) return null;
  const has = (list: readonly { dept: string; shift: string }[], dept: string, shift: string) => list.some((m) => m.dept === dept && m.shift === shift);
  const cell = (dept: string, shift: "Day" | "Night"): OwedCell => {
    if (has(owed.coming, dept, shift)) return "coming";
    if (has(owed.missing, dept, shift)) return "missing";
    if (has(owed.later, dept, shift)) return "later";
    return chips.some((c) => c.dept === dept && (shift === "Day" ? c.day : c.night) === "ok") ? "in" : "none";
  };
  return {
    day, rows: [...new Set(chips.map((c) => c.dept))].map((dept) => ({ dept, Day: cell(dept, "Day"), Night: cell(dept, "Night") })),
    machines: owed.machines.map(({ machine, shift, coming }) => ({ machine, shift, coming })),
  };
}
