"use client";

import { useEffect, useState } from "react";
import { Badge, DataTable, Empty, Failed, History, Link, Loading, Status, type Column } from "hadi-next";
import { downloadXlsx } from "@/components/ExportButton";
import { StageBar } from "@/components/new/StageBar";
import { isCancelledStatus } from "@/lib/domain/closeout";
import { auditLine, type AuditLine, type AuditRow } from "@/lib/domain/audit";
import { formatDateTime, formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { HELD_LABEL, type BoardRow } from "@/lib/domain/orderBoard";
import type { LateWord } from "@/lib/domain/stationList";
import { LEDGER_KIND_HINT, LEDGER_NO_PAPER } from "@/lib/domain/traceLedger";
import type { OneOrder } from "@/lib/server/oneOrder";
import type { OrderPaper } from "@/lib/server/orderPage";
import type { TraceCloseoutRow, TraceResult } from "@/lib/server/trace";

// The records of one order (ADR 0134): its papers, its plan rows, its closing rows, a BoM's orders and the history.

const NONE = "–", PAGE = 50;
type HrefOf = (to: { mo?: string; bom?: string }) => string;
/** The rows on screen as a sheet, a column a head. */
const toExcel = (name: string, sheet: string) => <T,>(rows: T[], cols: Column<T>[]) => void downloadXlsx(rows.map((r) => Object.fromEntries(cols.map((c) => [c.header, c.value(r) ?? ""]))), `${sheet} ${name}`, sheet);
const dayOf = (p: OrderPaper) => (p.kind === "noPaper" || !p.day ? LEDGER_NO_PAPER : `${formatDayShort(p.day)}${p.shift ? `, ${p.shift}` : ""}`);

/** The papers counted on it, the newest first, then what no paper made, then its extra work. */
export function OrderPapers({ rows, name, ofMany, line, hrefOf }: { rows: OrderPaper[]; name: string; ofMany: boolean; line: ProductLine; hrefOf: HrefOf }) {
  const has = (k: "machine" | "item" | "partsNo") => rows.some((r) => r[k]);
  const columns: Column<OrderPaper>[] = [
    { id: "day", header: "Paper", value: dayOf, width: 135, pinned: true, cell: (p) => <span title={LEDGER_KIND_HINT[p.kind]}>{dayOf(p)}{p.kind === "extra" && <> <Badge>Extra</Badge></>}</span> },
    ...(ofMany ? [{ id: "mo", header: "Order", value: (p: OrderPaper) => p.mo, width: 165, cell: (p: OrderPaper) => <Link href={hrefOf({ mo: p.mo })}>{p.mo}</Link> }] : []),
    { id: "stage", header: "Stage", value: (p) => p.stage, width: 120 },
    ...(has("machine") ? [{ id: "machine", header: "Machine", value: (p: OrderPaper) => p.machine || null, width: 130 }] : []),
    ...(has("item") ? [{ id: "item", header: "Component", value: (p: OrderPaper) => p.item || null, width: 130 }] : []),
    ...(has("partsNo") ? [
      { id: "partsNo", header: "Parts #", value: (p: OrderPaper) => p.partsNo || null, width: 100 },
      { id: "pieces", header: "Pieces", value: (p: OrderPaper) => (p.partsNo ? p.pieces : null), kind: "number" as const, width: 90 }] : []),
    { id: "qty", header: "Units", value: (p) => (p.kind === "extra" ? null : p.qty), kind: "number", width: 90, cell: (p) => (p.kind === "extra" ? <span className="hd-muted" title="Not counted on the order">({formatFigure(p.qty)})</span> : formatFigure(p.qty)) },
    { id: "source", header: "Where it comes from", value: (p) => p.source, width: 330 },
  ];
  return <DataTable name={`order-papers-${line.toLowerCase()}`} label={`Papers of ${name}`} noun={{ one: "line", other: "lines" }} columns={columns} rows={rows} rowKey={(p) => p.id} pageSize={PAGE} onExport={toExcel(name, "Papers")}
    empty={<Empty title="No paper yet">Its papers show once they are recorded.</Empty>} note="A component's units at a stage add up to its figure; extra work is counted nowhere." />;
}

/** The orders of a BoM, each with its components' stages. */
export function OrdersOfIt({ one, late, line, hrefOf }: { one: OneOrder; late: Record<string, LateWord>; line: ProductLine; hrefOf: HrefOf }) {
  const keys = [...new Map(one.rows.flatMap((r) => Object.keys(r.cells).map((k) => [k, one.needs.find((n) => n.key === k)?.name ?? k] as const)))];
  const lateOf = (r: BoardRow) => late[r.mo.toUpperCase()]?.daysLate ?? null;
  const columns: Column<BoardRow>[] = [
    { id: "mo", header: "Order", value: (r) => r.mo, width: 175, pinned: true, cell: (r) => <span className="new-two"><Link href={hrefOf({ mo: r.mo })}><b>{r.mo}</b></Link><span className="hd-muted">{r.soi}</span></span> },
    { id: "months", header: "Plan months", value: (r) => r.months.join(", ") || null, width: 125 },
    { id: "required", header: "Ordered", value: (r) => r.required, kind: "number", width: 95, total: "sum" },
    { id: "made", header: "Finished", value: (r) => r.made, kind: "number", width: 95, total: "sum" },
    { id: "left", header: "Left", value: (r) => r.left, kind: "number", width: 80, total: "sum" },
    { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 125, cell: (r) => <span className="new-two"><span>{r.due ? formatDayShort(r.due) : NONE}</span>{lateOf(r) !== null && <Status tone="danger">{formatFigure(lateOf(r)!)} {lateOf(r) === 1 ? "day" : "days"} late</Status>}</span> },
    { id: "held", header: "Held at", value: (r) => HELD_LABEL[r.held], width: 145, cell: (r) => <span className="new-two"><span>{HELD_LABEL[r.held]}</span>{r.heldPart && <span className="hd-muted">{r.heldPart}</span>}</span> },
    ...keys.map(([k, label]): Column<BoardRow> => ({ id: k, header: label, value: (r) => r.cells[k]?.done ?? null, filterable: false, width: 102, cell: (r) => <StageBar cell={r.cells[k]} /> })),
  ];
  return <DataTable name={`order-orders-${line.toLowerCase()}`} label="Its orders" noun={{ one: "order", other: "orders" }} columns={columns} rows={one.rows} rowKey={(r) => `${r.mo}|${r.months[0] ?? ""}`} pageSize={PAGE} onExport={toExcel(one.rows[0].bom, "Orders")} />;
}

type PlanRow = TraceResult["orders"][number];
/** The plans it was planned in, a row an order and component. */
export function PlanRows({ rows, name }: { rows: PlanRow[]; name: string }) {
  const columns: Column<PlanRow>[] = [
    { id: "plan", header: "Plan", value: (r) => r.planLabel, width: 200, pinned: true },
    { id: "mo", header: "Order", value: (r) => r.mo, width: 165 },
    { id: "item", header: "Component", value: (r) => r.item, width: 120 },
    { id: "required", header: "Required", value: (r) => r.requiredQty, kind: "number", width: 100 },
    { id: "balance", header: "Planner's balance", value: (r) => r.plannerBalance, kind: "number", width: 140 },
    { id: "target", header: "Target", value: (r) => r.targetQty, kind: "number", width: 90 },
    { id: "remark", header: "Remark", value: (r) => r.remark || null, width: 220 },
    { id: "description", header: "Description", value: (r) => r.description, width: 260 },
  ];
  return <DataTable name="order-plan-rows" label={`Plan rows of ${name}`} noun={{ one: "row", other: "rows" }} columns={columns} rows={rows} rowKey={(r) => String(r.id)} pageSize={PAGE} onExport={toExcel(name, "Plan rows")} />;
}

/** Its rows on the closing log, waiting or closed on the ERP. */
export function ClosingRows({ rows, name }: { rows: TraceCloseoutRow[]; name: string }) {
  const live = rows.filter((r) => !isCancelledStatus(r.status)), sum = (xs: TraceCloseoutRow[]) => xs.reduce((n, r) => n + r.qty, 0);
  const needs = live.filter((r) => !r.done && !r.closeoutMo.trim()).length;
  const columns: Column<TraceCloseoutRow>[] = [
    { id: "date", header: "Date", value: (r) => r.dateISO, kind: "date", width: 100, pinned: true, cell: (r) => formatDayShort(r.dateISO) },
    { id: "item", header: "Component", value: (r) => r.item || r.product, width: 130 },
    { id: "erp", header: "ERP MO", value: (r) => r.closeoutMo || null, width: 170, cell: (r) => r.closeoutMo || (r.done ? NONE : <Status tone="warning">Needs its MO</Status>) },
    { id: "fg", header: "FG code", value: (r) => r.fgCode || null, width: 190 },
    { id: "qty", header: "Units", value: (r) => r.qty, kind: "number", width: 80 },
    { id: "status", header: "Status", value: (r) => r.status, width: 120, cell: (r) => <Status tone={r.done ? "success" : r.status === "Blocked" ? "danger" : isCancelledStatus(r.status) ? "unknown" : "warning"}>{r.status}</Status> },
    { id: "closed", header: "Closed on", value: (r) => r.doneAtISO, width: 160, cell: (r) => (r.doneAtISO ? formatDateTime(r.doneAtISO) : NONE) },
    { id: "by", header: "By", value: (r) => r.by, width: 120 },
  ];
  return <DataTable name="order-closing-rows" label={`Closing rows of ${name}`} noun={{ one: "row", other: "rows" }} columns={columns} rows={rows} rowKey={(r) => String(r.id)} pageSize={PAGE} onExport={toExcel(name, "Closing rows")}
    note={`Closed ${formatFigure(sum(live.filter((r) => r.done)))} of ${formatFigure(sum(live))}, cancelled rows aside.${needs ? ` ${formatFigure(needs)} need an MO.` : ""}`} />;
}

type Loaded = { lines: AuditLine[]; since: string | null } | "failed" | null;
/** Who changed the order and its records, the newest first, off the change history. */
export function OrderHistory({ mo }: { mo: string }) {
  const [data, setData] = useState<Loaded>(null), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/history?mo=${encodeURIComponent(mo)}`, { signal: stop.signal })
      .then(async (r) => {
        if (!r.ok) return setData("failed");
        const body = (await r.json()) as { rows?: AuditRow[]; since?: string | null };
        setData({ lines: (body.rows ?? []).map(auditLine), since: body.since ?? null });
      }).catch(() => { if (!stop.signal.aborted) setData("failed"); });
    return () => stop.abort();
  }, [mo, attempt]);
  if (data === null) return <Loading />;
  if (data === "failed") return <Failed title="The history did not open" onRetry={() => { setData(null); setAttempt((n) => n + 1); }}>Nothing was changed. Try again.</Failed>;
  if (!data.lines.length) return <Empty title="No change kept">{data.since ? `The history is kept since ${formatDateTime(data.since)}.` : "Nothing was changed on this order."}</Empty>;
  return <History label={`Changes of ${mo}`} changes={data.lines.flatMap((l) => {
    const base = { who: l.who, when: l.atISO, what: [l.what, l.reason].filter(Boolean).join(". ") };
    return l.changes.length ? l.changes.map((c, i) => ({ id: `${l.id}-${i}`, ...base, field: c.label, before: c.from, after: c.to })) : [{ id: String(l.id), ...base }];
  })} />;
}
