"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Printer } from "lucide-react";
import { Badge, Button, CountFilter, DataTable, Empty, Link, PageBar, SearchInput, Status, type Column } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { downloadXlsx } from "@/components/ExportButton";
import { LineSwitch } from "@/components/new/LineSwitch";
import { OrdersViews } from "@/components/new/OrdersViews";
import { ReasonForAll } from "@/components/new/ReasonForAll";
import { LINE_NAME } from "@/components/flow/LineLinks";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { READY_LABEL, STATION_LABEL, openingStation, searchRows, stationHow, type Station, type StationList as List, type StationRow } from "@/lib/domain/stationList";

const AT = "at", FIND = "find";
const NONE = "–";
const plural = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;

/** Orders, By station (ADR 0134): a station is pressed, and the table under it holds what is ready there, the latest order
 *  first. The station and the words searched for are in the address, so Back opens the list as it was left. */
export function StationList({ list, d, mtrTo, canNote }: { list: List; d: PageDay; /** The last MTR counted (transformers). */ mtrTo: string | null; canNote: boolean }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const asked = list.stations.find((s) => s.station === sp.get(AT)), station = asked?.station ?? openingStation(list);
  const [find, setFind] = useState(sp.get(FIND) ?? ""), [printing, setPrinting] = useState(false);
  const keep = (key: string, value: string) => {
    const q = new URLSearchParams(window.location.search);
    if (value) q.set(key, value); else q.delete(key);
    window.history.replaceState(null, "", `${path}${q.size ? `?${q}` : ""}`);
  };
  const rows = useMemo(() => searchRows(list.rows.filter((r) => r.station === station), find), [list, station, find]);
  const hrefOf = (r: StationRow) => dayHref(newHref(traceHref({ mo: r.mo, line: list.line })), d);
  // a long list draws only the rows in view: on paper every one of them stands
  useEffect(() => {
    if (!printing) return;
    const back = () => setPrinting(false), at = requestAnimationFrame(() => window.print());
    window.addEventListener("afterprint", back);
    return () => { cancelAnimationFrame(at); window.removeEventListener("afterprint", back); };
  }, [printing]);

  const columns = station ? columnsOf(station, hrefOf) : [];
  const count = list.stations.find((s) => s.station === station);
  return (
    <DataPage
      title="Orders by station"
      strip={<>
        <PageBar label="Orders: views, line and search"
          views={<OrdersViews d={d} line={list.line} />}
          filters={<><LineSwitch line={list.line} /><SearchInput label="Search in these orders" placeholder="Filter these orders" value={find} onChange={(v) => { setFind(v); keep(FIND, v.trim()); }} /></>}
          on={find.trim() ? 1 : 0}
          actions={<Button icon={<Printer size={16} aria-hidden />} disabled={!rows.length} onClick={() => setPrinting(true)}>Print this list</Button>} />
        <CountFilter label="Station" value={station ? [station] : []} onChange={(v) => { const next = v.find((x) => x !== station); if (next) keep(AT, next); }}
          options={list.stations.map((s) => ({ value: s.station, label: STATION_LABEL[s.station], count: s.ready }))} />
      </>}
      table={<div className="new-list">{!station ? <Empty title="No open order on this line">Its plan is finished, or none is in yet.</Empty> : (
        <DataTable key={`${list.line}|${station}`} fill={!printing} name={`orders-station-${station.toLowerCase()}`}
          label={`${STATION_LABEL[station]}, ${LINE_NAME[list.line]}`} noun={{ one: "line", other: "lines" }}
          columns={columns} rows={rows} rowKey={(r) => r.key} onOpen={(r) => router.push(hrefOf(r))}
          bulk={canNote ? (picked, clear) => <ReasonForAll day={d.day} rows={picked} done={clear} /> : undefined}
          onExport={(shown, cols) => void downloadXlsx(excelRows(shown, cols), `Orders ${list.line} ${STATION_LABEL[station]} ${d.day}`, STATION_LABEL[station])}
          empty={find.trim() ? <Empty title={`Nothing here matches "${find.trim()}"`} action={<Button onClick={() => { setFind(""); keep(FIND, ""); }}>Clear the search</Button>}>Only this station&apos;s list is searched. The box on top finds any order.</Empty> : <Empty title="Nothing waits here">The station before has finished nothing this one has not.</Empty>}
          note={<>{stationHow(station).counts} {count?.toMake ? `Fins still to make: ${formatFigure(count.toMake)}, not in the sum. ` : ""}The latest order first, then the nearest due day. Late as of {formatDayShort(d.day)}{mtrTo ? `, counted to the last MTR, ${formatDayShort(mtrTo)}` : ""}.</>} />
      )}</div>}
    />
  );
}

const sumReady = (rows: StationRow[]) => formatFigure(rows.reduce((n, r) => n + (r.toMake ? 0 : r.ready), 0));

function columnsOf(station: Station, hrefOf: (r: StationRow) => string): Column<StationRow>[] {
  const coming: Column<StationRow>[] = station === "Cut" ? [] : [
    { id: "coming", header: "Still before it", value: (r) => r.coming, kind: "number", width: 130, total: "sum", cell: (r) => (r.coming ? formatFigure(r.coming) : NONE) }];
  return [
    { id: "mo", header: "Order", value: (r) => r.mo, width: 190, pinned: true, cell: (r) => <Link href={hrefOf(r)}><b>{r.mo}</b></Link> },
    { id: "bom", header: "BoM", value: (r) => r.bom, width: 170 },
    { id: "part", header: "Component", value: (r) => r.part, width: 210, cell: (r) => <>{r.part}{r.hold ? <> <Badge>On hold</Badge></> : r.priority ? <> <Badge>Urgent</Badge></> : null}{r.ahead > 0 && <> <Status tone="warning">{formatFigure(r.ahead)} ahead of its papers</Status></>}</> },
    { id: "ready", header: READY_LABEL[station], value: (r) => r.ready, kind: "number", width: 130, total: sumReady, cell: (r) => (r.toMake ? <>{formatFigure(r.ready)} to make</> : <b>{formatFigure(r.ready)}</b>) },
    ...coming,
    { id: "due", header: "Due", value: (r) => r.due, kind: "date", width: 100, cell: (r) => (r.due ? formatDayShort(r.due) : NONE) },
    { id: "late", header: "Days late", value: (r) => r.late?.daysLate ?? null, width: 140, cell: (r) => (r.late ? <Status tone="danger">{plural(r.late.daysLate, "day")} late</Status> : NONE) },
    { id: "why", header: "Why late", value: (r) => (r.late ? r.late.reason ?? "No reason yet" : null), width: 190, cell: (r) => (!r.late ? NONE : r.late.reason ?? <span className="hd-muted" title={r.late.words || undefined}>No reason yet</span>) },
  ];
}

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
