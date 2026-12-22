import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Circle, Flag } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Meter } from "@/components/Meter";
import { isPartsCell } from "@/lib/domain/reports/days";
import type { Cell, CellMark, CellTone, ColumnView } from "@/lib/domain/reports/run";
import type { Accent } from "@/lib/domain/reports/spec";
import { isProductLine } from "@/lib/domain/lines";

// A report's figure as the screen shows it (ADR 0107): its words, its link, the line under it, its colour. Display only:
// every word and link was made by the runner (lib/domain/reports/run.ts), the same the Excel file writes.

/** A tone's class: a share's heat (globals.css pct-0 … pct-4) or a text colour. */
export const toneClass = (n: CellTone | undefined): string =>
  !n ? "" : n.startsWith("pct-") ? n : n === "ok" ? "text-ok-fg font-semibold" : n === "bad" ? "text-bad-fg font-semibold" : n === "warn" ? "text-warn-fg font-semibold" : "text-muted";

/** The lines' own colours (--line-*, app/globals.css) and their inks that read ≥ 4.5:1 on the page in both themes. */
export const lineColor = (line?: string) => (line === "TR" || line === "LV" || line === "MB" ? `var(--line-${line.toLowerCase()})` : "var(--viz-1)");
export const lineInk = (line?: string) => (line === "TR" || line === "LV" || line === "MB" ? `var(--line-${line.toLowerCase()}-ink)` : undefined);

/** A definition's colour (#823) as the design system draws it; `line` = the block's own line, else the brand. */
const ACCENT_VAR: Record<Exclude<Accent, "line">, string> = {
  brand: "var(--brand)", TR: "var(--line-tr)", LV: "var(--line-lv)", MB: "var(--line-mb)",
  ok: "var(--ok-fg)", warn: "var(--warn-fg)", bad: "var(--bad-fg)", info: "var(--info-fg)", neutral: "var(--muted)",
};
export const accentColor = (a: Accent | undefined, line?: string): string | undefined =>
  !a ? undefined : a === "line" ? (line && isProductLine(line) ? ACCENT_VAR[line] : ACCENT_VAR.brand) : ACCENT_VAR[a];
/** The ink that reads on an accent's fill (a value written inside a bar). */
export const accentInk = (a: Accent): string => (a === "warn" ? "var(--viz-3-ink)" : "var(--viz-1-ink)");

/** What a column's rules made of a cell (#828), as its cell's background: a bar of its size, a colour on the scale low →
 *  high, or the colour its condition gave (a light fill, its words in the colour). */
export function markStyle(x: CellMark | undefined, col: Pick<ColumnView, "rules">): CSSProperties | undefined {
  if (!x) return undefined;
  const bar = col.rules?.find((r) => r.kind === "bar"), scale = col.rules?.find((r) => r.kind === "scale");
  const layers: string[] = [], style: CSSProperties = {};
  if (x.accent) { const c = accentColor(x.accent); layers.push(`linear-gradient(color-mix(in srgb, ${c} 16%, transparent), color-mix(in srgb, ${c} 16%, transparent))`); style.color = c; style.fontWeight = 600; }
  if (x.bar !== undefined && bar?.kind === "bar") {
    const c = accentColor(bar.accent ?? "brand"), w = Math.round(x.bar * 100);
    layers.push(`linear-gradient(to right, color-mix(in srgb, ${c} 26%, transparent) ${w}%, transparent ${w}%)`);
  }
  if (x.scale !== undefined && scale?.kind === "scale") {
    const lo = accentColor(scale.low ?? "bad"), hi = accentColor(scale.high ?? "ok"), at = Math.round(x.scale * 100);
    layers.push(`linear-gradient(color-mix(in srgb, color-mix(in srgb, ${hi} ${at}%, ${lo}) 22%, transparent), color-mix(in srgb, color-mix(in srgb, ${hi} ${at}%, ${lo}) 22%, transparent))`);
  }
  if (layers.length) style.backgroundImage = layers.join(", ");
  return style;
}

const ICON_TONE = ["var(--bad-fg)", "var(--warn-fg)", "var(--ok-fg)"] as const;
/** An icon rule's mark: an arrow, a light or a flag, coloured low → high. */
function RuleIcon({ i, set }: { i: 0 | 1 | 2; set?: string }) {
  const color = ICON_TONE[i], words = ["low", "middle", "high"][i];
  const Icon = set === "lights" ? Circle : set === "flags" ? Flag : i === 2 ? ArrowUp : i === 0 ? ArrowDown : ArrowRight;
  return <Icon size={13} strokeWidth={2.4} aria-label={words} style={{ color, fill: set === "lights" ? color : undefined }} className="shrink-0" />;
}

/** A figure's words on screen: a zero as – (#1103, the reports' one look, as the Excel file writes it). */
export const cellWords = (c: Cell): string => (c.v === 0 ? "–" : c.t);

/** A cell of several parts, a line each: the part, its pieces at the end of the line. */
const PartLines = ({ t }: { t: string }) => (
  <span className="grid gap-0.5 text-start whitespace-nowrap">
    {t.split("\n").map((l) => { const at = l.lastIndexOf(": "); return <span key={l} className="flex justify-between gap-3 text-sm font-normal"><span>{l.slice(0, at)}</span><span className="tabnum font-semibold">{l.slice(at + 2)}</span></span>; })}
  </span>
);

export function CellBody({ c, meter = false, col }: { c: Cell; meter?: boolean; col?: Pick<ColumnView, "rules"> }) {
  const empty = c.v === null || c.v === undefined || c.v === "";
  const icons = c.x?.icon !== undefined ? col?.rules?.find((r) => r.kind === "icons") : undefined;
  const words = c.b && !empty ? <Badge tone={c.b as BadgeTone}>{c.t}</Badge> : isPartsCell(c.t) ? <PartLines t={c.t} /> : <span className={empty || c.v === 0 ? "text-muted" : "tabnum"}>{cellWords(c)}</span>;
  const main = icons?.kind === "icons" ? <span className="inline-flex items-center gap-1"><RuleIcon i={c.x!.icon!} set={icons.set} />{words}</span> : words;
  const body = (
    <span className="inline-flex flex-col items-center">
      {c.h ? <Link prefetch={false} href={c.h} className="font-semibold hover:underline">{main}</Link> : main}
      {meter && typeof c.v === "number" && <Meter value={c.v} size="sm" className="w-16 mt-0.5" />}
      {c.s && <span className="text-xs text-muted tabnum" dir="auto">{c.s}</span>}
    </span>
  );
  return body;
}
