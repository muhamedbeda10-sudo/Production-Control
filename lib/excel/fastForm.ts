import JSZip from "jszip";
import { serialOf } from "@/lib/domain/dates";
import { figureOf, isFigure, type FastField, type FastRow } from "@/lib/domain/fastAction";

// The Fast Action Meeting's Excel form (#1443), kept empty in data/forms and filled in for a day. Pure: bytes in, bytes out.

/** The columns of the Fast Action Meeting form; its rows stand in the order of FAST_ROWS from row 4. */
const FAST_COLUMNS: Record<FastField, string> = { target: "F", actual: "G", kva: "H", note: "I", production: "J", action: "K", material: "L", maintenance: "M", quality: "N" };
const FAST_FIRST = 4, FAST_SHEET = "xl/worksheets/sheet1.xml";

/** Values written into cells of a sheet's XML, each cell keeping its own style. The file is filled in as it is: a workbook
 *  library writes a form's fonts and widths anew, and it no longer looks as it was handed out. */
function filled(xml: string, values: Readonly<Record<string, string | number | null>>): string {
  let out = xml;
  for (const [at, v] of Object.entries(values)) {
    const cell = new RegExp(`<c r="${at}"((?: s="\\d+")?)[^>]*?(?:/>|>.*?</c>)`);
    if (!cell.test(out)) throw new Error(`The form has no cell ${at}.`);
    out = out.replace(cell, (_all, style: string) => (v === null || v === "" ? `<c r="${at}"${style}/>`
      : typeof v === "number" ? `<c r="${at}"${style}><v>${v}</v></c>` : `<c r="${at}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlOf(v)}</t></is></c>`));
  }
  return out;
}
/** Words as XML takes them; what it cannot hold is left out. */
const xmlOf = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function fillFastForm(form: Uint8Array, day: string, sheet: readonly FastRow[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(form), values: Record<string, string | number | null> = { [`A${FAST_FIRST}`]: serialOf(day) };
  sheet.forEach((r, i) => {
    for (const [f, col] of Object.entries(FAST_COLUMNS) as [FastField, string][]) values[`${col}${FAST_FIRST + i}`] = isFigure(f) ? figureOf(r.cells[f]) : r.cells[f];
  });
  const xml = await zip.file(FAST_SHEET)!.async("string");
  zip.file(FAST_SHEET, filled(xml, values));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
