"use client";

import { Fragment } from "react";
import { Fold, Link } from "hadi-ui";
import { OrderName } from "@/components/pages/OrderName";
import { LyingRows } from "@/components/pages/panel/draw";
import { lineColor } from "@/components/pages/report/look";
import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { ordersHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { MAKING, planStandsAt, type PlanAt } from "@/lib/domain/planStations";
import { STATION_LABEL } from "@/lib/domain/stationList";
import "@/components/pages/panel/panel.css";

/** How deep a station's shade is: the further the work, the nearer to the line's own colour, which is what is made. */
const shade = (line: string, step: number) => `color-mix(in srgb, ${lineColor(line)} ${15 + step * 11}%, var(--hd-track))`;

/** A plan as one bar: what is made, then what stands at each station, the nearest to its end first (R036). */
export function StandsBar({ plan: p }: { plan: { line: ProductLine; made: number; at: PlanAt[] } }) {
  const all = p.made + p.at.reduce((n, x) => n + x.units, 0), byUnits = [...p.at].sort((a, b) => b.units - a.units);
  if (!all) return <>–</>;
  return (
    <span className="stands">
      <span>{byUnits.length ? byUnits.map((x, i) => <Fragment key={x.station}>{i > 0 && ", "}<b>{formatFigure(x.units)}</b> {STATION_LABEL[x.station].toLowerCase()}</Fragment>) : "All made"}</span>
      <i role="img" aria-label={planStandsAt(p.made, p.at)}>
        {p.made > 0 && <u style={{ flexGrow: p.made, background: lineColor(p.line) }} />}
        {[...p.at].reverse().map((x) => <u key={x.station} style={{ flexGrow: x.units, background: shade(p.line, MAKING.indexOf(x.station)) }} />)}
      </i>
    </span>
  );
}

/** Orders shown at once under a station; the rest are on the station's own list. */
const SHOWN = 12;
/** A plan's stations in the order of the work; the fullest stands open, a station opens on its orders, the BoM first, an order on its own parts. */
export function StationsOf({ plan: p, d }: { plan: { line: ProductLine; month: string; at: PlanAt[] }; d: PageDay }) {
  const most = Math.max(0, ...p.at.map((x) => x.units));
  return p.at.map((x) => (
    <Fold key={x.station} open={x.units === most} title={`${STATION_LABEL[x.station]}: ${formatFigure(x.units)} ${x.units === 1 ? "unit" : "units"} of ${formatFigure(x.orders.length)} ${x.orders.length === 1 ? "order" : "orders"}`}>
      <LyingRows wide rows={x.orders.slice(0, SHOWN).map((o, i) => ({ key: `${o.mo}|${i}`, n: o.units, label: <OrderName bom={o.bom} mo={o.mo} href={dayHref(traceHref({ mo: o.mo, line: p.line }), d)} /> }))} />
      <p className="new-foot"><Link href={dayHref(`${ordersHref("station", p.line)}&at=${x.station}`, d)}>{x.orders.length > SHOWN ? `${formatFigure(x.orders.length - SHOWN)} more: all that waits for this station` : "All that waits for this station"}</Link></p>
    </Fold>
  ));
}
