import "server-only";
import type { Cell } from "@/lib/tracking/engine";
import { COUNTED } from "@/lib/tracking/inputs";
import { APP_ROW0, type ShiftName } from "@/lib/tracking/intake";
import { serialOf } from "@/lib/domain/dates";
import { auditLineOf } from "@/lib/tracking/recordingLog";
import { chipsAsExpected, markLineOf, noProductionRows, tickRefusal, zeroCells, zeroKeyOf, zeroSubject, type NoProductionRow, type NoProductionTick } from "@/lib/tracking/zeroPapers";
import { inputsChanged, papersOfDay, reportFor, trackingInputs, trackingWrite } from "@/lib/server/tracking";
import { audited } from "@/lib/server/audited";
import { canTypeAtt } from "@/lib/server/attTyping";
import { UserError } from "@/lib/server/errors";
import { factoryNow } from "@/lib/tracking/intake";
import { noProductionIssue } from "@/lib/tracking/zeroPapers";
import type { User } from "@prisma/client";

// "No production" on Shifts (#269, FLOW-6): the engine's Zero Papers rows written and voided (lib/tracking/zeroPapers.ts
// holds the rules). Under the tracking lock, one Change history row per row written or voided; a row is never deleted.

const VOID_REASON = "No production unticked on Shifts";

/** Refused (throws) when the shift cannot be ticked now or the person does not type that department's attendance: the
 *  Shifts page's and the API card's one check (#633). */
export function assertMayTickNoProduction(user: User, t: Pick<NoProductionTick, "date" | "shift" | "dept">, now: Date): void {
  const issue = noProductionIssue(t, factoryNow(now));
  if (issue) throw new UserError(issue);
  if (!canTypeAtt(user, t.dept)) throw new UserError(`You do not record ${t.dept} — ask the admin.`, "forbidden");
}

/** The day's departments for one shift with their paper and "no production" tick, from the engine's Paper gaps result
 *  (the day's whole-day run, the one the Shifts page and Record papers already made). `at` = the inputs it was read on.
 *  Null when no inputs are loaded or the day is not a day. */
export async function noProductionOf(dayISO: string, shift: ShiftName): Promise<{ at: number; rows: NoProductionRow[] } | null> {
  const rd = serialOf(dayISO);
  if (rd === null) return null;
  const rep = await reportFor(dayISO, "full");
  if (!rep) return null;
  // reportFor runs a day that holds production rows; a day with none takes the strip of Record papers (its rows are 0)
  const expected = rep.rd === rd ? rep.out.result.papers.expected : chipsAsExpected((await papersOfDay(dayISO)) ?? []);
  const zero = (await trackingInputs())?.zero ?? [];
  return { at: rep.importedAt.getTime(), rows: noProductionRows(expected, zero, rd, shift) };
}

export type NoProductionSave = { changed: boolean } | { error: string };

/** Ticks (writes the department's Zero Papers row, or its one line's) or unticks (voids it). A tick is checked against the day's papers
 *  (a department with production rows on the shift is refused) and taken only when the inputs did not move between
 *  that check and the lock (checked again once if they did). Already as asked: nothing written. The caller checks the
 *  person's right and the day + shift (noProductionIssue). */
export async function saveNoProduction(t: NoProductionTick, by: { id: number | null; name: string | null }): Promise<NoProductionSave> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let at: number | null = null, dept = t.dept.trim(), listed = [""], line = t.line;
    if (t.on || t.line) {
      const view = await noProductionOf(t.date, t.shift);
      if (!view) return { error: "The tracking data is not loaded yet — try again in a minute." };
      const row = view.rows.find((r) => r.dept.toLowerCase() === dept.toLowerCase());
      line = markLineOf(row, t.line);
      if (t.on) {
        const refused = tickRefusal(row, t.shift, line);
        if (refused) return { error: refused };
        dept = row!.dept; // the list's own spelling
        listed = line ? row!.byLine.find((x) => x.line === line)!.listed : [""];
        at = view.at;
      }
    }
    const key = zeroKeyOf(zeroCells(t.date, t.shift, dept, line)), whole = zeroKeyOf(zeroCells(t.date, t.shift, dept));
    const res = await trackingWrite(async (tx, { prev, now }): Promise<NoProductionSave | "moved"> => {
      if (prev === null) return { error: "The tracking data is not loaded yet — try again in a minute." };
      if (at !== null && prev !== at) return "moved";
      const marks = (await tx.trackRow.findMany({ where: { ...COUNTED, tab: "zero", voidedAt: null }, select: { id: true, cells: true } }))
        .map((r) => ({ ...r, key: zeroKeyOf(r.cells as Cell[]) })), live = marks.filter((r) => r.key === key);
      if (t.on) {
        // a line of a department marked whole is marked already
        if (marks.some((r) => r.key === key || r.key === whole)) return { changed: false };
        // every origin: a new row's rowNo comes after every stored one
        const last = await tx.trackRow.aggregate({ where: { tab: "zero", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
        for (const [i, name] of listed.entries()) {
          const cells = zeroCells(t.date, t.shift, dept, name);
          const row = await tx.trackRow.create({ data: { tab: "zero", rowNo: (last._max.rowNo ?? APP_ROW0 - 1) + 1 + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "ticked on Shifts" } });
          await audited(tx, { entity: "TrackRow", id: row.id, action: "insert", subject: zeroSubject(cells), after: { cells }, line: auditLineOf("zero", cells) }, by);
        }
        await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: listed.length } } });
      } else {
        if (!live.length) return { changed: false };
        await tx.trackRow.updateMany({ where: { id: { in: live.map((r) => r.id) } }, data: { voidedAt: now, voidedBy: by.name, voidReason: VOID_REASON } });
        await audited(tx, live.map((r) => ({
          entity: "TrackRow", id: r.id, action: "update", subject: zeroSubject(r.cells as Cell[]), changed: ["voided"],
          before: { cells: r.cells as Cell[] }, after: { cells: r.cells as Cell[], voided: true }, reason: VOID_REASON, line: auditLineOf("zero", r.cells as Cell[]),
        })), by);
        await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now } });
      }
      return { changed: true };
    });
    if (res === "moved") continue;
    if ("changed" in res && res.changed) inputsChanged();
    return res;
  }
  return { error: "Papers were being recorded while you ticked: tick again." };
}
