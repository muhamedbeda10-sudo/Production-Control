import "server-only";
import { readUpload } from "@/lib/server/uploads";
import { readWorkbook, textGridOf, WorkbookRefused } from "@/lib/server/workbook";
import { parseCsv } from "@/lib/domain/csv";
import { uploadExt } from "@/lib/domain/uploadFiles";
import { previewOf, type SheetPreview } from "@/lib/domain/sheetPreview";

// A kept sheet paper (#651 keeps .xlsx / .csv on a recording) read for the Log's paper viewer: the same check as the
// file itself (readUpload: whom sees the Log or records papers), then each sheet as text (lib/domain/sheetPreview.ts).

export type PaperPreview = { sheets: SheetPreview[] } | { error: string };

const HEADERS = { "Cache-Control": "private, no-store" };

export async function servePaperPreview(name: string): Promise<Response> {
  const ext = uploadExt(name);
  const bytes = [".xlsx", ".xlsm", ".csv", ".xls"].includes(ext) ? await readUpload("papers", name) : null;
  if (!bytes) return Response.json({ error: "Not found" }, { status: 404, headers: HEADERS });
  try {
    if (ext === ".csv") return Response.json({ sheets: [previewOf(name, parseCsv(bytes.toString("utf8")))] } satisfies PaperPreview, { headers: HEADERS });
    const book = await readWorkbook(bytes);
    return Response.json({ sheets: book.names.map((n) => previewOf(n, textGridOf(book, n))) } satisfies PaperPreview, { headers: HEADERS });
  } catch (e) {
    const error = e instanceof WorkbookRefused ? e.message : "The file could not be read as a sheet: download it to open it in Excel.";
    return Response.json({ error } satisfies PaperPreview, { status: 422, headers: HEADERS });
  }
}
