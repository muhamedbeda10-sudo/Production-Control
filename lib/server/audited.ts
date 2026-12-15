import "server-only";
import type { Prisma } from "@prisma/client";
import { auditActorNow, auditReasonNow } from "@/lib/db";
import type { AuditAction } from "@/lib/domain/audit";
import type { ProductLine } from "@/lib/domain/lines";

// The audit log's rows for the writes no trigger sees (docs/audit-log.md, #289): the trigger tables (AUDITED_TABLES,
// lib/db.ts) are logged by the database; these are logged here, in the write's own transaction, in the trigger's shape.

/** The entities logged by hand, and the tables each one's rows stand for (tests/auditCoverage.test.ts). */
export const AUDITED_BY_HAND = {
  /** A recorded row (ADR 0007): written in batches under the tracking lock, with the paper or file it came from. Not
   *  row by row: the engine's own `calc` rows (made from a plan file's orders, which are logged), the MTR sync's new
   *  and gone rows (counted on its MtrSyncRun; its in-place changes are logged) and the first start's seed. */
  TrackRow: ["TrackRow"],
  /** A recording's paper or words added after it was recorded (#677); its making is its own record (who, when). */
  TrackRecording: ["TrackRecording"],
  /** An API token made or revoked (ADR 0076): not its last use, which moves every minute it is used. */
  ApiToken: ["ApiToken"],
  /** A report copy exported (#784, ADR 0102): who, the report, its scope, the data version, the review shown and the
   *  note. Not its making or its file being dropped: a preview, made and cleared by the hour. */
  ReportCopy: ["ReportCopy"],
  /** A report's Excel file made (ADR 0107, #802): who, the report, its filters and the data version. No table: the file
   *  is made on asking and not kept. */
  ReportExport: [],
  /** A cutting plan's lines, replaced as one when the plan is brought in (their counts). */
  CutPlanLine: ["CutPlanLine"],
  /** A weekly plan replaced as one by its import (its first oven day, order and oven-day counts): no table of its own,
   *  its rows are TrackRows (ADR 0084; the old plan tables were dropped in #628 phase 4). */
  Plan: [],
} as const satisfies Record<string, readonly string[]>;

export type AuditEntity = keyof typeof AUDITED_BY_HAND;

/** A row as the log keeps it before or after: always an object, never a bare list (a recorded row: `{ cells, file?,
 *  voided? }`; its reason goes in the reason column). */
export type AuditImage = Prisma.InputJsonObject;

export interface AuditEntry {
  entity: AuditEntity;
  id: string | number;
  action: AuditAction;
  before?: AuditImage | null;
  after?: AuditImage | null;
  /** Why; left out, the one withAuditReason names (lib/db.ts), if any. */
  reason?: string | null;
  line?: ProductLine | null;
  /** What the row is about, as the Change history lists it (an MO, a plan's name). */
  subject?: string | null;
  /** An update's changed fields; left out, the keys whose values differ between before and after. */
  changed?: readonly string[];
}

/** Who, when the caller holds it already (the tracking writes); left out, the person making the request. */
export interface AuditBy {
  id: number | null;
  name: string | null;
  via?: string | null;
}

/** The keys whose values differ between two images, sorted (as the trigger lists an update's changed columns). */
export function changedKeys(before: AuditImage | null | undefined, after: AuditImage | null | undefined): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)).sort();
}

const clip = (s: string | null | undefined, n: number) => (s?.trim() ? s.trim().slice(0, n) : null);

/** Log `entries` in the write's transaction `tx`. An update that changes nothing leaves no row, as with the trigger. */
export async function audited(tx: Pick<Prisma.TransactionClient, "auditLog">, entries: AuditEntry | readonly AuditEntry[], by?: AuditBy): Promise<void> {
  const list = (Array.isArray(entries) ? entries : [entries]) as readonly AuditEntry[];
  if (list.length === 0) return;
  const now = await auditActorNow();
  // the caller's person, marked as the assistant's when the request runs for it (runViaAi)
  const who = by ? { ...by, via: by.via ?? (now && now.id === by.id ? now.via ?? null : null) } : now;
  const reason = auditReasonNow();
  const data: Prisma.AuditLogCreateManyInput[] = [];
  for (const e of list) {
    if (Array.isArray(e.before) || Array.isArray(e.after)) throw new Error(`audited: ${e.entity} ${e.id}: before / after is an object, never a list`);
    const changed = e.action === "update" ? [...(e.changed ?? changedKeys(e.before, e.after))] : [];
    if (e.action === "update" && changed.length === 0) continue;
    data.push({
      table: e.entity, rowId: String(e.id), action: e.action,
      actorId: who?.id ?? null, actorName: clip(who?.name, 200), via: clip(who?.via, 40),
      subject: clip(e.subject, 300), changed, before: e.before ?? undefined, after: e.after ?? undefined,
      reason: clip(e.reason?.trim() ? e.reason : reason, 300), line: e.line ?? null,
    });
  }
  if (data.length) await tx.auditLog.createMany({ data });
}
