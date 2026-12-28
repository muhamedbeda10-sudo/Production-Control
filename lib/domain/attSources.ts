// Where a department shift's attendance came from (#914): its live attendance row's recording and note (who counted
// it, a copy from another day) and its own figures: a department shift's attendance is the sum of its papers' rows (ADR 0120). Server `attSourcesOf` (lib/server/tracking.ts) reads them; Shifts shows them.

/** One row of a department shift's attendance: its paper (none: typed or the sheet's), note and own figures (each paper's
 *  rows add up to the department's, ADR 0120). */
export interface AttSource { recording: number | null; note: string; present: number | null; absent: number | null; overtime: number | null }
