// Part-level buckets of the Log (a component recorded by Parts #): the whole units they make, slot by slot (date, Day
// before Night), cumulative (Beda 05-12, D098, D148; H5 S2).
import type { LogView, Bucket, BucketState } from "./types";
import { isNum, floor } from "./values";
import { numsOf, slotOf } from "./stages";

/** The pieces of part # n a bucket takes of row i whose qty is q: all of them unless the row is shared (ADR 0050). */
export function takeOf(b: Bucket, i: number, n: number, q: number): number { const t = b.take && b.take[i]; return t ? t[n] || 0 : q; }
/** A row's pieces in a bucket: the paper's qty, or for a row shared by ADR 0050 the bucket's share of it (the buckets
 *  add up to the paper). `counts` = the row's counted parts with their shares (LogExtra.counts). */
export function rowPcs(b: Bucket, i: number, counts: [number, number][], q: number): number {
  const w = counts.reduce(function (t, c) { return t + c[1]; }, 0);
  return b.take && b.take[i] ? counts.reduce(function (t, c) { return t + takeOf(b, i, c[0], q * c[1]); }, 0) / (w || 1) : q;
}

export type PieceBucketsOfDeps = Pick<LogView, 'log' | 'logX'>;

export function pieceBucketsOf(ctx: PieceBucketsOfDeps) {
  const { log, logX } = ctx;

  function cumThrough(b: Bucket, maxSlot: number) { // pieces per part # through maxSlot
    const o: Record<string, number> = {};
    b.rows.forEach(function (i) { const s = slotOf(log[i]), q = log[i].qty; if (s === null || s > maxSlot || !isNum(q)) return; (b.conv ? [[1, 1] as [number, number]] : logX[i].counts).forEach(function (c) { const n = c[0]; o[n] = (o[n] || 0) + takeOf(b, i, n, q * c[1]); }); });
    return o;
  }
  function cumWin(b: Bucket, lo: number, hi: number) { const a = cumThrough(b, hi), z = cumThrough(b, lo), o: Record<number, number> = {}; Object.keys(a).forEach(function (k) { const n = +k, d = a[n] - (z[n] || 0); if (d > 0) o[n] = d; }); return o; } // pieces in slots (lo, hi]
  function slotsOf(b: Bucket) { const sl: number[] = []; b.rows.forEach(function (i) { const s = slotOf(log[i]); if (s !== null && sl.indexOf(s) < 0) sl.push(s); }); return sl.sort(function (a, c) { return a - c; }); }
  function bucketState(b: Bucket, maxSlot: number): BucketState { // pieces per part # through maxSlot, whole units, parts still missing for the next unit
    const cum: Record<number, number> = {}, nums = numsOf(b).sort(function (a, c) { return a - c; }), all = cumThrough(b, maxSlot);
    Object.keys(all).forEach(function (k) { const n = +k; if (b.map[n]) cum[n] = all[n]; });
    let units = nums.reduce(function (m, n) { return Math.min(m, floor((cum[n] || 0) / b.map[n].pcs)); }, Infinity);
    units = nums.length ? units : 0;
    return { units, nums: nums, missing: nums.filter(function (n) { return floor((cum[n] || 0) / b.map[n].pcs) <= units; }) };
  }
  function unitSteps(b: Bucket, f: (slot: number, units: number) => void) { let prev = 0; slotsOf(b).forEach(function (s) { const st = bucketState(b, s); b.last = st; if (st.units !== prev) f(s, st.units - prev); prev = st.units; }); }
  return { unitSteps, bucketState, cumWin, cumThrough };
}
