import { PLATE_AXES } from "./boxModel";
import type { DrawnPlate } from "./drawnShape";

// One drawn reference per group of alike transformer BoMs (#763, Beda 14-12: "one design per group of BoMs alike in
// everything, a reference in the 3D"): a BoM whose cut parts have no 3D shapes of their own takes them from the drawn
// BoM of its group, part by part. A group = the BoM code's family (its first two digits: 14 USS, 10 SEC pad, 12 pole …)
// and the assemblies it has beyond those every transformer has (CB cable box, MB mono box, AR arrester …), as the
// Planning library's models list them. A part takes the reference's part of its assembly and name: as drawn when both
// are of one standard drawing (a design code no BoM owns), else stretched by the two transformers' sizes; only when it
// has as many pieces as the reference draws. Pure: the server brings the rows (lib/server/partsMap.ts).

/** A library cut part as the rule reads it. */
export interface RefPart { id: string; assembly: string; name: string; designCode: string; size: string; qty: number }
/** A model as the library's models table lists it. */
export interface RefModel { modelId: string; assemblies: string }

/** Assemblies every transformer has: core frame, top cover, tank. */
const COMMON = new Set(["CF", "TC", "TN"]);
const assyOf = (a: string) => a.trim().slice(0, 2).toUpperCase();
const nameKey = (n: string) => n.toLowerCase().replace(/\s+/g, " ").trim();

/** A model's group: "14|CB" = a USS with a cable box and no mono box. */
export function trGroupOf(m: RefModel): string {
  const extra = [...new Set(m.assemblies.split(/[+,]/).map(assyOf).filter((a) => a && !COMMON.has(a)))].sort();
  return `${m.modelId.trim().slice(0, 2)}|${extra.join("+")}`;
}

/** The drawn BoM a BoM takes its shapes from: of its group, the one with the most drawn plates (then by code); none
 *  when the BoM is not a listed model or no other BoM of its group is drawn. `drawn` = plates per model. */
export function referenceOf(bom: string, models: readonly RefModel[], drawn: ReadonlyMap<string, number>): string | null {
  const lc = (s: string) => s.trim().toLowerCase();
  const me = models.find((m) => lc(m.modelId) === lc(bom));
  if (!me) return null;
  const group = trGroupOf(me);
  const plates = (m: RefModel) => drawn.get(m.modelId) ?? 0;
  const best = models.filter((m) => lc(m.modelId) !== lc(bom) && plates(m) > 0 && trGroupOf(m) === group)
    .sort((a, b) => plates(b) - plates(a) || a.modelId.localeCompare(b.modelId))[0];
  return best?.modelId ?? null;
}

/** The two largest sizes a size text writes after its thickness ("5thx857x1537" -> [1537, 857]). */
function dimsOf(size: string): [number, number] | null {
  const n = [...size.replace(/\d+(?:\.\d+)?\s*th/i, "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((v) => v >= 10).sort((a, b) => b - a);
  return n.length >= 2 ? [n[0], n[1]] : null;
}
const sizeBy = (parts: readonly RefPart[], re: RegExp, not?: RegExp) => {
  const p = parts.find((x) => re.test(nameKey(x.name)) && !(not && not.test(x.name)));
  return p ? dimsOf(p.size) : null;
};
const ratio = (a: number | undefined, b: number | undefined) => (a && b ? Math.min(Math.max(a / b, 0.5), 2) : 1);

/** How the reference's frames stretch to the BoM's: along the tank (base's length), across (base's width), up (the
 *  front wall's height); the core frame along its upper pressing beam and up as the tank. 1 where either BoM's library
 *  lacks the part. */
export function stretchOf(target: readonly RefPart[], ref: readonly RefPart[]): Record<DrawnPlate["frame"], readonly [number, number, number]> {
  const base = (p: readonly RefPart[]) => sizeBy(p, /tank base/i, /side|channel|skid/i);
  const wall = (p: readonly RefPart[]) => sizeBy(p, /front wall/i);
  const beam = (p: readonly RefPart[]) => sizeBy(p, /pressing beam upper/i);
  const [tb, rb, tw, rw, tbm, rbm] = [base(target), base(ref), wall(target), wall(ref), beam(target), beam(ref)];
  const tank = [ratio(tb?.[0], rb?.[0]), ratio(tw?.[1], rw?.[1]), ratio(tb?.[1], rb?.[1])] as const;
  return { tank, top: tank, core: [ratio(tbm?.[0], rbm?.[0]), tank[1], 1] };
}

/** A plate stretched about its frame's origin, axis by axis: its place and outline move, its holes' sizes and its
 *  thickness stay. */
export function stretched(p: DrawnPlate, k: readonly [number, number, number]): DrawnPlate {
  if (k.every((v) => v === 1)) return p;
  const [a, b] = PLATE_AXES[p.plane];
  return {
    ...p, at: [p.at[0] * k[0], p.at[1] * k[1], p.at[2] * k[2]],
    outline: p.outline.map(([u, v]) => [u * k[a], v * k[b]] as const),
    holes: p.holes.map((h) => ({ at: [h.at[0] * k[a], h.at[1] * k[b]] as const, r: h.r })),
  };
}

/** The BoM's parts that take a reference part's shapes, by their key: the reference's part of the same assembly and
 *  name, as drawn when both are of one standard drawing (a design code no BoM owns), else stretched; a part whose pieces
 *  are not the reference's pieces keeps none. `refBom` is written on every plate. */
export function borrowedShapes(target: readonly RefPart[], ref: readonly RefPart[], refPlates: ReadonlyMap<string, readonly DrawnPlate[]>, refBom: string): Map<string, DrawnPlate[]> {
  const k = stretchOf(target, ref);
  const owned = (code: string) => /\d{5}E\d+M\d+/i.test(code) || !code.trim();
  const out = new Map<string, DrawnPlate[]>();
  for (const t of target) {
    const alike = ref.find((r) => assyOf(r.assembly) === assyOf(t.assembly) && nameKey(r.name) === nameKey(t.name) && refPlates.has(r.id));
    if (!alike) continue;
    const plates = refPlates.get(alike.id)!;
    if (Math.max(...plates.map((p) => p.piece)) !== Math.round(t.qty)) continue;
    const same = !owned(alike.designCode) && nameKey(alike.designCode) === nameKey(t.designCode);
    out.set(t.id, plates.map((p) => ({ ...(same ? p : stretched(p, k[p.frame])), from: refBom })));
  }
  return out;
}
