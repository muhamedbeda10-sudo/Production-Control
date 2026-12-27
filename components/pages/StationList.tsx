"use client";

import { LINE_NAME } from "@/lib/domain/lines";
import { useCallback, useMemo } from "react";
import { Printer } from "lucide-react";
import { Sums, Badge, Button, CountFilter, DataTable, Empty, Link, PageBar, SearchInput, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { NamedPart } from "@/components/pages/PartSign";
import { LineSwitch } from "@/components/pages/LineSwitch";
import { OrdersViews } from "@/components/pages/OrdersViews";
import { ReasonForAll } from "@/components/pages/ReasonForAll";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { useLookList } from "@/components/pages/panel/lookStore";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { READY_LABEL, STATION_LABEL, openingStation, searchRows, stationHow, type Station, type StationList as List, type StationRow } from "@/lib/domain/stationList";

const NONE = "–";
const plural = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;

/** Orders, By station (ADR 0134): a station is pressed, and the table under it holds what is ready there, the latest order
 *  first. The station and the words searched for are in the address, so Back opens the list as it was left. */
export function StationList({ list, d, mtrTo, canNote }: { list: List; d: PageDay; /** The last MTR counted (transformers). */ mtrTo: string | null; canNote: boolean }) {
  const [at, setAt] = useAddress("at"), [find, setFind] = useAddress("find"), { printing, print } = usePrinting();
  const station = list.stations.find((s) => s.station === at)?.station ?? openingStation(list);
  const rows = useMemo(() => searchRows(list.rows.filter((r) => r.station === station), find), [list, station, find]);
  const hrefOf = useCallback((r: StationRow) => dayHref(traceHref({ mo: r.mo, line: list.line }), d), [list.line, d]);
  useLookList(useMemo(() => rows.map(hrefOf), [rows, hrefOf]));
  const columns = station ? columnsOf(station, hrefOf) : [];
  const count = list.stations.find((s) => s.station === station);
  return (
    <DataPage
      title="Orders by station"
      strip={<>
        <PageBar label="Orders: views, line and search"
          views={<OrdersViews here="station" d={d} line={list.line} />}
          filters={<><LineSwitch line={list.line} /><SearchInput label="Search in these orders" placeholder="Filter these orders" value={find} onChange={setFind} /></>}
          on={find.trim() ? 1 : 0}
          actions={<Button className="new-wide-only" icon={<Printer size={16} aria-hidden />} disabled={!rows.length} onClick={print}>Print this list</Button>} />
        <CountFilter label="Station" value={station ? [station] : []} onChange={(v) => { const next = v.find((x) => x !== station); if (next) setAt(next); }}
          options={list.stations.map((s) => ({ value: s.station, label: s.late ? `${STATION_LABEL[s.station]} (${formatFigure(s.late)} late)` : STATION_LABEL[s.station], count: s.ready }))} />
      </>}
      table={<div className="new-list">{!station ? <Empty title="No open order on this line">Its plan is finished, or none is in yet.</Empty> : (
        <DataTable key={`${list.line}|${station}`} fill={!printing} full phone="cards" name={`orders-station-${station.toLowerCase()}`}
          label={`${STATION_LABEL[station]}, ${LINE_NAME[list.line]}`} noun={{ one: "line", other: "lines" }}
          columns={columns} rows={rows} rowKey={(r) => r.key}
          bulk={canNote ? (picked, clear) => <><Sums items={[{ label: "Ready", amounts: picked.filter((r) => !r.toMake).map((r) => ({ value: r.ready, unit: "components" })) }]} /><ReasonForAll day={d.day} rows={picked} done={clear} /></> : undefined}
          onExport={(shown, cols) => void downloadXlsx(excelRows(shown, orderFirst(cols)), `Orders ${list.line} ${STATION_LABEL[station]} ${d.day}`, STATION_LABEL[station])}
          empty={find.trim() ? <Empty title={`Nothing here matches "${find.trim()}"`} action={<Button onClick={() => setFind("")}>Clear the search</Button>}>Only this station&apos;s list is searched. The box on top finds any order.</Empty> : <Empty title="Nothing waits here">The station before has finished nothing this one has not.</Empty>}
          note={<>{stationHow(station).counts} {count?.toMake ? `Fins still to make: ${formatFigure(count.toMake)}, not in the sum. ` : ""}The latest order first, then the nearest due day. Late as of {formatDayShort(d.day)}{mtrTo ? `, counted to the last MTR, ${formatDayShort(mtrTo)}` : ""}.</>} />
      )}</div>}
    />
  );
}

const sumReady = (rows: StationRow[]) => formatFigure(rows.reduce((n, r) => n + (r.toMake ? 0 : r.ready), 0));

function columnsOf(station: Station, hrefOf: (r: StationRow) => string): Column<StationRow>[] {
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
  ];
}

/** The file keeps the order number as its first column. */
const orderFirst = (cols: Column<StationRow>[]) => [...cols].sort((a, b) => Number(b.id === "mo") - Number(a.id === "mo"));

/** The rows on screen for Excel, with their Total. The fins still to make are no part of the ready sum: their figure
 *  stands beside their name. */
function excelRows(rows: StationRow[], columns: Column<StationRow>[]): Record<string, string | number>[] {
  const of = (r: StationRow, c: Column<StationRow>) => (r.toMake && c.id === "ready" ? "" : r.toMake && c.id === "part" ? `${r.part}, ${r.ready} still to make` : c.value(r) ?? "");
  const sum = (c: Column<StationRow>) => rows.reduce((n, r) => n + (Number(of(r, c)) || 0), 0);
  return [
    ...rows.map((r) => Object.fromEntries(columns.map((c) => [c.header, of(r, c)]))),
    Object.fromEntries(columns.map((c, i) => [c.header, i === 0 ? "Total" : c.total ? sum(c) : ""])),
  ];
}
