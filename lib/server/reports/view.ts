import "server-only";
import { logError } from "@/lib/server/errorLog";
import { addDaysISO, daysBetweenISO, periodFromAddress } from "@/lib/domain/dateSlicer";
import { factoryDayISO, isoOf, parseISODate } from "@/lib/domain/dates";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { blockViews, queriesOf, type BlockView } from "@/lib/domain/reports/run";
import { NEWEST_DAY, REPORT_LIMITS, type Accent, type PageSpec, type Query, type ReportSpec, type SectionSpec } from "@/lib/domain/reports/spec";
import { sourceOf, type SourceId } from "@/lib/domain/reports/sources";
import { rowValue, sumDays } from "@/lib/domain/reports/days";
import { fill, formatValue, isEmpty, type Ctx, type Row } from "@/lib/domain/reports/template";
import { ENG } from "@/lib/tracking/engine";
import { dashMonths } from "@/lib/tracking/dashboard";
import { monthName } from "@/lib/tracking/oldTracker";
import { factsEpoch } from "@/lib/server/facts";
import { inputsStamp, recordedDays, reportFor } from "@/lib/server/tracking";
import { AS_OF, loadSource, type SourceArgs } from "./sources";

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
  /** The field filters' picks (#828), by their param: a block whose rows hold the field keeps the rows of that value. */
  picks: { param: string; field: string; value: string }[];
  /** The report's own address words as asked (its filters, slicers and page): a cross-filter link keeps them (#832). */
  addr: string;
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
    // the newest recorded day alone (#1212) unless the address asks a period
    const newestOnly = def === NEWEST_DAY && !(parseISODate(one(sp.from)) && parseISODate(one(sp.to)));
    // the day picked on the page before (the menu carries it): such a report opens on it when it has papers
    const asked = one(sp.day), opens = newestOnly && days.includes(asked) ? asked : newest;
    const p = periodFromAddress({ from: one(sp.from), to: one(sp.to) }, (def === NEWEST_DAY ? "today" : def) as Parameters<typeof periodFromAddress>[1], today);
    periodDefault = newestOnly ? null : p.fallback.key;
    to = newestOnly ? opens : p.to;
    from = newestOnly ? opens : daysBetweenISO(p.from, p.to) >= REPORT_LIMITS.periodDays ? addDaysISO(to, -(REPORT_LIMITS.periodDays - 1)) : p.from;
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
  const picks = spec.filters.flatMap((f) => {
    if (f.kind !== "field" || !f.field) return [];
    const param = f.param ?? f.field, value = one(sp[param]).slice(0, 200);
    return value ? [{ param, field: f.field, value }] : [];
  });
  const addr = new URLSearchParams();
  for (const k of ["day", "from", "to", "shift", "month", "line", "page", ...picks.map((p) => p.param)]) { const v = one(sp[k]); if (v) addr.set(k, v.slice(0, 200)); }
  return { day, from, to, shift, month, line, days, months, today, importedAt: at === null ? null : new Date(at).toISOString(), missingDay, periodDefault, picks, addr: addr.toString() };
}

const SHIFT_LABEL = { full: "", day: "Day", night: "Night" } as const;

/** The filter words a report's texts and links read ({$day} …). */
export function ctxOf(a: ReportArgs, slug: string, page: string): Ctx {
  return {
    day: a.day, from: a.from, to: a.to, shift: a.shift, shiftLabel: SHIFT_LABEL[a.shift], month: a.month ?? "",
    trackerMonth: a.month ? monthName(a.month) ?? a.month : "", today: a.today, line: a.line ?? "", slug, page, addr: a.addr,
  };
}

// ---- the rows, kept a minute per data version

// a period's days are kept one by one (#1212), and an Excel file asks for its days in each shift: a week of the Production
// report is some 250 reads, each made once (#1423)
const TTL = 60_000, KEEP = 500;
/** What a person types on the report itself: read each time, so a cell saved shows at once. */
const TYPED: ReadonlySet<string> = new Set(["fastAction"]);
const kept = new Map<string, { at: number; rows: Promise<Row[]> }>();

/** What a query reads: its days, shift and month. */
export function argsFor(q: Query, a: ReportArgs, now: Date): SourceArgs {
  const src = sourceOf(q.source)!;
  if (q.offset) return argsFor({ ...q, offset: undefined }, before(a, q.offset), now);
  // a day source that adds up over days (#1212) reads the period; another reads its last recorded day (a state)
  if (src.grain !== "period") return src.days ? { day: a.day, from: a.from, to: a.to, shift: a.shift, month: a.month, now } : { day: a.day, from: a.day, to: a.day, shift: a.shift, month: a.month, now };
  if (q.window === "month") return { day: a.day, from: `${a.day.slice(0, 8)}01`, to: a.day, shift: a.shift, month: a.month, now };
  if (q.window) return { day: a.day, from: addDaysISO(a.day, -(q.window - 1)), to: a.day, shift: a.shift, month: a.month, now };
  return { day: a.day, from: a.from, to: a.to, shift: a.shift, month: a.month, now };
}

/** The filters `offset` back (a tile's compare, #828): the recorded day that many before, and a period of the same
 *  length moved back that many times its length. */
function before(a: ReportArgs, offset: number): ReportArgs {
  const at = a.days.indexOf(a.day);
  const day = a.days[(at < 0 ? 0 : at) - offset] ?? addDaysISO(a.day, offset);
  const len = daysBetweenISO(a.from, a.to) + 1;
  return { ...a, day, from: addDaysISO(a.from, offset * len), to: addDaysISO(a.to, offset * len) };
}

export async function rowsOf(q: Query, a: ReportArgs, now: Date, dayOfPeriod = false): Promise<Row[]> {
  const src = sourceOf(q.source)!, asOf = AS_OF[src.id as SourceId];
  const s = argsFor(q, a, now);
  const k = [a.importedAt, factsEpoch(), src.id, src.grain === "now" ? "" : `${s.from}~${s.to}`, src.takes.includes("shift") ? s.shift : "", src.takes.includes("planMonth") ? s.month : "", dayOfPeriod && asOf ? "of a period" : ""].join("|");
  const t = now.getTime(), hit = kept.get(k);
  if (hit && t - hit.at < TTL) return hit.rows;
  // a day source over a period (#1212): each recorded day's rows (each kept as that day's), added up by its rule
  const days = src.grain === "day" && src.days && s.from !== s.to ? a.days.filter((d) => d >= s.from && d <= s.to) : null;
  const rows = (days
    ? Promise.all(days.map(async (d) => ({ day: d, rows: await rowsOf({ ...q, offset: undefined }, { ...a, day: d, from: d, to: d }, now, true) }))).then((per) => sumDays(src, per) ?? [])
    : loadSource(src.id as SourceId, s)).then((got) => (asOf && !dayOfPeriod ? asOf(got, days?.length ? days.reduce((x, y) => (x > y ? x : y)) : s.day) : got)).catch((e: unknown) => { logError(`report source ${src.id} failed`, e); kept.delete(k); throw e; });
  if (TYPED.has(src.id)) return rows;
  kept.set(k, { at: t, rows });
  setTimeout(() => { if (kept.get(k)?.rows === rows) kept.delete(k); }, TTL).unref(); // let go once nobody may read it
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return rows;
}

/** A source's rows under the report's line and field filters: a plant-wide row (no line) stays; a field filter narrows
 *  only the sources that hold its field. */
const narrowedOnce = new WeakMap<Row[], Map<string, Row[]>>();
function narrowed(rows: Row[], a: ReportArgs, fields: readonly string[]): Row[] {
  const picks = a.picks.filter((p) => fields.includes(p.field));
  if (!a.line && !picks.length) return rows;
  // one narrowed set per source rows and filters: every block of the run reads the same rows (the Excel file's Data
  // sheet holds them once, #890)
  const k = JSON.stringify([a.line, picks]), seen = narrowedOnce.get(rows) ?? new Map<string, Row[]>();
  narrowedOnce.set(rows, seen);
  const hit = seen.get(k);
  if (hit) return hit;
  const out = rows.filter((r) => (!a.line || isEmpty(r.line) || r.line === a.line) && picks.every((p) => String(r[p.field] ?? "") === p.value));
  seen.set(k, out);
  return out;
}

/** A field filter's choices (#828): the values of its field in its source's rows for the report's filters. */
export async function sliceChoices(spec: ReportSpec, a: ReportArgs, now = new Date()): Promise<{ param: string; label: string; value: string; options: { value: string; label: string }[] }[]> {
  return Promise.all(spec.filters.filter((f) => f.kind === "field" && f.field && f.source).map(async (f) => {
    const param = f.param ?? f.field!, src = sourceOf(f.source!)!;
    const rows = await rowsOf({ source: src.id }, a, now).catch(() => [] as Row[]);
    const vals = [...new Set(rows.map((r) => (isEmpty(r[f.field!]) ? "" : String(r[f.field!]))).filter(Boolean))].sort((x, y) => x.localeCompare(y, "en", { numeric: true })).slice(0, 500);
    const fmt = src.columns.find((c) => c.id === f.field)?.format;
    return { param, label: f.label ?? src.columns.find((c) => c.id === f.field)?.label ?? f.field!, value: a.picks.find((p) => p.param === param)?.value ?? "",
      options: vals.map((v) => ({ value: v, label: fmt === "line" ? formatValue(v, "line") : v })) };
  }));
}

/** One source's rows for the filters asked, the same rows a report on them reads (the assistant's reads, ADR 0142). */
export async function sourceRead(id: SourceId, sp: Record<string, string>, now = new Date()): Promise<{ rows: Row[]; args: ReportArgs } | null> {
  const src = sourceOf(id)!;
  const kinds = [src.grain === "period" || (src.days && sp.from) ? "period" : "day", ...(src.takes.includes("shift") ? ["shift"] : []), ...(src.takes.includes("planMonth") ? ["planMonth"] : [])] as ReportSpec["filters"][number]["kind"][];
  const args = await reportArgs({ v: 1, title: id, filters: kinds.map((kind) => ({ kind, ...(kind === "period" ? { default: NEWEST_DAY } : {}) })), pages: [] }, sp, now);
  if (!args) return null;
  const rows = args.missingDay ? [] : await rowsOf({ source: id }, args, now);
  // a column that the file writes as a formula has no value in its rows: whoever reads the rows alone needs it
  const made = src.columns.filter((c) => c.calc && c.calc.op !== "capped" && rows.length > 0 && rows.every((r) => !(c.id in r)));
  return { args, rows: made.length ? rows.map((r) => made.reduce<Row>((o, c) => ({ ...o, [c.id]: rowValue(c.calc!, o) }), { ...r })) : rows };
}

export interface SectionView { title?: string; note?: string; span?: number; cols?: number; id?: string; accent?: Accent; views: BlockView[]; failed: string[];
  /** Each query's rows as the blocks read them: the Excel file's Data sheet (#890); only when run for the file. */
  data?: Map<Query, Row[]> }

/** One section's views: its blocks' sources loaded (a failed one named, its blocks empty) and run. A section whose
 *  every source failed has no blocks: an empty block's text ("nothing to correct") never stands beside the failure. */
export async function sectionView(s: SectionSpec, at: string, a: ReportArgs, ctx: Ctx, now = new Date(), forFile = false): Promise<SectionView> {
  const queries = s.blocks.flatMap(queriesOf);
  const failed = new Set<string>();
  const loaded = new Map<Query, Row[]>();
  await Promise.all(queries.map(async (q) => {
    const rows = await rowsOf(q, a, now).catch(() => { failed.add(sourceOf(q.source)?.title ?? q.source); return null; });
    if (rows) loaded.set(q, narrowed(rows, a, sourceOf(q.source)?.columns.map((c) => c.id) ?? []));
  }));
  const views = queries.length && !loaded.size ? [] : s.blocks.flatMap((b, i) => blockViews(b, (q) => loaded.get(q) ?? [], ctx, `${at}-${i + 1}`, forFile));
  return { ...(s.title ? { title: fill(s.title, {}, ctx) } : {}), ...(s.note ? { note: fill(s.note, {}, ctx) } : {}), ...(s.span ? { span: s.span } : {}), ...(s.cols ? { cols: s.cols } : {}), ...(s.id ? { id: s.id } : {}), ...(s.accent ? { accent: s.accent } : {}), views, failed: [...failed], ...(forFile ? { data: loaded } : {}) };
}

/** A whole page's sections (the Excel file's sheet; `forFile`: its figures with their sources and rows, #890). */
export async function pageView(p: PageSpec, a: ReportArgs, ctx: Ctx, now = new Date(), forFile = false): Promise<SectionView[]> {
  return Promise.all(p.sections.map((s, i) => sectionView(s, `${p.id}-${i + 1}`, a, ctx, now, forFile)));
}
