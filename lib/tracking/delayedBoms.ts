// The Delayed MOs page a row per BoM (#1083, Beda 16-12: his own layout): each line's BoMs with, per component, the
// earliest due day, the most days late, the units still left and the stage it waits at, over the BoM's MOs of one status.
// A transformer's components are the four the weekly sheet dates (Tank, Top Cover, Cable Box, Core), each with its own day
// from the sheet in force (the engine's `weekCompsOf`); an LV / MB component takes its order's due day. No figure of its
// own: the engine's Parts window, its week days and the report rows, put side by side.
import { isoOf } from "@/lib/domain/dates";
import { RECORD_STAGES } from "@/lib/domain/rules/routing";
import type { OrderParts, WeekCompDue } from "./engine/types";
import { WEEK_COMPONENT_NAME } from "./engine/weekBacklog";
import { daysLateOf, reasonOf, type MgmtRow } from "./managementReport";

/** A transformer's components in the page's order, with their short names (the weekly sheet's). */
const TX_COMPS = (["TN", "TC", "CB", "CF"] as const).map((short) => ({ short, name: WEEK_COMPONENT_NAME[short] }));

export interface DelayedBomRow {
  line: MgmtRow["line"]; status: MgmtRow["status"]; bom: string; product: string; mos: number; mosList: string;
  component: string; comp: string; compRank: number;
  /** Earliest due day (YYYY-MM-DD), most days late, units left, the earliest stage it waits at (a transformer's Delivery = MTR). */
  due: string | null; daysLate: number | null; left: number | null; waitingAt: string | null;
  /** The BoM's most days late over its components (the page's order), and its MOs' delay notes. */
  bomLate: number | null; cause: string | null; expected: string | null; action: string | null;
}

const lc = (s: string) => s.trim().toLowerCase();
const stageRank = (s: string) => { const k = RECORD_STAGES.indexOf(s); return k < 0 ? RECORD_STAGES.length : k; };
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const joined = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))].join(" · ") || null;
const minDay = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a < b ? a : b);
const maxNum = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

/** `rows` = the report's order rows (any status but Completed is read), `blocks` = the run's Parts window, `weekComps` =
 *  its transformer components' week days, `day` = the report day. Rows come per line x status x BoM x component, every
 *  BoM of a line with all of its line's components (an absent one empty) so the columns keep one order. */
export function delayedBomRows(rows: readonly MgmtRow[], blocks: readonly OrderParts[], weekComps: readonly WeekCompDue[], day: string): DelayedBomRow[] {
  const byKey = new Map(blocks.map((b) => [String(b.key), b]));
  const week = new Map(weekComps.map((w) => [`${w.key}\u0000${lc(w.component)}`, w]));
  type Cell = { due: string | null; daysLate: number | null; left: number; waitingAt: string | null; any: boolean };
  type Group = { line: MgmtRow["line"]; status: MgmtRow["status"]; bom: string; rows: MgmtRow[]; cells: Map<string, Cell> };
  const groups = new Map<string, Group>();
  const lineComps = new Map<string, { short: string; name: string }[]>();
  for (const r of rows) {
    if (r.status === "Completed") continue;
    const ek = r.key.slice(r.key.indexOf("|") + 1), b = byKey.get(ek);
    if (!b) continue;
    const bom = (b.bom || b.fgBom || r.fg || "").trim();
    if (!bom) continue;
    const tx = r.line === "TR";
    const comps: { short: string; name: string }[] = lineComps.get(r.line) ?? (tx ? [...TX_COMPS] : []);
    lineComps.set(r.line, comps);
    const gk = `${r.line}\u0000${r.status}\u0000${lc(bom)}`;
    const g: Group = groups.get(gk) ?? { line: r.line, status: r.status, bom, rows: [], cells: new Map() };
    groups.set(gk, g);
    g.rows.push(r);
    for (const c of b.components) {
      if (!tx && !comps.some((x) => lc(x.name) === lc(c.component))) comps.push({ short: c.component, name: c.component });
      const slot = comps.find((x) => lc(x.name) === lc(c.component));
      if (!slot) continue;
      const done = !c.stages.length || !c.stages[0].stage;
      const last = c.stages[c.stages.length - 1];
      const left = done || !last ? 0 : last.left;
      const at = done ? undefined : c.stages.find((s) => s.stage && s.left > 0);
      const w = tx ? week.get(`${ek}\u0000${lc(c.component)}`) : undefined;
      const sinceDay = w?.since != null ? isoOf(w.since) : null;
      const due = left <= 0 ? null : tx ? sinceDay ?? (w?.due != null ? isoOf(w.due) : null) : r.due;
      const late = left <= 0 ? null : tx ? (sinceDay ? daysBetween(sinceDay, day) : null) : r.status === "Delayed" ? daysLateOf(r, day) : null;
      const cell = g.cells.get(lc(slot.name)) ?? { due: null, daysLate: null, left: 0, waitingAt: null, any: false };
      cell.any = true; cell.left += Math.max(left, 0); cell.due = minDay(cell.due, due); cell.daysLate = maxNum(cell.daysLate, late);
      const stage = at?.stage ?? null;
      if (stage && (!cell.waitingAt || stageRank(stage) < stageRank(cell.waitingAt))) cell.waitingAt = stage;
      g.cells.set(lc(slot.name), cell);
    }
  }
  const out: DelayedBomRow[] = [];
  for (const g of groups.values()) {
    const comps = lineComps.get(g.line) ?? [];
    const cells = comps.map((c) => g.cells.get(lc(c.name)));
    const bomLate = cells.reduce<number | null>((m, c) => maxNum(m, c?.daysLate ?? null), null);
    const head = {
      line: g.line, status: g.status, bom: g.bom, product: g.rows[0].product, mos: g.rows.length, mosList: g.rows.map((r) => r.mo).join(", "),
      bomLate, cause: g.status === "Delayed" ? joined(g.rows.map(reasonOf)) : null, expected: joined(g.rows.map((r) => (r.expectedTyped ? r.expected : null))), action: joined(g.rows.map((r) => r.action)),
    };
    comps.forEach((c, i) => {
      const x = cells[i], has = !!x?.any && x.left > 0;
      const waitingAt = has && x!.waitingAt ? (g.line === "TR" && x!.waitingAt === "Delivery" ? "MTR" : x!.waitingAt) : null;
      out.push({ ...head, component: c.name, comp: c.short, compRank: i, due: has ? x!.due : null, daysLate: has ? x!.daysLate : null, left: has ? x!.left : null, waitingAt });
    });
  }
  return out;
}
