// Where a department shift's attendance came from (#914): its live attendance row's recording and note (who counted
// it, a copy from another day) and its own figures: a department shift's attendance is the sum of its papers' rows (ADR 0120). Server `attSourcesOf` (lib/server/tracking.ts) reads them; Shifts shows them.

/** One row of a department shift's attendance: its paper (none: typed or the sheet's), note and own figures (each paper's
 *  rows add up to the department's, ADR 0120). */
export interface AttSource { recording: number | null; note: string; present: number | null; absent: number | null; overtime: number | null }

/** Each department's sources by its shift, as the engine names the department (Shifts' page builds it). */
export type DeptSources = Record<string, Partial<Record<string, AttSource[]>>>;

/** The recordings a department's attendance rows came from: its row is marked while one of them is open. */
export const recordingsOf = (byShift: Partial<Record<string, readonly AttSource[]>> | undefined) =>
  Object.values(byShift ?? {}).flatMap((xs) => (xs ?? []).flatMap((s) => (s.recording === null ? [] : [s.recording])));
