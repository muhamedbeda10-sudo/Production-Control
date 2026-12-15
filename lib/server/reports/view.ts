import "server-only";
import { addDaysISO, daysBetweenISO, periodFromAddress } from "@/lib/domain/dateSlicer";
import { factoryDayISO, isoOf, parseISODate } from "@/lib/domain/dates";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { blockViews, queriesOf, type BlockView } from "@/lib/domain/reports/run";
import { REPORT_LIMITS, type Accent, type PageSpec, type Query, type ReportSpec, type SectionSpec } from "@/lib/domain/reports/spec";
import { sourceOf, type SourceId } from "@/lib/domain/reports/sources";
import { fill, isEmpty, type Ctx, type Row } from "@/lib/domain/reports/template";
import { ENG } from "@/lib/tracking/engine";
import { dashMonths } from "@/lib/tracking/dashboard";
import { monthName } from "@/lib/tracking/oldTracker";
import { inputsStamp, recordedDays, reportFor } from "@/lib/server/tracking";
import { loadSource, type SourceArgs } from "./sources";

// A report's run (ADR 0107, #802): its filters read off the address, each block's source rows loaded once (kept a minute
// per data version, so the next filter, the Excel file or a second look reads them at once) and handed to the one runner
// (lib/domain/reports/run.ts). The screen asks section by section, each under its own Suspense, so the fast figures
// show first; the Excel file asks for every page.

/** A report's filters as read: the day the day sources read, the period the period sources read, and the rest. */
export interface ReportArgs {
  day: string; from: string; to: string; shift: "full" | "day" | "night"; month: string | null; line: ProductLine | null;
  /** The recorded days (newest first) and the plan months, for the filter bar. */
  days: string[]; months: string[];
  today: string; importedAt: string | null;
  /** A day asked that has no production recorded (the page says so and offers the newest). */
  missingDay: string | null;
  /** The period's quick pick shown as the default. */
  periodDefault: string | null;
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The report's filters from the address (each it offers; the rest at their defaults). */
export async function reportArgs(spec: ReportSpec, sp: Search, now = new Date()): Promise<ReportArgs | null> {
  const offers = new Set(spec.filters.map((f) => f.kind));
  const [serials, at] = await Promise.all([recordedDays(), inputsStamp()]);
  if (!serials) return null;
  const days = serials.map(isoOf), today = factoryDayISO(now), newest = days[0] ?? today;
  const shiftAsked = one(sp.shift), shiftDef = spec.filters.find((f) => f.kind === "shift")?.default;
  const shift = (offers.has("shift") && ["full", "day", "night"].includes(shiftAsked) ? shiftAsked : shiftDef ?? "full") as ReportArgs["shift"];
  let day = newest, from = newest, to = newest, missingDay: string | null = null, periodDefault: string | null = null;
  if (offers.has("day")) {
    const asked = one(sp.day);
    if (asked && parseISODate(asked)) { if (days.includes(asked)) day = asked; else missingDay = asked; }
    from = to = day;
  } else if (offers.has("period")) {
    const def = spec.filters.find((f) => f.kind === "period")?.default ?? "last7";
    const p = periodFromAddress({ from: one(sp.from), to: one(sp.to) }, def as Parameters<typeof periodFromAddress>[1], today);
    periodDefault = p.fallback.key;
    to = p.to;
    from = daysBetweenISO(p.from, p.to) >= REPORT_LIMITS.periodDays ? addDaysISO(to, -(REPORT_LIMITS.periodDays - 1)) : p.from;
    day = days.find((d) => d <= to) ?? newest; // the day sources read the period's last recorded day
  }
  let months: string[] = [], month: string | null = null;
  if (offers.has("planMonth")) {
    const rep = await reportFor(day, "full");
    months = rep?.out.result ? dashMonths(rep.out, ENG.monthsSort as (l: string[]) => string[]) : [];
    const asked = one(sp.month);
    month = asked && months.includes(asked) ? asked : null;
  }
  const line = offers.has("line") ? lineParam(one(sp.line)) : null;
  return { day, from, to, shift, month, line, days, months, today, importedAt: at === null ? null : new Date(at).toISOString(), missingDay, periodDefault };
}

const SHIFT_LABEL = { full: "", day: "Day", night: "Night" } as const;

/** The filter words a report's texts and links read ({$day} …). */
export function ctxOf(a: ReportArgs, slug: string, page: string): Ctx {
  return {
    day: a.day, from: a.from, to: a.to, shift: a.shift, shiftLabel: SHIFT_LABEL[a.shift], month: a.month ?? "",
    trackerMonth: a.month ? monthName(a.month) ?? a.month : "", today: a.today, line: a.line ?? "", slug, page,
  };
}

// ---- the rows, kept a minute per data version

const TTL = 60_000, KEEP = 60;
const kept = new Map<string, { at: number; rows: Promise<Row[]> }>();

function argsFor(q: Query, a: ReportArgs, now: Date): SourceArgs {
  const src = sourceOf(q.source)!;
  if (src.grain !== "period") return { day: a.day, from: a.day, to: a.day, shift: a.shift, month: a.month, now };
  if (q.window) return { day: a.day, from: addDaysISO(a.day, -(q.window - 1)), to: a.day, shift: a.shift, month: a.month, now };
  return { day: a.day, from: a.from, to: a.to, shift: a.shift, month: a.month, now };
}

async function rowsOf(q: Query, a: ReportArgs, now: Date): Promise<Row[]> {
  const src = sourceOf(q.source)!;
  const s = argsFor(q, a, now);
  const k = [a.importedAt, src.id, src.grain === "now" ? "" : `${s.from}~${s.to}`, src.takes.includes("shift") ? s.shift : "", src.takes.includes("planMonth") ? s.month : ""].join("|");
  const t = now.getTime(), hit = kept.get(k);
  if (hit && t - hit.at < TTL) return hit.rows;
  const rows = loadSource(src.id as SourceId, s).catch((e: unknown) => { console.error(`report source ${src.id} failed`, e); kept.delete(k); throw e; });
  kept.set(k, { at: t, rows });
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return rows;
}

export interface SectionView { title?: string; note?: string; span?: number; cols?: number; id?: string; accent?: Accent; views: BlockView[]; failed: string[] }

/** One section's views: its blocks' sources loaded (a failed one named, its blocks empty) and run. A section whose
 *  every source failed has no blocks: an empty block's text ("nothing to correct") never stands beside the failure. */
export async function sectionView(s: SectionSpec, at: string, a: ReportArgs, ctx: Ctx, now = new Date()): Promise<SectionView> {
  const queries = s.blocks.flatMap(queriesOf);
  const failed = new Set<string>();
  const loaded = new Map<Query, Row[]>();
  await Promise.all(queries.map(async (q) => {
    const rows = await rowsOf(q, a, now).catch(() => { failed.add(sourceOf(q.source)?.title ?? q.source); return null; });
    if (rows) loaded.set(q, a.line ? rows.filter((r) => isEmpty(r.line) || r.line === a.line) : rows); // a plant-wide row (no line) stays
  }));
  const views = queries.length && !loaded.size ? [] : s.blocks.flatMap((b, i) => blockViews(b, (q) => loaded.get(q) ?? [], ctx, `${at}-${i + 1}`));
  return { ...(s.title ? { title: fill(s.title, {}, ctx) } : {}), ...(s.note ? { note: fill(s.note, {}, ctx) } : {}), ...(s.span ? { span: s.span } : {}), ...(s.cols ? { cols: s.cols } : {}), ...(s.id ? { id: s.id } : {}), ...(s.accent ? { accent: s.accent } : {}), views, failed: [...failed] };
}

/** A whole page's sections (the Excel file's sheet). */
export async function pageView(p: PageSpec, a: ReportArgs, ctx: Ctx, now = new Date()): Promise<SectionView[]> {
  return Promise.all(p.sections.map((s, i) => sectionView(s, `${p.id}-${i + 1}`, a, ctx, now)));
}
