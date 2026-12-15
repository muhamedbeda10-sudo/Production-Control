import "server-only";
import { prisma } from "@/lib/db";
import { checkReportSpec } from "@/lib/domain/reports/check";
import type { ReportDef } from "@/lib/domain/reports/spec";

// The stored reports (ADR 0107, #802): one ReportDef row each, read in tab order. A definition is checked again on every
// read, so a row the checker no longer passes (a source renamed in a release) shows what is wrong instead of a broken
// page. Written only through the API's cards (lib/server/ai/tools/reports.ts); the table's trigger keeps every change in
// Change history (lib/db.ts AUDITED_TABLES names the person).

export interface StoredReport extends Omit<ReportDef, "spec"> { spec: ReportDef["spec"] | null; errors: string[] }

const toReport = (r: { slug: string; title: string; position: number; spec: unknown; updatedAt: Date; updatedBy: string | null }): StoredReport => {
  const c = checkReportSpec(r.spec);
  return { slug: r.slug, title: r.title, position: r.position, updatedAt: r.updatedAt.toISOString(), updatedBy: r.updatedBy, spec: c.ok ? c.spec : null, errors: c.ok ? [] : c.errors };
};

/** Every report, in tab order. */
export async function listReports(): Promise<StoredReport[]> {
  const rows = await prisma.reportDef.findMany({ orderBy: [{ position: "asc" }, { slug: "asc" }] });
  return rows.map(toReport);
}

export async function getReport(slug: string): Promise<StoredReport | null> {
  const r = await prisma.reportDef.findUnique({ where: { slug } });
  return r ? toReport(r) : null;
}

/** Keeps a checked definition under its word: a new report, or its new version. */
export async function saveReport(r: Pick<ReportDef, "slug" | "title" | "position" | "spec">, by: string | null): Promise<{ created: boolean }> {
  const had = await prisma.reportDef.findUnique({ where: { slug: r.slug }, select: { id: true } });
  const data = { title: r.title, position: r.position, spec: r.spec as object, updatedBy: by };
  await prisma.reportDef.upsert({ where: { slug: r.slug }, create: { slug: r.slug, ...data }, update: data });
  return { created: !had };
}

export async function removeReport(slug: string): Promise<boolean> {
  const { count } = await prisma.reportDef.deleteMany({ where: { slug } });
  return count > 0;
}
