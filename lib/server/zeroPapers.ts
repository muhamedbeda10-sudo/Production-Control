import "server-only";
import { prisma } from "@/lib/db";
import type { Cell } from "@/lib/tracking/engine";
import { COUNTED } from "@/lib/tracking/inputs";
import { APP_ROW0, type ShiftName } from "@/lib/tracking/intake";
import { serialOf } from "@/lib/tracking/days";
import { chipsAsExpected, noProductionRows, tickRefusal, zeroCells, zeroKeyOf, zeroSubject, type NoProductionRow, type NoProductionTick } from "@/lib/tracking/zeroPapers";
import { papersOfDay, reportFor, trackingInputs, warmTracking } from "@/lib/server/tracking";

// "No production" on Shifts (#269, FLOW-6): the engine's Zero Papers rows written and voided (lib/tracking/zeroPapers.ts
// holds the rules). Under the tracking lock, one Change history row per row written or voided; a row is never deleted.

/** The tracking inputs' write lock: the same key as lib/server/tracking.ts TRACK_LOCK (a paper's Confirm, typed
 *  attendance, a Log fix), so a tick waits behind them and they behind it (tests/zeroPapers.test.ts pins the two equal). */
export const TRACK_LOCK = 7381001;
const WRITE_TX = { timeout: 60_000, maxWait: 30_000 };
const VOID_REASON = "No production unticked on Shifts";

/** The day's departments for one shift with their paper and "no production" tick, from the engine's Paper gaps result
 *  (the day's whole-day run, the one the Shifts page and Read papers already made). `at` = the inputs it was read on.
 *  Null when no inputs are loaded or the day is not a day. */
export async function noProductionOf(dayISO: string, shift: ShiftName): Promise<{ at: number; rows: NoProductionRow[] } | null> {
  const rd = serialOf(dayISO);
  if (rd === null) return null;
  const rep = await reportFor(dayISO, "full");
  if (!rep) return null;
  // reportFor runs a day that holds production rows; a day with none takes the strip of Read papers (its rows are 0)
  const expected = rep.rd === rd ? rep.out.result.papers.expected : chipsAsExpected((await papersOfDay(dayISO)) ?? []);
  const zero = (await trackingInputs())?.zero ?? [];
  return { at: rep.importedAt.getTime(), rows: noProductionRows(expected, zero, rd, shift) };
}

export type NoProductionSave = { changed: boolean } | { error: string };

/** Ticks (writes the department's Zero Papers row) or unticks (voids it). A tick is checked against the day's papers
 *  (a department with production rows on the shift is refused) and taken only when the inputs did not move between
 *  that check and the lock (checked again once if they did). Already as asked: nothing written. The caller checks the
 *  person's right and the day + shift (noProductionIssue). */
export async function saveNoProduction(t: NoProductionTick, by: { id: number | null; name: string | null }): Promise<NoProductionSave> {
  const key = zeroKeyOf(zeroCells(t.date, t.shift, t.dept));
  for (let attempt = 0; attempt < 2; attempt++) {
    let at: number | null = null, dept = t.dept.trim();
    if (t.on) {
      const view = await noProductionOf(t.date, t.shift);
      if (!view) return { error: "The tracking data is not loaded yet — try again in a minute." };
      const row = view.rows.find((r) => r.dept.toLowerCase() === dept.toLowerCase());
      const refused = tickRefusal(row, t.shift);
      if (refused) return { error: refused };
      dept = row!.dept; // the list's own spelling
      at = view.at;
    }
    const res = await prisma.$transaction(async (tx): Promise<NoProductionSave | "moved"> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
      const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
      if (!meta) return { error: "The tracking data is not loaded yet — try again in a minute." };
      if (at !== null && meta.importedAt.getTime() !== at) return "moved";
      // the inputs' new stamp: past the one in force, so the screens reload them (as lib/server/tracking.ts stampOf)
      const now = new Date(Math.max(Date.now(), meta.importedAt.getTime() + 1));
      const live = (await tx.trackRow.findMany({ where: { ...COUNTED, tab: "zero", voidedAt: null }, select: { id: true, cells: true } }))
        .filter((r) => zeroKeyOf(r.cells as Cell[]) === key);
      const audit = { table: "TrackRow", actorId: by.id, actorName: by.name };
      if (t.on) {
        if (live.length) return { changed: false };
        // every origin: a new row's rowNo comes after every stored one
        const last = await tx.trackRow.aggregate({ where: { tab: "zero", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
        const cells = zeroCells(t.date, t.shift, dept);
        const row = await tx.trackRow.create({ data: { tab: "zero", rowNo: (last._max.rowNo ?? APP_ROW0 - 1) + 1, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "ticked on Shifts" } });
        await tx.auditLog.create({ data: { ...audit, rowId: String(row.id), action: "insert", subject: zeroSubject(cells), after: { cells } } });
        await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: 1 } } });
      } else {
        if (!live.length) return { changed: false };
        await tx.trackRow.updateMany({ where: { id: { in: live.map((r) => r.id) } }, data: { voidedAt: now, voidedBy: by.name, voidReason: VOID_REASON } });
        await tx.auditLog.createMany({ data: live.map((r) => ({
          ...audit, rowId: String(r.id), action: "update", subject: zeroSubject(r.cells as Cell[]), changed: ["voided"],
          before: { cells: r.cells as Cell[] }, after: { cells: r.cells as Cell[], voided: true, reason: VOID_REASON },
        })) });
        await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now } });
      }
      return { changed: true };
    }, WRITE_TX);
    if (res === "moved") continue;
    if ("changed" in res && res.changed && process.env.NEXT_RUNTIME) void warmTracking(); // the new inputs loaded at once
    return res;
  }
  return { error: "Papers were being recorded while you ticked: tick again." };
}
