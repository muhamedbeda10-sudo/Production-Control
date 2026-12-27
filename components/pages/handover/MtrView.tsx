"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Chart, CountFilter, DataTable, DateRange, Empty, Link, SidePanel, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDateTime, formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { MtrRunView } from "@/lib/server/tracking";
import { mtrStatusWord } from "@/lib/tracking/mtrReconcile";
import { mtrCounted, mtrLive, mtrRunFrom, type MtrEntry } from "@/lib/tracking/mtrView";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { RowMark } from "../RowMark";

const NONE = "–";
const runWords = (r: MtrRunView): { tone: "success" | "neutral" | "danger"; text: string } => r.result === "ok" ? { tone: "success", text: "Taken" } : r.result === "unchanged" ? { tone: "neutral", text: "No change" } : { tone: "danger", text: r.result.startsWith("rejected:") ? `Refused: ${r.result.slice(9)}` : "Failed" };

/** Handover, MTR rows: the MTR sheet's own rows as they were read, and the readings. */
export function MtrView({ rows, runs, readAt, from, to, d, counts, mtr }: ViewProps & { rows: MtrEntry[]; runs: MtrRunView[]; readAt: string | null; from: string; to: string; d: PageDay }) {
  const go = useGo(), ranged = useSearchParams().has("from"), [q, setQ] = useAddress("q"), [only, setOnly] = useAddress("only"), [reads, setReads] = useState(false), needle = q.trim().toLowerCase(), { printing } = usePrinting();
  const found = rows.filter((r) => !needle || [r.soi, r.msn, r.product, r.code, r.mtrNo, r.mo, r.status].some((x) => x.toLowerCase().includes(needle)));
  const shown = found.filter((r) => (only === "gone" ? r.gone : only === "voided" ? r.voided !== null : true)), gone = found.filter((r) => r.gone).length, voided = found.filter((r) => r.voided !== null).length;
  const columns: Column<MtrEntry>[] = [
    { id: "day", header: "Day", value: (r) => r.day || r.dateText || null, width: 110, pinned: true, cell: (r) => (r.day ? formatDayShort(r.day) : <Status tone="warning">{r.dateText || "No date"}</Status>) },
    { id: "msn", header: "MSN", value: (r) => r.msn || null, width: 140, cell: (r) => (r.msn ? <b className="order-bom">{r.msn}</b> : NONE) },
    { id: "mo", header: "Order", value: (r) => r.mo || null, width: 165, cell: (r) => (r.mo ? <Link href={dayHref(traceHref({ mo: r.mo }), d)}>{r.mo}</Link> : NONE) },
    { id: "product", header: "Component", value: (r) => r.product || null, width: 175, cell: (r) => <span className="new-answers">{r.product || NONE}{r.gone && <Status tone="warning">Gone from the sheet</Status>}{r.voided !== null && <Status tone="unknown">Voided: {r.voided}</Status>}{!mtrLive(r) && <RowMark is="voided" />}</span> },
    { id: "qty", header: "Pieces", value: (r) => r.qty, kind: "number", width: 95, total: (rs) => formatFigure(mtrCounted(rs)), cell: (r) => (r.qty === null ? NONE : <b>{formatFigure(r.qty)}</b>) },
    { id: "status", header: "State", value: (r) => (r.status ? mtrStatusWord(r.status) : null), width: 145 },
    { id: "soi", header: "SOI", value: (r) => r.soi || null, width: 120 },
    { id: "code", header: "Code", value: (r) => r.code || null, width: 150 },
    { id: "mtrNo", header: "MTR", value: (r) => r.mtrNo || null, width: 140 },
  ];
  const { onShown, shown: inView } = useShown(shown, (r) => String(r.id)), excel = (list: MtrEntry[]) => downloadXlsx(list.map((r) => ({ Day: r.day ? formatDate(r.day) : r.dateText, SOI: r.soi, MSN: r.msn, Component: r.product, Code: r.code, "MTR #": r.mtrNo, Pieces: r.qty ?? "", State: r.status, Order: r.mo, Counted: mtrLive(r) ? "Yes" : r.gone ? "No: gone from the sheet" : "No: voided" })), `MTR rows ${from} to ${to}`, "MTR");
  const last = runs[0], words = last && runWords(last), count = (n: number | null) => (n === null ? NONE : formatFigure(n));
  const live = shown.filter((r) => mtrLive(r) && r.day), days = [...new Set(live.map((r) => r.day))].sort(), big = [...Map.groupBy(live, (r) => r.product || "No name")].map(([name, rs]) => ({ name, rs, n: mtrCounted(rs) })).sort((a, b) => b.n - a.n), top = big.slice(0, 5), rest = big.slice(5).flatMap((b) => b.rs);
  const byDay = (rs: MtrEntry[]) => days.map((day) => mtrCounted(rs.filter((r) => r.day === day)));
  const series = [...top.map((b) => ({ name: b.name, values: byDay(b.rs) })), ...(rest.length ? [{ name: "Others", values: byDay(rest) }] : [])];
  return (
    <DataPage
      title="The MTR's own rows"
      strip={<>
        <Strip label="Handover" views={<OrdersTabs here="handover" d={d} />} sub={<HandoverViews here="mtr" counts={counts} mtr={mtr} />}
          filters={<DateRange label="From and to" value={{ from, to }} onChange={(p) => go(p ? { from: p.from, to: p.to } : { from: "", to: "" })} />}
          find={{ label: "Search in these rows", placeholder: "Filter these rows", value: q, onChange: setQ }} on={(needle ? 1 : 0) + (only ? 1 : 0) + (ranged ? 1 : 0)} drops={["from", "to"]} onClear={() => { setQ(""); setOnly(""); }}
          actions={<Button aria-pressed={reads} onClick={() => setReads(!reads)}>{last && words!.tone === "danger" ? <Status tone="danger">Last reading failed, {formatDateTime(last.at)}</Status> : readAt ? `Rows as of ${formatDateTime(readAt)}` : last ? `Read ${formatDateTime(last.at)}` : rows.length ? "Its readings" : "Not read yet"}</Button>}
          excel={{ run: () => excel(inView()), off: !shown.length }} />
      </>}
      table={<DrawnFirst name="handover.mtr" plain={printing || !days.length} question="What went to Area 2, day by day?" drawing={<div className="drawn-chart"><Chart kind="stacked" height={420} unit="pieces" title={`${formatFigure(mtrCounted(shown))} pieces from ${formatDayShort(from)} to ${formatDayShort(to)}`} labels={days.map((x) => formatDayShort(x))} series={series} /></div>} table={<div className="new-list"><DataTable onShown={onShown} toolbar={gone + voided > 0 && <CountFilter label="Rows kept and not counted" value={only ? [only] : []} onChange={(v) => setOnly(v.find((x) => x !== only) ?? "")} options={[...(gone ? [{ value: "gone", label: "Gone from the sheet", count: gone }] : []), ...(voided ? [{ value: "voided", label: "Voided", count: voided }] : [])]} />}
        fill={!printing} full phone="cards" name="handover-mtr" label="The MTR's own rows" noun={{ one: "row", other: "rows" }} columns={columns} rows={shown} rowKey={(r) => String(r.id)}
        empty={rows.length ? <Empty title="No row matches" action={<Button onClick={() => { setQ(""); setOnly(""); }}>Clear the filters</Button>} /> : <Empty title={`No MTR row from ${formatDayShort(from)} to ${formatDayShort(to)}`} action={<Button onClick={() => go({ from: "", to: "" })}>See the last 30 days</Button>} />}
        note="The sum leaves out the rows gone from the sheet and the voided ones. The transformers only: a panel or a meter box has no MTR." /></div>} />}
      panel={reads ? (
        <SidePanel panelKey="reads" title="Readings of the MTR sheet" sub={readAt ? `Its rows are as of ${formatDateTime(readAt)}` : "None was taken yet"} onClose={() => setReads(false)}>
          <DataTable label="Readings of the MTR sheet" zoom={false} rows={runs} rowKey={(r) => String(r.id)} columns={[
            { id: "at", header: "When", value: (r) => r.at, width: 150, cell: (r) => <span className="new-two"><span>{formatDateTime(r.at)}</span><span className="hd-muted">{mtrRunFrom(r)}</span></span> },
            { id: "result", header: "Result", value: (r) => runWords(r).text, width: 170, cell: (r) => { const w = runWords(r); return <span className="new-two"><Status tone={w.tone}>{w.text}</Status>{r.message && <span className="hd-muted">{r.message}</span>}</span>; } },
            { id: "read", header: "Read", value: (r) => r.read, kind: "number", width: 75, cell: (r) => count(r.read) },
            { id: "added", header: "Added", value: (r) => r.added, kind: "number", width: 80, cell: (r) => count(r.added) },
            { id: "changed", header: "Changed", value: (r) => r.changed, kind: "number", width: 90, cell: (r) => count(r.changed) },
            { id: "gone", header: "Gone", value: (r) => r.gone, kind: "number", width: 75, cell: (r) => count(r.gone) },
            { id: "bad", header: "Bad quantity", value: (r) => r.badQty, kind: "number", width: 110, cell: (r) => count(r.badQty) },
            { id: "noDate", header: "No date", value: (r) => r.datesSkipped, kind: "number", width: 85, cell: (r) => count(r.datesSkipped) },
          ]} empty={<Empty title="The sheet was not read yet" />} />
          {words && last.result !== "ok" && last.result !== "unchanged" && <p className="hd-muted">The last reading was not taken: the rows here are the ones before it.</p>}
        </SidePanel>
      ) : undefined}
    />
  );
}
