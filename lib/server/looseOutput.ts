import "server-only";
import { lockOrders } from "@/lib/server/outputGuard";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { DELIVERED_STAGE, SHOTBLAST_STAGE, applicableItems, isPaintExempt, ospOf, type Item } from "@/lib/domain/constants";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { REASON_NOTES } from "@/lib/server/closeoutNotes";
import { isUntouched } from "@/lib/domain/closeoutMirror";
import { planLooseRows, type LooseBom, type LooseMember, type LoosePlan, type LooseRow } from "@/lib/domain/looseOutput";
import { ledgerItemWhere } from "./line";
import { fillOrderedMos } from "./groupRecord";
import { mirrorLedgerToCloseoutLog, syncMirroredCloseoutLog } from "./closeoutMirror";

// Loose output: Daily log rows of a transformer BOM with no MO (see
// lib/domain/looseOutput.ts). Only the rows recorded since the BOM's open
// orders came into the registry are offered — older ones were the work of
// orders long closed, and would inflate the new ones.

/** A BOM-level row, the way it is read: no MO at all, or an empty one. */
const looseWhere = (): Prisma.HandoverEntryWhereInput => ({ OR: [{ mo: null }, { mo: "" }], qty: { gt: 0 }, ...ledgerItemWhere("TR") });


/** The BOMs with open transformer orders that carry loose output recorded
 *  since those orders came in — what the tracker offers to spread. */
export async function getLooseOutput(): Promise<LooseBom[]> {
  const open = await prisma.masterOrder.groupBy({
    by: ["bom"],
    where: { line: "TR", status: "open", holdAt: null },
    _min: { createdAt: true },
  });
  if (open.length === 0) return [];
  const since = new Map(open.map((o) => [o.bom, dayOf(o._min.createdAt!)]));
  const rows = await prisma.handoverEntry.findMany({
    where: { ...looseWhere(), bom: { in: [...since.keys()] } },
    select: { bom: true, dept: true, item: true, qty: true, date: true },
  });
  const out = new Map<string, LooseBom>();
  for (const r of rows) {
    if (r.date < since.get(r.bom)!) continue;
    const b = out.get(r.bom) ?? { bom: r.bom, rows: 0, parts: [] };
    b.rows++;
    const part = b.parts.find((p) => p.dept === r.dept && p.item === r.item);
    if (part) part.qty += r.qty;
    else b.parts.push({ dept: r.dept, item: r.item, qty: r.qty });
    out.set(r.bom, b);
  }
  return [...out.values()].sort((a, b) => a.bom.localeCompare(b.bom));
}

/** The factory day a moment falls on, as the ledger's dates are kept. */
const dayOf = (d: Date) => parseISODate(factoryDayISO(d))!;

/** Spread a BOM's loose output onto its open MOs in the fill order, in one
 *  transaction under the BOM's lock (two clicks never split a row twice).
 *  `may(dept, item)` says which rows this person may edit — the others are
 *  left as they are. Returns what was done, row by row. */
export async function spreadLooseOutput(bom: string, by: string | null, may: (dept: string, item: string) => boolean): Promise<LoosePlan[]> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOOSE_LOCK}::int, hashtext(${bom})::int)`;
    const orders = await tx.masterOrder.findMany({ where: { bom, line: "TR", status: "open", holdAt: null } });
    if (orders.length === 0) return [];
    const since = dayOf(new Date(Math.min(...orders.map((o) => o.createdAt.getTime()))));
    const rows = await tx.handoverEntry.findMany({ where: { ...looseWhere(), bom, date: { gte: since } }, orderBy: [{ date: "asc" }, { id: "asc" }] });
    const mine = rows.filter((r) => may(r.dept, r.item));
    if (mine.length === 0) return [];

    // the orders the rows may land on, held before their totals are read: a
    // tracker cell typed on one of them meanwhile waits, and counts from what this leaves
    await lockOrders(tx, orders.map((o) => o.mo));
    const mos = await fillOrderedMos(tx, orders.map((o) => o.mo));
    const [sums, closeout] = await Promise.all([
      tx.handoverEntry.groupBy({ by: ["mo", "item", "dept"], where: { mo: { in: mos } }, _sum: { qty: true } }),
      tx.closeoutEntry.findMany({ where: { ledgerId: { in: mine.map((r) => r.id) } }, select: { ledgerId: true, closeoutMo: true, status: true, _count: { select: { notes: { where: REASON_NOTES } } } } }),
    ]);
    const sum = (mo: string, item: string, dept: string) => sums.find((s) => s.mo === mo && s.item === item && s.dept === dept)?._sum.qty ?? 0;
    const orderOf = new Map(orders.map((o) => [o.mo, o]));
    const members = new Map<string, LooseMember[]>();
    for (const item of new Set(mine.map((r) => r.item))) {
      members.set(item, mos.map((mo) => {
        const o = orderOf.get(mo)!;
        return {
          mo,
          state: {
            required: o.planQty,
            cut: sum(mo, item, "Cut"), weld: sum(mo, item, "Welding"), shp: sum(mo, item, SHOTBLAST_STAGE),
            paint: sum(mo, item, "Painting"), delivered: sum(mo, item, DELIVERED_STAGE),
            osp: ospOf(o, item as Item),
            eligible: applicableItems(o).includes(item as Item),
            paintExempt: isPaintExempt(item),
          },
        };
      }));
    }
    const mirrored = new Set(closeout.map((e) => e.ledgerId));
    const worked = new Set(closeout.filter((e) => !isUntouched({ closeoutMo: e.closeoutMo, status: e.status, notes: e._count.notes })).map((e) => e.ledgerId));
    const loose: LooseRow[] = mine.map((r) => ({
      id: r.id, dept: r.dept, item: r.item, qty: r.qty,
      closeoutWorked: worked.has(r.id),
    }));
    const plan = planLooseRows(loose, members);

    const byId = new Map(mine.map((r) => [r.id, r]));
    const stamp = (prev: string | null, what: string) => [prev?.trim(), `${what}${by ? ` by ${by}` : ""}`].filter(Boolean).join(" · ").slice(0, 1000);
    for (const p of plan) {
      if (p.kind === "skip") continue;
      const r = byId.get(p.id)!;
      if (p.kind === "whole") {
        await tx.handoverEntry.update({ where: { id: r.id }, data: { mo: p.mo, note: stamp(r.note, `put on ${p.mo} in the fill order (was on the BOM)`) } });
        continue;
      }
      // the row keeps the first MO's share — or, when some found no room, that rest on the BOM
      const [first, ...rest] = p.left === 0 ? p.parts : [null, ...p.parts];
      const keep = first ? first.qty : p.left;
      await tx.handoverEntry.update({
        where: { id: r.id },
        data: {
          ...(first ? { mo: first.mo } : {}), qty: keep,
          note: stamp(r.note, `spread over ${p.parts.map((x) => `${x.mo} ${x.qty}`).join(", ")} in the fill order (was ${r.qty} on the BOM)`),
        },
      });
      // its Close-out row (untouched — a worked one never splits) follows the new quantity
      await syncMirroredCloseoutLog(tx, r.id, { qty: keep, was: r.qty, item: r.item });
      for (const part of rest) {
        if (!part) continue;
        const made = await tx.handoverEntry.create({
          data: {
            date: r.date, shift: r.shift, dept: r.dept, bom: r.bom, bomRaw: r.bomRaw, mo: part.mo, item: r.item, qty: part.qty, planNo: r.planNo,
            machineId: r.machineId, source: r.source, createdBy: r.createdBy,
            note: stamp(null, `spread from Daily log row #${r.id} in the fill order`),
          },
        });
        // a share gets a close-out log row only when the row it came from had one —
        // an old row recorded before the log existed never grows one here
        if (mirrored.has(r.id)) await mirrorLedgerToCloseoutLog(tx, made, by);
      }
    }
    return plan;
  });
}

/** The advisory-lock namespace of a BOM's loose-output spread. */
const LOOSE_LOCK = 52617;
