// The day or period a person picked goes with them to the next screen of the menu (#842, Beda 15-12): a screen of
// one day (Today, Dashboard, Orders, Records, Handover) opens on the day picked on the last one, a screen of a
// period (Records, a report of a period) on its period. It stays in the address, as every filter does.
// Pure: what a link from the menu carries. The line is carried beside it (components/LineContext useCarryLine).


const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The screens that read `?day=` (one day). */
const DAY_SCREENS = ["/today", "/dashboard", "/more", "/orders", "/trace", "/reports", "/records", "/handover"];
/** The screens that read `?shift=` as day | night, both when it is not there (#1256). */
const SHIFT_SCREENS = ["/today", "/more", "/orders", "/trace", "/reports", "/records", "/handover"];
/** The screens that read `?from=&to=` (a period). */
const PERIOD_SCREENS = ["/reports", "/records"];

const pathOf = (href: string) => href.split(/[?#]/)[0];
/** A screen of the list: the path itself, or a report (/reports/<slug>). */
const reads = (list: readonly string[], asked: string) => { const path = asked; return list.some((s) => path === s || (s === "/reports" && path.startsWith("/reports/"))); };

/** `href` with the day or period of the address on screen (`search`), where the screen it opens reads one and its own
 *  link names none. */
export function carryPeriod(href: string, search: string): string {
  const here = new URLSearchParams(search);
  const day = here.get("day"), from = here.get("from"), to = here.get("to");
  const path = pathOf(href);
  const [base, hash = ""] = href.split("#");
  const [, query = ""] = base.split("?");
  const q = new URLSearchParams(query);
  if (q.has("day") || q.has("from") || q.has("to")) return href;
  const shift = here.get("shift");
  const withShift = (shift === "day" || shift === "night") && !q.has("shift") && reads(SHIFT_SCREENS, path);
  if (withShift) q.set("shift", shift);
  if (from && to && ISO.test(from) && ISO.test(to) && from <= to && reads(PERIOD_SCREENS, path)) { q.set("from", from); q.set("to", to); }
  else if (day && ISO.test(day) && reads(DAY_SCREENS, path)) q.set("day", day);
  // a period of one day is that day to a screen of one day
  else if (from && from === to && ISO.test(from) && reads(DAY_SCREENS, path)) q.set("day", from);
  else if (!withShift) return href;
  return `${path}?${q}${hash ? `#${hash}` : ""}`;
}
