import { inflateRaw } from "node:zlib";
import { promisify } from "node:util";

// The check every uploaded workbook passes before the reader opens it (audit SEC-1): an .xlsx / .xlsm is
// a zip, and a reader inflates every entry whole, on the one event loop, with no limit — a 4 MB file of
// padding inflates to gigabytes and takes the app down for everyone. This walks the zip strictly (the
// central directory's entries, each read at its local header, inflated to the end of its deflate
// stream) and inflates each entry with a hard output cap (in the thread pool), so what is counted is
// what the reader would really hold — whatever sizes the file claims. A file that is not a zip passes
// this check; the workbook reader (lib/server/workbook.ts) refuses it as no .xlsx.

export interface ZipLimits {
  /** All the entries together, inflated. */
  maxUncompressed: number;
  maxEntries: number;
  /** An entry's inflated size over its compressed size — only for entries over `ratioFrom`. */
  maxRatio: number;
  ratioFrom: number;
}

// The app's own report template (data/tracking/report-template.xlsx) is 34 MB inflated over 69 entries,
// its densest sheet 70:1; real plan and daily files are far smaller.
export const WORKBOOK_LIMITS: ZipLimits = { maxUncompressed: 80_000_000, maxEntries: 1000, maxRatio: 150, ratioFrom: 1_000_000 };

const TOO_BIG = "The file opens to more than the app reads at once (it is mostly padding, or far larger than a plan or a report): save it again from Excel with only the sheets needed, or send it as it came.";
const NOT_ZIP = "The file is damaged or not an Excel file: save it again from Excel and send it once more.";

const inflate = promisify(inflateRaw) as (buf: Uint8Array, opts: { maxOutputLength: number }) => Promise<Buffer>;

/** Whether the bytes start as a zip (any "PK" start, the widest reading). */
export const isZip = (b: Uint8Array) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] < 9 && b[3] < 9;

/** Why this workbook is refused before it is parsed, or null when it may be read. */
export async function zipBombCheck(bytes: Uint8Array, limits: ZipLimits = WORKBOOK_LIMITS): Promise<string | null> {
  if (!isZip(bytes)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => v.getUint16(at, true), u32 = (at: number) => v.getUint32(at, true);
  // the end of the central directory: the last signature (a comment of up to 64 KB may follow it)
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 0xffff; i--) {
    if (u32(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) return NOT_ZIP;
  // the count of this disk's entries; the total is the same in any real file
  const count = Math.max(u16(end + 8), u16(end + 10)), cdAt = u32(end + 16);
  if (count === 0xffff || cdAt === 0xffffffff) return TOO_BIG; // ZIP64: no workbook the app reads needs it
  if (count > limits.maxEntries) return TOO_BIG;
  let total = 0, at = cdAt;
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || u32(at) !== 0x02014b50) return NOT_ZIP;
    const cMethod = u16(at + 10), cSize = u32(at + 20), uSize = u32(at + 24), nameLen = u16(at + 28), extraLen = u16(at + 30), commentLen = u16(at + 32);
    const local = u32(at + 42);
    const name = Buffer.from(bytes.subarray(at + 46, at + 46 + nameLen)).toString("latin1");
    const zip64 = extraLen > 0 && hasZip64(v, at + 46 + nameLen, extraLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (zip64 || cSize === 0xffffffff || uSize === 0xffffffff || local === 0xffffffff) return TOO_BIG;
    // a zip found inside (a Numbers file's Index.zip) is no workbook the app reads
    if (/\.zip$/i.test(name)) return TOO_BIG;
    // what is inflated: the local header's method and sizes, the data right after its name and extra field
    if (local + 30 > bytes.length || u32(local) !== 0x04034b50) return NOT_ZIP;
    const method = u16(local + 8), lcSize = u32(local + 18), lName = u16(local + 26), lExtra = u16(local + 28);
    // a reader may take the method from either header (JSZip, under ExcelJS, takes the central one): they must agree
    if (method !== cMethod) return NOT_ZIP;
    if (lcSize === 0xffffffff || (lExtra > 0 && hasZip64(v, local + 30 + lName, lExtra))) return TOO_BIG;
    const data = local + 30 + lName + lExtra;
    if (data > bytes.length) return NOT_ZIP;
    let size: number, packed: number;
    if (method === 0) {
      size = packed = Math.min(Math.max(lcSize, cSize), bytes.length - data);
    } else if (method === 8) {
      const room = limits.maxUncompressed - total;
      try {
        size = (await inflate(bytes.subarray(data), { maxOutputLength: room + 1 })).length;
      } catch (e) {
        return (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? TOO_BIG : NOT_ZIP;
      }
      packed = Math.max(1, lcSize || cSize);
    } else {
      return NOT_ZIP;
    }
    total += size;
    if (total > limits.maxUncompressed) return TOO_BIG;
    if (size > limits.ratioFrom && size / packed > limits.maxRatio) return TOO_BIG;
  }
  return null;
}

/** Whether an extra field holds a ZIP64 record (tag 0x0001), whose sizes a reader would take over the header's. */
function hasZip64(v: DataView, from: number, len: number): boolean {
  for (let i = from; i + 4 <= Math.min(from + len, v.byteLength); ) {
    if (v.getUint16(i, true) === 0x0001) return true;
    i += 4 + v.getUint16(i + 2, true);
  }
  return false;
}
