import "server-only";
import { APP_ROW0 } from "@/lib/tracking/intake";
import type { DelayReason } from "@/lib/domain/delayNotes";
import type { Cell } from "@/lib/tracking/engine";
import { COUNTED } from "@/lib/tracking/inputs";
import { delayNoteCells, delayNoteSubject, saidAlready, type DelayNote } from "@/lib/tracking/delayNotes";
import { isoOf } from "@/lib/domain/dates";
import { screenLineOf } from "@/lib/domain/lines";
import { inputsChanged, reportFor, trackingWrite } from "@/lib/server/tracking";
import { audited } from "@/lib/server/audited";

// A delayed MO's note (spec #511; typed on the Dashboard report's orders table since ADR 0107), written as the engine's
// MO Follow-up row under the tracking lock (lib/tracking/delayNotes.ts). A note is a new row each time: never changed,
// never deleted.

export type DelayNoteSave = { saved: true } | { error: string };

/** Keeps a delayed MO's note (its fields checked by delayNoteSchema). The caller checks the person's right. */
export async function saveDelayNote(n: DelayNote, by: { id: number | null; name: string | null }): Promise<DelayNoteSave> {
  const res = await saveNotes(n.day, [n], by);
  return "error" in res ? res : { saved: true };
}

/** One reason for several delayed MOs, a note each, all of them or none (ADR 0134). An MO whose newest note of the day says
 *  it already is passed over; what an older note says of the recovery plan and the expected date stands. */
export async function saveDelayReasons({ day, moKeys, reason, action }: { day: string; moKeys: readonly string[]; reason: DelayReason; action?: string }, by: { id: number | null; name: string | null }): Promise<{ saved: number } | { error: string }> {
  return saveNotes(day, [...new Set(moKeys)].map((moKey) => ({ day, moKey, reason, ...(action?.trim() ? { action } : {}) })), by, true);
}

/** Notes of one day, in one write: each checked against that day's run (the MO is Delayed on it) and written only when the
 *  inputs did not move between that check and the lock (checked again once if they did). */
async function saveNotes(day: string, notes: readonly DelayNote[], by: { id: number | null; name: string | null }, once = false): Promise<{ saved: number } | { error: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const rep = await reportFor(day, "full");
    if (!rep?.out.result) return { error: "The tracking data is not loaded yet — try again in a minute." };
    if (rep.rd === null || isoOf(rep.rd) !== day) return { error: "That day has no recorded production: pick a recorded day." };
    // an MO planned twice is late when one of its records is
    const orders = new Map<string, (typeof rep.out.result.orders)[number]>();
    for (const o of rep.out.result.orders) if (!orders.has(o.moKey) || (o.status === "Delayed" && orders.get(o.moKey)!.status !== "Delayed")) orders.set(o.moKey, o);
    for (const n of notes) {
      const o = orders.get(n.moKey), which = notes.length > 1 ? `Nothing was saved: ${n.moKey.split(" | ")[0]}` : "";
      if (!o) return { error: which ? `${which} is not in the plans any more. Refresh the page.` : "This MO is not in the plans any more: refresh the page." };
      if (o.status !== "Delayed") return { error: which ? `${which} is ${o.status || "not planned"} on that day, not late. Refresh the page.` : `Only a delayed MO takes a delay note: this one is ${o.status || "not planned"} on that day.` };
    }
    const at = rep.importedAt.getTime();
    const res = await trackingWrite(async (tx, { prev, now }): Promise<{ saved: number } | { error: string } | "moved"> => {
      if (prev === null) return { error: "The tracking data is not loaded yet — try again in a minute." };
      if (prev !== at) return "moved";
      const kept = once ? await tx.trackRow.findMany({ where: { tab: "mof", voidedAt: null, ...COUNTED }, orderBy: [{ rowNo: "asc" }, { id: "asc" }], select: { cells: true } }) : [];
      const said = notes[0].action ? new Set<string>() : saidAlready(kept.map((r) => (Array.isArray(r.cells) ? r.cells as Cell[] : [])), day, notes[0].reason);
      const news = notes.filter((n) => !said.has(n.moKey));
      if (!news.length) return { saved: 0 };
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "mof", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      let rowNo = last._max.rowNo ?? APP_ROW0 - 1;
      for (const n of news) {
        const cells = delayNoteCells(n);
        const row = await tx.trackRow.create({ data: { tab: "mof", rowNo: ++rowNo, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: once ? "picked on Orders" : "typed on the Management report" } });
        await audited(tx, { entity: "TrackRow", id: row.id, action: "insert", subject: delayNoteSubject(cells), after: { cells }, line: screenLineOf(orders.get(n.moKey)!.lineLabel) }, by);
      }
      await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: news.length } } });
      return { saved: news.length };
    });
    if (res === "moved") continue;
    if ("saved" in res && res.saved) inputsChanged();
    return res;
  }
  return { error: "Papers were being recorded while you saved: save again." };
}
