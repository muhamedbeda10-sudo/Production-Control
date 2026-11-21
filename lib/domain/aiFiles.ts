// What is left of the files the assistant once took and made: the workbook
// helpers the app's own exports use (lib/excel/workbook.ts, the material
// history), and how an older chat's attached-file note and file links are
// recognised — so they read as plain text now that the assistant is a chat
// that only answers.

/** An .xlsx workbook's media type. */
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Characters of a file's name kept. */
const NAME_MAX = 160;

/** A file's name as kept: no path, no control characters, not too long. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return clean.slice(0, NAME_MAX) || "file";
}

/** The note an older chat's question carried for the files sent with it —
 *  not the question itself. */
export function isAttachmentNote(text: string): boolean {
  return text.startsWith("<attached_files>");
}

const FILE_LINK_RE = /^\/api\/ai\/files\/([1-9]\d{0,9})(\/pdf)?$/;
/** The print page a sheet's second link opened before the PDF took its place. */
const OLD_PRINT_LINK_RE = /^\/ai\/print\/([1-9]\d{0,9})$/;

/** Whether a link in an older answer pointed at a file the assistant made
 *  (a download, or its PDF) — null for any other link. */
export function fileLinkKind(href: string): "download" | "pdf" | null {
  const m = FILE_LINK_RE.exec(href);
  if (m) return m[2] ? "pdf" : "download";
  return OLD_PRINT_LINK_RE.test(href) ? "pdf" : null;
}

/** Sheet names as Excel takes them: at most 31 characters, none of []:*?/\,
 *  each one different ("Plan", "Plan 2", "Plan 3"). */
export function sheetNamesOf(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet";
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 31 - ` ${i}`.length)} ${i}`;
    used.add(n.toLowerCase());
    return n;
  });
}
