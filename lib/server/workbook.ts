import "server-only";
import * as XLSX from "xlsx";
import { UserError } from "@/lib/server/errors";
import { zipBombCheck } from "@/lib/excel/zipGuard";

// The one door every uploaded workbook goes through on the server (audit SEC-1): the zip is checked
// (lib/excel/zipGuard.ts) before SheetJS inflates any of it, and a file that would open to far more
// than a plan or a report is refused with a sentence for the person.

/** An uploaded workbook refused before it was opened; its message is written for the person. */
export class WorkbookRefused extends UserError {}

/** The workbook, read once the zip check passed. Throws WorkbookRefused, or SheetJS's own error for a
 *  file that is no workbook. */
export async function readWorkbook(bytes: ArrayBuffer | Uint8Array, opts: XLSX.ParsingOptions = {}): Promise<XLSX.WorkBook> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const refused = await zipBombCheck(u8);
  if (refused) throw new WorkbookRefused(refused);
  return XLSX.read(u8, opts);
}
