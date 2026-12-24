import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { RESTORE_TABLES, restoreRefusal, type AuditAction, type AuditRow } from "@/lib/domain/audit";
import { LIB_TABLES } from "@/lib/domain/planLibrary";
import { stillGone } from "@/lib/server/auditRestore";

// Reading the audit log (written by the database's audit_rows trigger) for a
// screen's History: what happened to one order — its own row, its records on
// the Daily log, its rows on the Close-out log, its returns — or to one row.

/** The rows of a history, the newest first: no more than this. */
const READ = 300;
/** Setup's tables (the factory settings, the forms, the temporary maps). */
export const SETUP_TABLES: readonly string[] = LIB_TABLES.map((t) => t.model);
/** The tables whose single rows a screen may ask the history of. */
export const ROW_HISTORY_TABLES: readonly string[] = ["HandoverEntry", "MasterOrder", "CloseoutEntry", "ReturnEntry", "TrackRow", "MachineDowntime", ...SETUP_TABLES];

/** What the asking account may read. */
export interface HistoryAccess {
  /** An order's customer (it sees the Plan Tracker or the Orders Registry). */
  customers: boolean;
  /** The Close-out log's rows (it sees the Close-out log). */
  closeout: boolean;
  /** An admin: a deleted row still gone is marked as one it may put back. */
  restore?: boolean;
}

type Stored = Awaited<ReturnType<typeof prisma.auditLog.findMany>>[number];

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A stored row as the screens read it. `customers`: the account may read an
 *  order's customer (it sees the Plan Tracker or the Orders Registry) — else
 *  the customer is left out of what changed. */
function view(r: Stored, customers: boolean): AuditRow | null {
  const strip = (o: Record<string, unknown> | null) => {
    if (!o || customers || r.table !== "MasterOrder") return o;
    const rest = { ...o };
    delete rest.customer;
    return rest;
  };
  // a recorded row (TrackRow) keeps its cells as a bare list
  const stored = (v: unknown) => (r.table === "TrackRow" && Array.isArray(v) ? { cells: v } : record(v));
  const changed = customers || r.table !== "MasterOrder" ? r.changed : r.changed.filter((c) => c !== "customer");
  // an update whose only change the account may not read is not listed
  if (r.action === "update" && changed.length === 0) return null;
  return {
    id: r.id, atISO: r.at.toISOString(), table: r.table, rowId: r.rowId, action: r.action as AuditAction,
    actorName: r.actorName, via: r.via, subject: r.subject, changed, before: strip(stored(r.before)), after: strip(stored(r.after)),
    reason: r.reason, line: r.line,
  };
}

/** The stored rows as a screen reads them; for an admin, each deleted row
 *  that may be put back and is still gone is marked. */
export async function presentAuditRows(rows: Stored[], access: HistoryAccess): Promise<AuditRow[]> {
  const shown = rows.map((r) => view(r, access.customers)).filter((r): r is AuditRow => r !== null);
  if (!access.restore) return shown;
  const deleted = shown.filter((r) => r.action === "delete" && RESTORE_TABLES.includes(r.table) && restoreRefusal(r.table, r.before) === null);
  if (deleted.length === 0) return shown;
  const gone = await stillGone(deleted);
  for (const r of deleted) r.restorable = gone.has(`${r.table}|${r.rowId}`);
  return shown;
}

/** The log, the newest first. */
export const NEWEST_AUDIT = [{ at: "desc" as const }, { id: "desc" as const }];
/** The old app's tables whose logged changes name an order (dropped #419; their log stays). */
const OLD_ORDER_TABLES = ["MasterOrder", "HandoverEntry", "ReturnEntry"] as const;
const ids = (rows: Stored[], table: string) => [...new Set(rows.filter((r) => r.table === table).map((r) => r.rowId))];

/** The recorded rows' history of a kind (H4): a day's attendance ("Attendance 2026-12-08"), or the plan orders ("Plan "):
 *  every paper, typing, upload, fix and void, newest first. */
export async function recordedHistory(prefix: string, access: HistoryAccess): Promise<AuditRow[]> {
  const rows = await prisma.auditLog.findMany({ where: { table: "TrackRow", subject: { startsWith: prefix } }, orderBy: NEWEST_AUDIT, take: READ });
  return presentAuditRows(rows, access);
}

/** Everything the log holds on an order, the newest first: the order's own
 *  changes, its records on the Daily log and its returns — each followed
 *  through its whole life, so a record first written on the BOM and put on
 *  the order later, or moved to another order, is all there — and, for an
 *  account that sees the Close-out log, the rows that log holds for the order now. */
export async function orderHistory(mo: string, access: HistoryAccess): Promise<AuditRow[]> {
  const key = mo.trim();
  if (!key) return [];
  const own = await prisma.auditLog.findMany({
    where: { subject: key, table: { in: [...OLD_ORDER_TABLES] } },
    orderBy: NEWEST_AUDIT,
    take: READ,
  });
  // the Close-out rows that close the order (#417: orderMo)
  const closeoutIds = access.closeout
    ? (await prisma.closeoutEntry.findMany({ where: { orderMo: key }, select: { id: true } })).map((e) => String(e.id))
    : [];
  const linked = [
    // the old app's rows (#419: their tables are gone, their history stays), followed by the ids the log names
    ...OLD_ORDER_TABLES.map((table) => ({ table, rowId: { in: ids(own, table) } })).filter((t) => t.rowId.in.length),
    ...(closeoutIds.length ? [{ table: "CloseoutEntry", rowId: { in: closeoutIds } }] : []),
    // the recorded rows (H4): the papers' rows naming the MO, and its plan order's uploads and edits
    { table: "TrackRow", subject: key },
    { table: "TrackRow", subject: { startsWith: "Plan ", endsWith: ` ${key}` } },
  ];
  const more = linked.length ? await prisma.auditLog.findMany({ where: { OR: linked }, orderBy: NEWEST_AUDIT, take: READ }) : [];
  const all = new Map([...own, ...more].map((r) => [r.id, r]));
  const rows = [...all.values()].sort((x, y) => y.at.getTime() - x.at.getTime() || y.id - x.id).slice(0, READ);
  return presentAuditRows(rows, access);
}

/** Everything the log holds on one row, the newest first. */
export async function rowHistory(table: string, rowId: string, access: HistoryAccess): Promise<AuditRow[]> {
  if (!ROW_HISTORY_TABLES.includes(table) || !/^\d{1,12}$/.test(rowId)) return [];
  if (table === "CloseoutEntry" && !access.closeout) return [];
  const rows = await prisma.auditLog.findMany({ where: { table, rowId }, orderBy: NEWEST_AUDIT, take: READ });
  return presentAuditRows(rows, access);
}

/** What the admins' Change history is narrowed to. */
export interface AuditFilter {
  table?: string;
  action?: string;
  /** Text looked for in what a row is about (an MO, an email) and in who did it. */
  q?: string;
  /** Days, "YYYY-MM-DD", both included. */
  from?: string | null;
  to?: string | null;
  /** Rows older than this log id — the next page. */
  before?: number | null;
}

/** A page of the Change history. */
export const AUDIT_PAGE = 200;
/** The tables only the owner reads the history of — their pages are the
 *  owner's alone (accounts, the app's own state). Roles and the old chat's settings and allowances (AiSettings,
 *  AiAccess, #593) were removed from the app; the lines the log kept on them stay readable, and stay the owner's. */
export const OWNER_AUDIT_TABLES: readonly string[] = ["User", "Role", "AiSettings", "AiAccess", "AppState"];

/** The Close-out log's tables: their lines only for an account that sees the Close-out log. */
export const CLOSEOUT_AUDIT_TABLES: readonly string[] = ["CloseoutEntry", "CloseoutNote"];

/** The tables whose lines the Change history leaves out for an account. */
export function auditTablesClosedTo(owner: boolean, access: Pick<HistoryAccess, "closeout">): string[] {
  return [...(owner ? [] : OWNER_AUDIT_TABLES), ...(access.closeout ? [] : CLOSEOUT_AUDIT_TABLES)];
}

/** The whole log, the newest first, a page at a time — for the admins'
 *  Change history. `owner`: accounts (and the past lines of roles) are
 *  listed too. `access`: as a screen's History — the Close-out log's lines only
 *  for an account that sees the Close-out log, an order's customer only with the
 *  tracker or the registry. */
export async function auditTrail(filter: AuditFilter, owner: boolean, access: HistoryAccess): Promise<{ rows: AuditRow[]; more: boolean }> {
  const day = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : null);
  const from = day(filter.from);
  const to = day(filter.to);
  const q = (filter.q ?? "").trim().slice(0, 80);
  const where: Prisma.AuditLogWhereInput = {
    ...(filter.table ? { table: filter.table } : {}),
    NOT: { table: { in: auditTablesClosedTo(owner, access) } },
    ...(filter.action === "insert" || filter.action === "update" || filter.action === "delete" ? { action: filter.action } : {}),
    ...(q ? { OR: (["subject", "actorName", "reason"] as const).map((col) => ({ [col]: { contains: q, mode: "insensitive" as const } })) } : {}),
    ...(from || to ? { at: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + 86_400_000) } : {}) } } : {}),
    ...(filter.before ? { id: { lt: filter.before } } : {}),
  };
  const found = await prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, take: AUDIT_PAGE + 1 });
  const rows = await presentAuditRows(found.slice(0, AUDIT_PAGE), { ...access, restore: true });
  return { rows, more: found.length > AUDIT_PAGE };
}

/** When the log began — a history can say nothing of what came before it. */
export async function auditSince(): Promise<string | null> {
  const first = await prisma.auditLog.findFirst({ orderBy: { id: "asc" }, select: { at: true } });
  return first ? first.at.toISOString() : null;
}

/** The tables the log holds a change of (the Record filter offers only these, a dropped table's past included). A
 *  loose index scan over the (table, rowId, at) index: one hop per table, not a read of the whole log. */
export async function auditTablesLogged(): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ table: string }[]>`
    WITH RECURSIVE t AS (
      (SELECT "table" FROM "AuditLog" ORDER BY "table" LIMIT 1)
      UNION ALL
      SELECT (SELECT "table" FROM "AuditLog" WHERE "table" > t."table" ORDER BY "table" LIMIT 1) FROM t WHERE t."table" IS NOT NULL
    ) SELECT "table" FROM t WHERE "table" IS NOT NULL`;
  return new Set(rows.map((r) => r.table));
}
