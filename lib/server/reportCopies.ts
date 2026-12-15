import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { timed } from "@/lib/server/timing";
import { REPORT_BUILD } from "@/lib/server/reportFiles";
import { managementReportOf } from "@/lib/server/managementReport";
import { dataQuality } from "@/lib/server/dataQuality";
import { noAttendanceOfDay, papersOfDay } from "@/lib/server/tracking";
import { reportReadiness } from "@/lib/tracking/reportReadiness";
import { previewGrid, previewSheets, type PreviewGrid } from "@/lib/tracking/xlsxPreview";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { reportRows } from "@/lib/tracking/managementReport";
import { SHIFTS, shiftOf } from "@/lib/tracking/days";
import { COPY_MINUTES, REPORT_TITLE, exportRefusal, readinessOf, type CopySheet, type CopyView, type Readiness, type ReadinessStatus, type ReportKind, type ReportRange, type Refusal } from "@/lib/domain/reportCopy";

// Report copies (#784, ADR 0102): a report leaves the app only as a copy made for one account. The copy is the file's
// bytes, made once by the report's own builder (lib/server/reportFiles.ts) and kept with the data version it was made
// from; the preview reads those bytes (lib/tracking/xlsxPreview.ts) and Export hands back the same bytes, only to that
// account, within COPY_MINUTES, while that data version is still the one in force, and logs the export.

interface Scope { day: string; shift: string; range?: ReportRange }
const rangeOf = (kind: ReportKind, scope: Pick<Scope, "range">): ReportRange => (kind === "daily" ? scope.range ?? "month" : "day");
const coversOf = (kind: ReportKind, day: string, range: ReportRange): CopyView["covers"] => ({
  shifts: kind === "management" ? "Whole day (day + night shift)"
    : range === "day" ? "This day only: its day, night and whole-day figures (the file's shift picker)"
    : `Every shift of every recorded day of ${day.slice(0, 7)} (the file's pickers)`,
  lines: "TR, LV, MB",
});

/** The data version in force: every paper, plan, MTR row, delay note and Factory setting moves it. */
const dataInForce = async () => (await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } }))?.importedAt ?? null;

/** Expired copies lose their file; one never exported goes (a preview), an exported one stays as the export log. */
async function sweep(now: Date) {
  await prisma.reportCopy.deleteMany({ where: { expiresAt: { lte: now }, exportedAt: null } });
  await prisma.reportCopy.updateMany({ where: { expiresAt: { lte: now }, NOT: { bytes: null } }, data: { bytes: null } });
}

type Row = Prisma.ReportCopyGetPayload<{ omit: { bytes: true } }> & { size?: number | null };
function viewOf(c: Row, extra: Pick<CopyView, "ranDay" | "lastPaperDay" | "mtr">): CopyView {
  const scope = c.scope as unknown as Scope, kind = c.kind as ReportKind;
  return {
    id: c.id, kind, title: REPORT_TITLE[kind], day: scope.day, shift: scope.shift, range: rangeOf(kind, scope), covers: coversOf(kind, scope.day, rangeOf(kind, scope)), ...extra,
    madeAt: c.createdAt.toISOString(), expiresAt: c.expiresAt.toISOString(), dataAt: c.dataAt.toISOString(),
    fileName: c.fileName, size: c.size ?? null, sheets: c.sheets as unknown as CopySheet[], readiness: c.readiness as unknown as Readiness,
    note: c.note ?? "", exportedAt: c.exportedAt?.toISOString() ?? null,
  };
}

/** The copy of a report for this account: its unexpired copy of the same report and day made from the data in force, or
 *  a new one (the file made by the report's builder, its sheets listed, the review taken). A day with no production
 *  makes no file: the view says so (Blocked) and never shows another day in its place. */
export async function prepareReportCopy(user: User, kind: ReportKind, dayAsked: string | null, shiftAsked: string | null, rangeAsked: ReportRange | null = null): Promise<CopyView> {
  const now = new Date(), shift = shiftOf(shiftAsked).id, range = rangeOf(kind, { range: rangeAsked ?? undefined });
  await sweep(now);
  let mgmt = await timed("report-copy-rows", () => managementReportOf(dayAsked));
  const day = dayAsked ?? mgmt?.day ?? "";
  // the data checks are read after the file (below): a change after it moves the data version, so the export refuses
  const checks = async () => {
    const quality = await dataQuality(now).catch((e: unknown) => { console.error("report copy: data quality failed", e); return null; });
    const mtr = quality?.sources.find((s) => s.source === "MTR");
    return { quality, extra: { ranDay: mgmt?.day ?? null, lastPaperDay: mgmt?.days[0] ?? null, mtr: { day: mtr?.effectiveDay ?? null, readAt: mtr?.lastUpdate ?? null } } };
  };
  if (!mgmt || mgmt.day !== day) {
    const { extra } = await checks();
    const readiness = reportReadiness({ day, ranDay: mgmt?.day ?? null, failedChecks: [], sheetsFailed: [], partial: null, papers: null, noAttendance: [], quality: null, rows: [], noTarget: [], ordersHref: "" });
    return { id: null, kind, title: REPORT_TITLE[kind], day, shift, range, covers: coversOf(kind, day, range), ...extra, madeAt: now.toISOString(), expiresAt: now.toISOString(), dataAt: null, fileName: null, size: null, sheets: [], readiness, note: "", exportedAt: null };
  }
  const scope: Scope = kind === "daily" ? { day, shift, range } : { day, shift };
  const version = await dataInForce();
  const kept = version && await prisma.reportCopy.findFirst({
    where: { userId: user.id, kind, dataAt: version, expiresAt: { gt: now }, NOT: { bytes: null }, scope: { equals: scope as unknown as Prisma.InputJsonValue } },
    orderBy: { createdAt: "desc" }, omit: { bytes: true },
  });
  if (kept) return viewOf(kept, (await checks()).extra);

  // the file and the report's rows the review reads, of one data version: both read again (twice at most) while the data moves
  let file = await timed(`report-copy-${kind}`, () => REPORT_BUILD[kind](day, range));
  for (let tries = 0; file && mgmt && file.dataAt !== mgmt.importedAt.getTime() && tries < 2; tries++) {
    mgmt = await managementReportOf(day);
    if (mgmt && file.dataAt !== mgmt.importedAt.getTime()) file = await REPORT_BUILD[kind](day, range);
  }
  if (!file || !mgmt || file.day !== day || mgmt.day !== day) throw new Error(`The ${REPORT_TITLE[kind]} could not be made for ${day}.`);
  if (file.dataAt !== mgmt.importedAt.getTime()) throw new Error("The data kept changing while the report was made: refresh the preview in a moment.");
  const { quality, extra } = await checks();
  const sheets = await previewSheets(file.bytes);
  const [chips, noAttendance, targets] = await Promise.all([
    papersOfDay(day).catch(() => null), noAttendanceOfDay(day).catch(() => []), prisma.lineTarget.findMany({ select: { line: true, perDay: true } }),
  ]);
  const rows = reportRows(mgmt.report);
  const key = (line: string) => line.trim().toUpperCase();
  const withTarget = new Set(targets.filter((t) => (t.perDay ?? 0) > 0).map((t) => key(t.line)));
  const noTarget = [...new Set(rows.filter((r) => r.status !== "Completed" && r.sub).map((r) => key(r.sub)))].filter((l) => !withTarget.has(l)).sort();
  const readiness = reportReadiness({
    day, ranDay: file.day, failedChecks: file.failedChecks, sheetsFailed: file.sheetsFailed, partial: file.partial,
    papers: chips ? papersOfDayOf(day, chips) : null, noAttendance, quality, rows, noTarget,
    ordersHref: `/reports/dashboard?${new URLSearchParams({ day, status: "Delayed" })}#orders`, otherDays: file.dayGaps,
  });
  if (!quality) readiness.items.push({ level: "review", source: "Data quality", count: 1, what: "The data checks could not be read: review Log › Data quality before sending", href: "/log/quality" });
  const final = readinessOf(readiness.items);
  const made = await prisma.reportCopy.create({
    data: {
      id: randomUUID(), userId: user.id, kind, scope: scope as unknown as Prisma.InputJsonValue, dataAt: new Date(file.dataAt),
      expiresAt: new Date(now.getTime() + COPY_MINUTES * 60_000), fileName: file.name, bytes: Buffer.from(file.bytes),
      sheets: sheets as unknown as Prisma.InputJsonValue, readiness: final as unknown as Prisma.InputJsonValue,
    },
    omit: { bytes: true },
  });
  return viewOf({ ...made, size: file.bytes.byteLength }, extra);
}

/** The account's own copy with its file, or null (another account's, unknown, or expired: its file is gone). */
async function ownFile(user: User, id: string, now = new Date()) {
  const c = await prisma.reportCopy.findUnique({ where: { id } });
  return c && c.userId === user.id && c.bytes && c.expiresAt > now ? { ...c, bytes: new Uint8Array(c.bytes) } : null;
}

/** A page of one sheet of the account's own copy, read off its bytes; null when the copy is not theirs or expired. */
export async function reportCopySheet(user: User, id: string, sheet: string, from: number): Promise<PreviewGrid | null | "no-sheet"> {
  const c = await ownFile(user, id);
  if (!c) return null;
  return (await previewGrid(c.bytes, sheet, from)) ?? "no-sheet";
}

export type CopyExport = { ok: true; name: string; bytes: Uint8Array } | ({ ok: false } & Refusal);

/** The copy's file for its account (the caller checked the right again: requireCan), when it may still leave: its own, kept, not blocked, and made from
 *  the data in force (else "The data changed after the review"). Each export is kept on the copy and in Change history:
 *  who, the report, its scope, the data version, the review it carried and the note. */
export async function exportReportCopy(user: User, id: string, note: string): Promise<CopyExport> {
  const now = new Date();
  const [c, version] = await Promise.all([ownFile(user, id, now), dataInForce()]);
  const row = c ?? await prisma.reportCopy.findUnique({ where: { id }, omit: { bytes: true } });
  const readiness = row?.readiness as unknown as Readiness | undefined;
  const refused = exportRefusal(row ? { userId: row.userId, expiresAt: row.expiresAt, dataAt: row.dataAt, status: (readiness?.status ?? "Blocked") as ReadinessStatus, hasFile: !!c } : null, user.id, now, version);
  if (refused || !c) return { ok: false, ...(refused ?? { status: 410, error: "This report copy expired: refresh the preview." }) };
  const scope = c.scope as unknown as Scope, text = note.trim().slice(0, 500) || null;
  await prisma.$transaction(async (tx) => {
    await tx.reportCopy.update({ where: { id }, data: { exportedAt: now, note: text } });
    await audited(tx, {
      entity: "ReportCopy", id, action: "update", subject: `${REPORT_TITLE[c.kind as ReportKind]} · ${scope.day}`,
      before: { exportedAt: c.exportedAt?.toISOString() ?? null },
      after: {
        exportedAt: now.toISOString(), kind: c.kind, day: scope.day, shift: SHIFTS.find((s) => s.id === scope.shift)?.label ?? scope.shift, range: rangeOf(c.kind as ReportKind, scope),
        file: c.fileName, dataAt: c.dataAt.toISOString(), review: readiness?.status ?? null,
        reviewed: (readiness?.items ?? []).map((i) => `${i.level === "blocked" ? "Blocked" : "Review"} · ${i.source}: ${i.what}`), note: text,
      },
    }, { id: user.id, name: user.name ?? user.email ?? null });
  });
  return { ok: true, name: c.fileName, bytes: c.bytes };
}
