"use client";

import { LINE_NAME } from "@/lib/domain/lines";
import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Sums, Badge, Button, CountFilter, DataTable, Empty, Link, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { NamedPart } from "@/components/pages/PartSign";
import { LineSwitch } from "@/components/pages/LineSwitch";
import { ReasonForAll } from "@/components/pages/ReasonForAll";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { DrawnFirst, useDrawn } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { useLookList } from "@/components/pages/panel/lookStore";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { READY_LABEL, STATION_LABEL, openingStation, searchRows, stationHow, type Station, type StationList as List, type StationRow } from "@/lib/domain/stationList";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersInside, OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { useBoms } from "@/components/pages/strip/Choices";

const AskForm = dynamic(() => import("@/components/pages/orders/AskForm").then((m) => m.AskForm), { ssr: false });

const NONE = "–";
const plural = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;

/** Orders, By station (ADR 0134): a station is pressed, and the table under it holds what is ready there, the latest order
 *  first. The station and the words searched for are in the address, so Back opens the list as it was left. */
export function StationList({ list, d, mtrTo, canNote, canAsk }: { list: List; d: PageDay; /** The last MTR counted (transformers). */ mtrTo: string | null; canNote: boolean; canAsk: boolean }) {
  const [at, setAt] = useAddress("at"), [find, setFind] = useAddress("find"), { printing, print } = usePrinting(), [ask, setAsk] = useState<StationRow | null>(null);
  const station = list.stations.find((s) => s.station === at)?.station ?? openingStation(list);
  const here = useMemo(() => list.rows.filter((r) => r.station === station), [list, station]), bom = useBoms(list.rows), kept = useDrawn("orders.stations"), bomKey = bom.boms.join(",");
  const rows = useMemo(() => searchRows(here.filter(bom.holds), find), [here, bomKey, find]); // eslint-disable-line react-hooks/exhaustive-deps -- `bomKey` is `bom`, a new list at each drawing
  const hrefOf = useCallback((r: StationRow) => dayHref(traceHref({ mo: r.mo, line: list.line }), d), [list.line, d]);
  const every = useMemo(() => searchRows(list.rows.filter((r) => r.ready > 0), find), [list, find]);
  // the station asked for stands first; the fins still to make stand after what is ready, outside its sum, as in the table
  const lanes: Lane[] = [...list.stations].sort((a, b) => Number(b.station === at) - Number(a.station === at)).map((s) => { const all = every.filter((r) => r.station === s.station && bom.holds(r)), ready = all.filter((r) => !r.toMake), fins = all.filter((r) => r.toMake); return { key: s.station, title: READY_LABEL[s.station], n: sum(ready), says: [ready.length > 0 && plural(new Set(ready.map((r) => r.mo)).size, "order"), fins.length > 0 && `${plural(sum(fins), "fin")} still to make`].filter(Boolean).join(", and "), cards: [...ready, ...fins].map((r) => ({
    key: r.key, bom: r.bom, mo: r.mo, line: list.line, href: hrefOf(r), n: r.ready, word: r.toMake ? "fins to make" : r.part, tone: r.late ? "bad" as const : "rest" as const, says: r.late ? `${plural(r.late.daysLate, "day")} late` : r.due ? `Due ${formatDayShort(r.due)}` : undefined })) }; });
  const drawn = every.filter(bom.holds);
  useLookList(useMemo(() => rows.map(hrefOf), [rows, hrefOf]));
  const columns = station ? columnsOf(station, hrefOf, canAsk && !printing ? setAsk : null) : [];
  const { onShown, shown } = useShown(rows, (r) => r.key), count = list.stations.find((s) => s.station === station);
  return <>
    {ask && <AskForm key={ask.key} line={list.line} mo={ask.mo} bom={ask.bom} month={ask.month} at={{ part: ask.partKey, station: ask.station }} onClose={() => setAsk(null)} />}
    <DataPage
      title="Orders by station"
      strip={<Strip label="Orders" views={<OrdersTabs here="station" d={d} />} sub={<OrdersInside here="station" d={d} />} line={<LineSwitch line={list.line} />} filters={bom.pick} on={(find.trim() ? 1 : 0) + (bom.boms.length ? 1 : 0)} onClear={() => { setFind(""); bom.clear(); }}
        find={{ label: "Search in these orders", placeholder: "BoM or order", value: find, onChange: setFind }}
        print={{ run: print, off: !rows.length }} excel={{ run: () => station && (kept[0] === "drawing" ? downloadXlsx(everyRows(drawn, orderFirst(columnsOf("Welding", hrefOf, null))), `Orders ${list.line} by station ${d.day}`, "By station") : downloadXlsx(excelRows(shown(), orderFirst(columns)), `Orders ${list.line} ${STATION_LABEL[station]} ${d.day}`, STATION_LABEL[station])), off: kept[0] === "drawing" ? !drawn.length : !rows.length }} />}
      table={<DrawnFirst name="orders.stations" kept={kept} plain={printing} question={`What can each station of the ${LINE_NAME[list.line].toLowerCase().replace(/^lv/, "LV")} take now?`} drawing={lanes.some((l) => l.cards.length) ? <Lanes label="Ready at each station" lanes={lanes} /> : <Empty title="Nothing is ready at a station">Clear the filters, or look at another line.</Empty>} table={<div className="new-list">{!station ? <Empty title="No open order on this line">Its plan is finished, or none is in yet.</Empty> : (
        <DataTable key={`${list.line}|${station}`} fill={!printing} full phone="cards" name={`orders-station-${station.toLowerCase()}`}
          label={`${STATION_LABEL[station]}, ${LINE_NAME[list.line]}`} noun={{ one: "line", other: "lines" }}
          toolbar={<CountFilter label="Station" value={[station]} onChange={(v) => { const next = v.find((x) => x !== station); if (next) setAt(next); }}
            options={list.stations.map((s) => ({ value: s.station, label: s.late ? `${STATION_LABEL[s.station]} (${formatFigure(s.late)} late)` : STATION_LABEL[s.station], count: s.ready }))} />}
          onShown={onShown} columns={columns} rows={rows} rowKey={(r) => r.key}
          bulk={canNote ? (picked, clear) => <><Sums items={[{ label: "Ready", amounts: picked.filter((r) => !r.toMake).map((r) => ({ value: r.ready, unit: "components" })) }]} /><ReasonForAll day={d.day} rows={picked} done={clear} /></> : undefined}
          empty={find.trim() ? <Empty title={`Nothing here matches "${find.trim()}"`} action={<Button onClick={() => setFind("")}>Clear the search</Button>}>Only this station&apos;s list is searched. The box on top finds any order.</Empty> : bom.boms.length ? <Empty title="Nothing of the BoM picked waits here" action={<Button onClick={bom.clear}>Clear the BoM</Button>}>Another station may have some.</Empty> : <Empty title="Nothing waits here">The station before has finished nothing this one has not.</Empty>}
          note={<>{stationHow(station).counts} {count?.toMake ? `Fins still to make: ${formatFigure(count.toMake)}, not in the sum. ` : ""}The latest order first, then the nearest due day. Late as of {formatDayShort(d.day)}{mtrTo ? `, counted to the last MTR, ${formatDayShort(mtrTo)}` : ""}.</>} />
      )}</div>} />}
    />
  </>;
}

const sum = (rows: readonly StationRow[]) => rows.reduce((n, r) => n + r.ready, 0);
const sumReady = (rows: StationRow[]) => formatFigure(rows.reduce((n, r) => n + (r.toMake ? 0 : r.ready), 0));

function columnsOf(station: Station, hrefOf: (r: StationRow) => string, onAsk: ((r: StationRow) => void) | null): Column<StationRow>[] {
  const coming: Column<StationRow>[] = station === "Cut" ? [] : [
    { id: "coming", header: "Still before it", value: (r) => r.coming, kind: "number", width: 100, total: "sum", cell: (r) => (r.coming ? formatFigure(r.coming) : NONE) }];
  return [
    { id: "bom", header: "BoM", value: (r) => r.bom, width: 150, pinned: true, cell: (r) => <Link href={hrefOf(r)}><b className="order-bom">{r.bom || r.mo}</b></Link> },
    { id: "mo", header: "Order", value: (r) => r.mo, width: 160, cell: (r) => <span className="hd-muted">{r.mo}</span> },
    { id: "part", header: "Component", value: (r) => r.part, width: 175, cell: (r) => <NamedPart part={r.part}><span>{r.part}{r.hold ? <> <Status tone="unknown">On hold</Status></> : r.priority ? <> <Badge>Urgent</Badge></> : null}{r.ahead > 0 && <> <Status tone="warning">{formatFigure(r.ahead)} ahead of its papers</Status></>}</span></NamedPart> },
    { id: "ready", header: READY_LABEL[station], value: (r) => r.ready, kind: "number", width: 100, total: sumReady, cell: (r) => (r.toMake ? <>{formatFigure(r.ready)} to make</> : <b>{formatFigure(r.ready)}</b>) },
    ...coming,
    { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 75, cell: (r) => (r.due ? formatDayShort(r.due) : NONE) },
    { id: "late", header: "Days late", value: (r) => r.late?.daysLate ?? null, width: 112, cell: (r) => (r.late ? <Status tone="danger">{plural(r.late.daysLate, "day")} late</Status> : NONE) },
    { id: "why", header: "Why late", value: (r) => (r.late ? r.late.reason ?? "No reason yet" : null), width: 130, cell: (r) => (!r.late ? NONE : r.late.reason ?? <span className="hd-muted" title={r.late.words || undefined}>No reason yet</span>) },
    ...(onAsk ? [{ id: "ask", header: "Ask", sortable: false, filterable: false, value: () => null, width: 108, cell: (r: StationRow) => <Button variant="quiet" aria-label={`Ask for the ${r.part.toLowerCase()} of ${r.bom}, ${r.mo}`} onClick={() => onAsk(r)}>Ask for it</Button> } satisfies Column<StationRow>] : []),
  ];
}

/** The file keeps the order number as its first column. */
const orderFirst = (cols: Column<StationRow>[]) => [...cols].sort((a, b) => Number(b.id === "mo") - Number(a.id === "mo"));

/** The rows on screen for Excel, with their Total. The fins still to make are no part of the ready sum: their figure
 *  stands beside their name. */
function excelRows(rows: StationRow[], all: Column<StationRow>[]): Record<string, string | number>[] {
  const columns = all.filter((c) => c.id !== "ask");
  const of = (r: StationRow, c: Column<StationRow>) => (r.toMake && c.id === "ready" ? "" : r.toMake && c.id === "part" ? `${r.part}, ${r.ready} still to make` : c.value(r) ?? "");
  const sum = (c: Column<StationRow>) => rows.reduce((n, r) => n + (Number(of(r, c)) || 0), 0);
  return [
    ...rows.map((r) => Object.fromEntries(columns.map((c) => [c.header, of(r, c)]))),
    Object.fromEntries(columns.map((c, i) => [c.header, i === 0 ? "Total" : c.total ? sum(c) : ""])),
  ];
}

/** Every station's rows, as the drawing shows them, each with its station. */
const everyRows = (rows: StationRow[], columns: Column<StationRow>[]) => rows.map((r) => ({ Station: STATION_LABEL[r.station], ...Object.fromEntries(columns.filter((c) => c.id !== "ask").map((c) => [c.id === "ready" ? "Ready" : c.header, r.toMake && c.id === "ready" ? "" : r.toMake && c.id === "part" ? `${r.part}, ${r.ready} still to make` : c.value(r) ?? ""])) }));
