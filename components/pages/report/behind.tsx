"use client";

import { createContext, Suspense, use, type ReactNode } from "react";
import { Spark } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { FigureDays } from "@/lib/domain/reports/figureDays";

export type Behind = Promise<FigureDays | null>;
/** What stands behind the page's figures, on its way while the page is read already (lib/server/reports/figureDays.ts). */
export const BehindFigures = createContext<Behind | null>(null);

const figure = (n: number | null) => (n === null ? "–" : formatFigure(n));

function Line({ of, at, what }: { of: Behind; at: string; what: string }) {
  const d = use(of), v = d?.share[at];
  return d && v && v.filter((x) => x !== null).length > 1 ? <Spark values={v} label={`${what}, its last ${d.days.length} recorded days`} /> : null;
}
/** A share's last days, drawn once they are read. */
export function ShareDays({ at, what }: { at: string; what: string }) {
  const of = use(BehindFigures);
  return of ? <Suspense fallback={null}><Line of={of} at={at} what={what} /></Suspense> : null;
}

/** Bars standing side by side, the day on the page the full one, the target a line over them. */
function Days({ days, values, target, share }: { days: string[]; values: (number | null)[]; target?: number; share?: boolean }) {
  const top = Math.max(target ?? 0, ...values.map((v) => v ?? 0), 1e-9);
  return (
    <div className="fig-days" style={{ "--target": target ? `${(target / top) * 100}%` : undefined } as React.CSSProperties} data-target={target ? "" : undefined}>
      {values.map((v, i) => (
        <span key={days[i]} data-now={i === values.length - 1 || undefined}>
          <b>{v === null ? "–" : share ? Math.round(v * 100) : figure(v)}</b>
          <span className="fig-room"><i style={{ blockSize: `${((v ?? 0) / top) * 100}%` }} /></span>
          <small>{formatDayShort(days[i]).split(" ")[0]}</small>
        </span>))}
    </div>
  );
}
function Drawn({ of, at, kind }: { of: Behind; at: string; kind: "made" | "share" }) {
  const d = use(of), v = d?.[kind][at];
  if (!d || !v) return null;
  const target = kind === "made" ? d.target[at] : undefined, went = kind === "made" ? d.went[at] ?? [] : [], parts = kind === "made" ? d.parts[at] ?? [] : [], pieces = parts.reduce((t, w) => t + w.n, 0), most = Math.max(1, ...went.map((w) => w.n));
  return (
    <div className="fig-card">
      {v.filter((x) => x !== null).length > 1 && v.some((x) => x) && <>
        <small>{kind === "share" ? "% of the target" : d.pcs[at] ? "Pieces" : "Whole units"}, its last {d.days.length} recorded days{target ? `. The line is the target, ${figure(target)}` : ""}</small>
        <Days days={d.days} values={v} target={target} share={kind === "share"} />
      </>}
      {went.length > 0 && <small>{parts.length ? "Orders of the whole units" : "Where it went"}</small>}
      {went.map((w) => <Bar key={w.to} label={w.to} n={w.n} of={most} />)}
      {parts.length > 0 && <small>{pieces === 1 ? "The piece" : `The ${figure(pieces)} pieces`}, by part</small>}
      {parts.map((w) => <Bar key={w.to} label={w.to} n={w.n} of={parts.reduce((t, x) => Math.max(t, x.n), 1)} />)}
    </div>
  );
}
/** The body of a department figure's card. The promise is handed in: a card is drawn outside the page's own tree. */
export const figureBody = (of: Behind | null, at: string, kind: "made" | "share"): ReactNode =>
  of ? <Suspense fallback={<small>Reading its days</small>}><Drawn of={of} at={at} kind={kind} /></Suspense> : undefined;

export const Bar = ({ label, n, t, of, on }: { label: string; n: number; t?: string; of: number; on?: boolean }) => (
  <div className="fig-bar" data-on={on || undefined}><span dir="auto">{label}</span><i><u style={{ inlineSize: `${Math.max(0, Math.min(1, n / of)) * 100}%` }} /></i><b>{t ?? figure(n)}</b></div>
);
