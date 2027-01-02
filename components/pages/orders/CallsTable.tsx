"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { Badge, DataTable, Link, type Column } from "hadi-ui";
import { OrderName, SameBom, orderWords } from "@/components/pages/OrderName";
import { PartSign, partDrawing } from "@/components/pages/PartSign";
import { formatDayShort } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import type { CallRow } from "@/lib/domain/orderCalls";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { LateBar, LeftBar } from "./Bars";
import type { MovedOf } from "./useMoved";

/** One of it for the drawing and the table: a second one would come late, and a print would leave without the table. */
export const PartBars = dynamic(() => import("hadi-ui/production").then((m) => m.PartBars));
const NONE = "–", UNSAID = "No reason yet";
/** The rows a group shows at a time. */
const SHOWN = 10;

/** A group of the late orders, or of the others, as a table. */
export function CallsTable({ label, rows, d, moved, same, all, lines, tone, late = false, byStep = false, foot }: { label: string; rows: CallRow[]; d: PageDay; moved: MovedOf<CallRow>["cell"]; same: ReadonlyMap<string, number>; /** Every row, for the printer. */ all: boolean; lines: number; tone?: "danger" | "warning"; late?: boolean; byStep?: boolean; foot?: ReactNode }) {
  return (
    <>
      {/* no layout of its own to keep: "Sort and show" is the same orders with columns to pick and views to save */}
      <DataTable label={label} zoom={false} phone="cards" noun={{ one: "order", other: "orders" }} columns={columnsOf(d, late, lines, rows.some((r) => r.bars.length > 7), moved, same)} rows={rows} rowKey={(r) => r.key} rowTone={() => tone}
        pageSize={byStep || all || rows.length <= SHOWN ? undefined : SHOWN} groupBy={byStep ? { key: (r) => HELD_LABEL[r.held], closed: () => rows.length > 12 && !all } : undefined} />
      {foot && <p className="new-foot new-links">{foot}</p>}
    </>
  );
}

const orderHref = (r: CallRow, d: PageDay) => dayHref(traceHref({ mo: r.mo, line: r.line }), d);

/** How much of an order's components is finished, for the column's sort. */
const shareOf = (r: CallRow) => { const own = r.bars.filter((b) => b.applies); return own.length ? own.filter((b) => b.done >= r.required).length / own.length : null; };

function columnsOf(d: PageDay, late: boolean, lines: number, /** A meter box has eight components. */ many: boolean, moved: MovedOf<CallRow>["cell"], same: ReadonlyMap<string, number>): Column<CallRow>[] {
  return [
    { id: "mo", header: "BoM", value: (r) => orderWords(r.bom, r.mo), width: 205, pinned: true, cell: (r) => <OrderName bom={r.bom} mo={r.mo} href={orderHref(r, d)} line={r.line}><span className="hd-muted">{r.type}{lines > 1 && r.line !== "TR" ? `, ${LINE_NAME[r.line].toLowerCase()}` : ""}</span>{(r.urgent || r.noMap) && <span>{r.urgent && <Badge>Urgent</Badge>}{r.noMap && <> <Link href={partsMapHref(r.line, r.bom)}>No parts map</Link></>}</span>}<SameBom bom={r.bom} line={r.line} count={same.get(r.bom)} d={d} />{moved(r.mo)}</OrderName> },
    { id: "left", header: "Left", value: (r) => r.left, kind: "number", width: 105, cell: (r) => <LeftBar left={r.left} required={r.required} /> },
    late ? { id: "late", header: "Days late", value: (r) => r.daysLate, kind: "number", width: 120, cell: (r) => <LateBar days={r.daysLate ?? 0} /> }
      : { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 115, cell: (r) => (!r.due ? NONE : r.due < d.day ? <span className="new-two"><span>{formatDayShort(r.due)}</span><span className="hd-muted">rest on no weekly sheet</span></span> : formatDayShort(r.due)) },
    { id: "parts", header: "Components finished", value: (r) => shareOf(r), width: many ? 235 : 185, filterable: false, cell: (r) => (r.bars.length ? <PartBars name={r.mo} quantity={r.required} parts={r.bars} heldAt={r.holdsBar ?? undefined} /> : NONE) },
    { id: "expected", header: "Expected", value: (r) => r.expected, width: 130, cell: (r) => (r.expected ? <span className="new-wrap">{r.expectedSays}</span> : <span className="hd-muted">{r.expectedSays || "Being worked out"}</span>) },
    { id: "holds", header: "What holds it", value: (r) => r.holds, width: 265, cell: (r) => { const sign = r.holdsBar && partDrawing(r.holdsBar); return <span className="sign-two">{sign && <PartSign of={sign} size={28} />}<span className="new-wrap">{r.holds}</span></span>; } },
    late ? { id: "why", header: "Why late", value: (r) => r.reason ?? UNSAID, width: 130, cell: (r) => (r.reason ? <span title={r.words || undefined}>{r.reason}</span> : <span className="hd-muted" title={r.words || undefined}>{UNSAID}</span>) }
      : { id: "step", header: "Waits at", value: (r) => HELD_LABEL[r.held], width: 115 },
  ];
}
