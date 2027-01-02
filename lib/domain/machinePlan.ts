// The plan of the machines (ADR 0153, R043 to R047): what each machine works on, day by day, and the shapes its page, its
// writes and the assistant share. The sums are in lib/tracking/machinePlan.ts. Pure.
import type { ProductLine } from "./lines";

/** What work is counted in: the pieces papers write, or whole units (the panels, the fins, a station with no machine). */
export type Measure = "pcs" | "units";

/** The working days a plan looks ahead. */
export const PLAN_DAYS = 5;
/** Jobs a kept arrangement may hold: far over any queue. */
export const MAX_JOBS = 400;

/** What is made in a day, and how far that can be trusted: `days` = the worked days behind it. */
export interface Speed { perDay: number; days: number; /** A target stands in, no paper gave it. */ byTarget: boolean }
/** A machine's speed under this many worked days is said to be rough (the same as its usual day, R017). */
export const SURE_DAYS = 5;
export const isRough = (s: Speed | null): boolean => s !== null && !s.byTarget && s.days < SURE_DAYS;

/** A part of a component: its Parts # as text, "" for a component its papers write whole. */
export interface WorkPart { key: string; name: string; left: number }
/** An order's component at a stage with something to do there now. */
export interface Work {
  /** line, order, month, component and stage. */ key: string;
  line: ProductLine; mo: string; month: string; bom: string; component: string; stage: string; unit: Measure;
  parts: readonly WorkPart[];
  /** Whole units of the component ready here, and those the stage before has not finished. */ units: number; coming: number;
  daysLate: number | null; due: string | null; urgent: boolean; begun: boolean; /** Its place in the plan. */ rank: number;
}

/** A machine, or a station that writes no machine ("Welding TR"). */
export interface Resource {
  key: string; kind: "machine" | "station"; centre: string; /** The lines of a station; a machine takes what its routes give it. */ line: ProductLine | null; stage: string;
  crew: { day: number | null; night: number | null }; /** Since when it stands, null when it runs. */ stopped: string | null; /** Not in the plant's list any more: it is here for what was approved on it. */ gone?: boolean;
}

/** A job as a person put it on a machine: which work, and which of its parts ("" = all of them). */
export interface Placed { work: string; parts: string }
/** A job on an approved day, kept as it was approved. */
export interface ApprovedJob { work: string; line: ProductLine; mo: string; bom: string; component: string; stage: string; parts: string; partNames: string; amount: number; unit: Measure; /** How much of each part, by its key. */ each?: [string, number][] }

export interface Job {
  /** The machine and the work: one row of the page. */ key: string; resource: string; work: string;
  line: ProductLine; mo: string; month: string; bom: string; component: string; stage: string; unit: Measure;
  parts: string; partNames: string; /** Its parts not approved on a day yet, in the order they are made. */ leftParts: WorkPart[]; units: number; coming: number;
  /** What is left here now, approved days included. */ amount: number;
  daysLate: number | null; due: string | null; urgent: boolean;
  /** Put in its place by hand. */ byHand: boolean;
  /** Made on each of the days shown; what falls after them. */ days: number[]; later: number;
  /** The days of `days` that are approved. */ fixed: boolean[];
  /** The machines it may go to, this one among them. */ may: string[];
  /** Nothing says how fast it goes here, so it stands on no day. */ noSpeed: boolean;
}
export interface ResourcePlan extends Resource {
  speed: Record<Measure, Speed | null>; jobs: Job[];
  /** How full each of the days is, 1 = its usual day. */ load: number[];
  /** Working days until what is on it now is made, of the jobs whose speed is known; null where none is. */ daysToClear: number | null; /** Its jobs whose days are not known. */ noDays: number;
  /** How much of it was put in order by hand, and how many jobs came since. */ byHand: number;
}
export interface MachinePlan { days: string[]; resources: ResourcePlan[]; /** Work no machine of its route can take, each with why. */ nowhere: { work: Work; why: string }[] }

export const workKey = (w: { line: string; mo: string; month: string; component: string; stage: string }): string => [w.line, w.mo, w.month, w.component, w.stage].join("|");
/** The parts of a job as they are kept: sorted, so that the same parts read the same. */
export const partsText = (keys: readonly string[]): string => [...new Set(keys.filter(Boolean))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).join(",");
export const partKeys = (text: string): string[] => text.split(",").map((x) => x.trim()).filter(Boolean);

/** What stands at a station with no machine: the line's own word for it. */
export const stationKey = (stage: string, line: ProductLine): string => `${stage} ${line}`;

/** How an approved day went on one job. */
export interface JobOutcome extends ApprovedJob { resource: string; made: number; /** Short of what was planned while its department's papers of the day are not in. */ waits: boolean }
export interface DayOutcome { day: string; /** The day's papers are in. */ read: boolean; approvedBy: string | null; approvedAt: string; jobs: JobOutcome[]; /** Made on those machines and on no job of the day. */ beside: { resource: string; what: string; amount: number; unit: Measure }[] }
