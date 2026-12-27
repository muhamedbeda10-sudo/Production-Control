"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { Button, Link, Loading, Segmented } from "hadi-ui";
import { useCopy } from "@/components/pages/useCopy";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import { recordsHref, traceHref } from "@/lib/domain/links";
import type { FigurePanel, FigureRow } from "@/lib/server/panel/figure";
import { Card, Dial, LyingRows, Named, Row, type Lying } from "./draw";
import { Made, madeNote } from "./StationBody";
import type { Tone } from "@/lib/tracking/panelSays";

const Photo = dynamic(() => import("@/components/pages/records/Photo").then((m) => m.Photo), { ssr: false, loading: () => <Loading rows={5} /> });
const short = (mo: string) => mo.replace(/^.*\/MO\//, "");
const sumBy = (rows: readonly FigureRow[], of: (r: FigureRow) => string): [string, number][] => { const by = new Map<string, number>(); for (const r of rows) by.set(of(r), (by.get(of(r)) ?? 0) + r.pieces); return [...by].sort((a, b) => b[1] - a[1]); };
const FEW = 8;

/** A figure of the report, or the rows a link names, beside the page: against its target, by shift, its last days, the
 *  orders its pieces went to, and the rows and the paper it comes from. */
export function FigureBody({ feed, frame }: { feed: FigurePanel; frame: (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode }) {
  const { value: v, rows, line, byShift, days } = feed, copy = useCopy(), [all, setAll] = useState(false), pieces = rows.reduce((n, r) => n + r.pieces, 0);
  const papers = Object.keys(feed.photos).map(Number), [paper, setPaper] = useState(0), photo = papers.includes(paper) ? paper : papers[0];
  const n = v?.n ?? pieces, unit = v?.unit ?? "pieces", tone: Tone = !v?.target ? "ok" : v.n >= v.target ? "ok" : v.n >= v.target / 2 ? "mid" : "bad", what = feed.component || "All parts", when = feed.day === feed.to ? formatDayShort(feed.day) : `${formatDayShort(feed.day)} to ${formatDayShort(feed.to)}`;
  const title = `${formatFigure(n)} ${unit}${feed.component ? ` of ${feed.component.toLowerCase()}` : ""}`, orders = sumBy(rows, (r) => r.mo), parts = sumBy(rows, (r) => r.part || "No part name"), machines = sumBy(rows, (r) => r.machine).filter(([m]) => m);
  const bars = (list: [string, number][], label: (k: string) => ReactNode): Lying[] => list.slice(0, FEW).map(([k, m]) => ({ key: k, label: label(k), n: m, tone: "ok" }));
  return frame(title, [line && LINE_NAME[line], feed.stage, when, feed.shift || "day and night"].filter(Boolean).join(", "), <>
    <Link className="hd-btn" href={recordsHref({ day: feed.to, ...(feed.stage ? { stage: feed.stage } : {}), ...(line ? { lineOf: line } : {}) })} data-full="">Open in Records</Link>
    <Button onClick={() => copy(`${title}, ${[feed.stage, when].filter(Boolean).join(", ")}`)}>Copy the figure</Button>
  </>, <>
    <Row>
      {v?.target ? <Card title="Against the target" center><Dial value={v.n} of={v.target} unit={unit} tone={tone} /></Card> : <Card title="How many"><strong className="look-big">{formatFigure(n)}</strong><p className="look-note">{unit}, {formatFigure(rows.length)} {rows.length === 1 ? "row" : "rows"}</p></Card>}
      <Card title="Day and night" note={v?.target || v ? unit : "pieces"}>
        <LyingRows rows={(["Day", "Night"] as const).map((s) => ({ key: s, label: s, n: byShift[s], tone: byShift[s] ? "ok" : undefined }))} />
        {!!v?.target && <p className="look-note">{v.n >= v.target ? `${formatFigure(v.n - v.target)} over the target` : `${formatFigure(v.target - v.n)} under the target`}</p>}
        {!!v?.loose && <p className="look-note">and {formatFigure(v.loose)} pieces that make no whole unit yet</p>}
      </Card>
    </Row>
    {days.length > 1 && <Card title={`The last ${formatFigure(days.length)} recorded days`} note={madeNote(what.toLowerCase(), days)}><Made days={days} /></Card>}
    {orders.some(([m]) => m) && <Card title="Which orders the pieces went to"><LyingRows wide rows={bars(orders, (m) => (m && line ? <Link href={traceHref({ mo: m, line })}>{short(m)}</Link> : "On no order"))} />{orders.length > FEW && <p className="look-note">and {formatFigure(orders.length - FEW)} more</p>}</Card>}
    {!feed.component && parts.length > 1 && <Card title="What was made"><LyingRows wide rows={bars(parts, (p) => <Named name={p} />)} /></Card>}
    {machines.length > 1 && <Card title="By machine"><LyingRows wide rows={bars(machines, (m) => m)} /></Card>}
    <Card title="Where it comes from" note={`${formatFigure(rows.length)} ${rows.length === 1 ? "row" : "rows"}`} end={papers.length > 1 && <Segmented label="Which paper" value={String(photo)} onChange={(x) => setPaper(Number(x))} options={papers.slice(0, 6).map((p, i) => ({ value: String(p), label: String(i + 1) }))} />}>
      {photo !== undefined && <Photo key={photo} recording={photo} set={feed.photos[photo]} band={rows.find((r) => r.recording === photo && r.place)?.place ?? null} keepTurn={false} />}
      <div className="look-log">{(all ? rows : rows.slice(0, FEW)).map((r) => <div key={r.id}><small>{feed.day === feed.to ? r.shift : formatDayShort(r.day)}</small><b>{formatFigure(r.pieces)}</b><span>{[r.part || "No part name", r.partsName || (r.partsNo && `part ${r.partsNo}`)].filter(Boolean).join(", ")}</span><span className="look-note">{[r.machine, r.bom].filter(Boolean).join(", ")}</span></div>)}</div>
      {rows.length > FEW && !all && <Button variant="quiet" onClick={() => setAll(true)}>All {formatFigure(rows.length)} rows</Button>}
      {!rows.length && <p className="look-note">No row stands behind it.</p>}
    </Card>
  </>);
}
