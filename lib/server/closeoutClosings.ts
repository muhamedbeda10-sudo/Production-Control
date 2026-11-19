import "server-only";
import { prisma } from "@/lib/db";
import { closeoutClosedByLedger, closeoutKey, withKeptClosings } from "@/lib/domain/trackerCloseout";
import { PAINT_EXEMPT, SHOTBLAST_STAGE } from "@/lib/domain/constants";
import type { ProductLine } from "@/lib/domain/lines";

// The Close-out log's closings of given orders, counted exactly: the rows born
// from their own daily-log closings (lib/domain/trackerCloseout.ts
// closeoutClosedByLedger). The Plan Tracker's Close-out columns — the transformers',
// the panels' and the weekly plan's — read them here, for their orders only,
// instead of the whole log.

export const CLOSEOUT_ENTRY_SELECT = { id: true, date: true, line: true, ledgerId: true, soi: true, fgCode: true, product: true, qty: true, status: true } as const;

/** CLOSEOUT_ENTRY_SELECT with the order a kept row still counts for (lib/domain/trackerCloseout.ts withKeptClosings). */
export const KEPT_SELECT = { ...CLOSEOUT_ENTRY_SELECT, orderMo: true, orderItem: true } as const;

/** The log rows born from these orders' daily-log rows, with those daily-log
 *  rows — only the closing stages', the ones a log row is ever born from
 *  (lib/domain/closeoutMirror.ts mirrorSource: a painting, or the core's shot blast). */
export async function closeoutRowsOfOrders(mos: readonly string[], line: ProductLine) {
  if (!mos.length) return { entries: [], ledgers: [] };
  const ledgers = await prisma.handoverEntry.findMany({
    where: { mo: { in: [...mos] }, OR: [{ dept: "Painting" }, { dept: SHOTBLAST_STAGE, item: { in: [...PAINT_EXEMPT] } }] },
    select: { id: true, mo: true, bom: true, item: true },
  });
  const parents = ledgers.length
    ? await prisma.closeoutEntry.findMany({ where: { line, ledgerId: { in: ledgers.map((l) => l.id) } }, select: CLOSEOUT_ENTRY_SELECT })
    : [];
  // the Done rows kept after their closing was deleted still count for the order it was on
  const kept = withKeptClosings(await prisma.closeoutEntry.findMany({ where: { line, ledgerId: null, orderMo: { in: [...mos] } }, select: KEPT_SELECT }));
  const roots = [...parents, ...kept.entries.filter((e) => e.ledgerId !== null && e.ledgerId < 0)];
  const entries = [...roots, ...(await splitChildrenOf(roots, line))];
  return { entries, ledgers: [...ledgers, ...kept.ledgers] };
}

/** These orders' exact closings, as a lookup: an MO and item code → qty. */
export async function closeoutClosedOf(mos: readonly string[], line: ProductLine): Promise<(mo: string, item: string) => number> {
  const { entries, ledgers } = await closeoutRowsOfOrders(mos, line);
  const closed = closeoutClosedByLedger(entries, ledgers);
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

/** The rows split off these (an MO closed with less than a
 *  row's quantity: the rest went on a new row), and off those in turn — each
 *  carrying its root's closing (ledgerId), so it counts against the same
 *  closing as the row it came from. */
export async function splitChildrenOf<T extends { id: number; ledgerId: number | null }>(parents: readonly T[], line: string): Promise<(Omit<T, "id" | "ledgerId"> & { id: number; ledgerId: number | null })[]> {
  const out: (Omit<T, "id" | "ledgerId"> & { id: number; ledgerId: number | null })[] = [];
  let ledgerOf = new Map(parents.map((p) => [p.id, p.ledgerId]));
  for (let depth = 0; depth < 6 && ledgerOf.size > 0; depth++) {
    const children = await prisma.closeoutEntry.findMany({ where: { line, splitFromId: { in: [...ledgerOf.keys()] } }, select: { ...CLOSEOUT_ENTRY_SELECT, splitFromId: true } });
    if (children.length === 0) break;
    const next = new Map<number, number | null>();
    for (const { splitFromId, ...c } of children) {
      const ledgerId = ledgerOf.get(splitFromId!) ?? null;
      out.push({ ...c, ledgerId } as unknown as Omit<T, "id" | "ledgerId"> & { id: number; ledgerId: number | null });
      next.set(c.id, ledgerId);
    }
    ledgerOf = next;
  }
  return out;
}
