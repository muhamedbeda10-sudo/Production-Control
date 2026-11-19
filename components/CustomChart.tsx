import { Suspense, type ReactNode } from "react";
import type { User } from "@prisma/client";
import { hiddenTabsOf } from "@/lib/server/auth";
import { aiClosedTables } from "@/lib/server/aiClosedTables";
import { getDashboardSpec, runCustomChart } from "@/lib/server/dashboardLayout";
import { CustomChartCard, type DashboardLayoutProps } from "@/components/DashboardLayout";
import { customChartRows, type CustomChart as CustomChartDef, type DashboardPage, type SqlPlaceholder } from "@/lib/domain/dashboardLayout";

// A dashboard's layout as a page loads it (lib/domain/dashboardLayout.ts):
// the layout kept for the page, and each of the assistant's charts as a
// server component of its own under Suspense — the page's own figures
// stream first, each chart lands when its query returns, and a slow query
// never holds the page.

type Filters = Partial<Record<SqlPlaceholder, string | null | undefined>>;

async function CustomChartBody({ c, closed, filters }: { c: CustomChartDef; closed: readonly string[]; filters: Filters }) {
  const result = await runCustomChart(c, closed, filters);
  return <CustomChartCard c={c} result={result} rows={"source" in result ? customChartRows(result.source) : []} />;
}

/** The page's layout with its custom charts ready to draw, for this viewer with the page's filters. */
export async function dashboardLayoutFor(page: DashboardPage, viewer: User | null, filters: Filters): Promise<DashboardLayoutProps> {
  const spec = await getDashboardSpec(page);
  // the tables of the screens hidden from the viewer, and of the rights they do not hold
  const closed = aiClosedTables(viewer, hiddenTabsOf(viewer));
  const custom: Record<string, ReactNode> = {};
  for (const c of spec.custom) {
    custom[c.id] = (
      <Suspense key={c.id} fallback={<div className="h-64 rounded-xl bg-surface-2/60 animate-pulse" aria-hidden />}>
        <CustomChartBody c={c} closed={closed} filters={filters} />
      </Suspense>
    );
  }
  return { page, spec, custom };
}
