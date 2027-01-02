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

/** What stands first on the page. `only` = the machine picked; `narrowed` = some filter is on. */
export function planSays(day: string | null, machines: number, jobs: number, late: number, only?: string, narrowed = false): string {
  if (!day) return "Every day of this plan is approved";
  const on = formatDayShort(day);
  if (!jobs) return only ? `${only} has nothing to start on ${on}` : narrowed ? `No job here on ${on}` : `No machine has work it can start on ${on}`;
  return `${on} has ${many(jobs, "job")} on ${only ?? many(machines, "machine or station", "machines and stations")}${!late ? "" : late === jobs ? (jobs === 1 ? ", late" : ", all late") : `, ${formatFigure(late)} late`}`;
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
  (stopped ? `Stopped since ${formatDayShort(stopped)}` : j.line === "TR" && j.stage === "Cutting" && j.unit === "units" ? "No parts map" : "Few papers");

/** A job with a day of it approved keeps its place, ahead of the others. */
export const isHeld = (j: Pick<Job, "days" | "fixed">): boolean => j.days.some((n, i) => n > 0 && j.fixed[i]);
type Queued = Pick<Job, "work" | "parts" | "byHand"> & { held?: boolean };
/** The queue as it is to be kept after one job went to another place among those not approved yet: what stands above its new
 *  place, or was arranged already, is arranged; the rest goes on by the app's own order, so that a new late order still
 *  comes up. */
export function queueAfter(jobs: readonly Queued[], work: string, to: number): Placed[] {
  const keep = (xs: readonly Queued[]) => xs.map(({ work, parts }) => ({ work, parts })), open = jobs.filter((j) => !j.held), from = open.findIndex((j) => j.work === work);
  // what is left of an approved job can only go first
  if (from < 0) { const held = jobs.filter((j) => j.held && j.work === work); return keep([...held, ...jobs.filter((j) => j.byHand && !held.includes(j))]); }
  const at = Math.max(0, Math.min(to, open.length - 1)), rest = open.filter((j) => j.work !== work), next = [...rest.slice(0, at), open[from], ...rest.slice(at)];
  const kept = next.slice(0, Math.max(at + 1, next.reduce((n, j, i) => (j.byHand ? i + 1 : n), 0))), held = jobs.filter((j) => j.held && j.byHand);
  return keep(at === 0 ? [kept[0], ...held, ...kept.slice(1)] : [...held, ...kept]);
}

/** How a job of an approved day went. */
export type Went = "met" | "waits" | "short" | "none";
export const wentOf = (j: Pick<JobOutcome, "made" | "amount" | "waits">): Went => (j.made >= j.amount ? "met" : j.waits ? "waits" : j.made > 0 ? "short" : "none");
export const WENT_WORD: Record<Went, string> = { met: "Done", waits: "Papers not in", short: "Part of it", none: "Not done" };
