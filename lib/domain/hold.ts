// An order ON HOLD: the planner paused it. It keeps its place on the tracker
// — tinted, with the reason — and leaves every worklist queue and the ETA
// until it is released. Nothing is recorded on it meanwhile: no stage total,
// no worklist or machine card, no return, by a person or by the assistant
// (holdRefusal). Nothing about its logs changes; a hold is a state, like
// closed, not a record.

import { factoryDayISO } from "./dates";

export interface HoldFields {
  holdAt: Date | string | null;
  holdNote: string | null;
  holdBy: string | null;
}

/** What the tracker rows and worklists carry about a hold. */
export interface HoldView {
  onHold: boolean;
  holdNote: string | null;
  /** ISO day the hold was put on, or null. */
  holdSinceISO: string | null;
  holdBy: string | null;
}

export function isOnHold(o: { holdAt: Date | string | null }): boolean {
  return o.holdAt !== null && o.holdAt !== undefined;
}

export function holdView(o: HoldFields): HoldView {
  const at = o.holdAt ? new Date(o.holdAt) : null;
  return {
    onHold: at !== null,
    holdNote: at ? o.holdNote?.trim() || null : null,
    holdSinceISO: at ? factoryDayISO(at) : null,
    holdBy: at ? o.holdBy : null,
  };
}

/** Nothing is recorded on an order on hold: the one sentence every screen,
 *  every recording action and the assistant refuse it with. */
export function holdRefusal(mo: string): string {
  return `${mo} is on hold — release it on the Plan Tracker first.`;
}

/** A merged row's words about its orders on hold, for its cells' tooltip:
 *  closed to records when all are, else how many take no part in a typed
 *  total. Empty when none is. */
export function groupHoldWords(held: number, total: number): string {
  if (held <= 0) return "";
  if (held >= total) return "every MO is on hold: nothing is recorded on them until one is released";
  return `${held} on hold take${held === 1 ? "s" : ""} no part`;
}

/** A stage cell's words on a held order: why it does not open. */
export const HOLD_LOCKED = "on hold: nothing is recorded on it until the hold is released";

/** One line for a tooltip or a strip: the reason, who, since when. */
export function holdLabel(h: HoldView): string {
  if (!h.onHold) return "";
  const parts = [h.holdNote ? `On hold — ${h.holdNote}` : "On hold"];
  const who = [h.holdBy, h.holdSinceISO ? `since ${h.holdSinceISO}` : ""].filter(Boolean).join(", ");
  if (who) parts.push(`(${who})`);
  return parts.join(" ");
}
