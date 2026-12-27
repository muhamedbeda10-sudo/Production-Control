// How long a station's queue is, and how far its days can be trusted (R023, Beda 27-12): every limit of the factory map, a
// station's panel and the flow's rows stands here. Pure.

/** Working days of work waiting: over `long` the work piles up, from `growing` it is getting there. */
export const QUEUE_LIMITS = { growing: 5, long: 10 } as const;
/** The days of the line's last ten recorded ones a station has papers of a component on: under `enough` its days are not
 *  given (one good or bad day would set them), under `sure` they are said to be rough. */
export const PAPER_DAYS = { enough: 4, sure: 7 } as const;

export type QueueLength = "short" | "growing" | "long";
/** Null = its days are not known. */
export function queueLength(days: number): QueueLength;
export function queueLength(days: number | null): QueueLength | null;
export function queueLength(days: number | null): QueueLength | null {
  return days === null ? null : days > QUEUE_LIMITS.long ? "long" : days >= QUEUE_LIMITS.growing ? "growing" : "short";
}

export type HowSure = "few" | "rough" | "sure";
export const howSure = (paperDays: number): HowSure => (paperDays < PAPER_DAYS.enough ? "few" : paperDays < PAPER_DAYS.sure ? "rough" : "sure");
