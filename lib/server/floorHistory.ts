import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { FLOOR_HISTORY_READ, floorHistoryKeys, floorRecords, type FloorHistoryScope, type FloorRecord } from "@/lib/domain/floorHistory";
import { NEWEST_AUDIT, auditSince, presentAuditRows } from "@/lib/server/audit";

// A Floor line's history (lib/domain/floorHistory.ts): the Daily log's rows
// its department made on the line's orders — who typed each and when — and
// what the audit log holds on them: the rows changed since, and the rows of
// the line deleted since.

export interface FloorHistory {
  records: FloorRecord[];
  /** More records stand on the line than one history lists — the oldest are left out. */
  more: boolean;
  /** When the audit log began: a change or a deletion before it is not marked. */
  since: string | null;
}

export async function getFloorHistory(scope: FloorHistoryScope): Promise<FloorHistory> {
  const keys = floorHistoryKeys(scope);
  const depts = [...new Set(keys.map(([, dept]) => dept))];
  const [found, deleted, since] = await Promise.all([
    prisma.handoverEntry.findMany({
      where: { mo: { in: scope.mos }, OR: keys.map(([item, dept]) => ({ item, dept })) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: FLOOR_HISTORY_READ + 1,
      select: { id: true, createdAt: true, date: true, shift: true, dept: true, item: true, mo: true, qty: true, createdBy: true, source: true, note: true, machine: { select: { code: true } } },
    }),
    // the line's rows deleted since the log began: a row's order is the log's subject
    prisma.auditLog.findMany({
      where: { table: "HandoverEntry", action: "delete", subject: { in: scope.mos }, OR: depts.map((dept) => ({ before: { path: ["dept"], equals: dept } })) },
      orderBy: NEWEST_AUDIT,
      take: FLOOR_HISTORY_READ,
    }),
    auditSince(),
  ]);
  const rows = found.slice(0, FLOOR_HISTORY_READ);
  // what was changed on the rows listed — read apart from the deletions, each by its own index
  const changed = rows.length === 0 ? [] : await prisma.auditLog.findMany({
    where: { table: "HandoverEntry", action: "update", rowId: { in: rows.map((r) => String(r.id)) } },
    orderBy: NEWEST_AUDIT,
    take: FLOOR_HISTORY_READ * 2,
  });
  const records = floorRecords(
    scope,
    rows.map((r) => ({
      id: r.id, createdAtISO: r.createdAt.toISOString(), dayISO: toISODate(r.date), shift: r.shift, dept: r.dept, item: r.item, mo: r.mo,
      qty: r.qty, by: r.createdBy, source: r.source, note: r.note, machine: r.machine?.code ?? null,
    })),
    // the Daily log's rows hold no customer, and nothing here is put back
    await presentAuditRows([...deleted, ...changed], { customers: true, closeout: false }),
  );
  return { records, more: found.length > FLOOR_HISTORY_READ, since };
}
