// A delayed MO's note (spec #511, from #130 / #135): why it is late and how it recovers, typed on the Management report's
// row. One fixed reason list, so delays compare across days and lines.

export const DELAY_REASONS = ["Material", "Machine breakdown", "Manpower", "Drawing", "Quality", "Plan change"] as const;
export type DelayReason = (typeof DELAY_REASONS)[number];

/** The longest recovery plan: one line on the report. */
export const RECOVERY_MAX = 140;

/** What a note's cell holds where the person left it empty: the engine takes the newest cell that is not blank, so an
 *  empty cell would let an older note show through. "-" is read as nothing typed (no typed date: the computed one shows). */
export const NOTE_NONE = "-";

/** A note's text as the report shows it: "-" and blanks are nothing. */
export const noteText = (v: unknown): string => {
  const t = v === null || v === undefined ? "" : String(v).trim();
  return t === NOTE_NONE ? "" : t;
};
