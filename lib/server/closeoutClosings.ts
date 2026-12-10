import "server-only";
import { prisma } from "@/lib/db";
import { closedTotals, closeoutKey, withKeptClosings } from "@/lib/domain/trackerCloseout";
import type { ProductLine } from "@/lib/domain/lines";

// The Plan Tracker's Closed columns — the transformers', the panels' and the
// weekly plan's — read them here, for their orders only: each order's baseline
// (its Delivered when the column was opened, ClosedBaseline) plus the Close-out
// log rows that name it (orderMo / orderItem) and are ticked Done since
// (lib/domain/trackerCloseout.ts closedTotals). The old Daily log closings a row
// was born from are not read since 10-12 (LOG-2): such a row counts once it names
// its order.

const DONE_ROW_SELECT = { id: true, ledgerId: true, splitFromId: true, orderMo: true, orderItem: true, qty: true, status: true, doneAt: true, createdAt: true, source: true } as const;

/** The Closed column's starting point: when it was taken (null on a database
 *  that never took one — every Done row counts) and these orders' baselines. */
async function closedBaselineOf(mos: readonly string[]) {
  const [run, baseline] = await Promise.all([
    prisma.closedBaselineRun.findUnique({ where: { id: 1 }, select: { takenAt: true } }),
    prisma.closedBaseline.findMany({ where: { mo: { in: [...mos] } }, select: { mo: true, item: true, qty: true } }),
  ]);
  return { since: run?.takenAt ?? null, baseline };
}

/** The line's Close-out rows that can add to the Closed column — ticked Done
 *  (or, with no Done time, made) at or after `since` — each counted against
 *  the order and item it names (withKeptClosings). Only these few rows are
 *  read, never the whole log. */
async function closingsSince(since: Date | null, line: ProductLine) {
  const from = since ?? new Date(0);
  const rows = await prisma.closeoutEntry.findMany({
    where: { line, OR: [{ doneAt: { gte: from } }, { doneAt: null, createdAt: { gte: from } }] },
    select: DONE_ROW_SELECT,
  });
  // a row born from an old Daily log closing is counted only by the order it names, like any other
  return withKeptClosings(rows.map((r) => ({ ...r, ledgerId: null })));
}

/** These orders' Closed figures, as a lookup: an MO and item code → qty — the
 *  baseline plus the closings ticked Done since it was taken. */
export async function closedOf(mos: readonly string[], line: ProductLine): Promise<(mo: string, item: string) => number> {
  const raw = await closedRawOf(mos, line);
  // a correction typed on the Plan Tracker can outlast the rows it corrected (one reopened since): never below nothing
  return (mo, item) => Math.max(0, raw(mo, item));
}

/** The same figures before they are held at nothing: what the rows really add
 *  up to — below zero when a correction typed on the Plan Tracker outlasted
 *  the rows it corrected. What a newly typed total is planned against
 *  (lib/server/odooClosed.ts), so the figure it leaves is the one typed. */
export async function closedRawOf(mos: readonly string[], line: ProductLine): Promise<(mo: string, item: string) => number> {
  if (!mos.length) return () => 0;
  const { since, baseline } = await closedBaselineOf(mos);
  const { entries, ledgers } = await closingsSince(since, line);
  const closed = closedTotals(entries, ledgers, since, baseline);
  return (mo, item) => closed.get(closeoutKey(mo))?.get(closeoutKey(item)) ?? 0;
}

/** The closing (ledgerId) each row counts against: its own, or — for a row
 *  split off another (an MO closed short; a row spread over
 *  several MOs, one row per MO) — the root row's, found up the splitFromId
 *  chain: among these rows first, then in the database, six levels at most.
 *  So a split row finds its material and is counted by the tracker exactly
 *  as the row it came from. */
export async function withRootLedgers<T extends { id: number; ledgerId: number | null; splitFromId: number | null }>(rows: readonly T[]): Promise<T[]> {
  type Link = { ledgerId: number | null; splitFromId: number | null };
  const known = new Map<number, Link>(rows.map((r) => [r.id, { ledgerId: r.ledgerId, splitFromId: r.splitFromId }]));
  const rootLedger = async (start: Link): Promise<number | null> => {
    let cur: Link = start;
    for (let depth = 0; depth < 6; depth++) {
      if (cur.ledgerId !== null || cur.splitFromId === null) return cur.ledgerId;
      let parent: Link | undefined = known.get(cur.splitFromId);
      if (!parent) {
        const found: Link | null = await prisma.closeoutEntry.findUnique({ where: { id: cur.splitFromId }, select: { ledgerId: true, splitFromId: true } });
        parent = found ?? { ledgerId: null, splitFromId: null };
        known.set(cur.splitFromId, parent);
      }
      cur = parent;
    }
    return null;
  };
  const out: T[] = [];
  for (const r of rows) out.push(r.ledgerId === null && r.splitFromId !== null ? { ...r, ledgerId: await rootLedger(r) } : r);
  return out;
}
