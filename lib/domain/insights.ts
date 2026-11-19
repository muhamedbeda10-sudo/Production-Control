// Working-day counting for capacity windows: Fridays and the listed holidays
// carry no capacity.

import { dayNumber, parseISODate } from "./dates";

// dayNumber 0 = 1970-01-01 (Thursday): 0=Thu, 1=Fri, 2=Sat, ...
const dowOf = (d: number) => ((d % 7) + 7) % 7;
const isFridayD = (d: number) => dowOf(d) === 1;

/** Working days from `fromISO` to `toISO` INCLUSIVE (Fridays and listed
 *  holidays carry no capacity). Returns 0 when the range is inverted. */
export function workingDaysInclusive(fromISO: string, toISO: string, holidays?: Set<string>): number {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  if (!from || !to) return 0;
  const a = dayNumber(from);
  const b = dayNumber(to);
  if (b < a) return 0;
  let n = 0;
  for (let d = a; d <= b; d++) {
    if (isFridayD(d)) continue;
    if (holidays) {
      const iso = new Date(d * 86400000).toISOString().slice(0, 10);
      if (holidays.has(iso)) continue;
    }
    n++;
  }
  return n;
}
