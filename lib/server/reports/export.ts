import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { LINE_LABEL } from "@/lib/domain/lines";
import { audited } from "@/lib/server/audited";
import { getReport } from "./store";
import { fileNameOf, specFor, variantOf } from "@/lib/domain/reports/output";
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
export const baseOf = (req: Request): string => baseFrom(req.headers, new URL(req.url));

/** The same from a request's headers (a page: next/headers), the address it came to when they name no host. */
export function baseFrom(h: Pick<Headers, "get">, url: URL | null): string {
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? url?.protocol.replace(":", "") ?? "https";
  return host ? `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}` : url?.origin ?? "";
}

export async function exportReport(user: User, slug: string, sp: Search, base: string, now = new Date()): Promise<ReportExport> {
  const report = await getReport(slug);
  if (!report) return { ok: false, status: 404, error: `No report "${slug}".` };
  if (!report.spec) return { ok: false, status: 409, error: `${report.title} cannot be made: ${report.errors.slice(0, 3).join(" · ")}` };
  const variant = typeof sp.variant === "string" && sp.variant ? sp.variant : undefined;
  const spec = variantOf(specFor(report.spec, "excel"), variant);
  if (!spec) return { ok: false, status: 404, error: `${report.title} has no variant "${variant}"${report.spec.variants?.length ? ` (${report.spec.variants.map((v) => v.id).join(", ")})` : ""}.` };
  if (!spec.pages.length) return { ok: false, status: 404, error: `The variant "${variant}" holds no page of the Excel file.` };
  const args = await reportArgs(spec, sp, now);
  if (!args) return { ok: false, status: 404, error: "No production data yet." };
  if (args.missingDay) return { ok: false, status: 404, error: `No production recorded on ${formatDate(args.missingDay)}.` };
  const period = spec.filters.some((f) => f.kind === "period");
  const { scope, filters } = scopeOf(args, period);
  const pages = await Promise.all(spec.pages.map(async (p) => ({ id: p.id, title: p.title, ...(p.sheet ? { sheet: p.sheet } : {}), sections: await pageView(p, args, ctxOf(args, slug, p.id), now, true) })));
  const by = user.name ?? user.email ?? null;
  const bytes = await reportWorkbookOf({ title: report.title, slug, scope, filters: filters.join(" · "), pages, base, madeAt: now, by, ...(spec.look ? { look: spec.look } : {}),
    ...(spec.excelNav ? { nav: spec.excelNav } : {}), ...(period ? { period: { from: args.from, to: args.to } } : {}) });
  const name = fileNameOf(spec.excelNav, { title: report.title, day: args.day, from: period ? args.from : args.day, to: period ? args.to : args.day, ...(variant ? { variant } : {}) });
  const failed = [...new Set(pages.flatMap((p) => p.sections.flatMap((s) => s.failed)))];
  await audited(prisma, {
    entity: "ReportExport", id: slug, action: "insert", subject: `${report.title} · ${scope}`,
    after: { report: report.title, slug, from: args.from, to: args.to, day: args.day, shift: SHIFT[args.shift], month: args.month, line: args.line, picks: args.picks, pages: spec.pages.length, ...(variant ? { variant } : {}), file: name, dataAt: args.importedAt, failed },
  }, { id: user.id, name: by });
  return { ok: true, name, bytes };
}
