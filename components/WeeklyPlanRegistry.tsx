"use client";

import { useMemo } from "react";
import Link from "next/link";
import { SearchBox, FilterBar, useSavedFilter } from "@/components/FilterControls";
import { SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { PlanViewToggle, WeekPlanPicker } from "@/components/PlanViewToggle";
import type { SheetCols } from "@/lib/domain/sheet";
import { WEEK_DAYS, type WeeklyRegistryRow } from "@/lib/domain/registryView";
import { orderHref, trackerHref } from "@/lib/domain/links";

// The Orders Registry's Weekly view: one weekly plan as it was imported — each
// order's component with the pieces promised on each of the week's six oven
// days, the required and scheduled totals and the planner's remark. Progress
// against it is the weekly Plan Tracker's; this is the plan itself.

const COLS: SheetCols<WeeklyRegistryRow> = {
  mo: (r) => r.mo,
  bom: (r) => r.bom,
  soi: (r) => r.soi,
  description: (r) => r.description,
  item: (r) => r.item,
  required: (r) => r.required,
  target: (r) => r.target,
  remark: (r) => r.remark,
};

const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (startISO: string, i: number) => DAY_FMT.format(new Date(Date.parse(`${startISO}T00:00:00Z`) + i * 86_400_000));
const num = (n: number) => (n === 0 ? "" : Math.round(n * 1000) / 1000);

export function WeeklyPlanRegistry({ rows, planNo, startISO, plans, current }: {
  rows: WeeklyRegistryRow[];
  planNo: number | null;
  startISO: string | null;
  plans: number[];
  current: number | null;
}) {
  const [q, setQ] = useSavedFilter("orders.weekly.q");
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter((r) => [r.mo, r.bom, r.soi, r.description, r.remark].some((v) => v?.toLowerCase().includes(t)));
  }, [rows, q]);
  const sheet = useSheet(filtered, COLS);
  const totals = sheet.rows.reduce((t, r) => r.days.map((d, i) => d + t[i]), Array.from({ length: WEEK_DAYS }, () => 0));
  const span = 8 + WEEK_DAYS;

  return (
    <>
      <FilterBar count={sheet.rows.length} total={rows.length} onReset={() => setQ("")} hasActive={!!q} head={<PlanViewToggle value="weekly" basePath="/orders" />}>
        <WeekPlanPicker plans={plans} value={planNo} current={current} basePath="/orders" />
        <SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI…" settle />
        {planNo !== null && startISO && (
          <span className="text-xs text-muted">Transformers · from <b className="text-foreground">{dayLabel(startISO, 0)}</b> · <Link href={trackerHref(planNo, undefined, "TR")} className="text-brand-ink font-semibold">progress on the tracker →</Link></span>
        )}
      </FilterBar>
      <TableFrame sheet={sheet} className="bg-surface border rounded-xl">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-brand-fill text-white text-left">
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2">BOM<SheetButton col="bom" name="BOM" /></th>
              <th className="p-2">SOI<SheetButton col="soi" name="SOI" /></th>
              <th className="p-2">Description<SheetButton col="description" name="Description" /></th>
              <th className="p-2 text-center">Item<SheetButton col="item" name="Item" /></th>
              <th className="p-2 text-center">Required<SheetButton col="required" name="Required" /></th>
              {Array.from({ length: WEEK_DAYS }, (_, i) => (
                <th key={i} className="p-2 text-center whitespace-nowrap">{startISO ? dayLabel(startISO, i) : `Day ${i + 1}`}</th>
              ))}
              <th className="p-2 text-center" title="The pieces the week schedules">Week<SheetButton col="target" name="Week" /></th>
              <th className="p-2">Remarks<SheetButton col="remark" name="Remarks" /></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={span}>
                {rows.length === 0
                  ? <TableEmpty title="No weekly plan yet" hint="Import the week's delivery schedule above — its lines are listed here, day by day." />
                  : <TableEmpty filtered title="No row matches the search" action={<button type="button" className="btn btn-sm btn-secondary" onClick={() => setQ("")}>Clear the search</button>} />}
              </EmptyRow>
            )}
            {sheet.rows.map((r) => (
              <tr key={r.key}>
                <td className="p-2 font-bold whitespace-nowrap text-xs">{r.mo}</td>
                <td className="p-2 font-bold whitespace-nowrap"><Link href={orderHref({ bom: r.bom, line: "TR" })} className="text-brand-ink hover:underline">{r.bom}</Link></td>
                <td className="p-2 text-xs whitespace-nowrap">{r.soi ?? "—"}</td>
                <td className="p-2 text-xs">{r.description ?? <span className="text-muted">—</span>}</td>
                <td className="p-2 text-center"><span className="pill pill-muted">{r.item}</span></td>
                <td className="p-2 text-center tabnum">{num(r.required) || "—"}</td>
                {r.days.map((d, i) => <td key={i} className={`p-2 text-center tabnum ${d > 0 ? "font-extrabold" : ""}`}>{num(d)}</td>)}
                <td className="p-2 text-center tabnum font-bold">{num(r.target) || "—"}</td>
                <td className="p-2 text-xs max-w-[14rem]">{r.remark ?? <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
          {sheet.rows.length > 0 && (
            <tfoot>
              <tr className="font-bold border-t-2">
                <td className="p-2" colSpan={6}>Total (shown)</td>
                {totals.map((t, i) => <td key={i} className="p-2 text-center tabnum">{num(t)}</td>)}
                <td className="p-2 text-center tabnum">{num(sheet.rows.reduce((s, r) => s + r.target, 0))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </TableFrame>
    </>
  );
}
