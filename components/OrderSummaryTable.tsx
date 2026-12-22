"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { useProgressTone } from "@/components/ViewSettings";
import { ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import { Badge, IconTag } from "@/components/Badge";
import { Meter } from "@/components/Meter";
import { formatDate, formatFigure, formatPercent } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { idleColumns, type OrderSummary } from "@/lib/domain/orderSummary";
import type { SheetCols } from "@/lib/domain/sheet";

// The Plan Tracker's Summary view (Beda 15-12, #862): what a first look needs, one row per order in eleven columns at most
// (lib/domain/orderSummary.ts); the stage grid is the Detailed view. Every head sorts and filters.

export const COLS: SheetCols<OrderSummary> = {
  mo: (r) => r.mo, bom: (r) => r.bom, customer: (r) => r.customer, required: (r) => r.required, made: (r) => r.made,
  left: (r) => r.left, progress: { get: (r) => r.progress, text: (v) => (typeof v === "number" ? formatPercent(v) : "") },
  status: (r) => r.status, delivery: (r) => r.delivery, waitAt: (r) => r.waitAt, due: (r) => r.due,
};

const STATUS_TONE: Record<string, "neutral" | "warning" | "success"> = { Open: "neutral", "On hold": "warning", Closed: "success", Cancelled: "neutral" };

export function OrderSummaryTable({ rows, line, empty }: { rows: readonly OrderSummary[]; line: ProductLine; /** What an empty list says. */ empty: ReactNode }) {
  const sheet = useSheet(rows, COLS, "tracker.summary");
  const tone = useProgressTone();
  // a column that says the same of every order listed is not drawn (#1254): it is back as soon as the list says more
  const idle = useMemo(() => idleColumns(rows), [rows]);
  const span = 11 - idle.size;
  return (
    <TableFrame card sheet={sheet} className="erp-scroll overflow-auto md:shrink md:min-h-0">
      <table className="erp-table grid-lines log-table w-full border-collapse">
        <thead className="sticky top-0 z-10">
          <tr>
            <ColTh col="mo" name="MO" /><ColTh col="bom" name="BOM" />{!idle.has("customer") && <ColTh col="customer" name="Customer" />}
            <ColTh col="required" name="Required" /><ColTh col="made" name="Made" title="Finished units (every component through its last stage)" />
            <ColTh col="left" name="Left" /><ColTh col="progress" name="Progress" title="The engine's achievement: every stage of every component counted" />
            {!idle.has("status") && <ColTh col="status" name="Status" />}{!idle.has("delivery") && <ColTh col="delivery" name="Delivery" title="The engine's word on the order's due day" />}
            <ColTh col="waitAt" name="Waiting at" title="The component and stage holding the order back" /><ColTh col="due" name="Due day" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow span={span}>{empty}</EmptyRow>}
          {rows.length > 0 && sheet.rows.length === 0 && <EmptyRow span={span}><TableEmpty title="No order matches the column filters" filtered onClear={sheet.clear} /></EmptyRow>}
          {sheet.rows.map((r, i) => (
            <tr key={`${r.mo}|${r.bom}|${i}`}>
              <td className="whitespace-nowrap">
                <Link prefetch={false} href={traceHref({ mo: r.mo, line })} className="text-brand-ink hover:underline font-semibold">{r.mo}</Link>
                {r.urgent && <IconTag kind="urgent" title="Urgent order" className="ms-1" />}
              </td>
              <td className="whitespace-nowrap"><Link prefetch={false} href={traceHref({ bom: r.bom, line })} className="hover:underline">{r.bom}</Link></td>
              {!idle.has("customer") && <td>{r.customer || "—"}</td>}
              <td className="tabnum">{formatFigure(r.required)}</td>
              <td className="tabnum font-semibold">{formatFigure(r.made)}</td>
              <td className="tabnum">{formatFigure(r.left)}</td>
              <td className="tabnum">
                {r.progress === null ? "—" : (
                  <span className="inline-flex items-center gap-2 justify-end w-full">
                    <Meter value={r.progress} size="sm" className="w-12" color={tone(r.progress) === "ok" ? "var(--ok-fg)" : undefined} />
                    <span className="w-10">{formatPercent(r.progress)}</span>
                  </span>
                )}
              </td>
              {!idle.has("status") && <td><Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.status}</Badge></td>}
              {!idle.has("delivery") && <td>{r.delivery === "Delayed" ? <Badge tone="danger">Delayed</Badge> : <span className="text-muted">{r.delivery || "—"}</span>}</td>}
              <td className="log-wrap">{r.waitAt || "—"}</td>
              <td className="tabnum whitespace-nowrap">{r.due ? formatDate(r.due) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}
