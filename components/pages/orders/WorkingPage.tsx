"use client";

import { Download } from "lucide-react";
import { Badge, Button, DataTable, Empty, Link, PageBar, Section, type Column } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { downloadXlsx } from "@/components/downloadXlsx";
import { QuietHead } from "@/components/pages/QuietHead";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { WorkingOn } from "@/lib/server/ordersNow";
import type { OffOrder, WorkBy, WorkingRow } from "@/lib/tracking/ordersNow";
import { useLinePicks } from "./LinePicks";
import { useMoved } from "./useMoved";
import { OrdersTabs } from "./OrdersTabs";

const NONE = "–";
const by = (w: WorkBy) => (w.machine ? `${w.machine}, ${w.stage.toLowerCase()}` : w.stage);
const OFF: Record<OffOrder["why"], string> = { waiting: "wait for another part of their unit", step: "are a step inside welding or blasting", outside: "are over the orders or other work", already: "are counted by another paper", nothing: "stand on no order" };

/** Orders › Working now (#1324): the orders the day's papers worked on, by whom, how much, what is left, where each goes next. */
export function WorkingPage({ feed, lines, d }: { feed: WorkingOn; lines: readonly ProductLine[]; d: PageDay }) {
  const { shown, type, rows: listed, picks } = useLinePicks(feed.rows, lines), moved = useMoved(listed, d), rows = moved.rows, late = rows.filter((r) => r.daysLate !== null).length, when = `${formatDayShort(d.day)}${d.shift === "full" ? "" : `, ${d.shift} shift`}`;
  const off = shown.map((l) => ({ l, of: feed.off.filter((o) => o.line === l && o.pieces > 0) })).filter((x) => x.of.length > 0);
  const columns: Column<WorkingRow>[] = [
    { id: "mo", header: "Order", value: (r) => r.mo, width: 170, pinned: true, cell: (r) => <span className="new-two"><Link href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)}><b>{r.mo}</b></Link>{r.urgent && <span><Badge>Urgent</Badge></span>}{moved.cell(r.mo)}</span> },
    { id: "type", header: "Type", value: (r) => r.type, width: 120, cell: (r) => <span className="new-two"><span>{r.type}</span>{shown.length > 1 && r.line !== "TR" && <span className="hd-muted">{LINE_NAME[r.line]}</span>}</span> },
    { id: "work", header: "Worked on it", value: (r) => r.work.map(by).join(", "), width: 245, cell: (r) => <ul className="now-work">{r.work.map((w) => <li key={by(w)}><span>{by(w)}</span><b>{formatFigure(w.pieces)}</b></li>)}</ul> },
    { id: "made", header: "Units finished", value: (r) => r.made, kind: "number", width: 105, cell: (r) => (r.made ? <b>{formatFigure(r.made)}</b> : NONE) },
    { id: "left", header: "Left", value: (r) => r.left, kind: "number", width: 165, cell: (r) => <span className="new-two"><span><b>{formatFigure(r.left)}</b> of {formatFigure(r.required)}</span><span className="now-bar" aria-hidden><i style={{ inlineSize: `${Math.min(100, (100 * (r.required - r.left)) / (r.required || 1))}%` }} /></span></span> },
    { id: "next", header: "Next station", value: (r) => r.next, width: 290, cell: (r) => <span className="new-two"><b>{r.next}</b>{r.holds && <span className="hd-muted new-wrap">{r.holds}</span>}</span> },
    { id: "late", header: "Days late", value: (r) => r.daysLate, kind: "number", width: 95, cell: (r) => (r.daysLate === null ? NONE : <b className="new-late-word">{formatFigure(r.daysLate)}</b>) },
    { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 95, hidden: true, cell: (r) => (r.due ? formatDayShort(r.due) : NONE) },
  ];
  const excel = () => void downloadXlsx(rows.flatMap((r) => r.work.map((w) => ({ Order: r.mo, BoM: r.bom, Line: LINE_NAME[r.line], Type: r.type, Customer: r.customer, Station: w.stage, Machine: w.machine, Pieces: w.pieces, "Units finished": r.made, Required: r.required, Left: r.left, "Next station": r.next, "What holds it": r.holds, "Days late": r.daysLate ?? "", Due: r.due ?? "" }))), `Worked on ${d.day}`, "Working now");
  return (
    <Page>
      <QuietHead>Which orders are being worked on?</QuietHead>
      <PageBar label="Orders: lists, line and type" views={<div className="new-in-bar"><OrdersTabs here="now" />{picks}</div>} actions={<Button className="new-wide-only" icon={<Download size={16} aria-hidden />} disabled={!rows.length} onClick={excel}>Excel</Button>} />
      <div className="new-today">
        {moved.bar}
        <Section title={rows.length ? `${formatFigure(rows.length)} ${rows.length === 1 ? "order" : "orders"} worked on${late ? `, ${formatFigure(late)} of them late` : ""}` : "No order was worked on"} note={`By the papers of ${when}. Pieces by machine or station`}>
          <DataTable label="Orders worked on" name="orders-now" zoom={false} pageSize={100} phone="cards" noun={{ one: "order", other: "orders" }} columns={columns} rows={rows} rowKey={(r) => r.key} rowTone={(r) => (r.daysLate === null ? undefined : "danger")}
            empty={<Empty title={d.days.includes(d.day) ? "No order matches" : "No paper of this day is recorded yet"} action={!d.days.includes(d.day) && d.newest !== d.day ? <Link href={`/orders?view=now&day=${d.newest}`}>See {formatDayShort(d.newest)}, the last recorded day</Link> : undefined}>{d.days.includes(d.day) ? "Another line or type has some." : "The orders show once its papers are in."}</Empty>} />
          {!type && off.length > 0 && <div className="now-off hd-muted"><span>On no one order that day:</span>{off.map(({ l, of }) => <span key={l}>{LINE_NAME[l]}: {of.map((o) => `${formatFigure(o.pieces)} pieces ${OFF[o.why]}`).join(", ")}.</span>)}</div>}
        </Section>
      </div>
    </Page>
  );
}
