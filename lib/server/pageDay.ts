import "server-only";
import { factoryDayISO, isoOf, parseISODate } from "@/lib/domain/dates";
import type { PageDay, PageShift } from "@/lib/domain/pageDay";
import { recordedDays } from "./tracking";

/** The one day and shift the five pages read (#1256): `?day=`, else the newest recorded day; `?shift=day|night`, else
 *  both. A day after today is today's. */
export async function pageDay(sp: { day?: string; shift?: string }): Promise<PageDay> {
  const today = factoryDayISO(new Date());
  const days = ((await recordedDays()) ?? []).map(isoOf);
  const newest = days[0] ?? today;
  const asked = sp.day && parseISODate(sp.day) ? sp.day : null;
  const named = sp.shift?.toLowerCase(); // a report's link writes Day / Night
  const shift: PageShift = named === "day" || named === "night" ? named : "full";
  return { day: asked ? (asked > today && asked > newest ? (today > newest ? today : newest) : asked) : newest, shift, newest, today, days };
}
