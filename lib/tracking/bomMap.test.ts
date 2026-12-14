import { describe, expect, it } from "vitest";
import { reconciliation } from "./readiness";
import { dashView } from "./dashboard";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, PMAP_COLS } from "./engine";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { activeBoms, bomMapOf, hasMapOf, lineOrders, mapPaperOf, orderDuesOf, type MapLine } from "./bomMap";
import { partsOfBom } from "./orderParts";
import { partsState, partsSummary } from "./orderPartsSummary";
import { mapLineFields, norm, PMAP_LINES } from "./partsMap";
import { stageWaits } from "@/lib/domain/rules/stageWaits";
import { normMo } from "@/lib/domain/mo";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";

// The BoM map (#536, ADR 0065) only reshapes the engine's figures: every number on it is the Parts window's (one MO's
// block as the engine gave it, or the BoM's pooled sum), every wait the shared rule's.
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
const parts = orderPartsOf(out);
const dues = orderDuesOf(out.result.orders);
const run = { tr: trTrackerRows(out), lv: lvTrackerRows(out), parts, dues };

/** The live map lines of a line's models, as the server hands them over (no library links in the fixture). */
const linesOf = (line: ProductLine, models: string[]): MapLine[] => inp.pmap.flatMap((cells, id) => {
  if (screenLineOf(cells[PMAP_COLS.line]) !== line || !models.map(norm).includes(norm(cells[PMAP_COLS.model]))) return [];
  const f = mapLineFields(cells);
  return [{ id, model: String(cells[PMAP_COLS.model]), component: f.component, partNo: f.partNo, name: f.name, pcs: f.pcs, key: f.key, bent: f.bent, cut: [] }];
});

function mapOf(line: ProductLine, bom: string, mo: string | null = null) {
  const orders = lineOrders(run, line).filter((o) => norm(o.bom) === norm(bom));
  const mos = new Set(orders.map((o) => normMo(o.mo)));
  const models = line === "TR" ? [bom] : [bom, ...PMAP_LINES[line]];
  return bomMapOf({
    line, bom, mo, countedTo: null, untaken: [], componentOf: () => "", model: line === "TR" ? bom : PMAP_LINES[line][0],
    mos: orders.map((o) => ({ ...o, week: [] })),
    blocks: parts.filter((p) => screenLineOf(p.line) === line && mos.has(normMo(p.mo))),
    lines: linesOf(line, models), papers: [],
  });
}

describe("activeBoms", () => {
  for (const line of PRODUCT_LINES) {
    it(`lists every ${line} BoM with an open MO once, most urgent first, with the Parts window's own sums`, () => {
      const orders = lineOrders(run, line);
      const list = activeBoms({ orders, blocks: parts.filter((p) => screenLineOf(p.line) === line), month: "December 2026", weekBoms: new Set(), hasMap: hasMapOf(inp.pmap, line) });
      const open = new Set(orders.filter((o) => o.open && o.qty > 0 && o.bom.trim()).map((o) => norm(o.bom)));
      expect(new Set(list.map((b) => norm(b.bom)))).toEqual(open);
      expect(list.length).toBeGreaterThan(0);
      const rank = (b: (typeof list)[number]) => (b.delayed ? 0 : b.missing ? 1 : 2);
      for (let i = 1; i < list.length; i++) expect(rank(list[i - 1])).toBeLessThanOrEqual(rank(list[i]));
      for (const b of list.slice(0, 12)) {
        const mos = new Set(orders.filter((o) => norm(o.bom) === norm(b.bom) && o.open && o.qty > 0).map((o) => normMo(o.mo)));
        const blocks = parts.filter((p) => screenLineOf(p.line) === line && mos.has(normMo(p.mo)));
        const total = blocks.length === 1 ? blocks[0] : partsOfBom(b.bom, blocks);
        expect(b.missing).toBe(total ? partsSummary(total).missing : 0);
        expect(b.openMos).toBe(mos.size);
      }
    });
  }
  it("a box order finds its FG's map (a design's own, #731) as the engine does; a TR order only its BoM's", () => {
    const grid = (model: string, ln: string) => { const r: string[] = []; r[PMAP_COLS.model] = model; r[PMAP_COLS.line] = ln; r[PMAP_COLS.component] = "BODY"; return [r]; };
    expect(hasMapOf(grid("FG-DMB-2", "MB"), "MB")({ bom: "D-2.3", fg: "FG-DMB-2" })).toBe(true);
    expect(hasMapOf(grid("FG-DMB-2", "MB"), "MB")({ bom: "D-2.3", fg: "FG-SMB-1" })).toBe(false);
    expect(hasMapOf(grid("MB", "MB"), "MB")({ bom: "D-2.3", fg: "FG-SMB-1" })).toBe(true);
    expect(lineOrders(run, "MB").every((o) => !!o.fg)).toBe(true);
  });
  it("gives every order on the line's plans the engine's own status, Delayed included", () => {
    for (const line of PRODUCT_LINES) {
      const delayed = new Set(out.result.orders.filter((o) => screenLineOf(o.tab) === line && o.status === "Delayed").map((o) => normMo(String(o.mo))));
      const shown = lineOrders(run, line).filter((o) => o.status === "Delayed").map((o) => normMo(o.mo));
      for (const mo of shown) expect(delayed.has(mo)).toBe(true);
      expect(new Set(shown).size).toBe(new Set([...delayed].filter((mo) => lineOrders(run, line).some((o) => normMo(o.mo) === mo))).size);
    }
  });
});

describe("ADR 0065: bomMapOf", () => {
  it("gives one MO's parts at every stage figure for figure as the engine's block", () => {
    const block = parts.find((b) => b.line === "TX" && b.bom && b.components.some((c) => c.stages.some((s) => s.parts.length)) && parts.filter((x) => normMo(x.mo) === normMo(b.mo)).length === 1)!;
    const bom = run.tr.find((r) => normMo(r.mo) === normMo(block.mo))!.bom;
    const m = mapOf("TR", bom, block.mo);
    expect(m.mos.map((x) => normMo(x.mo))).toEqual([normMo(block.mo)]);
    for (const c of block.components) {
      const mc = m.components.find((x) => x.component === c.component)!;
      const real = c.stages.filter((s) => s.stage);
      expect(mc.stages.map((s) => [s.stage, s.plan, s.done, s.left])).toEqual(real.map((s) => [s.stage, s.plan, s.done, s.left]));
      expect(mc.stages.map((s) => s.wait)).toEqual(stageWaits(real));
      for (const s of real) for (const p of s.parts) {
        const mp = mc.parts.find((x) => x.no === p.no && x.perUnit === p.perUnit && (p.no !== null || x.name === p.name))!;
        expect(mp.stages.find((x) => x.stage === s.stage)).toEqual({ stage: s.stage, needed: p.needed, done: p.done, left: Math.max(p.left, 0), next: p.next, missing: p.missing, state: partsState(p) });
      }
    }
  });

  it("pools a BoM over its MOs as the Parts window's BoM view does, and marks a part Missing only where a stage does", () => {
    const counts = new Map<string, number>();
    for (const r of run.tr) if (r.status === "open") counts.set(norm(r.bom), (counts.get(norm(r.bom)) ?? 0) + 1);
    const bom = run.tr.find((r) => (counts.get(norm(r.bom)) ?? 0) > 2)!.bom;
    const m = mapOf("TR", bom);
    const mos = new Set(run.tr.filter((r) => norm(r.bom) === norm(bom)).map((r) => normMo(r.mo)));
    const total = partsOfBom(bom, parts.filter((p) => p.line === "TX" && mos.has(normMo(p.mo))))!;
    expect(m.missing).toBe(partsSummary(total).missing);
    expect(m.left).toBe(partsSummary(total).left);
    for (const c of m.components) for (const p of c.parts) expect(p.state === "missing").toBe(p.stages.some((s) => s.missing && s.left > 0));
    expect(m.plan).toBe(m.mos.reduce((n, o) => n + o.qty, 0));
  });

  it("puts every live map line on the map: on a part the figures name, or under its component as not recorded yet", () => {
    const bom = run.tr.find((r) => r.status === "open" && linesOf("TR", [r.bom]).length)!.bom;
    const m = mapOf("TR", bom);
    const shown = new Set(m.components.flatMap((c) => [...c.parts, ...c.unrecorded]).map((p) => p.line?.id).filter((x) => x !== undefined));
    const comps = new Set(m.components.map((c) => norm(c.component)));
    for (const l of linesOf("TR", [bom])) if (comps.has(norm(l.component))) expect(shown.has(l.id)).toBe(true);
    expect(m.hasMap).toBe(true);
  });

  it("draws the box lines from their generic maps", () => {
    for (const line of ["LV", "MB"] as const) {
      const o = lineOrders(run, line).find((x) => x.open && x.bom.trim() && parts.some((p) => screenLineOf(p.line) === line && normMo(p.mo) === normMo(x.mo) && p.components.some((c) => c.stages.some((s) => s.parts.length))));
      if (!o) continue;
      const m = mapOf(line, o.bom);
      expect(m.components.length).toBeGreaterThan(0);
      expect(m.components.some((c) => c.parts.some((p) => p.line))).toBe(true);
    }
  });

  it("counts a part's papers by the Parts # the paper names (a range too)", () => {
    const base = run.tr.filter((r) => r.status === "open" && linesOf("TR", [r.bom]).length).map((r) => mapOf("TR", r.bom)).find((x) => x.components.some((c) => c.parts.some((p) => p.no !== null)))!;
    const bom = base.bom;
    const comp = base.components.find((c) => c.parts.some((p) => p.no !== null))!;
    const part = comp.parts.find((p) => p.no !== null)!;
    const paper = (partsNo: string) => mapPaperOf({ day: "2026-12-08", shift: "Day", stage: "Cutting", part: comp.component, mo: base.mos[0].mo, partsNo, pieces: 4, qty: 0, machine: "BOD1", kind: "paper" });
    // Form numbers start at 1. An invalid range is neither a numbered part nor a whole component.
    const start = Math.max(1, part.no! - 1);
    const m = bomMapOf({
      line: "TR", bom, model: bom, countedTo: null, untaken: [], componentOf: () => "", mos: base.mos,
      blocks: parts.filter((p) => p.line === "TX" && base.mos.some((o) => normMo(o.mo) === normMo(p.mo))),
      lines: linesOf("TR", [bom]),
      papers: [paper(`${part.no}`), paper(`${start}-${start + 2}`), paper("999"), paper("0-2"), paper(""), paper("unreadable")],
    });
    expect(m.components.find((c) => c.component === comp.component)!.papers).toBe(1);
    expect(m.components.find((c) => c.component === comp.component)!.parts.find((p) => p.id === part.id)!.papers).toBe(2);
  });
});

it("reconciles all planned and completed units on each line with Trace and Dashboard",()=>{
  for (const d of dashView(out,null).lines) {
    const runWithMap={...run,pmap:inp.pmap};
    const line=d.key==="TX"?"TR":d.key;
    expect(reconciliation(runWithMap,line,d).filter(c=>!c.ok)).toEqual([]);
    expect(reconciliation(runWithMap,line,{...d,done:d.done+1}).filter(c=>!c.ok)).toHaveLength(1);
  }
});
