// The week of its month an order is planned in — the monthly plan's WEEK
// column. The planner writes it in a few ways: "WEEK 3", "WEEK 1-3" (spread
// over the month's first three weeks), "DEC" (pushed into next month), or
// "-" (not placed yet). The import keeps it as written, tidied
// (cleanPlanWeek); the Plan Tracker filters by it — a single week takes in
// the orders spread over a range that covers it (planWeekMatches).

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;

/** At most this long once tidied — anything longer is a note, not a week. */
const MAX_LEN = 20;

/** The cell as the order keeps it: trimmed, one space, upper case, "W3" /
 *  "Week3" as "WEEK 3", a range as "WEEK 1-3"; a blank or a dash is none. */
export function cleanPlanWeek(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).replace(/\s+/g, " ").trim().toUpperCase();
  if (!s || /^[-–—_.]+$/.test(s)) return null;
  // a bare number is a week of the month
  if (/^\d{1,2}$/.test(s)) s = `WEEK ${Number(s)}`;
  const w = /^(?:WEEK|WK|W)\.?\s*(\d{1,2})(?:\s*(?:-|–|TO|&|,)\s*(?:(?:WEEK|WK|W)\.?\s*)?(\d{1,2}))?$/.exec(s);
  if (w) {
    const a = Number(w[1]);
    const b = w[2] === undefined ? null : Number(w[2]);
    return b === null || b === a ? `WEEK ${a}` : `WEEK ${Math.min(a, b)}-${Math.max(a, b)}`;
  }
  return s.slice(0, MAX_LEN);
}

/** The weeks of the month a label covers: [3] for "WEEK 3", [1, 2, 3] for
 *  "WEEK 1-3"; empty for a label that names no week ("DEC"). */
export function planWeekNumbers(label: string | null | undefined): number[] {
  const m = /^WEEK (\d{1,2})(?:-(\d{1,2}))?$/.exec(label ?? "");
  if (!m) return [];
  const a = Number(m[1]);
  const b = m[2] === undefined ? a : Number(m[2]);
  if (b - a > 6) return [a];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** The filter's value for orders with no week. */
export const NO_WEEK = "none";

/** Whether an order's week passes the filter's pick: "WEEK 2" takes the
 *  orders planned in week 2 and those spread over a range covering it; any
 *  other label matches itself; NO_WEEK the orders with none; "" everything. */
export function planWeekMatches(label: string | null | undefined, pick: string): boolean {
  if (!pick) return true;
  if (pick === NO_WEEK) return !label;
  if (!label) return false;
  const wanted = planWeekNumbers(pick);
  if (wanted.length === 1) return planWeekNumbers(label).includes(wanted[0]);
  return label === pick;
}

function sortKey(label: string): number {
  const n = planWeekNumbers(label);
  if (n.length > 0) return n[0] * 100 + n.length; // WEEK 1, WEEK 1-3, WEEK 2 …
  const mo = MONTHS.findIndex((m) => label.startsWith(m));
  return mo >= 0 ? 10_000 + mo : 20_000;
}

/** The filter's choices for a set of orders' weeks: each single week any of
 *  them covers (a range adds every week in it), then the other labels — a
 *  month pushed into, a note — then "No week" when some have none. */
export function planWeekOptions(labels: readonly (string | null | undefined)[]): { value: string; label: string }[] {
  const weeks = new Set<number>();
  const others = new Set<string>();
  let none = false;
  for (const l of labels) {
    if (!l) { none = true; continue; }
    const n = planWeekNumbers(l);
    if (n.length > 0) n.forEach((w) => weeks.add(w));
    else others.add(l);
  }
  return [
    ...[...weeks].sort((a, b) => a - b).map((w) => ({ value: `WEEK ${w}`, label: `Week ${w}` })),
    ...[...others].sort((a, b) => sortKey(a) - sortKey(b) || (a < b ? -1 : 1)).map((o) => ({ value: o, label: o })),
    ...(none ? [{ value: NO_WEEK, label: "No week" }] : []),
  ];
}

/** Rows ordered by their week — WEEK 1 before WEEK 1-3 before WEEK 2, then
 *  the months, the notes, and last the orders with none. */
export function comparePlanWeek(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return sortKey(a) - sortKey(b) || (a < b ? -1 : a > b ? 1 : 0);
}
