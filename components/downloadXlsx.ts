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
  save(new Blob([made.data], { type: XLSX_TYPE }), /\.xlsx$/i.test(filename) ? filename : `${filename}.xlsx`);
}

/** The server's files made since the page was opened, by their address: a macro being made takes them along (#1367). */
export const madeFiles = new Set<string>();

/** A file the server makes (a report's Excel), handed to the browser once it is made. Answers what went wrong, or null. */
export async function downloadMade(href: string): Promise<string | null> {
  const r = await fetch(href).catch(() => null);
  if (!r) return "The server was not reached. Try again.";
  if (!r.ok || !(r.headers.get("content-type") ?? "").includes("spreadsheet")) return "The file could not be made. Refresh the page and try again.";
  const said = r.headers.get("content-disposition") ?? "", own = /filename\*=UTF-8''([^;]+)/.exec(said)?.[1], name = own ? decodeURIComponent(own) : /filename="([^"]+)"/.exec(said)?.[1] ?? "report.xlsx";
  save(await r.blob(), name);
  madeFiles.add(href);
  return null;
}

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // the download has its bytes once the click is handled
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
