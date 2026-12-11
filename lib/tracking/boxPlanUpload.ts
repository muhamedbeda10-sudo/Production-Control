import { CALC_COLS as C, ENG, type Cell } from "./engine";
import type { ColumnMap } from "../domain/planColumns";
import { clean, differences, monthOfName, rowKey, sameCell, withChanges, type MovedOrder, type PlanDiff } from "./planUpload";
import { MONTH_SHORT } from "@/lib/domain/dates";
import { normMo, typedMo as typedMoOf, isMoNumber } from "@/lib/domain/mo";

// The LV panels' and meter boxes' monthly plan files into the engine's LV and MB plans (#243, Beda 10-12): the planning
// department's "Sub-Station Production Plan MM-YYYY" (USS / PSS panels -> the LV plan) and "Meter Box Production Plan
// MM-YYYY" (-> the MB plan). Sheet named MM-YYYY, row 1 the headers, row 2 the revision, the orders from row 3, a Total
// row last. The columns are found by their header (a renamed or moved column is found again; a missing one refuses the
// file). Same review and Confirm as the TX file: nothing changes before Confirm. A new order is a plan row with its
// stage cells blank and its key and stage rows (calc) made the way the engine makes them for a row typed into the plan.

type Grid = Cell[][];
export type BoxLine = "LV" | "MB";
const FIRST = 3; // plan rows before this are the plan's header rows
const P = ENG.PLAN;

/** A file column, by its header (row 1). */
type Field = "soi" | "product" | "fg" | "mo" | "bom" | "sec" | "qty" | "osp";
export const HEAD: Record<Field, RegExp> = {
  soi: /^soi$/i, product: /^product$/i, fg: /^fg\s*code$/i, mo: /^mo#?$/i, bom: /^bom\b/i, sec: /^sec\s*item$/i,
  qty: /^(planned\s*)?qty$/i, osp: /^osp\b/i,
};
/** The fields each file must have (the panels' BoM is their design number; a meter box's file has none). */
export const NEEDS: Record<BoxLine, Field[]> = { LV: ["soi", "product", "fg", "mo", "bom", "sec", "qty"], MB: ["soi", "product", "fg", "mo", "sec", "qty"] };
/** The LV plan holds panels only: its line is the product (USS / PSS). */
const LV_PRODUCTS = ["USS", "PSS"];
/** The meter boxes tracked (Beda 10-12): the DMB and SMB models; CT MB, Remote MB and the rest of the Meter Box file
 *  stay out of the app. */
const MB_TRACKED = /^(DMB|SMB)\b/i;
const LABEL: Record<BoxLine, string> = { LV: "LV panels (Sub-Station)", MB: "Meter Box" };
/** A field's header, for a file that lacks it. */
const HEAD_NAME: Record<Field, string> = { soi: "SOI", product: "Product", fg: "FG Code", mo: "MO", bom: "BoM", sec: "SEC Item", qty: "Planned Qty", osp: "OSP" };

/** The plan cells of the stages, per part: [first, last] (the Key column after them). */
const stageCells = (line: BoxLine): [number, number] => [P[line].doneFrom, P[line].doneTo];
/** The cells an outsourced order takes out (OSP): a panel's enclosure ("OSP Encloser" in the file), a meter box's
 *  every part (bought outside whole). */
const ospCells = (line: BoxLine): [number, number] => (line === "LV" ? [11, 15] : stageCells(line));

export interface BoxPlanFile {
  line: BoxLine; month: string; lines: Cell[][]; issues: string[]; partial?: true;
  /** refused for its layout: a column the reader needs has no header it knows (the AI can find it, #248) */ layout?: true;
  /** The file's orders of products the line does not track (CT MB, Remote MB …): left out, listed in the review. */
  skipped?: { mo: string; product: string; qty: Cell }[];
}

/** A typed MO: the short form the screens show ("16637", "11956-003") gets the plan's "SF01/MO/" back. */
const typedMo = (v: unknown) => typedMoOf(v, "SF01");
const moOf = (line: BoxLine, r: readonly Cell[]) => normMo(r[P[line].mo]);
const blankOsp = (v: Cell) => v === "" || v === "-" || v === 0 || /^(no|n\/a)$/i.test(String(v).trim());
/** A whole order bought outside: its OSP cell is its quantity, or says OSP / Yes. */
const wholeOsp = (v: Cell, qty: Cell) => (typeof qty === "number" && Number(v) === qty) || /^(osp|yes|y)$/i.test(String(v).trim());

/** The file's columns by their header; the fields not found. */
export function boxColumns(head: readonly unknown[], line: BoxLine): { cols: Partial<Record<Field, number>>; missing: Field[] } {
  const cols: Partial<Record<Field, number>> = {};
  head.forEach((h, i) => {
    const t = String(clean(h));
    for (const f of Object.keys(HEAD) as Field[]) if (cols[f] === undefined && HEAD[f].test(t)) cols[f] = i;
  });
  return { cols, missing: NEEDS[line].filter((f) => cols[f] === undefined) };
}

/** A plan row of the line (the engine's columns), its stages blank. */
function planRow(line: BoxLine, f: { month: string; soi: Cell; product: Cell; fg: Cell; mo: string; design: Cell; sec: Cell; qty: Cell }): Cell[] {
  const B = P[line], c: Cell[] = Array(B.key + 1).fill("");
  c[B.week!] = f.month; // the plan's MONTH column
  c[B.soi] = f.soi; c[B.product!] = f.product; c[B.fg] = f.fg; c[B.mo] = f.mo; c[6] = f.design; c[7] = f.sec; c[B.qty] = f.qty;
  c[9] = 0; c[10] = f.qty; // Done / Remaining: the engine counts them
  return c;
}

/** The file's orders as plan rows of the line, checked. `map` = the columns the AI found in a file whose layout
 *  changed (checked, lib/domain/planColumns.ts): read instead of the headers. */
export function readBoxPlanSheet(line: BoxLine, grid: readonly (readonly unknown[])[], sheetName: string, fileName = "", map?: ColumnMap): BoxPlanFile {
  const issues: string[] = [];
  const month = monthOfName(sheetName) ?? monthOfName(fileName) ?? "";
  if (!month) issues.push(`the sheet "${sheetName}" names no month (MM-YYYY)`);
  const cols: Partial<Record<Field, number>> = map ? map.cols : boxColumns(grid[0] ?? [], line).cols;
  const missing = NEEDS[line].filter((f) => cols[f] === undefined);
  if (missing.length) return { line, month, lines: [], layout: true, issues: [...issues, `not the ${LABEL[line]} plan layout: no ${missing.map((m) => HEAD_NAME[m]).join(", ")} column in row 1`] };
  const at = (src: readonly unknown[], f: Field) => (cols[f] === undefined ? "" : clean(src[cols[f]!]));
  const lines: Cell[][] = [], skipped: NonNullable<BoxPlanFile["skipped"]> = [];
  const seen = new Map<string, number>();
  const from = map ? map.first : 2;
  for (let i = from; i < grid.length; i++) {
    const src = grid[i] ?? [];
    const mo = normMo(at(src, "mo"));
    if (!mo) continue;
    const qty = at(src, "qty"), product = at(src, "product");
    if (line === "MB" && !MB_TRACKED.test(String(product))) { skipped.push({ mo, product: String(product), qty }); continue; }
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 0) issues.push(`row ${i + 1} (${mo}): the quantity "${qty}" is not a whole number`);
    if (line === "LV" && !LV_PRODUCTS.includes(String(product).toUpperCase())) issues.push(`row ${i + 1} (${mo}): the product "${product}" is not a panel (USS or PSS)`);
    if (seen.has(mo)) issues.push(`row ${i + 1}: ${mo} is also on row ${seen.get(mo)}`);
    seen.set(mo, i + 1);
    const c = planRow(line, { month, soi: at(src, "soi"), product: line === "LV" ? String(product).toUpperCase() : product, fg: at(src, "fg"), mo, design: at(src, "bom"), sec: at(src, "sec"), qty });
    // outsourced: the panel's enclosure, or a meter box order bought outside whole (its OSP = its quantity)
    const osp = at(src, "osp");
    if (!blankOsp(osp)) {
      const [a, b] = ospCells(line);
      if (wholeOsp(osp, qty)) c.fill("OSP", a, b + 1);
      else issues.push(`row ${i + 1} (${mo}): OSP "${osp}" of ${qty}: only ${line === "LV" ? "the whole enclosure" : "a whole order"} can be bought outside (its quantity, OSP or Yes)`);
    }
    lines.push(c);
  }
  if (!lines.length) issues.push(`no ${line === "MB" ? "DMB or SMB orders" : "orders"} from row ${from + 1} on`);
  return { line, month, lines, issues, skipped };
}

/** What the file changes on an order already in the list: its quantity. */
const FIELDS = (line: BoxLine): [string, number][] => [["Quantity", P[line].qty]];
/** The order's model (which product it is): a file's difference here is shown and applied only when the person ticks
 *  it; a typed order corrects it (#400). */
const MODEL = (line: BoxLine): [string, number][] => [["FG", P[line].fg], ["Product", P[line].product!], ["Design", 6]];

const lc = (v: Cell) => String(v ?? "").trim().toLowerCase();

/** The end of the plan's order rows: its TOT row, else its length (the engine's own reading, orders.ts). */
const lastData = (plan: Grid) => { for (let r = FIRST; r < plan.length; r++) if (String(plan[r]?.[0] ?? "").trim() === "TOT") return r; return plan.length; };

/** The file against the list: new orders (keyed, with their stage rows), changed quantities, orders not in the file.
 *  `plan` = the engine's plan grid of the line (header rows included), `calc` its calc grid; `fix` = the MOs whose model
 *  differences the person ticked to apply (#400; a typed order applies its own). */
export function boxPlanDiff(file: BoxPlanFile, plan: Grid, calc: Grid, fix: ReadonlySet<string> = new Set()): PlanDiff {
  const { line } = file, B = P[line], end = lastData(plan);
  // one pass over the list's orders: where each MO + month is, the keys taken, the highest serial number (SN)
  const at = new Map<string, number>(), monthOfMo = new Map<string, string>(), keys = new Set<string>();
  let sn = 0;
  for (let i = FIRST; i < end; i++) {
    const r = plan[i], mo = moOf(line, r);
    if (typeof r[0] === "number") sn = Math.max(sn, r[0]);
    if (r[B.key] !== "") keys.add(lc(r[B.key]));
    if (!mo) continue;
    at.set(rowKey(mo, r[B.week!]), i);
    monthOfMo.set(mo, String(r[B.week!] ?? ""));
  }
  // a new key the way the engine gives a row typed into the plan one (orders.ts): <tab>-N<n>, the first n no key has
  const used = new Set<string>([...calc.map((r) => lc(r[C.moKey])), ...keys]);
  let n = 0;
  const nextKey = () => { do n++; while (used.has(lc(`${line}-N${n}`))); return `${line}-N${n}`; };
  // the stage rows a new order gets: the line's plan column -> its stage row, from the orders' rows; the last one of
  // each column wins, as in the engine's template (orderStages.ts)
  const tmpl = new Map<number, Cell[]>();
  for (const r of calc) { const pc = r[C.planCol]; if (keys.has(lc(r[C.moKey])) && typeof pc === "number") tmpl.set(pc, r); }
  const cols = [...tmpl.keys()].sort((a, b) => a - b);
  const added: PlanDiff["added"] = [], changed: PlanDiff["changed"] = [], otherMonth: PlanDiff["otherMonth"] = [], calcAdd: Cell[][] = [];
  const inFile = new Set<string>();
  for (const line0 of file.lines) {
    const mo = moOf(line, line0);
    inFile.add(mo);
    const i = at.get(rowKey(mo, file.month));
    if (i === undefined && monthOfMo.has(mo)) { otherMonth.push({ mo, month: monthOfMo.get(mo)! }); continue; }
    if (i === undefined) {
      const row = [...line0], key = nextKey();
      row[B.key] = key;
      row[0] = ++sn;
      for (const pc of cols) {
        const v = row[pc];
        if (v === "-" || v === "OSP") continue;
        const t = tmpl.get(pc)!;
        calcAdd.push([key, t[1], t[C.tab], pc, "", t[C.stage], t[C.part], ""]);
      }
      added.push({ mo, cells: row, marked: [], unknownBom: false });
      continue;
    }
    const was = plan[i];
    const set = FIELDS(line).filter(([, c]) => !sameCell(was[c], line0[c])).map(([field, col]) => ({ field, col, was: was[col], now: line0[col] }));
    const model = differences(MODEL(line), was, line0), apply = file.partial || fix.has(mo);
    if (apply) set.push(...model);
    const kept = apply ? [] : model;
    if (set.length || kept.length) changed.push({ mo, at: i, set, kept, next: withChanges(was, set) });
  }
  const notInFile = file.partial ? [] : [...at].flatMap(([k, i]) => { const mo = k.slice(0, k.indexOf("|")); return sameCell(plan[i][B.week!], file.month) && !inFile.has(mo) ? [{ mo, qty: plan[i][B.qty] }] : []; });
  // after the month's last order; else after the last order of an earlier month; else at the top; never past TOT
  const newestFirst = ENG.monthsSort([...new Set([...monthOfMo.values(), file.month])]);
  const upTo = new Set(newestFirst.slice(newestFirst.indexOf(file.month)));
  let insertAt = FIRST;
  for (let i = FIRST; i < end; i++) if (upTo.has(String(plan[i][B.week!] ?? ""))) insertAt = i + 1;
  return { month: file.month, added, changed, notInFile, otherMonth, insertAt, calc: calcAdd };
}

/** A month's orders and units in the line's plan grid. */
export function boxMonthTotals(line: BoxLine, plan: Grid, month: string): [number, number] {
  const rows = plan.slice(FIRST, lastData(plan)).filter((r) => sameCell(r[P[line].week!], month) && moOf(line, r));
  return [rows.length, rows.reduce((s, r) => s + (Number(r[P[line].qty]) || 0), 0)];
}

type PlanRun = { sum: Cell[][]; status: Cell[][] };
/** The orders whose figures the change moves: every order already in the list whose done units or status change, and
 *  every new order that starts with units done. `*Run` = the engine's plans[line] of each grid. */
export function boxMovedOrders(line: BoxLine, before: Grid, beforeRun: PlanRun, after: Grid, afterRun: PlanRun): MovedOrder[] {
  const B = P[line], fig = (run: PlanRun, k: number) => ({ done: Number(run.sum[k]?.[1]) || 0, status: String(run.status[k]?.[0] ?? "") });
  const id = (r: readonly Cell[]) => `${String(r[B.key] ?? "")}|${moOf(line, r)}`;
  const was = new Map(before.slice(FIRST, lastData(before)).map((r, k) => [id(r), fig(beforeRun, k)]));
  return after.slice(FIRST, lastData(after)).flatMap((r, k) => {
    if (!moOf(line, r)) return [];
    const now = fig(afterRun, k), old = was.get(id(r)) ?? null;
    const moved = old ? old.done !== now.done || old.status !== now.status : now.done > 0;
    return moved ? [{ mo: moOf(line, r), month: String(r[B.week!] ?? ""), was: old, now }] : [];
  });
}

/** What the review shows of a new order. */
export const boxAddedView = (line: BoxLine, a: PlanDiff["added"][number]) => ({
  mo: a.mo, bom: String(a.cells[6] || a.cells[P[line].fg] || ""), qty: Number(a.cells[P[line].qty]) || 0,
  remark: String(a.cells[P[line].product!] ?? ""), marked: a.cells.includes("OSP") ? ["OSP"] : [], unknownBom: false,
});

// ---------- one order by hand ----------

/** One LV or MB order typed on the Plan Tracker: the same checks, review and Confirm as the monthly file. An order
 *  already in the list takes the quantity, product, FG and BOM typed (a quantity of 0 cancels it; a cancel or a model
 *  corrected needs a reason, #400); a new one is added to its month. */
export interface TypedBoxOrder { month: string; mo: string; product: string; fg: string; soi?: string; design?: string; sec?: string; qty: number; osp?: boolean }

export function typedBoxOrderFile(line: BoxLine, typed: TypedBoxOrder, inList: TypedBoxOrder | null = null, months: readonly string[] | null = null): BoxPlanFile {
  // an order of the list keeps everything but its quantity and its model (product, FG, BOM: a correction, #400)
  const or = (t: string | undefined, was: string | undefined) => String(t ?? "").trim() || was;
  const o: TypedBoxOrder = inList ? { ...inList, qty: typed.qty, product: or(typed.product, inList.product)!, fg: or(typed.fg, inList.fg)!, design: or(typed.design, inList.design) } : typed;
  const issues: string[] = [];
  const mo = typedMo(o.mo);
  if (!Number.isInteger(o.qty) || o.qty < 0 || o.qty > 99999) issues.push("the quantity must be a whole number from 0 to 99999");
  if (!inList) {
    if (!/^[A-Z][a-z]{2}-20\d\d$/.test(o.month) || !MONTH_SHORT.includes(o.month.slice(0, 3)) || (months && !months.includes(o.month))) issues.push("pick the plan month");
    if (!isMoNumber(mo)) issues.push(`"${o.mo}" is not an MO number (like SF01/MO/16637)`);
    if (!String(o.fg ?? "").trim()) issues.push("the FG code is needed");
  }
  // the product is checked when it is typed: a new order's, or a correction (an order of the list keeps its own)
  if (!inList || o.product !== inList.product) {
    if (line === "LV" && !LV_PRODUCTS.includes(String(o.product ?? "").trim().toUpperCase())) issues.push("the product is USS or PSS");
    if (line === "MB" && !MB_TRACKED.test(String(o.product ?? "").trim())) issues.push("the product is a DMB or SMB model (the other meter boxes are not tracked)");
  }
  const c = planRow(line, {
    month: o.month, soi: String(o.soi ?? "").trim(), product: line === "LV" ? String(o.product ?? "").trim().toUpperCase() : String(o.product ?? "").trim(),
    fg: String(o.fg ?? "").trim(), mo, design: String(o.design ?? "").trim(), sec: String(o.sec ?? "").trim(), qty: o.qty,
  });
  if (o.osp && !inList) c.fill("OSP", ospCells(line)[0], ospCells(line)[1] + 1);
  return { line, month: o.month, lines: issues.length ? [] : [c], issues, partial: true };
}

/** The plan months a box MO sits in, in the list's order (as orderMonthsOf). */
export function boxOrderMonthsOf(line: BoxLine, plan: Grid, mo: string): string[] {
  const B = P[line], want = typedMo(mo);
  return [...new Set(plan.slice(FIRST, lastData(plan)).filter((x) => moOf(line, x) === want).map((x) => String(x[B.week!] ?? "").trim()))];
}

/** An order of the line's list, for the edit form: its row of `month` when given (REC-7), else its first. */
export function boxOrderOf(line: BoxLine, plan: Grid, mo: string, month?: string): TypedBoxOrder | null {
  const B = P[line], want = typedMo(mo);
  const r = plan.slice(FIRST, lastData(plan)).find((x) => moOf(line, x) === want && (!month || String(x[B.week!] ?? "").trim() === month));
  if (!r) return null;
  const s = (c: number) => String(r[c] ?? "").trim();
  const [a, b] = ospCells(line);
  return { month: s(B.week!), mo: want, product: s(B.product!), fg: s(B.fg), soi: s(B.soi), design: s(6), sec: s(7), qty: Number(r[B.qty]) || 0, osp: r.slice(a, b + 1).every((v) => v === "OSP") };
}

/** The months an order can be typed into: the list's, and the month after the newest. */
export function boxPlanMonthsOf(line: BoxLine, plan: Grid): string[] {
  const have = ENG.monthsSort([...new Set(plan.slice(FIRST, lastData(plan)).map((r) => String(r[P[line].week!] ?? "").trim()))]);
  const newest = have[0];
  if (!newest) return [];
  const k = MONTH_SHORT.indexOf(newest.slice(0, 3)), y = Number(newest.slice(4));
  return [k === 11 ? `Jan-${y + 1}` : `${MONTH_SHORT[k + 1]}-${y}`, ...have];
}
