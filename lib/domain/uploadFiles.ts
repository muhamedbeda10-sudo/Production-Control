// What people may attach to a chat message, a task or a task's update —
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
