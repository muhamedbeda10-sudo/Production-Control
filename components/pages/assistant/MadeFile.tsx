"use client";

import { useState } from "react";
import { Segmented } from "hadi-ui";
import type { Given } from "@/lib/domain/assistant/answer";
import ReportFile from "./ReportFile";
import { SheetCells } from "./SheetCells";

// An Excel file the assistant made (#1384): one frame with its name, its sheets and its charts in their own colours, so
// that the person sees its shape and asks for a change before opening it.

export default function MadeFile({ href, title, sheets }: Extract<Given, { kind: "made" }>) {
  const [at, setAt] = useState(0), s = sheets[at];
  return (
    <div className="made-file made-file-framed">
      <ReportFile href={href} title={title} note={sheets.length > 1 ? "Several sheets" : ""} sheets={sheets} />
      {sheets.length > 1 && <Segmented label="Sheet" value={String(at)} onChange={(v) => setAt(Number(v))} options={sheets.map((x, i) => ({ value: String(i), label: x.name }))} />}
      {s && <SheetCells key={at} s={s} />}
      {s && (s.more || s.charts.length > (s.drawn?.length ?? 0)) && <p className="made-file-note">These are its first rows. Open it to see the whole sheet.</p>}
    </div>
  );
}
