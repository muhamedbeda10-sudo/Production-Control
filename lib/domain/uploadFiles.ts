
/** A file name's extension, lower-cased with its dot — "" when it has none
 *  (as node's path.extname reads a bare name: ".png" alone has none). */
export function uploadExt(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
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

/** The extension a photo of this media type is kept under (".jpg" for a JPEG). */
export const photoExt = (mediaType: string): string => (mediaType === "image/jpeg" ? ".jpg" : `.${mediaType.split("/")[1]}`);

/** The image type these bytes are, or null. */
export function sniffImage(head: Uint8Array): string | null {
  if (sig(head, PNG)) return "image/png";
  if (sig(head, JPEG)) return "image/jpeg";
  if (sig(head, GIF)) return "image/gif";
  if (sig(head, RIFF) && sig(head, WEBP, 8)) return "image/webp";
  if (sig(head, BMP) && head.length >= 26) return "image/bmp";
  return null;
}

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
