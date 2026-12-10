"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysISO, clampISO, daysBetweenISO, fitSlicerTicks, slicerTicks, type SlicerPreset } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { TableExport } from "@/components/TableExport";
import { PhoneFold } from "@/components/FilterControls";
import { LiftedBar } from "@/components/LiftedBar";

// The one date filter of the app, small enough to sit in any filter bar:
// the period as one pick list — Today, Yesterday, Last 7 days… — that opens
// when the pointer rests on it (or on a click / tap), then a calendar button
// that opens the timeline under it: a strip of the days with a handle at each
// end of the period — drag one, or click the strip to move the nearer handle.
// "day" mode (the shift log) is the day itself, typed or picked, with ‹ › to
// step it — no quick list and no timeline.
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
const CLOSE_MS = 180; // the pointer may cross the gap between the button and its list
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

/** Closes on a click outside `ref`, or on Escape. */
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  }, [open, ref, close]);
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
  const span = Math.max(1, daysBetweenISO(min, max));
  const isAll = from === null || to === null;
  const propA = isAll ? min : clampISO(from!, min, max);
  const propB = isAll ? max : clampISO(mode === "day" ? from! : to!, min, max);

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
  const period = a === b ? formatDate(a) : `${formatDate(a)} → ${formatDate(b)}`;
  const rangeText = showAll ? allLabel ?? "" : a === b ? period : `${period} · ${days} days`;
  const buttonText = showAll ? allLabel : activePreset?.label ?? period;

  // ---- the quick picks: a list that opens under the pointer
  const ids = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState(false);
  const [timeline, setTimeline] = useState(false);
  const closeT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdMenu = () => { if (closeT.current) clearTimeout(closeT.current); closeT.current = null; };
  const openMenu = () => { holdMenu(); setTimeline(false); setMenu(true); };
  const leaveMenu = () => { holdMenu(); closeT.current = setTimeout(() => setMenu(false), CLOSE_MS); };
  useEffect(() => holdMenu, []);
  const closeAll = useCallback(() => { setMenu(false); setTimeline(false); }, []);
  useDismiss(menu || timeline, wrap, closeAll);
  const pick = (f: string | null, t: string | null) => { setMenu(false); onChange(f, t); };

  // ‹ › step a day (day mode)
  const step = (dir: -1 | 1) => {
    const d = addDaysISO(a, dir);
    if (d > max || d < min) return;
    onChange(d, d);
  };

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
    // one day (the shift log): the day itself, typed or picked, and ‹ › to step it — no quick list
    mode === "day" ? (
      <span className="date-period no-print inline-flex items-center gap-1 min-w-0 max-sm:flex-1 max-sm:basis-44">
        <button type="button" className="icon-btn shrink-0" onClick={() => step(-1)} disabled={a <= min} aria-label="Previous day" title="Previous day">
          <ChevronLeft size={15} />
        </button>
        <input
          type="date" className="ctl date-day max-sm:flex-1" min={min} max={max} value={a} required
          aria-label={label ?? "Day"} title={formatDate(a)}
          onChange={(e) => { const d = e.target.value; if (d && d >= min && d <= max) onChange(d, d); }}
        />
        <button type="button" className="icon-btn shrink-0" onClick={() => step(1)} disabled={b >= max} aria-label="Next day" title="Next day">
          <ChevronRight size={15} />
        </button>
      </span>
    ) :
    <span ref={wrap} className="date-period no-print relative inline-flex items-center gap-1 min-w-0 max-sm:flex-1 max-sm:basis-44">
      {/* the pointer opens it on a mouse only: a tap is the button's click */}
      <span
        className="relative min-w-0 max-sm:flex-1"
        onPointerEnter={(e) => { if (e.pointerType === "mouse") openMenu(); }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") leaveMenu(); }}
      >
        <button
          type="button"
          className="ctl date-period-btn inline-flex items-center gap-1.5 max-w-full max-sm:w-full"
          aria-expanded={menu} aria-controls={menu ? `${ids}-menu` : undefined}
          onClick={() => (menu ? setMenu(false) : openMenu())}
          title={rangeText}
        >
          {label && <span className="text-muted font-semibold shrink-0">{label}:</span>}
          <span className="truncate tabnum">{buttonText}</span>
          <ChevronDown size={14} className="shrink-0 ms-auto text-muted" aria-hidden />
        </button>
        {menu && (
          <div id={`${ids}-menu`} role="group" aria-label="Quick dates" className="nav-drop nav-drop-left menu-panel absolute start-0 top-[calc(100%+4px)] z-40 min-w-full w-max max-w-[calc(100vw-2rem)] bg-surface border rounded-xl p-1">
            {presets.map((p) => {
              const on = activePreset?.key === p.key;
              return (
                <button key={p.key} type="button" aria-pressed={on} className={`menu-row menu-row-sm ${on ? "menu-row-on" : ""}`} onClick={() => pick(p.from, p.to)}>
                  <Check size={13} className={on ? "" : "invisible"} aria-hidden />
                  {p.label}
                </button>
              );
            })}
            {allLabel && (
              <button type="button" aria-pressed={showAll} className={`menu-row menu-row-sm ${showAll ? "menu-row-on" : ""}`} onClick={() => pick(null, null)}>
                <Check size={13} className={showAll ? "" : "invisible"} aria-hidden />
                {allLabel}
              </button>
            )}
          </div>
        )}
      </span>
      <button
        type="button" className={`icon-btn shrink-0 ${timeline ? "icon-btn-on" : ""}`}
        onClick={() => { setMenu(false); setTimeline((v) => !v); }}
        aria-expanded={timeline} aria-controls={timeline ? `${ids}-timeline` : undefined}
        aria-label={timeline ? "Close the timeline" : "Pick any period on the timeline"}
        title={timeline ? "Close the timeline" : "Pick any period — drag a handle on the timeline"}
      >
        <CalendarRange size={15} />
      </button>

      {timeline && (
        <div
          id={`${ids}-timeline`} role="group" aria-label="Timeline"
          className="nav-drop nav-drop-left menu-panel absolute top-[calc(100%+6px)] z-40 bg-surface border rounded-xl px-3 pt-2 pb-2.5"
          style={{ left, width: `min(${PANEL_W}px, calc(100vw - ${2 * GUTTER}px))` }}
        >
          <div className="text-[13px] font-semibold tabnum mb-1" aria-live="polite">{rangeText}</div>
          <div className="relative h-7 slicer" ref={track} onClick={(e) => { if ((e.target as HTMLElement).tagName !== "INPUT") clickTrack(e.clientX); }}>
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-border" />
            {markSet.map((m) => (
              <span key={m} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-1 rounded-full bg-muted/60" style={{ left: `${pct(m)}%` }} />
            ))}
            {!showAll && (
              <div className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-brand" style={{ left: `${pct(a)}%`, width: `${Math.max(0.6, pct(b) - pct(a))}%` }} />
            )}
            <input
              type="range" min={0} max={span} value={idx(a)} aria-label="From" aria-valuetext={formatDate(a)} className="slicer-range"
              onChange={(e) => { const d = at(Number(e.target.value)); move([d > b ? b : d, b]); }}
            />
            <input
              type="range" min={0} max={span} value={idx(b)} aria-label="To" aria-valuetext={formatDate(b)} className="slicer-range"
              onChange={(e) => { const d = at(Number(e.target.value)); move([a, d < a ? a : d]); }}
            />
          </div>
          <div className="relative h-3 text-[11px] leading-3 text-muted" aria-hidden>
            {ticks.map((t) => (
              <span key={t.iso} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${t.pos * 100}%` }}>{t.label}</span>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}
