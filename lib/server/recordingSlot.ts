import "server-only";
import { parseISODate } from "@/lib/domain/dates";
import { recordingSlot, type RecordingSlot } from "@/lib/domain/recordingSlot";

// The day a production record made now counts on (lib/domain/recordingSlot.ts):
// the factory's today. Its shift is the person's pick (lib/server/stageSlot.ts).

export interface LedgerSlot extends RecordingSlot {
  /** The day as the Daily log stores it. */
  date: Date;
}

const withDate = (s: RecordingSlot): LedgerSlot => ({ ...s, date: parseISODate(s.dayISO)! });

/** The day of a record made now. */
export async function getRecordingSlot(now = new Date()): Promise<LedgerSlot> {
  return withDate(recordingSlot(now));
}
