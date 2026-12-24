"use client";

import type { WorkbookSheet } from "@/lib/excel/workbook";

/** What a sheet carries past its name and rows: its own style, and its dress as a table of the app (bands, tones). */
export type SheetExtras = Omit<WorkbookSheet, "name" | "rows">;

/** Writes the rows to an .xlsx in the house style (lib/excel/workbook.ts) and
 *  hands it to the browser. The writer is loaded on this first call: it is a megabyte, far more than any page it sits on. */
export async function downloadXlsx(rows: Record<string, unknown>[], filename: string, sheetName = "Sheet1", extras: SheetExtras = {}) {
  await downloadWorkbook([{ ...extras, name: sheetName, rows }], filename);
}

/** Writes sheets to one .xlsx in the house style and hands it to the browser. */
export async function downloadWorkbook(sheets: readonly WorkbookSheet[], filename: string) {
  const { workbookBytes, XLSX_TYPE } = await import("@/lib/excel/workbook");
  const made = await workbookBytes(sheets);
  if (!made.ok) throw new Error(made.error);
  const url = URL.createObjectURL(new Blob([made.data], { type: XLSX_TYPE }));
  const a = document.createElement("a");
  a.href = url;
  a.download = /\.xlsx$/i.test(filename) ? filename : `${filename}.xlsx`;
  a.click();
  // the download has its bytes once the click is handled
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
