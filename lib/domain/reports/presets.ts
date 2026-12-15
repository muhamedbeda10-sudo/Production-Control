import { addDaysISO, presetRange, type PresetKey } from "@/lib/domain/dateSlicer";
import type { PresetSpec, ReportSpec, ScheduleSpec } from "./spec";

// A report's saved filter sets and its file's schedules (#832): what each picks, as the report's address words. The bar
// offers the sets as links; the API hands each schedule's file address to Hermes, which sends it on. One place, so a
// set reads the same on the screen and in a sent file.

/** A saved set's address words on the day `today` (its period by its quick pick, so it moves with the days). */
export function presetQuery(p: Omit<PresetSpec, "name">, today: string): URLSearchParams {
  const qs = new URLSearchParams();
  if (p.period) { const r = presetRange(p.period as PresetKey, today); qs.set("from", r.from); qs.set("to", r.to); }
  if (p.shift) qs.set("shift", p.shift);
  if (p.line) qs.set("line", p.line);
  if (p.month) qs.set("month", p.month);
  if (p.page) qs.set("page", p.page);
  for (const [k, v] of Object.entries(p.picks ?? {})) qs.set(k, v);
  return qs;
}

/** The report's saved sets as links on its page. */
export const presetLinks = (spec: ReportSpec, slug: string, today: string): { name: string; href: string }[] =>
  (spec.presets ?? []).map((p) => ({ name: p.name, href: `/reports/${slug}?${presetQuery(p, today)}` }));

const WEEKDAY_AT = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const;
/** Riyadh has one offset all year (no summer time). */
const RIYADH_MS = 3 * 3_600_000;

/** Whether a schedule sends on a factory day (a day's file skips Friday, the factory's day off). */
function sendsOn(s: ScheduleSpec, day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  if (s.every === "day") return d.getUTCDay() !== WEEKDAY_AT.fri;
  if (s.every === "week") return d.getUTCDay() === WEEKDAY_AT[s.weekday ?? "sat"];
  return d.getUTCDate() === (s.monthDay ?? 1);
}

/** The moment (ISO, UTC) a schedule sends on a day. */
const momentOf = (s: ScheduleSpec, day: string) => new Date(Date.parse(`${day}T${s.at}:00Z`) - RIYADH_MS).toISOString();

/** A schedule's last moment at or before now and its next one (searching 62 days each way), and its file's address
 *  words for the last one: the period of its quick pick (yesterday by default) counted from that day, with its saved set. */
export function scheduleTimes(spec: ReportSpec, s: ScheduleSpec, now: Date): { lastAt: string | null; nextAt: string | null; query: string } {
  const today = new Date(now.getTime() + RIYADH_MS).toISOString().slice(0, 10);
  let lastAt: string | null = null, nextAt: string | null = null, lastDay = today;
  for (let i = 0; i < 62 && !lastAt; i++) {
    const day = addDaysISO(today, -i);
    if (sendsOn(s, day) && momentOf(s, day) <= now.toISOString()) { lastAt = momentOf(s, day); lastDay = day; }
  }
  for (let i = 0; i < 62 && !nextAt; i++) {
    const day = addDaysISO(today, i);
    if (sendsOn(s, day) && momentOf(s, day) > now.toISOString()) nextAt = momentOf(s, day);
  }
  const set = spec.presets?.find((p) => p.name === s.preset);
  const offersPeriod = spec.filters.some((f) => f.kind === "period");
  const qs = presetQuery({ ...set, period: offersPeriod ? s.period ?? set?.period ?? "yesterday" : undefined }, lastDay);
  qs.delete("page");
  return { lastAt, nextAt, query: qs.toString() };
}
