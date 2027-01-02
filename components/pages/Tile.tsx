"use client";

import type { CSSProperties, ReactNode } from "react";
import { PartSign, type PartDrawing } from "@/components/pages/PartSign";
import { formatFigure } from "@/lib/domain/format";

// Cards of different sizes with one drawing each, and the drawings they hold (#1343): a small part of ours until the
// library brings its own (Tiles in Hadi). Their look is in ahead.css; every drawing says its figures in words beside it.

export const Tiles = ({ label, children }: { label: string; children: ReactNode }) => <section className="tiles-room" aria-label={label}><div className="tiles">{children}</div></section>;

/** `size`: tall = two rows high, wide = two columns, small = a quarter of the row. `asks` = something here waits for an answer. */
export function Tile({ title, note, size, asks = false, sign, figure, foot, action, children }: { title: string; note?: ReactNode; size?: "tall" | "wide" | "small"; asks?: boolean; /** Its drawing, beside its name. */ sign?: PartDrawing | null; /** The one large figure, with what it counts. */ figure?: { value: string; of: string; tone?: "danger" }; foot?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <article className="tile" data-size={size} data-asks={asks || undefined}>
      <header><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{sign && size !== "tall" && <PartSign of={sign} size={44} />}</header>
      {figure && <div className="tile-figure" data-tone={figure.tone}><p><b>{figure.value}</b><span>{figure.of}</span></p>{sign && <PartSign of={sign} size={104} />}</div>}
      {children}
      {(foot || action) && <footer><span>{foot}</span>{action}</footer>}
    </article>
  );
}

const share = (n: number, most: number) => `${most > 0 ? Math.max(n > 0 ? 3 : 0, Math.min(100, (n / most) * 100)) : 0}%`;

/** Names with a lying bar each. */
export function TileBars({ items, tone, says = formatFigure, most: full }: { items: readonly { label: ReactNode; key: string; value: number; quiet?: boolean }[]; tone: "danger" | "warning" | "brand"; says?: (n: number) => string; /** Where a bar is full: 1 for shares; else the largest. */ most?: number }) {
  const most = full ?? Math.max(0, ...items.map((x) => x.value));
  return <ul className="tile-bars" data-tone={tone}>{items.map((x) => <li key={x.key} data-quiet={x.quiet || undefined}><span>{x.label}</span><i aria-hidden><u style={{ inlineSize: share(x.value, most) }} /></i><b>{says(x.value)}</b></li>)}</ul>;
}

/** Half a ring filled as far as a share came. */
export function Gauge({ share: s, color, says, children }: { share: number | null; color: string; /** The share in words, where a page says it in its own. */ says?: string; children?: ReactNode }) {
  const arc = "M 14 76 A 62 62 0 0 1 138 76", at = s === null ? 0 : Math.max(0, Math.min(1, s));
  return (
    <div className="tile-gauge" style={{ "--gauge": color } as CSSProperties}>
      <svg viewBox="0 0 152 88" aria-hidden><path d={arc} pathLength={100} />{at > 0 && <path data-on d={arc} pathLength={100} strokeDasharray={`${at * 100} 200`} />}</svg>
      <b>{says ?? (s === null ? "–" : `${Math.floor(s * 100)}%`)}</b>
      {children}
    </div>
  );
}

/** One slot each: what came filled, what is owed an open one, what is not due yet a quiet one. */
export function Slots({ filled, owed, later = 0 }: { filled: number; owed: number; later?: number }) {
  return <div className="tile-slots" aria-hidden>{[...Array(filled).fill("in"), ...Array(owed).fill("owed"), ...Array(later).fill("later")].map((s: string, i) => <i key={i} data-is={s} />)}</div>;
}

/** Days side by side, each figure over its bar; a line across at what the day is held against: its target, the usual. */
export function DayBars({ days }: { days: readonly { day: string; value: number | null; low?: boolean; line?: number }[] }) {
  const top = Math.max(1, ...days.flatMap((x) => [x.value ?? 0, x.line ?? 0]));
  return (
    <ol className="tile-days">
      {days.map((x, i) => <li key={x.day} data-now={i === days.length - 1 || undefined} data-low={x.low || undefined} data-line={x.line ? "" : undefined} style={{ "--line": x.line ? x.line / top : 0 } as CSSProperties}><b>{x.value === null ? "–" : formatFigure(x.value)}</b><i aria-hidden><u style={{ blockSize: share(x.value ?? 0, top) }} /></i><span>{Number(x.day.slice(8))}</span></li>)}
    </ol>
  );
}

/** How far something has got: what it is, its two figures, a lying bar and a few words under it. */
export const TileShare = ({ label, done, of, says }: { label: ReactNode; done: number; of: number; says: ReactNode }) => (
  <div className="tile-share"><p><span>{label}</span><b>{formatFigure(done)} of {formatFigure(of)}</b></p><i aria-hidden><u style={{ inlineSize: share(done, of) }} /></i><small>{says}</small></div>
);
