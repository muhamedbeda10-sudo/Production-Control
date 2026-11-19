// How an AI report's sheets fit the paper — pure, for the print sheet
// (components/AiPrint.tsx) and the sheets themselves
// (components/AiTableBlock.tsx).
//
// A sheet prints across the whole width of the page, every cell on its one
// line. One that is wider than the page is scaled down just enough to fit;
// when that would make it hard to read on a portrait page, the report prints
// landscape instead, where the same sheet needs less scaling or none — unless
// the person chose the page's direction in the print dialog. The
// widths are the narrowest a paper gives (A4 portrait, Letter landscape), the
// print sheet's side margins off, so a sheet fits whichever of the two papers
// the print dialog is set to — on the wider one it simply has more room.

/** The width a portrait page gives a report, in CSS pixels (A4: 210mm, 9mm a side off). */
export const PRINT_PORTRAIT_WIDTH = 726;
/** The width a landscape page gives a report, in CSS pixels (Letter: 11in, 9mm a side off). */
export const PRINT_LANDSCAPE_WIDTH = 988;
/** A sheet is never scaled below this — past it the text cannot be read. */
export const PRINT_MIN_ZOOM = 0.35;
/** A sheet scaled below this on a portrait page turns the report landscape. */
const PRINT_LANDSCAPE_BELOW = 0.8;

/** How far a sheet of this natural width shrinks to fit a page of that width
 *  (1 = as it is). A pixel is kept back for the frame's border. */
export function printZoom(naturalWidth: number, pageWidth: number): number {
  if (!(naturalWidth > 0) || !(pageWidth > 0)) return 1;
  const zoom = (pageWidth - 2) / naturalWidth;
  return Math.min(1, Math.max(PRINT_MIN_ZOOM, Math.floor(zoom * 1000) / 1000));
}

/** Which way the page lies: by the report's widest sheet, or as the person chose. */
export const AI_PRINT_PAGES = ["auto", "portrait", "landscape"] as const;
export type AiPrintPage = (typeof AI_PRINT_PAGES)[number];

/** How a report prints, from the natural widths of its sheets: landscape
 *  when the person asked for it, or — left to the report — when its widest
 *  sheet would be scaled too small on a portrait page; and each sheet's
 *  scale on the page chosen. */
export function printFit(naturalWidths: readonly number[], page: AiPrintPage): { landscape: boolean; width: number; zooms: number[] } {
  const widest = Math.max(0, ...naturalWidths.filter((w) => w > 0));
  const landscape = page === "auto" ? printZoom(widest, PRINT_PORTRAIT_WIDTH) < PRINT_LANDSCAPE_BELOW : page === "landscape";
  const width = landscape ? PRINT_LANDSCAPE_WIDTH : PRINT_PORTRAIT_WIDTH;
  return { landscape, width, zooms: naturalWidths.map((w) => printZoom(w, width)) };
}
