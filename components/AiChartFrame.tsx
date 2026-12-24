"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { ChartCard, Legend, TipBox, fmt, type TableRow } from "@/components/charts/kit";
import { PlotText, textWidth } from "@/components/charts/labels";

export { PlotText, textWidth };
import { ExportButton } from "@/components/ExportButton";
import { ChartZoom } from "@/components/charts/zoom";
import type { AiTone } from "@/lib/domain/aiChart";
import { formatDayShort } from "@/lib/domain/format";

// The frame every chart in an AI answer sits in — the dashboards' card, its
// numbers with their export, and a legend under it when it carries more than one series. The tooltips' shell, and the values written on the marks,
// shared by every form.

export const TICK = { fontSize: 11, fill: "var(--hd-muted)" } as const;

/** " pcs" after a number, or nothing. */
export const unitOf = (unit: string) => (unit ? ` ${unit}` : "");

export const valueText = (v: number, unit: string) => `${fmt(v)}${unitOf(unit)}`;

/** Inside a page's own card (its title and its numbers already there), a
 *  chart draws without a frame of its own. */
export const FramelessChart = createContext(false);

/** Inside a report (ADR 0107), whose Excel file already holds every chart's numbers, a chart has no Export of its own. */
export const ChartExportOff = createContext(false);

/** A report's own series colours (its definition's, #823): each fill and the ink that reads inside it; else the palette's. */
export const ChartPalette = createContext<{ fill: string[]; ink: string[] } | null>(null);

const fileOf = (title: string) => title.replace(/[^\w؀-ۿ -]+/g, "").slice(0, 60) || "ai-chart";

export function ChartFrame({
  title,
  sub,
  rows,
  legend,
  children,
}: {
  title: string;
  sub?: ReactNode;
  /** The chart's numbers — its export. */
  rows: TableRow[];
  legend?: { label: string; color: string; line?: boolean }[];
  children: ReactNode;
}) {
  const frameless = useContext(FramelessChart), exportOff = useContext(ChartExportOff);
  if (frameless) {
    return (
      <>
        <ChartZoom>{children}</ChartZoom>
        {legend && legend.length > 1 && <div className="viz-under"><Legend items={legend} /></div>}
      </>
    );
  }
  return (
    <ChartCard
      title={title || "Chart"} sub={sub ? <span dir="auto">{sub}</span> : undefined}  data={rows}
      right={exportOff ? undefined : <ExportButton rows={rows} filename={fileOf(title)} sheetName="Data" label="Export" />}
    >
      <ChartZoom>{children}</ChartZoom>
      {legend && legend.length > 1 && (
        <div className="viz-under">
          <Legend items={legend} />
        </div>
      )}
    </ChartCard>
  );
}

/** A tooltip of one mark or one x: its title and its values, the value first. */
export function Tip({ title, rows }: { title: string; rows: { label: string; value: string; color?: string; line?: boolean }[] }) {
  return <TipBox title={title} rows={rows} />;
}

/** What a recharts tooltip hands its content. */
export type TipProps = {
  active?: boolean;
  payload?: readonly { name?: unknown; value?: unknown; color?: string; dataKey?: unknown; payload?: Record<string, unknown> }[];
  label?: unknown;
};

const TONE = {
  ok: { icon: CheckCircle2, color: "var(--hd-success)", label: "Good" },
  warn: { icon: AlertTriangle, color: "var(--hd-warning)", label: "Watch" },
  bad: { icon: XCircle, color: "var(--hd-danger)", label: "Problem" },
} as const;

/** A status, never by colour alone: its icon, and its name for a screen reader. */
export function ToneIcon({ tone, size = 13 }: { tone: AiTone | null; size?: number }) {
  if (!tone) return null;
  const t = TONE[tone];
  return <t.icon size={size} style={{ color: t.color }} aria-label={t.label} />;
}

/** The rendered width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// ---------------------------------------------------------------- values on the marks


/** The room each of `count` categories has across a plot `width` wide, less
 *  what its axis and margins take (`aside`); 600 before the width is measured. */
export const perSlot = (width: number, count: number, aside = 60) => Math.max(0, (width || 600) - aside) / Math.max(1, count);

/** A category name broken into lines of at most `chars` letters at its spaces, `most` lines at most (the last one
 *  cut with …): a long name under an upright bar reads whole instead of running into its neighbours (#1061). */
export function wrapWords(text: string, chars: number, most = 4): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + " " + w).length > chars) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  if (out.length <= most) return out;
  const kept = out.slice(0, most);
  kept[most - 1] = `${kept[most - 1].slice(0, Math.max(1, chars - 1))}…`;
  return kept;
}

/** A category that is a day, as the app writes days ("22 Dec"); any other as it stands. */
export const dayWord = (name: string) => (/^\d{4}-\d\d-\d\d$/.test(name) ? formatDayShort(name) : name);

/** A category axis tick of wrapped lines (`wrapWords`), centred under its bar. */
export function WrapTick({ x, y, payload, chars }: { x?: number; y?: number; payload?: { value?: unknown }; chars: number }) {
  const lines = wrapWords(dayWord(String(payload?.value ?? "")), chars);
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={TICK.fontSize} fill={TICK.fill}>
      {lines.map((l, i) => <tspan key={i} x={x} dy={i ? 12 : 10}>{l}</tspan>)}
    </text>
  );
}

/** Every one of `texts` fits over its own category, with `pad` to spare. */
export const fits = (width: number, texts: readonly string[], pad = 0) => perSlot(width, texts.length) >= Math.max(0, ...texts.map(textWidth)) + pad;

type Box = { x: number; y: number; width: number; height: number };
/** What recharts hands a label's content: the mark's box, its value and its index. */
type MarkLabelProps = { viewBox?: unknown; x?: unknown; y?: unknown; width?: unknown; height?: unknown; value?: unknown; index?: number };

/** The mark's box, its width and height made positive. */
function boxOf(p: MarkLabelProps): Box {
  const v = (p.viewBox && typeof p.viewBox === "object" ? p.viewBox : p) as Record<string, unknown>;
  const n = (k: string) => (typeof v[k] === "number" ? (v[k] as number) : Number(p[k as keyof MarkLabelProps]) || 0);
  const x = n("x");
  const y = n("y");
  const w = n("width");
  const h = n("height");
  return { x: Math.min(x, x + w), y: Math.min(y, y + h), width: Math.abs(w), height: Math.abs(h) };
}

/** A label's words for the mark at `index` with `value` — or null for none. */
type LabelTextOf = (value: number, index: number) => string | null;

/** A value at a bar's tip: past its end on a bar, over its cap on a column —
 *  on the other side of the baseline for a value below zero (`signOf` gives
 *  the number whose side counts, e.g. a stack's total, when it is not the mark's own). */
export function tipLabel(horizontal: boolean, text: LabelTextOf, signOf?: (index: number) => number) {
  function TipLabel(p: MarkLabelProps) {
    const own = Number(p.value);
    const t = Number.isFinite(own) ? text(own, p.index ?? 0) : null;
    if (!t) return null;
    const neg = (signOf ? signOf(p.index ?? 0) : own) < 0;
    const b = boxOf(p);
    return horizontal
      ? <PlotText x={neg ? b.x - 5 : b.x + b.width + 5} y={b.y + b.height / 2} dy="0.35em" textAnchor={neg ? "end" : "start"} fontWeight={600}>{t}</PlotText>
      : <PlotText x={b.x + b.width / 2} y={neg ? b.y + b.height + 13 : b.y - 5} textAnchor="middle" fontWeight={600}>{t}</PlotText>;
  }
  return TipLabel;
}

/** The column of a chart's rows that holds each row's own place (`dataKey` of a label read by `byRow`). */
export const ROW = "\u0000row";
/** A label told the row it stands on: recharts leaves a zero bar out and counts the marks it drew, so its own index
 *  names another row's figure once one bar is empty (#1289). */
export function byRow(Label: (p: MarkLabelProps) => ReactElement | null, valueOf: (row: number) => number) {
  function RowLabel(p: MarkLabelProps) {
    const k = Number(p.value);
    return Number.isInteger(k) ? Label({ ...p, index: k, value: valueOf(k) }) : null;
  }
  return RowLabel;
}

/** A value inside its segment of a stack, in the ink that clears its fill —
 *  only where it fits whole; the legend, tooltip and table carry the rest. */
export function insideLabel(ink: string, text: LabelTextOf) {
  function InsideLabel(p: MarkLabelProps) {
    // a stack hands over a segment's [from, to] as its value
    const v = Array.isArray(p.value) ? Number(p.value[1]) - Number(p.value[0]) : Number(p.value);
    const t = text(v, p.index ?? 0);
    if (!t) return null;
    const b = boxOf(p);
    if (b.width < textWidth(t) + 6 || b.height < 15) return null;
    return <text x={b.x + b.width / 2} y={b.y + b.height / 2} dy="0.35em" textAnchor="middle" fontSize={11} fontWeight={600} fill={ink}>{t}</text>;
  }
  return InsideLabel;
}

/** A value over a point of a line — under it where another series runs
 *  above it there; the first and last points' values lean inwards, clear of
 *  the axis and the edge. */
export function pointLabel(below: (index: number) => boolean, text: LabelTextOf, count: number) {
  function PointLabel(p: MarkLabelProps) {
    const k = p.index ?? 0;
    const v = Number(Array.isArray(p.value) ? p.value[1] : p.value);
    const t = Number.isFinite(v) ? text(v, k) : null;
    if (!t) return null;
    const b = boxOf(p);
    const anchor = count > 1 && k === 0 ? "start" : count > 1 && k === count - 1 ? "end" : "middle";
    return (
      <PlotText x={b.x + b.width / 2 + (anchor === "start" ? -3 : anchor === "end" ? 3 : 0)} y={below(k) ? b.y + b.height + 16 : b.y - 8} textAnchor={anchor} fontWeight={600}>
        {t}
      </PlotText>
    );
  }
  return PointLabel;
}

/** A name beside a dot of a scatter. */
export function sideLabel(text: (index: number) => string | null) {
  function SideLabel(p: MarkLabelProps) {
    const t = text(p.index ?? 0);
    if (!t) return null;
    const b = boxOf(p);
    return <PlotText x={b.x + b.width + 4} y={b.y + b.height / 2} dy="0.35em" fill="var(--hd-muted)">{t}</PlotText>;
  }
  return SideLabel;
}


