"use client";

import { useState, type CSSProperties } from "react";
import { ChartColumn } from "lucide-react";
import { Segmented } from "hadi-ui";
import type { Given, SheetSeen } from "@/lib/domain/assistant/answer";
import ReportFile from "./ReportFile";
import "./madeFile.css";

// An Excel file the assistant made (#1384): its first cells in their own colours, so that the person sees its shape and
// asks for a change before opening it. A sheet of Excel is white in the dark too.

export default function MadeFile({ href, title, sheets }: Extract<Given, { kind: "made" }>) {
  const [at, setAt] = useState(0), s = sheets[at];
  return (
    <div className="made-file">
      <ReportFile href={href} title={title} note={sheets.length > 1 ? "Several sheets" : ""} />
      {sheets.length > 1 && <Segmented label="Sheet" value={String(at)} onChange={(v) => setAt(Number(v))} options={sheets.map((x, i) => ({ value: String(i), label: x.name }))} />}
      {s && <Corner s={s} />}
    </div>
  );
}

function Corner({ s }: { s: SheetSeen }) {
  return <>
    <div className="made-file-sheet new-scroll" dir={s.rtl ? "rtl" : "ltr"} tabIndex={0} role="region" aria-label={`The first cells of ${s.name}`}>
      <table><tbody>{s.rows.map((r, y) => (
        <tr key={y}>{r.map((c, x) => c && (
          <td key={x} colSpan={c.wide} style={{ background: c.fill && `#${c.fill}`, color: c.ink && `#${c.ink}`, fontWeight: c.bold ? 600 : undefined, textAlign: c.align } as CSSProperties}><bdi>{c.t}</bdi></td>
        ))}</tr>
      ))}</tbody></table>
    </div>
    {(s.charts.length > 0 || s.more) && <p className="made-file-note">{s.charts.length > 0 && <><ChartColumn size={14} aria-hidden /> <span dir="auto">{s.charts.join(" · ")}</span></>}{s.more && <span>The rest is in the file.</span>}</p>}
  </>;
}
