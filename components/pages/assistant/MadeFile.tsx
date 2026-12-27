"use client";

import { useState } from "react";
import { Segmented } from "hadi-ui";
import type { Given } from "@/lib/domain/assistant/answer";
import ReportFile from "./ReportFile";
import { SheetCells } from "./SheetCells";

// An Excel file the assistant made (#1384): its first cells in their own colours, so that the person sees its shape and
// asks for a change before opening it.

export default function MadeFile({ href, title, sheets }: Extract<Given, { kind: "made" }>) {
  const [at, setAt] = useState(0), s = sheets[at];
  return (
    <div className="made-file">
      <ReportFile href={href} title={title} note={sheets.length > 1 ? "Several sheets" : ""} />
      {sheets.length > 1 && <Segmented label="Sheet" value={String(at)} onChange={(v) => setAt(Number(v))} options={sheets.map((x, i) => ({ value: String(i), label: x.name }))} />}
      {s && <SheetCells s={s} />}
    </div>
  );
}
