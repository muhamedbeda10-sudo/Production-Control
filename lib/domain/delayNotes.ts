// A delayed MO's note (spec #511, from #130 / #135): why it is late and how it recovers, typed on the Management report's
// row. One fixed reason list, so delays compare across days and lines.

// The sheet's MO Follow-up used Machine capacity most (33 of 47 notes to 09-12), so it is on the list (#130's six + it).
export const DELAY_REASONS = ["Machine capacity", "Machine breakdown", "Material", "Manpower", "Drawing", "Quality", "Plan change"] as const;
export type DelayReason = (typeof DELAY_REASONS)[number];

/** The longest recovery plan: one line on the report. */
export const RECOVERY_MAX = 140;

/** A reason as the list spells it ("machine capacity" typed on the sheet reads Machine capacity), or null off the list. */
export const delayReasonOf = (v: string): DelayReason | null => DELAY_REASONS.find((r) => r.toLowerCase() === v.trim().toLowerCase()) ?? null;
