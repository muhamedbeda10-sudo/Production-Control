"use client";

import type { ReactNode } from "react";
import { Button, Link } from "hadi-ui";
import { useCopy } from "@/components/pages/useCopy";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import { recordsHref } from "@/lib/domain/links";
import type { FigurePanel } from "@/lib/server/panel/figure";
import type { Sum } from "@/lib/tracking/figureItems";
import type { Tone } from "@/lib/tracking/panelSays";
import { Card, Dial, LyingRows, Named, Row, type Lying } from "./draw";
import { ItemsCard } from "./ItemsCard";
import { Made, madeNote } from "./StationBody";

const FEW = 8;

/** A figure of the report, or the rows a link names, beside the page: against its target, the items it is made of by shift
 *  with their papers (#1441), and its last days. */
export function FigureBody({ feed, frame }: { feed: FigurePanel; frame: (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode }) {
  const { value: v, sums, line, byShift, days } = feed, copy = useCopy(), pieces = sums.pieces, { parts } = sums, machines = sums.machines.filter(([m]) => m);
  const n = v?.n ?? pieces, unit = v?.unit ?? "pieces", held = v?.counted ?? n, tone: Tone = !v?.target || held >= v.target ? "ok" : held >= v.target / 2 ? "mid" : "bad", what = feed.component || "All parts", when = feed.day === feed.to ? formatDayShort(feed.day) : `${formatDayShort(feed.day)} to ${formatDayShort(feed.to)}`;
  const title = `${formatFigure(n)} ${n === 1 ? unit.slice(0, -1) : unit}${feed.component ? ` of ${feed.component.toLowerCase()}` : ""}`;
  const bars = (list: Sum[], label: (k: string) => ReactNode): Lying[] => list.slice(0, FEW).map(([k, m]) => ({ key: k, label: label(k), n: m, tone: "ok" }));
  // the items' own pieces add up to the figure and to each of its shifts: what they say is not said twice
  const shiftSum = (s: "Day" | "Night") => sums.items.reduce((m, x) => m + x.parts.reduce((k, p) => k + (p.shift === s ? p.n : 0), 0), 0), whole = n === pieces && shiftSum("Day") === byShift.Day && shiftSum("Night") === byShift.Night && byShift.Day + byShift.Night === n;
  const against = v?.target ? <p className="thing-note">{held >= v.target ? `${formatFigure(held - v.target)} over the target` : `${formatFigure(v.target - held)} under the target`}</p> : null, loose = v?.loose ? <p className="thing-note">and {formatFigure(v.loose)} pieces that make no whole unit yet</p> : null;
  const first = v?.target ? <Card title="Against the target" center><div className="thing-against"><Dial value={held} of={v.target} unit={held === v.n ? unit : "whole units"} tone={tone} />{whole && <>{against}{loose}</>}</div></Card> : <Card title="How many"><strong className="thing-big">{formatFigure(n)}</strong><p className="thing-note">{unit}, {formatFigure(sums.rows)} {sums.rows === 1 ? "row" : "rows"}</p>{whole && loose}</Card>;
  return frame(title, [line && LINE_NAME[line], feed.stage, when, feed.shift || "day and night"].filter(Boolean).join(", "), <>
    {feed.kind === "figure" && <Link className="hd-btn" href={recordsHref({ day: feed.to, ...(feed.stage ? { stage: feed.stage } : {}), ...(line ? { lineOf: line } : {}) })} data-full="">Open in Records</Link>}
    <Button onClick={() => copy(`${title}, ${[feed.stage, when].filter(Boolean).join(", ")}`)}>Copy the figure</Button>
  </>, <>
    {whole ? first : <Row>
      {first}
      <Card title={feed.shift ? `${feed.shift} shift` : "Day and night"} note={v ? unit : "pieces"}>
        <LyingRows rows={(feed.shift ? [feed.shift] : ["Day", "Night"] as const).map((s) => ({ key: s, label: s, n: byShift[s], tone: byShift[s] ? "ok" : undefined }))} />
        {against}{loose}
      </Card>
    </Row>}
    <ItemsCard feed={feed} whole={whole} />
    {days.length > 1 && <Card title={`The last ${formatFigure(days.length)} recorded days`} note={madeNote(`${what.toLowerCase()}${feed.shift ? ", day and night" : ""}`, days)}><Made days={days} /></Card>}
    {!feed.component && parts.length > 1 && <Card title="What was made"><LyingRows wide rows={bars(parts, (p) => <Named name={p || "No part name"} />)} /></Card>}
    {machines.length > 1 && <Card title="By machine"><LyingRows wide rows={bars(machines, (m) => m)} /></Card>}
  </>);
}
