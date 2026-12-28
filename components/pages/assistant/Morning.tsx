"use client";

import type { MorningShown } from "@/lib/domain/notices";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import "./morning.css";

// The morning's summary in one drawing (#1430): each line beside its target, who is late, whose paper is missing.

const NONE = { paper: "Painting paper missing", off: "Painting rows taken off", work: "No painting recorded", unread: "Could not be read" } as const;

export default function Morning({ of: m }: { of: MorningShown }) {
  const most = Math.max(1, ...(m.late?.first ?? []).map((o) => o.daysLate));
  return (
    <section className="new-morning" aria-label="The morning's summary" dir="ltr">
      <header><b>Made on {formatDayShort(m.day)}</b><span>of the target</span></header>
      <ul>{m.lines.map((l) => (
        <li key={l.line}>
          <b>{l.line}</b>
          {l.none ? <em>{NONE[l.none]}</em> : <Bar part={l.target ? l.made / l.target : 0} tone={l.target && l.made >= l.target ? "met" : "short"} />}
          <span>{l.none ? "–" : formatFigure(l.made)}{l.target ? <small> / {formatFigure(l.target)}</small> : null}</span>
        </li>
      ))}</ul>
      {m.late && <>
        <header><b>Late orders</b><strong data-left={m.late.count || undefined}>{m.late.count ? formatFigure(m.late.count) : "None"}</strong></header>
        {m.late.first.length > 0 && <ul data-of="late">{m.late.first.map((o) => (
          <li key={`${o.line} ${o.mo}`}>
            <b>{o.bom}{o.bom !== o.mo && <small>{o.mo}</small>}</b>
            <Bar part={o.daysLate / most} tone="late" />
            <span>{formatFigure(o.daysLate)} d</span>
          </li>
        ))}</ul>}
        {m.late.count > m.late.first.length && <p>and {formatFigure(m.late.count - m.late.first.length)} more</p>}
      </>}
      {m.owed && <>
        <header><b>Papers of {formatDayShort(m.owed.day)}</b><strong data-left={m.owed.missing.count || undefined}>{m.owed.missing.none ? "None recorded yet" : m.owed.missing.count ? `${formatFigure(m.owed.missing.count)} missing` : m.owed.missing.awaited ? `${formatFigure(m.owed.missing.awaited)} still to come` : "All in"}</strong></header>
        {!m.owed.missing.none && m.owed.missing.count > 0 && <div>{m.owed.missing.named.map((x) => <span key={x} dir="auto">{x}</span>)}</div>}
      </>}
    </section>
  );
}

const Bar = ({ part, tone }: { part: number; tone: "met" | "short" | "late" }) => <i aria-hidden data-tone={tone}><i style={{ inlineSize: `${Math.min(100, part * 100)}%` }} /></i>;
