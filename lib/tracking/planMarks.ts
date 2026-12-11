// Which items a TX order needs. On the plan tab each component has five cells (Cut, Bend, Weld, Paint, Delivery) and
// Fins, Mono Frame and Drain Valve one each; an item the model does not have carries "-" in all its cells, so the
// engine never waits for it (D216). A new order takes its marks, in this order, from:
//   1. an order of the same BoM already in the plan (Beda's own rows: the "-" they all share),
//   2. the Parts Map (inputs `pmap`: line, BoM, component, ...): a component with no line for the BoM is "-",
//   3. CONFIRMED_PARTS below, for a BoM neither of those knows (Beda's answer).
// A dry-type order (type column "Dry") has no fins: Fins is "-", as on every Dry row of the sheet.
// A BoM none of the three knows is left as it is and reported. The plan upload and the hand-added order (not built yet)
// must run every new TX row through markItems, so a blank cell always means "this item is needed".
import { ENG, type Cell, type Grid } from "./engine";

/** The TX items on the plan row: name, first cell, number of cells. The six components first. */
const TX_ITEMS = [
  ["Core", 21, 5], ["Top Cover", 26, 5], ["Tank", 31, 5], ["Cable Box", 36, 5], ["Mono Box", 41, 5], ["Arrester Bracket", 46, 5],
  ["Fins", 51, 1], ["Mono Frame", 52, 1], ["Drain Valve", 53, 1],
] as const;
type TxItem = (typeof TX_ITEMS)[number][0];
const COMPONENTS = TX_ITEMS.slice(0, 6);
const { bom: BOM, mo: MO } = ENG.PLAN.TX;
const TYPE = 11;

const ALL_SIX = COMPONENTS.map(([name]) => name);
/** BoMs with no order in the plan and no Parts Map line, settled by Beda (D216): the components the model has.
 *  Beda 09-12 19:15 (card): these six BoMs (ten orders) count every component as needed until they are in the TX library. */
const CONFIRMED_PARTS: Record<string, readonly TxItem[]> = {
  "14005E17M14": ALL_SIX, "14005E19M16": ALL_SIX, "14001E13M13": ALL_SIX, "40024E11M11": ALL_SIX,
  "10019E12M12": ALL_SIX, "10003E11M11": ALL_SIX,
};

const norm = (v: Cell) => String(v ?? "").trim().toLowerCase();
const cellsOf = (row: readonly Cell[], col: number, n: number) => row.slice(col, col + n);
// the engine's own test: a cell is not needed when it holds exactly "-" or "OSP"
const notNeeded = (v: Cell) => v === "-" || v === "OSP";
const isDash = (row: readonly Cell[], col: number, n: number) => cellsOf(row, col, n).every((v) => v === "-");
const hasBlank = (row: readonly Cell[], col: number, n: number) => cellsOf(row, col, n).some((v) => !notNeeded(v));

interface MarkRules {
  /** BoM → the items every order of that BoM in the plan has as "-". */
  fromPlan: Map<string, Set<TxItem>>;
  /** BoM → the components it has (Parts Map, then CONFIRMED_PARTS). */
  parts: Map<string, Set<string>>;
}

/** The rules from the plan rows already in the list (header rows included or not) and the Parts Map. */
export function markRules(planRows: Grid, pmap: Grid): MarkRules {
  const fromPlan = new Map<string, Set<TxItem>>();
  for (const r of planRows) {
    const bom = norm(r[BOM]);
    if (!bom || !String(r[MO] ?? "").trim()) continue;
    const dashes = new Set(TX_ITEMS.filter(([, c, n]) => isDash(r, c, n)).map(([name]) => name));
    const was = fromPlan.get(bom);
    fromPlan.set(bom, was ? new Set([...was].filter((x) => dashes.has(x))) : dashes);
  }
  const parts = new Map<string, Set<string>>();
  for (const r of pmap) {
    const [line, bom, comp] = [norm(r[0]), norm(r[1]), norm(r[2])];
    if (line !== "tx" || !bom || !comp) continue;
    parts.set(bom, (parts.get(bom) ?? new Set<string>()).add(comp));
  }
  for (const [bom, has] of Object.entries(CONFIRMED_PARTS)) if (!parts.has(norm(bom))) parts.set(norm(bom), new Set(has.map(norm)));
  return { fromPlan, parts };
}

/** The items the order's model does not have, or null when nothing knows its BoM. */
function itemsWithout(row: readonly Cell[], rules: MarkRules): Set<TxItem> | null {
  const b = norm(row[BOM]);
  let out = rules.fromPlan.get(b);
  if (!out) {
    const has = rules.parts.get(b);
    if (!has) return null;
    out = new Set(COMPONENTS.filter(([name]) => !has.has(norm(name))).map(([name]) => name));
  }
  return norm(row[TYPE]) === "dry" ? new Set([...out, "Fins" as const]) : out;
}

interface MarkResult {
  /** The row with "-" on every item its model does not have. */
  row: Cell[];
  /** Items with a cell set to "-" by this call (a cell already "-" or bought out, OSP, stays as it is). */
  marked: TxItem[];
  /** True when nothing knows the BoM: the row is left as it is. */
  unknownBom: boolean;
}

export function markItems(row: readonly Cell[], rules: MarkRules): MarkResult {
  const out = [...row];
  const without = itemsWithout(row, rules);
  if (!without) return { row: out, marked: [], unknownBom: true };
  const marked: TxItem[] = [];
  for (const [name, col, n] of TX_ITEMS) {
    if (!without.has(name) || !hasBlank(row, col, n)) continue;
    for (let k = col; k < col + n; k++) if (!notNeeded(out[k])) out[k] = "-";
    marked.push(name);
  }
  return { row: out, marked, unknownBom: false };
}

/** The items a plan row has as "-" in every cell (its model does not have them), in the plan's order. */
export function notNeededItems(row: readonly Cell[]): TxItem[] {
  return TX_ITEMS.filter(([, col, n]) => isDash(row, col, n)).map(([name]) => name);
}

/** An order whose BoM was corrected (#400): its "-" marks as a new order of the new BoM gets them. The old model's
 *  marks are cleared first (a bought-out OSP cell and a figure stay), then the new model's put on; a BoM nothing
 *  knows counts every component, as a new order of it does. */
export function remarkItems(row: readonly Cell[], rules: MarkRules): MarkResult {
  const out = [...row];
  for (const [, col, n] of TX_ITEMS) if (isDash(out, col, n)) out.fill("", col, col + n);
  return markItems(out, rules);
}
