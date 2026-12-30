// A panel's bending beside its cutting (R040, ADR 0151, which ends ADR 0104). The floor seldom wrote the USS panels' bending,
// so the reports read it off their cutting; since the day below it is counted by its own papers alone, as PSS always was,
// and the days before it keep the figures already sent. Pure.

/** The first day (YYYY-MM-DD) a panel's bending is counted by its own papers alone. */
export const LV_BENDS_ALONE_FROM = "2026-12-29";

/** Whether the reports read the USS panels' bending off their cutting on a day. */
export const lvBendingIsCutting = (day: string): boolean => day < LV_BENDS_ALONE_FROM;
