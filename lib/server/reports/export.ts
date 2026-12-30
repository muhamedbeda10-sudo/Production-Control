import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDaysISO, formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { LINE_LABEL } from "@/lib/domain/lines";
import { audited } from "@/lib/server/audited";
import { FLOW_DAYS } from "@/lib/server/componentFlow";
import { factDaysExact } from "@/lib/server/facts";
import { getReport } from "./store";
import { onRecordedDay } from "@/lib/domain/reports/days";
import { fileNameOf, specFor, variantOf } from "@/lib/domain/reports/output";
import { argsFor, ctxOf, pageView, reportArgs, type ReportArgs, type SectionView } from "./view";
import { queriesOf } from "@/lib/domain/reports/run";
import { sourceOf } from "@/lib/domain/reports/sources";
import type { PageSpec, ReportSpec } from "@/lib/domain/reports/spec";
import { bookOf } from "./bookThread";
import { formBook } from "./formBook";
import { pickKey, SHIFTS } from "./excel";
import { XLSX_TYPE } from "@/lib/excel/workbook";

// A report's Excel export (ADR 0107, #802): the same views the screen shows, every page, made at once from the report
// as filtered (no copy kept, no review step: Beda 15-12) and logged in Change history (who, the report, its filters).

type Search = Record<string, string | string[] | undefined>;
export type ReportExport = { ok: true; name: string; bytes: Uint8Array } | { ok: false; status: number; error: string };

const SHIFT = { full: "Full day", day: "Day shift", night: "Night shift" } as const;

/** The report's scope as its file, its Change history and the screen's export buttons name it. */
export function scopeOf(a: ReportArgs, period: boolean): { scope: string; filters: string[] } {
  const scope = period ? formatPeriod(a.from, a.to) : formatDate(a.day);
  return { scope, filters: [SHIFT[a.shift], a.month ? `Plan month ${a.month}` : "", a.line ? LINE_LABEL[a.line] : "All lines", ...a.picks.map((p) => `${p.field} ${p.value}`)].filter(Boolean) };
}

/** An export's file as a download. */
export const fileResponse = (file: { name: string; bytes: Uint8Array }) => new Response(file.bytes as Uint8Array<ArrayBuffer>, { // JSZip hands back a plain ArrayBuffer-backed array
  headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
});

/** The app's address as the person asked it (behind the proxy: its forwarded host), for the file's links back. */
export function baseOf(req: Request): string {
  const url = new URL(req.url), h = req.headers, host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `${(h.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0].trim()}://${host.split(",")[0].trim()}` : url.origin;
}

/** How many recorded days a one-day file's Day cell lists: its day and those before it (the facts keep a week's shifts). */
const DAY_CELL_DAYS = 7;

/** The sources that read the stored days of a period; those that ask the component flow read
 *  FLOW_DAYS before theirs too, a month beside the one before it both. */
const OF_PERIOD = new Set(["factStages", "factParts", "factPapers"]), OF_FLOW = new Set(["bottlenecks", "componentFinish", "forecastChecks", "orderFollow", "weekPlan", "dayThings"]);

/** A file is kept and sent, so the stored days it reads are made exact first: a page may show an older day as it stood a minute
 *  before the last paper (lib/server/facts.ts). */
async function exactDays(queries: ReturnType<typeof queriesOf>, looks: readonly ReportArgs[], byShift: boolean, now: Date): Promise<void> {
  const days = new Set<string>();
  let shifts = false;
  for (const args of looks) for (const q of queries) {
    const src = sourceOf(q.source), flow = OF_FLOW.has(q.source);
    if (!src || (!flow && !OF_PERIOD.has(q.source) && src.grain !== "day")) continue;
    const s = argsFor(q, args, now);
    const from = flow ? addDaysISO(s.from, -FLOW_DAYS)
      : q.source === "monthCompare" ? `${addDaysISO(`${s.from.slice(0, 7)}-01`, -1).slice(0, 7)}-01` : s.from;
    for (const d of args.days) if (d >= from && d <= s.to) days.add(d);
    shifts ||= byShift && src.takes.includes("shift");
  }
  if (days.size) await factDaysExact(days, shifts);
}

export async function exportReport(user: User, slug: string, sp: Search, base: string, now = new Date()): Promise<ReportExport> {
  const report = await getReport(slug);
  if (!report) return { ok: false, status: 404, error: `No report "${slug}".` };
  if (!report.spec) return { ok: false, status: 409, error: `${report.title} cannot be made: ${report.errors.slice(0, 3).join(" · ")}` };
  const variant = typeof sp.variant === "string" && sp.variant ? sp.variant : undefined;
  const spec = variantOf(specFor(report.spec, "excel"), variant);
  if (!spec) return { ok: false, status: 404, error: `${report.title} has no variant "${variant}"${report.spec.variants?.length ? ` (${report.spec.variants.map((v) => v.id).join(", ")})` : ""}.` };
  if (!spec.pages.length) return { ok: false, status: 404, error: `The variant "${variant}" holds no page of the Excel file.` };
  const asked = await reportArgs(spec, sp, now), args = asked && onRecordedDay(asked);
  if (!args) return { ok: false, status: 404, error: "No production data yet." };
  if (args.missingDay) return { ok: false, status: 404, error: `No production recorded on ${formatDate(args.missingDay)}.` };
  const period = spec.filters.some((f) => f.kind === "period");
  const { scope, filters } = scopeOf(args, period);
  if (spec.form) return formFile(user, spec, args, { slug, title: report.title, scope }, now);
  // a Shift cell (#1099): a page whose sources read a shift holds the other shifts' views too; a Day cell (#1212): a page
  // whose sources follow the period, or read a day's state (delayed MOs, the plans: as they stood that day, All days = the
  // last one, #1241), holds each recorded day's views; its tables' figures follow the cells
  const queries = (p: PageSpec) => p.sections.flatMap((s) => s.blocks.flatMap(queriesOf));
  const shifted = (p: PageSpec) => !!spec.excelNav?.shift && spec.filters.some((f) => f.kind === "shift") && queries(p).some((q) => sourceOf(q.source)?.takes.includes("shift"));
  // a one-day file carries the recorded days before it too (#1212, Beda 20-12: the Day cell to pick from), opening on its day
  const oneDay = period && args.from === args.to;
  const periodDays = !period ? [] : oneDay
    ? args.days.filter((d) => d <= args.to).sort().slice(-DAY_CELL_DAYS)
    : args.days.filter((d) => d >= args.from && d <= args.to).sort();
  const ownDay = oneDay && periodDays.length > 1 ? args.to : "";
  const span = ownDay ? { from: periodDays[0], to: args.to } : { from: args.from, to: args.to };
  const dayed = (p: PageSpec) => periodDays.length > 1 && queries(p).some((q) => { const s = sourceOf(q.source); return !!s && !q.offset && q.window === undefined && (s.grain === "period" || !!s.days || s.takes.includes("day")); });
  // the file's own look, and each day its Day cell shows
  const looks = [{ ...args, ...span }, ...(spec.pages.some(dayed) ? periodDays : []).map((d) => ({ ...args, day: d, from: d, to: d }))];
  await exactDays(spec.pages.flatMap(queries), looks, !!spec.excelNav?.shift || args.shift !== "full", now);
  const pages = await Promise.all(spec.pages.map(async (p) => {
    const sections = await pageView(p, args, ctxOf(args, slug, p.id), now, true);
    const shifts = shifted(p), days = dayed(p) ? periodDays : null;
    if (!shifts && !days) return { id: p.id, title: p.title, ...(p.sheet ? { sheet: p.sheet } : {}), sections };
    // every pick's views, one day at a time (a day's facts are built once when first read)
    const views: Record<string, SectionView[]> = {};
    for (const day of ["", ...(days ?? [])]) {
      const at = day ? { ...args, day, from: day, to: day } : { ...args, ...span };
      await Promise.all((shifts ? SHIFTS : [args.shift]).map(async (s) => {
        views[pickKey(day, s)] = day === (days ? ownDay : "") && s === args.shift ? sections : await pageView(p, { ...at, shift: s }, ctxOf({ ...at, shift: s }, slug, p.id), now);
      }));
    }
    return { id: p.id, title: p.title, ...(p.sheet ? { sheet: p.sheet } : {}), sections, picks: { days, shifts, own: { day: days ? ownDay : "", shift: args.shift }, views, ...(queries(p).some((q) => sourceOf(q.source)?.grain === "now") ? { now: true } : {}) } };
  }));
  const by = user.name ?? user.email ?? null;
  const bytes = await bookOf({ title: report.title, slug, scope, filters: filters.join(" · "), pages, base, madeAt: now, by, ...(spec.look ? { look: spec.look } : {}),
    ...(spec.excelNav ? { nav: spec.excelNav } : {}), ...(period ? { period: { from: args.from, to: args.to } } : {}),
    slicers: spec.filters.flatMap((f) => (f.kind === "field" && f.field ? [{ param: f.param ?? f.field, field: f.field }] : [])) });
  const name = fileNameOf(spec.excelNav, { title: report.title, day: args.day, from: period ? args.from : args.day, to: period ? args.to : args.day, ...(variant ? { variant } : {}) });
  const failed = [...new Set(pages.flatMap((p) => p.sections.flatMap((s) => s.failed)))];
  await audited(prisma, {
    entity: "ReportExport", id: slug, action: "insert", subject: `${report.title} · ${scope}`,
    after: { report: report.title, slug, from: args.from, to: args.to, day: args.day, shift: SHIFT[args.shift], month: args.month, line: args.line, picks: args.picks, pages: spec.pages.length, ...(variant ? { variant } : {}), file: name, dataAt: args.importedAt, failed },
  }, { id: user.id, name: by });
  return { ok: true, name, bytes };
}

/** The file of a report that is a form of its own look (#1443): that form for the day, logged as any export. */
async function formFile(user: User, spec: ReportSpec, args: ReportArgs, of: { slug: string; title: string; scope: string }, now: Date): Promise<ReportExport> {
  await factDaysExact(new Set([args.day]), false);
  const bytes = await formBook(spec.form!, args.day);
  if (!bytes) return { ok: false, status: 404, error: `No production recorded on ${formatDate(args.day)}.` };
  const name = fileNameOf(spec.excelNav, { title: of.title, day: args.day, from: args.day, to: args.day });
  await audited(prisma, {
    entity: "ReportExport", id: of.slug, action: "insert", subject: `${of.title} · ${of.scope}`,
    after: { report: of.title, slug: of.slug, day: args.day, form: spec.form, file: name, madeAt: now.toISOString() },
  }, { id: user.id, name: user.name ?? user.email ?? null });
  return { ok: true, name, bytes };
}
