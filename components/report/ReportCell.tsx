import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Meter } from "@/components/Meter";
import type { Cell, CellTone } from "@/lib/domain/reports/run";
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

export function CellBody({ c, meter = false }: { c: Cell; meter?: boolean }) {
  const empty = c.v === null || c.v === undefined || c.v === "";
  const main = c.b && !empty ? <Badge tone={c.b as BadgeTone}>{c.t}</Badge> : <span className={empty ? "text-muted" : "tabnum"}>{c.t}</span>;
  const body = (
    <span className="inline-flex flex-col items-center">
      {c.h ? <Link prefetch={false} href={c.h} className="font-semibold hover:underline">{main}</Link> : main}
      {meter && typeof c.v === "number" && <Meter value={c.v} size="sm" className="w-16 mt-0.5" />}
      {c.s && <span className="text-xs text-muted tabnum" dir="auto">{c.s}</span>}
    </span>
  );
  return body;
}
