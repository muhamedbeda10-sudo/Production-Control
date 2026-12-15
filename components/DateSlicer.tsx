"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysISO, clampISO, daysBetweenISO, fitSlicerTicks, slicerTicks, stepPeriod, type SlicerPreset, formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { TableExport } from "@/components/TableExport";
import { PhoneFold } from "@/components/FilterControls";
import { LiftedBar } from "@/components/LiftedBar";
import { useDismiss } from "@/components/Popover";

// The one date filter of the app, small enough to sit in any filter bar (#842): ‹ [Mon 14 Dec] ›. The arrows step
// the period by its own length (a day, a week, a month); the button names the period and opens one panel: the quick
// picks (Today, Yesterday, This week…) over the timeline, a strip of the days with a handle at each end of the period —
// drag one, or click the strip to move the nearer handle. "day" mode (a screen of one day) has one handle.
// Days that hold data carry a dot, so an empty stretch is visible before it
// is picked. A pick on the strip is applied once the handle rests.

export interface DateSlicerProps {
  mode: "range" | "day";
  /** The selection; null = every day (only with `allLabel`). */
  from: string | null;
  to: string | null;
  /** The strip's ends. */
  min: string;
  max: string;
  presets: SlicerPreset[];
  /** Offer an "All" pick that clears the dates. */
  allLabel?: string;
  /** Days that hold data — a dot each. */
  marks?: readonly string[];
  onChange: (from: string | null, to: string | null) => void;
  /** What the period is filtering, when it is not obvious (e.g. "Due"). */
  label?: string;
  /** The control alone, to sit inside a page's own filter bar. */
  inline?: boolean;
  /** Otherwise it is a bar of its own, and the page's controls share it:
   *  before the period (the line switch), after it (the search and the
   *  filters), and at the bar's end (the views, Print …). */
  start?: React.ReactNode;
  after?: React.ReactNode;
  end?: React.ReactNode;
  /** Whether any of the `after` filters is narrowing the page — a phone
   *  folds them behind "Filters", which then reads "Filters · on". */
  afterActive?: boolean;
}

const COMMIT_MS = 350;
const GUTTER = 16; // a panel keeps this far from the screen's edges
const PANEL_W = 640; // the timeline's width, where the screen has room

/** Where a panel `width` wide goes under `anchor`: its left edge relative to
 *  the anchor, kept inside the screen. Prefers to line up with the anchor's
 *  start, else its end. */
function panelLeft(anchor: HTMLElement, width: number): number {
  const r = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const w = Math.min(width, vw - 2 * GUTTER);
  const want = r.left + w <= vw - GUTTER ? r.left : r.right - w;
  return Math.max(GUTTER, Math.min(want, vw - GUTTER - w)) - r.left;
}

export function DateSlicer(props: DateSlicerProps) {
  const { inline, start, after, end, afterActive = false } = props;
  const control = <DatePeriod {...props} />;
  if (inline) return control;
  return (
    <LiftedBar className="no-print toolbar toolbar-row date-bar">
      {start}
      {control}
      {/* a phone keeps the line and the period in sight and folds the rest */}
      {after && <PhoneFold active={afterActive}>{after}</PhoneFold>}
      <span className="ms-auto max-sm:contents sm:inline-flex flex-wrap items-center gap-2 max-w-full">{end}<TableExport /></span>
    </LiftedBar>
  );
}

function DatePeriod({ mode, from, to, min, max, presets, allLabel, marks, onChange, label }: DateSlicerProps) {
  const day = mode === "day";
  const span = Math.max(1, daysBetweenISO(min, max));
  const isAll = from === null || to === null;
  const propA = isAll ? min : clampISO(from!, min, max);
  const propB = isAll ? max : clampISO(day ? from! : to!, min, max);

  // the handles move locally while dragged; the page follows once they rest
  const [sel, setSel] = useState<[string, string]>([propA, propB]);
  const [prev, setPrev] = useState(`${propA}|${propB}|${isAll}`);
  const [dirty, setDirty] = useState(false);
  if (prev !== `${propA}|${propB}|${isAll}`) {
    setPrev(`${propA}|${propB}|${isAll}`);
    setSel([propA, propB]);
    setDirty(false);
  }
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; });
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { setDirty(false); change.current(sel[0], sel[1]); }, COMMIT_MS);
    return () => clearTimeout(t);
  }, [sel, dirty]);

  const move = (next: [string, string]) => { setSel(next); setDirty(true); };
  const idx = (iso: string) => daysBetweenISO(min, iso);
  const at = (i: number) => addDaysISO(min, Math.round(Math.max(0, Math.min(span, i))));
  const pct = (iso: string) => (idx(iso) / span) * 100;
  const [a, b] = sel;
  const showAll = isAll && !dirty;
  const activePreset = showAll ? null : presets.find((p) => p.from === a && p.to === b) ?? null;
  const days = daysBetweenISO(a, b) + 1;
  const period = formatPeriod(a, b);
  const rangeText = showAll ? allLabel ?? "" : a === b ? period : `${period} · ${days} days`;
  // the button names the period itself, never a pick's name (#842: "Mon 14 Dec", not "Last recorded day · Mon 14 Dec");
  // the pick stays lit in the panel and in the tooltip
  const buttonText = showAll ? allLabel : period;

  // ---- one panel off the button: the quick picks, then the timeline
  const ids = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const [timeline, setTimeline] = useState(false);
  const closeAll = useCallback(() => setTimeline(false), []);
  useDismiss(timeline, wrap, closeAll);
  const pick = (f: string | null, t: string | null) => { setTimeline(false); onChange(f, t); };

  // ‹ › step the period: a day, a week, a month — by its own length
  const stepTo = (dir: -1 | 1) => (showAll ? null : stepPeriod(a, b, dir, min, max));
  const step = (dir: -1 | 1) => { const n = stepTo(dir); if (n) onChange(n.from, day ? n.from : n.to); };

  // ---- the timeline under the calendar button
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    if (!timeline || !wrap.current) return;
    const place = () => wrap.current && setLeft(panelLeft(wrap.current, PANEL_W));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [timeline]);
  const track = useRef<HTMLDivElement>(null);
  const clickTrack = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const d = at(((clientX - r.left) / r.width) * span);
    if (day) { move([d, d]); return; }
    if (Math.abs(idx(d) - idx(a)) <= Math.abs(idx(d) - idx(b))) move([d > b ? b : d, d > b ? d : b]);
    else move([d < a ? d : a, d < a ? a : d]);
  };
  // the strip's width, so a phone's strip shows only the labels that fit
  const [stripW, setStripW] = useState(0);
  useLayoutEffect(() => {
    const el = track.current;
    if (!timeline || !el) return;
    setStripW(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setStripW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [timeline]);
  const ticks = useMemo(() => fitSlicerTicks(slicerTicks(min, max), stripW), [min, max, stripW]);
  const markSet = useMemo(() => (marks ? [...new Set(marks)].filter((m) => m >= min && m <= max) : []), [marks, min, max]);

  return (
    <span ref={wrap} className="date-period no-print relative inline-flex items-center gap-1 min-w-0 max-sm:flex-1 max-sm:basis-44">
      {!showAll && (
        <button type="button" className="icon-btn shrink-0" onClick={() => step(-1)} disabled={!stepTo(-1)} aria-label={day ? "Previous day" : "Previous period"} title={day ? "Previous day" : "Previous period"}>
          <ChevronLeft size={15} />
        </button>
      )}
      <button
        type="button"
        className="ctl date-period-btn inline-flex items-center gap-1.5 min-w-0 max-sm:flex-1"
        aria-expanded={timeline} aria-controls={timeline ? `${ids}-timeline` : undefined}
        onClick={() => setTimeline((v) => !v)}
        title={activePreset ? `${activePreset.label} · ${rangeText}` : rangeText}
      >
        <CalendarRange size={14} className="shrink-0 text-muted" aria-hidden />
        {label && <span className="text-muted font-semibold shrink-0">{label}:</span>}
        <span className="truncate tabnum">{buttonText}</span>
        <ChevronDown size={14} className="shrink-0 ms-auto text-muted" aria-hidden />
      </button>
      {!showAll && (
        <button type="button" className="icon-btn shrink-0" onClick={() => step(1)} disabled={!stepTo(1)} aria-label={day ? "Next day" : "Next period"} title={day ? "Next day" : "Next period"}>
          <ChevronRight size={15} />
        </button>
      )}

      {timeline && (
        <div
          id={`${ids}-timeline`} role="group" aria-label="Pick a day or a period"
          className="nav-drop nav-drop-left menu-panel absolute top-[calc(100%+6px)] z-40 bg-surface border rounded-xl px-3 pt-2 pb-2.5"
          style={{ left, width: `min(${PANEL_W}px, calc(100vw - ${2 * GUTTER}px))` }}
        >
          <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-1.5 mb-2">
            {presets.map((p) => {
              const on = activePreset?.key === p.key;
              return <button key={p.key} type="button" aria-pressed={on} className="chip-toggle" onClick={() => pick(p.from, p.to)}>{p.label}</button>;
            })}
            {allLabel && <button type="button" aria-pressed={showAll} className="chip-toggle" onClick={() => pick(null, null)}>{allLabel}</button>}
          </div>
          <div className="text-body font-semibold tabnum mb-1" aria-live="polite">{rangeText}</div>
          <div className="relative h-7 slicer" ref={track} onClick={(e) => { if ((e.target as HTMLElement).tagName !== "INPUT") clickTrack(e.clientX); }}>
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-border" />
            {markSet.map((m) => (
              <span key={m} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-1 rounded-full bg-muted/60" style={{ left: `${pct(m)}%` }} />
            ))}
            {!showAll && (
              <div className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-brand" style={{ left: `${pct(a)}%`, width: `${Math.max(0.6, pct(b) - pct(a))}%` }} />
            )}
            {day ? (
              <input
                type="range" min={0} max={span} value={idx(a)} aria-label={label ?? "Day"} aria-valuetext={formatDate(a)} className="slicer-range"
                onChange={(e) => { const d = at(Number(e.target.value)); move([d, d]); }}
              />
            ) : <>
              <input
                type="range" min={0} max={span} value={idx(a)} aria-label="From" aria-valuetext={formatDate(a)} className="slicer-range"
                onChange={(e) => { const d = at(Number(e.target.value)); move([d > b ? b : d, b]); }}
              />
              <input
                type="range" min={0} max={span} value={idx(b)} aria-label="To" aria-valuetext={formatDate(b)} className="slicer-range"
                onChange={(e) => { const d = at(Number(e.target.value)); move([a, d < a ? a : d]); }}
              />
            </>}
          </div>
          <div className="relative h-3 text-label leading-3 text-muted" aria-hidden>
            {ticks.map((t) => (
              <span key={t.iso} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${t.pos * 100}%` }}>{t.label}</span>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}
