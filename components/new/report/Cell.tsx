import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Circle, Flag } from "lucide-react";
import { Badge, Link } from "hadi-next";
import { Meter } from "@/components/Meter";
import type { Cell as CellView, ColumnView } from "@/lib/domain/reports/run";
import { newHref } from "@/lib/domain/newPages";
import { hadiTone, markStyle, toneStyle } from "./look";

/** A figure's words on screen: a zero as – (#1103, the reports' one look, as the Excel file writes it). */
export const cellWords = (c: CellView): string => (c.v === 0 ? "–" : c.t);

const BADGE = { success: "success", warning: "warning", danger: "danger", info: "info" } as const;
const WAY = ["var(--hd-danger)", "var(--hd-warning)", "var(--hd-success)"] as const, WAY_WORD = ["low", "middle", "high"] as const;
/** An icon rule's mark: an arrow, a light or a flag, coloured low to high. */
function RuleIcon({ i, set }: { i: 0 | 1 | 2; set?: string }) {
  const Icon = set === "lights" ? Circle : set === "flags" ? Flag : [ArrowDown, ArrowRight, ArrowUp][i];
  return <Icon size={13} strokeWidth={2.4} aria-label={WAY_WORD[i]} style={{ color: WAY[i], fill: set === "lights" ? WAY[i] : undefined }} />;
}

/** One figure of a report's table (ADR 0107): its words, its link, the line under it, its colour. Every word and link was
 *  made by the runner (lib/domain/reports/run.ts), the same the Excel file writes. */
export function Cell({ c, col }: { c: CellView; col: Pick<ColumnView, "rules" | "meter"> }) {
  const empty = c.v === null || c.v === undefined || c.v === "", icons = c.x?.icon !== undefined ? col.rules?.find((r) => r.kind === "icons") : undefined;
  const words = c.b && !empty ? <Badge tone={BADGE[c.b as keyof typeof BADGE] ?? hadiTone(c.n)}>{c.t}</Badge> : cellWords(c);
  const style: CSSProperties = { ...toneStyle(c.n), ...markStyle(c.x, col) }, ground = !!(style.background || style.backgroundImage);
  return (
    <span className="new-cell" data-ground={ground || undefined} style={style}>
      <span className="new-cell-main">{icons?.kind === "icons" && <RuleIcon i={c.x!.icon!} set={icons.set} />}{c.h ? <Link href={newHref(c.h)}>{words}</Link> : words}</span>
      {col.meter && typeof c.v === "number" && <Meter value={c.v} size="sm" />}
      {c.s && <span className="hd-muted" dir="auto">{c.s}</span>}
    </span>
  );
}
