import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { runAiRows } from "@/lib/server/ai/reader";
import { blockedTableIn } from "@/lib/domain/ai";
import { DASHBOARD_LIMITS, EMPTY_SPEC, customChartSource, dashboardPage, fillSql, readDashboardSpec, type CustomChart, type DashboardPage, type DashboardSpec, type SqlPlaceholder } from "@/lib/domain/dashboardLayout";

// The dashboards' layouts (lib/domain/dashboardLayout.ts): one row a page,
// read by the page as it renders and by the assistant's tools; written by
// edit_dashboard alone. A custom chart's query runs as the read-only login
// (lib/server/ai/reader.ts, its own timeouts) with the page's filters filled
// in, and is closed to a viewer whose hidden screens it would read.

/** The page's layout as stored, and when it was written (what an edit's
 *  snapshot compares) — the app's own when none is kept. Memoised per request. */
export const getDashboardRow = cache(async (page: DashboardPage): Promise<{ spec: DashboardSpec; stamp: string | null }> => {
  const row = await prisma.dashboardLayout.findUnique({ where: { page } });
  return row ? { spec: readDashboardSpec(row.spec, dashboardPage(page)), stamp: row.updatedAt.toISOString() } : { spec: EMPTY_SPEC, stamp: null };
});

export async function getDashboardSpec(page: DashboardPage): Promise<DashboardSpec> {
  return (await getDashboardRow(page)).spec;
}

export async function saveDashboardSpec(page: DashboardPage, spec: DashboardSpec, by: string): Promise<void> {
  const data = { spec: spec as unknown as Prisma.InputJsonValue, updatedBy: by };
  await prisma.dashboardLayout.upsert({ where: { page }, create: { page, ...data }, update: data });
}

export type CustomChartResult = { source: string } | { error: string };

/** A custom chart's data for this viewer: the query with the page's
 *  filters, its rows as the chart's JSON — or why it cannot be drawn. */
export async function runCustomChart(c: CustomChart, closedTables: readonly string[], filters: Partial<Record<SqlPlaceholder, string | null | undefined>>): Promise<CustomChartResult> {
  const closed = blockedTableIn(c.sql, closedTables);
  if (closed) return { error: "This chart reads a screen that is not opened for you." };
  try {
    const r = await runAiRows(fillSql(c.sql, filters), DASHBOARD_LIMITS.rows);
    if (!r.ok) return { error: r.error };
    if (r.rows.length === 0) return { error: "The query returned no rows for these filters." };
    return { source: customChartSource(c, r.rows) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The query failed." };
  }
}
