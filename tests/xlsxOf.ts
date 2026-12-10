import ExcelJS from "exceljs";

/** A small .xlsx made in the test: each sheet's rows from A1 (a date is written as a date cell), or a sheet
 *  set up by hand (formulas, merges, number formats). */
export async function xlsxOf(sheets: Record<string, unknown[][] | ((ws: ExcelJS.Worksheet) => void)>): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    if (typeof rows === "function") rows(ws);
    else for (const r of rows) ws.addRow(r);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
