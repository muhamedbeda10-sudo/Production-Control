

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

/** Nothing is recorded on an order on hold: the one sentence every screen,
 *  every recording action and the assistant refuse it with. */
export function holdRefusal(mo: string): string {
  return `${mo} is on hold — release it in Orders first.`;
}

/** One line for a tooltip or a strip: the reason, who, since when. */
export function holdLabel(h: HoldView): string {
  if (!h.onHold) return "";
  const parts = [h.holdNote ? `On hold — ${h.holdNote}` : "On hold"];
  const who = [h.holdBy, h.holdSinceISO ? `since ${h.holdSinceISO}` : ""].filter(Boolean).join(", ");
  if (who) parts.push(`(${who})`);
  return parts.join(" ");
}
