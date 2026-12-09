// Copies the planning sheet's Engine.gs into lib/tracking/engine.js — the app's tracking engine is that file, verbatim,
// so the sheet (sandbox) and the app compute with one logic. Run after a rule changes in Engine.gs:
//   node scripts/tracking-engine-copy.mjs <path to Engine.gs>
// (the working copy is /mnt/project-files/sheets/production-tracking/apps-script/Engine.gs; git copy: the planning-
// repo, 85_Production_Tracking_Sheet/apps-script/Engine.gs). The engine's VER is printed; the tests pin its numbers.
import { readFileSync, writeFileSync } from "node:fs";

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
