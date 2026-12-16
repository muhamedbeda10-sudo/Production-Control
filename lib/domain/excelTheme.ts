// The app's one Excel theme (Beda 16-12, #1103: his reference file ATC_Daily_Production_Report): its colours and font,
// with no imports, so the browser's Excel buttons (lib/excel/workbook.ts, lib/domain/sheetStyle.ts) take it without the
// reports' code. A report's look (lib/domain/reports/look.ts) starts from it; a definition's `look.excel` changes it.
export const EXCEL_THEME = {
  font: "Poppins",
  size: 10,
  brand: "1A8150",
  brandDark: "093F2E",
  band: "E8F3EC",
  zebra: "F5FAF7",
  rule: "D3E2D9",
  accent: "2DC74D",
  card: "F5FAF7",
  total: "E8F3EC",
} as const;
