import "server-only";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { delayNoteCells, delayNoteSubject, type DelayNote } from "@/lib/tracking/delayNotes";
import { isoOf } from "@/lib/domain/dates";
import { screenLineOf } from "@/lib/domain/lines";
import { inputsChanged, reportFor, trackingWrite } from "@/lib/server/tracking";
import { audited } from "@/lib/server/audited";

// A delayed MO's note (spec #511; typed on the Dashboard report's orders table since ADR 0107), written as the engine's
// MO Follow-up row under the tracking lock (lib/tracking/delayNotes.ts). A note is a new row each time: never changed,
// never deleted.

export type DelayNoteSave = { saved: true } | { error: string };

/** Keeps a delayed MO's note (its fields checked by delayNoteSchema): checked against the report day's run (the MO is Delayed that day) and written only when
 *  the inputs did not move between that check and the lock (checked again once if they did). The caller checks the
 *  person's right. */
export async function saveDelayNote(n: DelayNote, by: { id: number | null; name: string | null }): Promise<DelayNoteSave> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const rep = await reportFor(n.day, "full");
    if (!rep?.out.result) return { error: "The tracking data is not loaded yet — try again in a minute." };
    if (rep.rd === null || isoOf(rep.rd) !== n.day) return { error: "That day has no recorded production: pick a recorded day." };
    const o = rep.out.result.orders.find((x) => x.moKey === n.moKey);
    if (!o) return { error: "This MO is not in the plans any more: refresh the page." };
    if (o.status !== "Delayed") return { error: `Only a delayed MO takes a delay note: this one is ${o.status || "not planned"} on that day.` };
    const at = rep.importedAt.getTime();
    const res = await trackingWrite(async (tx, { prev, now }): Promise<DelayNoteSave | "moved"> => {
      if (prev === null) return { error: "The tracking data is not loaded yet — try again in a minute." };
      if (prev !== at) return "moved";
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "mof", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      const cells = delayNoteCells(n);
      const row = await tx.trackRow.create({ data: { tab: "mof", rowNo: (last._max.rowNo ?? APP_ROW0 - 1) + 1, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "typed on the Management report" } });
      await audited(tx, { entity: "TrackRow", id: row.id, action: "insert", subject: delayNoteSubject(cells), after: { cells }, line: screenLineOf(o.lineLabel) }, by);
      await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: 1 } } });
      return { saved: true };
    });
    if (res === "moved") continue;
    if ("saved" in res) inputsChanged();
    return res;
  }
  return { error: "Papers were being recorded while you saved: save again." };
}
