"use client";
import { Badge } from "@/components/Badge";
import { ChartAbout } from "@/components/ChartAbout";
import { ChartZoom } from "@/components/charts/zoom";
import { formatFigure, formatShare } from "@/lib/domain/format";

// The dashboards' shared parts, so every dashboard reads the same way:
//
//  - colours: the palette's first SIX categorical slots (validated light and
//    dark — slots 7 and 8 are too close to 6 for a legend to separate), then
//    "Other" in the neutral. A series keeps its slot for the whole view.
//  - a card that carries only its title and its chart: what it means and
//    how it is counted (`about`) opens from its title (ChartAbout);
//  - stat tiles with a sparkline or a meter; a legend; a tooltip shell;
//    a heatmap in one hue, light → dark; data bars for tables.

export const CAT = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)", "var(--viz-6)"] as const;
export const OTHER = "var(--viz-other)";
/** Ink that clears contrast INSIDE each categorical fill (slot order), then
 *  Other — the theme's own (--viz-N-ink), since the dark series are mid-tones
 *  that white no longer clears. */
export const INK_ON = ["var(--viz-1-ink)", "var(--viz-2-ink)", "var(--viz-3-ink)", "var(--viz-4-ink)", "var(--viz-5-ink)", "var(--viz-6-ink)"] as const;
export const INK_ON_OTHER = "var(--viz-other-ink)";

/** The lighter track of the accent a meter, progress bar or dial fills. */
export const TRACK = "color-mix(in srgb, var(--viz-1) 16%, var(--hd-surface))";

export const catColor = (i: number) => (i >= 0 && i < CAT.length ? CAT[i] : OTHER);
export const catInk = (i: number) => (i >= 0 && i < INK_ON.length ? INK_ON[i] : INK_ON_OTHER);

export const fmt = formatFigure;
export const pct = formatShare;
/** 1,284 · 12.9K · 4.2M — for big standalone numbers. */
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const compact = (n: number) => (Math.abs(n) < 10_000 ? fmt(Math.round(n * 10) / 10, 1) : COMPACT.format(n));

// ---------------------------------------------------------------- cards

export type TableRow = Record<string, string | number>;

export function ChartCard({
  title,
  sub,
  about,
  data,
  right,
  className = "",
  children,
}: {
  title: string;
  /** A short caption under the title — an AI answer's chart's own. The
   *  dashboards say nothing more on screen: what they would say is `about`. */
  sub?: React.ReactNode;
  /** What the card shows and how it is counted (its title's ⓘ). */
  about?: string;
  /** The chart's numbers (its table, `table`). */
  data?: TableRow[];
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="viz-card">
      <div className="viz-head">
        <div className="viz-min">
          <h2 className="viz-title"><ChartAbout title={title} about={about} /></h2>
          {sub && <p className="viz-sub">{sub}</p>}
        </div>
        {right && <div className="viz-row">{right}</div>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- figures

/** A 12-ish point trend in the de-emphasis ink, the last point in the accent. */
export function Sparkline({ values, width = 96, height = 28 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const step = width / (values.length - 1);
  const y = (v: number) => height - 3 - (v / max) * (height - 6);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const lastX = (values.length - 1) * step;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="viz-spark" aria-hidden>
      <polyline points={pts} fill="none" stroke="var(--viz-other)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={y(values.at(-1)!)} r={3} fill="var(--viz-1)" stroke="var(--hd-surface)" strokeWidth={1.5} />
    </svg>
  );
}

/** A change as a badge — "▲ 3 pts", "▼ 12%", "• 0" — green where it is
 *  good news, red where bad, grey where `up` does not say (or nothing moved);
 *  what it is measured against on hover. */
export function DeltaChip({ value, unit = "", up, title }: { value: number; unit?: string; up?: "good" | "bad"; title?: string }) {
  const arrow = value > 0 ? "▲" : value < 0 ? "▼" : "•";
  const tone = !up || value === 0 ? "neutral" : (value > 0) === (up === "good") ? "success" : "danger";
  return <Badge tone={tone} title={title} className="tabnum">{arrow} {fmt(Math.abs(value), 1)}{unit}</Badge>;
}

// ---------------------------------------------------------------- legend & tooltip

export function Legend({ items }: { items: { label: string; color: string; value?: string; line?: boolean }[] }) {
  return (
    <ul className="viz-legend">
      {items.map((it) => (
        <li key={it.label} className="viz-row">
          <span
            className={it.line ? "viz-key viz-key-line" : "viz-key"}
            style={{ background: it.color }}
            aria-hidden
          />
          <span>{it.label}</span>
          {it.value && <span className="viz-num viz-strong">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}

export function TipBox({ title, rows }: { title: React.ReactNode; rows: { label: string; value: string; color?: string; line?: boolean }[] }) {
  return (
    <div className="viz-tip">
      <div className="viz-strong">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="viz-row">
          {r.color && <span className={r.line ? "viz-key viz-key-line" : "viz-key"} style={{ background: r.color }} />}
          <span className="viz-muted viz-grow">{r.label}</span>
          <span className="viz-num viz-strong">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- heatmap & data bars

/** Background for a value on the one-hue scale: light (little) → dark (much). */
export function heat(v: number, max: number): { background?: string; color?: string } {
  if (v <= 0 || max <= 0) return {};
  const f = v / max;
  const mix = Math.round(10 + f * 80);
  return { background: `color-mix(in srgb, var(--viz-1) ${mix}%, var(--hd-surface))`, color: mix > 55 ? "var(--viz-on)" : undefined };
}

/**
 * A grid of cells in one hue — how much, where two dimensions cross. Every
 * cell carries its number (or a dot for none) and a tooltip; `totals` adds a
 * row and a column of sums.
 */
export function Heatmap({
  rows,
  cols,
  values,
  format = (v) => fmt(v),
  totals = false,
  cellTitle,
  rowHead = "",
  compactCells = false,
  scale = "all",
}: {
  rows: string[];
  cols: string[];
  values: number[][];
  format?: (v: number) => string;
  /** true: a Total column AND row; "rows": the Total column only — for a grid
   *  whose columns must not be added across (different units per row). */
  totals?: boolean | "rows";
  cellTitle?: (r: number, c: number, v: number) => string;
  rowHead?: string;
  /** Narrow cells with no number — for a wide grid like weekday × hour. */
  compactCells?: boolean;
  /** "row": each row shaded against its own largest cell — for rows in
   *  different units, where one grid-wide scale would drown the small ones. */
  scale?: "all" | "row";
}) {
  const max = Math.max(0, ...values.flat());
  const rowMax = values.map((r) => Math.max(0, ...r));
  const rowSum = values.map((r) => r.reduce((a, b) => a + b, 0));
  const colSum = cols.map((_, j) => values.reduce((a, r) => a + (r[j] ?? 0), 0));
    return (
    <div className="viz-scroll">
      <ChartZoom>
      <table className="viz-heat" data-wide={compactCells || undefined}>
        <thead>
          <tr>
            <th className="viz-rowhead viz-note">{rowHead}</th>
            {cols.map((c) => <th key={c} className="viz-colhead viz-note">{c}</th>)}
            {totals && <th className="viz-note viz-end">Total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r}>
              <th scope="row" className="viz-rowhead viz-cut" title={r}>{r}</th>
              {values[i].map((v, j) => (
                <td
                  key={j}
                  className={compactCells ? "viz-cell viz-cell-small" : "viz-cell"}
                  style={v > 0 ? heat(v, scale === "row" ? rowMax[i] : max) : { background: "var(--hd-quiet)" }}
                  title={cellTitle ? cellTitle(i, j, v) : `${r} · ${cols[j]}: ${format(v)}`}
                >
                  {compactCells ? "" : v > 0 ? format(v) : <span className="viz-muted">·</span>}
                </td>
              ))}
              {totals && <td className="viz-num viz-strong viz-end">{format(rowSum[i])}</td>}
            </tr>
          ))}
          {totals === true && (
            <tr>
              <th scope="row" className="viz-rowhead viz-note">Total</th>
              {colSum.map((v, j) => <td key={j} className="viz-num viz-strong viz-center">{format(v)}</td>)}
              <td className="viz-num viz-strong viz-end">{format(rowSum.reduce((a, b) => a + b, 0))}</td>
            </tr>
          )}
        </tbody>
      </table>
      </ChartZoom>
    </div>
  );
}

/** Scale legend for a heatmap: "less ▭▭▭▭▭ more". */
export function HeatScale({ max, format = (v: number) => fmt(v) }: { max: number; format?: (v: number) => string }) {
  const steps = [0.2, 0.4, 0.6, 0.8, 1];
  return (
    <div className="viz-row viz-note">
      <span>less</span>
      {steps.map((s) => <span key={s} className="viz-step" style={heat(s * max, max)} />)}
      <span>more{max > 0 ? ` (max ${format(max)})` : ""}</span>
    </div>
  );
}
