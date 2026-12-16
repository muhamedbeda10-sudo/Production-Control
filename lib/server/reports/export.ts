import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { LINE_LABEL } from "@/lib/domain/lines";
import { audited } from "@/lib/server/audited";
import { getReport } from "./store";
import { specFor } from "@/lib/domain/reports/output";
import { ctxOf, pageView, reportArgs, type ReportArgs } from "./view";
import { reportWorkbookOf } from "./excel";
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

const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "");

export async function exportReport(user: User, slug: string, sp: Search, base: string, now = new Date()): Promise<ReportExport> {
  const report = await getReport(slug);
  if (!report) return { ok: false, status: 404, error: `No report "${slug}".` };
  if (!report.spec) return { ok: false, status: 409, error: `${report.title} cannot be made: ${report.errors.slice(0, 3).join(" · ")}` };
  const spec = specFor(report.spec, "excel"), args = await reportArgs(spec, sp, now);
  if (!args) return { ok: false, status: 404, error: "No production data yet." };
  if (args.missingDay) return { ok: false, status: 404, error: `No production recorded on ${formatDate(args.missingDay)}.` };
  const period = spec.filters.some((f) => f.kind === "period");
  const { scope, filters } = scopeOf(args, period);
  const pages = await Promise.all(spec.pages.map(async (p) => ({ id: p.id, title: p.title, sections: await pageView(p, args, ctxOf(args, slug, p.id), now, true) })));
  const by = user.name ?? user.email ?? null;
  const bytes = await reportWorkbookOf({ title: report.title, slug, scope, filters: filters.join(" · "), pages, base, madeAt: now, by, ...(spec.look ? { look: spec.look } : {}) });
  const name = `${fileSafe(report.title)}_${period && args.from !== args.to ? `${args.from}_${args.to}` : args.day}.xlsx`;
  const failed = [...new Set(pages.flatMap((p) => p.sections.flatMap((s) => s.failed)))];
  await audited(prisma, {
    entity: "ReportExport", id: slug, action: "insert", subject: `${report.title} · ${scope}`,
    after: { report: report.title, slug, from: args.from, to: args.to, day: args.day, shift: SHIFT[args.shift], month: args.month, line: args.line, picks: args.picks, pages: spec.pages.length, file: name, dataAt: args.importedAt, failed },
  }, { id: user.id, name: by });
  return { ok: true, name, bytes };
}
