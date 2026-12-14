import { CALC_COLS as C, ENG, type Cell } from "./engine";
import { markItems, markRules, notNeededItems, remarkItems } from "./planMarks";
import { MONTH_SHORT } from "@/lib/domain/dates";
import { normMo, typedMo, isMoNumber } from "@/lib/domain/mo";

// The TX monthly plan file put into the engine's plan list (Beda 09-12 18:01: plans are uploaded as a file, the
// changes reviewed, then confirmed). The file is the planning department's own monthly plan ("12-2026 Rev_2.0"): its
// sheet is named MM-YYYY, row 1 the headers, row 2 the totals, the orders from row 3, in fixed columns A..Q. Nothing
// is changed in the list before Confirm; a new order gets "-" on the items its model does not have (D216) and its
// stage rows (calc) like every other order.

type Grid = Cell[][];
/** The engine's month order, newest first. */
const monthsSort = ENG.monthsSort;
const TX = ENG.PLAN.TX;
const WIDTH = TX.key + 1; // a plan row's cells, up to the Key column
const REMARKS = 54;
const FIRST = 3; // plan rows before this are the sheet's header rows
/** File column (0-based) → plan column. */
export const COLS = { soi: [1, 3], urgent: [2, 4], cust: [3, 5], fg: [4, 6], mo: [5, 7], bom: [6, 8], kva: [7, 9], kv: [8, 10], type: [9, 11], pt: [10, 12], sec: [11, 13], qty: [12, 14], fins: [13, 15], tank: [14, 16], core: [15, 17], rem: [16, REMARKS] } as const;
const HEAD: [number, RegExp][] = [[5, /^mo$/i], [6, /^bom/i], [12, /^qty$/i], [13, /^osp$/i], [16, /^remarks$/i]];
/** The plan cells an outsourced (OSP) component covers: Core -> Core Frame, Tank -> Tank. */
const OSP_CELLS = { core: 21, tank: 31 } as const;

/** The file's orders as plan rows. */
export interface TxPlanFile {
  line: "TX"; month: string; lines: Cell[][]; issues: string[]; /** one typed order, not the whole month */ partial?: true;
}

export const clean = (v: unknown): Cell => (typeof v === "string" ? v.replace(/ /g, " ").trim() : typeof v === "number" ? v : v === null || v === undefined ? "" : String(v));
const moOf = (r: readonly Cell[]) => normMo(r[TX.mo]);
const isOsp = (v: Cell) => v !== "" && v !== "-";

/** "12-2026" (the sheet's name) or "12-2026 Rev_2.0.xlsx" (the file's) → "Dec-2026". */
export function monthOfName(name: string): string | null {
  const m = /(?:^|\D)(\d{1,2})-(20\d\d)(?:\D|$)/.exec(name);
  const k = m ? Number(m[1]) : 0;
  return m && k >= 1 && k <= 12 ? `${MONTH_SHORT[k - 1]}-${m[2]}` : null;
}

/** The file's orders as plan rows (month, the file's columns in the plan's places, OSP cells), checked. A file whose
 *  columns are not A..Q is refused for its layout. */
export function readTxPlanSheet(grid: readonly (readonly unknown[])[], sheetName: string, fileName = ""): TxPlanFile {
  const issues: string[] = [];
  const month = monthOfName(sheetName) ?? monthOfName(fileName) ?? "";
  if (!month) issues.push(`the sheet "${sheetName}" names no month (MM-YYYY)`);
  const head = (grid[0] ?? []).map((v) => String(clean(v)));
  const off = HEAD.filter(([c, re]) => !re.test(head[c] ?? ""));
  if (off.length) return { line: "TX", month, lines: [], issues: [...issues, `not the TX monthly plan layout: column ${off.map(([c]) => String.fromCharCode(65 + c)).join(", ")} should read ${off.map(([, re]) => re.source.replace(/[\^$]/g, "").replace(/\/i$/, "")).join(", ")}`] };
  // file column -> plan column: the fixed A..Q
  const cols = Object.values(COLS) as (readonly [number, number])[];
  const lines: Cell[][] = [];
  const seen = new Map<string, number>();
  for (let i = 2; i < grid.length; i++) {
    const src = grid[i] ?? [];
    const c: Cell[] = Array(WIDTH).fill("");
    for (const [from, to] of cols) c[to] = clean(src[from]);
    const mo = moOf(c);
    if (!mo) continue;
    c[TX.month] = month;
    c[TX.mo] = String(c[TX.mo]);
    const qty = c[TX.qty];
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 0) issues.push(`row ${i + 1} (${mo}): the quantity "${qty}" is not a whole number`);
    if (!String(c[TX.bom]).trim()) issues.push(`row ${i + 1} (${mo}): no BoM`);
    if (seen.has(mo)) issues.push(`row ${i + 1}: ${mo} is also on row ${seen.get(mo)}`);
    seen.set(mo, i + 1);
    for (const k of ["core", "tank"] as const) if (isOsp(c[COLS[k][1]])) c.fill("OSP", OSP_CELLS[k], OSP_CELLS[k] + 5);
    lines.push(c);
  }
  if (!lines.length) issues.push(`no orders from row 3 on`);
  return { line: "TX", month, lines, issues };
}

/** What the file changes on an order already in the list: its quantity, and with it the remark that explains it. */
const FIELDS: [string, number][] = [["Quantity", TX.qty], ["Remarks", REMARKS]];
/** The order's model: a file's difference here is shown and applied only when the person ticks it; a typed order
 *  corrects it (#400). */
const MODEL: [string, number][] = [["BoM", TX.bom], ["FG", TX.fg]];
/** The fields that say which model an order is, on every line (TX above; LV / MB: lib/tracking/boxPlanUpload.ts). */
const MODEL_FIELDS: ReadonlySet<string> = new Set(["BoM", "FG", "Product", "Design"]);
/** The review's line for the items a corrected BoM changes ("-" on the plan row: the model does not have them). */
const NOT_NEEDED_FIELD = "Not needed";

/** One field an order changes: what it was and is; `col` = its plan cell (-1: several, as `next` holds them). */
export interface FieldChange { field: string; was: Cell; now: Cell; col: number }
export interface PlanChange {
  mo: string; at: number;
  /** What Confirm changes (applied: `next`). */
  set: FieldChange[];
  /** The model differences a monthly file shows and Confirm leaves, until they are ticked (`fix`). */
  kept: FieldChange[];
  /** The order's plan row after Confirm. */
  next: Cell[];
}

/** What a change does to an order (#400): it cancels it (its quantity goes to 0) and / or corrects its model. */
export function changeKinds(set: readonly FieldChange[]): { cancel: boolean; model: boolean } {
  const q = set.find((s) => s.field === "Quantity");
  return { cancel: !!q && Number(q.now) === 0 && Number(q.was) > 0, model: set.some((s) => MODEL_FIELDS.has(s.field)) };
}

/** Why a change must be said (#400): it cancels an order or corrects its model; null when it does neither. */
export function reasonAskedOf(changed: readonly { set: readonly FieldChange[] }[]): string | null {
  const kinds = changed.map((c) => changeKinds(c.set));
  return kinds.some((k) => k.cancel) ? "Say why the order is cancelled." : kinds.some((k) => k.model) ? "Say why the order's model is corrected." : null;
}

/** The differences on `cols` between an order of the list and the file's (or typed) line: a blank in the line is no
 *  difference (it never wipes the list's). */
export const differences = (cols: readonly [string, number][], was: readonly Cell[], now: readonly Cell[]): FieldChange[] =>
  cols.filter(([, c]) => String(now[c] ?? "").trim() !== "" && !sameCell(was[c], now[c])).map(([field, col]) => ({ field, col, was: was[col], now: now[col] }));

/** A typed field of an order of the list: blank keeps the list's value (a correction never wipes one). */
export const typedOr = <T>(typed: string | undefined | null, was: T): string | T => String(typed ?? "").trim() || was;

/** An order's units done in an engine run of its plan (`at`: its row in the plan grid, header rows included). */
export const doneOf = (run: { sum: Cell[][] }, at: number): number => Number(run.sum[at - FIRST]?.[1]) || 0;

/** An order's row with `set` applied (a field of col -1 is already in the row given). */
export function withChanges(row: readonly Cell[], set: readonly FieldChange[]): Cell[] {
  const out = [...row];
  for (const s of set) if (s.col >= 0) out[s.col] = s.now;
  return out;
}
/** What a plan file changes in its plan list (any line). */
export type PlanDiff = TxPlanDiff;
export interface TxPlanDiff {
  month: string;
  /** New orders, as plan rows ready to add (key, marks). */
  added: { mo: string; cells: Cell[]; marked: string[]; unknownBom: boolean }[];
  /** Orders of the list whose figures the file changes (index in the plan grid). */
  changed: PlanChange[];
  /** Orders of the month in the list that the file does not have: left as they are. */
  notInFile: { mo: string; qty: Cell }[];
  /** Orders the file has under this month but the list keeps under another: left there. */
  otherMonth: { mo: string; month: string }[];
  /** The grid index the new orders go before (after the month's last order; the end when none is later). */
  insertAt: number;
  /** The stage rows (calc) of the new orders. */
  calc: Cell[][];
}

export const sameCell = (a: Cell, b: Cell) => String(a ?? "").trim() === String(b ?? "").trim();
export const rowKey = (mo: string, month: Cell) => `${mo}|${String(month ?? "").trim()}`;

/** The row of the list a month's file (or an order typed for the month) moves into its month (#739, Beda 14-12: "the
 *  month's file moves it itself"): the order's one row, when that row's month is earlier than the file's. An order in
 *  two months, or in a later one, is left where it is (`otherMonth`). The row keeps its place and key, so its
 *  production follows it. */
export function rowToMove(rows: readonly number[] | undefined, monthAt: (i: number) => Cell, month: string): number | undefined {
  if (rows?.length !== 1) return undefined;
  const was = String(monthAt(rows[0]) ?? "").trim(), order = monthsSort([was, month]);
  return order.length === 2 && order[0] === month ? rows[0] : undefined;
}

/** The review's line for an order moved into the file's month. */
export const MONTH_FIELD = "Month";
const keyNo = (k: Cell) => Number(/^TX-(\d+)$/.exec(String(k ?? ""))?.[1] ?? 0);

/** The file against the list: new orders (marked, keyed, with their stage rows), changed figures, orders not in the
 *  file. `plan` = the engine's plan:TX grid (header rows included), `calc` its calc grid, `pmap` the Parts Map. `fix` =
 *  the MOs whose model differences the person ticked to apply (#400); a typed order applies its own. */
export function txPlanDiff(file: TxPlanFile, plan: Grid, calc: Grid, pmap: Grid, fix: ReadonlySet<string> = new Set()): TxPlanDiff {
  // an order may sit in more than one plan month (D215): each month's row is its own, so a revision of one month
  // changes that month's row (keyed by MO + month), never the other's (audit LOG-13)
  const at = new Map<string, number>(), monthOfMo = new Map<string, string>(), rowsOf = new Map<string, number[]>();
  plan.forEach((r, i) => {
    if (i < FIRST || !moOf(r)) return;
    at.set(rowKey(moOf(r), r[TX.month]), i);
    monthOfMo.set(moOf(r), String(r[TX.month] ?? ""));
    rowsOf.set(moOf(r), [...(rowsOf.get(moOf(r)) ?? []), i]);
  });
  const rules = markRules(plan.slice(FIRST), pmap);
  // a key no plan row and no stage row has yet
  let next = Math.max(0, ...plan.slice(FIRST).map((r) => keyNo(r[TX.key])), ...calc.map((r) => keyNo(r[C.moKey]))) + 1;
  // the stage rows a TX order gets: those of the order with the most (an outsourced order has fewer), in its order,
  // and any stage only other orders have after them
  const byKey = new Map<string, Cell[][]>();
  for (const r of calc) if (keyNo(r[C.moKey])) byKey.set(String(r[C.moKey]), [...(byKey.get(String(r[C.moKey])) ?? []), r]);
  const stage = (r: readonly Cell[]) => `${r[C.planCol]}|${r[C.stage]}|${r[C.part]}`;
  const tmpl = new Map<string, Cell[]>();
  for (const rows of [...byKey.values()].sort((a, b) => b.length - a.length)) for (const r of rows) if (!tmpl.has(stage(r))) tmpl.set(stage(r), r);
  const added: TxPlanDiff["added"] = [], changed: PlanChange[] = [], otherMonth: TxPlanDiff["otherMonth"] = [], calcAdd: Cell[][] = [];
  const inFile = new Set<string>();
  for (const line of file.lines) {
    const mo = moOf(line);
    inFile.add(mo);
    const move = at.has(rowKey(mo, file.month)) ? undefined : rowToMove(rowsOf.get(mo), (k) => plan[k][TX.month], file.month);
    const i = at.get(rowKey(mo, file.month)) ?? move;
    if (i === undefined && monthOfMo.has(mo)) { otherMonth.push({ mo, month: monthOfMo.get(mo)! }); continue; }
    if (i === undefined) {
      const { row, marked, unknownBom } = markItems(line, rules);
      const key = `TX-${next++}`;
      row[TX.key] = key;
      for (const t of tmpl.values()) if (row[Number(t[C.planCol])] !== "OSP") calcAdd.push([key, "TX", "TX", t[C.planCol], "", t[C.stage], t[C.part], ""]);
      added.push({ mo, cells: row, marked, unknownBom });
      continue;
    }
    const was = plan[i];
    // a file changes the remark with the quantity, and a blank remark in it never wipes the list's; one typed order
    // takes the quantity and the remark as typed
    const set = (!file.partial && sameCell(was[TX.qty], line[TX.qty]) ? []
      : FIELDS.filter(([, c]) => !sameCell(was[c], line[c]) && (file.partial || c === TX.qty || String(line[c] ?? "").trim() !== "")))
      .map(([field, col]) => ({ field, col, was: was[col], now: line[col] }));
    if (move !== undefined) set.unshift({ field: MONTH_FIELD, col: TX.month, was: was[TX.month], now: file.month });
    const model = differences(MODEL, was, line), apply = file.partial || fix.has(mo);
    if (apply) set.push(...model);
    let after = withChanges(was, set);
    // a corrected BoM: the items its model does not have are marked "-" as on a new order of it (an old mark cleared)
    if (apply && model.some((m) => m.col === TX.bom)) {
      after = remarkItems(after, rules).row;
      const [a, b] = [notNeededItems(was), notNeededItems(after)].map((x) => x.join(", ") || "none");
      if (a !== b) set.push({ field: NOT_NEEDED_FIELD, col: -1, was: a, now: b });
    }
    const kept = apply ? [] : model;
    if (set.length || kept.length) changed.push({ mo, at: i, set, kept, next: after });
  }
  const notInFile = file.partial ? [] : plan.flatMap((r, i) => (i >= FIRST && moOf(r) && sameCell(r[TX.month], file.month) && !inFile.has(moOf(r)) ? [{ mo: moOf(r), qty: r[TX.qty] }] : []));
  // after the month's last order; else after the last order of the latest earlier month; else at the top
  const newestFirst = monthsSort([...new Set([...plan.slice(FIRST).map((r) => String(r[TX.month] ?? "")).filter(Boolean), file.month])]);
  const upTo = new Set(newestFirst.slice(newestFirst.indexOf(file.month)));
  let insertAt = FIRST;
  plan.forEach((r, i) => { if (i >= FIRST && upTo.has(String(r[TX.month] ?? ""))) insertAt = i + 1; });
  return { month: file.month, added, changed, notInFile, otherMonth, insertAt, calc: calcAdd };
}

/** The plan and calc grids with the diff applied (the same order the database will hold). */
export function applyTxPlanDiff(plan: Grid, calc: Grid, d: TxPlanDiff): { plan: Grid; calc: Grid } {
  const byRow = new Map(d.changed.map((c) => [c.at, c]));
  const out = plan.map((r, i) => {
    const ch = byRow.get(i);
    return ch?.set.length ? ch.next : r;
  });
  return { plan: [...out.slice(0, d.insertAt), ...d.added.map((a) => a.cells), ...out.slice(d.insertAt)], calc: [...calc, ...d.calc] };
}

type PlanRun = { sum: Cell[][]; status: Cell[][] };
export interface MovedOrder { mo: string; month: string; was: { done: number; status: string } | null; now: { done: number; status: string } }

/** The orders whose figures the change moves (production goes to the oldest open order of a BoM: a new older order
 *  can take units an order had): every order already in the list whose done units or status change, and every new
 *  order that starts with units done. `before` / `after` = the plan grids, `*Run` the engine's plans.TX of each. */
export function movedOrders(before: Grid, beforeRun: PlanRun, after: Grid, afterRun: PlanRun): MovedOrder[] {
  const fig = (run: PlanRun, k: number) => ({ done: doneOf(run, k + FIRST), status: String(run.status[k]?.[0] ?? "") });
  const id = (r: readonly Cell[]) => `${String(r[TX.key] ?? "")}|${moOf(r)}`;
  const was = new Map(before.slice(FIRST).map((r, k) => [id(r), fig(beforeRun, k)]));
  return after.slice(FIRST).flatMap((r, k) => {
    const now = fig(afterRun, k), old = was.get(id(r)) ?? null;
    const moved = old ? old.done !== now.done || old.status !== now.status : now.done > 0;
    return moved ? [{ mo: moOf(r), month: String(r[TX.month] ?? ""), was: old, now }] : [];
  });
}

/** A month's orders and units in a plan grid. */
export function monthTotals(plan: Grid, month: string): [number, number] {
  const rows = plan.slice(FIRST).filter((r) => sameCell(r[TX.month], month) && moOf(r));
  return [rows.length, rows.reduce((s, r) => s + (Number(r[TX.qty]) || 0), 0)];
}

/** What the review shows of a new order. */
export const addedView = (a: TxPlanDiff["added"][number]) => ({ mo: a.mo, bom: String(a.cells[TX.bom] ?? ""), qty: Number(a.cells[TX.qty]) || 0, remark: String(a.cells[REMARKS] ?? ""), marked: a.marked, unknownBom: a.unknownBom });

/** One order typed on the Plan Tracker (Beda 09-12 18:01: plans uploaded AND added / edited by hand), as a file of
 *  one line: the same checks, review and Confirm as the monthly file. An order already in the list takes the
 *  quantity, remark, BoM and FG typed (a quantity of 0 cancels it; a cancel or a model corrected needs a reason, #400);
 *  a new one is added to its month. */
export interface TypedOrder { month: string; mo: string; bom: string; qty: number; fg?: string; soi?: string; kva?: number | null; kv?: string; type?: string; remark?: string; coreOsp?: boolean; tankOsp?: boolean }
export function typedOrderFile(typed: TypedOrder, inList: TypedOrder | null = null, months: readonly string[] | null = null): TxPlanFile {
  // an order of the list keeps everything but its quantity, remark and model (BoM, FG: a correction, #400)
  const o: TypedOrder = inList ? { ...inList, month: typed.month || inList.month, qty: typed.qty, remark: typed.remark, bom: typedOr(typed.bom, inList.bom), fg: typedOr(typed.fg, inList.fg) } : typed;
  const issues: string[] = [];
  const mo = typedMo(o.mo);
  if (!Number.isInteger(o.qty) || o.qty < 0 || o.qty > 9999) issues.push("the quantity must be a whole number from 0 to 9999");
  if (!inList) {
    if (!/^[A-Z][a-z]{2}-20\d\d$/.test(o.month) || !MONTH_SHORT.includes(o.month.slice(0, 3)) || (months && !months.includes(o.month))) issues.push("pick the plan month");
    if (!isMoNumber(mo)) issues.push(`"${o.mo}" is not an MO number (like PF01/MO/45280)`);
    if (!String(o.bom ?? "").trim()) issues.push("the BoM is needed");
    if (o.kva !== null && o.kva !== undefined && !(typeof o.kva === "number" && Number.isFinite(o.kva) && o.kva >= 0)) issues.push("the KVA must be a number");
    if (!["", "-", "Dry"].includes(String(o.type ?? ""))) issues.push("the type is '-' or Dry");
  }
  const c: Cell[] = Array(WIDTH).fill("");
  c[TX.month] = o.month;
  c[TX.mo] = mo;
  c[TX.bom] = String(o.bom ?? "").trim();
  c[TX.qty] = o.qty;
  c[COLS.fg[1]] = String(o.fg ?? "").trim();
  c[COLS.soi[1]] = String(o.soi ?? "").trim();
  c[COLS.kva[1]] = o.kva ?? "";
  c[COLS.kv[1]] = String(o.kv ?? "").trim();
  c[COLS.type[1]] = String(o.type ?? "").trim() || "-";
  c[REMARKS] = String(o.remark ?? "").trim();
  for (const [k, on] of [["core", o.coreOsp], ["tank", o.tankOsp]] as const) {
    c[COLS[k][1]] = on ? "OSP" : "-";
    if (on) c.fill("OSP", OSP_CELLS[k], OSP_CELLS[k] + 5);
  }
  c[COLS.fins[1]] = "-";
  return { line: "TX", month: o.month, lines: issues.length ? [] : [c], issues, partial: true };
}

/** The plan months an MO sits in (one order may sit in two months, D215), in the list's order. */
export function orderMonthsOf(plan: Grid, mo: string): string[] {
  const want = typedMo(mo);
  return [...new Set(plan.slice(FIRST).filter((x) => moOf(x) === want).map((x) => String(x[TX.month] ?? "").trim()))];
}

/** An order of the list, for the edit form: its row of `month` (REC-7: an MO in two months is edited in the month
 *  picked, never in its first), else its first row when no month is given. */
export function orderOf(plan: Grid, mo: string, month?: string): TypedOrder | null {
  const want = typedMo(mo);
  const r = plan.slice(FIRST).find((x) => moOf(x) === want && (!month || String(x[TX.month] ?? "").trim() === month));
  if (!r) return null;
  const s = (c: number) => String(r[c] ?? "").trim();
  return { month: s(TX.month), mo: want, bom: s(TX.bom), qty: Number(r[TX.qty]) || 0, fg: s(COLS.fg[1]), soi: s(COLS.soi[1]), kva: typeof r[COLS.kva[1]] === "number" ? (r[COLS.kva[1]] as number) : null, kv: s(COLS.kv[1]), type: s(COLS.type[1]), remark: s(REMARKS), coreOsp: r[OSP_CELLS.core] === "OSP", tankOsp: r[OSP_CELLS.tank] === "OSP" };
}

/** The months an order can be typed into: the list's, and the month after the newest. */
export function planMonthsOf(plan: Grid): string[] {
  const have = monthsSort([...new Set(plan.slice(FIRST).map((r) => String(r[TX.month] ?? "").trim()).filter(Boolean))]);
  const newest = have[0];
  if (!newest) return [];
  const k = MONTH_SHORT.indexOf(newest.slice(0, 3)), y = Number(newest.slice(4));
  return [k === 11 ? `Jan-${y + 1}` : `${MONTH_SHORT[k + 1]}-${y}`, ...have];
}
