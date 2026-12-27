import "server-only";
import { factoryDayISO, isoOf, serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { isOff, mtrLines, mtrOutOf, weeklyPlanLines } from "@/lib/tracking/engine";
import { lineOfGroup } from "@/lib/tracking/dayDepts";
import { deptsCompared, handedOver, sideNames, sidesOf, type DeptsCompare, type HandedCompare } from "@/lib/tracking/monthCompare";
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

/** The transformers' components handed over beside those before (month beside month when it can be); null while the MTR
 *  has none. */
export const handedCompare = oncePerInputs(async (day: string): Promise<HandedCompare | null> => {
  const x = await upTo(day);
  if (!x) return null;
  const today = factoryDayISO(new Date()), out = mtrOutOf(mtrLines(x.mtr), x.settings.mtrItems, sheetModels(weeklyPlanLines(x.weekly))).filter((o) => o.day <= x.at).map((o) => ({ ...o, day: isoOf(o.day) })).filter((o) => o.day < today);
  // the MTR runs behind the papers, and today is not over: compared up to its last whole day, so that what is not in yet is no fall
  const to = out.reduce((m, o) => (o.day > m ? o.day : m), ""), sides = to ? sidesOf(to, out.reduce((m, o) => (o.day < m ? o.day : m), to), x.works) : null;
  return sides && { sides, ...sideNames(sides), rows: handedOver(out, sides, x.works), to };
});

/** What each department made beside what it made before; null while no day is recorded up to the one asked. */
export const deptsCompare = (day: string, lines: readonly ProductLine[]): Promise<DeptsCompare | null> => depts(day, lines.join());
const depts = oncePerInputs(async (day: string, lines: string): Promise<DeptsCompare | null> => {
  const x = await upTo(day), sides = x && sidesOf(x.newest, x.first, x.works);
  if (!x || !sides) return x && { sides: null, rows: [], left: [], first: x.first };
  const cells = (await factDeptDays(sides.before.from, sides.now.to)).map((c) => ({ ...c, day: c.day.toISOString().slice(0, 10), line: lineOfGroup(c.group) }));
  return { sides, first: x.first, ...deptsCompared(cells, sides, lines.split(",") as ProductLine[], x.works) };
});
