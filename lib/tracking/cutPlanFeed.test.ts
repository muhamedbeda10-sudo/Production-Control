import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { trTrackerRows } from "./oldTracker";
import { cutLogRows, lineCuts, partNamesOf, partNumbers, placementsOf, type CutLine, type CutLogRow, type LineCutsCtx } from "./cutPlanFeed";
import { completeUnits } from "@/lib/domain/cutPlan";
import { serialOf } from "./views";

// The Machine plan ticked by the cutting papers (owner 10-12): each plan line's pieces from the engine's Log.

describe("reading the papers", () => {
  it("reads Parts # and the engine's placements", () => {
    expect(partNumbers("1, 3-5")).toEqual([1, 3, 4, 5]);
    expect(partNumbers("")).toEqual([]);
    expect(partNumbers("front")).toBeNull();
    expect(placementsOf("PF01/MO/1 ×6 · PF01/MO/2 ×1,204 units")).toEqual([{ mo: "pf01/mo/1", units: 6 }, { mo: "pf01/mo/2", units: 1204 }]);
    expect(placementsOf("PF01/MO/1 · unit not complete yet")).toEqual([{ mo: "pf01/mo/1", units: null }]);
    expect(placementsOf("PF01/MO/1 + PF01/MO/2 ×3")).toEqual([{ mo: "pf01/mo/1", units: null }, { mo: "pf01/mo/2", units: 3 }]);
    expect(placementsOf("pieces only · not on the plan")).toEqual([]);
  });
});

describe("lineCuts", () => {
  const D = serialOf("2026-12-03")!;
  const line = (id: number, part: string, qtyPcs: number, o: Partial<CutLine> = {}): CutLine =>
    ({ id, day: "2026-12-03", planMachine: "BOD1", model: "B-1", mo: "MO-1", item: "TC", part, units: 4, qtyPcs, carriedPcs: 0, ...o });
  const row = (qty: number, o: Partial<CutLogRow> = {}): CutLogRow =>
    ({ at: 0, day: D, machine: "Bodor 1 (B4-09)", bom: "B-1", item: "TC", parts: null, qty, mo: "", placed: [], ...o });
  const ctx: LineCutsCtx = {
    planCodeOf: (m) => (m.includes("B4-09") ? "BOD1" : m.includes("B4-10") ? "BOD2" : null),
    partNames: (_b, _i, no) => (no === 1 ? ["cover"] : no === 2 ? ["arm"] : []),
    bomOfMo: (mo) => (mo.startsWith("mo-") ? "B-1" : null),
    from: D, to: null,
  };

  it("a whole component cuts every part, units × the pieces a unit takes, on the MO the engine placed it on", () => {
    const lines = [line(1, "Cover", 4), line(2, "Arm", 8), line(3, "Cover", 4, { mo: "MO-2" })];
    const { cut, unmatched } = lineCuts(lines, [row(3, { placed: [{ mo: "mo-2", units: 2 }, { mo: "mo-1", units: 1 }] })], ctx);
    // MO-2 has no arm line: the plan did not ask its arms, they tick no other order's line
    expect(Object.fromEntries(cut)).toEqual({ 1: 1, 2: 2, 3: 2 });
    expect(unmatched).toBe(0);
    // an order the plan does not hold: its units go to the model's lines
    expect(Object.fromEntries(lineCuts(lines, [row(1, { placed: [{ mo: "mo-9", units: 1 }] })], ctx).cut)).toEqual({ 1: 1, 2: 2, 3: 0 });
  });

  it("a parts row cuts the part its number names; its machine's lines first, then the earliest; none past its pieces", () => {
    const lines = [line(1, "Cover", 4, { planMachine: "BOD2", day: "2026-12-02" }), line(2, "Cover", 4), line(3, "Arm", 8, { carriedPcs: 6 })];
    const { cut, unmatched } = lineCuts(lines, [row(6, { parts: [1] }), row(5, { parts: [2], machine: "Bodor 2 (B4-10)" }), row(2, { parts: [9] })], ctx);
    expect(Object.fromEntries(cut)).toEqual({ 1: 2, 2: 4, 3: 2 });
    expect(unmatched).toBe(3 + 2); // 3 arms past the line's 8 (6 carried), part 9 named by no line
  });

  it("only the plan's window counts; a row's BOM comes from its MO when the paper has none; another model's rows are not its (nor counted)", () => {
    const lines = [line(1, "Cover", 4)];
    const rows = [row(1, { parts: [1], day: D - 1 }), row(1, { parts: [1], bom: "", mo: "mo-7" }), row(1, { parts: [1], day: D + 5 }), row(4, { parts: [1], bom: "B-2" })];
    expect(lineCuts(lines, rows, ctx).cut.get(1)).toBe(2);
    expect(lineCuts(lines, rows, { ...ctx, to: D + 4 }).cut.get(1)).toBe(1);
    expect(lineCuts(lines, rows, { ...ctx, to: D + 4 }).unmatched).toBe(0);
  });

  it("a parts row the engine split over several orders gives each its units' pieces first", () => {
    const lines = [line(1, "Cover", 10, { units: 10 }), line(2, "Cover", 10, { mo: "MO-2", units: 10 })];
    const r = row(14, { parts: [1], placed: [{ mo: "mo-1", units: 3 }, { mo: "mo-2", units: 10 }] });
    expect(Object.fromEntries(lineCuts(lines, [r], ctx).cut)).toEqual({ 1: 4, 2: 10 });
  });
});

describe("on the shipped inputs", () => {
  const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
  const rd = ENG.logDays(inp)[0];
  const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
  const tr = trTrackerRows({ ...inp, rd }, out);
  const rows = cutLogRows(inp, out);

  it("reads the valid transformer Cutting rows, most by Parts #", () => {
    expect(rows.length).toBeGreaterThan(250);
    expect(rows.filter((r) => r.parts).length).toBeGreaterThan(200);
    expect(rows.every((r) => ["CF", "TC", "TN", "CB", "MB", "AR"].includes(r.item))).toBe(true);
  });

  // a plan holding every order of the model for a component, a line for each key part (the parts map's col L, as the
  // engine counts a unit): the complete units the papers tick on an order = the Plan Tracker's Fab of that component
  const ticked = (mo: string, component: string, item: string): number => {
    const bom = tr.find((r) => r.mo === mo)!.bom;
    const keyParts = inp.pmap.filter((p) => String(p[1]) === bom && String(p[2]) === component && p[11] === "Yes");
    let id = 0;
    const lines: CutLine[] = tr.filter((o) => o.bom === bom).flatMap((o) => keyParts.map((p) => ({
      id: ++id, day: "2026-12-01", planMachine: "BOD1", model: bom, mo: o.mo, item, part: String(p[6]).split("/")[0].trim(), units: o.required, qtyPcs: o.required * Number(p[5]), carriedPcs: 0,
    })));
    expect(keyParts.length).toBeGreaterThan(1);
    const ctx: LineCutsCtx = { planCodeOf: () => null, partNames: partNamesOf(inp.pmap), bomOfMo: (m) => tr.find((r) => r.mo.toLowerCase() === m)?.bom ?? null, from: 0, to: null };
    const { cut } = lineCuts(lines, rows, ctx);
    return completeUnits(lines.map((l) => ({ ...l, cutPcs: cut.get(l.id) ?? 0 }))).get(`${mo}|${item}`)!.complete;
  };

  // orders whose papers all came after the sheet's last state (no opening balance on the Plan Tracker)
  it.each([
    ["PF01/MO/44762", "Core", "CF", 11], ["PF01/MO/44762", "Top Cover", "TC", 13], ["PF01/MO/46391-002", "Core", "CF", 8],
  ])("%s %s: the papers tick the Plan Tracker's Fab (%s %i)", (mo, component, item, fab) => {
    expect(tr.find((r) => r.mo === mo)!.items[item as "CF"].cut).toBe(fab);
    expect(ticked(mo as string, component as string, item as string)).toBe(fab);
  });
});
