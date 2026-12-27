import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Circle, Flag } from "lucide-react";
import { Badge, Link } from "hadi-ui";
import { Meter } from "@/components/Meter";
import { PartSign, partDrawing, LINE_DRAWN, workDrawing, type PartDrawing } from "@/components/pages/PartSign";
import { LINE_NAME, PRODUCT_LINES } from "@/lib/domain/lines";
import type { Cell as CellView, ColumnView } from "@/lib/domain/reports/run";
import { Dots } from "@/components/pages/Dots";
import { ShareDays } from "./behind";
import { accentColor, hadiTone, markStyle, shareTone, toneStyle } from "./look";

/** A figure's words on screen: a zero as – (#1103, the reports' one look, as the Excel file writes it). */
export const cellWords = (c: CellView): string => (c.v === 0 ? "–" : c.t);

const BADGE = { success: "success", warning: "warning", danger: "danger", info: "info" } as const;
const WAY = ["var(--hd-danger)", "var(--hd-warning)", "var(--hd-success)"] as const, WAY_WORD = ["low", "middle", "high"] as const;
/** An icon rule's mark: an arrow, a light or a flag, coloured low to high. */
function RuleIcon({ i, set }: { i: 0 | 1 | 2; set?: string }) {
  const Icon = set === "lights" ? Circle : set === "flags" ? Flag : [ArrowDown, ArrowRight, ArrowUp][i];
  return <Icon size={13} strokeWidth={2.4} aria-label={WAY_WORD[i]} style={{ color: WAY[i], fill: set === "lights" ? WAY[i] : undefined }} />;
}

/** Whole units first and large, what goes with them beside ("21 units + 9 pcs", "348 pcs"). */
const MADE = /^([\d.,]+)(?: units?)? (\+ )?(.+)$/;
const Made = ({ t }: { t: string }) => { const m = MADE.exec(t); return m ? <span className="fig-made"><b>{m[1]}</b> <small>{m[2] ? `+${m[3]}` : m[3]}</small></span> : <b>{t}</b>; };

/** The columns that name a component: its drawing stands before the name. */
const NAMES = new Set(["component", "item", "product"]);
/** The drawing a column's words get: what its definition says (`sign`), else a component's own. */
function drawingOf(words: string, col: Pick<ColumnView, "key" | "sign">): PartDrawing | null {
  if (col.sign === "line") { const line = PRODUCT_LINES.find((l) => l === words || LINE_NAME[l] === words); return line ? LINE_DRAWN[line] : null; }
  if (col.sign === "machine") return workDrawing(words);
  return col.sign === "component" || (!col.sign && NAMES.has(col.key)) ? partDrawing(words) : null;
}

/** One figure of a report's table (ADR 0107): its words, its link, the line under it, its colour. Every word and link was
 *  made by the runner (lib/domain/reports/run.ts), the same the Excel file writes; the bars, dots and drawings are the
 *  screen's (#1343). */
export function Cell({ c, col }: { c: CellView; col: Pick<ColumnView, "rules" | "meter" | "key" | "label" | "format" | "sign"> }) {
  if (c.x?.dots) return <Dots of={c.x.dots.map((d) => ({ n: d.n, label: d.label, color: accentColor(d.accent) ?? "var(--hd-muted)", open: d.accent === "neutral" }))} />;
  const empty = c.v === null || c.v === undefined || c.v === "", icons = c.x?.icon !== undefined ? col.rules?.find((r) => r.kind === "icons") : undefined;
  const made = !!c.k && col.format !== "pct", share = c.n?.startsWith("pct-") && typeof c.v === "number" ? c.v : null;
  const words = c.b && !empty ? <Badge tone={BADGE[c.b as keyof typeof BADGE] ?? hadiTone(c.n)}>{c.t}</Badge> : made && !empty && c.v !== 0 ? <Made t={c.t} /> : cellWords(c);
  const link = c.h ? <Link href={c.h}>{words}</Link> : words;
  if (share !== null) return (
    <span className="fig-share" data-share={shareTone(share)}><b>{c.h ? link : c.t}</b><Meter value={share} color="var(--share)" />{c.k && <ShareDays at={c.k} what={col.label} />}</span>);
  // a cell that fills up to its target says by that what the pieces' colour said
  const style: CSSProperties = made ? {} : { ...toneStyle(c.n), ...markStyle(c.x, col) }, ground = !!(style.background || style.backgroundImage);
  const drawing = empty ? null : drawingOf(c.t, col), bar = c.x?.bar !== undefined ? col.rules?.find((r) => r.kind === "bar") : undefined;
  return (
    <span className="new-cell" data-ground={ground || undefined} style={style}>
      <span className="new-cell-main">{icons?.kind === "icons" && <RuleIcon i={c.x!.icon!} set={icons.set} />}{drawing && <PartSign of={drawing} />}
        {bar?.kind === "bar" && !!c.x!.bar && <i className="fig-long" aria-hidden style={{ inlineSize: `${Math.max(2, c.x!.bar! * 72)}px`, background: accentColor(bar.accent ?? "brand") }} />}{link}</span>
      {col.meter && typeof c.v === "number" && <Meter value={c.v} size="sm" />}
      {c.s && <span className="hd-muted" dir="auto">{c.s}</span>}
    </span>
  );
}
