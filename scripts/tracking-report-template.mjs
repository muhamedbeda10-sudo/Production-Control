// Makes the template of the report Excel file (data/tracking/report-template.xlsx) from an Excel export of the planning
// sheet's report file (Code.gs makeReportFile_), so the app's file has the very tabs, look, pickers, charts and formulas
// of the sheet's (Beda 09-12 13:07: 'the same format as Excel'). Run again when the sheet's report layout changes:
//   node scripts/tracking-report-template.mjs <ATC_Daily_Production_Report_....xlsx>
// What is taken out: the cell notes (stale MO cards; they cannot follow the pickers), the hidden store ('Report Rows')
// and the search helper ('Search Rows') rows: lib/tracking/excelReport.ts writes all three again from the app's data.
import { readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";

const src = process.argv[2];
if (!src) { console.error("usage: node scripts/tracking-report-template.mjs <report file .xlsx>"); process.exit(1); }
const zip = await JSZip.loadAsync(readFileSync(src));
const text = (p) => zip.file(p).async("string");

// tab name -> its worksheet part
const wb = await text("xl/workbook.xml"), rels = await text("xl/_rels/workbook.xml.rels");
const target = Object.fromEntries([...rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
const sheets = Object.fromEntries([...wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)].map((m) => [m[1], "xl/" + target[m[2]].replace(/^\/?xl\//, "")]));
for (const need of ["Dashboard", "Daily Report", "Report Rows", "Report Index", "Lists", "Search", "Search Rows", "Details", "TX Plan"]) {
  if (!sheets[need]) { console.error(`not the report file: no '${need}' tab`); process.exit(1); }
}

// the notes: each sheet's comments + VML parts, their relationships, the legacyDrawing element and the content types
let notes = 0;
for (const part of Object.values(sheets)) {
  const relPath = part.replace(/worksheets\//, "worksheets/_rels/") + ".rels";
  const rf = zip.file(relPath);
  if (!rf) continue;
  let rx = await rf.async("string");
  const drop = [...rx.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Type="[^"]*\/(comments|vmlDrawing)"[^>]*Target="([^"]+)"[^>]*\/>/g)];
  if (!drop.length) continue;
  for (const m of drop) {
    zip.remove(("xl/" + m[3].replace(/^\.\.\//, "")).replace(/^xl\/\//, "xl/"));
    rx = rx.replace(m[0], "");
    notes++;
  }
  zip.file(relPath, rx);
  zip.file(part, (await text(part)).replace(/<legacyDrawing [^>]*\/>/g, ""));
}
const ct = (await text("[Content_Types].xml")).replace(/<Override [^>]*PartName="\/xl\/comments\d+\.xml"[^>]*\/>/g, "");
zip.file("[Content_Types].xml", ct);

// the store + search helper rows (written again on every export)
for (const tab of ["Report Rows", "Search Rows"]) {
  const x = await text(sheets[tab]);
  zip.file(sheets[tab], x.replace(/<sheetData>[\s\S]*<\/sheetData>|<sheetData\/>/, "<sheetData/>").replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1"/>'));
}

const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
writeFileSync(new URL("../data/tracking/report-template.xlsx", import.meta.url), out);
console.log(`data/tracking/report-template.xlsx <- ${src} (${(out.length / 1e6).toFixed(2)} MB, ${notes} note parts out)`);
