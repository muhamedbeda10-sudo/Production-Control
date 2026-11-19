"use client";

import { Fragment, createContext, useContext, useMemo, type ReactNode } from "react";
import { Info } from "lucide-react";
import { ChartCard, type TableRow } from "@/components/charts/kit";
import { FramelessChart } from "@/components/AiChartFrame";
import { AiChartFigure } from "@/components/LazyCharts";
import { EmptyState } from "@/components/primitives";
import { dashboardPage, groupOrder, sectionOrder, type CustomChart, type DashboardPage, type DashboardSpec, type PageDef } from "@/lib/domain/dashboardLayout";
import type { CustomChartResult } from "@/lib/server/dashboardLayout";

// A dashboard drawn by its stored layout (lib/domain/dashboardLayout.ts):
// the page hands the layout and the assistant's charts (drawn on the
// server, components/CustomChart.tsx) to the provider, and each component
// draws its groups through DashGroup — the widgets it has, by id, in the
// order kept, the hidden ones out, the assistant's charts among them.
// Without a layout the page draws exactly as before.

export interface DashboardLayoutProps { page: DashboardPage; spec: DashboardSpec; custom: Record<string, ReactNode> }
interface Layout { def: PageDef; spec: DashboardSpec; custom: Record<string, ReactNode> }
const Ctx = createContext<Layout | null>(null);

export function DashboardLayoutProvider({ page, spec, custom, children }: DashboardLayoutProps & { children: ReactNode }) {
  const value = useMemo(() => ({ def: dashboardPage(page), spec, custom }), [page, spec, custom]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The page's sections, drawn in the layout's order with the hidden ones out — a node per section id. */
export function DashSections({ sections }: { sections: Record<string, ReactNode> }) {
  const l = useContext(Ctx);
  const ids = l ? sectionOrder(l.spec, l.def) : Object.keys(sections);
  return <>{ids.map((id) => <Fragment key={id}>{sections[id]}</Fragment>)}</>;
}

export interface DashItem {
  id: string;
  node: ReactNode;
  /** A card's width on a wide screen, of 12 columns (a card group). */
  span?: 12 | 7 | 6 | 5;
}

const SPAN: Record<"lg" | "xl", Record<NonNullable<DashItem["span"]>, string>> = {
  xl: { 12: "xl:col-span-12", 7: "xl:col-span-7", 6: "xl:col-span-6", 5: "xl:col-span-5" },
  lg: { 12: "lg:col-span-12", 7: "lg:col-span-7", 6: "lg:col-span-6", 5: "lg:col-span-5" },
};
const COLS = { xl: "xl:grid-cols-12", lg: "lg:grid-cols-12" } as const;

/** A chart the assistant made, drawn from its query's rows — the card is
 *  the dashboard's, the figure the chat's (frameless). */
export function CustomChartCard({ c, result, rows }: { c: CustomChart; result: CustomChartResult; rows: TableRow[] }) {
  return (
    <ChartCard title={c.title} about={c.about || "A chart the assistant made from a query of the app's data, following the page's filters."} data={rows}>
      {"error" in result
        ? <EmptyState compact icon={Info} title="This chart cannot be drawn" hint={result.error} />
        : <FramelessChart.Provider value={true}><AiChartFigure source={result.source} streaming={false} /></FramelessChart.Provider>}
    </ChartCard>
  );
}

/** One group of a dashboard: its widgets by id, drawn in the layout's order.
 *  `kind` decides the container — `cards` is one 12-column grid each card
 *  takes its span of (so the assistant can put any card anywhere), `tiles`
 *  the component's own tile grid, `stack` a plain column. A widget the
 *  catalogue does not know is drawn last, never dropped. */
export function DashGroup({ id, kind, items, className = "", from = "xl" }: { id: string; kind: "cards" | "tiles" | "stack"; items: readonly DashItem[]; className?: string; /** The screen width the card grid starts at. */ from?: "lg" | "xl" }) {
  const l = useContext(Ctx);
  const known = l ? groupOrder(l.spec, l.def, id) : items.map((i) => i.id);
  const order = [...known, ...items.filter((i) => !l || !l.def.sections.some((s) => s.groups.some((g) => g.widgets.some((w) => w.id === i.id)))).map((i) => i.id).filter((x) => !known.includes(x))];
  const byId = new Map(items.map((i) => [i.id, i]));
  const customs = new Map((l?.spec.custom ?? []).map((c) => [c.id, c]));
  const drawn = order.flatMap((wid) => {
    const item = byId.get(wid);
    if (item) return item.node == null || item.node === false ? [] : [{ key: wid, node: item.node, span: item.span ?? 12 }];
    const c = customs.get(wid);
    const node = l?.custom[wid];
    if (!c || !node) return [];
    return [{ key: wid, node: kind === "tiles" ? <div className="col-span-2 grid min-w-0">{node}</div> : node, span: (c.span === "full" ? 12 : 6) as 12 | 6 }];
  });
  if (drawn.length === 0) return null;
  if (kind === "cards") {
    return (
      <div className={`grid gap-3 ${COLS[from]} ${className}`}>
        {drawn.map((d) => <div key={d.key} className={`grid min-w-0 ${SPAN[from][d.span]}`}>{d.node}</div>)}
      </div>
    );
  }
  return <div className={className || (kind === "stack" ? "space-y-3" : "")}>{drawn.map((d) => <Fragment key={d.key}>{d.node}</Fragment>)}</div>;
}
