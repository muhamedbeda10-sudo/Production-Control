import type { Workbook } from "exceljs";

// ExcelJS works out a cell's style anew for every cell that holds a style object of its own, though a file has a few
// hundred looks for its tens of thousands of cells: half of the time a long report took to be written. Cells that look
// the same are given one object before the file is written, which ExcelJS then knows (#1423). The file is the same.

/** Before `writeBuffer`: every cell of one look holds one style object. */
export function shareStyles(wb: Workbook): void {
  const looks = new Map<string, object>();
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell({ includeEmpty: true }, (cell) => {
    // a cell with no format of its own takes one from what it holds, so a word, a figure and a date share none
    const look = `${cell.effectiveType}${JSON.stringify(cell.style)}`, had = looks.get(look);
    if (had) cell.style = had; else looks.set(look, cell.style);
  })));
}
