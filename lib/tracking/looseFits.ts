// Where pieces that no order takes could go (#1398): the BoMs of the same line whose open orders still need the same
// component at the same stage, the most alike first. Alike = the lines of the component on both parts maps, by their
// drawing number when both write one, else by name and pieces a unit. A transformer's names are alike everywhere, so its
// code decides: only its own family (the first two digits) is offered, and within one rating (the first five) the same M
// number is the same tank and top cover, the same E number the same core. A suggestion only: nothing moves
// by itself, and a person confirms the size. Pure.
import { sameComponent } from "@/lib/domain/orderList";
import type { ProductLine } from "@/lib/domain/lines";

export interface MapPart { no: number | null; name: string; pcs: number | null }
/** A BoM with open orders: its map's lines of a component, and what they still need of it at a stage. */
export interface FitBom { line: ProductLine; /** As a paper names it: the BoM, a box line's FG. */ bom: string; components: { component: string; parts: MapPart[]; open: { stage: string; left: number; mo: string }[] }[] }
export interface LooseAsk { line: ProductLine; bom: string; component: string; stage: string; /** The Parts # of the row; none = the whole component. */ parts: readonly number[] }
export interface Fit { bom: string; mo: string; /** Units its orders still need there. */ left: number; alike: number; of: number; /** Every line alike has the same drawing number. */ drawings: boolean; /** The code's own word: "M" or "E", the same revision; "" none. */ code: "" | "M" | "E" }

const DRAWING = /\b\d{3}-\d{2}-[A-Z]{2}-\d{5}\b/i;
const plain = (s: string) => s.split(" · ")[0].replace(/\([^)]*\)/g, "").trim().replace(/\s+/g, " ").toLowerCase();
const REV: Record<string, "M" | "E"> = { tank: "M", "top cover": "M", core: "E", "core frame": "E" };
const revOf = (bom: string, k: "M" | "E") => new RegExp(`${k}(\\d+)`).exec(bom.toUpperCase())?.[1] ?? "";
const lead = (bom: string, n: number) => bom.trim().slice(0, n).toUpperCase();

/** At least this share of the component's lines is alike, or it is no place for it. */
export const ALIKE_ENOUGH = 0.8;
export const FITS_SHOWN = 3;

function twin(a: MapPart, among: readonly MapPart[]): "drawing" | "name" | null {
  const no = DRAWING.exec(a.name)?.[0].toUpperCase();
  if (no && among.some((b) => DRAWING.exec(b.name)?.[0].toUpperCase() === no && b.pcs === a.pcs)) return "drawing";
  // a drawing number on both sides that differs is another part, whatever its name
  return among.some((b) => plain(b.name) === plain(a.name) && b.pcs === a.pcs && !(no && DRAWING.test(b.name))) ? "name" : null;
}

/** The places for one loose component, the nearest first. */
export function fitsOf(ask: LooseAsk, boms: readonly FitBom[]): Fit[] {
  const key = ask.bom.trim().toUpperCase(), own = boms.find((b) => b.line === ask.line && b.bom.trim().toUpperCase() === key)?.components.find((c) => sameComponent(c.component, ask.component))?.parts ?? [];
  const named = own.filter((p) => p.no !== null && ask.parts.includes(p.no)), k = ask.line === "TR" ? REV[ask.component.trim().toLowerCase()] : undefined;
  const out: Fit[] = [];
  for (const b of boms) {
    if (b.line !== ask.line || b.bom.trim().toUpperCase() === key || (ask.line === "TR" && lead(b.bom, 2) !== lead(ask.bom, 2))) continue;
    const c = b.components.find((x) => sameComponent(x.component, ask.component)), open = (c?.open ?? []).filter((o) => o.stage === ask.stage && o.left > 0);
    if (!c || !open.length) continue;
    // the part itself has its twin there, and the component as a whole is alike
    if (named.some((p) => !twin(p, c.parts))) continue;
    const twins = own.map((p) => twin(p, c.parts)), alike = twins.filter(Boolean).length, code = k && lead(b.bom, 5) === lead(ask.bom, 5) && revOf(b.bom, k) !== "" && revOf(b.bom, k) === revOf(ask.bom, k) ? k : "";
    // without a map of its own only the code can say it
    if (own.length ? alike / own.length < ALIKE_ENOUGH : !code) continue;
    out.push({ bom: b.bom, mo: open[0].mo, left: open.reduce((n, o) => n + o.left, 0), alike, of: own.length, drawings: alike > 0 && twins.every((t) => t === null || t === "drawing"), code });
  }
  const rank = (f: Fit) => (f.drawings ? 2 : 0) + (f.code ? 1 : 0);
  return out.sort((a, b) => rank(b) - rank(a) || b.alike / (b.of || 1) - a.alike / (a.of || 1) || b.left - a.left).slice(0, FITS_SHOWN);
}

/** Why this one, in a few words. */
export function fitWords(f: Fit): string {
  if (f.code) return f.code === "M" ? "The same tank and cover number" : "The same core number";
  return `${f.alike} of ${f.of} parts ${f.drawings ? "are the same drawing" : "alike, check the size"}`;
}
