import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { commonKvaOf, dayManHours, lvCapacityOrder, measuredManHours, trCapacityOrder, weeklyKey, weeklyOfMos } from "./capacityFeed";
import { lvOrderDemand, trOrderDemands } from "@/lib/domain/capacity";
import { serialOf } from "@/lib/domain/dates";

// Capacity on the engine (owner 10-12): its demand is the Plan Tracker's orders and figures, its measured man-hours the
// engine's attendance rows. Checked on the shipped inputs.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0];
const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
const tr = trTrackerRows(out), lv = lvTrackerRows(out);

describe("Capacity's demand = the Plan Tracker's figures", () => {
  it("a transformer order loads, per assembly, the Plan Tracker's Required less its Fab column (less what is bought in)", () => {
    const open = tr.filter((r) => r.status === "open");
    expect(open.length).toBeGreaterThan(20);
    for (const r of open) {
      const d = trOrderDemands(trCapacityOrder(r));
      for (const it of ["CF", "TC", "TN", "CB"] as const) {
        const c = r.items[it];
        const want = c.eligible ? Math.max(0, r.required - c.osp - c.cut) : 0;
        expect(d.find((x) => x.code === it)?.qty ?? 0).toBe(want);
      }
    }
    // one order by hand: PF01/MO/44762 (1000 kVA), as the Plan Tracker shows it
    const r = tr.find((x) => x.mo === "PF01/MO/44762")!;
    const d = trOrderDemands(trCapacityOrder(r));
    expect(trCapacityOrder(r)).toMatchObject({ mo: "PF01/MO/44762", kva: 1000, planQty: r.required });
    const set = d.find((x) => x.code === "SET");
    const left = (k: "weld" | "paint") => (["CF", "TC", "TN", "CB"] as const).filter((it) => r.items[it].eligible && (k !== "paint" || it !== "CF")).map((it) => Math.max(0, r.required - r.items[it].osp - r.items[it][k]));
    const mean = (xs: number[]) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100;
    expect(set?.qtyByPool?.Welding ?? 0).toBe(mean(left("weld")));
    expect(set?.qtyByPool?.Painting ?? 0).toBe(mean(left("paint")));
  });

  it("an LV order loads its Plan Tracker stage cells: a box at the average of its parts", () => {
    const box = lv.find((x) => x.mo === "SF01/MO/16637")!;
    const d = lvOrderDemand(lvCapacityOrder(box))!;
    const avg = box.avg!;
    expect(d).toMatchObject({ ref: "SF01/MO/16637", line: "LV", code: "DMB", qty: box.remaining });
    expect(d.qtyByPool).toEqual({ Punching: avg.required - avg.punch, Bending: avg.required - avg.bend, PaintingLV: avg.required - avg.paint });
    // every open LV order maps to an item
    for (const r of lv.filter((x) => x.status === "open" && x.remaining > 0)) expect(lvOrderDemand(lvCapacityOrder(r))).not.toBeNull();
  });

  it("the daily mix's kVA: the one most open transformer units are", () => {
    expect(commonKvaOf(tr)).not.toBeNull();
    expect(commonKvaOf([{ kva: "500", required: 10, status: "open" }, { kva: "1000 kVA", required: 30, status: "open" }, { kva: "630", required: 99, status: "closed" }])).toBe(1000);
    expect(commonKvaOf([{ kva: "500", required: 10, status: "open" }, { kva: "250", required: 10, status: "open" }])).toBe(250);
  });

  it("first delivery day and weeks of an MO from the weekly plans", () => {
    const w = weeklyOfMos([[48, "PF01/MO/1", "S", "B", 46360, "CF", 5, ""], [49, "PF01/MO/1", "S", "B", "", "BAL", 3, ""], [49, " pf01/mo/1 ", "S", "B", 46358, "TN", 5, ""]] as Cell[][]);
    expect(w.get(weeklyKey("PF01/MO/1"))).toEqual({ firstDue: "2026-12-02", weeks: new Set([48, 49]) });
    const only = weeklyOfMos([[48, "PF01/MO/1", "S", "B", 46358, "CF", 1, ""], [49, "PF01/MO/1", "S", "B", 46360, "CF", 2, ""]] as Cell[][], 49);
    expect(only.get(weeklyKey("PF01/MO/1"))).toEqual({ firstDue: "2026-12-04", weeks: new Set([49]) });
    const real = weeklyOfMos(inp.weekly);
    expect(real.size).toBeGreaterThan(50);
  });
});

describe("measured man-hours from the engine's attendance", () => {
  const hrs = { short: 8, overtime: 3 };
  it("present × shift + overtime people × overtime hours, both shifts of a day added, pooled as Shifts' roster", () => {
    const att = [
      [46360, "Day", "Laser Cutting TX", 4, 0, 0, 0, 1, 0, ""],
      [46360, "Night", "Bending TX", 2, 0, 0, 0, 0, 0, ""],
      [46361, "Day", "Laser Cutting TX", 2, 0, 0, 0, 0, 0, ""],
      [46361, "Day", "Forklift Operator TX", 9, 0, 0, 0, 0, 0, ""], // no pool
      [46370, "Day", "Laser Cutting TX", 50, 0, 0, 0, 0, 0, ""], // after today
      [46361, "Day", "USS/MB Painting", "", "", "", "", "", "", ""], // a voided row reads blank
    ] as Cell[][];
    const m = measuredManHours(att, hrs, 46365);
    expect(m.get("Cut")).toBe(((4 * 8 + 3) + 2 * 8 + 2 * 8) / 2); // 46360: 35 + 16 = 51; 46361: 16
    expect(m.has("PaintingLV")).toBe(false);
    // one day's own: that day's rows only, a blank (voided) row counts 0 (nobody present); a pool with a department
    // seen before and no row that day yet is missing (keeps its usual figure), so is a pool with no row at all
    expect(dayManHours(att, hrs, 46360).hours.get("Cut")).toBe(51);
    const d = dayManHours(att, hrs, 46361);
    expect(d.hours.has("Cut")).toBe(false);
    expect(d.missing.get("Cut")).toEqual(["Bending TX"]);
    expect(d.hours.get("PaintingLV")).toBe(0);
    expect(d.hours.has("Welding") || d.missing.has("Welding")).toBe(false);
  });
  it("on the shipped inputs every pool with a paper has a figure", () => {
    const m = measuredManHours(inp.att, hrs, serialOf("2026-12-09")!);
    for (const p of ["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Bending", "PaintingLV"] as const) expect(m.get(p) ?? 0).toBeGreaterThan(0);
  });
});
