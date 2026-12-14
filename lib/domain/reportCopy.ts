// A report copy (#784, ADR 0102): one report's Excel file made for one account, previewed and exported as the same
// bytes. The kinds of report, how long a copy lives, its readiness words and when an export is refused. Pure.

export const REPORT_KINDS = ["management", "daily"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const isReportKind = (v: unknown): v is ReportKind => typeof v === "string" && (REPORT_KINDS as readonly string[]).includes(v);

export const REPORT_TITLE: Record<ReportKind, string> = { management: "Management report", daily: "Daily Production Report" };
/** What each report's file holds, as the choice of report says it. */
export const REPORT_ABOUT: Record<ReportKind, string> = {
  management: "The day per MO for management: summary, the week's and month's KPIs, one sheet per line (TR, LV, MB)",
  daily: "The sheet's own file: its Dashboard, report, Details and line sheets, with the day / shift / month pickers of every recorded day of the month",
};

/** What the production report's file holds (#785): every recorded day of the month (its pickers, as the sheet's file),
 *  or only the report day with its three shifts. The Management report is always one day. */
export const REPORT_RANGES = ["month", "day"] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];
export const isReportRange = (v: unknown): v is ReportRange => typeof v === "string" && (REPORT_RANGES as readonly string[]).includes(v);
export const RANGE_LABEL: Record<ReportRange, string> = { month: "Whole month", day: "This day only" };

/** A day a file holds, with its paper gaps (the production report's days, #785): expected papers, the ones missing and
 *  the department shifts with production and no attendance paper, each as "<department> <shift>". */
export interface FileDayGaps { day: string; expected: number; missing: string[]; noAttendance: string[] }

/** A report's file as its builder made it, with what the review needs to know about it. */
export interface ReportFileMade {
  name: string;
  bytes: Uint8Array;
  /** The report day of the file (ISO) and the data version it was made from (TrackMeta.importedAt, ms). */
  day: string;
  dataAt: number;
  /** The engine's consistency checks that failed in the run(s) it is made of. */
  failedChecks: { name: string; what: string }[];
  /** Sheets that could not be made: an optional one (KPIs, Extra work) leaves the file without it. */
  sheetsFailed: { name: string; essential: boolean }[];
  /** The file holds fewer days than it should (the daily file's time limit), in words; null when whole. */
  partial: string | null;
  /** The paper gaps of each day it holds, when its builder reads them (the production report). */
  dayGaps?: FileDayGaps[];
}

/** Minutes a copy can be exported after it was made; then its file is dropped (its row stays as the export log). */
export const COPY_MINUTES = 60;

export const READINESS = ["Ready", "Needs review", "Blocked"] as const;
export type ReadinessStatus = (typeof READINESS)[number];

/** One thing found before export: a block or a warning, how many, why, and where its rows are corrected. */
export interface ReadinessItem {
  level: "blocked" | "review";
  source: string;
  count: number;
  what: string;
  href: string | null;
}
export interface Readiness { status: ReadinessStatus; items: ReadinessItem[] }

/** The verdict of a list of items: Blocked when one blocks, Needs review when one warns, else Ready. */
export function readinessOf(items: ReadinessItem[]): Readiness {
  const sorted = [...items].sort((a, b) => (a.level === b.level ? 0 : a.level === "blocked" ? -1 : 1));
  return { status: sorted.some((i) => i.level === "blocked") ? "Blocked" : sorted.length ? "Needs review" : "Ready", items: sorted };
}

/** What an export of a copy needs: it is this account's, still kept, not blocked, and made from the data in force. */
export interface CopyState { userId: number; expiresAt: Date; dataAt: Date; status: ReadinessStatus; hasFile: boolean }
export interface Refusal { status: 404 | 409 | 410; error: string; changed?: true }
export const DATA_CHANGED = "The data changed after the review: refresh the preview and review it again before exporting.";

export function exportRefusal(c: CopyState | null, userId: number, now: Date, dataInForce: Date | null): Refusal | null {
  if (!c || c.userId !== userId) return { status: 404, error: "This report copy is not yours or no longer exists: prepare the report again." };
  if (!c.hasFile || c.expiresAt.getTime() <= now.getTime()) return { status: 410, error: `This report copy expired (a copy is kept ${COPY_MINUTES} minutes): refresh the preview.` };
  if (c.status === "Blocked") return { status: 409, error: "The report is blocked: correct what the review names, then refresh the preview." };
  if (!dataInForce || dataInForce.getTime() !== c.dataAt.getTime()) return { status: 409, error: DATA_CHANGED, changed: true };
  return null;
}

/** A sheet of a copy's file: its name, size, and whether Excel shows it (a hidden one is the file's data). */
export interface CopySheet { name: string; rows: number; cols: number; hidden: boolean }

/** What the preview page shows of a copy (lib/server/reportCopies.ts). `id` is null when nothing was made (the day has no production). */
export interface CopyView {
  id: string | null;
  kind: ReportKind;
  title: string;
  /** The report day (ISO) asked, the day the run is of, and the shift id kept in the address. */
  day: string;
  ranDay: string | null;
  shift: string;
  /** What the file holds (the production report: the month or the day; the Management report: the day). */
  range: ReportRange;
  /** What the file covers, in words: its shifts and its lines. */
  covers: { shifts: string; lines: string };
  /** The newest day with papers, the MTR's last day and its last read (ISO moment). */
  lastPaperDay: string | null;
  mtr: { day: string | null; readAt: string | null };
  /** ISO moments: made, kept until, the data version. */
  madeAt: string;
  expiresAt: string;
  dataAt: string | null;
  fileName: string | null;
  size: number | null;
  sheets: CopySheet[];
  readiness: Readiness;
  note: string;
  exportedAt: string | null;
}

