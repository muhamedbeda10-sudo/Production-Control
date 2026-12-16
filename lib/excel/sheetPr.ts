import JSZip from "jszip";

/** A sheet's properties in the order the file format asks (CT_SheetPr: tabColor, outlinePr, pageSetUpPr). ExcelJS writes
 *  pageSetUpPr before outlinePr, so a sheet with an outline (summary rows above) and fit-to-page fails Excel's check
 *  ("Load error. Line 2, column 0") and Excel repairs the file; LibreOffice reads it either way. */
const ORDER = ["tabColor", "outlinePr", "pageSetUpPr"];

export function sheetPrInOrder(xml: string): string {
  return xml.replace(/<sheetPr\b([^>]*)>([\s\S]*?)<\/sheetPr>/, (all, attrs: string, inner: string) => {
    const parts = inner.match(/<(\w+)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g) ?? [];
    if (parts.join("") !== inner) return all; // something else inside: leave it as written
    const rank = (p: string) => { const i = ORDER.indexOf(p.match(/^<(\w+)/)![1]); return i < 0 ? ORDER.length : i; };
    return `<sheetPr${attrs}>${[...parts].sort((a, b) => rank(a) - rank(b)).join("")}</sheetPr>`;
  });
}

/** The file with every sheet's properties in order (unchanged bytes when none was out of order). */
export async function fixSheetPr(file: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(file);
  let changed = false;
  for (const path of Object.keys(zip.files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))) {
    const xml = await zip.file(path)!.async("string"), fixed = sheetPrInOrder(xml);
    if (fixed !== xml) { zip.file(path, fixed); changed = true; }
  }
  return changed ? zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }) : file;
}
