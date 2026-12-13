import { formatNumber } from "@/lib/domain/format";
import { uploadExt } from "@/lib/domain/uploadFiles";

// A file sent to the assistant with a question (ADR 0075): a PDF (drawings, a parts list), an Excel workbook or a CSV.
// Like a photo it goes to the model with that question only and is kept as the chat's file; the kept chat names it
// in its place. Its kind is read from its bytes, never taken from the name or the browser alone.

/** The largest file sent with a question (the model reads a PDF of up to 100 pages; 32 MB a request). */
export const AI_FILE_MAX_BYTES = 10 * 1024 * 1024;
/** A workbook or CSV is read as text: at most this many characters of it go to the model. */
export const AI_FILE_MAX_CHARS = 150_000;
/** The extensions the chat's file button offers. */
export const AI_FILE_ACCEPT = ".pdf,.xlsx,.csv";

/** The question a file goes with when the box holds no words. */
export const AI_FILE_QUESTION = "Read this file.";

export type ChatFileKind = "pdf" | "excel" | "csv";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // "PK\3\4", an .xlsx
const starts = (b: Uint8Array, s: readonly number[]) => b.length >= s.length && s.every((x, i) => b[i] === x);

/** What a file sent with a question is, by its bytes and its name; null: none the assistant reads. A CSV is text with
 *  no NUL byte in its first 4 KB. */
export function chatFileKind(name: string, bytes: Uint8Array): ChatFileKind | null {
  const ext = uploadExt(name);
  if (starts(bytes, PDF)) return "pdf";
  if (ext === ".xlsx" && starts(bytes, ZIP)) return "excel";
  if (ext === ".csv" && !bytes.subarray(0, 4096).includes(0)) return "csv";
  return null;
}

export const CHAT_FILE_TYPES: Readonly<Record<ChatFileKind, string>> = {
  pdf: "application/pdf",
  excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

/** A file name as kept and shown: its last path part, no control characters, at most 120 characters. */
export const chatFileName = (name: string): string =>
  (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f\]]/g, "").trim().slice(0, 120) || "file";

/** A workbook's sheets (or a CSV's rows) as the text the model reads: each sheet named, its rows as CSV lines with the
 *  row number first (the sheet's own), empty rows left out; cut at AI_FILE_MAX_CHARS with a note. */
export function sheetsText(sheets: readonly { name: string; rows: readonly (readonly string[])[] }[]): string {
  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const out: string[] = [];
  let size = 0;
  for (const s of sheets) {
    const lines = [`## Sheet "${s.name}"`];
    s.rows.forEach((r, i) => {
      let end = r.length;
      while (end > 0 && !r[end - 1]) end--;
      if (end) lines.push(`${i + 1}: ${r.slice(0, end).map(cell).join(",")}`);
    });
    for (const l of lines) {
      if (size + l.length + 1 > AI_FILE_MAX_CHARS) {
        out.push(`… (the file is longer: only its first ${formatNumber(AI_FILE_MAX_CHARS)} characters are read; ask for a part of it, or send a smaller file)`);
        return out.join("\n");
      }
      out.push(l);
      size += l.length + 1;
    }
  }
  return out.join("\n");
}

/** What the kept chat holds in place of a file sent with a question. */
const FILE_TAG = "[file sent with this question: file #";
export const filePlaceholder = (fileId: number | string, name: string) => `${FILE_TAG}${fileId} ${chatFileName(name)}]`;
/** The file a kept placeholder names, or undefined. */
export function fileOfPlaceholder(text = ""): { id: number; name: string } | undefined {
  if (!text.startsWith(FILE_TAG) || !text.endsWith("]")) return undefined;
  const m = /^(\d+) (.*)$/.exec(text.slice(FILE_TAG.length, -1));
  return m ? { id: Number(m[1]), name: m[2] } : undefined;
}
