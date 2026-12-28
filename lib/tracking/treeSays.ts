// The words on a BoM's tree (#1398): what a component, a part and a fault of its map say. The figures come worked out
// (bomTree.ts). Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatFigure as f } from "@/lib/domain/format";
import { DONE_LABEL, type NeedStage } from "./orderNeeds";
import { PROGRAMS, type DayBom, type DayComponent } from "./dayTree";
import type { BomTree, TreeComponent, TreeFault, TreePart } from "./bomTree";

const WAITS: Record<NeedStage, string> = { Cut: "cutting", Press: "pressing", Bend: "bending", Weld: "welding", Blast: "shot blasting", Paint: "painting", Delivered: "delivery" };
/** A map line's name without its drawing numbers and what the map says of itself. */
export const shortName = (name: string): string => name.split(" · ")[0].replace(/\s*\((temporary|[\d-]+[A-Z]*-[\w-]+)\)\s*$/i, "").trim();

/** Where a component stands, in one line. */
export function componentSays(c: TreeComponent): string {
  if (!c.need) return "";
  if (!c.counted) return "Not counted on the plan";
  if (!c.holds) return "All finished";
  const at = c.stages.find((s) => s.stage === c.holds)!, before = c.stages[c.stages.indexOf(at) - 1], ready = before ? Math.max(0, Math.min(before.done, c.need) - at.done) : 0, left = c.need - at.done;
  if (c.holds === "Delivered") return `Made. ${f(left)} not on the MTR yet`;
  return ready > 0 ? `${f(ready)} wait for ${WAITS[c.holds]} now` : `${f(left)} still to be ${DONE_LABEL[c.holds]}`;
}

export function rootSays(t: BomTree): { sub: string; words: string; tone: "ok" | "bad" | "mid" | "rest" } {
  const top = t.components.find((c) => c.holdsMost), n = t.orders.length, parts = t.components.reduce((k, c) => k + c.parts.filter((p) => p.lineId !== null).length, 0);
  const made = `${f(t.components.length)} component${t.components.length === 1 ? "" : "s"}, ${f(parts)} part${parts === 1 ? "" : "s"}`;
  const sub = [t.scope === "mo" ? t.name.replace(/^.*\/MO\//, "") : n > 0 && `${f(n)} order${n === 1 ? "" : "s"}`, made, !t.map && "no parts map", t.map && t.map.toUpperCase() !== t.bom.toUpperCase() && `map ${t.map}`].filter(Boolean).join(", ");
  if (t.madeBy.length) return { sub, words: `${f(t.madeBy.length)} BoMs are made by this map.`, tone: "rest" };
  if (!t.ordered) return { sub, words: "No order of it is on the plan.", tone: "rest" };
  if (t.finished >= t.ordered) return { sub, words: `All ${f(t.ordered)} finished.`, tone: "ok" };
  const at = top?.holds ? ` ${componentName(top.name)} holds it at ${WAITS[top.holds]}.` : "";
  return { sub, words: `${f(t.finished)} of ${f(t.ordered)} finished.${at}`, tone: "bad" };
}

/** How far a part is. `counted` = orders take it. */
export function partSays(p: TreePart, counted: boolean): string {
  if (p.fault) return faultSays(p.fault, p.no);
  if (!counted) return p.key ? "The unit waits for it" : "";
  if (!p.cells.length && p.done) return "All made";
  if (!p.cells.length) return p.need > 0 ? `${f(p.need)} for its orders` : "";
  const at = p.cells.find((c) => c.stage === p.at);
  if (!at) return `All ${f(p.need)} made`;
  return `${f(at.done)} of ${f(at.plan)} ${DONE_LABEL[at.stage]}${p.short > 0 ? `, ${f(p.short)} short for the next unit` : ""}`;
}

export function faultSays(x: TreeFault, no: number | null): string {
  if (x.kind === "badLine") return x.says;
  const n = `${f(x.pieces)} piece${x.pieces === 1 ? "" : "s"} on ${f(x.rows)} paper row${x.rows === 1 ? "" : "s"}`;
  return x.kind === "noLines" ? `The map has no parts of it: ${n} are in no unit` : `Part ${no} is not on the map: ${n}`;
}

const MADE: Record<string, string> = { Cutting: "cut", Pressing: "pressed", Bending: "bent", Welding: "welded", Grinding: "ground", "Shot Blasting": "blasted", Painting: "painted" };
/** A paper's stage as what was done to the piece. */
export const doneWord = (stage: string): string => MADE[stage] ?? stage.toLowerCase();

/** What the day's papers of a component came to: its whole units, stage by stage. */
export function daySays(c: DayComponent): string {
  const whole = c.stages.filter((s) => s.units > 0);
  return whole.length ? whole.map((s) => `${f(s.units)} unit${s.units === 1 ? "" : "s"} ${doneWord(s.stage)}`).join(", ") : "No whole unit from this day";
}
/** What its next whole unit still waits for. */
export function lackSays(c: DayComponent): string {
  if (c.need > 0 && !c.holds) return "All its orders are made";
  if (!c.lacks.length) return "";
  const names = c.lacks.map((x) => x.no), n = names.length;
  return `Next unit waits for ${c.name === PROGRAMS ? "" : `part${n === 1 ? "" : "s"} `}${n > 4 ? `${names.slice(0, 4).join(", ")} and ${f(n - 4)} more` : names.join(", ")}`;
}
/** A BoM's day in one line. */
export function dayBomSays(b: DayBom): string {
  const over = b.components.reduce((n, c) => n + c.went.outside, 0), nothing = b.components.reduce((n, c) => n + c.went.nothing, 0);
  return [`${f(b.pieces)} piece${b.pieces === 1 ? "" : "s"} worked on`, over > 0 && `${f(over)} on no order`, nothing > 0 && `${f(nothing)} not counted`].filter(Boolean).join(", ");
}
