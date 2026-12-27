import type { CSSProperties } from "react";
import { ChartColumn } from "lucide-react";
import type { SheetSeen } from "@/lib/domain/assistant/answer";
import "./madeFile.css";

/** Cells of a sheet in their own colours. A sheet of Excel is white in the dark too. */
export function SheetCells({ s, whole }: { s: SheetSeen; /** over the whole screen */ whole?: boolean }) {
  return <>
    <div className="made-file-sheet new-scroll" data-whole={whole || undefined} dir={s.rtl ? "rtl" : "ltr"} tabIndex={0} role="region" aria-label={whole ? s.name : `The first cells of ${s.name}`}>
      <table><tbody>{s.rows.map((r, y) => (
        <tr key={y}>{r.map((c, x) => c && (
          <td key={x} colSpan={c.wide} style={{ background: c.fill && `#${c.fill}`, color: c.ink && `#${c.ink}`, fontWeight: c.bold ? 600 : undefined, textAlign: whole && c.wide && c.wide > 4 ? "start" : c.align, maxInlineSize: c.wide ? c.wide * 200 : undefined } as CSSProperties}><bdi>{c.t}</bdi></td>
        ))}</tr>
      ))}</tbody></table>
    </div>
    {(s.charts.length > 0 || s.more) && <p className="made-file-note">{s.charts.length > 0 && <><ChartColumn size={14} aria-hidden /> <span dir="auto">{s.charts.join(" · ")}</span></>}{s.more && <span>The rest is in the file.</span>}</p>}
  </>;
}
