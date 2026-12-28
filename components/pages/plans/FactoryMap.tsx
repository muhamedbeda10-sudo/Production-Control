"use client";

import type { CSSProperties } from "react";
import { Link } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";
import { ordersHref } from "@/lib/domain/links";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { PAPER_DAYS, QUEUE_LIMITS } from "@/lib/domain/rules/queues";
import { DAYS_A_PLATE, platesOf, type MapLine, type MapStop } from "@/lib/tracking/factoryMap";

// Drawn as the menu's signs are (Hadi's Sign): across = (x - y) x 0.866, down = (x + y) x 0.5 - z, the top lightest, the
// left middle, the right darkest.
const ACROSS = 2 * 0.866, PLATE = 8, STEP = 11, FLOOR = 7;
type Point = readonly [number, number];
const corners = (half: number, z: number): [Point, Point, Point, Point] => [[0, -half - z], [half * ACROSS, -z], [0, half - z], [-half * ACROSS, -z]];
const at = (...ps: Point[]) => ps.map((p) => p.map((x) => Math.round(x * 10) / 10).join()).join(" ");
const down = ([x, y]: Point, by: number): Point => [x, y + by];

function Plate({ half, z, high, className }: { half: number; /** Its top's height over the floor. */ z: number; high: number; className: string }) {
  const [back, right, front, left] = corners(half, z);
  return (
    <g className={className}>
      <polygon data-face="left" points={at(left, front, down(front, high), down(left, high))} />
      <polygon data-face="right" points={at(front, right, down(right, high), down(front, high))} />
      <polygon data-face="top" points={at(back, right, front, left)} />
    </g>
  );
}

/** The drawing's height with room for so many plates, and what of it is under the middle of the floor. */
const BELOW = 35 + FLOOR + 1, highOf = (room: number) => Math.max(room, 1) * STEP + 37 + BELOW;

/** A station's floor with its pile on it; `room` = the plates the drawing leaves room for, so that a row stands on one line. */
function Pile({ stop, room }: { stop: MapStop; room: number }) {
  const plates = platesOf(stop.days), high = highOf(room);
  return (
    <svg className="fmap-pile" viewBox={`-62 ${BELOW - high} 124 ${high}`} width={124} height={high} aria-hidden data-length={stop.length ?? undefined}>
      <Plate half={35} z={0} high={FLOOR} className="fmap-floor" />
      {stop.state === "few" && <polygon className="fmap-unknown" points={at(...corners(26, 0))} />}
      {Array.from({ length: plates }, (_, i) => <Plate key={i} half={26} z={i * STEP + PLATE} high={PLATE} className="fmap-plate" />)}
    </svg>
  );
}

/** To a tenth up to a day past the limit, so that the figure and its colour never disagree, else whole. */
const daysWord = (n: number) => { const x = n < QUEUE_LIMITS.long + 1 ? Math.round(n * 10) / 10 : Math.round(n); return `${formatFigure(x)} ${x === 1 ? "day" : "days"}`; };
const hrefOf = (line: ProductLine, s: MapStop, d: PageDay) => dayHref(`${ordersHref("station", line)}&at=${s.station}${s.state !== "cut" && s.part ? `&find=${encodeURIComponent(s.part)}` : ""}`, d);

function Stop({ line, stop: s, room, d }: { line: ProductLine; stop: MapStop; room: number; d: PageDay | null }) {
  const words = (
    <span className="fmap-words">
      <span className="fmap-name">{s.name}</span>
      {s.state === "days" && <b className="fmap-days">{daysWord(s.days!)}</b>}
      {s.state === "few" && <b className="fmap-days" aria-hidden>?</b>}
      {s.what && <span className="fmap-what">{s.what}</span>}
      <span className="fmap-sure">{s.sure}</span>
      {s.unknown > 0 && <span className="fmap-sure">{s.unknown} more {s.unknown === 1 ? "component" : "components"}{s.state === "days" && ", days not known"}</span>}
    </span>
  );
  return (
    <li data-state={s.state} data-length={s.length ?? undefined}>
      {s.state === "with" || !d ? <div className="fmap-stop"><Pile stop={s} room={room} />{words}</div> : <Link className="fmap-stop" href={hrefOf(line, s, d)}><Pile stop={s} room={room} />{words}</Link>}
    </li>
  );
}

/** Where work piles up (#1346, R023): each line's stations in the order of the work, a pile a station as high as the
 *  working days of work that wait there. A press opens the station beside the page. A phone shows the line picked, a card a
 *  station. */
export function FactoryMap({ map, line, phone, d }: { map: MapLine[]; /** The line a phone shows. */ line: ProductLine; phone: boolean; /** None: the map alone, its stations open nothing. */ d: PageDay | null }) {
  const most = Math.max(...map.map((m) => m.stops.length));
  return (
    <div className="fmap" data-phone={phone || undefined}>
      <div className="fmap-lines">
        {map.filter((m) => !phone || m.line === line).map((m) => {
          const room = Math.max(1, ...m.stops.map((s) => platesOf(s.days)));
          return (
            <section key={m.line} className="fmap-line" aria-label={LINE_NAME[m.line]} data-line={m.line}>
              {!phone && <h3>{LINE_NAME[m.line]}</h3>}
              {/* the arrows stand at the height of the floors, under the row's tallest pile */}
              <ol style={{ "--fmap-way": `${highOf(room) - BELOW + 8}px`, "--fmap-n": most } as CSSProperties}>{m.stops.map((s) => <Stop key={s.name} line={m.line} stop={s} room={phone ? platesOf(s.days) : room} d={d} />)}</ol>
            </section>
          );
        })}
      </div>
      <p className="fmap-key">
        <span data-length="long">Over {QUEUE_LIMITS.long} days</span><span data-length="growing">{QUEUE_LIMITS.growing} to {QUEUE_LIMITS.long}</span><span data-length="short">Under {QUEUE_LIMITS.growing}</span>
        <span>One plate is about {DAYS_A_PLATE} days</span><span>Dashed: papers on fewer than {PAPER_DAYS.enough} days, too few to say</span>
      </p>
    </div>
  );
}
