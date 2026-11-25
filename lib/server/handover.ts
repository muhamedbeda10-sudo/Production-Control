import "server-only";
import { prisma } from "@/lib/db";
import { getActiveLine, ledgerItemWhere } from "./line";
import { withRootLedgers } from "./closeoutClosings";
import { STATUS_TONE_WORDS, closeoutRowBomLabel, isDoneStatus } from "@/lib/domain/closeout";
import { resolveRowBoms } from "./closeout";
import { factoryDayISO, toISODate } from "@/lib/domain/dates";
import { ODOO_TRACKER_SOURCE } from "@/lib/domain/odooClosed";
import type { OdooClosing } from "@/lib/domain/dailyLogView";

export async function getRecentHandover(limit = 60, planNo?: number) {
  // the line on screen's rows only — a panel's log and a tank's never mix
  const line = await getActiveLine();
  return prisma.handoverEntry.findMany({
    where: { ...ledgerItemWhere(line), ...(planNo ? { planNo } : {}) },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: limit,
  });
}

/**
 * The line's most recent closings on the ERP (Odoo), for the Daily log: every
 * row ticked Done — on the Closing page, or typed on the Plan Tracker's Edit
 * order. A Done row has left the Closing page; this is where it is read.
 * Each is listed under the order and component it closes: its closing's (a
 * split row reads its root's), or the order kept on the row. A row no order
 * can be named for (an old typed or imported one, a skid base's own) is listed
 * by its product and the BOM its FG code or SOI gives.
 */
export async function getRecentOdooClosings(limit = 60): Promise<OdooClosing[]> {
  const line = await getActiveLine();
  const rows = await prisma.closeoutEntry.findMany({
    where: { line, OR: STATUS_TONE_WORDS.ok.map((w) => ({ status: { equals: w, mode: "insensitive" as const } })) },
    orderBy: [{ doneAt: { sort: "desc", nulls: "last" } }, { date: "desc" }, { id: "desc" }],
    take: limit,
    select: { id: true, ledgerId: true, splitFromId: true, orderMo: true, orderItem: true, qty: true, status: true, date: true, doneAt: true, source: true, recordedBy: true, fgCode: true, soi: true, product: true },
  });
  const done = await withRootLedgers(rows.filter((r) => isDoneStatus(r.status) && r.qty !== 0));
  const ledgerIds = [...new Set(done.map((r) => r.ledgerId).filter((id): id is number => id !== null))];
  const keptMos = [...new Set(done.filter((r) => r.ledgerId === null).map((r) => (r.orderMo ?? "").trim()).filter(Boolean))];
  const [ledgers, orders, boms] = await Promise.all([
    ledgerIds.length ? prisma.handoverEntry.findMany({ where: { id: { in: ledgerIds } }, select: { id: true, mo: true, bom: true, item: true } }) : [],
    keptMos.length ? prisma.masterOrder.findMany({ where: { mo: { in: keptMos } }, select: { mo: true, bom: true } }) : [],
    resolveRowBoms(done),
  ]);
  const ledgerOf = new Map(ledgers.map((l) => [l.id, l]));
  const bomOf = new Map(orders.map((o) => [o.mo, o.bom]));
  return done.map((r, i): OdooClosing => {
    const ledger = r.ledgerId !== null ? ledgerOf.get(r.ledgerId) : undefined;
    const mo = ledger ? ledger.mo : (r.orderMo ?? "").trim() || null;
    return {
      id: r.id,
      day: r.doneAt ? factoryDayISO(r.doneAt) : toISODate(r.date),
      bom: ledger?.bom || (mo ? bomOf.get(mo) : undefined) || closeoutRowBomLabel(boms[i]),
      mo,
      item: ledger?.item || (r.orderItem ?? "").trim() || r.product.trim() || "—",
      qty: r.qty,
      typed: r.source === ODOO_TRACKER_SOURCE,
      by: r.recordedBy?.trim() || null,
    };
  });
}
