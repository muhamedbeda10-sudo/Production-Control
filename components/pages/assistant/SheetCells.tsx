"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { Loading } from "hadi-ui";
import type { CellSeen, SheetSeen } from "@/lib/domain/assistant/answer";
import "./madeFile.css";

const SheetCharts = dynamic(() => import("./Chart").then((m) => m.SheetCharts), { ssr: false, loading: () => <Loading rows={5} label="Drawing the chart" /> });

/** A column of so many letters in pixels, as Excel draws it, and the room of the row numbers. */
const wideOf = (w: number): number => Math.round(Math.min(60, w) * 7 + 5), NUMS = 34;
/** A sheet wider than the chat is drawn smaller, as long as it can still be read; what is left is scrolled to. */
const SMALLEST = 0.75;

/** A text runs on over the empty cells beside it, as in Excel. */
function spread(row: readonly (CellSeen | null)[], widths: readonly number[]): (CellSeen | null)[] {
  const out = [...row];
  row.forEach((c, x) => {
    if (!c || !out[x] || c.wide || !c.t || c.align === "right" || c.align === "center" || !/\p{L}/u.test(c.t)) return;
    let over = 1;
    for (let room = widths[x]; room < c.t.length * 7 + 10 && x + over < row.length; over++) { const next = out[x + over]; if (!next || next.t || next.fill || next.wide) break; room += widths[x + over]; }
    if (over > 1) { out[x] = { ...c, wide: over }; for (let k = 1; k < over; k++) out[x + k] = null; }
  });
  return out;
}

/** Cells of a sheet as Excel shows them, with its letters, its row numbers and its charts (#1419). A sheet of Excel is
 *  white in the dark too. */
export function SheetCells({ s, whole }: { s: SheetSeen; /** over the whole screen */ whole?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0);
  useEffect(() => { const seen = new ResizeObserver(([e]) => setRoom(e.contentRect.width)); seen.observe(box.current!); return () => seen.disconnect(); }, []);
  // a file made before this release kept no widths
  const count = Math.max(1, ...s.rows.map((r) => r.length)), cols = s.cols ?? Array.from({ length: count }, (_, i) => ({ n: String.fromCharCode(65 + (i % 26)), w: 14 })), widths = cols.map((c) => wideOf(c.w)), all = widths.reduce((a, b) => a + b, NUMS);
  const zoom = room ? Math.min(1, Math.max(SMALLEST, room / all)) : 1, last = widths.length - 1;
  return <>
    <div className="made-file-sheet new-scroll" ref={box} data-whole={whole || undefined} dir={s.rtl ? "rtl" : "ltr"} tabIndex={0} role="region" aria-label={whole ? s.name : `The first cells of ${s.name}`}>
      <table style={{ zoom, inlineSize: Math.max(all, room / zoom) } as CSSProperties}>
        <colgroup><col style={{ inlineSize: NUMS }} />{widths.map((w, i) => <col key={i} style={i === last ? undefined : { inlineSize: w }} />)}</colgroup>
        <thead aria-hidden><tr><th />{cols.map((c, i) => <th key={i}>{c.n}</th>)}</tr></thead>
        <tbody>{s.rows.map((r, y) => (
          <tr key={y}><th aria-hidden>{s.nums?.[y] ?? y + 1}</th>{spread(r, widths).map((c, x) => c && (
            <td key={x} colSpan={c.wide} style={{ background: c.fill && `#${c.fill}`, color: c.ink && `#${c.ink}`, fontWeight: c.bold ? 600 : undefined, textAlign: whole && c.wide && c.wide > 4 ? "start" : c.align }}><bdi>{c.t}</bdi></td>
          ))}</tr>
        ))}</tbody>
      </table>
    </div>
    {!!s.drawn?.length && <SheetCharts charts={s.drawn} />}
  </>;
}
