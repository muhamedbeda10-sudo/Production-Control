"use client";

import { Chart, DataTable, Link, Section, Segmented, SidePanel, type SidePanelProps } from "hadi-ui";
import { useAddress } from "@/components/pages/useAddress";
import { Photo, type PhotoSet } from "@/components/pages/records/Photo";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { PageDay } from "@/lib/domain/pageDay";
import type { MachineStop } from "@/lib/server/todayPage";
import type { DayMachine } from "@/lib/tracking/dayMachines";
import { inSheets } from "@/lib/tracking/machineDays";
import { recordedPieces, type LogEntry } from "@/lib/tracking/recordingLog";
import { WENT_LABEL } from "@/lib/tracking/rowPlaces";

const SPANS = [7, 14, 30] as const;
const hours = (h: number) => `${formatFigure(Math.round(h * 10) / 10)} h`;

/** The worked days in a row up to this one that were near half of its usual day or less. */
function lowRun(m: DayMachine): string | null {
  if (!m.usual) return null;
  const worked = m.days.filter((x) => x.pieces !== null).map((x) => x.pieces!).reverse(), until = worked.findIndex((n) => n > m.usual! * 0.55), run = worked.slice(0, until < 0 ? worked.length : until).slice(0, 10);
  return m.pieces !== null && run.length > 1 ? `${formatFigure(run.length)} worked days in a row near half or less: ${[...run].reverse().map(formatFigure).join(", ")}.` : null;
}

/** Where All rows shows what a machine, or a station, wrote. */
export const machineRowsAt = (m: Pick<DayMachine, "station" | "machine">): Record<string, string> => (m.station ? { output: "", q: "", stage: m.station.stage, lineOf: m.station.line } : { q: m.machine });

/** One machine: its days against its usual one, its rows of the day, their paper, and when it stood. */
export function MachinePanel({ m, d, rows, waits, photos, stops, floor, stopsUnread, steps, onClose }: { m: DayMachine; d: PageDay; rows: readonly LogEntry[]; waits: Record<number, string>; photos: Record<number, PhotoSet>; stops: readonly MachineStop[]; floor: boolean; stopsUnread: boolean; steps: SidePanelProps["steps"]; onClose: () => void }) {
  const [spanRaw, setSpan] = useAddress("span"), span = SPANS.find((s) => String(s) === spanRaw) ?? 7, [paper, setPaper] = useAddress("sheet"), href = useViewHref();
  const days = m.days.slice(-span), papers = [...new Set(rows.map((r) => r.recording).filter((x): x is number => x !== null))], photo = papers.find((p) => String(p) === paper) ?? papers[0], run = lowRun(m);
  const stood = stops.filter((s) => s.day >= days[0].day).reverse(), at = machineRowsAt(m);
  const went = (r: LogEntry) => (r.extra !== undefined ? `${r.extra === "Other" ? "Other work" : r.extra}, on no order` : r.went?.at === "orders" ? `On order ${r.placedMo.replace(/^.*\/MO\//, "")}` : r.went ? waits[r.id] ?? WENT_LABEL[r.went.at] : r.placed || "–");
  const made = (r: LogEntry) => (r.extra !== undefined ? r.qty : recordedPieces(r) ?? r.qty);
  return (
    <SidePanel panelKey={`m${m.key}`} steps={steps} title={m.machine} sub={m.station ? "A station that writes no machine" : m.centre} onClose={onClose} actions={<Link href={href("rows", { ...at, from: days[0].day, to: d.day })}>{m.station ? `All ${m.station.stage.toLowerCase()} rows` : "Its rows"}, {formatFigure(span)} days</Link>}>
      <p className="day-figure"><b>{m.pieces === null ? "Nothing written" : formatFigure(m.pieces)}</b> <span className="hd-muted">{m.usual === null ? "Too few worked days for a usual one" : `of a usual ${formatFigure(Math.round(m.usual))}`}</span></p>
      {run && <p>{run}</p>}
      <Section level={3} title="Day by day" note="Pieces, both shifts" end={<Segmented label="Days shown" value={String(span)} onChange={(v) => setSpan(v === "7" ? "" : v)} options={SPANS.map((s) => ({ value: String(s), label: `${s} days` }))} />}>
        <Chart bare title={`${m.machine}, pieces a day`} height={190} unit="pieces" labels={days.map((x) => formatDayShort(x.day))} series={[{ name: "Pieces", values: days.map((x) => x.pieces) }]} target={m.usual === null ? undefined : { value: Math.round(m.usual), label: "Usual" }} sees={days.length - 1}
          onOpen={(_, __, i) => { if (days[i]) window.location.assign(href("rows", { ...at, day: days[i].day, from: "", to: "", shift: "" })); }} />
      </Section>
      <Section level={3} title={`Its rows of ${formatDayShort(d.day)}`}>
        {rows.length === 0 ? <p className="hd-muted">None is written.</p> : (
          <DataTable label={`Rows of ${m.machine}`} zoom={false} rows={[...rows]} rowKey={(r) => String(r.id)} columns={[
            { id: "part", header: "Part", value: (r) => componentName(r.part), width: 150, sortable: false, filterable: false, cell: (r) => <span className="new-two"><b>{componentName(r.part) || "No part name"}</b><span className="hd-muted">{[r.partsName || r.partsNo, r.shift].filter(Boolean).join(", ")}</span></span> },
            { id: "qty", header: "Pieces", value: made, kind: "number", width: 80, sortable: false, filterable: false, cell: (r) => `${formatFigure(made(r) ?? 0)}${r.extra !== undefined && inSheets(r) ? " sheets" : ""}` },
            { id: "went", header: "Where it went", value: went, width: 190, sortable: false, filterable: false, cell: (r) => <span className="new-wrap">{went(r)}</span> },
          ]} />
        )}
      </Section>
      {photo !== undefined && photos[photo] && (
        <Section level={3} title={papers.length > 1 ? `Its ${papers.length} papers` : "Its paper"} end={<Link href={href("rows", { day: d.day, paper: String(photo), shift: "" })}>Open beside its rows</Link>}>
          {papers.length > 1 && <Segmented label="Which paper" value={String(photo)} onChange={setPaper} options={papers.map((p, i) => ({ value: String(p), label: String(i + 1) }))} />}
          <Photo key={photo} recording={photo} set={photos[photo]} keepTurn={false} />
        </Section>
      )}
      {floor && !m.station && (
        <Section level={3} title={`Stops, ${span} days`} end={<Link href={href("stops", { q: m.machine, span: span === 7 ? "7" : "30", shift: "" })}>Open the stops</Link>}>
          {stopsUnread ? <p className="hd-muted">The stops could not be read just now.</p> : stood.length === 0 ? <p className="hd-muted">None is written.</p> : <ul className="day-list">{stood.map((s, i) => <li key={i}><span>{formatDayShort(s.day)}</span><b>{hours(s.hours)}</b><span>{s.why}</span></li>)}</ul>}
        </Section>
      )}
    </SidePanel>
  );
}
