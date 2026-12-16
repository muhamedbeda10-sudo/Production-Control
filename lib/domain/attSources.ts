// Where a department shift's attendance came from (#914): its live attendance row's recording and note (who counted
// it, a copy from another day). Server `attSourcesOf` (lib/server/tracking.ts) reads them; Shifts shows them.

export interface AttSource { recording: number | null; note: string }

/** Each department's sources by its shift, as the engine names the department (Shifts' page builds it). */
export type DeptSources = Record<string, Partial<Record<string, AttSource[]>>>;

/** The recordings a department's attendance rows came from: its row is marked while one of them is open. */
export const recordingsOf = (byShift: Partial<Record<string, readonly AttSource[]>> | undefined) =>
  Object.values(byShift ?? {}).flatMap((xs) => (xs ?? []).flatMap((s) => (s.recording === null ? [] : [s.recording])));
