// The words on top of a side panel (ADR 0145): what to push now and whom to call, off the figures the panel shows. The
// station and the component are the ones the lists name (the board's own hold), nothing is counted here. Pure.
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { BoardRow, HeldAt } from "@/lib/domain/orderBoard";
import type { ProductLine } from "@/lib/domain/lines";
import type { Station } from "@/lib/domain/stationList";
import { DONE_LABEL, NEED_STAGES, plural, TR_NAME, type NeedRow, type NeedStage } from "./orderNeeds";
import { holdsMost, missingWords, type Expected } from "./orderSays";
import { PLAN_PARTS } from "@/lib/domain/componentName";

export type Tone = "bad" | "mid" | "ok";
/** `call` = the department to ask, null when nobody's work is waited for. `key` = the component it is about. */
export interface Push { title: string; says: string; call: string | null; tone: Tone; key: string | null }

const DO: Record<NeedStage, string> = { Cut: "Cut", Press: "Press", Bend: "Bend", Weld: "Weld", Blast: "Blast", Paint: "Paint", Delivered: "Deliver" };
export const CALL: Record<NeedStage, string> = { Cut: "Cutting", Press: "Pressing", Bend: "Bending", Weld: "Welding", Blast: "Shot blasting", Paint: "Painting", Delivered: "Area 2" };
const AT: Partial<Record<HeldAt, NeedStage>> = { Cut: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint" };
export const STATION_STAGE: Record<Station, NeedStage> = { Cut: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint", Delivered: "Delivered" };
/** The station of a stage. */
export const STATION_OF = Object.fromEntries(Object.entries(STATION_STAGE).map(([station, stage]) => [stage, station])) as Record<NeedStage, Station>;
/** A stage as the recorded rows and the stored facts name it. */
export const RECORDED_AS: Record<NeedStage, string> = { Cut: "Cutting", Press: "Pressing", Bend: "Bending", Weld: "Welding", Blast: "Shot Blasting", Paint: "Painting", Delivered: "Delivery" };

const doneAt = (r: NeedRow, s: NeedStage) => r.stages.find((x) => x.stage === s)?.done ?? 0;
const them = (r: NeedRow, n = 2) => plural(r.name, n);

/** The component that holds an order and the stage it is held at: the one the lists name, else the furthest behind. */
export function holdOf(rows: readonly NeedRow[], order: Pick<BoardRow, "held" | "heldPart"> | null): { row: NeedRow; stage: NeedStage } | null {
  const at = order ? AT[order.held] : undefined, named = at ? rows.find((r) => r.name === order!.heldPart && r.stages.some((s) => s.stage === at && s.done < r.need)) : undefined;
  if (named && at) return { row: named, stage: at };
  const row = holdsMost(rows);
  return row?.holds ? { row, stage: row.holds } : null;
}

const NOTHING = { says: "", call: null, key: null } as const;
/** What to push on an order (or a BoM's orders). */
export function pushOf(rows: readonly NeedRow[], f: { ordered: number; left: number; delivered: number | null }, order: Pick<BoardRow, "held" | "heldPart" | "facts"> | null, late: boolean): Push {
  if (order?.held === "closed") return { ...NOTHING, title: "Closed", tone: "ok" };
  if (order?.held === "hold") return { ...NOTHING, title: "On hold: release it or move its date", says: order.facts.find((x) => x.label === "Hold")?.value ?? "", tone: "mid" };
  const hold = holdOf(rows, order);
  if (f.left <= 0 || !hold) {
    const wait = f.delivered === null ? 0 : f.ordered - f.delivered;
    return wait > 0 ? { ...NOTHING, title: `All ${formatFigure(f.ordered)} are made`, says: `${formatFigure(wait)} still to go to Area 2.`, call: CALL.Delivered, tone: "mid" } : { ...NOTHING, title: "Everything is finished", tone: "ok" };
  }
  const { row, stage } = hold, done = doneAt(row, stage), before = row.stages[row.stages.findIndex((s) => s.stage === stage) - 1];
  const title = `${DO[stage]} the ${them(row)}: ${done <= 0 ? `none of ${formatFigure(row.need)} is ${DONE_LABEL[stage]}` : `${formatFigure(row.need - done)} of ${formatFigure(row.need)} left`}`;
  const ready = before && before.done > done ? `${formatFigure(Math.min(before.done, row.need) - done)} ${before.done - done === 1 ? "is" : "are"} ${DONE_LABEL[before.stage]} and waiting for it.` : "";
  const next = rows.filter((r) => r !== row && r.left > 0 && r.holds).sort((a, b) => b.left / b.need - a.left / a.need)[0];
  const then = next ? `Then the ${them(next)}: ${formatFigure(next.need - doneAt(next, next.holds!))} left to ${DO[next.holds!].toLowerCase()}.` : "";
  const missing = missingWords(row);
  return { title, says: [missing && `${missing}.`, ready, then].filter(Boolean).join(" "), call: CALL[stage], tone: late ? "bad" : "mid", key: row.key };
}

/** The day a component is expected in words, and how it stands against its due day. */
export function endWords(e: Expected | undefined, left: number): { words: string; tone: Tone } {
  if (left <= 0) return { words: "Finished", tone: "ok" };
  if (!e) return { words: "Not known yet", tone: "mid" };
  if (!e.day) return { words: `Too few papers at ${(e.at ?? "a stage").toLowerCase()}`, tone: "bad" };
  return { words: formatDayShort(e.day), tone: (e.lateBy ?? 0) > 0 ? "bad" : "ok" };
}

/** A component of an order as a paper writes it: what the recording form opens on. */
export function paperPartOf(line: ProductLine, row: Pick<NeedRow, "key" | "name">): string {
  if (line === "TR") return TR_NAME[row.key] ?? row.key;
  return Object.keys(PLAN_PARTS).find((k) => PLAN_PARTS[k] === row.key) ?? row.key;
}

/** An order's components as a recorded day left them, off the day's stored facts (a component with no stage named was
 *  through all of its own that day). The rows and their stages are those on screen. */
export interface DayStage { day: string; component: string; stage: string; done: number }
export function needsOn(rows: readonly NeedRow[], line: ProductLine, facts: readonly DayStage[]): NeedRow[] {
  const mine = new Map<string, DayStage[]>();
  for (const f of facts) { const k = f.component.toLowerCase(); mine.set(k, [...(mine.get(k) ?? []), f]); }
  return rows.map((r) => {
    const all = mine.get(paperPartOf(line, r).toLowerCase()) ?? mine.get(r.name.toLowerCase()) ?? [], whole = all.some((f) => f.stage === "");
    const stages = r.stages.map((s) => {
      // cutting and bending of a transformer are one stage of the plan
      const of = all.filter((f) => f.stage === RECORDED_AS[s.stage] || (s.stage === "Press" && f.stage === "Bending"));
      return { stage: s.stage, done: whole ? r.need : of.length ? Math.min(...of.map((f) => f.done)) : 0 };
    });
    const making = stages.filter((s) => s.stage !== "Delivered");
    return { ...r, stages, holds: stages.find((s) => s.done < r.need)?.stage ?? null, left: Math.max(0, r.need - (making.at(-1)?.done ?? r.need)), words: "", parts: [] };
  });
}
/** The rows with the stages the stored days hold: a transformer's blasting has no row of its own there, and a column of
 *  zeros would read as not blasted. */
export function onlyKept(rows: readonly NeedRow[], facts: readonly DayStage[]): NeedRow[] {
  const kept = new Set(facts.map((f) => f.stage).filter(Boolean));
  return kept.size ? rows.map((r) => ({ ...r, stages: r.stages.filter((s) => kept.has(RECORDED_AS[s.stage]) || (s.stage === "Press" && kept.has("Bending"))) })) : [...rows];
}
export const stagesOf = (rows: readonly NeedRow[]): NeedStage[] => NEED_STAGES.filter((s) => rows.some((r) => r.stages.some((x) => x.stage === s)));
