"use client";

import { Badge, DataTable, Empty, Link, Section, type Column, Button, PageBar } from "hadi-ui";
import { Download } from "lucide-react";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { Page } from "@/components/pages/Page";
import { downloadXlsx } from "@/components/downloadXlsx";
import { PartSign, workDrawing } from "@/components/pages/PartSign";
import { QuietHead } from "@/components/pages/QuietHead";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { WorkingOn } from "@/lib/server/ordersNow";
import { OFF_LABEL, type WorkBy, type WorkingRow } from "@/lib/tracking/ordersNow";
import { LateBar, LeftBar } from "./Bars";
import { useLinePicks } from "./LinePicks";
import { useMoved } from "./useMoved";
import { OrdersTabs } from "./OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";

const NONE = "–";
const by = (w: WorkBy) => (w.machine ? `${w.machine}, ${w.stage.toLowerCase()}` : w.stage);

/** Orders › Working now (#1324): the orders the day's papers worked on, by whom, how much, what is left, where each goes next. */
export function WorkingPage({ feed, lines, d }: { feed: WorkingOn; lines: readonly ProductLine[]; d: PageDay }) {
  const { shown, type, rows: listed, on, clear, pickLine, pickType } = useLinePicks(feed.rows, lines), moved = useMoved(listed, d), rows = moved.rows, late = rows.filter((r) => r.daysLate !== null).length, when = `${formatDayShort(d.day)}${d.shift === "full" ? "" : `, ${d.shift} shift`}`;
  const off = shown.map((l) => ({ l, of: feed.off.filter((o) => o.line === l && o.pieces > 0) })).filter((x) => x.of.length > 0);
  const columns: Column<WorkingRow>[] = [
    { id: "mo", header: "BoM", value: (r) => orderWords(r.bom, r.mo), width: 205, pinned: true, cell: (r) => <OrderName bom={r.bom} mo={r.mo} href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)} line={r.line}>{r.urgent && <span><Badge>Urgent</Badge></span>}{moved.cell(r.mo)}</OrderName> },
    { id: "type", header: "Type", value: (r) => r.type, width: 120, cell: (r) => <span className="new-two"><span>{r.type}</span>{shown.length > 1 && r.line !== "TR" && <span className="hd-muted">{LINE_NAME[r.line]}</span>}</span> },
    { id: "work", header: "Worked on it", value: (r) => r.work.map(by).join(", "), width: 245, cell: (r) => <ul className="now-work">{r.work.map((w) => { const sign = workDrawing(w.machine, "", w.stage); return <li key={by(w)}><span>{sign && <PartSign of={sign} size={20} />} {by(w)}</span><b>{formatFigure(w.pieces)}</b></li>; })}</ul> },
    { id: "made", header: "Units finished", value: (r) => r.made, kind: "number", width: 105, cell: (r) => (r.made ? <b>{formatFigure(r.made)}</b> : NONE) },
    { id: "left", header: "Left", value: (r) => r.left, kind: "number", width: 130, cell: (r) => <LeftBar left={r.left} required={r.required} /> },
    { id: "next", header: "Next station", value: (r) => r.next, width: 290, cell: (r) => <span className="new-two"><b>{r.next}</b>{r.holds && <span className="hd-muted new-wrap">{r.holds}</span>}</span> },
    { id: "late", header: "Days late", value: (r) => r.daysLate, kind: "number", width: 120, cell: (r) => (r.daysLate === null ? NONE : <LateBar days={r.daysLate} />) },
    { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 95, hidden: true, cell: (r) => (r.due ? formatDayShort(r.due) : NONE) },
  ];
  const { onShown, shown: shownRows } = useShown(rows, (r) => r.key), excel = (list: WorkingRow[]) => downloadXlsx(list.flatMap((r) => r.work.map((w) => ({ Order: r.mo, BoM: r.bom, Line: LINE_NAME[r.line], Type: r.type, Customer: r.customer, Station: w.stage, Machine: w.machine, Pieces: w.pieces, "Units finished": r.made, Required: r.required, Left: r.left, "Next station": r.next, "What holds it": r.holds, "Days late": r.daysLate ?? "", Due: r.due ?? "" }))), `Worked on ${d.day}`, "Working now");
  return (
    <Page>
      <QuietHead>Which orders are being worked on?</QuietHead>
      <Strip label="Orders" views={<OrdersTabs here="now" d={d} />} line={pickLine} shift={d.shift} filters={pickType} on={on} onClear={clear} excel={{ run: () => excel(shownRows()), off: !rows.length }} />
      <div className="new-today">
        {moved.bar}
        <Section title={rows.length ? `${formatFigure(rows.length)} ${rows.length === 1 ? "order" : "orders"} worked on${late ? `, ${formatFigure(late)} of them late` : ""}` : "No order was worked on"} note={`By the papers of ${when}. Pieces by machine or station`}>
          <DataTable onShown={onShown} label="Orders worked on" name="orders-now" zoom={false} pageSize={100} phone="cards" noun={{ one: "order", other: "orders" }} columns={columns} rows={rows} rowKey={(r) => r.key} rowTone={(r) => (r.daysLate === null ? undefined : "danger")}
            empty={<Empty title={d.days.includes(d.day) ? "No order matches" : "No paper of this day is recorded yet"} action={!d.days.includes(d.day) && d.newest !== d.day ? <Link href={`/orders?view=now&day=${d.newest}`}>See {formatDayShort(d.newest)}, the last recorded day</Link> : undefined}>{d.days.includes(d.day) ? "Another line or type has some." : "The orders show once its papers are in."}</Empty>} />
          {!type && off.length > 0 && <div className="now-off hd-muted"><span>On no one order that day:</span>{off.map(({ l, of }) => <span key={l}>{LINE_NAME[l]}: {of.map((o) => `${formatFigure(o.pieces)} pieces ${OFF_LABEL[o.why]}`).join(", ")}.</span>)}</div>}
        </Section>
      </div>
    </Page>
  );
}
