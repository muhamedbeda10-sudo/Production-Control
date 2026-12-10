import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { closingKey, closingWaits, finishedOf, loggedByKey, type Finished } from "./closingFeed";
import { LV_ITEM, boxLineOf } from "@/lib/domain/lv";

// Closing on the engine (owner 10-12): what waits = the Plan Tracker's finished since the cutover, less the log's rows.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const days = ENG.logDays(inp);
const at = (rd: number) => {
  const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
  return { tr: trTrackerRows(out), lv: lvTrackerRows(out) };
};
const now = at(days[0]);

describe("finished on the Plan Tracker", () => {
  it("a transformer component = its Delivered (MTR); an LV order = its Done units — the Plan Tracker's own figures", () => {
    const f = finishedOf(now.tr, now.lv);
    const tr = now.tr.filter((r) => (["CF", "TC", "TN", "CB"] as const).some((it) => r.items[it].eligible && r.items[it].delivered > 0));
    expect(tr.length).toBeGreaterThan(10);
    for (const r of tr) for (const it of ["CF", "TC", "TN", "CB"] as const) {
      const got = f.find((x) => x.line === "TR" && x.mo === r.mo && x.item === it)?.qty ?? 0;
      expect(got).toBe(r.items[it].eligible ? r.items[it].delivered : 0);
    }
    const lv = now.lv.filter((r) => r.complete > 0);
    expect(lv.length).toBeGreaterThan(3);
    // each box order on its own line (ADR 0026): a meter box order is the MB line's, a panel order the LV line's
    for (const r of lv) expect(f.find((x) => x.line === boxLineOf(r.family) && x.mo === r.mo)).toMatchObject({ item: LV_ITEM, qty: r.complete, product: expect.any(String) });
    expect(lv.some((r) => r.family === "MB")).toBe(true);
    expect(f.some((x) => x.line === "MB")).toBe(true);
  });
});

describe("what waits", () => {
  it("only what is finished since the cutover, less what the log holds; nothing since, nothing waits", () => {
    const before = at(days[days.length - 1]);
    const f = finishedOf(now.tr, now.lv), b = finishedOf(before.tr, before.lv);
    const w = closingWaits(f, b, new Map());
    // the papers since the first day finished LV units (painted); the MTR is the same file on both days
    const lv = w.filter((x) => x.line === "LV");
    expect(lv.length).toBeGreaterThan(0);
    for (const x of lv) {
      const was = b.find((y) => y.mo === x.mo && y.item === x.item)?.qty ?? 0;
      expect(x.since).toBe(now.lv.find((r) => r.mo === x.mo)!.complete - was);
      expect(x.waiting).toBe(x.since);
    }
    // the log holds 1 of the first: it waits 1 less; ticked Done counts as closed
    const first = lv[0];
    const w2 = closingWaits(f, b, new Map([[closingKey(first.mo, first.item, first.month), { onLog: 1, closed: 1 }]]));
    expect(w2.find((x) => x.mo === first.mo)).toMatchObject({ onLog: 1, closed: 1, waiting: first.since - 1 });
    // the cutover on today: nothing finished since
    expect(closingWaits(f, f, new Map())).toEqual([]);
  });
});

describe("the cutover, frozen; keyed by plan month (#275)", () => {
  // an MTR line dated before the cutover, synced after it: one more tank of S01408-1 delivered on 07-12, a new MTR#
  const tank = inp.mtr.find((r) => r[2] === "S01408-1" && r[4] === "Tank")!;
  const late = { ...inp, mtr: [...inp.mtr, [...tank.slice(0, 6), "SF01/INT/LATE", 1, ...tank.slice(8)]] };
  const runOf = (x: TrackInputs) => { const out = ENG.computeAll({ ...x, rd: days[0], shift: "Shift: Day + Night" }); return finishedOf(trTrackerRows(out), lvTrackerRows(out)); };
  const cut = finishedOf(now.tr, now.lv), after = runOf(late);
  const moved = after.filter((f) => f.qty !== cut.find((c) => closingKey(c.mo, c.item, c.month) === closingKey(f.mo, f.item, f.month))?.qty);

  it("a backdated MTR line synced after the cutover waits to be closed", () => {
    expect(moved).toHaveLength(1);
    const key = closingKey(moved[0].mo, moved[0].item, moved[0].month);
    // the cutover as stored (frozen before the line came): it waits
    expect(closingWaits(after, cut, new Map()).find((w) => closingKey(w.mo, w.item, w.month) === key)).toMatchObject({ since: 1, waiting: 1 });
    // the cutover worked out again from today's inputs (the old way): the line hides in "before" and never waits
    expect(closingWaits(after, runOf(late), new Map())).toEqual([]);
  });

  it("the same MO in two plan months is two closings; a figure on a month the order left counts on its first month", () => {
    const f = (month: string, qty: number): Finished => ({ line: "TR", mo: "PF01/MO/1", bom: "B", soi: null, item: "TN", product: "Tank", fgCode: "", month, qty });
    const now2 = [f("November 2026", 5), f("December 2026", 3)];
    const w = closingWaits(now2, [f("November 2026", 5)], new Map());
    expect(w.map((x) => [x.month, x.since])).toEqual([["December 2026", 3]]);
    // the log: a December row on December's; a row from before the month was kept on November's (the first)
    const logged = loggedByKey([
      { mo: "pf01/mo/1", item: "TN", month: "December 2026", qty: 2, done: true },
      { mo: "PF01/MO/1", item: "TN", month: null, qty: 1, done: false },
    ], now2);
    expect(logged.get(closingKey("PF01/MO/1", "TN", "December 2026"))).toEqual({ onLog: 2, closed: 2 });
    expect(logged.get(closingKey("PF01/MO/1", "TN", "November 2026"))).toEqual({ onLog: 1, closed: 0 });
    // the order moved from November to December since the cutover: November's 5 count against December's 7
    expect(closingWaits([f("December 2026", 7)], [f("November 2026", 5)], new Map()).map((x) => x.since)).toEqual([2]);
  });
});
