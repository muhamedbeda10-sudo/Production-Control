"use client";

import { Button, CountFilter, DataTable, Empty, PageBar, SearchInput, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { useRouter } from "next/navigation";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { PageDay } from "@/lib/domain/pageDay";
import { USUAL, type MachineRow } from "@/lib/tracking/machineDays";
import { RecordsViews, useViewHref, type TabCounts } from "./RecordsViews";

const NONE = "–";
/** A figure here is a whole day of every line: its rows are opened so. */
const WHOLE = { from: "", to: "", shift: "", lineOf: "", paper: "" };
const FAR = { under: "Under half its usual", over: "Over double its usual" } as const;
const hours = (h: number) => `${formatFigure(Math.round(h * 10) / 10)} h`;
const otherOf = (m: MachineRow) => [m.other.pieces && `${formatFigure(m.other.pieces)} pieces`, m.other.sheets && `${formatFigure(m.other.sheets)} sheets`].filter(Boolean).join(", ");

/** Records, Machines (#1287, R017): each machine's last days against its own usual day, the other work beside them and
 *  the hours it stood: which made much or little, at a glance. */
export function MachinesView({ d, rows: all, counts, floor }: { d: PageDay; rows: MachineRow[]; counts: TabCounts; floor: boolean }) {
  const [at, setAt] = useAddress("machines"), [centre, setCentre] = useAddress("centre"), [q, setQ] = useAddress("q"), href = useViewHref(), router = useRouter();
  const far = all.filter((m) => m.days.at(-1)?.far), stood = all.filter((m) => m.stopped > 0), needle = q.trim().toLowerCase();
  const rows = (at === "far" ? far : at === "stopped" ? stood : all).filter((m) => (!centre || m.centre === centre) && (!needle || m.machine.toLowerCase().includes(needle)));
  const days = all[0]?.days.map((x) => x.day) ?? [];
  const centres = [...new Set(all.map((m) => m.centre))].sort();
  const columns: Column<MachineRow>[] = [
    { id: "machine", header: "Machine", value: (m) => m.machine, width: 180, pinned: true, cell: (m) => <span className="new-two"><b>{m.machine}</b><span className="hd-muted">{m.centre}</span></span> },
    { id: "usual", header: "Its usual day", value: (m) => m.usual, kind: "number", width: 110, cell: (m) => (m.usual === null ? <span className="hd-muted">Too few days</span> : formatFigure(Math.round(m.usual))) },
    ...days.map((day, i): Column<MachineRow> => ({
      id: `d${i}`, header: formatDayShort(day), value: (m) => m.days[i].pieces, kind: "number", width: 92, filterable: false,
      cell: (m) => {
        const x = m.days[i];
        if (x.pieces === null) return <span className="hd-muted">{NONE}</span>;
        const face = <button type="button" className="new-link" title={`${x.far ? `${FAR[x.far]}. ` : ""}See its rows of ${formatDayShort(day)}`} onClick={() => router.push(href("rows", { day, q: m.machine, ...WHOLE }))}>{formatFigure(x.pieces)}</button>;
        return x.far ? <span className="new-far" data-far={x.far}>{x.far === "under" ? "▼" : "▲"}<span className="hd-sr"> {FAR[x.far]}</span> {face}</span> : face;
      },
    })),
    { id: "other", header: "Other work of the day", value: (m) => otherOf(m) || null, width: 154 },
    ...(floor ? [{ id: "stopped", header: `Stopped, ${USUAL.shown} days`, value: (m) => m.stopped || null, kind: "number", width: 140, cell: (m) => (m.stopped ? <button type="button" className="new-link" onClick={() => router.push(href("stops", { q: m.machine, span: String(USUAL.shown), ...WHOLE }))}>{hours(m.stopped)}</button> : <span className="hd-muted">{NONE}</span>) }] satisfies Column<MachineRow>[] : []),
  ];
  const reset = () => { setAt(""); setCentre(""); setQ(""); };
  return (
    <DataPage
      title="Machines, day by day"
      strip={<>
        <PageBar label="Records: views and search" views={<RecordsViews here="machines" counts={counts} papers floor={floor} />} filters={<div className="new-picks"><SearchInput label="Search a machine" placeholder="Filter the machines" value={q} onChange={setQ} /></div>} on={needle ? 1 : 0} />
        <CountFilter label="Which machines" value={[...(at ? [at] : []), ...(centre ? [centre] : [])]} onChange={(v) => { const some: string[] = v.filter((x) => x === "far" || x === "stopped"), c = v.filter((x) => x !== "far" && x !== "stopped"); setAt(some.find((x) => x !== at) ?? (some.includes(at) ? at : "")); setCentre(c.find((x) => x !== centre) ?? (c.includes(centre) ? centre : "")); }}
          options={[{ value: "far", label: "Far from its usual", count: far.length }, ...(floor ? [{ value: "stopped", label: "Stopped", count: stood.length }] : []), ...centres.map((c) => ({ value: c, label: c, count: all.filter((m) => m.centre === c).length }))]} />
      </>}
      table={<div className="new-list"><DataTable fill full phone="cards" name="records-machines" label="Machines" noun={{ one: "machine", other: "machines" }} columns={columns} rows={rows} rowKey={(m) => m.machine}
        rowTone={(m) => (m.days.at(-1)?.far === "under" ? "danger" : undefined)}
        empty={<Empty title="No machine matches" action={<Button onClick={reset}>Clear the filters</Button>}>{all.length ? "Another choice has some." : "No paper names a machine in these days."}</Empty>}
        onExport={(shown) => void downloadXlsx(shown.map((m) => ({ Machine: m.machine, "Machine group": m.centre, "Its usual day": m.usual, ...Object.fromEntries(m.days.map((x) => [x.day, x.pieces])), "Other work of the day": otherOf(m), "Hours stopped": Math.round(m.stopped * 10) / 10 })), `Machines ${d.day}`, "Machines")}
        note={<>Pieces as the papers write them, both shifts. A usual day is the middle one of a machine&apos;s last {USUAL.days} worked days before {formatDayShort(d.day)}, none under {USUAL.least}. ▼ under half of it, ▲ over double.</>} /></div>}
    />
  );
}
