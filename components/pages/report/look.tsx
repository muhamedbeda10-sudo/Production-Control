import type { CSSProperties } from "react";
import type { CellMark, CellTone, ColumnView } from "@/lib/domain/reports/run";
import type { Accent } from "@/lib/domain/reports/spec";
import { isProductLine } from "@/lib/domain/lines";

// A report's colours on Hadi (ADR 0107 §8, ADR 0134): what a definition names (a line, a state, a share's heat) in the
// design system's colours. Display only: which figure takes which is the runner's (lib/domain/reports/run.ts).

const STATE = { ok: "var(--hd-success)", warn: "var(--hd-warning)", bad: "var(--hd-danger)", info: "var(--hd-info)", muted: "var(--hd-muted)" } as const;
/** The lines' fills are three of the chart's series; their words the ink of the same hue. */
const LINE_FILL = { TR: "var(--viz-1)", LV: "var(--viz-2)", MB: "var(--viz-4)" } as const;
const ACCENT: Record<Exclude<Accent, "line">, string> = { brand: "var(--hd-brand)", ...LINE_FILL, ok: STATE.ok, warn: STATE.warn, bad: STATE.bad, info: STATE.info, neutral: STATE.muted };

export const lineColor = (line?: string): string => (line && isProductLine(line) ? LINE_FILL[line] : "var(--viz-1)");
/** A definition's colour; `line` = the block's own line, else the brand. */
export const accentColor = (a: Accent | undefined, line?: string): string | undefined => (!a ? undefined : a === "line" ? (line && isProductLine(line) ? LINE_FILL[line] : ACCENT.brand) : ACCENT[a]);
/** The ink that reads on an accent's fill (a value written inside a bar). */
export const accentInk = (a: Accent): string => (a === "warn" ? "var(--viz-3-ink)" : "var(--viz-1-ink)");

/** A figure's words in its tone; a share's heat also takes a light ground. */
export function toneStyle(n: CellTone | undefined): CSSProperties | undefined {
  if (!n || n === "muted") return n ? { color: STATE.muted } : undefined;
  if (n in STATE) return { color: STATE[n as keyof typeof STATE], fontWeight: 600 };
  if (!n.startsWith("pct-")) return undefined;
  const at = Number(n.slice(4)), tone = at < 2 ? "danger" : at < 3 ? "warning" : "success";
  return { color: `var(--hd-${tone})`, background: `var(--hd-${tone}-tint)` };
}
/** A tone as one of Hadi's, for its signs and badges. */
export const hadiTone = (n: CellTone | undefined) => (n === "ok" ? "success" : n === "warn" ? "warning" : n === "bad" ? "danger" : "neutral") as "success" | "warning" | "danger" | "neutral";

const tint = (c: string, share: number) => `color-mix(in srgb, ${c} ${share}%, transparent)`;
/** What a column's rules made of a cell (#828), as its ground: a bar of its size, a colour on the scale low to high, or
 *  the colour its condition gave (a light fill, its words in the colour). */
export function markStyle(x: CellMark | undefined, col: Pick<ColumnView, "rules">): CSSProperties | undefined {
  if (!x) return undefined;
  const bar = col.rules?.find((r) => r.kind === "bar"), scale = col.rules?.find((r) => r.kind === "scale");
  const layers: string[] = [], style: CSSProperties = {}, flat = (c: string) => layers.push(`linear-gradient(${c}, ${c})`);
  if (x.accent) { const c = accentColor(x.accent)!; flat(tint(c, 16)); style.color = c; style.fontWeight = 600; }
  if (x.bar !== undefined && bar?.kind === "bar") { const w = Math.round(x.bar * 100); layers.push(`linear-gradient(to right, ${tint(accentColor(bar.accent ?? "brand")!, 26)} ${w}%, transparent ${w}%)`); }
  if (x.scale !== undefined && scale?.kind === "scale") flat(tint(`color-mix(in srgb, ${accentColor(scale.high ?? "ok")} ${Math.round(x.scale * 100)}%, ${accentColor(scale.low ?? "bad")})`, 22));
  return layers.length ? { ...style, backgroundImage: layers.join(", ") } : undefined;
}
