// The Plans tab (ADR 0134): each month plan with what stands in it and everything that happened to it. No rule of its own:
// made, planned and late are the engine's; what came, when and from which file is the plan rows' and the Change
// history's. Pure.
import { planKeyOf } from "@/lib/domain/links";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatFigure } from "@/lib/domain/format";
import type { PlanDay, PlanMove } from "@/lib/domain/planDays";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { cellNumber, cellText } from "./cells";
import type { Cell } from "./engine";
import { BOX_PLAN_COLS, TX_PLAN_COLS } from "./engine/inputs/tables";
import { monthName } from "./oldTracker";
import { MONTH_FIELD, monthOfName } from "./planUpload";

/** The plans' own tabs, by their code. */
export const PLAN_TABS = ["TX", "LV", "MB"] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

/** A plan's row as stored. Days are the factory's. */
export interface StoredPlanRow { id: number; tab: PlanTab; line: ProductLine; cells: readonly Cell[]; file: string | null; came: string | null }
/** A plan row's line in the Change history. */
export interface PlanAudit { rowId: number; day: string; action: "insert" | "update"; fields: readonly string[]; before: readonly Cell[] | null; after: readonly Cell[] | null; file: string | null; reason: string | null }
/** An order as the day's run has it. */
export interface PlanOrder { line: ProductLine; month: string; planned: number; made: number; late: boolean }

export interface MonthPlan {
  key: string; line: ProductLine; month: string;
  /** The file in force and the day it came; no file = the sheet's plan, then what was typed on it. */
  file: string | null; came: string | null; typed: string | null;
  orders: number; planned: number; made: number; left: number; late: number;
  added: number; changed: number; cancelled: number;
  /** Orders the sheet brought: no day and no file was kept for them. */
  fromSheet: number;
  /** Orders that came after the day: the day's figures hold them, its history does not. */
  later: number;
  days: PlanDay[];
  /** The units each day put on the plan or took off it (#1333), the oldest first; day "" = after the day asked, whose units the day's figures hold already. */
  grew: { day: string; units: number }[];
}

const COLS: Record<PlanTab, { month: number; mo: number; qty: number; words: Record<number, string> }> = {
  TX: { month: TX_PLAN_COLS.month, mo: TX_PLAN_COLS.mo, qty: TX_PLAN_COLS.qty, words: { [TX_PLAN_COLS.qty]: "Quantity", [TX_PLAN_COLS.bom]: "BoM", [TX_PLAN_COLS.fg]: "FG", [TX_PLAN_COLS.soi]: "SOI", [TX_PLAN_COLS.kva]: "KVA", [TX_PLAN_COLS.rating]: "Rating" } },
  LV: box(), MB: box(),
};
function box() {
  return { month: BOX_PLAN_COLS.month, mo: BOX_PLAN_COLS.mo, qty: BOX_PLAN_COLS.qty, words: { [BOX_PLAN_COLS.qty]: "Quantity", [BOX_PLAN_COLS.product]: "Product", [BOX_PLAN_COLS.fg]: "FG", [BOX_PLAN_COLS.soi]: "SOI", [BOX_PLAN_COLS.design]: "Design" } };
}

/** A plan row's month as the Orders page says it ("December 2026"); "" = none. */
const monthLabel = (c: unknown) => monthName((c ?? "") as Cell) ?? "";
const num = (c: unknown) => cellNumber(c, "plain");
const isOrder = (mo: string) => /\d/.test(mo);
const TYPED = /^typed\b/i;
/** The file a row came from, as people name it: of an upload of several months, the month's own. Null = typed. */
export function planFileOf(file: string | null, month: string): string | null {
  if (!file?.trim() || TYPED.test(file.trim())) return null;
  const parts = file.split(";").map((p) => p.trim()).filter(Boolean);
  return (parts.length > 1 ? parts.find((p) => monthLabel(monthOfName(p)) === month) ?? parts.join(", ") : parts[0]).replace(/\.xls[xm]?$/i, "");
}

/** One change to an order, in words: "Quantity from 12 to 10". A field with no words of its own is named only. */
function moveOf(a: PlanAudit, tab: PlanTab): PlanMove {
  const C = COLS[tab], was = a.before ?? [], now = a.after ?? [], mo = cellText(now[C.mo]);
  const q0 = num(was[C.qty]) ?? 0, q1 = num(now[C.qty]) ?? 0, m0 = monthLabel(was[C.month]), m1 = monthLabel(now[C.month]);
  const diff = Object.keys(C.words).map(Number).filter((c) => cellText(was[c]) !== cellText(now[c]));
  const said = diff.map((c) => `${C.words[c]} from ${cellText(was[c]) || "blank"} to ${cellText(now[c]) || "blank"}`);
  const rest = a.fields.filter((f) => f !== MONTH_FIELD && !diff.some((c) => C.words[c].toLowerCase() === f.toLowerCase() || (c === C.qty && /qty|quantity/i.test(f))));
  const words = [...(m0 !== m1 ? [`Came from ${m0 || "no month"}`] : []), ...said, ...(diff.length ? [] : rest)].join(". ");
  const kind = q0 > 0 && q1 === 0 ? "cancelled" : m0 !== m1 ? "moved" : "changed";
  return { kind, mo, units: kind === "cancelled" ? q0 : q1, words: kind === "cancelled" ? `Was ${formatFigure(q0)}` : words || "Corrected", reason: a.reason ?? "", fields: [...(m0 !== m1 ? ["Month"] : []), ...diff.map((c) => C.words[c])], ...(q0 !== q1 ? { was: q0 } : {}) };
}

/** Every month plan of the three lines, a line's newest month first. */
export function monthPlansOf(rows: readonly StoredPlanRow[], audit: readonly PlanAudit[], orders: readonly PlanOrder[], day: string): MonthPlan[] {
  const plans = new Map<string, MonthPlan>(), changedRows = new Map<string, Set<number>>(), auditOf = new Map<number, PlanAudit[]>();
  for (const a of audit) if (a.day <= day) auditOf.set(a.rowId, [...(auditOf.get(a.rowId) ?? []), a]);
  const planOf = (line: ProductLine, month: string) => {
    const key = planKeyOf(line, month);
    return plans.get(key) ?? plans.set(key, { key, line, month, file: null, came: null, typed: null, orders: 0, planned: 0, made: 0, left: 0, late: 0, added: 0, changed: 0, cancelled: 0, fromSheet: 0, later: 0, days: [], grew: [] }).get(key)!;
  };
  const put = (p: MonthPlan, on: string, file: string | null, move: PlanMove) => {
    let d = p.days.find((x) => x.day === on && x.file === file);
    if (!d) p.days.push(d = { day: on, file, moves: [] });
    d.moves.push(move);
    if (file) { if (!p.came || on >= p.came) { p.file = file; p.came = on; } } else if (!p.typed || on > p.typed) p.typed = on;
  };
  const all = new Map<number, PlanAudit[]>(), grew = new Map<string, Map<string, number>>();
  for (const a of audit) all.set(a.rowId, [...(all.get(a.rowId) ?? []), a]);
  const grow = (line: ProductLine, month: string, on: string, units: number) => {
    if (!units) return;
    const key = planKeyOf(line, month), of = grew.get(key) ?? grew.set(key, new Map()).get(key)!, at = on > day ? "" : on;
    of.set(at, (of.get(at) ?? 0) + units);
  };
  for (const r of rows) {
    const C = COLS[r.tab], mo = cellText(r.cells[C.mo]), month = monthLabel(r.cells[C.month]), qty = num(r.cells[C.qty]);
    if (!isOrder(mo) || qty === null) continue;
    // every unit that came or went, whatever plan it was on then
    const log0 = all.get(r.id) ?? [], cellsOf = (c: readonly Cell[] | null) => c && { month: monthLabel(c[C.month]), qty: num(c[C.qty]) ?? 0 };
    if (r.came) { const at = cellsOf(log0.find((a) => a.action === "insert")?.after ?? log0.find((a) => a.action === "update")?.before ?? null) ?? { month, qty }; grow(r.line, at.month, r.came, at.qty); }
    for (const a of log0) {
      const was = cellsOf(a.before), now = cellsOf(a.after);
      if (a.action === "update" && was && now) { grow(r.line, was.month, a.day, -was.qty); grow(r.line, now.month, a.day, now.qty); }
    }
    const p = planOf(r.line, month);
    if (r.came && r.came > day) { if (qty > 0) p.later++; continue; }
    const log = auditOf.get(r.id) ?? [];
    if (qty === 0) p.cancelled++;
    if (r.came) {
      // it was added to the plan it came with, whatever plan it was moved to since
      const first = log.find((a) => a.action === "insert"), at = first?.after ? monthLabel(first.after[C.month]) : month, into = planOf(r.line, at);
      into.added++;
      put(into, r.came, planFileOf(first?.file ?? r.file, at), { kind: "added", mo, units: (first?.after ? num(first.after[C.qty]) : qty) ?? 0, words: "", reason: "" });
    } else p.fromSheet++;
    for (const a of log) {
      if (a.action !== "update") continue;
      const at = a.after ? monthLabel(a.after[C.month]) : month, into = planOf(r.line, at);
      put(into, a.day, planFileOf(a.file, at), moveOf(a, r.tab));
      (changedRows.get(into.key) ?? changedRows.set(into.key, new Set()).get(into.key)!).add(r.id);
    }
  }
  for (const o of orders) {
    const p = plans.get(`${o.line}|${o.month}`);
    if (!p || o.planned <= 0) continue;
    const made = Math.min(o.made, o.planned);
    p.orders++; p.planned += o.planned; p.made += made; p.left += o.planned - made;
    if (o.late) p.late++;
  }
  for (const p of plans.values()) { p.changed = changedRows.get(p.key)?.size ?? 0; p.days.sort((a, b) => b.day.localeCompare(a.day)); p.grew = [...(grew.get(p.key) ?? [])].map(([day, units]) => ({ day, units })).filter((g) => g.units !== 0).sort((a, b) => (a.day || "9").localeCompare(b.day || "9")); }
  // the old rows of no month hold no order the plans follow: they are no plan
  return [...plans.values()].filter((p) => p.month || p.orders).sort((a, b) => PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line) || monthLabelSortKey(b.month) - monthLabelSortKey(a.month));
}

/** A week plan of the transformers: what came, and how many of the components it asked for were finished. */
export interface WeekPlan {
  week: number; file: string | null; came: string | null;
  /** Its lines in the file; null = it came from the sheet. */
  lines: number | null;
  asked: number; finished: number;
  /** The day it is counted to: the page's day for the week in work, its own last recorded day for one that is over. */
  countedTo: string | null;
  /** The week that took its place; null = in work. */
  replacedBy: number | null;
}
