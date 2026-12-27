"use client";

import { CountFilter, DataTable, Empty, Link, Status, type Column, Button, PageBar } from "hadi-ui";
import { Download } from "lucide-react";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { Page } from "@/components/pages/Page";
import { downloadXlsx } from "@/components/downloadXlsx";
import { QuietHead } from "@/components/pages/QuietHead";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { handoverHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { FinishedOrders } from "@/lib/server/ordersNow";
import { CLOSING_LABEL, FINISHED_KINDS, FINISHED_LABEL, type FinishedRow } from "@/lib/tracking/ordersNow";
import { useLinePicks } from "./LinePicks";
import { OrdersTabs } from "./OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";

/** Orders › Finished (#1324): every order with all its units made, and which finished it is: made and still here, or handed
 *  to Area 2 by the MTR; a panel or a box has no MTR, so it is finished once made. */
export function FinishedPage({ feed, lines, d, closes }: { feed: FinishedOrders; lines: readonly ProductLine[]; d: PageDay; /** May open the handover. */ closes: boolean }) {
  const { shown, rows: all, on, clear, pickLine, pickType } = useLinePicks(feed.rows, lines), [kind, setKind] = useAddress("kind"), rows = all.filter((r) => !kind || r.kind === kind);
  const dayWords = (day: string | null) => (day === null ? <span className="hd-muted">Not known yet</span> : day === feed.first ? `${formatDayShort(day)} or before` : formatDayShort(day));
  const columns: Column<FinishedRow>[] = [
    { id: "mo", header: "BoM", value: (r) => orderWords(r.bom, r.mo), width: 205, pinned: true, cell: (r) => <OrderName bom={r.bom} mo={r.mo} href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)} line={r.line} /> },
    { id: "type", header: "Type", value: (r) => r.type, width: 130, cell: (r) => <span className="new-two"><span>{r.type}</span>{shown.length > 1 && r.line !== "TR" && <span className="hd-muted">{LINE_NAME[r.line]}</span>}</span> },
    { id: "units", header: "Units", value: (r) => r.units, kind: "number", width: 85, cell: (r) => <b>{formatFigure(r.units)}</b> },
    { id: "made", header: "All made on", value: (r) => r.madeOn, kind: "date", width: 145, cell: (r) => dayWords(r.madeOn) },
    { id: "kind", header: "Which finished", value: (r) => FINISHED_LABEL[r.kind], width: 215, cell: (r) => <Status tone={r.kind === "here" ? "warning" : "success"}>{r.kind === "here" ? `${formatFigure(r.here)} of ${formatFigure(r.units)} for Area 2 to take` : FINISHED_LABEL[r.kind]}</Status> },
    { id: "handed", header: "Handed over on", value: (r) => r.handedOn, kind: "date", width: 150, cell: (r) => (r.kind === "handed" ? dayWords(r.handedOn) : r.kind === "here" ? "–" : <span className="hd-muted">No MTR for it</span>) },
    { id: "closing", header: "Closing", value: (r) => CLOSING_LABEL[r.closing], width: 155, hidden: true, cell: (r) => (r.closing === "none" ? <span className="hd-muted">{CLOSING_LABEL.none}</span> : CLOSING_LABEL[r.closing]) },
    { id: "customer", header: "Customer", value: (r) => r.customer || null, width: 160, hidden: true },
    { id: "months", header: "Plan month", value: (r) => r.months.join(", ") || null, width: 140, hidden: true },
  ];
  const { onShown, shown: shownRows } = useShown(rows, (r) => r.key), excel = (list: FinishedRow[]) => downloadXlsx(list.map((r) => ({ Order: r.mo, BoM: r.bom, SOI: r.soi, Line: LINE_NAME[r.line], Type: r.type, Customer: r.customer, "Plan months": r.months.join(", "), Units: r.units, "All made on": r.madeOn ?? "", "Which finished": FINISHED_LABEL[r.kind], "Still here": r.here, "Handed over on": r.handedOn ?? "", Closing: CLOSING_LABEL[r.closing] })), `Finished orders ${d.day}`, "Finished");
  return (
    <Page>
      <QuietHead>Which orders are finished?</QuietHead>
      <Strip label="Orders" views={<OrdersTabs here="finished" d={d} />} line={pickLine} filters={pickType} on={on + (kind ? 1 : 0)} onClear={() => { clear(); setKind(""); }} excel={{ run: () => excel(shownRows()), off: !rows.length }} />
      <div className="new-today">
        <DataTable onShown={onShown} toolbar={<CountFilter label="Which finished" value={kind ? [kind] : []} onChange={(v) => setKind(v.find((x) => x !== kind) ?? "")} options={FINISHED_KINDS.map((k) => ({ value: k, label: k === "made" ? "Made, panels and boxes" : FINISHED_LABEL[k], count: all.filter((r) => r.kind === k).length }))} />}
          label="Finished orders" name="orders-finished" zoom={false} pageSize={50} phone="cards" noun={{ one: "order", other: "orders" }} columns={columns} rows={rows} rowKey={(r) => r.key} rowTone={(r) => (r.kind === "here" ? "warning" : undefined)}
          empty={<Empty title="No finished order here">{kind && all.length ? "Another choice has some." : "An order shows once its last unit is made."}</Empty>} />
        <p className="hd-muted new-foot">As of {formatDayShort(d.day)}{feed.mtrTo && shown.includes("TR") && `; handed over by the MTR to ${formatDayShort(feed.mtrTo < d.day ? feed.mtrTo : d.day)}`}.{closes && <> <Link href={dayHref(handoverHref("tolog"), d)}>Log what is finished</Link></>}</p>
      </div>
    </Page>
  );
}
