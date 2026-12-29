"use client";

import { Fragment, type CSSProperties, type ReactNode } from "react";
import { OrderName } from "@/components/pages/OrderName";
import { Sign, SignBox, type SignPoint, type SignStuff } from "hadi-ui";
import { formatFigure as f } from "@/lib/domain/format";
import type { Tone } from "@/lib/tracking/panelSays";

// The small drawings of the side panel (ADR 0145). Each draws figures it is given, its words beside it; the look is
// panel.css, in Hadi's colours. What a drawing shows is also written on it, so no colour says anything alone.

type Box = [SignStuff, SignPoint, SignPoint];
const PICTURES: Record<string, Box[]> = {
  core: [["steel", [-10, -2, 0], [10, 2, 3]], ["warm", [-9, -3, 3], [-4, 3, 12]], ["warm", [-2.5, -3, 3], [2.5, 3, 12]], ["warm", [4, -3, 3], [9, 3, 12]], ["steel", [-10, -2, 12], [10, 2, 15]]],
  cover: [["main", [-10, -8, 3], [10, 8, 6]], ["warm", [-7, -2, 6], [-4, 1, 13]], ["warm", [-1, -2, 6], [2, 1, 13]], ["warm", [5, -2, 6], [8, 1, 13]]],
  tank: [["main", [-9, -7, 0], [9, 7, 14]], ["steel", [-9, -7, 14], [9, 7, 15.5]]],
  cable: [["main", [-5, -5, 2], [5, 5, 15]], ["steel", [-3, 5, 5], [3, 5.6, 12]]],
  mono: [["main", [-3, -4, 0], [3, 4, 17]]],
  arrester: [["steel", [-9, -3, 2], [9, 3, 4]], ["warm", [-7, -1.5, 4], [-4, 1.5, 13]], ["warm", [-1.5, -1.5, 4], [1.5, 1.5, 13]], ["warm", [4, -1.5, 4], [7, 1.5, 13]]],
  case: [["main", [-6, -5, 0], [6, 5, 19]], ["steel", [-4, 5, 4], [4, 5.5, 16]]],
  skid: [["steel", [-11, -7, 3], [11, -4, 6]], ["steel", [-11, 4, 3], [11, 7, 6]], ["steel", [-11, -4, 3], [-8, 4, 6]], ["steel", [8, -4, 3], [11, 4, 6]]],
  box: [["main", [-8, -4, 0], [8, 4, 16]], ["steel", [-6, 4, 8], [6, 4.6, 14]]],
  door: [["main", [-8, -1, 0], [8, 1, 17]], ["steel", [4, 1, 7], [6, 2, 10]]],
  inner: [["steel", [-8, -1, 2], [8, 1, 14]]],
  bottom: [["main", [-9, -6, 4], [9, 6, 6.5]]],
  hinge: [["steel", [-9, -1, 6], [9, 2, 9]]],
  glass: [["steel", [-6, -1, 4], [6, 0, 13]]],
  sheet: [["steel", [-7, -5, 5], [7, 5, 6.5]]],
  machine: [["main", [-9, -5, 0], [9, 5, 5]], ["steel", [-8, -3, 9], [8, 3, 16]], ["steel", [-9, -5, 5], [-7, 5, 16]], ["steel", [7, -5, 5], [9, 5, 16]]],
};
/** Which picture a component's name takes, the more exact name first. */
const LOOKS: [RegExp, string][] = [[/bottom cover/i, "bottom"], [/top cover|roof/i, "cover"], [/core/i, "core"], [/tank/i, "tank"], [/cable/i, "cable"], [/mono/i, "mono"], [/arrester|bracket/i, "arrester"], [/inner/i, "inner"], [/door/i, "door"], [/hinge/i, "hinge"], [/glass/i, "glass"], [/skid|base/i, "skid"], [/box|body/i, "box"], [/case|panel|enclosure/i, "case"]];
export function Pic({ name, size = 28 }: { name: string; size?: number }) {
  const which = PICTURES[name] ?? PICTURES[LOOKS.find(([re]) => re.test(name))?.[1] ?? "sheet"];
  return <Sign size={size} down={5}>{which.map(([of, from, to], i) => <SignBox key={i} of={of} from={from} to={to} />)}</Sign>;
}
export const Named = ({ name, children }: { name: string; children?: ReactNode }) => <span className="thing-named"><Pic name={name} />{children ?? name}</span>;

export function Card({ title, note, end, center, children }: { title?: ReactNode; note?: ReactNode; end?: ReactNode; center?: boolean; children: ReactNode }) {
  return <section className="thing-card" data-center={center || undefined}>{title && <h3>{title}{note && <small>{note}</small>}{end && <span className="thing-end">{end}</span>}</h3>}{children}</section>;
}
export const Row = ({ kind = "even", children }: { kind?: "even" | "three" | "ring"; children: ReactNode }) => <div className="thing-row" data-kind={kind}>{children}</div>;

/** How many of how many, as a ring that closes. */
export function Ring({ value, of, words, tone = "ok" }: { value: number; of: number; words?: string; tone?: Tone }) {
  const round = 2 * Math.PI * 66, part = of > 0 ? Math.min(1, value / of) : 0;
  return (
    <div className="thing-ring" data-tone={tone}>
      <svg viewBox="0 0 160 160" aria-hidden><circle cx="80" cy="80" r="66" className="thing-rest" />{part > 0 && <circle cx="80" cy="80" r="66" className="thing-part" strokeDasharray={`${round * part} ${round}`} transform="rotate(-90 80 80)" />}</svg>
      <span><b>{f(value)}</b><small>of {f(of)}</small>{words && <small>{words}</small>}</span>
    </div>
  );
}
/** A figure against its target, as half a dial. */
export function Dial({ value, of, unit, tone }: { value: number; of: number; unit: string; tone: Tone }) {
  const round = Math.PI * 70, part = of > 0 ? Math.min(1, value / of) : 0;
  return <div className="thing-dial" data-tone={tone}><svg viewBox="0 0 170 92" aria-hidden><path d="M15 85a70 70 0 0 1 140 0" className="thing-rest" />{part > 0 && <path d="M15 85a70 70 0 0 1 140 0" className="thing-part" strokeDasharray={`${round * part} ${round}`} />}</svg><b>{f(value)}</b><small>{unit}, target {f(of)}</small></div>;
}
export interface Bar { label: string; /** Null = nothing was recorded. */ n: number | null; tone?: Tone; /** Its own target, drawn over it alone: the target of a day is not the next one's. */ target?: number | null }
/** Days side by side; `line` = a target or the usual, drawn across; the card's note names it. */
export function Bars({ rows, line, high = 120, now, unit, onPick }: { rows: readonly Bar[]; line?: number | null; high?: number; /** The one on screen. */ now?: number; unit: string; onPick?: (i: number) => void }) {
  const most = Math.max(...rows.map((r) => Math.max(r.n ?? 0, r.target ?? 0)), line ?? 0, 1);
  return (
    <div className="thing-bars" style={{ "--high": `${high}px` } as CSSProperties} data-many={rows.length > 10 || undefined}>
      {!!line && <em style={{ insetBlockEnd: 24 + (line / most) * high }} />}
      {rows.map((r, i) => {
        const inside = <>{!!r.target && <em style={{ insetBlockEnd: 24 + (r.target / most) * high }} />}<b>{r.n === null ? "–" : f(r.n)}</b><i style={{ blockSize: r.n ? Math.max(3, (r.n / most) * high) : 0 }} /><small>{r.label}</small></>;
        return onPick ? <button type="button" key={i} data-tone={r.tone} data-now={i === now || undefined} aria-label={`${r.label}: ${r.n === null ? "nothing recorded" : `${f(r.n)} ${unit}`}`} onClick={() => onPick(i)}>{inside}</button> : <span key={i} data-tone={r.tone} data-now={i === now || undefined}>{inside}</span>;
      })}
    </div>
  );
}
export interface Lying { key: string; label: ReactNode; n: number; tone?: Tone; says?: ReactNode; /** Hatched: how long is not known. */ open?: boolean }
/** Names one under the other, each with its bar. */
export function LyingRows({ rows, wide, least = 1 }: { rows: readonly Lying[]; /** Room for longer names. */ wide?: boolean; /** What a full bar stands for at least, so one day does not look like a month. */ least?: number }) {
  const most = Math.max(...rows.map((r) => r.n), least);
  return <div className="thing-lying" data-wide={wide || undefined} data-look-list="">{rows.map((r) => <div key={r.key} data-tone={r.tone}><span>{r.label}</span><i>{r.open ? <u data-open="" /> : <u style={{ inlineSize: `${(r.n / most) * 100}%` }} />}</i><b>{r.says ?? f(r.n)}</b></div>)}</div>;
}
/** An order by its BoM, its number small under it. */
export function OrderOf({ bom, mo, href }: { bom: string; mo: string; href: string }) {
  const n = mo.replace(/^.*\/MO\//, "");
  return <OrderName bom={bom} mo={n} href={href} />;
}
export interface GridRow { key: string; name: string; need: number; cells: (number | null)[]; /** The column it is held at. */ hold: number | null }
/** Every part at every station: a cell fills up with the units done there; the one that holds the order stands in red
 *  with its own mark. `onHold` = a press on a cell that is not full. */
export function StationGrid({ of, columns, rows, main, onCell }: { of: number; columns: string[]; rows: readonly GridRow[]; /** The row that holds the order. */ main: string | null; onCell?: (row: GridRow, column: number) => void }) {
  return (
    <div className="thing-grid" role="table" aria-label="Every part at every station" style={{ "--cols": columns.length } as CSSProperties}>
      <div role="row"><span role="columnheader"><span className="hd-sr">Part</span></span>{columns.map((c) => <small role="columnheader" key={c}>{c}</small>)}</div>
      {rows.map((r) => (
        <div role="row" key={r.key}>
          <span role="rowheader" className="thing-named"><Pic name={r.name} />{r.name}{r.need !== of && <small>of {f(r.need)}</small>}</span>
          {r.cells.map((n, i) => {
            if (n === null) return <span role="cell" key={i} data-none="" aria-label={`${r.name} is not made at ${columns[i].toLowerCase()}`} />;
            const hold = r.hold === i, style = { "--part": `${r.need ? Math.min(1, n / r.need) * 100 : 100}%` } as CSSProperties, words = `${r.name}, ${columns[i].toLowerCase()}: ${f(n)} of ${f(r.need)}${hold ? ", held here" : ""}`;
            return <span role="cell" key={i}>{hold && onCell ? <button type="button" className="thing-cell" data-hold={r.key === main ? "main" : ""} style={style} aria-label={`${words}. Record it`} onClick={() => onCell(r, i)}><b>{f(n)}</b></button> : <span className="thing-cell" data-hold={hold ? (r.key === main ? "main" : "") : undefined} data-zero={n === 0 || undefined} style={style} aria-label={words}><b>{f(n)}</b></span>}</span>;
          })}
        </div>
      ))}
    </div>
  );
}
/** What each order still misses: a small column for each component, filled as far as it is done. */
export function Misses({ columns, rows }: { columns: { key: string; label: string }[]; rows: { key: string; name: ReactNode; cells: ({ done: number; need: number; hold: boolean } | null)[] }[] }) {
  return (
    <div className="thing-misses" data-look-list="" style={{ "--cols": columns.length } as CSSProperties}>
      <span />{columns.map((c) => <small key={c.key}><Pic name={c.label} size={30} />{c.label}</small>)}
      {rows.map((r) => <Fragment key={r.key}><span>{r.name}</span>{r.cells.map((c, i) => (c ? <i key={i} data-hold={c.hold || undefined}><u style={{ blockSize: `${c.need ? Math.min(1, c.done / c.need) * 100 : 0}%` }} /><b>{f(c.done)}<small>/{f(c.need)}</small></b></i> : <i key={i} data-none="" />))}</Fragment>)}
    </div>
  );
}
