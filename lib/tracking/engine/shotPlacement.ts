// Where the TX shot-blast papers go: which order each valid paper's whole components are put on. One rule for the plan's
// to-date figure (result.ts, `shotBlast`) and for the units that wait for it (`blastedOf`, ADR 0135). Pure.
import { num0, isNum, type Cell, type Grid, type Value } from "./values";
import { PLAN } from "./layout";
import { TX_PART, planBands, productionRecords, txPlanRow } from "./inputs/tables";
import type { Order, OrderStage, PlanOut, ReportDay, TrackInputs, UnitField } from "./types";
import type { Routing } from "../../domain/rules/routing";

const txt = (c: Value) => (c === undefined || c === null ? "" : String(c).trim());
const low = (c: Value) => txt(c).toLowerCase();
/** The Log's TX component names (lower case) as plan parts. */
export const SHOT_PART: Readonly<Record<string, string>> = Object.fromEntries(Object.values(TX_PART).map((p) => [p.toLowerCase(), p]));

/** An order line as the placement reads it. */
export interface ShotLine { mo: Value; fg: Value; bom: Value; status: string }
/** One paper row's units put on an order line. */
export interface ShotPut<T> { line: T; part: string; qty: number; day: number; shift: Value }

/**
 * The Log's valid TX 'Shot Blasting' rows of whole components (a row with Parts # is pieces and makes no unit), up to
 * `rd`, on the orders of their FG (and BoM when the row names one): the MO the row names first, else oldest first in the
 * plan's order among the orders not yet Finished, never past what an order still takes of the part (`takes`). The Log is
 * read as recorded (the run's own records fill a blank FG in, which would place rows elsewhere).
 */
export function placeShots<T extends ShotLine>(inp: TrackInputs, logIJ: readonly [string, Cell, ...string[]][], lines: readonly T[], takes: (x: T, part: string) => number): ShotPut<T>[] {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity, out: ShotPut<T>[] = [], got = new Map<T, Record<string, number>>();
  productionRecords(inp.log).forEach((r, i) => {
    const part = SHOT_PART[low(r.part)], q = r.qty, day = r.date;
    if (!part || !/^shot blast/i.test(txt(r.stage)) || txt(r.partsNo) || typeof q !== "number" || q <= 0 || typeof day !== "number" || day > rd) return;
    const [check, line] = logIJ[i] ?? [];
    if (!txt(check).startsWith("✓") || txt(line) !== "TX") return;
    const mo = low(r.mo), fg = low(r.fg), bom = low(r.bom);
    const fits = lines.filter((x) => low(x.fg) === fg && (!bom || low(x.bom) === bom));
    const pinned = mo ? fits.filter((x) => low(x.mo) === mo || low(x.mo).endsWith(`/${mo}`)) : [];
    // an order the plan marks Finished takes only what names it
    let left = q;
    for (const x of [...pinned, ...fits.filter((y) => y.status !== "Finished")]) {
      if (left <= 0) break;
      const have = got.get(x) ?? {}, put = Math.min(left, Math.max(0, takes(x, part) - (have[part] ?? 0)));
      if (put <= 0) continue;
      got.set(x, { ...have, [part]: (have[part] ?? 0) + put });
      out.push({ line: x, part, qty: put, day, shift: r.shift });
      left -= put;
    }
  });
  return out;
}

export interface BlastedOfDeps extends ReportDay {
  inp: TrackInputs; MS: number | null; orders: Order[]; calcByKey: (key: Cell) => OrderStage[];
  logIJ: [string, Cell, ...string[]][]; planOut: Pick<PlanOut, "grid">; txStatus: Record<number, string>; routing: Routing; day: string;
}

/**
 * The units of a TX order a component's shot blasting lets through, at the moment a unit field names (ADR 0135): its
 * papers up to then, never under what its later stage holds (a frame supplied to Area 2 was blasted). Only for the
 * components whose route says a unit waits for the blasting from a day up to the report day (Routing's `waitsForShot`);
 * null = nothing to wait for (not on the route, bought outside, not in the model).
 */
export function blastedOf(ctx: BlastedOfDeps): (o: Order, f: UnitField) => number | null {
  const { inp, RD, rdNum, MS, orders, calcByKey, logIJ, planOut, txStatus, routing, day } = ctx;
  const parts = rdNum ? Object.values(TX_PART).filter((p) => routing.waitsForShot("TX", p, day)) : [];
  if (!parts.length) return () => null;
  const src: Grid = inp.plans.TX ?? [], P = PLAN.TX, bands = planBands("TX", src, P.doneFrom, P.doneTo);
  const byRow = new Map(orders.filter((o) => o.tab === "TX").map((o) => [o.rowIdx, o]));
  const lines = Array.from({ length: Math.max(0, P.lastData - 3) }, (_, i) => i + 3).flatMap((r) => {
    const h = txPlanRow(src[r] ?? []), marks: Record<string, string[]> = {};
    if (!txt(h.mo)) return [];
    for (const b of bands) (marks[b.part] ??= []).push(txt(planOut.grid[r - 3]?.[b.col - P.doneFrom]));
    return [{ mo: h.mo, fg: h.fg, bom: h.bom, qty: num0(h.qty), status: txStatus[r] ?? "", marks, order: byRow.get(r) }];
  });
  const takes = (x: (typeof lines)[number], part: string) => { const m = x.marks[part]; return m && !m.includes("OSP") && !m.every((v) => v === "-") ? x.qty : 0; };
  const puts = new Map<Order, ShotPut<(typeof lines)[number]>[]>();
  for (const p of placeShots(inp, logIJ, lines, takes)) if (p.line.order) puts.set(p.line.order, [...(puts.get(p.line.order) ?? []), p]);
  const lineOf = new Map(lines.flatMap((x) => (x.order ? [[x.order, x] as const] : [])));

  /** Whether a paper's units are in by the moment the field names. */
  const inBy = (f: UnitField, p: { day: number; shift: Value }): boolean =>
    f === "unitsMonthStart" ? MS !== null && p.day < MS
      : f === "unitsOpening" || f === "unitsDayStart" || f === "unitsDayStartInclParts" ? p.day < RD
        : f.startsWith("unitsDayShift") ? p.day < RD || !/^night/i.test(txt(p.shift)) : true;
  return (o, f) => {
    const x = lineOf.get(o);
    if (!x || f === "unitsMtrOnlyOpening" || f === "unitsMtrOnlyDayEnd") return null; // what the MTR alone shows left us blasted
    // the figure before the MTR is held to the same blasting as the one after it: the paper gaps stay about the finish
    const later = f === "unitsDayEndPreMtr" ? "unitsDayEnd" : f;
    let least: number | null = null;
    for (const part of parts) {
      if (takes(x, part) <= 0) continue;
      const papers = (puts.get(o) ?? []).filter((p) => p.part === part && inBy(f, p)).reduce((n, p) => n + p.qty, 0);
      const after = calcByKey(o.key).filter((c) => c.part === part && c.stage === "Painting").map((c) => c[later]).find(isNum) ?? 0;
      const n = Math.max(papers, after);
      least = least === null ? n : Math.min(least, n);
    }
    return least;
  };
}
