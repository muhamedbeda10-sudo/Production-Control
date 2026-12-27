// The weekly sheet beside what the plant really does (ADR 0144): the shapes the page, its sheet and the assistant's tool
// read. Worked out by lib/tracking/weekReality.ts. Pure.
import type { Item } from "./constants";
import type { OrderEnd } from "./orderEnd";

/** The middle delay (half the units left sooner, half later) of the units that left in the last DELAY_DAYS, in calendar days
 *  after their oven day; null = too few left to say. */
export interface Delay { days: number | null; units: number }

/** The steps a pace is kept for, in the order the work goes: a transformer's painting takes its shot blast too in the facts,
 *  and the core frame's shot blast is its last. */
export const PACE_STEPS = ["Cutting", "Welding", "Painting"] as const;
export type PaceStep = (typeof PACE_STEPS)[number];

/** Why nothing is said of what fits: too few papers at a station it needs; its order has it finished already, though the
 *  sheet still asks; its order holds no such component; its order is on no month plan. */
export type WhyNone = "papers" | "made" | "noPart" | "noPlan";

/** A component of an order on one oven day, still to finish. */
export interface CellReality {
  left: number;
  /** Units of it finished by the end of the week; null = not known, `why` says the reason. */ fits: number | null; why: WhyNone | null;
  /** The station that sets it. */ step: PaceStep;
  /** The day the last of it is expected finished (ISO); null = none to say. */ finish: string | null;
}
/** A row of the week (a model's, or one of its orders'): `key` = `realityKey`. */
export interface RowReality {
  left: number; fits: number | null; why: WhyNone | null;
  /** Its order's one expected finish (R035), of several orders the last: what this week does not ask for counts too. */ end: OrderEnd | null;
  items: Partial<Record<Item, CellReality>>;
}
export interface WeekReality {
  /** The week's last working day (ISO) and the working days left to it. */ until: string; workDays: number;
  /** Papers read to this day. */ papersTo: string; delay: Delay;
  /** Units still to finish of the whole sheet, those that fit, those with too few papers, those their order has finished already, those their
   *  order holds no such component of, and those of an order on no month plan. */
  left: number; fits: number; unknown: number; made: number; noPart: number; offPlan: number;
  /** What does not fit, by component and the station that is full, the most first. */ over: { item: Item; step: PaceStep; units: number }[];
  rows: Record<string, RowReality>;
}
export const realityKey = (day: string, bom: string, mo?: string) => (mo ? `${day}|${bom}|${mo}` : `${day}|${bom}`);
