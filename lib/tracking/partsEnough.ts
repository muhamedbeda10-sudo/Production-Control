// What each part is enough for (#1333): the whole units its pieces make at a stage, beside the units ordered, the
// shortest part of a component first. The pieces are the Parts window's (lib/tracking/orderNeeds.ts); a part's units are
// its pieces over the pieces a unit takes, as that window's next unit is worked out. Pure.
import { formatFigure } from "@/lib/domain/format";
import { DONE_LABEL, NEED_STAGES, type NeedPart, type NeedRow, type NeedStage } from "./orderNeeds";

export interface PartEnough { label: string; /** Whole units its pieces make. */ units: number; /** Units asked for. */ plan: number; pieces: number; needed: number; perUnit: number }
export interface ComponentEnough {
  key: string; name: string;
  /** Its shortest part's units. */ units: number; plan: number;
  /** The key parts with units still short, the shortest first. */ short: PartEnough[];
  /** Key parts with every unit's pieces made. */ full: number;
}
export interface Enough { stage: NeedStage; /** Short components, the one with the fewest of its units first. */ rows: ComponentEnough[]; /** Components whose key parts are all made. */ done: string[] }

/** The stages that count pieces part by part, in route order; handing over counts whole units only. */
export const enoughStages = (rows: readonly NeedRow[]): NeedStage[] => NEED_STAGES.filter((s) => s !== "Delivered" && rows.some((r) => r.parts.some((p) => p.key && p.cells[s])));

/** 0.3 over 0.1 is a hair under 3. */
const HAIR = 1e-6;
function partOf(p: NeedPart, stage: NeedStage): PartEnough[] {
  const c = p.cells[stage];
  if (!p.key || !c || p.perUnit <= 0 || c.plan <= 0) return [];
  const plan = Math.ceil(c.plan / p.perUnit - HAIR);
  return [{ label: p.label, units: Math.min(plan, Math.floor(c.done / p.perUnit + HAIR)), plan, pieces: c.done, needed: c.plan, perUnit: p.perUnit }];
}

export function partsEnough(needs: readonly NeedRow[], stage: NeedStage): Enough {
  const share = (x: { units: number; plan: number }) => x.units / x.plan, done: string[] = [];
  const rows = needs.flatMap((r): ComponentEnough[] => {
    const parts = r.parts.flatMap((p) => partOf(p, stage)).sort((a, b) => share(a) - share(b) || a.label.localeCompare(b.label, "en", { numeric: true }));
    if (!parts.length) {
      // a component every order finished lists its parts at no stage
      const s = r.stages.find((x) => x.stage === stage);
      if (s && r.need > 0 && s.done >= r.need && r.parts.some((p) => p.key)) done.push(r.name);
      return [];
    }
    const short = parts.filter((p) => p.units < p.plan);
    if (!short.length) { done.push(r.name); return []; }
    return [{ key: r.key, name: r.name, units: short[0].units, plan: short[0].plan, short, full: parts.length - short.length }];
  });
  return { stage, rows: rows.sort((a, b) => share(a) - share(b)), done };
}

/** The stage the chart opens on: the first with a part still short. */
export const opensAt = (needs: readonly NeedRow[]): NeedStage | null => { const all = enoughStages(needs); return all.find((s) => partsEnough(needs, s).rows.length > 0) ?? all.at(-1) ?? null; };

/** "Core: #4 Clamp bridge holds it at 17 of 30". */
export function componentTitle(c: ComponentEnough): string {
  const same = c.short.filter((p) => p.units === c.units).length;
  return `${c.name}: ${same > 1 ? `${formatFigure(same)} parts hold` : `${c.short[0].label} holds`} it at ${formatFigure(c.units)} of ${formatFigure(c.plan)}`;
}
/** The finding over the whole chart. */
export function enoughTitle(e: Enough): string {
  const word = DONE_LABEL[e.stage], first = e.rows[0];
  if (!first) return `Every key part is ${word}`;
  const name = first.name.toLowerCase();
  return first.units === 0 ? `No whole ${name.endsWith("s") ? `set of ${name}` : name} is ${word} yet` : `The parts ${word} make ${formatFigure(first.units)} of ${formatFigure(first.plan)} at the ${name}`;
}
/** What a part's pieces are: "35 of 60 pieces, 2 a unit"; nothing where a piece is a unit. */
export const piecesWords = (p: PartEnough): string => (p.perUnit === 1 ? "" : `${formatFigure(p.pieces)} of ${formatFigure(p.needed)} pieces, ${formatFigure(p.perUnit)} a unit`);
