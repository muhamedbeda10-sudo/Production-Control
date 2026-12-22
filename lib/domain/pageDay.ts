// The one day and shift the whole app reads (#1256): picked in the bar, kept in the address, carried by every link
// (lib/domain/filterCarry.ts). Pure.
export type PageShift = "full" | "day" | "night";
export interface PageDay {
  day: string; shift: PageShift;
  /** The newest recorded day (what a page opens on) and the factory's today. */
  newest: string; today: string;
  /** Every recorded day, newest first. */
  days: string[];
}
export const SHIFT_WORD: Record<PageShift, string> = { full: "Both", day: "Day", night: "Night" };

/** `href` on the day and shift picked, so every link of a page opens on what the reader is looking at: a page opens on
 *  the newest recorded day by itself, so that one is not named. */
export function dayHref(href: string, d: Pick<PageDay, "day" | "shift" | "newest">): string {
  const [base, hash] = href.split("#"), [path, query = ""] = base.split("?");
  const q = new URLSearchParams(query);
  if (d.day !== d.newest && !q.has("day")) q.set("day", d.day);
  if (d.shift !== "full" && !q.has("shift")) q.set("shift", d.shift);
  const s = q.toString();
  return `${path}${s ? `?${s}` : ""}${hash ? `#${hash}` : ""}`;
}
