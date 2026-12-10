import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { closingKey, closingWaits, finishedOf } from "./closingFeed";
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
    const w2 = closingWaits(f, b, new Map([[closingKey(first.mo, first.item), { onLog: 1, closed: 1 }]]));
    expect(w2.find((x) => x.mo === first.mo)).toMatchObject({ onLog: 1, closed: 1, waiting: first.since - 1 });
    // the cutover on today: nothing finished since
    expect(closingWaits(f, f, new Map())).toEqual([]);
  });
});
