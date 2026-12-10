// Part-level buckets of the Log (a component recorded by Parts #): the whole units they make, slot by slot (date, Day
// before Night), cumulative (Beda 05-12, D098, D148; H5 S2).
import { isNum, floor } from "./values";


import { numsOf, slotOf } from "./stages";

import type { Bucket, BucketState, LogExtra } from "./types";

import type { ProductionRecord } from "./inputs/tables";

export interface PieceBucketsOfDeps {
  log: ProductionRecord[];
  logX: LogExtra[];
}

export function pieceBucketsOf(ctx: PieceBucketsOfDeps) {
  const { log, logX } = ctx;

  function cumThrough(b: Bucket, maxSlot: number) { // pieces per part # through maxSlot
    const o: Record<string, number> = {};
    b.rows.forEach(function (i) { const s = slotOf(log[i]), q = log[i].qty; if (s === null || s > maxSlot || !isNum(q)) return; (b.conv ? [1] : logX[i].partNos).forEach(function (n) { o[n] = (o[n] || 0) + q; }); });
    return o;
  }
  function cumWin(b: Bucket, lo: number, hi: number) { const a = cumThrough(b, hi), z = cumThrough(b, lo), o: Record<number, number> = {}; Object.keys(a).forEach(function (k) { const n = +k, d = a[n] - (z[n] || 0); if (d > 0) o[n] = d; }); return o; } // pieces in slots (lo, hi]
  function slotsOf(b: Bucket) { const sl: number[] = []; b.rows.forEach(function (i) { const s = slotOf(log[i]); if (s !== null && sl.indexOf(s) < 0) sl.push(s); }); return sl.sort(function (a, c) { return a - c; }); }
  function bucketState(b: Bucket, maxSlot: number): BucketState { // pieces per part # through maxSlot, whole units, parts still missing for the next unit
    const cum: Record<number, number> = {}, nums = numsOf(b).sort(function (a, c) { return a - c; }), all = cumThrough(b, maxSlot);
    Object.keys(all).forEach(function (k) { const n = +k; if (b.map[n]) cum[n] = all[n]; });
    let sets = nums.reduce(function (m, n) { return Math.min(m, floor((cum[n] || 0) / b.map[n].pcs)); }, Infinity);
    sets = nums.length ? sets : 0;
    return { sets: sets, nums: nums, missing: nums.filter(function (n) { return floor((cum[n] || 0) / b.map[n].pcs) <= sets; }) };
  }
  function unitSteps(b: Bucket, f: (slot: number, units: number) => void) { let prev = 0; slotsOf(b).forEach(function (s) { const st = bucketState(b, s); b.last = st; if (st.sets !== prev) f(s, st.sets - prev); prev = st.sets; }); }
  return { unitSteps, bucketState, cumWin, cumThrough };
}
