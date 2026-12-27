"use client";

import { Badge, Button, DataTable, Empty, Link, type Column } from "hadi-ui";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { PartSign, workDrawing } from "@/components/pages/PartSign";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { planStageOf } from "@/lib/domain/rules/routing";
import { recordsHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { WorkingOn } from "@/lib/server/ordersNow";
import { OFF_LABEL, type WorkBy, type WorkingRow } from "@/lib/tracking/ordersNow";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { LateBar, LeftBar } from "./Bars";
import { useLinePicks } from "./LinePicks";
import { useMoved } from "./useMoved";
import { useCanSee } from "@/components/TabAccess";
import { OrdersTabs } from "./OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";

const NONE = "–";
const STATIONS = ["Cutting", "Bending", "Welding", "Shot Blasting", "Painting", "Other"] as const;
const laneOf = (stage: string): (typeof STATIONS)[number] => { const s = String(planStageOf(stage)); return STATIONS.find((x) => x === s) ?? (/weld|stud|grind/i.test(s) ? "Welding" : "Other"); };
const by = (w: WorkBy) => (w.machine ? `${w.machine}, ${w.stage.toLowerCase()}` : w.stage);

/** Orders › Working now (#1324): the orders the day's papers worked on, by whom, how much, what is left, where each goes next. */
export function WorkingPage({ feed, lines, d }: { feed: WorkingOn; lines: readonly ProductLine[]; d: PageDay }) {
  const { shown, type, rows: listed, on, clear, pickLine, pickType } = useLinePicks(feed.rows, lines), moved = useMoved(listed, d), rows = moved.rows, late = rows.filter((r) => r.daysLate !== null).length, when = `${formatDayShort(d.day)}${d.shift === "full" ? "" : `, ${d.shift} shift`}`;
  const reads = useCanSee();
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
  const said = <span className="now-says"><b>{rows.length ? `${formatFigure(rows.length)} ${rows.length === 1 ? "order" : "orders"} worked on${late ? `, ${formatFigure(late)} of them late` : ""}` : on ? "No order matches the filters" : "No order was worked on"}</b> <span className="hd-muted">{`By the papers of ${when}. Pieces by machine or station`}</span></span>;
  const none = <Empty title={d.days.includes(d.day) ? "No order matches" : "No paper of this day is recorded yet"} action={!d.days.includes(d.day) && d.newest !== d.day ? <Link href={`/orders?view=now&day=${d.newest}`}>See {formatDayShort(d.newest)}, the last recorded day</Link> : on ? <Button onClick={clear}>Clear the filters</Button> : undefined}>{d.days.includes(d.day) ? "Another line, BoM or type may have some." : "The orders show once its papers are in."}</Empty>;
  const offNote = !type && off.length > 0 && <span className="now-off"><span>On no one order that day:</span>{off.map(({ l, of }) => <span key={l}>{LINE_NAME[l]}: {of.map((o) => `${formatFigure(o.pieces)} pieces ${OFF_LABEL[o.why]}`).join(", ")}.</span>)}</span>;
  // drawn by the station that worked on it: an order worked on at two stations stands in both
  const lanes: Lane[] = STATIONS.map((s) => {
    const at = rows.flatMap((r) => { const work = r.work.filter((w) => laneOf(w.stage) === s); return work.length ? [{ r, work, pieces: work.reduce((n, w) => n + w.pieces, 0) }] : []; }).sort((a, b) => b.pieces - a.pieces);
    return { key: s, title: s, href: s === "Other" || !reads("/records") ? undefined : recordsHref({ day: d.day, shift: d.shift === "full" ? "" : d.shift, stage: [...new Set(at.flatMap((x) => x.work.map((w) => w.stage)))].join(","), ...(shown.length === 1 ? { lineOf: shown[0] } : {}) }), sign: s === "Cutting" ? "laser" : s === "Other" ? null : workDrawing("", "", s), cards: at.map(({ r, work, pieces }) => ({ key: r.key, bom: r.bom, mo: r.mo, line: r.line, href: dayHref(traceHref({ mo: r.mo, line: r.line }), d), n: pieces, word: "pieces", part: r.required ? 1 - r.left / r.required : undefined, tone: r.daysLate !== null ? "bad" as const : "ok" as const,
      says: [r.required > 0 && `${formatFigure(r.required - r.left)} of ${formatFigure(r.required)} finished`, r.daysLate !== null && `${formatFigure(r.daysLate)} ${r.daysLate === 1 ? "day" : "days"} late`, [...new Set(work.map((w) => w.machine).filter(Boolean))].join(", ")].filter(Boolean).join(", ") || undefined })) };
  });
  return (
    <DataPage title="Orders worked on" strip={<><Strip label="Orders" views={<OrdersTabs here="now" d={d} />} line={pickLine} shift={d.shift} filters={pickType} on={on} onClear={clear} excel={{ run: () => excel(shownRows()), off: !rows.length }} />{moved.bar && <div className="new-says">{moved.bar}</div>}</>}
      table={<DrawnFirst name="orders.now" question={`Which orders were worked on, ${when}?`} drawing={<><div className="drawn-pick">{said}</div>{rows.length ? <Lanes label="Orders worked on, by station" lanes={lanes} /> : none}{offNote && <p className="lanes-foot">{offNote}</p>}</>} table={<div className="new-list">
          <DataTable fill full toolbar={said} onShown={onShown} label="Orders worked on" name="orders-now" phone="cards" noun={{ one: "order", other: "orders" }} columns={columns} rows={rows} rowKey={(r) => r.key} rowTone={(r) => (r.daysLate === null ? undefined : "danger")}
            empty={none}
            note={offNote} />
      </div>} />} />
  );
}
