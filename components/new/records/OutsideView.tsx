"use client";

import { CountFilter, DataTable, Empty, Button, Link, Notice, PageBar, Status, type Column } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { downloadXlsx } from "@/components/ExportButton";
import { useAddress } from "@/components/new/useAddress";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/components/flow/LineLinks";
import { lineParam } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { dayHref } from "@/lib/domain/pageDay";
import { inSheets, machineName } from "@/lib/tracking/machineDays";
import { recordedPieces, type LogEntry } from "@/lib/tracking/recordingLog";
import { OUTSIDE, OUTSIDE_LABEL, outsideOf } from "@/lib/tracking/rowPlaces";
import { PhotoPanel } from "./PhotoPanel";
import { RecordsLine, RecordsViews } from "./RecordsViews";
import type { RowsViewProps } from "./RowsView";
import { isExtra, useRecords } from "./useRecords";
import { RowKey } from "./useRowWork";

const NONE = "–";
/** What of a row stands outside the plan: the pieces beyond its orders, or the whole of an extra work row. */
const beyondOf = (e: LogEntry) => (isExtra(e) ? e.qty ?? 0 : e.went?.outside ?? 0);

/** Records, Outside the plan (#1287, R012, ADR 0090): what the floor made beyond its orders, again, or for no plan,
 *  beside what each machine made on the plan. */
export function OutsideView({ d, feed, counts, canFix, floor }: Omit<RowsViewProps, "view">) {
  const r = useRecords(feed, d), [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [kind, setKind] = useAddress("kind"), [paper, setPaper] = useAddress("paper"), photo = Number(paper) || null, [at, setAt] = useAddress("row");
  const live = r.rows.filter((e) => !e.voided && (!line || e.line === line)), all = live.filter((e) => outsideOf(e) !== null), rows = all.filter((e) => !kind || outsideOf(e) === kind);
  const machines = [...live.reduce((m, e) => {
    const k = machineName(e.machine) || "No machine written", x = m.get(k) ?? { on: 0, beyond: 0, other: 0 };
    if (isExtra(e)) x.other += e.qty ?? 0;
    else if (e.went) { x.beyond += e.went.outside; x.on += (recordedPieces(e) ?? e.qty ?? 0) - e.went.outside; }
    return m.set(k, x);
  }, new Map<string, { on: number; beyond: number; other: number }>())].filter(([, x]) => x.beyond + x.other > 0).sort((a, b) => b[1].beyond + b[1].other - a[1].beyond - a[1].other);
  const columns: Column<LogEntry>[] = [
    { id: "part", header: "What was made", value: (e) => componentName(e.part) || "No name", width: 210, pinned: true, cell: (e) => <span className="new-two"><b>{componentName(e.part) || "No name"}</b><RowKey id={e.id} /><span className="hd-muted">{e.bom || e.fg}</span></span> },
    { id: "qty", header: "Quantity", value: beyondOf, kind: "number", width: 105, cell: (e) => (isExtra(e) && inSheets(e) ? `${formatFigure(beyondOf(e))} sheets` : formatFigure(beyondOf(e))) },
    { id: "unit", header: "Unit", value: (e) => (isExtra(e) && inSheets(e) ? "Sheets" : "Pieces"), width: 80, hidden: true },
    { id: "kind", header: "Kind", value: (e) => OUTSIDE_LABEL[outsideOf(e)!], width: 135 },
    { id: "stage", header: "Stage", value: (e) => e.stage || null, width: 105, hidden: true },
    { id: "machine", header: "Machine", value: (e) => machineName(e.machine) || "Not written", width: 130, cell: (e) => <span className="new-two">{machineName(e.machine) ? <span>{machineName(e.machine)}</span> : <Status tone="warning">Not written</Status>}<span className="hd-muted">{e.stage}</span></span> },
    { id: "shift", header: "Shift", value: (e) => e.shift || null, width: 75, hidden: d.shift !== "full" },
    { id: "line", header: "Line", value: (e) => LINE_NAME[e.line], width: 105, hidden: photo !== null },
    { id: "order", header: "Order it is over", value: (e) => e.placedMo || e.mo || null, width: 165, cell: (e) => (e.placedMo || e.mo ? <Link href={dayHref(newHref(traceHref({ mo: e.placedMo || e.mo, line: e.line })), d)}>{e.placedMo || e.mo}</Link> : NONE) },
  ];
  const set = photo === null ? undefined : r.photos[photo], row = rows.find((e) => String(e.id) === at);
  return (
    <DataPage
      title="Outside the plan"
      strip={<>
        <PageBar label="Records: views and line" views={<RecordsViews here="outside" counts={{ ...counts, look: r.rows.filter(r.needsLook).length }} papers floor={floor} />} filters={<div className="new-picks"><RecordsLine line={line} onLine={setLine} /></div>} on={line ? 1 : 0} />
        <CountFilter label="Kind" value={kind ? [kind] : []} onChange={(v) => setKind(v.find((x) => x !== kind) ?? "")} options={OUTSIDE.map((k) => ({ value: k, label: OUTSIDE_LABEL[k], count: all.filter((e) => outsideOf(e) === k).length }))} />
        {r.error && <div className="new-says"><Notice tone="danger">{r.error}</Notice></div>}
      </>}
      table={<div className="new-look" data-end>
        <div className="new-list"><DataTable fill name="records-outside" label="Work outside the plan" noun={{ one: "row", other: "rows" }} columns={columns} rows={rows} rowKey={(e) => String(e.id)} openKey={at || null}
          onOpen={(e) => { setAt(String(e.id)); setPaper(e.recording === null ? "" : String(e.recording)); }}
          empty={<Empty title="Nothing outside the plan" action={kind || line ? <Button onClick={() => { setKind(""); setLine(""); }}>Clear the filters</Button> : undefined}>Every piece of {formatDayShort(feed.to)} is on an order.</Empty>}
          onExport={(shown) => void downloadXlsx(shown.map((e) => ({ "What was made": componentName(e.part), Quantity: beyondOf(e), Unit: isExtra(e) && inSheets(e) ? "Sheets" : "Pieces", Kind: OUTSIDE_LABEL[outsideOf(e)!], Stage: e.stage, Machine: e.machine, Shift: e.shift, Line: LINE_NAME[e.line], BoM: e.bom || e.fg, Order: e.placedMo || e.mo, Note: e.note })), `Outside the plan ${feed.from}`, "Outside the plan")}
          note="Scrap is written on no paper yet, so it is not here. Each quantity is in its own unit, so they are not added up." /></div>
        {machines.length > 0 && <aside className="new-groups new-by-machine" aria-label="By machine">
          <h2>By machine</h2>
          {machines.map(([m, x]) => { const whole = x.on + x.beyond + x.other, pct = (n: number) => `${(100 * n) / whole}%`; return (
            <div key={m}><b>{m}</b><span className="hd-muted">{[x.on && `${formatFigure(x.on)} on the plan`, x.beyond && `${formatFigure(x.beyond)} beyond it`, x.other && `${formatFigure(x.other)} other work`].filter(Boolean).join(", ")}</span>
              <i aria-hidden><b style={{ inlineSize: pct(x.on) }} data-on /><b style={{ inlineSize: pct(x.beyond) }} data-beyond /><b style={{ inlineSize: pct(x.other) }} data-other /></i></div>
          ); })}
        </aside>}
      </div>}
      panel={set && photo !== null ? <PhotoPanel id={photo} set={set} band={row?.recording === photo ? row.place ?? null : null} order={r.order} reviewed={r.reviewed} canFix={canFix} onMark={r.mark} more={feed.tabs.byPaper[photo]} onOpen={(id) => { setAt(""); setPaper(String(id)); }} onClose={() => setPaper("")} /> : undefined}
    />
  );
}
