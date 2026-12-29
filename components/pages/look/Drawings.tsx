"use client";

import { useState, type CSSProperties } from "react";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { targetSaid } from "@/lib/domain/dayTargets";
import type { Glance, LookDays, LookList } from "@/lib/domain/look";

// The small drawings of a look (#1355): a ring, an order's way through its stations, the last days, the parts of what is
// left, figures against their target, and the row on its photo. Colours are Hadi's; every figure is written beside its mark.

const css = (x: Record<string, string | number>) => x as CSSProperties;
/** A figure in the room of a mark: 1,402 as 1.4k. Cut and not rounded up, so that 1,999 of 2,000 never reads as full. */
const brief = (n: number) => (n >= 10_000 ? `${Math.floor(n / 1000)}k` : n >= 1000 ? `${Math.floor(n / 100) / 10}k` : formatFigure(Math.floor(n)));

export function Ring({ of: r }: { of: NonNullable<Glance["ring"]> }) {
  const share = r.of > 0 ? Math.min(1, r.done / r.of) : 0, round = 2 * Math.PI * 26;
  return (
    <span className="look-ring" data-full={share >= 1 || undefined}>
      <svg viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="26" /><circle data-done cx="32" cy="32" r="26" strokeDasharray={`${share * round} ${round}`} /></svg>
      <span><b>{brief(r.done)}</b><small>of {brief(r.of)}</small></span>
    </span>
  );
}

/** An order's components down, its stations across: a full stop is done, a filled part is on its way, the red one holds. */
export function Road({ of: r }: { of: NonNullable<Glance["road"]> }) {
  return (
    <div className="look-road" style={css({ "--stops": r.stages.length })}>
      <div data-head><span />{r.stages.map((s) => <small key={s}>{s}</small>)}</div>
      {r.rows.map((c) => (
        <div key={c.name} data-worst={c.worst || undefined}>
          <span>{c.name}</span>
          {c.cells.map((x, i) => (x ? <i key={r.stages[i]} data-full={x.done >= x.need || undefined} data-none={x.done <= 0 || undefined} data-holds={x.holds || undefined} style={css({ "--done": `${Math.round((x.done / x.need) * 100)}%` })}><b>{brief(x.done)}</b></i> : <i key={r.stages[i]} data-off aria-hidden />))}
        </div>
      ))}
      {r.more > 0 && <small>{formatFigure(r.more)} more component{r.more === 1 ? "" : "s"}</small>}
    </div>
  );
}

/** The last days as bars, the day asked last. The dashed line is the usual day or the target, each day's own where the days have theirs. */
export function Days({ of: d, small = false, says = true }: { of: LookDays; /** Several stand under each other. */ small?: boolean; /** It says what its line is: once is enough. */ says?: boolean }) {
  const own = d.days.some((x) => x.target), said = d.mark && ((own && targetSaid(d.days.map((x) => x.target))) || `${d.mark.label}, ${formatFigure(d.mark.value)}${d.percent ? "%" : ""}`);
  const most = Math.max(1, d.mark?.value ?? 0, ...d.days.map((x) => Math.max(x.n ?? 0, x.target ?? 0))), high = (n: number) => Math.round((n / most) * 100) / 100;
  return (
    <figure className="look-days" data-small={small || undefined}>
      <figcaption>{d.label}{says && said && <>. The dashed line: {said}</>}</figcaption>
      <div>
        {d.mark && !own && <span data-mark style={css({ "--at": high(d.mark.value) })} aria-hidden />}
        {d.days.map((x, i) => {
          const held = x.target ?? d.mark?.value ?? null, tone = x.n === null || !held ? undefined : x.n < held / 2 ? "danger" : x.n >= held ? "success" : "warning";
          return (
            <span key={x.day} data-now={i === d.days.length - 1 || undefined} data-tone={tone}>
              {own && x.target ? <span data-mark style={css({ "--at": high(x.target) })} aria-hidden /> : null}
              <b>{x.n === null ? "–" : brief(x.n)}</b>
              <i style={css({ "--high": high(x.n ?? 0) })}>{x.mine ? <i style={css({ "--high": Math.min(1, x.mine / Math.max(1, x.n ?? 1)) })} /> : null}</i>
              <small>{formatDayShort(x.day).split(" ")[0]}</small>
            </span>
          );
        })}
      </div>
    </figure>
  );
}

export function Shares({ of: s }: { of: NonNullable<Glance["shares"]> }) {
  const all = s.of.reduce((n, x) => n + x.n, 0) || 1;
  return (
    <figure className="look-shares">
      <figcaption>{s.label}</figcaption>
      <div aria-hidden>{s.of.map((x, i) => <i key={x.label} style={css({ flexGrow: x.n / all, "--step": i })} />)}</div>
      <ul>{s.of.map((x, i) => <li key={x.label}><i aria-hidden style={css({ "--step": i })} />{x.label} <b>{formatFigure(x.n)}</b></li>)}</ul>
    </figure>
  );
}

export function Bars({ of: b }: { of: LookList }) {
  const most = Math.max(1, ...b.items.map((x) => Math.max(x.n, x.of ?? x.all ?? 0)));
  return (
    <figure className="look-bars">
      <figcaption>{b.label}</figcaption>
      <ul>{b.items.map((x) => (
        <li key={`${x.name}|${x.sub ?? ""}`} data-tone={x.of === null ? undefined : x.n >= x.of ? "success" : x.n < x.of / 2 ? "danger" : "warning"}>
          <span>{x.name}{x.sub && <small>{x.sub}</small>}</span><i aria-hidden style={css({ "--wide": `${Math.round((x.n / (b.share && x.all ? x.all : most)) * 100)}%`, ...(x.of === null ? {} : { "--to": `${Math.round((x.of / most) * 100)}%` }) })} data-to={x.of === null ? undefined : ""} /><b>{formatFigure(x.n)}{(x.of ?? x.all) === undefined || (x.of === null && !x.all) ? "" : <small> of {formatFigure(x.of ?? x.all ?? 0)}</small>}</b>
        </li>
      ))}</ul>
      {!!b.more && <small>{formatFigure(b.more)} more</small>}
    </figure>
  );
}

/** The card's inner width, and the room its photo takes: a row's own band is brought nearer. */
const WIDE = 374, HIGH = 156, NEAR = 1.7;
/** The paper the row came from, upright, on the row where the reader said where it stands; else from its head. */
export function PhotoBand({ of: p }: { of: NonNullable<Glance["photo"]> }) {
  const [own, setOwn] = useState<{ w: number; h: number } | null>(null), [gone, setGone] = useState(false);
  if (gone) return null;
  const side = p.turn % 180 !== 0, band = p.bottom > p.top, k = own ? (WIDE / (side ? own.h : own.w)) * (band ? NEAR : 1) : 0, high = own ? (side ? own.w : own.h) * k : 0;
  const from = band ? Math.min(Math.max(0, high - HIGH), Math.max(0, ((p.top + p.bottom) / 2) * high - HIGH / 2)) : 0;
  return (
    <div className="look-photo" style={css({ blockSize: own ? Math.min(HIGH, high) : HIGH })}>
      <div style={own ? { width: (side ? own.h : own.w) * k, height: high, top: -from } : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper behind the account's own right, not a picture of the site */}
        <img src={p.url} alt="The paper it came from" onError={() => setGone(true)} onLoad={(e) => setOwn({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={own ? { width: own.w * k, height: own.h * k, transform: `translate(-50%, -50%) rotate(${p.turn}deg)` } : { visibility: "hidden" }} />
        {band && own && <i style={{ top: `${p.top * 100}%`, height: `${(p.bottom - p.top) * 100}%` }} />}
      </div>
    </div>
  );
}
