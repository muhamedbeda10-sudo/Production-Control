import "server-only";
import { prisma } from "@/lib/db";
import { FAST_FIELDS, fastSheet, type FastField, type FastRow, type TypedCell } from "@/lib/domain/fastAction";
import { isoOf, parseISODate, toISODate } from "@/lib/domain/dates";
import { formatDate } from "@/lib/domain/format";
import type { FastCellsIn } from "@/lib/schemas/fastAction";
import { UserError } from "./errors";
import { shiftFacts } from "./facts";
import { extraWorkOf, logView, recordedDays, reportFor } from "./tracking";

// The daily Fast Action Meeting sheet (#1443): the one read and the one write, for the report, its Excel, the API's card
// and the assistant. What the app fills in is worked out when it is read; only what a person typed is kept.

const LINE = { TX: "TR", LV: "LV", MB: "MB" } as Record<string, string>;
/** A CT meter box, off the plan's product ("CT MB …"). */
const isCt = (product: unknown) => /^CT\s*MB\b/i.test(String(product ?? "").trim());

/** The sheet of a recorded day; null when nothing is recorded on it. */
export async function fastActionSheet(day: string): Promise<FastRow[] | null> {
  const at = parseISODate(day);
  if (!at || !(await recordedDays())?.some((d) => isoOf(d) === day)) return null;
  const [log, extra, facts, rep, cells] = await Promise.all([
    logView(day, day), extraWorkOf(day, day), shiftFacts(day, ""), reportFor(day, "full"),
    prisma.fastActionCell.findMany({ where: { day: { lte: at } }, select: { day: true, row: true, field: true, value: true } }),
  ]);
  if (!log || !facts) throw new Error(`The Fast Action Meeting sheet of ${day}: its recorded rows or figures could not be read.`);
  const typed: TypedCell[] = cells.map((c) => ({ ...c, day: toISODate(c.day) }));
  return fastSheet(day, {
    entries: log.entries.filter((e) => !e.voided), extra,
    depts: facts.depts.map((d) => ({ line: LINE[d.group] ?? d.group, dept: d.dept, label: d.label, units: d.units, pieces: d.pieces, target: d.target, achieved: d.achieved })),
    ct: new Set((rep?.out.result?.plans.MB ?? []).filter((o) => isCt(o.product)).map((o) => String(o.fg ?? ""))),
  }, typed);
}

export interface FastChange { row: string; field: FastField; label: string; before: string; after: string }
/** What saving the cells does: each one that moves, before and after. Refuses a day with no sheet and a cell that was
 *  changed by somebody else since it was read. */
export async function reviewFastAction(input: FastCellsIn): Promise<FastChange[]> {
  return changesOf(await sheetOf(input.day), input);
}
async function sheetOf(day: string): Promise<FastRow[]> {
  const sheet = await fastActionSheet(day);
  if (!sheet) throw new UserError(`No production is recorded on ${formatDate(day)}.`);
  return sheet;
}
function changesOf(sheet: readonly FastRow[], input: FastCellsIn): FastChange[] {
  return input.cells.flatMap((c) => {
    const row = sheet.find((r) => r.id === c.row)!, before = row.cells[c.field], after = c.value ?? row.own[c.field];
    if (c.was !== undefined && c.was !== before && after !== before) throw new UserError(`${row.work}, ${FAST_FIELDS[c.field]} is now "${before}": it was changed meanwhile. Open it again.`, "stale");
    return before === after ? [] : [{ row: c.row, field: c.field, label: `${row.work} · ${row.name} · ${FAST_FIELDS[c.field]}`, before, after }];
  });
}

/** Keeps the cells typed, one save at a time. A cell that says what the app (or an earlier day's remark) says anyway is not
 *  kept, so it goes on following it: typing that again, or null, is the way back. */
export async function saveFastAction(input: FastCellsIn, by: string | null): Promise<number> {
  const day = parseISODate(input.day)!;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fast-action'))`;
    const sheet = await sheetOf(input.day), changes = changesOf(sheet, input);
    for (const c of changes) {
      const key = { day, row: c.row, field: c.field };
      if (sheet.find((r) => r.id === c.row)!.own[c.field] === c.after) await tx.fastActionCell.deleteMany({ where: key });
      else await tx.fastActionCell.upsert({ where: { day_row_field: key }, create: { ...key, value: c.after, updatedBy: by }, update: { value: c.after, updatedBy: by } });
    }
    return changes.length;
  }, { timeout: 30_000, maxWait: 15_000 });
}
