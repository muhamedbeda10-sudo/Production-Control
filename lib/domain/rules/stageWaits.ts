// What each stage of a component waits on (#475, Beda 12-12: "what is done, what is not, what waits on what"): the units
// the stage before made that this stage has not taken yet, or, when there are none, the stage before and the parts that
// hold its next unit back. The one place (docs/architecture.md): the Parts window shows it (Trace's Parts tab is the same panel). Pure,
// importing nothing.

/** A stage as the rule reads it, in route order (the engine's stage order): plan and whole units done, and its parts'
 *  marks when it is recorded by Parts # (lib/domain/rules/nextUnit.ts). `stage` '' = done at every stage. */
export interface WaitStage {
  stage: string; plan: number; done: number;
  parts: readonly { no: number | null; name: string; missing: boolean; next: number | null }[];
}
/** A part that holds a unit back, and the pieces still short for it. */
export interface ShortPart { no: number | null; name: string; short: number }
export type StageWait =
  /** Nothing left at this stage. */
  | { kind: "done" }
  /** Units made at the stage before and not here yet: this stage can work them now. */
  | { kind: "ready"; units: number; from: string }
  /** Nothing ready: it waits on `on` (the stage before, or its own parts at the first stage), and the parts that hold
   *  that stage's next unit back (none when it is simply not started). */
  | { kind: "waits"; on: string; parts: ShortPart[] };

/** The parts that hold a stage's next unit back: the ones marked missing, else (all even) every part still short for it. */
const shortOf = (s: WaitStage): ShortPart[] => {
  const of = (ps: WaitStage["parts"]) => ps.map((p) => ({ no: p.no, name: p.name, short: Math.max(p.next ?? 0, 0) }));
  const missing = s.parts.filter((p) => p.missing);
  return missing.length ? of(missing) : of(s.parts.filter((p) => (p.next ?? 0) > 0));
};

/** Each stage's wait, in the order given. The first stage waits on its own missing parts; a later one takes what the stage
 *  before made beyond its own units (capped at its plan), else waits on that stage. */
export function stageWaits(stages: readonly WaitStage[]): StageWait[] {
  return stages.map((s, k): StageWait => {
    if (!s.stage || s.done >= s.plan) return { kind: "done" };
    const prev = stages[k - 1];
    if (!prev?.stage) return { kind: "waits", on: s.stage, parts: shortOf(s) };
    const ready = Math.min(prev.done, s.plan) - s.done;
    return ready > 0 ? { kind: "ready", units: ready, from: prev.stage } : { kind: "waits", on: prev.stage, parts: shortOf(prev) };
  });
}

/** The pieces still to make, plainly ("1 more pc", "2 more pcs"; Beda 17-12, #1195: "×1" read as nothing). */
export const morePcs = (n: number, qty: (n: number) => string = String): string => `${qty(n)} more pc${n === 1 ? "" : "s"}`;
/** The parts holding a unit back in a few words ("#3 (2 more pcs), #7 (1 more pc)"), as every screen and the assistant say them. */
export const shortWords = (parts: readonly ShortPart[], qty: (n: number) => string = String): string =>
  parts.map((p) => `${p.no !== null ? `#${p.no}` : p.name} (${morePcs(p.short, qty)})`).join(", ");

/** A component as `moWaitsOn` reads it: its stages in route order (stage '' = done at every stage). */
export interface WaitComponent { component: string; stages: readonly { stage: string; plan: number; done: number }[] }

/** Where an MO waits, in a line (#1078, Beda 16-12: the item that holds the order, on its own row): each component not
 *  done at its first stage with units left, grouped by that stage, the earliest stage first ("Cutting: Core 0/1 |
 *  Painting: Tank 0/1 · Top Cover 0/1"); `order` = the stage words in route order (`RECORD_STAGES`); null when nothing is left. */
export function moWaitsOn(components: readonly WaitComponent[], order: readonly string[]): string | null {
  const rankOf = (stage: string) => { const k = order.indexOf(stage); return k < 0 ? order.length : k; };
  const at = new Map<string, { rank: number; items: string[] }>();
  for (const c of components) {
    const k = c.stages.findIndex((s) => s.stage && s.done < s.plan);
    if (k < 0) continue;
    const s = c.stages[k];
    const g = at.get(s.stage) ?? { rank: rankOf(s.stage), items: [] };
    g.items.push(`${c.component} ${s.done}/${s.plan}`);
    at.set(s.stage, g);
  }
  if (!at.size) return null;
  return [...at].sort((a, b) => a[1].rank - b[1].rank).map(([stage, g]) => `${stage}: ${g.items.join(" · ")}`).join(" | ");
}
