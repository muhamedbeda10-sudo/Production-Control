"use client";

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysISO, clampISO, daysBetweenISO, monthGrid, monthTitle, pressDay, shiftMonthISO, stepPeriod, type SlicerPreset, formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate } from "@/lib/domain/format";
import { TableExport } from "@/components/TableExport";
import { PhoneFold } from "@/components/FilterControls";
import { LiftedBar, TopActions } from "@/components/LiftedBar";
import { useDismiss } from "@/components/Popover";

// The one date filter of the app, small enough to sit in any filter bar (#842): ‹ [Mon 14 Dec] ›. The arrows step
// the period by its own length (a day, a week, a month); the button names the period and opens one panel: the quick
// picks (Today, Yesterday, This week…) and a calendar (Beda 15-12): press a day, or a first and a last day for a
// period. "day" mode (a screen of one day) takes one press. Days that hold data carry a dot.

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

const GUTTER = 16; // a panel keeps this far from the screen's edges
const PANEL_W = 440; // the quick picks beside the calendar, where the screen has room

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
      {end && <span className="ms-auto max-sm:contents sm:inline-flex flex-wrap items-center gap-2 max-w-full">{end}</span>}
      <TopActions><TableExport /></TopActions>
    </LiftedBar>
  );
}

function DatePeriod({ mode, from, to, min, max, presets, allLabel, marks, onChange, label }: DateSlicerProps) {
  const day = mode === "day";
  const isAll = from === null || to === null;
  const a = isAll ? min : clampISO(from!, min, max);
  const b = isAll ? max : clampISO(day ? from! : to!, min, max);
  const activePreset = isAll ? null : presets.find((p) => p.from === a && p.to === b) ?? null;
  const days = daysBetweenISO(a, b) + 1;
  const period = formatPeriod(a, b);
  const rangeText = isAll ? allLabel ?? "" : a === b ? period : `${period} · ${days} days`;
  // the button names the period itself, never a pick's name (#842: "Mon 14 Dec", not "Last recorded day · Mon 14 Dec")
  const buttonText = isAll ? allLabel : period;

  // ---- one panel off the button: the quick picks, then a calendar (Beda 15-12: the period is his to pick, a day
  // or from–to, not walked day by day)
  const ids = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const [panel, setPanel] = useState(false);
  const [month, setMonth] = useState(b);
  const [anchor, setAnchor] = useState<string | null>(null); // a period's first press, waiting for its second
  const [hover, setHover] = useState<string | null>(null);
  const closeAll = useCallback(() => { setPanel(false); setAnchor(null); }, []);
  useDismiss(panel, wrap, closeAll);
  const open = () => { if (!panel) { setMonth(b); setAnchor(null); } setPanel((v) => !v); };
  const pick = (f: string | null, t: string | null) => { closeAll(); onChange(f, t); };
  const press = (d: string) => {
    if (day) return pick(d, d);
    const next = pressDay(anchor, d);
    if ("anchor" in next) setAnchor(next.anchor);
    else pick(next.from, next.to);
  };

  // ‹ › step the period: a day, a week, a month — by its own length
  const stepTo = (dir: -1 | 1) => (isAll ? null : stepPeriod(a, b, dir, min, max));
  const step = (dir: -1 | 1) => { const n = stepTo(dir); if (n) onChange(n.from, day ? n.from : n.to); };

  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    if (!panel || !wrap.current) return;
    const place = () => wrap.current && setLeft(panelLeft(wrap.current, PANEL_W));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [panel]);
  const markSet = useMemo(() => new Set(marks ?? []), [marks]);
  // the days lit: the period on screen, or the one being picked (its first press to the day under the pointer)
  const lit = anchor ? (hover && hover < anchor ? [hover, anchor] : [anchor, hover && hover > anchor ? hover : anchor]) : isAll ? null : [a, b];
  const weeks = monthGrid(month);
  const canBack = addDaysISO(`${month.slice(0, 8)}01`, -1) >= min;
  const canOn = shiftMonthISO(month, 1) <= max;

  return (
    <span ref={wrap} className="date-period no-print relative inline-flex items-center gap-1 min-w-0 max-sm:flex-1 max-sm:basis-44">
      {!isAll && (
        <button type="button" className="icon-btn shrink-0" onClick={() => step(-1)} disabled={!stepTo(-1)} aria-label={day ? "Previous day" : "Previous period"} title={day ? "Previous day" : "Previous period"}>
          <ChevronLeft size={15} />
        </button>
      )}
      <button
        type="button"
        className="ctl date-period-btn inline-flex items-center gap-1.5 min-w-0 max-sm:flex-1"
        aria-expanded={panel} aria-controls={panel ? `${ids}-panel` : undefined}
        onClick={open}
        title={activePreset ? `${activePreset.label} · ${rangeText}` : rangeText}
      >
        <CalendarRange size={14} className="shrink-0 text-muted" aria-hidden />
        {label && <span className="text-muted font-semibold shrink-0">{label}:</span>}
        <span className="truncate tabnum">{buttonText}</span>
        <ChevronDown size={14} className="shrink-0 ms-auto text-muted" aria-hidden />
      </button>
      {!isAll && (
        <button type="button" className="icon-btn shrink-0" onClick={() => step(1)} disabled={!stepTo(1)} aria-label={day ? "Next day" : "Next period"} title={day ? "Next day" : "Next period"}>
          <ChevronRight size={15} />
        </button>
      )}

      {panel && (
        <div
          id={`${ids}-panel`} role="group" aria-label={day ? "Pick a day" : "Pick a day or a period"}
          className="nav-drop nav-drop-left menu-panel date-panel absolute top-[calc(100%+6px)] z-40 bg-surface border border-frame rounded-xl"
          style={{ left, width: `min(${PANEL_W}px, calc(100vw - ${2 * GUTTER}px))` }}
        >
          <div role="group" aria-label="Quick dates" className="date-quick">
            {presets.map((p) => {
              const on = activePreset?.key === p.key;
              return <button key={p.key} type="button" aria-pressed={on} className="date-quick-btn" onClick={() => pick(p.from, p.to)}>{p.label}</button>;
            })}
            {allLabel && <button type="button" aria-pressed={isAll} className="date-quick-btn" onClick={() => pick(null, null)}>{allLabel}</button>}
          </div>
          <div className="date-cal">
            <div className="date-cal-head">
              <button type="button" className="icon-btn" onClick={() => setMonth(shiftMonthISO(month, -1))} disabled={!canBack} aria-label="Previous month"><ChevronLeft size={15} /></button>
              <b aria-live="polite">{monthTitle(month)}</b>
              <button type="button" className="icon-btn" onClick={() => setMonth(shiftMonthISO(month, 1))} disabled={!canOn} aria-label="Next month"><ChevronRight size={15} /></button>
            </div>
            <div className="date-grid" role="group" aria-label={monthTitle(month)} onPointerLeave={() => setHover(null)}>
              {WEEKDAYS.map((w) => <span key={w} className="date-wd" aria-hidden title={w}>{w.slice(0, 2)}</span>)}
              {weeks.flat().map((d, i) => {
                if (!d) return <span key={`x${i}`} aria-hidden />;
                const off = d < min || d > max;
                const inside = lit && d >= lit[0] && d <= lit[1];
                const end = lit && (d === lit[0] || d === lit[1]);
                return (
                  <button key={d} type="button" disabled={off} onClick={() => press(d)} onPointerEnter={() => anchor && setHover(d)}
                    className={`date-day ${inside ? "date-in" : ""} ${end ? "date-end" : ""} ${markSet.has(d) ? "date-has" : ""}`}
                    aria-pressed={!!end} aria-label={`${formatDate(d)}${markSet.has(d) ? " · recorded" : ""}`}>
                    {Number(d.slice(8))}
                  </button>
                );
              })}
            </div>
            <div className="date-cal-foot text-fine text-muted" aria-live="polite">
              {anchor ? `From ${formatDate(anchor)}: press the last day` : day ? "Press a day" : "Press a day, or a first and a last day"}
              {markSet.size > 0 && <span className="date-legend"><span className="date-dot" aria-hidden /> recorded</span>}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}

/** The calendar's columns, the plant's week (Saturday first). */
const WEEKDAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
