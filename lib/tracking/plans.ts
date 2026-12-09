// The TX / MB / LV Plan tabs (the Plan Tracker of the sheet): every order with its numbers, as Code.gs writes them on the
// plan tabs — the typed order cells as they are, then the engine's values over them: the done cells (with their links to
// the MO's Details page), the MO link, status (TX), Done / Remaining (MB, LV), the Progress group and the TOT row.
import { ENG, type Cell, type Grid, type TrackInputs, type TrackOutput } from "./engine";

export type PlanLine = "TX" | "MB" | "LV";
/** Each line's name and colour, the same on every report screen. */
export const LINE_LOOK: Record<PlanLine, { name: string; plan: string; color: string }> = {
  TX: { name: "Transformers", plan: "Transformers", color: "var(--rp-tx)" },
  LV: { name: "LV panels", plan: "LV panels (USS / PSS)", color: "var(--rp-lv)" },
  MB: { name: "Meter boxes", plan: "Meter boxes", color: "var(--rp-mb)" },
};

export interface PlanTable {
  line: PlanLine;
  /** The band over the columns (row 2 of the tab), and the column names (row 3). */
  groups: Cell[];
  heads: Cell[];
  /** One row per order. */
  rows: Cell[][];
  /** The TOT row (MB, LV), with the Progress total. */
  total: Cell[] | null;
  /** Planned, Done, Remaining, Achievement of the whole plan. */
  sumTot: Cell[];
  /** Columns of the done cells (shaded against the plan qty), the plan qty and the MO. */
  doneFrom: number; doneTo: number; qty: number; mo: number;
  /** MB / LV: the sub-items per MO under the plan (rows tagged T, M, H, R). */
  sub: Grid | null;
}

type PlanCols = { fg: number; bom?: number; key: number; mo: number; qty: number; doneFrom: number; doneTo: number; sumCol: number; lastData: number; totRow: number; totFrom?: number; status?: number };
const SUM_HEADS = ["Planned", "Done", "Remaining", "Achievement"];

export function planTable(inp: TrackInputs, out: TrackOutput, line: PlanLine): PlanTable {
  const P = ENG.PLAN[line] as unknown as PlanCols;
  const src = inp.plans[line] ?? [];
  const po = out.plans?.[line] ?? {};
  const pl = out.planLinks?.[line] ?? {};
  const width = P.key; // the hidden key column and what follows are not shown
  const pad = (r: Cell[] | undefined) => Array.from({ length: width }, (_, c) => (r?.[c] ?? "") as Cell);
  const rows: Cell[][] = [];
  for (let i = 0; i < Math.max(0, P.lastData - 3); i++) {
    const r = pad(src[3 + i]);
    (po.grid?.[i] ?? []).forEach((v: Cell, j: number) => { r[P.doneFrom + j] = pl.grid?.[i]?.[j] || v; });
    if (pl.mo?.[i]?.[0]) r[P.mo] = pl.mo[i][0];
    if (line === "TX" && P.status !== undefined && po.status?.[i]) r[P.status] = po.status[i][0] ?? "";
    // TX: the FG shows its model's E..M from the BoM (Code.gs fgFormats_: the full model code is the FG's identity)
    if (P.bom !== undefined) {
      const fg = String(r[P.fg] ?? ""), m = /(E\d+M\d+)\s*$/i.exec(String(r[P.bom] ?? ""));
      if (fg && m && !/E\d+M\d+$/i.test(fg)) r[P.fg] = fg + m[1].toUpperCase();
    }
    if (line !== "TX" && po.dk?.[i]) { r[P.qty + 1] = po.dk[i][0] ?? ""; r[P.qty + 2] = po.dk[i][1] ?? ""; }
    const sum: Cell[] = po.sum?.[i] ?? ["", "", "", ""];
    if (!String(r[P.mo] ?? "").trim()) continue; // a row with no MO is no order
    rows.push([...r, ...sum]);
  }
  let total: Cell[] | null = null;
  if (P.totRow >= 0 && src[P.totRow]) {
    total = pad(src[P.totRow]);
    (po.tot ?? []).forEach((v: Cell, j: number) => { total![(P.totFrom ?? 0) + j] = v; });
    total.push(...((po.sumTot ?? ["", "", "", ""]) as Cell[]));
  }
  return {
    line,
    groups: [...pad(src[1]), "Progress", "", "", ""],
    heads: [...pad(src[2]), ...SUM_HEADS],
    rows, total, sumTot: (po.sumTot ?? []) as Cell[],
    doneFrom: P.doneFrom, doneTo: P.doneTo, qty: P.qty, mo: P.mo,
    sub: line !== "TX" && po.sub?.rows?.length ? (po.sub.rows as Grid) : null,
  };
}
