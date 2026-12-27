import "server-only";
import { prisma } from "@/lib/db";
import { COUNTED } from "@/lib/tracking/inputs";
import { orderPartsOf, type TrackOutput } from "@/lib/tracking/engine";
import { delaysOf, type DelayRow } from "@/lib/tracking/delays";
import { factoryDayISO, isoOf, parseISODate, toISODate } from "@/lib/domain/dates";
import { reportFor } from "@/lib/server/tracking";

// The delays as a record (#1006): every kept delay note (the MO Follow-up rows, tab `mof`) with its MO as it stands on
// the newest recorded day's whole-day run, and the day the MO finished (the facts' first Completed day). Reads only;
// a note is written by saveDelayNote (lib/server/managementReport.ts), the one write.

export interface DelaysView {
  rows: DelayRow[];
  /** The newest recorded day: a new note is typed on it (a delayed MO of that day). */
  day: string | null;
}

/** The first recorded day each order was Completed (the engine's word), or had every unit made, off the stored days; up to
 *  a day when one is given. */
export async function firstDays(of: "completed" | "made", to?: string): Promise<{ mo: string; soi: string; day: string }[]> {
  const is = of === "completed" ? { status: "Completed" } : { planned: { gt: 0 }, orderDone: { gte: prisma.factStage.fields.planned } };
  const done = await prisma.factStage.groupBy({ by: ["mo", "soi"], where: { ...is, ...(to ? { day: { lte: parseISODate(to)! } } : {}) }, _min: { day: true } });
  return done.flatMap((d) => (d._min.day ? [{ mo: d.mo, soi: d.soi, day: toISODate(d._min.day) }] : []));
}

/** The BoM each order is made by, by its "MO | SOI" key, off the run's own Parts window. */
function bomsOf(out: TrackOutput): Map<string, string> {
  const byKey = new Map(orderPartsOf(out).map((b) => [b.key, b.bom]));
  return new Map((out.result?.orders ?? []).flatMap((o) => { const bom = byKey.get(String(o.key)); return bom ? [[o.moKey, bom] as const] : []; }));
}

/** Every delay row, newest note first. */
export async function delaysView(now = new Date()): Promise<DelaysView> {
  const [notes, rep, done] = await Promise.all([
    prisma.trackRow.findMany({ where: { tab: "mof", voidedAt: null, ...COUNTED }, select: { id: true, cells: true, recordedBy: true, recordedAt: true } }),
    reportFor(null, "full"),
    firstDays("completed"),
  ]);
  const finished = new Map(done.map((d) => [`${d.mo || "No MO"} | ${d.soi || "-"}`, d.day] as const));
  // one day for the whole page: an order is as late as it was on the day its state is read on, as on Orders and Handover
  // (#1270; it counted to today, a day or more past the papers)
  const day = rep?.rd != null ? isoOf(rep.rd) : null;
  const rows = delaysOf(notes.map((n) => ({ id: n.id, cells: Array.isArray(n.cells) ? n.cells : [], by: n.recordedBy, at: n.recordedAt })),
    rep?.out.result?.orders ?? [], finished, day ?? factoryDayISO(now), rep ? bomsOf(rep.out) : undefined);
  return { rows, day };
}
