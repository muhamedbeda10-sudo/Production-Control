import Link from "next/link";
import type { ReactNode } from "react";
import { HowCard } from "@/components/flow/HowCard";
import { PinnedTable } from "@/components/flow/PinnedTable";
import { formatFigure } from "@/lib/domain/format";
import type { BoardCell } from "@/lib/domain/orderBoard";
import type { How } from "@/lib/domain/how";
import { HELD_SHORT, segmentWord } from "@/lib/domain/orderBoard";

// The five pages' own parts (#1256; docs/design-system.md, "The five pages"): no figure is worked out here.

const share = (done: number, of: number) => ({ "--share": `${of > 0 ? Math.min(100, (done / of) * 100) : 0}%` }) as React.CSSProperties;

/** The plain ruled table of the five pages: its head over an ink rule, no frame; a wide one scrolls sideways. */
export function FlowTable({ label, className = "fl-table", pinned = false, children }: { label: string; className?: string; /** The page's main table: its head stays under the top bar while the page scrolls. */ pinned?: boolean; children: ReactNode }) {
  const table = <table className={className} data-align-off data-no-cards data-flow>{children}</table>;
  return pinned ? <PinnedTable label={label}>{table}</PinnedTable> : <div className="fl-scroll" tabIndex={0} role="region" aria-label={label}>{table}</div>;
}

/** A section's title, a few words beside it and a link at its end. */
export function FlowHead({ title, sub, end, small = false, children }: { title: string; sub?: ReactNode; end?: ReactNode; small?: boolean; children?: ReactNode }) {
  return (
    <div className="fl-head">
      {small ? <h3>{title}</h3> : <h2>{title}</h2>}
      {sub && <span className="fl-muted">{sub}</span>}
      {children}
      {end && <span className="fl-end">{end}</span>}
    </div>
  );
}

export interface FlowStep { label: string; figure: string; detail: string; link: string; href: string; done: boolean; how?: How }
/** A page's steps in order: the first one not done is amber and says where to start. */
export function StepStrip({ steps, label }: { steps: readonly FlowStep[]; label: string }) {
  const first = steps.findIndex((s) => !s.done);
  return (
    <ol className="fl-steps" aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.label} className="fl-step" data-on={i === first || undefined}>
          <span className="fl-step-top"><span>{s.label}</span>{i === first ? <span className="fl-warn">Start here</span> : s.done ? <span className="fl-made">Done</span> : null}</span>
          <span className="fl-fig-md">{s.how ? <HowCard label={s.label} how={s.how}>{s.figure}</HowCard> : s.figure}</span>
          <span className="fl-muted">{s.detail}</span>
          <Link className="fl-link" href={s.href}>{s.link}</Link>
        </li>
      ))}
    </ol>
  );
}

/** One figure over its word; `how` says how it is worked out. */
export function Figure({ value, label, tone = "", md = false, how }: { value: ReactNode; label: string; how?: How; tone?: "" | "fl-made" | "fl-warn" | "fl-late" | "fl-muted"; md?: boolean }) {
  return <div><div className={`${md ? "fl-fig-md" : "fl-fig"} ${tone}`}>{how ? <HowCard label={label[0].toUpperCase() + label.slice(1)} how={how}>{value}</HowCard> : value}</div><div className="fl-muted">{label}</div></div>;
}

/** One stage's bar: done of what it needs. */
export function StageBar({ done, of }: { done: number; of: number }) {
  return <span className="fl-stages" aria-hidden><i style={share(done, of)} /></span>;
}

/** A component of an order on one line: what is through its last stage of what is needed, over a bar with a segment per
 *  stage; the cell that holds the order names the stage. */
export function StageCell({ cell }: { cell: BoardCell | undefined }) {
  if (!cell) return <span className="fl-muted" title="Not on this order">–</span>;
  if (cell.need <= 0) return <span className="fl-muted" title="Bought outside: nothing to make here">Outside</span>;
  const words = cell.segments.map((s) => `${segmentWord(s.stage)} ${formatFigure(s.done)}`).join(", ");
  const done = cell.done >= cell.need;
  return (
    <span className="fl-cell" data-holds={cell.holds ?? undefined} data-done={done || undefined} title={`${words}, of ${formatFigure(cell.need)}`}>
      <span className="fl-cell-top"><b>{formatFigure(cell.done)}</b>/{formatFigure(cell.need)}{cell.holds && <b className="fl-warn"> {HELD_SHORT[cell.holds]}</b>}</span>
      <span className="fl-stages" aria-hidden>
        {cell.segments.map((s) => <i key={s.stage} data-last={s.stage === "Delivered" || undefined} style={share(s.done, cell.need)} />)}
      </span>
    </span>
  );
}

/** What the bars' colours mean. */
export function BarKey({ reads }: { reads: string }) {
  return (
    <div className="fl-bar fl-small fl-muted">
      <span>Each bar reads {reads}</span>
      <span className="fl-key"><i data-k="made" aria-hidden />made</span>
      <span className="fl-key"><i data-k="rest" aria-hidden />still to make</span>
      <span className="fl-key"><i data-k="holds" aria-hidden />this stage holds the order</span>
    </div>
  );
}

/** Late days in words, red. */
export const LateDays = ({ days, word = "" }: { days: number | null; word?: string }) =>
  days === null ? null : <b className="fl-late">{formatFigure(days)} day{days === 1 ? "" : "s"}{word}</b>;
