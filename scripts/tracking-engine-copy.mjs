// Copies the planning sheet's Engine.gs into lib/tracking/engine.js — the app's tracking engine is that file, verbatim,
// so the sheet (sandbox) and the app compute with one logic. Run after a rule changes in Engine.gs:
//   node scripts/tracking-engine-copy.mjs <path to Engine.gs>
// (the working copy is /mnt/project-files/sheets/production-tracking/apps-script/Engine.gs; git copy: the planning-
// repo, 85_Production_Tracking_Sheet/apps-script/Engine.gs). The engine's VER is printed; the tests pin its numbers.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const src = process.argv[2];
if (!src) { console.error("usage: node scripts/tracking-engine-copy.mjs <Engine.gs>"); process.exit(1); }
const body = readFileSync(src, "utf8").replace(/^if \(typeof module !== 'undefined'\) module\.exports = ENG;\s*$/m, "");
const ver = /var VER = '([^']+)'/.exec(body)?.[1];
if (!/^var ENG = \(function/m.test(body) || !ver) { console.error("not the tracking Engine.gs (no ENG or VER)"); process.exit(1); }
const head = `// THE TRACKING ENGINE — a verbatim copy of the planning sheet's Engine.gs (Apps Script), the one place every
// production-tracking number is computed (app cutover from the sheet, Beda 09-12: same concept, same numbers).
// Do not edit it here: a rule changes in Engine.gs (with its decision row), then this file is copied again with
// scripts/tracking-engine-copy.mjs, so the sheet (a sandbox now) and the app never hold two logics.
/* eslint-disable */
`;
writeFileSync(new URL("../lib/tracking/engine.js", import.meta.url), head + body.trimEnd() + "\n\nexport { ENG };\n");
console.log(`lib/tracking/engine.js <- ${src} (VER ${ver})`);

// The popups (D202): Report.gs beside it holds rsNoteOf_ + rsDetNote_, copied as is into lib/tracking/notes.js.
const report = readFileSync(new URL("Report.gs", new URL(`file://${resolve(src)}`)), "utf8");
const a = report.indexOf("function rsNoteOf_(sr, k)"), b = report.indexOf("// The next rsShow_ writes views again");
if (a < 0 || b < a) { console.error("Report.gs: rsNoteOf_ / rsDetNote_ not found"); process.exit(1); }
const notesHead = `// The popups of the report's numbers (D202): a Sources block or an MO of the Details tab as a short card. Copied as is
// from the sheet's Report.gs (rsNoteOf_, rsDetNote_), so the app's popups say what the sheet's cell notes say.
// Regenerate with scripts/tracking-engine-copy.mjs when Report.gs changes these functions.
/* eslint-disable */
`;
const notesFoot = `
/** The popup of a link to row k of the Sources (gid 900119) or Details (900118) view; '' for any other. */
export function linkNote(gid, k, src, det) {
  if (gid === 900119) return src && src[k] ? rsNoteOf_(src, k) : '';
  if (gid !== 900118 || !det) return '';
  while (k >= 0 && det[k] && det[k][0] !== 'M' && det[k][0] !== 'E') k--; // a component's done cell: its MO's card
  if (k < 0 || !det[k] || det[k][0] !== 'M') return '';
  return rsDetNote_(det, k);
}
export { rsNoteOf_, rsDetNote_ };
`;
writeFileSync(new URL("../lib/tracking/notes.js", import.meta.url), notesHead + report.slice(a, b) + notesFoot);
console.log("lib/tracking/notes.js <- Report.gs (rsNoteOf_, rsDetNote_)");
