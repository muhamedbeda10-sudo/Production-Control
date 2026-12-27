import "server-only";
import { monthTitle } from "@/lib/domain/dateSlicer";
import { isoOf, serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { isOff, mtrLines, mtrOutOf, weeklyPlanLines } from "@/lib/tracking/engine";
import { lineOfGroup } from "@/lib/tracking/dayDepts";
import { deptsCompared, deptSides, handedOver, monthSides, type DeptsCompare, type HandedCompare } from "@/lib/tracking/monthCompare";
import { sheetModels } from "@/lib/tracking/weekReality";
import { factDeptDays } from "./facts";
import { oncePerInputs } from "./perInputs";
import { recordedDays, reportFor } from "./tracking";

// Better or worse than before, on a day (R034, #1348): what the MTR took, and what the departments made. Two reads: the
// departments' wait until each recorded day of both sides is of the inputs in force.

/** The recorded days up to a day, with the inputs and the plant's calendar. */
async function upTo(day: string) {
  const at = serialOf(day), days = ((await recordedDays()) ?? []).filter((x) => at !== null && x <= at), newest = days[0], first = days.at(-1), rep = newest === undefined ? null : await reportFor(isoOf(newest), "full");
  if (!rep || at === null || newest === undefined || first === undefined) return null;
  const { settings, mtr, weekly } = rep.inp;
  return { at, newest: isoOf(newest), first: isoOf(first), works: (d: string) => !isOff(serialOf(d)!, settings.offDays), settings, mtr, weekly };
}

/** The transformers' components handed over this month beside the month before; null while the MTR has none. */
export const handedCompare = oncePerInputs(async (day: string): Promise<HandedCompare | null> => {
  const x = await upTo(day);
  if (!x) return null;
  const out = mtrOutOf(mtrLines(x.mtr), x.settings.mtrItems, sheetModels(weeklyPlanLines(x.weekly))).filter((o) => o.day <= x.at).map((o) => ({ ...o, day: isoOf(o.day) }));
  // the MTR runs behind the papers: the month is compared up to the last day it has, so that days not in yet are no fall
  const to = out.reduce((m, o) => (o.day > m ? o.day : m), ""), sides = to ? monthSides(to, x.works) : null, name = (d: string) => monthTitle(d).split(" ")[0];
  return sides && { sides, now: name(sides.now.from), before: name(sides.before.from), rows: handedOver(out, sides), to };
});

/** What each department made beside what it made before; null while no day is recorded up to the one asked. */
export const deptsCompare = (day: string, lines: readonly ProductLine[]): Promise<DeptsCompare | null> => depts(day, lines.join());
const depts = oncePerInputs(async (day: string, lines: string): Promise<DeptsCompare | null> => {
  const x = await upTo(day), sides = x && deptSides(x.newest, x.first, x.works);
  if (!x || !sides) return x && { sides: null, rows: [], left: [], first: x.first };
  const cells = (await factDeptDays(sides.before.from, sides.now.to)).map((c) => ({ ...c, day: c.day.toISOString().slice(0, 10), line: lineOfGroup(c.group) }));
  return { sides, first: x.first, ...deptsCompared(cells, sides, lines.split(",") as ProductLine[]) };
});
