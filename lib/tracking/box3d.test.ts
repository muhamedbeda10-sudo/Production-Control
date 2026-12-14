import { describe, expect, it } from "vitest";
import { BOX_MODELS, boxModelOf, boxVersionOf } from "@/lib/domain/boxModel";
import { box3dCounts, box3dOf, codesOfName, stagesOf } from "./box3d";
import type { BomMap, MapComponent, MapPart, MapState } from "./bomMap";

const stage = (name: string, state: MapState, done = 5) => ({ stage: name, needed: 10, done, left: 10 - done, next: null, missing: state === "missing", state });
const part = (no: number, name: string, state: MapState, stages = [stage("Cutting", state)]): MapPart => ({
  id: `c|#${no}`, no, name, keyPart: no === 1, perUnit: 1, state, papers: 1, stages,
  line: { id: no, model: "MB", component: "BODY", partNo: no, name, pcs: 1, key: no === 1, bent: false, cut: [] },
});
const comp = (component: string, state: MapState, parts: MapPart[] = [], stages: MapComponent["stages"] = [{ stage: "Cutting", plan: 10, done: 5, left: 5, state, wait: { kind: "done" } }]): MapComponent =>
  ({ component, state, stages, parts, unrecorded: [], untaken: [], papers: 0 });
const mapOf = (components: MapComponent[]): BomMap => ({
  line: "MB", bom: "FG-908421031_R2.3_IH", mo: null, mos: [], plan: 10, complete: 0, delayed: 0, missing: 1, left: 5, state: "missing",
  components, papers: [], model: "MB", hasMap: true, countedTo: "2026-12-13", boxKind: "D", boxVersion: "2.3",
});

const DMB = boxModelOf("D")!, SMB = boxModelOf("S")!;
const of = (parts: ReturnType<typeof box3dOf>, code: string) => parts.find((p) => p.part.code === code)!;

describe("codesOfName", () => {
  it("reads a line's full codes and the short ones after them", () => {
    expect(codesOfName("Vertical brackets RHS / LHS · 402-07-MB-00002 / 00044")).toEqual(["402-07-MB-00002", "402-07-MB-00044"]);
    expect(codesOfName("Box body · 402-07-MB-00072 (blank) / 401-01-MB-00009 (pressed)")).toEqual(["402-07-MB-00072", "401-01-MB-00009"]);
    expect(codesOfName("Lock spacer")).toEqual([]);
    expect(codesOfName("12345 before any code")).toEqual([]);
  });
});

describe("box3dOf (ADR 0094: the 3D box joined to the map by code)", () => {
  const map = mapOf([
    comp("BODY", "missing", [part(1, "Box body · 402-07-MB-00072 (blank) / 401-01-MB-00009 (pressed)", "missing"), part(3, "Vertical brackets RHS / LHS · 402-07-MB-00002 / 00044", "done")]),
    comp("BOTT", "started"),
    comp("Glass", "done", [], []),
  ]);
  const parts = box3dOf(DMB, map, null);

  it("gives a made part the state of the line that names its code, also inside a grouped line", () => {
    expect(of(parts, "402-07-MB-00072")).toMatchObject({ state: "missing", via: expect.stringContaining("#1") });
    expect(of(parts, "402-07-MB-00044").state).toBe("done");
    expect(of(parts, "402-07-MB-00044").mapPart?.no).toBe(3);
  });
  it("gives a part counted whole its component's state, done when the component has no stage left", () => {
    expect(of(parts, "402-07-MB-00076")).toMatchObject({ state: "started", via: "The whole BOTT", figure: { stage: "Cutting", done: 5, of: 10 } });
    expect(of(parts, "402-07-MB-00013").state).toBe("done");
  });
  it("names a made part no line or component counts, and keeps bought items apart", () => {
    expect(of(parts, "402-07-MB-00028").state).toBe("unmapped"); // BODY has no line naming the top plate here
    expect(of(parts, "402-07-MB-00074")).toMatchObject({ state: "unmapped", via: "M. D. is not on this BoM's map" });
    expect(of(parts, "402-07-MB-00042").state).toBe("unmapped"); // thermal board: no component
    expect(of(parts, "MF1-225H").state).toBe("bought");
  });
  it("reads one stage when picked: the part's own, else its component's, else none", () => {
    const m = mapOf([comp("BODY", "started", [part(1, "Box 402-07-MB-00072", "started", [stage("Cutting", "done", 10), stage("Bending", "missing", 2)])], [
      { stage: "Cutting", plan: 10, done: 10, left: 0, state: "done", wait: { kind: "done" } }, { stage: "Painting", plan: 10, done: 1, left: 9, state: "started", wait: { kind: "done" } },
    ])]);
    expect(of(box3dOf(DMB, m, "Bending"), "402-07-MB-00072")).toMatchObject({ state: "missing", figure: { stage: "Bending", done: 2, of: 10 } });
    expect(of(box3dOf(DMB, m, "Painting"), "402-07-MB-00072").state).toBe("started");
    expect(of(box3dOf(DMB, m, "Welding"), "402-07-MB-00072").state).toBe("none");
    expect(of(box3dOf(DMB, m, null), "402-07-MB-00072").figure).toEqual({ stage: "Bending", done: 2, of: 10 });
  });
  it("counts an SMB part on the shared map's DMB line until the SMB has its own", () => {
    const smb = box3dOf(SMB, map, null);
    expect(of(smb, "402-07-MB-00083")).toMatchObject({ state: "missing", via: expect.stringContaining("shared MB map") });
    const own = box3dOf(SMB, mapOf([comp("BODY", "done", [part(1, "SM box · 402-07-MB-00083", "done")])]), null);
    expect(of(own, "402-07-MB-00083")).toMatchObject({ state: "done", via: "BODY #1 SM box · 402-07-MB-00083" });
  });
  it("finds a code a map files under another component", () => {
    const m = mapOf([comp("BODY", "idle"), comp("M. D.", "missing", [part(3, "Mounting brackets · 402-07-MB-00087 / 00088", "missing")])]);
    expect(of(box3dOf(DMB, m, null), "402-07-MB-00088")).toMatchObject({ state: "missing", component: { component: "M. D." } });
  });
  it("counts the looks for the legend (bought left out when hidden) and lists the stages in route order", () => {
    expect(box3dCounts(parts, false).bought).toBe(0);
    const n = box3dCounts(parts);
    expect(Object.values(n).reduce((a, b) => a + b, 0)).toBe(DMB.parts.length);
    expect(n.bought).toBe(DMB.parts.filter((p) => !p.made).length);
    expect(stagesOf(mapOf([comp("A", "idle", [], [{ stage: "Cutting", plan: 1, done: 0, left: 1, state: "idle", wait: { kind: "done" } }]), comp("B", "idle", [], [{ stage: "Bending", plan: 1, done: 0, left: 1, state: "idle", wait: { kind: "done" } }])]))).toEqual(["Cutting", "Bending"]);
  });
});

describe("the box models", () => {
  it("draws the 2.3 box for a product naming 2.3 or no version, and none for another version", () => {
    expect([boxVersionOf("DMB GI V2.3"), boxVersionOf("SMB GI V2.1"), boxVersionOf("SMB"), boxVersionOf(null)]).toEqual(["2.3", "2.1", null, null]);
    expect(boxModelOf("D", "2.3")?.code).toBe("400-00-MB-00006");
    expect(boxModelOf("S", null)?.code).toBe("400-00-MB-00005");
    expect(boxModelOf("S", "2.1")).toBeNull();
    expect(boxModelOf("U", null)).toBeNull();
  });
  const COMPONENTS = new Set(["BODY", "M. D.", "IN. D. T", "IN. D. B", "BOTT", "HNG COV", "Glass", "Aluminum"]);
  for (const m of BOX_MODELS) {
    it(`${m.code}: codes unique, made parts on MB components, every shape inside the box's reach`, () => {
      const codes = m.parts.map((p) => p.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const p of m.parts) {
        if (p.component) expect(COMPONENTS.has(p.component), p.code).toBe(true);
        if (!p.made) expect(p.component, p.code).toBeNull();
        expect(p.perBox, p.code).toBeGreaterThan(0);
        expect(p.shapes.length, p.code).toBeGreaterThan(0);
        for (const s of p.shapes) {
          const [x, y, z] = s.at;
          const [w, h, d] = s.kind === "block" ? s.size : s.kind === "cylinder" ? [s.r, s.h, s.r] : [0, 0, 0];
          for (const [v, len, max] of [[x, w, m.size[0]], [y, h, m.size[1]], [z, d, m.size[2]]] as const) {
            expect(v, p.code).toBeGreaterThanOrEqual(-150);
            expect(v + len, p.code).toBeLessThanOrEqual(max + 150);
          }
        }
      }
    });
  }
  it("draws each box with its drawing's quantities", () => {
    const qty = (m: typeof DMB, code: string) => m.parts.find((p) => p.code === code)?.perBox;
    expect([qty(DMB, "402-07-MB-00013"), qty(SMB, "402-07-MB-00013")]).toEqual([2, 1]); // glass holder
    expect([qty(DMB, "402-07-MB-00020"), qty(SMB, "402-07-MB-00020")]).toEqual([3, 3]); // hinge cover
    expect([qty(DMB, "402-07-MB-00087"), qty(DMB, "402-07-MB-00088"), qty(SMB, "402-07-MB-00087"), qty(SMB, "402-07-MB-00088")]).toEqual([3, 3, 1, 2]);
    expect([qty(DMB, "95 Sqmm TB"), qty(SMB, "95 Sqmm TB"), qty(DMB, "S34U18"), qty(SMB, "MF1-225H")]).toEqual([10, 9, 2, 1]);
    for (const m of BOX_MODELS) for (const p of m.parts) {
      const drawn = p.shapes.length;
      // a part drawn piece by piece shows as many pieces as the box takes
      if (["402-07-MB-00013", "402-07-MB-00020", "402-07-MB-00087", "402-07-MB-00088", "95 Sqmm TB", "S34U18", "MF1-225H"].includes(p.code)) expect(drawn, `${m.code} ${p.code}`).toBe(p.perBox);
    }
  });
});
