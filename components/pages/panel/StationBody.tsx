"use client";

import type { ReactNode } from "react";
import { Button, Link } from "hadi-ui";
import { useCopy } from "@/components/pages/useCopy";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import { queueLength, type QueueLength } from "@/lib/domain/rules/queues";
import { ordersHref, traceHref } from "@/lib/domain/links";
import type { StationPanel, TypePanel } from "@/lib/server/panel/station";
import { daysCover } from "@/lib/tracking/factoryMap";
import { CALL, STATION_STAGE, type Push, type Tone } from "@/lib/tracking/panelSays";
import { DONE_LABEL, plural } from "@/lib/tracking/orderNeeds";
import { Bars, Card, LyingRows, Misses, Named, OrderOf, Ring, Row } from "./draw";
import { PushCard } from "./PushCard";

type FrameOf = (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode;
const short = (mo: string) => mo.replace(/^.*\/MO\//, "");
const days = (n: number) => `${formatFigure(Math.round(n * 10) / 10)} ${n === 1 ? "day" : "days"}`;
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
const TONE: Record<QueueLength, Tone> = { long: "bad", growing: "mid", short: "ok" };
const queueTone = (n: number | null | undefined): Tone => (n === undefined || n === null ? "mid" : TONE[queueLength(n)]);
const fewWords = (p: { on: number; of: number } | undefined) => (p ? `too few papers (${p.on} of ${p.of} days)` : "too few papers");

/** A station beside the page: what waits for it and how many days of work that is, the orders behind it, and what it made
 *  lately. */
export function StationBody({ feed, frame }: { feed: StationPanel; frame: FrameOf }) {
  const { line, parts } = feed, stage = STATION_STAGE[feed.station], copy = useCopy(), [first, second] = parts, orderHref = (mo: string) => traceHref({ mo, line });
  const known = parts.filter((p) => p.days != null), push: Push = first
    ? { title: `${[first, second].filter(Boolean).map((p) => `${formatFigure(p!.waits)} ${plural(p!.part, p!.waits)}`).join(" and ")} wait here`, says: known.length ? `${known.slice(0, 2).map((p) => `${days(p.days!)} of work for the ${plural(p.part, 2)}`).join(", ")}, at its own pace of the last recorded days.` : parts.some((p) => p.days === null) ? "Its papers of the last recorded days are too few to say how long." : "", call: CALL[stage], tone: feed.late ? "bad" : "mid", key: null }
    : { title: "Nothing waits here", says: feed.toMake ? `${many(feed.toMake, "order")} still ${feed.toMake === 1 ? "has" : "have"} units to make here.` : "", call: null, tone: "ok", key: null };
  const words = [`${feed.name}, ${LINE_NAME[line]}`, ...parts.flatMap((p) => [`${p.part}: ${formatFigure(p.waits)} waiting`, ...p.rows.map((r) => `  ${[r.bom, short(r.mo)].filter(Boolean).join(", ")}: ${formatFigure(r.ready)}${r.late ? `, ${many(r.late.daysLate, "day")} late` : ""}`)])].join("\n");
  return frame(feed.name, `${LINE_NAME[line]}, ${many(feed.orders, "order")} waiting${feed.late ? `, ${formatFigure(feed.late)} late` : ""}, ${formatDayShort(feed.day)}`, <>
    {parts.length > 0 && <Button onClick={() => copy(words)}>Copy the list to send</Button>}
    <Link className="hd-btn" href={ordersHref("station", line)} data-full="">All stations</Link>
  </>, <>
    <PushCard push={push} />
    {parts.length > 0 && known.length === 0 && <Card title="What waits here" note="units"><LyingRows wide rows={parts.map((p) => ({ key: p.part, label: <Named name={p.part} />, n: p.waits, tone: "mid" }))} /></Card>}
    {known.length > 0 && <Card title="Days of work waiting" note={[daysCover(line, feed.station), "at its own pace"].filter(Boolean).join(", ")}>
      <LyingRows wide rows={parts.map((p) => ({ key: p.part, label: <Named name={p.part} />, n: p.days ?? 0, open: p.days == null, tone: queueTone(p.days), says: `${p.days === undefined ? "days not known" : p.days === null ? fewWords(p.papers) : days(p.days)}, ${many(p.waits, "unit")}` }))} />
    </Card>}
    {parts.length > 0 && <Row>{parts.slice(0, 4).map((p) => (
      <Card key={p.part} title={`${plural(p.part, 2).replace(/^./, (c) => c.toUpperCase())} wait on`} note={many(p.orders, "order")}>
        <LyingRows rows={p.rows.slice(0, 5).map((r) => ({ key: r.mo, label: <OrderOf bom={r.bom} mo={r.mo} href={orderHref(r.mo)} />, n: r.ready, tone: r.late ? "bad" : "mid" }))} />
        {p.rows.length > 5 && <p className="thing-note">and {formatFigure(p.rows.length - 5)} more, {many(p.rows.slice(5).reduce((n, r) => n + r.ready, 0), "unit")}</p>}
      </Card>
    ))}</Row>}
    {feed.made && <Card title={`What was ${DONE_LABEL[stage]}, last days`} note={madeNote(plural(feed.made.part, 2), feed.made.days)}><Made days={feed.made.days} /></Card>}
  </>);
}
/** What its bars count, and what the dashed line is: one target, or each day's own where it changed. */
export const madeNote = (what: string, rows: readonly { pieces: boolean; target: number | null }[]) => {
  const now = rows.at(-1)?.target, one = new Set(rows.map((x) => x.target).filter(Boolean)).size < 2;
  return [what, rows[0]?.pieces ? "pieces" : "units", now && `dashed line = ${one ? "target" : "the day's target, now"} ${formatFigure(now)}`].filter(Boolean).join(", ");
};
/** A cell of the Daily report over its days, each against its own target. */
export function Made({ days: rows, now = true }: { days: { day: string; n: number; pieces: boolean; target: number | null }[]; now?: boolean }) {
  return <Bars high={105} unit={rows[0]?.pieces ? "pieces" : "units"} now={now ? rows.length - 1 : undefined} rows={rows.map((x) => ({ label: x.day.slice(8), n: x.n, target: x.target, tone: x.target ? (x.n >= x.target ? "ok" : x.n >= x.target / 2 ? "mid" : "bad") : undefined }))} />;
}

/** A type of a line beside the page: how much of it is made, whose units are left, and what each order still misses. */
export function TypeBody({ feed, frame }: { feed: TypePanel; frame: FrameOf }) {
  const { line, sum, orders, columns } = feed, unit = line === "TR" ? "units" : line === "LV" ? "panels" : "boxes", open = orders.filter((o) => o.left > 0), orderHref = (mo: string) => traceHref({ mo, line });
  // the component most of its open orders are held by, as the orders themselves name it
  const by = new Map<string, { n: number; units: number }>();
  for (const o of open) if (o.heldPart) { const was = by.get(o.heldPart) ?? { n: 0, units: 0 }; by.set(o.heldPart, { n: was.n + 1, units: was.units + o.left }); }
  const [most] = [...by].sort((a, b) => b[1].n - a[1].n || b[1].units - a[1].units), lateOnes = open.filter((o) => o.daysLate !== null);
  const push: Push = !open.length ? { title: "All of it is made", says: "", call: null, tone: "ok", key: null }
    : most && most[1].n === 1 && open[0].heldPart ? { title: `Start with ${[open[0].bom, short(open[0].mo)].filter(Boolean).join(", ")}: its ${open[0].heldPart.toLowerCase()}`, says: `${formatFigure(sum.left)} ${unit} left in all.${lateOnes.length ? ` ${many(lateOnes.length, "order")} of this type ${lateOnes.length === 1 ? "is" : "are"} late.` : ""}`, call: null, tone: lateOnes.length ? "bad" : "mid", key: null }
    : most ? { title: `The ${most[0].toLowerCase()} holds ${most[1].n === open.length ? "every open order" : many(most[1].n, "order")}`, says: `${many(most[1].units, "unit")} ${most[1].units === 1 ? "waits" : "wait"} behind it.${lateOnes.length ? ` ${many(lateOnes.length, "order")} of this type ${lateOnes.length === 1 ? "is" : "are"} late.` : ""}`, call: null, tone: lateOnes.length ? "bad" : "mid", key: null }
      : { title: `${formatFigure(sum.left)} ${unit} left`, says: "", call: null, tone: "mid", key: null };
  const missing = open.slice(0, 8);
  return frame(feed.type, `${LINE_NAME[line]}, ${many(open.length, "open order")}, ${formatDayShort(feed.day)}`, <Link className="hd-btn" href={ordersHref("order", line)} data-full="">Orders of the line</Link>, <>
    <PushCard push={push} />
    <Row kind="ring">
      <Card title="Whole units" center><Ring value={sum.made} of={sum.planned} words={unit} /></Card>
      <Card title={`The ${formatFigure(sum.left)} left`} note="by order"><LyingRows rows={open.slice(0, 7).map((o) => ({ key: o.mo, label: <OrderOf bom={o.bom} mo={o.mo} href={orderHref(o.mo)} />, n: o.left, tone: o.daysLate !== null ? "bad" : "mid", says: `${formatFigure(o.left)}${o.daysLate !== null ? `, late ${many(o.daysLate, "day")}` : ""}` }))} />{open.length > 7 && <p className="thing-note">and {many(open.length - 7, "more order")}</p>}</Card>
    </Row>
    {missing.length > 0 && <Card title="What each order still misses" note={`${unit} through each part's last station`}>
      <Misses columns={columns.slice(0, 8)} rows={missing.map((o) => ({ key: o.mo, name: <OrderOf bom={o.bom} mo={o.mo} href={orderHref(o.mo)} />, cells: columns.slice(0, 8).map((c) => { const x = o.cells[c.key]; return x ? { done: x.done, need: x.need, hold: x.holds !== null && c.label.toLowerCase() === o.heldPart.toLowerCase() } : null; }) }))} />
    </Card>}
  </>);
}
