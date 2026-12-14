import { drawsTransformer, type BoxModel, type BoxPart } from "@/lib/domain/boxModel";
import { trModelOf, type TrComponent } from "@/lib/domain/trModel";
import type { BomMap, MapComponent, MapPart, MapState } from "./bomMap";

// The 3D box's parts against the BoM map (#734): each made part of the box model takes the state the map gives the line
// that names its code (or, counted whole, its component's), at every stage or at the stage picked. No figure of its
// own: the states and figures are the map's (lib/tracking/bomMap.ts), the shapes the model's (lib/domain/boxModel.ts).

/** A part's look on the 3D: a map state, a made part no line of the map counts ("unmapped"), a bought item, or a part
 *  with no such stage ("none", when a stage is picked). */
export type Part3dState = MapState | "unmapped" | "bought" | "none";

export interface Part3d {
  part: BoxPart;
  state: Part3dState;
  /** The map's component and part that count it (null when counted whole, or on no line). */
  component: MapComponent | null;
  mapPart: MapPart | null;
  /** How it is counted, in words: the map line ("#3 Vertical brackets …"), "the whole BOTT", or why none. */
  via: string;
  /** Done of needed at the stage shown (the stage picked, else the first one not done); null when none applies. */
  figure: { stage: string; done: number; of: number } | null;
}

const lc = (s: string) => s.trim().toLowerCase();

/** A part's key in the list and the 3D: the map node it is counted on (TR), else its drawing code (MB). */
export const partKey = (p: BoxPart) => p.mapId ?? p.code;

/** The full codes a parts map line's name holds: "402-07-MB-00002 / 00044" -> both; a bare five digits takes the
 *  prefix of the code before it. */
export function codesOfName(name: string): string[] {
  const out: string[] = [];
  let prefix = "";
  for (const m of name.toUpperCase().matchAll(/\b(\d{3}-\d{2}-[A-Z]{2}-)?(\d{5})\b/g)) {
    if (m[1]) prefix = m[1];
    if (prefix) out.push(`${prefix}${m[2]}`);
  }
  return out;
}

/** The stages a box's state can be read at: every stage of the map's components, in route order. */
export function stagesOf(map: BomMap): string[] {
  const out: string[] = [];
  for (const c of map.components) for (const s of c.stages) if (!out.includes(s.stage)) out.push(s.stage);
  return out;
}

const partWords = (p: MapPart) => `${p.no !== null ? `#${p.no} ` : ""}${(p.line?.name ?? p.name) || "—"}`;

/** Every part of the model with its state on the map; `stage` null = at every stage (the map's own state). */
export function box3dOf(model: BoxModel, map: BomMap, stage: string | null): Part3d[] {
  const comps = new Map(map.components.map((c) => [lc(c.component), c]));
  /** The line naming a code and its component: under the part's own component first, else under any (a map may file
   *  it elsewhere). */
  const lineOf = (own: MapComponent | null, code: string): { c: MapComponent; p: MapPart } | null => {
    for (const c of own ? [own, ...map.components] : map.components) {
      const p = [...c.parts, ...c.unrecorded].find((x) => codesOfName(x.line?.name ?? x.name).includes(code));
      if (p) return { c, p };
    }
    return null;
  };

  /** The map node named by a model built from the map itself (TR): its own component and part. */
  const nodeOf = (id: string): { c: MapComponent; p: MapPart } | null => {
    for (const c of map.components) {
      const p = [...c.parts, ...c.unrecorded].find((x) => x.id === id);
      if (p) return { c, p };
    }
    return null;
  };

  return model.parts.map((part): Part3d => {
    if (!part.made) return { part, state: "bought", component: null, mapPart: null, via: `${model.boughtWord}: on no paper`, figure: null };
    const c = part.component ? comps.get(lc(part.component)) ?? null : null;
    const node = part.mapId ? nodeOf(part.mapId) : null;
    const own = node ?? (part.mapId ? null : lineOf(c, part.code));
    const shared = own || part.mapId ? null : part.sameAs ? lineOf(c, part.sameAs) : null;
    const hit = own ?? shared;
    if (hit) {
      const { c: at, p: mp } = hit;
      const st = stage ? mp.stages.find((s) => s.stage === stage) : mp.stages.find((s) => s.state !== "done");
      // a stage the part's papers do not name by Parts # is read off its component (a meter box paints its parts whole)
      const comp = stage && !st ? at.stages.find((s) => s.stage === stage) : null;
      const state: Part3dState = !stage ? mp.state : st ? st.state : comp ? comp.state : at.stages.length ? "none" : "done";
      return {
        part, state, component: at, mapPart: mp,
        via: `${at.component} ${partWords(mp)}${shared ? " (the shared MB map's line)" : ""}${part.approx ? " · drawn where it sits roughly" : ""}`,
        figure: st ? { stage: st.stage, done: st.done, of: st.needed } : null,
      };
    }
    if (!c) return { part, state: "unmapped", component: null, mapPart: null, via: part.component ? `${part.component} is not on this BoM's map` : "No line of the MB parts map names it", figure: null };
    if (part.whole) {
      const st = stage ? c.stages.find((s) => s.stage === stage) : c.stages.find((s) => s.state !== "done");
      // a component done at every stage has no stages left: done at any stage picked
      const state: Part3dState = stage ? (st ? st.state : c.stages.length ? "none" : "done") : c.state;
      return { part, state, component: c, mapPart: null, via: `The whole ${c.component}`, figure: st ? { stage: st.stage, done: st.done, of: st.plan } : null };
    }
    return { part, state: "unmapped", component: c, mapPart: null, via: `No line of ${c.component} names ${part.code}`, figure: null };
  });
}

/** The count of the parts in each look, for the legend. */
export function box3dCounts(parts: readonly Part3d[], bought = true): Record<Part3dState, number> {
  const out: Record<Part3dState, number> = { done: 0, started: 0, missing: 0, idle: 0, unmapped: 0, bought: 0, none: 0 };
  for (const p of parts) if (bought || p.state !== "bought") out[p.state]++;
  return out;
}

/** A TR BoM's transformer drawn from its own map (#742): every component and its lines with the library cut parts they
 *  link to, built by the domain's one placement table; none without a map or components. */
export function trModelOfMap(map: BomMap): BoxModel | null {
  if (!drawsTransformer(map)) return null;
  const components: TrComponent[] = map.components.map((c) => ({
    component: c.component,
    lines: [...c.parts, ...c.unrecorded].map((p) => ({ id: p.id, no: p.no, name: p.line?.name ?? p.name, perUnit: p.perUnit, cut: p.line?.cut ?? [] })),
  }));
  return trModelOf(map.bom, components, (map.offMap ?? []).map((o) => ({ component: o.component, cut: o.part })));
}
