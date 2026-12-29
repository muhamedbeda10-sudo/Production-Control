"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Button, Link, Loading, Segmented, Select } from "hadi-ui";
import { LINE_DRAWN, PartSign, partDrawing } from "@/components/pages/PartSign";
import { photoShort } from "@/components/pages/records/Photo";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import type { FigurePanel } from "@/lib/server/panel/figure";
import type { FigureItem } from "@/lib/tracking/figureItems";
import { Card } from "./draw";

const Photo = dynamic(() => import("@/components/pages/records/Photo").then((m) => m.Photo), { ssr: false, loading: () => <Loading rows={5} /> });
const short = (mo: string) => mo.replace(/^.*\/MO\//, ""), FEW = 6, FEW_ORDERS = 3;
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

/** An item's orders, small under its name; with one order its pieces are the item's own. */
function Orders({ of, code }: { of: FigureItem; /** Said where another item has the same name. */ code: boolean }) {
  const [all, setAll] = useState(false), more = of.orders.length - FEW_ORDERS;
  return <small>{code && of.code && <>{of.code}, </>}{(all ? of.orders : of.orders.slice(0, FEW_ORDERS)).map(([mo, n], i) => <span key={mo}>{i > 0 && ", "}{mo ? <>order <Link href={traceHref({ mo, line: of.line })}>{short(mo)}</Link></> : "on no order"}{of.orders.length > 1 && !of.shared && `: ${formatFigure(n)}`}</span>)}{more > 0 && <>{" "}<button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "fewer" : `and ${many(more, "more order")}`}</button></>}</small>;
}
/** A figure stands inside its part of the bar only where it fits, on a narrow panel too; else the parts are said under the bar. */
const NARROW = 330, fits = (n: number, most: number) => (n / most) * NARROW >= 10 + formatFigure(n).length * 10;
const shiftSaid = (s: string) => s || "No shift";

/** What a figure is made of (#1441): a bar for each item, by day and night, its papers under them (a press on a part of a
 *  bar opens the paper it came on), and the recorded rows one press away. `whole` = the pieces are the figure itself. */
export function ItemsCard({ feed, whole }: { feed: FigurePanel; whole: boolean }) {
  const { rows, sums, photos, value: v } = feed, [every, setEvery] = useState(false), [listed, setListed] = useState(false), [asked, setAsked] = useState<{ id: number; key?: string; shift?: string } | null>(null), paperAt = useRef<HTMLDivElement>(null);
  const papers = sums.papers.map(([id, n]) => ({ id: Number(id), n })).filter((p) => photos[p.id]), at = papers.find((p) => p.id === asked?.id)?.id ?? papers[0]?.id;
  const items = sums.items.filter((x) => x.n > 0), most = items[0]?.n ?? 1, shown = every ? items : items.slice(0, FEW), sum = (shift: string) => items.reduce((n, x) => n + x.parts.reduce((m, p) => m + (p.shift === shift ? p.n : 0), 0), 0), day = sum("Day"), night = sum("Night"), unsaid = sum("");
  const twice = new Set(sums.items.map((x) => x.name).filter((name, i, all) => all.indexOf(name) !== i));
  // a name two papers share says nothing: they are counted then
  const names = papers.map((p) => photoShort(photos[p.id].files[0]?.name)), label = (i: number) => `${names[i] && names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : `Paper ${i + 1}`}, ${many(papers[i].n, "piece")}`, options = papers.map((p, i) => ({ value: String(p.id), label: label(i) }));
  const onIt = rows.filter((r) => r.recording === at && r.place), band = (asked?.key ? onIt.find((r) => `${r.line}|${r.item}|${r.code}` === asked.key && r.shift === asked.shift) : onIt[0])?.place ?? null;
  const open = (id: number, key: string, shift: string) => { setAsked({ id, key, shift }); paperAt.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  return (
    <Card title={whole ? `What makes the ${formatFigure(sums.pieces)}` : "The pieces behind it"} note="pieces, by item and shift">
      {!sums.rows && <p className="thing-note">No row stands behind it.</p>}
      {!whole && v && sums.rows > 0 && sums.pieces !== v.n && !(v.n === 0 && v.loose === sums.pieces) && <p className="thing-note">The report counts {v.unit === "pieces" ? formatFigure(v.n) : `${many(v.n, "whole unit")}${v.loose ? ` and ${many(v.loose, "loose piece")}` : ""}`}; the rows recorded here hold {many(sums.pieces, "piece")}.</p>}
      {!!v?.left && <p className="thing-note">The {feed.shift ? feed.shift.toLowerCase() : "day"}{feed.shift && " shift"} also has {many(v.left, "piece")} of its other parts, which this figure does not count.</p>}
      {items.length > 0 && <div className="thing-items">
        {[day, night, unsaid].filter(Boolean).length > 1 && <p className="thing-note">{day > 0 && <><i data-shift="Day" />Day</>}{night > 0 && <><i data-shift="Night" />Night</>}{unsaid > 0 && <><i data-shift="" />No shift</>}</p>}
        {shown.map((x) => { const sign = partDrawing(feed.component) ?? LINE_DRAWN[x.line], name = x.name || "No item named", tight = x.parts.length > 1 && x.parts.some((p) => !fits(p.n, most)); return (
          <div key={x.key}>
            <PartSign of={sign} size={38} /><span title={x.code && x.code !== x.name ? x.code : undefined}><b>{name}</b><Orders of={x} code={twice.has(x.name)} /></span><strong>{formatFigure(x.n)}</strong>
            <div style={{ inlineSize: `${(x.n / most) * 100}%` }}>{x.parts.map((p) => { const paper = papers.find((q) => q.id === p.recording), says = `${name}, ${shiftSaid(p.shift)}: ${formatFigure(p.n)}`, inside = fits(p.n, most) ? formatFigure(p.n) : null; return paper
              ? <button type="button" key={p.shift} data-shift={p.shift} style={{ flexGrow: p.n }} aria-pressed={asked?.key === x.key && asked.shift === p.shift} aria-label={`${says}. Open its paper`} title={`${says}. Press for its paper`} onClick={() => open(paper.id, x.key, p.shift)}>{inside}</button>
              : <span key={p.shift} role="img" aria-label={says} data-shift={p.shift} style={{ flexGrow: p.n }} title={says}>{inside}</span>; })}</div>
            {tight && <small>{x.parts.map((p) => `${shiftSaid(p.shift)} ${formatFigure(p.n)}`).join(", ")}</small>}
          </div>
        ); })}
        {items.length > FEW && <Button variant="quiet" onClick={() => setEvery(!every)}>{every ? "The most only" : `All ${formatFigure(items.length)} items`}</Button>}
        <p>{day > 0 && <span>Day <b>{formatFigure(day)}</b></span>}{night > 0 && <span>Night <b>{formatFigure(night)}</b></span>}{unsaid > 0 && <span>No shift <b>{formatFigure(unsaid)}</b></span>}<span>Total <strong>{formatFigure(sums.pieces)}</strong></span></p>
      </div>}
      {papers.length > 0 && <div className="thing-paper" ref={paperAt}>
        {papers.length === 1 ? <b>{label(0)}</b> : papers.length === 2 && options.every((o) => o.label.length < 28) ? <Segmented label="Which paper" value={String(at)} onChange={(v) => setAsked({ id: Number(v) })} options={options} /> : <Select aria-label="Which paper" value={String(at)} onChange={(e) => setAsked({ id: Number(e.target.value) })} options={options} />}
        {sums.papers.length > papers.length && <p className="thing-note">{formatFigure(papers.length)} of {many(sums.papers.length, "paper")}. The rest open from Records.</p>}
        <Photo key={at} recording={at} set={photos[at]} band={band} keepTurn={false} />
      </div>}
      {sums.rows > 0 && <Button variant="quiet" aria-expanded={listed} onClick={() => setListed(!listed)}>{listed ? "Hide the rows" : sums.rows > rows.length ? `The first ${formatFigure(rows.length)} rows` : many(sums.rows, "recorded row")}</Button>}
      {listed && <div className="thing-log">{rows.map((r) => <div key={r.id}><small>{feed.day === feed.to ? r.shift : formatDayShort(r.day)}</small><b>{formatFigure(r.pieces)}</b><span>{[r.part || "No part name", r.partsName || (r.partsNo && `part ${r.partsNo}`)].filter(Boolean).join(", ")}</span><span className="thing-note">{[r.machine, r.item, twice.has(r.item) && r.code].filter(Boolean).join(", ")}</span></div>)}</div>}
    </Card>
  );
}
