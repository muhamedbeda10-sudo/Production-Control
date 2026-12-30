import "server-only";
import { onRecordedDay } from "@/lib/domain/reports/days";
import { checkReportSpec, checkSlug } from "@/lib/domain/reports/check";
import { scheduleTimes } from "@/lib/domain/reports/presets";
import { reportCatalog } from "@/lib/domain/reports/guide";
import type { BlockView } from "@/lib/domain/reports/run";
import { specFor } from "@/lib/domain/reports/output";
import { OUTPUTS, type Output, type ReportSpec } from "@/lib/domain/reports/spec";
import { UserError } from "@/lib/server/errors";
import { getReport, listReports, removeReport, saveReport } from "@/lib/server/reports/store";
import { ctxOf, pageView, reportArgs } from "@/lib/server/reports/view";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// Reports through the API (ADR 0107, #802, Beda 15-12): a report is a definition kept as data, so a program adds, changes,
// orders and removes reports on a card, with no release. It reads the catalogue (the sources and their columns, the
// screens a link may open, the chart forms), the reports as stored, and a report's run (a stored one or a draft) before it
// proposes one. Only the catalogue's names pass the check: no code, no SQL.

const SLUG = { type: "string", maxLength: 40, description: "The report's address word: lower-case letters, digits and -, e.g. production-report." } as const;
const SPEC = { type: "string", maxLength: 200_000, description: "The report's definition as JSON text (get_report_catalog's guide)." } as const;

/** The definition as handed in: JSON text (the tools' inputs are closed shapes, so a definition travels as text). */
const specOf = (raw: unknown): unknown => {
  if (typeof raw !== "string") return raw;
  try { return JSON.parse(raw); } catch { return "not JSON"; }
};

export const getReportCatalog: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_report_catalog", title: "Reading what a report can show", cacheable: true, access: "report.read",
  description: "What a report on Reports can be made of (ADR 0107): the guide to a definition (filters, pages, sections, blocks: table / tiles / cards / meters / chart / notes / text, queries, templates, links, formats, tones, limits), the report sources with their grain (day / period / now), the filters each takes and every column, the screens a link may open with their parameters, and the chart forms (which are Excel charts in the file). Read it before propose_report.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: async () => json(reportCatalog()),
};

export const getReports: ReadTool<{ slug?: string }> = {
  kind: "read", name: "get_reports", title: "Reading the reports", access: "report.read",
  description: "The reports on Reports in tab order (slug, title, position, last change and by whom, and the check's errors when a stored definition no longer passes); with slug, that report's whole definition, to change it with propose_report.",
  schema: { type: "object", additionalProperties: false, properties: { slug: SLUG } },
  parse: (raw) => (raw.slug !== undefined && typeof raw.slug !== "string" ? "slug is a text" : { slug: raw.slug as string | undefined }),
  run: guarded(async (i) => {
    if (i.slug) {
      const r = await getReport(i.slug);
      return r ? json(r, [{ label: r.title, href: `/reports/${r.slug}` }]) : { ok: false, text: `No report "${i.slug}" (get_reports lists them).` };
    }
    const all = await listReports();
    return json(all.map(({ spec, ...r }) => ({ ...r, pages: spec?.pages.map((p) => p.title) ?? [] })));
  }, "read the reports"),
};

export const getReportSchedules: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_report_schedules", title: "Reading the reports' send times", access: "report.read",
  description: "The reports' files that go out by themselves (#832, a report definition's `schedules`, set with propose_report): per schedule the report, how often (day = every day but Friday, week on its weekday, month on its day) and its Riyadh time, where it goes (whatsapp, email), its note, its last moment at or before now and its next (UTC ISO), and `file` = the API address of its Excel file for the last moment (GET it with the token). The sender (Hermes) sends each schedule once per lastAt and keeps what it sent.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => {
    const all = await listReports();
    return json(all.flatMap((r) => (r.spec?.schedules ?? []).map((s, n) => {
      const t = scheduleTimes(r.spec!, s, ctx.now);
      const q = [t.query, s.variant ? `variant=${encodeURIComponent(s.variant)}` : ""].filter(Boolean).join("&");
      return { slug: r.slug, title: r.title, n, ...s, lastAt: t.lastAt, nextAt: t.nextAt, file: `/api/v1/reports/${r.slug}.xlsx${q ? `?${q}` : ""}` };
    })));
  }, "read the reports' send times"),
};

const ROWS = 30, POINTS = 40;
/** A view as the API hands it back: a table's first rows and a chart's first points (with how many there are). */
function compact(v: BlockView): unknown {
  if (v.kind === "table") return { ...v, rows: v.rows.slice(0, ROWS).map((r) => r.cells.map((c) => c.t)), columns: v.columns.map((c) => c.label), ...(v.rows.length > ROWS ? { more: v.rows.length - ROWS } : {}) };
  if (v.kind === "chart") return { ...v, charts: v.charts.map((c) => ({ title: c.title, points: c.data.length, data: c.data.slice(0, POINTS) })) };
  return v;
}

interface RunIn { slug?: string; spec?: unknown; page?: string; output?: Output; day?: string; from?: string; to?: string; shift?: string; month?: string; line?: string }

export const runReport: ReadTool<RunIn> = {
  kind: "read", name: "run_report", title: "Running a report", access: "report.read", serial: true,
  description: "Runs a report as the screen does and gives back what it shows: a stored report by slug, or a draft definition (spec) before it is proposed, with the check's errors if it fails. Filters as the address takes them (day, from, to, shift full | day | night, month = a plan month, line TR | LV | MB; the rest at the report's defaults); page = one page's id (all pages when left out); output = screen (default) | excel: the pages, sections, blocks and columns that output shows. Tables come back as their first 30 rows of shown text, charts as their first 40 points, and each section names a source that could not be read.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      slug: SLUG, spec: SPEC, page: { type: "string", maxLength: 40 }, output: { type: "string", enum: [...OUTPUTS] },
      day: { type: "string", format: "date" }, from: { type: "string", format: "date" }, to: { type: "string", format: "date" },
      shift: { type: "string", enum: ["full", "day", "night"] }, month: { type: "string", maxLength: 20 }, line: { type: "string", enum: ["TR", "LV", "MB"] },
    },
  },
  run: guarded(async (i, ctx) => {
    let spec: ReportSpec, slug = i.slug ?? "draft";
    if (i.spec !== undefined) {
      const c = checkReportSpec(specOf(i.spec));
      if (!c.ok) return { ok: false, text: `The definition does not pass the check:\n- ${c.errors.slice(0, 20).join("\n- ")}` };
      spec = c.spec;
    } else {
      const r = i.slug ? await getReport(i.slug) : null;
      if (!r) return { ok: false, text: i.slug ? `No report "${i.slug}".` : "Give a slug or a spec." };
      if (!r.spec) return { ok: false, text: `${r.title} no longer passes the check: ${r.errors.join("; ")}` };
      spec = r.spec; slug = r.slug;
    }
    spec = specFor(spec, i.output ?? "screen");
    const sp = Object.fromEntries(Object.entries({ day: i.day, from: i.from, to: i.to, shift: i.shift, month: i.month, line: i.line }).filter(([, v]) => v !== undefined)) as Record<string, string>;
    const asked = await reportArgs(spec, sp, ctx.now), a = asked && onRecordedDay(asked);
    if (!a) return { ok: true, text: "No production is recorded in the app yet." };
    if (a.missingDay) return { ok: false, text: `No production recorded on ${a.missingDay} (newest: ${a.days[0]}).` };
    const pages = spec.pages.filter((p) => !i.page || p.id === i.page);
    if (!pages.length) return { ok: false, text: `No page "${i.page}" (${spec.pages.map((p) => p.id).join(", ")}).` };
    const out = await Promise.all(pages.map(async (p) => ({
      page: p.id, title: p.title,
      sections: (await pageView(p, a, ctxOf(a, slug, p.id), ctx.now)).map((s) => ({ title: s.title, ...(s.failed.length ? { failed: s.failed } : {}), views: s.views.map(compact) })),
    })));
    return json({ filters: { ...(asked!.to !== a.to ? { note: `No production recorded on ${asked!.to}: these are of ${a.day}, as the page and the file show.` } : {}), day: a.day, from: a.from, to: a.to, shift: a.shift, month: a.month, line: a.line }, pages: out });
  }, "run the report"),
};

// ---------------------------------------------------------------- the cards

const sizeOf = (s: ReportSpec | null | undefined): string => {
  if (!s) return "none";
  const blocks = s.pages.reduce((n, p) => n + p.sections.reduce((m, x) => m + x.blocks.length, 0), 0);
  return `${s.pages.length} page${s.pages.length === 1 ? "" : "s"} (${s.pages.map((p) => p.title).join(", ")}), ${blocks} blocks`;
};
const sourcesOf = (s: ReportSpec) => [...new Set(JSON.stringify(s.pages).match(/"source":"[a-zA-Z]+"/g)?.map((m) => m.slice(10, -1)) ?? [])];

interface ReportIn { slug: string; title?: string; position?: number; spec: unknown }

const reportCard: ActionDef<ReportIn> = {
  name: "propose_report", title: "Add or change a report", access: "report.define", screens: ["/reports"],
  description: "PROPOSE adding a report to Reports, or replacing a report's definition (same slug), or moving its tab (position: lower first). The definition is checked against the catalogue (get_report_catalog) first; try it with run_report. No release needed: the tab shows it once approved, and its Excel file and PDF come from it. Kept in Change history. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: {
    type: "object", additionalProperties: false, required: ["slug", "spec"],
    properties: {
      slug: SLUG, spec: SPEC,
      title: { type: "string", maxLength: 80, description: "The tab's name (the definition's title when left out)." },
      position: { type: "integer", minimum: 0, maximum: 999, description: "The tab's place (kept, or last for a new report, when left out)." },
    },
  },
  parse(raw) {
    const bad = checkSlug(raw.slug);
    if (bad) return bad;
    if (raw.title !== undefined && (typeof raw.title !== "string" || !raw.title.trim())) return "title is a text";
    if (raw.position !== undefined && !Number.isInteger(raw.position)) return "position is a whole number";
    return { slug: raw.slug as string, title: (raw.title as string | undefined)?.trim(), position: raw.position as number | undefined, spec: raw.spec };
  },
  async prepare(i) {
    const c = checkReportSpec(specOf(i.spec));
    if (!c.ok) return `The definition does not pass the check:\n- ${c.errors.slice(0, 20).join("\n- ")}`;
    const all = await listReports(), had = all.find((r) => r.slug === i.slug) ?? null;
    const title = (i.title ?? c.spec.title).slice(0, 80), position = i.position ?? had?.position ?? Math.max(-1, ...all.map((r) => r.position)) + 1;
    const same = had && JSON.stringify(had.spec) === JSON.stringify(c.spec) && had.title === title && had.position === position;
    if (same) return `${had.title} already reads so: nothing to change.`;
    return {
      title: `${had ? "Change" : "Add"} the report ${title}`,
      summary: `${had ? `Replaces the definition of ${had.title}` : "A new tab on Reports"} (/reports/${i.slug}), by the person through the API: no release. It reads ${sourcesOf(c.spec).join(", ")}.`,
      changes: [
        { label: "Report", before: had ? `${had.title} · ${sizeOf(had.spec)}` : null, after: `${title} · ${sizeOf(c.spec)}` },
        ...(had?.position !== position ? [{ label: "Tab place", before: had ? String(had.position) : null, after: String(position) }] : []),
        { label: "Filters", before: had?.spec ? had.spec.filters.map((f) => f.kind).join(", ") : null, after: c.spec.filters.map((f) => f.kind).join(", ") || "none" },
      ],
      risk: "low",
      snapshot: { spec: c.spec as unknown as Record<string, unknown>, title, position, updatedAt: had?.updatedAt ?? null },
    };
  },
  async recheck(i, snapshot) {
    const now = await getReport(i.slug);
    return (now?.updatedAt ?? null) === snapshot.updatedAt ? null : `${i.slug} changed since the card was made.`;
  },
  async execute(i, by, snapshot) {
    const { created } = await saveReport({ slug: i.slug, title: snapshot.title as string, position: snapshot.position as number, spec: snapshot.spec as unknown as ReportSpec }, by.name ?? by.email ?? null);
    return `${created ? "Added" : "Changed"} the report ${snapshot.title as string} (/reports/${i.slug}), by ${by.name} through the API.`;
  },
};

const removeCard: ActionDef<{ slug: string }> = {
  name: "propose_report_remove", title: "Remove a report", access: "report.define", screens: ["/reports"],
  description: "PROPOSE removing a report's tab from Reports (its definition; kept in Change history, so it can be added back with propose_report). It changes nothing by itself: it shows the person an approval card; removed only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["slug"], properties: { slug: SLUG } },
  parse: (raw) => checkSlug(raw.slug) ?? { slug: raw.slug as string },
  async prepare(i) {
    const r = await getReport(i.slug);
    if (!r) return `No report "${i.slug}" (get_reports lists them).`;
    return {
      title: `Remove the report ${r.title}`,
      summary: `Its tab leaves Reports (/reports/${r.slug}); the definition stays in Change history.`,
      changes: [{ label: "Report", before: `${r.title} · ${sizeOf(r.spec)}`, after: "removed" }],
      risk: "high",
      snapshot: { updatedAt: r.updatedAt, title: r.title },
    };
  },
  async recheck(i, snapshot) {
    const now = await getReport(i.slug);
    return now && now.updatedAt === snapshot.updatedAt ? null : `${i.slug} changed since the card was made.`;
  },
  async execute(i, by, snapshot) {
    if (!(await removeReport(i.slug))) throw new UserError(`${i.slug} is no longer there.`, "stale");
    return `Removed the report ${snapshot.title as string}, by ${by.name} through the API.`;
  },
};

export const REPORT_TOOLS = [getReportCatalog, getReports, getReportSchedules, runReport, proposeTool(reportCard), proposeTool(removeCard)] as const;
