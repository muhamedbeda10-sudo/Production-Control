// What people may attach — a worklist note's photos, an avatar, a file for the assistant —
// the one list the picker, a paste, a drop and the server all go by
// (lib/server/uploads.ts stores them).

// by extension — browser MIME strings are too inconsistent to gate on:
// images render inline, the documents render as file cards
export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);
export const DOC_EXTENSIONS: ReadonlySet<string> = new Set([".pdf", ".xls", ".xlsx", ".csv", ".doc", ".docx"]);

/** The picker's `accept`. */
export const UPLOAD_ACCEPT = [...IMAGE_EXTENSIONS, ...DOC_EXTENSIONS].join(",");

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB — same ceiling as note photos
/** How many files one chat message carries. */
export const CHAT_MAX_FILES = 6;

/** A file name's extension, lower-cased with its dot — "" when it has none
 *  (as node's path.extname reads a bare name: ".png" alone has none). */
export function uploadExt(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

/** Whether a file of this name may be attached at all. */
export function uploadAllowed(name: string): boolean {
  const ext = uploadExt(name);
  return IMAGE_EXTENSIONS.has(ext) || DOC_EXTENSIONS.has(ext);
}

/** Why a file may not be attached — or null. With `room`, also why it cannot
 *  join a message that already carries `have` files. The browser says it
 *  before anything is sent; the server says it again. */
export function uploadProblem(f: { name: string; size: number }, room?: { have: number; max: number }): string | null {
  if (room && room.have >= room.max) return `Max ${room.max} files per message.`;
  if (!uploadAllowed(f.name)) return `"${f.name}" — only images, PDF, Excel, Word and CSV files are allowed.`;
  if (f.size > MAX_UPLOAD_BYTES) return `"${f.name}" is larger than 10 MB.`;
  return null;
}

// ---- what a file IS, by its first bytes ----
//
// The extension only says what a file claims to be. Before anything is
// stored, its first bytes must be those of that kind — a program or a web
// page renamed "photo.png" or "sheet.xlsx" is turned away — and the type it
// is stored and served with comes from here, never from the browser (which
// a request made without the page can set to anything, text/html included).

/** How many first bytes the check reads. */
export const SNIFF_BYTES = 512;

const sig = (b: Uint8Array, s: readonly number[], at = 0) => b.length >= at + s.length && s.every((x, i) => b[at + i] === x);
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const GIF = [0x47, 0x49, 0x46, 0x38]; // "GIF8"
const RIFF = [0x52, 0x49, 0x46, 0x46]; // "RIFF" … "WEBP"
const WEBP = [0x57, 0x45, 0x42, 0x50];
const BMP = [0x42, 0x4d]; // "BM"
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** The image type these bytes are, or null. */
export function sniffImage(head: Uint8Array): string | null {
  if (sig(head, PNG)) return "image/png";
  if (sig(head, JPEG)) return "image/jpeg";
  if (sig(head, GIF)) return "image/gif";
  if (sig(head, RIFF) && sig(head, WEBP, 8)) return "image/webp";
  if (sig(head, BMP) && head.length >= 26) return "image/bmp";
  return null;
}

/** The extension an image of this type is stored under. */
export const IMAGE_EXT_OF: Readonly<Record<string, string>> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp",
};

/** The media type every allowed extension is served with. */
export const UPLOAD_TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".pdf": "application/pdf",
  ".csv": "text/csv",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Whether text that starts like this would be read as a web page or a
 *  script by a browser that guesses — a "CSV" may not be one. */
function looksLikeMarkup(head: Uint8Array): boolean {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(head).replace(/^﻿/, "").trimStart().toLowerCase();
  return /^<(?:!doctype|html|head|body|script|svg|\?xml|iframe|object|embed|meta|style|link|a\s|img\s)/.test(text);
}

/** What an upload of this name and these first bytes is — its extension (an
 *  image keeps the one its bytes say) and the type it is served with — or
 *  null when the bytes are not what the name claims. */
export function sniffUpload(name: string, head: Uint8Array): { ext: string; type: string } | null {
  const ext = uploadExt(name);
  if (IMAGE_EXTENSIONS.has(ext)) {
    const type = sniffImage(head);
    return type ? { ext: IMAGE_EXT_OF[type], type } : null;
  }
  switch (ext) {
    case ".pdf":
      return sig(head, PDF) ? { ext, type: UPLOAD_TYPES[ext] } : null;
    case ".xlsx":
    case ".docx":
      return sig(head, ZIP) ? { ext, type: UPLOAD_TYPES[ext] } : null;
    case ".xls":
    case ".doc":
      return sig(head, OLE) ? { ext, type: UPLOAD_TYPES[ext] } : null;
    case ".csv":
      return head.length > 0 && !head.includes(0) && !looksLikeMarkup(head) ? { ext, type: UPLOAD_TYPES[ext] } : null;
    default:
      return null;
  }
}

/** Why these bytes cannot be stored under this name — or null. */
export function contentProblem(name: string, head: Uint8Array): string | null {
  return sniffUpload(name, head) ? null : `"${name}" is not a real ${uploadExt(name).slice(1).toUpperCase() || "allowed"} file — its content does not match its type.`;
}

/** A file's name as kept and shown: no path, no control or direction-flip
 *  characters, not too long. */
export function cleanUploadName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, "").replace(/\s+/g, " ").trim();
  return clean.slice(0, 160) || "file";
}
