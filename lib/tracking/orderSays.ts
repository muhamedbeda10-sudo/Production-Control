// One order's words on the new page (ADR 0134): what each component is missing, what is still ahead of it, and the
// sentence on top. The stages, the parts and the finish days come in already worked out (orderNeeds.ts,
// componentFlow.ts); nothing is counted here. Pure.
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { sameComponent } from "@/lib/domain/orderList";
import type { FinishRow } from "./componentFlow";
import { needWords, type NeedPart, type NeedRow } from "./orderNeeds";

/** A component's expected finish at the floor's pace. */
export interface Expected {
  /** The day, null when a stage it still has to pass has no pace. */
  day: string | null;
  /** Working days past its due day; 0 or less = in time, null = unknown. */
  lateBy: number | null;
  /** The stage that sets the day, or the one with no pace. */
  at: string | null; byTarget: boolean;
}

/** Each unfinished component's expected finish, by the row's key: of several orders (a BoM's) the last to finish. */
export function expectedOf(rows: readonly NeedRow[], mos: readonly string[], finishes: readonly FinishRow[]): Record<string, Expected> {
  const mine = new Set(mos.map((m) => m.toUpperCase())), out: Record<string, Expected> = {};
  for (const r of rows) {
    const all = finishes.filter((f) => mine.has(f.mo.toUpperCase()) && sameComponent(f.component, r.name));
    if (r.left <= 0 || !all.length) continue;
    const last = all.find((f) => !f.finish) ?? all.reduce((a, b) => (b.finish! > a.finish! ? b : a));
    out[r.key] = { day: last.finish, lateBy: last.lateBy, at: last.holdStage, byTarget: last.basis === "target" };
  }
  return out;
}

const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const nameOf = (p: NeedPart) => /^#(\S+)/.exec(p.label)?.[1] ?? p.label;

/** The parts that hold a component's next unit back at the stage it is held at: "Missing parts 125 and 156, 27 of 30
 *  each"; "" when no part is behind the others. */
export function missingWords(r: NeedRow): string {
  if (!r.holds) return "";
  const lacks = r.parts.filter((p) => (p.cells[r.holds!]?.short ?? 0) > 0);
  if (!lacks.length) return "";
  const at = (p: NeedPart) => `${formatFigure(p.cells[r.holds!]!.done)} of ${formatFigure(p.cells[r.holds!]!.plan)}`;
  const shown = lacks.slice(0, 3), more = lacks.length - shown.length, alike = lacks.every((p) => at(p) === at(lacks[0]));
  const names = [...shown.map((p) => (alike ? nameOf(p) : `${nameOf(p)} (${at(p)})`)), ...(more ? [`${formatFigure(more)} more`] : [])];
  return `Missing part${lacks.length === 1 ? "" : "s"} ${list(names)}${alike ? `, ${at(lacks[0])}${lacks.length === 1 ? "" : " each"}` : ""}`;
}

/** What a component needs: the parts it is missing, then the units waiting between its stages. */
export const saysOf = (r: NeedRow): string => [missingWords(r), needWords(r.stages, r.need, [])].filter(Boolean).join(". ");

/** The component that holds the most: of one order the one Orders names (R031), so both pages say the same; else the one
 *  furthest behind for its own need: a part made three to a unit has more pieces left, not more units. */
export const holdsMost = (rows: readonly NeedRow[]): NeedRow | undefined =>
  rows.find((r) => r.holdsOrder && r.left > 0) ?? rows.filter((r) => r.left > 0).reduce<NeedRow | undefined>((a, r) => (!a || r.left / r.need > a.left / a.need ? r : a), undefined);

/** The sentence on top of an order: what is left and how late, what holds it most, when it is expected. */
export function orderSentence(f: { ordered: number; left: number }, rows: readonly NeedRow[], expected: Record<string, Expected>, daysLate: number | null): { lead: string; rest: string } {
  const open = rows.filter((r) => r.left > 0);
  const top = holdsMost(rows);
  const lead = [f.left > 0 ? `${formatFigure(f.left)} of ${formatFigure(f.ordered)} still to finish` : `All ${formatFigure(f.ordered)} finished`, ...(daysLate ? [`${formatFigure(daysLate)} day${daysLate === 1 ? "" : "s"} late`] : [])].join(", ");
  if (!top) return { lead, rest: "" };
  const days = open.map((r) => expected[r.key]).filter((e) => !!e);
  const blind = open.find((r) => expected[r.key] && !expected[r.key].day);
  const last = days.reduce<string | null>((a, e) => (e.day && (!a || e.day > a) ? e.day : a), null);
  const end = blind ? `No expected finish: ${blind.name.toLowerCase()} has no pace at ${(expected[blind.key].at ?? "its next stage").toLowerCase()}` : last ? `Expected finish ${formatDayShort(last)}` : "";
  return { lead, rest: [`${top.name}: ${lower(saysOf(top))}`, end].filter(Boolean).join(". ") };
}
const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
