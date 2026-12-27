import type { DayMachine } from "@/lib/tracking/dayMachines";

/** Where All rows shows what a machine, or a station, wrote. */
export const machineRowsAt = (m: Pick<DayMachine, "station" | "machine">): Record<string, string> => (m.station ? { output: "", q: "", stage: m.station.stage, lineOf: m.station.line } : { q: m.machine });
