// The closed list (Beda 16-12): what a later stage or the MTR closed while its own papers show less. The roll-back
// (ADR 0025), painting over shot blasting and the not-key parts' floor (#797, ADR 0106) count those units done; this
// lists each of them so the department sees the papers it still owes: an MO component at a stage (units), its TX shot
// blasting (units) and a part that is not key (pieces). Open since tracking started (the opening has no papers), through
// the report day, whole-day runs only. Output only: no figure reads it (report source `closedNoPaper`).
// Left out on purpose: TX Bending (= its cutting, D148) and fins welding (= the tank painted, D131): no paper records them.
import { N, eq, isNum, lc, str } from "../values";
import { PLAN, SHOT, STAGES, TRACK_START, type Line } from "../layout";
import { mapFor, stageDept } from "../stages";
import type { Routing } from "../../../domain/rules/routing";
import { shotOpen, type TxOrderLine } from "../result";
import type { ClosedNoPaper, LogView, Order, OrderStage, PartsMap, Placed, PlanOut, ReportDay, Shift } from "../types";

export interface ClosedNoPaperDeps extends ReportDay, Pick<LogView, "log" | "logX"> {
  SHF: Shift;
  rollGrp: Record<string, OrderStage[]>;
  placedRow: (Placed | null)[];
  routing: Routing;
  fgBom: (o: Order) => string;
  pmap: Record<string, PartsMap>;
  planOut: Record<Line, PlanOut>;
  partStages: Record<string, true>;
  legName: Record<string, string>;
  nkClosed: (c: OrderStage, map: PartsMap, n: number) => { papers: number; counted: number; short: number } | null;
}

const W_AT = STAGES.indexOf("Welding");
const pos = (x: number) => Math.max(0, x);
/** Gaps at the opening, the day's start and its end -> [added on the day, open since tracking]. */
function fill2(f: number[]): [number, number] { const open = pos(f[2] - f[0]); return [Math.min(open, pos(f[2] - f[1])), open]; }
const less = (a: number[], b: number[]) => [0, 1, 2].map((t) => a[t] - b[t]);

export function closedListOf(ctx: ClosedNoPaperDeps, tx: readonly TxOrderLine[]): ClosedNoPaper[] {
  const { RD, rdNum, SHF, rollGrp, placedRow, routing, fgBom, log, logX, pmap, planOut, partStages, legName, nkClosed } = ctx;
  if (!rdNum || RD < TRACK_START || SHF) return [];
  // the first day a paper put units of an MO component on a stage (through the report day)
  const first: Record<string, number> = {};
  log.forEach((r, i) => {
    const g = placedRow[i];
    if (!g || !g.byOrder || !isNum(r.date) || r.date > RD) return;
    for (const [o, q] of g.byOrder) {
      if (!(N(q) > 0)) continue;
      const k = lc(str(o.key) + "|" + str(r.part) + "|" + str(logX[i].stage ?? r.stage));
      if (!(k in first) || r.date < first[k]) first[k] = r.date;
    }
  });
  const sinceOf = (o: Order, part: string, stage: string): number | "" => first[lc(str(o.key) + "|" + part + "|" + stage)] ?? "";
  const out: ClosedNoPaper[] = [];
  const row = (c: OrderStage, x: Partial<ClosedNoPaper> & Pick<ClosedNoPaper, "papers" | "counted" | "short" | "closedBy">): void => {
    out.push({
      line: c.order.tab, lineLabel: str(c.order.lineLabel), orderKey: str(c.order.key), mo: c.order.mo, fgBom: fgBom(c.order), component: str(c.part),
      partsNo: null, part: "", stage: str(c.stage), dept: stageDept(c, routing), unit: "units", newOnDay: "", closedByQty: "", since: "", ...x,
    });
  };
  // a stage the component does not pass on its route (the core is not painted; Mono Frame is not made here), a plan cell
  // the plan buys (OSP) or lacks ('-'), as the Parts window leaves them out, and TX Bending
  const planCell = (c: OrderStage) => { const P = PLAN[c.order.tab], g = planOut[c.order.tab].grid[c.order.rowIdx - 3]; return g && isNum(c.planCol) ? g[c.planCol - P.doneFrom] : ""; };
  const skip = (c: OrderStage) => {
    if (c.order.tab === "TX" && eq(c.stage, "Bending")) return true;
    const v = planCell(c);
    if (!isNum(c.planCol) || v === "-" || v === "OSP") return true;
    const fin = routing.finishOf(c.line, c.part);
    return fin === "" || STAGES.indexOf(str(c.stage)) > STAGES.indexOf(fin) || routing.noStage(c.line, c.part, c.stage);
  };
  const paintOf: Record<string, { c: OrderStage; mtr: OrderStage | undefined }> = {}; // TX painting rows by MO | component, for shot blasting
  for (const k of Object.keys(rollGrp)) {
    const grp = rollGrp[k], mtr = grp.find((c) => c.mtrKey !== "");
    let later: OrderStage | null = null; // the later stage with the most recorded
    grp.forEach((c) => { // last stage first
      if (c.mtrKey !== "") return;
      if (c.order.tab === "TX" && eq(c.stage, "Painting")) paintOf[lc(str(c.order.key) + "|" + str(c.part))] = { c, mtr };
      const [nw, open] = fill2(less(c.flooredTrio, c.recordedTrio)), byLater = fill2(less(c.flooredPreMtrTrio, c.recordedTrio))[1];
      if (open > 0 && !skip(c)) {
        const by = byLater > 0 && later ? later : null, alsoMtr = !!by && open > byLater;
        row(c, {
          papers: c.recordedTrio[2], counted: Math.min(c.flooredTrio[2], c.qty), short: open, newOnDay: nw,
          closedBy: by ? str(by.stage) + (alsoMtr ? " + MTR" : "") : "MTR", closedByQty: by ? Math.min(by.recordedTrio[2], c.qty) : mtr ? mtr.unitsSupplied : "",
          since: by ? sinceOf(c.order, str(c.part), str(by.stage)) : "",
        });
      }
      if (!later || c.recordedTrio[2] > later.recordedTrio[2]) later = c;
    });
    // a part that is not key: its pieces against the units a stage from Welding on closed (#797)
    grp.forEach((c, at) => {
      if (c.mtrKey !== "" || skip(c) || !c.closedLater || !(c.closedLater.pcsDayEnd > 0)) return;
      const byParts = c.order.tab === "TX" && eq(c.stage, "Cutting") || partStages[lc(c.order.tab + "|" + str(c.stage) + "|" + str(c.part))] === true;
      const map = byParts ? mapFor(pmap, c.order.bom || c.order.design || c.order.fg, c.order.fg, c.order.line, c.part) : null;
      if (!map) return;
      let by: OrderStage | null = null; // the stage that closed it: the most done from Welding on
      grp.slice(0, at).forEach((d) => { if (STAGES.indexOf(str(d.stage)) >= W_AT && (!by || d.pcsDayEnd > by.pcsDayEnd)) by = d; });
      const b = by as OrderStage | null;
      for (const n of Object.keys(map).map(Number).sort((x, y) => x - y)) {
        const f = nkClosed(c, map, n);
        if (!f) continue;
        const mtrBy = !!b && b.mtrKey !== "";
        row(c, {
          partsNo: n, part: map[n].name || legName[lc(str(c.part) + "|" + n)] || "", unit: "pcs", papers: f.papers, counted: f.counted, short: f.short,
          closedBy: !b ? "" : mtrBy ? "MTR" : str(b.stage), closedByQty: !b ? "" : mtrBy ? b.unitsSupplied : Math.min(b.recordedTrio[2], c.qty),
          since: b && !mtrBy ? sinceOf(c.order, str(c.part), str(b.stage)) : "",
        });
      }
    });
  }
  // TX shot blasting: painting closes it (result.ts shotBlastToDate); its papers beyond the units painted before tracking
  for (const x of tx) for (const p of x.parts) {
    if (routing.noStage("TX", p.part, SHOT) || !shotOpen(x, p.part)) continue;
    const at = paintOf[lc(x.orderKey + "|" + p.part)];
    if (!at) continue;
    const c = at.c, papers = x.shotPapers[p.part] ?? 0, painted = Math.min(c.flooredTrio[2], c.qty), short = pos(painted - papers - Math.min(c.flooredTrio[0], c.qty));
    if (short <= 0) continue;
    const open0 = Math.min(c.flooredTrio[0], c.qty), pre = Math.min(c.flooredPreMtrTrio[2], c.qty);
    const byMtr = painted > pre, byPaint = pre - open0 > papers; // the supply lifted painting / painting's own papers close it
    const name = byPaint ? (byMtr ? "Painting + MTR" : "Painting") : "MTR";
    row(c, {
      stage: SHOT, dept: SHOT, papers, counted: Math.max(papers, painted), short, closedBy: name,
      closedByQty: byPaint ? Math.min(c.recordedTrio[2], c.qty) : at.mtr ? at.mtr.unitsSupplied : "",
      since: byPaint ? sinceOf(c.order, p.part, "Painting") : "",
    });
  }
  const LINE_AT = { TX: 0, LV: 1, MB: 2 } as const;
  return out.sort((a, b) => LINE_AT[a.line] - LINE_AT[b.line] || (a.unit === b.unit ? 0 : a.unit === "units" ? -1 : 1) || b.short - a.short || a.mo.localeCompare(b.mo));
}
