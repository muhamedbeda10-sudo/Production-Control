import "server-only";
import { createHash } from "node:crypto";
import type { User } from "@prisma/client";
import { previewOf, type SheetPreview } from "@/lib/domain/sheetPreview";
import { specFor } from "@/lib/domain/reports/output";
import { readUpload, storeReportFile } from "@/lib/server/uploads";
import { readWorkbook, textGridOf } from "@/lib/server/workbook";
import { exportReport } from "./export";
import { loadSource } from "./sources";
import { getReport } from "./store";
import { reportArgs } from "./view";

// A report's Excel file looked at before it is downloaded (#953, Beda 16-12: he sends the files himself and reviews them
// first). The file is made once by the export's own path (logged in Change history as every export), kept under its
// content's hash, and shown sheet by sheet; its Download hands back those same bytes, so what goes out is what was seen.

type Search = Record<string, string | string[] | undefined>;
export const REPORT_FILE_RE = /^[a-f0-9]{64}$/;

export interface ReadinessLine { level: string; source: string; what: string; href: string | null }
export type ReportPreview =
  | { ok: true; file: string; name: string; sheets: string[]; readiness: ReadinessLine[] }
  | { ok: false; error: string };

/** Makes the report's file for the filters asked, keeps it, and says its sheets and the day's readiness. */
export async function makeReportPreview(user: User, slug: string, sp: Search, base: string, now = new Date()): Promise<ReportPreview> {
  const got = await exportReport(user, slug, sp, base, now);
  if (!got.ok) return { ok: false, error: got.error };
  const file = createHash("sha256").update(got.bytes).digest("hex");
  await storeReportFile(file, got.bytes, now.getTime());
  const book = await readWorkbook(got.bytes);
  sheetCache.set(file, book.names.map((n) => previewOf(n, textGridOf(book, n))));
  if (sheetCache.size > KEEP) sheetCache.delete(sheetCache.keys().next().value!);
  return { ok: true, file, name: got.name, sheets: book.names, readiness: await readinessOf(slug, sp, now) };
}

/** What the preview says when the day's checks could not be read: never "Ready to send" on a check that did not run. */
const UNREAD: ReadinessLine = { level: "Needs review", source: "Readiness", what: "The day's checks could not be read: look at the report's tab before sending", href: null };

/** The day's Report readiness as the report's tab works it out (source `checks`); a Needs review line when it cannot be read. */
async function readinessOf(slug: string, sp: Search, now: Date): Promise<ReadinessLine[]> {
  const r = await getReport(slug);
  const spec = r?.spec ? specFor(r.spec, "excel") : null;
  const a = spec ? await reportArgs(spec, sp, now) : null;
  if (!a || a.missingDay) return [UNREAD];
  const rows = await loadSource("checks", { day: a.day, from: a.from, to: a.to, shift: a.shift, month: a.month, now }).catch(() => null);
  if (!rows) return [UNREAD];
  return rows.map((x) => ({ level: String(x.level ?? ""), source: String(x.source ?? ""), what: String(x.what ?? ""), href: typeof x.href === "string" ? x.href : null }));
}

/** The last files' sheets as text, so a sheet opens at once (the kept file is read again when it is not here). */
const KEEP = 4;
const sheetCache = new Map<string, SheetPreview[]>();

/** A kept report file's bytes for the person signed in (who reads the reports), or null. */
export const reportFile = (file: string): Promise<Buffer | null> =>
  REPORT_FILE_RE.test(file) ? readUpload("reports", `${file}.xlsx`) : Promise.resolve(null);

/** One sheet of a kept report file as text, or null (no such file or sheet, or not for this person). */
export async function reportFileSheet(file: string, n: number): Promise<SheetPreview | null> {
  const bytes = await reportFile(file);
  if (!bytes) return null;
  let sheets = sheetCache.get(file);
  if (!sheets) {
    const book = await readWorkbook(bytes);
    sheets = book.names.map((x) => previewOf(x, textGridOf(book, x)));
    sheetCache.set(file, sheets);
    if (sheetCache.size > KEEP) sheetCache.delete(sheetCache.keys().next().value!);
  }
  return sheets[n] ?? null;
}
