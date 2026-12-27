import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { engineAllocation, planStage, traceEntries } from "./placedLog";
import { lvTrackerRows, shotClosedByPainting, trTrackerRows, txShotPlacement } from "./oldTracker";
import type { Item } from "@/lib/domain/constants";

// Trace = the engine's own placement (audit LOG-5): on the shipped data, every TX order with progress adds up to the
// Plan Tracker's figures, stage by stage, and lists the papers the engine put on it.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../data/tracking/sheet-final-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0];
const run = { ...inp, rd, shift: "Shift: Day + Night" };
const out = ENG.computeAll(run);
const a = engineAllocation(out);
const PART: Record<string, Item> = { Core: "CF", "Top Cover": "TC", Tank: "TN", "Cable Box": "CB", "Mono Box": "MB", "Arrester Bracket": "AR" };
const STAGE = { Cutting: "cut", Welding: "weld", Painting: "paint", Delivery: "delivered" } as const;

describe("Trace from the engine's placement", () => {
  it("every TX order with progress: opening + papers + carried = the Plan Tracker's figure, at every stage", () => {
    const tr = trTrackerRows(out);
    const fig = new Map(a.figures.filter((f) => f.tab === "TX").map((f) => [`${f.mo}|${f.part}|${f.stage}`, f]));
    let orders = 0, checked = 0;
    for (const r of tr) {
      const has = Object.values(r.items).some((c) => c.cut + c.weld + c.paint + c.delivered > 0);
      if (!has) continue;
      orders++;
      for (const [part, it] of Object.entries(PART)) {
        if (!r.items[it].eligible || r.items[it].osp) continue;
        for (const [stage, k] of Object.entries(STAGE)) {
          const f = fig.get(`${r.mo}|${part}|${stage}`), want = r.items[it][k];
          if (!f) { expect(want).toBe(0); continue; }
          expect(f.opening + f.papers + f.carried).toBe(f.done);
          expect(f.done).toBe(want);
          checked++;
        }
      }
    }
    expect(orders).toBeGreaterThan(100);
    expect(checked).toBeGreaterThan(1000);
  });

  it("an order's papers are the rows the engine placed on it: the rows by themselves and the part-row units add up", () => {
    const own = new Map<string, number>(), rowsAt = new Map<string, number>();
    for (const p of a.rows) {
      const k = `${p.key}|${p.part.toLowerCase()}|${p.stage.toLowerCase()}`;
      rowsAt.set(k, (rowsAt.get(k) ?? 0) + 1);
      if (!p.shared) own.set(k, (own.get(k) ?? 0) + p.qty);
    }
    let withPapers = 0;
    for (const f of a.figures) {
      const k = `${f.key}|${f.part.toLowerCase()}|${f.stage.toLowerCase()}`;
      expect((own.get(k) ?? 0) + f.partUnits).toBe(f.papers);
      if (f.papers > 0) { withPapers++; expect(rowsAt.get(k) ?? 0).toBeGreaterThan(0); }
    }
    expect(withPapers).toBeGreaterThan(100);
    // the old Trace listed only the rows naming the MO: most orders with papers had none
    const named = new Set(inp.log.map((r) => String(r[9] ?? "").trim().toUpperCase()).filter(Boolean));
    const mosWithPapers = new Set(a.figures.filter((f) => f.tab === "TX" && f.papers > 0).map((f) => f.mo));
    expect([...mosWithPapers].filter((m) => !named.has(m.toUpperCase())).length).toBeGreaterThan(0);
    for (const m of mosWithPapers) expect(a.rows.some((p) => p.mo === m && p.qty > 0)).toBe(true);
  });

  it("Trace's lines of every TX order with progress add up to the Plan Tracker's figures, stage by stage (shot blast too)", () => {
    const tr = trTrackerRows(out), shot = txShotPlacement(run, out);
    const extra = shot.placed.map((p) => ({ i: p.i, mo: p.mo, part: String(inp.log[p.i][5]), qty: p.qty }));
    let orders = 0;
    for (const r of tr) {
      if (!Object.values(r.items).some((c) => c.cut + c.weld + c.paint + c.delivered + c.shp > 0)) continue;
      orders++;
      const papers = traceEntries(a, inp.log, out.result.logChecks, new Set([r.mo.toUpperCase()]), "TX", extra);
      const lines = [...papers, ...shotClosedByPainting([r], papers)]; // what painting closed of shot blasting (#797), as Trace adds it
      expect(lines.length).toBeGreaterThan(0);
      const sum = (part: string, stage: string) => lines.filter((l) => l.part === part && planStage(l.stage) === stage).reduce((t, l) => t + l.qty, 0);
      for (const [part, it] of Object.entries(PART)) {
        const c = r.items[it];
        if (!c.eligible || c.osp) continue;
        for (const [stage, k] of Object.entries(STAGE)) expect([r.mo, part, stage, sum(part, stage)]).toEqual([r.mo, part, stage, c[k]]);
        expect([r.mo, part, sum(part, "Shot Blasting")]).toEqual([r.mo, part, c.shp]);
      }
    }
    expect(orders).toBeGreaterThan(100);
  });

  it("panels and meter boxes: each part's figure adds up to its plan cell, as the LV Plan Tracker reads it", () => {
    const lv = lvTrackerRows(out);
    const lvFig = a.figures.filter((f) => f.tab !== "TX");
    expect(lvFig.length).toBeGreaterThan(100);
    for (const f of lvFig) expect(f.opening + f.papers + f.carried).toBe(f.done);
    // a meter box's Body painted: the tracker's pieces = the plan cell (units) x one body a box
    const m = lv.find((x) => x.mo === "SF01/MO/16637")!, box = m.parts!.find((p) => p.part === "BOX")!;
    expect(lvFig.find((f) => f.mo === "SF01/MO/16637" && /^body$/i.test(f.part) && f.stage === "Painting")!.done).toBe(box.state.paint);
    expect(a.rows.some((p) => p.tab !== "TX" && p.qty > 0)).toBe(true);
  });
});

// #277: readers take where a Log row went from result.logChecks by name; on recorded days the names say what the
// Placed text says (the text the engine has always written, parsed as the readers parsed it before). A plan row whose
// MO cell holds several MOs ("A + B", meter boxes only) is one placement, as the engine made it (the old parse split it).
function placedTextParse(text: string) {
  const out: { mo: string; units: number | null }[] = [];
  for (const seg of text.split(" · ")) {
    const m = /^(\S+(?: \+ \S+)*)(?: ×([\d,]+))?/.exec(seg.trim());
    if (m && /mo/i.test(m[1])) out.push({ mo: m[1], units: m[2] ? Number(m[2].replace(/,/g, "")) : null });
  }
  return out;
}

describe("Log placements by name (#277)", () => {
  // every recorded day (no cap), as the number lock runs them
  const days = ENG.logDays(inp, undefined, Infinity);
  it("the data holds recorded days", () => expect(days.length).toBeGreaterThan(0));
  it.each(days)("day %i: placements and byUnits = the Placed text", (day) => {
    const o = day === rd ? out : ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" });
    let named = 0, units = 0;
    o.result.logChecks.forEach((ck) => {
      expect(ck.placements.filter((p) => /mo/i.test(p.mo)).map(({ mo, units }) => ({ mo, units }))).toEqual(placedTextParse(ck.placed));
      for (const p of ck.placements) expect(p.mos.join(" + ")).toBe(p.mo.startsWith("SOI ") ? "" : p.mo);
      expect(ck.byUnits).toBe(/×[\d,]+ units\b/.test(ck.placed));
      if (ck.placements.length) named++;
      if (ck.byUnits) units++;
    });
    expect(named).toBeGreaterThan(100);
    expect(units).toBeGreaterThan(0);
  });
});

// An older day's own run (ADR 0143): the page of an order adds up on it too, from the papers up to that day alone.
describe("Trace on an older day", () => {
  for (const day of ENG.logDays(inp).slice(1)) it(`day ${day}: opening + papers + carried = done, and no later paper is listed`, () => {
    const on = engineAllocation(ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" }));
    const own = new Map<string, number>(), at = (...k: string[]) => k.join("|").toLowerCase();
    for (const p of on.rows) {
      expect(Number(inp.log[p.i][0])).toBeLessThanOrEqual(day);
      if (!p.shared) own.set(at(p.key, p.part, p.stage), (own.get(at(p.key, p.part, p.stage)) ?? 0) + p.qty);
    }
    expect(on.figures.filter((f) => f.opening + f.papers + f.carried !== f.done)).toEqual([]);
    // a paper stands on the order the whole Log gives it: where a later one that names its order took its place, the
    // rows listed on the day pass its figure (a handful of the day's stages, never the figure itself)
    const made = on.figures.filter((f) => f.papers > 0);
    expect(made.length).toBeGreaterThan(30);
    expect(made.filter((f) => (own.get(at(f.key, f.part, f.stage)) ?? 0) + f.partUnits !== f.papers).length).toBeLessThanOrEqual(4);
    const mos = new Set(on.figures.map((f) => f.mo.toUpperCase()));
    for (const side of ["TX", "LV"] as const) expect(traceEntries(on, inp.log, out.result.logChecks, mos, side).filter((l) => l.day !== null && l.day > day)).toEqual([]);
  });
});
