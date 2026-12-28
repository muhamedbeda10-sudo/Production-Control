"use client";

import { useState } from "react";
import { Segmented } from "hadi-ui";
import type { DeptMade, LineMade } from "@/lib/domain/assistant/answer";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import type { DeptPart } from "@/lib/tracking/deptParts";
import "./dayMade.css";

// What each department of a day made (#1425), a line at a time: the Daily Report's own figures. A department with nothing
// to show says why, so a missing paper never reads as no work.

const NONE = { paper: "Paper missing", off: "Its rows were taken off", work: "Nothing recorded" } as const;
const madeOf = (p: DeptPart): string => [p.units && formatFigure(p.units), p.pieces > 0 && `${formatFigure(p.pieces)} pcs`].filter(Boolean).join(" + ");

export default function DayMade({ day, lines }: { day: string; lines: readonly LineMade[] }) {
  const [at, setAt] = useState<ProductLine>(lines[0].line), line = lines.find((l) => l.line === at)!;
  return (
    <section className="new-day-made" aria-label="What each department made" dir="ltr">
      <header><b>Made on {formatDayShort(day)}</b>{lines.length > 1 && <Segmented label="Line" value={at} onChange={(v) => setAt(v as ProductLine)} options={lines.map((l) => ({ value: l.line, label: l.line }))} />}</header>
      <p>{LINE_NAME[at]}{line.target ? `, target ${formatFigure(line.target)} units a day` : ""}</p>
      {line.depts.map((d) => <Dept key={d.name} dept={d} />)}
    </section>
  );
}

function Dept({ dept: d }: { dept: DeptMade }) {
  const some = d.parts.filter((p) => madeOf(p)), rest = d.parts.filter((p) => !madeOf(p));
  return (
    <div>
      <h3>{d.name}{d.none && <span data-none={d.none}>{NONE[d.none]}</span>}</h3>
      {!d.none && some.length > 0 && <ul>{some.map((p) => (
        <li key={p.name}>
          <span>{p.name}</span>
          {/* the target counts whole units, so pieces alone have no bar (ADR 0129) */}
          {p.units !== null && p.target ? <i aria-hidden data-met={p.units >= p.target || undefined}><i style={{ inlineSize: `${Math.min(100, (p.units / p.target) * 100)}%` }} /></i> : <i aria-hidden data-no />}
          <b>{madeOf(p)}</b>
        </li>
      ))}</ul>}
      {!d.none && rest.length > 0 && <small>None: {rest.map((p) => p.name).join(", ")}</small>}
    </div>
  );
}
