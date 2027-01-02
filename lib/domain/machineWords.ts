// The plan of the machines in words (ADR 0153): what the page says first, what a machine's line says, and a queue after a
// job was moved in it. Pure.
import { formatDayShort, formatFigure } from "./format";
import { isRough, type Job, type JobOutcome, type Measure, type Placed, type ResourcePlan } from "./machinePlan";

const many = (n: number, one: string, more = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : more}`;
export const amountWords = (n: number, unit: Measure): string => (unit === "pcs" ? `${formatFigure(n)} pcs` : many(n, "unit"));

/** The stages in the order a part goes through them. */
export const PLAN_STAGES = ["Cutting", "Pressing", "Bending", "Welding", "Shot Blasting", "Painting"];
/** A plant's stage by the word of the floor. */
export const STAGE_WORD: Record<string, string> = { Cutting: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", "Shot Blasting": "Blast", Painting: "Paint" };
export const doWord = (j: Pick<Job, "stage" | "component">): string => (j.component === "Fins" ? "Fold" : STAGE_WORD[j.stage] ?? j.stage);

/** What stands first on the page. */
export function planSays(day: string | null, machines: number, jobs: number, late: number): string {
  if (!day) return "Every day of this plan is approved";
  if (!jobs) return `No machine has work it can start on ${formatDayShort(day)}`;
  return `${formatDayShort(day)} has ${many(jobs, "job")} on ${many(machines, "machine or station", "machines and stations")}${late ? `, ${formatFigure(late)} of them late` : ""}`;
}

/** How fast a machine is taken to be, and how far that can be trusted. */
export function speedWords(r: Pick<ResourcePlan, "speed" | "kind">): string {
  const of = (["pcs", "units"] as const).flatMap((u) => { const s = r.speed[u]; return s ? [`${amountWords(Math.round(s.perDay), u)} a day${s.byTarget ? " by its target" : isRough(s) ? `, from ${many(s.days, "day")} only` : ""}`] : []; });
  return r.kind === "station" ? "Each component at its own pace" : of.length ? of.join(" or ") : "Its speed is not known";
}
export const crewWords = (c: ResourcePlan["crew"]): string => (c.day === null && c.night === null ? "" : `${formatFigure(c.day ?? 0)} by day, ${formatFigure(c.night ?? 0)} by night`);

/** How a machine stands: still, more work than a week of days, work for some days, or a light day. */
export const loadTone = (r: Pick<ResourcePlan, "stopped" | "load">, days: number): "bad" | "warn" | "ok" | "rest" => (r.stopped ? "bad" : days > 6 ? "warn" : (r.load[0] ?? 0) > 0 ? "ok" : "rest");

/** Why a job stands on no day. */
export const noDayWords = (j: Pick<Job, "noSpeed" | "unit" | "line" | "stage">, stopped: string | null): string =>
  (stopped ? `Stopped since ${formatDayShort(stopped)}` : j.line === "TR" && j.stage === "Cutting" && j.unit === "units" ? "No parts map, so no days" : "Too few papers for its days");

/** The queue as it is to be kept after one job went to another place: what stands above its new place, or was arranged
 *  already, is arranged; the rest goes on by the app's own order, so that a new late order still comes up. */
export function queueAfter(jobs: readonly Pick<Job, "work" | "parts" | "byHand">[], work: string, to: number): Placed[] {
  const from = jobs.findIndex((j) => j.work === work);
  if (from < 0) return jobs.filter((j) => j.byHand).map(({ work, parts }) => ({ work, parts }));
  const at = Math.max(0, Math.min(to, jobs.length - 1)), rest = jobs.filter((j) => j.work !== work), next = [...rest.slice(0, at), jobs[from], ...rest.slice(at)];
  const kept = Math.max(at + 1, next.reduce((n, j, i) => (j.byHand ? i + 1 : n), 0));
  return next.slice(0, kept).map(({ work, parts }) => ({ work, parts }));
}

/** How a job of an approved day went. */
export type Went = "met" | "short" | "none";
export const wentOf = (j: Pick<JobOutcome, "made" | "amount">): Went => (j.made >= j.amount ? "met" : j.made > 0 ? "short" : "none");
export const WENT_WORD: Record<Went, string> = { met: "Done", short: "Part of it", none: "Not done" };
