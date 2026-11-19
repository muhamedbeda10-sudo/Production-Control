import "server-only";
import { printableSheets, type PrintableSheet } from "./files";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { PDF_COLUMNS, PDF_ROWS, pdfNameOf } from "@/lib/domain/reportPdf";
import { isTotalRow } from "@/lib/domain/sheetLayout";
import { reportPdfBytes, type ReportSheet } from "@/lib/pdf/report";

// A sheet of the person's own — one the assistant made, or one they attached
// — as a PDF report: every sheet of the file as a table under the company
// header (lib/pdf/report.ts), made when it is asked for, from the file as it
// is kept. Nothing more is stored.

/** A sheet's closing Total row — its last, read — apart from its rows. */
function sheetOf(s: PrintableSheet): ReportSheet {
  const last = s.rows.at(-1);
  const foot = last && s.rows.length === s.total && isTotalRow(last) ? last : null;
  const cut = (r: string[]) => (r.length > PDF_COLUMNS ? r.slice(0, PDF_COLUMNS) : r);
  // a sheet dressed as a table of the app prints as one: its bands over the heads, every value centred, its tones
  const bands = s.bands.filter((b) => b.from < PDF_COLUMNS).map((b) => ({ ...b, span: Math.min(b.span, PDF_COLUMNS - b.from) }));
  return {
    name: s.sheet, header: cut(s.header), rows: (foot ? s.rows.slice(0, -1) : s.rows).map(cut), foot: foot && cut(foot), count: s.total - (foot ? 1 : 0),
    ...(bands.length > 0 && { bands, centered: true }),
    // (a closing Total row's own fill is no tone)
    ...(s.tones.length > 0 && { tones: s.tones.filter((t) => t.column < PDF_COLUMNS && !(foot && t.row === s.rows.length - 1)) }),
  };
}

/** The file as a PDF and the name it downloads under — null when there is no
 *  such file of theirs, or it is not a sheet. */
export async function filePdf(userId: number, id: number): Promise<{ name: string; data: Uint8Array<ArrayBuffer> } | null> {
  const f = await printableSheets(userId, id, PDF_ROWS);
  if (!f) return null;
  const sheets = f.sheets.map(sheetOf);
  const columns = Math.max(0, ...f.sheets.map((s) => s.header.length));
  // the rows the file holds — each sheet's Total row not counted, as the assistant's answer counts them
  const all = sheets.reduce((n, s) => n + s.count, 0);
  const drawn = sheets.reduce((n, s) => n + s.rows.length, 0);
  const total = formatNumber(all);
  const sub = [f.title[1], sheets.length > 1 ? `${sheets.length} sheets` : "", `${total} rows`, `made ${formatDateTime(f.createdAt)}`].filter(Boolean).join(" · ");
  const data = await reportPdfBytes({
    // the file's own title when it has one, else its name
    title: f.title[0] ?? f.name.replace(/\.(xlsx|xls|csv)$/i, ""),
    sub,
    note: [
      all > drawn ? `This PDF carries the first ${formatNumber(drawn)} of ${total} rows.` : "",
      columns > PDF_COLUMNS ? `It carries the first ${PDF_COLUMNS} of ${columns} columns.` : "",
    ].filter(Boolean).concat(all > drawn || columns > PDF_COLUMNS ? ["Download the Excel file for all of them."] : []).join(" ") || undefined,
    sheets,
  });
  return { name: pdfNameOf(f.name), data };
}
