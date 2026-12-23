import "server-only";
import { prisma } from "@/lib/db";
import { COUNTED } from "@/lib/tracking/inputs";
import { delaysOf, type DelayRow } from "@/lib/tracking/delays";
import { factoryDayISO, isoOf, toISODate } from "@/lib/domain/dates";
import { reportFor } from "@/lib/server/tracking";

// The delays as a record (#1006): every kept delay note (the MO Follow-up rows, tab `mof`) with its MO as it stands on
// the newest recorded day's whole-day run, and the day the MO finished (the facts' first Completed day). Reads only;
// a note is written by saveDelayNote (lib/server/managementReport.ts), the one write.

export interface DelaysView {
  rows: DelayRow[];
  /** The newest recorded day: a new note is typed on it (a delayed MO of that day). */
  day: string | null;
}

/** Every delay row, newest note first. */
export async function delaysView(now = new Date()): Promise<DelaysView> {
  const [notes, rep, done] = await Promise.all([
    prisma.trackRow.findMany({ where: { tab: "mof", voidedAt: null, ...COUNTED }, select: { id: true, cells: true, recordedBy: true, recordedAt: true } }),
    reportFor(null, "full"),
    prisma.factStage.groupBy({ by: ["mo", "soi"], where: { status: "Completed" }, _min: { day: true } }),
  ]);
  const finished = new Map(done.flatMap((d) => (d._min.day ? [[`${d.mo || "No MO"} | ${d.soi || "-"}`, toISODate(d._min.day)] as const] : [])));
  // one day for the whole page: an order is as late as it was on the day its state is read on, as on Orders and Handover
  // (#1270; it counted to today, a day or more past the papers)
  const day = rep?.rd != null ? isoOf(rep.rd) : null;
  const rows = delaysOf(notes.map((n) => ({ id: n.id, cells: Array.isArray(n.cells) ? n.cells : [], by: n.recordedBy, at: n.recordedAt })),
    rep?.out.result?.orders ?? [], finished, day ?? factoryDayISO(now));
  return { rows, day };
}
