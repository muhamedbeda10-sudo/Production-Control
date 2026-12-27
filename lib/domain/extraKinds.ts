/** What work on no plan was (ADR 0090): the list a paper's row, the Records page and the assistant pick from. */
export const EXTRA_KINDS = ["Recut", "Repair", "Repaint", "Rework", "Scrap", "Extra part", "Other"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];
