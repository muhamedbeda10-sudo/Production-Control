"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { Link, Loading, Segmented } from "hadi-ui";
import type { PhotoSet } from "@/components/pages/records/Photo";
import { machineRowsAt } from "@/components/pages/today/machineRowsAt";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { recordsHref, traceHref } from "@/lib/domain/links";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { MachineStop } from "@/lib/server/todayPage";
import type { DayMachine } from "@/lib/tracking/dayMachines";
import { inSheets } from "@/lib/tracking/machineDays";
import type { Push } from "@/lib/tracking/panelSays";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { WENT_LABEL } from "@/lib/tracking/rowPlaces";
import { Bars, Card, LyingRows, Named, Row } from "./draw";
import { PushCard } from "./PushCard";
import { useOpen } from "./useOpen";

const Photo = dynamic(() => import("@/components/pages/records/Photo").then((m) => m.Photo), { ssr: false, loading: () => <Loading rows={5} /> });
const SPANS = [7, 14, 30] as const;
const hours = (h: number) => `${formatFigure(Math.round(h * 10) / 10)} h`;
const short = (mo: string) => mo.replace(/^.*\/MO\//, "");

export interface MachineFacts { m: DayMachine; day: string; rows: readonly LogEntry[]; waits: Record<number, string>; photos: Record<number, PhotoSet>; stops: readonly MachineStop[]; floor: boolean; stopsUnread: boolean }

/** The worked days in a row up to this one that were near half of its usual day or less. */
function lowRun(m: DayMachine): string {
  if (!m.usual || m.pieces === null) return "";
  const worked = m.days.filter((x) => x.pieces !== null).map((x) => x.pieces!).reverse(), until = worked.findIndex((n) => n > m.usual! * 0.55), run = worked.slice(0, until < 0 ? worked.length : until).slice(0, 10);
  return run.length > 1 ? `${formatFigure(run.length)} worked days in a row near half or less: ${[...run].reverse().map(formatFigure).join(", ")}.` : "";
}
/** Its day in one line: the state is the one Today gives it (R017, R018). */
export function machineSays({ m, day, stops }: Pick<MachineFacts, "m" | "day" | "stops">): Push {
  const stood = stops.filter((s) => s.day === day).reduce((n, s) => n + s.hours, 0), usual = m.usual === null ? "It has too few worked days for a usual one." : `Its usual day is ${formatFigure(Math.round(m.usual))}.`, words = [usual, stood > 0 && `It stood ${hours(stood)}.`, lowRun(m)].filter(Boolean).join(" ");
  const made = m.pieces === null ? "" : `${formatFigure(m.pieces)} ${m.pieces === 1 ? "piece" : "pieces"}`;
  if (m.pieces === null) return { title: "Nothing is written for it", says: words, call: null, tone: "mid", key: null };
  if (m.state === "little" || m.state === "stood") return { title: `Under its usual day: ${made}`, says: words, call: null, tone: "bad", key: null };
  if (m.state === "much" || m.state === "over") return { title: `Over its usual day: ${made}`, says: words, call: null, tone: "mid", key: null };
  return { title: m.state === "usual" ? `A usual day: ${made}` : made, says: words, call: null, tone: "ok", key: null };
}

/** A machine's day, drawn: beside another page, and in Today's own panel. */
export function MachineCards({ m, day, rows, waits, photos, stops, floor, stopsUnread }: MachineFacts) {
  const [span, setSpan] = useState<number>(14), shown = m.days.slice(-span), papers = [...new Set(rows.map((r) => r.recording).filter((x): x is number => x !== null && !!photos[x]))], [paper, setPaper] = useState(0), photo = papers.includes(paper) ? paper : papers[0];
  const made = (r: LogEntry) => (r.extra !== undefined ? r.qty : recordedPieces(r) ?? r.qty) ?? 0, stood = stops.filter((s) => s.day >= (shown[0]?.day ?? day) && s.day <= day).reverse(), open = useOpen(), week = m.days.slice(-7), at = machineRowsAt(m);
  const went = (r: LogEntry) => (r.extra !== undefined ? `${r.extra === "Other" ? "Other work" : r.extra}, on no order` : r.went?.at === "orders" && r.placedMo ? <Link href={traceHref({ mo: r.placedMo, line: r.line })}>{short(r.placedMo)}</Link> : r.went ? waits[r.id] ?? WENT_LABEL[r.went.at] : r.placed || "Not read yet");
  const first = m.days.findIndex((x) => x.pieces !== null), from = Math.max(m.days.length - span, first < 0 ? 0 : first), bars = first < 0 ? shown : m.days.slice(from);
  return (
    <>
      <PushCard push={machineSays({ m, day, stops })} />
      <Row>
        <Card title="Day and night" note="pieces"><LyingRows rows={[{ key: "Day", label: "Day", n: m.day ?? 0, says: m.day === null ? "–" : undefined, tone: "ok" }, { key: "Night", label: "Night", n: m.night ?? 0, says: m.night === null ? "–" : undefined, tone: "ok" }]} />
          {m.day !== null && m.night !== null && m.day + m.night > 0 && <p className="thing-note">{m.day >= m.night ? "Day" : "Night"} made {Math.round((Math.max(m.day, m.night) / (m.day + m.night)) * 100)}% of the day&apos;s pieces</p>}</Card>
        {floor && !m.station && <Card title="Stopped" note="hours, 7 days">{stopsUnread ? <p className="thing-note">The stops could not be read just now.</p> : !stops.some((s) => s.day >= (week[0]?.day ?? day)) ? <p className="thing-note">No stop is written in the last 7 days.</p> : <Bars high={62} unit="hours" rows={week.map((x) => { const h = stops.filter((s) => s.day === x.day).reduce((n, s) => n + s.hours, 0); return { label: x.day.slice(8), n: h ? Math.round(h * 10) / 10 : null, tone: "mid" as const }; })} />}</Card>}
      </Row>
      <Card title="Day by day" note={m.usual === null ? "pieces, both shifts" : `pieces, dashed line = its usual ${formatFigure(Math.round(m.usual))}`} end={<Segmented label="Days shown" value={String(span)} onChange={(v) => setSpan(Number(v))} options={SPANS.map((s) => ({ value: String(s), label: `${s} days` }))} />}>
        <Bars high={140} unit="pieces" onPick={(i) => open(recordsHref({ ...at, day: bars[i].day }))} line={m.usual === null ? null : Math.round(m.usual)} now={bars.length - 1} rows={bars.map((x) => ({ label: x.day.slice(8), n: x.pieces, tone: x.far === "under" ? ("bad" as const) : undefined }))} />
      </Card>
      <Card title={`What it made on ${formatDayShort(day)}`} note="pieces" end={<Link href={recordsHref({ day, ...at })} data-full="">Its rows in Records</Link>}>
        {rows.length === 0 ? <p className="thing-note">Nothing is written.</p> : <LyingRows wide rows={[...rows].sort((a, b) => made(b) - made(a)).slice(0, 12).map((r) => ({ key: String(r.id), label: <Named name={componentName(r.part)}><span className="new-two"><b>{componentName(r.part) || "No part name"}</b><small>{[r.partsName || (r.partsNo && `part ${r.partsNo}`), r.shift].filter(Boolean).join(", ")}</small></span></Named>, n: made(r), tone: r.went?.at === "orders" ? "ok" : "mid", says: <span className="new-two thing-went"><b>{formatFigure(made(r))}{r.extra !== undefined && inSheets(r) ? " sheets" : ""}</b><small>{went(r)}</small></span> }))} />}
        {rows.length > 12 && <p className="thing-note">and {formatFigure(rows.length - 12)} more rows</p>}
      </Card>
      {floor && !m.station && stood.length > 0 && <Card title="Why it stood" note={`the last ${span} days`} end={<Link href={recordsHref({ view: "stops", q: m.machine, span: span === 7 ? "7" : "30" })} data-full="">Open the stops</Link>}><div className="thing-log" data-short="">{stood.map((s, i) => <div key={i}><b>{hours(s.hours)}</b><span>{formatDayShort(s.day)}: {s.why}</span></div>)}</div></Card>}
      {photo !== undefined && <Card title={papers.length > 1 ? `Its ${papers.length} papers` : "Its paper"} end={papers.length > 1 && <Segmented label="Which paper" value={String(photo)} onChange={(v) => setPaper(Number(v))} options={papers.map((p, i) => ({ value: String(p), label: String(i + 1) }))} />}><Photo key={photo} recording={photo} set={photos[photo]} keepTurn={false} /></Card>}
    </>
  );
}
export function MachineBody({ feed, frame }: { feed: MachineFacts; frame: (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode }) {
  const { m } = feed, at = machineRowsAt(m), from = m.days.at(-7)?.day ?? feed.day;
  return frame(m.machine, [m.station ? "A station that writes no machine" : m.centre, formatDayShort(feed.day)].filter(Boolean).join(", "), <>
    <Link className="hd-btn" href={recordsHref({ ...at, from, to: feed.day })} data-full="">Its rows, 7 days</Link>
    {feed.floor && !m.station && <Link className="hd-btn" href={recordsHref({ view: "stops", q: m.machine, span: "7" })} data-full="">Its stops</Link>}
  </>, <MachineCards {...feed} />);
}
