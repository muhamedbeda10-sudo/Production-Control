import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { COUNTED, MTR_GONE, counted, fromRows, toRows, voidedCells, type InputRow } from "@/lib/tracking/inputs";
import { readInputsFile } from "@/lib/tracking/numberLock";
import { settingsOfTables, tablesOfSettings } from "@/lib/tracking/plantSettings";
import type { TrackInputs } from "@/lib/tracking/engine";

// One rule for every reader of TrackRow (Codex's third review of the MTR sync, D224): a row with origin MTR_GONE
// ("sheet-gone", an MTR row the MTR sheet no longer has) is kept but never counted, and a voided row (H4) is read as
// blank cells. The rule lives in lib/tracking/inputs.ts only: COUNTED (a Prisma `where`), counted() and fromRows().

const ROOT = path.resolve(__dirname, "..");
const SOURCE_DIRS = ["app", "lib", "scripts", "components", "proxy.ts"];
const READ = /\.trackRow\.(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy)\(/g;

function sources(p: string): string[] {
  const full = path.join(ROOT, p);
  let entries;
  try {
    entries = readdirSync(full, { withFileTypes: true });
  } catch {
    return /\.(ts|tsx|mts|mjs|js)$/.test(p) ? [p] : [];
  }
  return entries.flatMap((e) => {
    const rel = path.join(p, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") || e.name === "dist" ? [] : sources(rel);
    return /\.(ts|tsx|mts|mjs|js)$/.test(e.name) && !/\.test\.|\.generated\./.test(e.name) ? [rel] : [];
  });
}

/** The call's text, up to its closing parenthesis. */
function callAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

/** Every read of TrackRow in the app's code: where it is, its call, and the two lines above it. */
const READERS = SOURCE_DIRS.flatMap(sources).flatMap((file) => {
  const text = readFileSync(path.join(ROOT, file), "utf8");
  return [...text.matchAll(READ)].map((m) => {
    const line = text.slice(0, m.index).split("\n").length;
    const above = text.split("\n").slice(Math.max(0, line - 3), line - 1).join("\n");
    return { at: `${file}:${line}`, call: callAt(text, m.index! + m[0].length - 1), above };
  });
});

describe("every reader of TrackRow counts as the engine does", () => {
  it("finds the readers (the scan itself works)", () => {
    expect(READERS.length).toBeGreaterThanOrEqual(13);
    // all of them there today, the "No production" tick's (#269), the Parts Map's writer (#268) and the delay notes' (#511) and their record (#1006), a quantity said right (#1257), the month and week plans the comparison script (#1281) the side panel's figure (#1349) and the day tree's verdicts (#1398)
    expect(READERS.every((r) => /^(lib\/server\/(tracking|planViews|zeroPapers|partsMap|managementReport|delays|dataQuality|facts|panel\/figure)|scripts\/compare-pages)\.ts:/.test(r.at))).toBe(true);
  });

  // a new reader fails here until it spreads COUNTED, names its origins, or says why it takes every origin
  it.each(READERS)("$at: COUNTED, its origins named, or `// every origin:`", ({ call, above }) => {
    const ok = /\bCOUNTED\b/.test(call) || /\borigin:/.test(call) || /\/\/ every origin:/.test(above);
    expect(ok, call).toBe(true);
  });

  // one reader is raw SQL, for its speed (#1314): the engine's inputs, which leave the gone rows out by the same MTR_GONE
  // (tests/factsDb.test.ts reads a set with a gone and a voided row back through it)
  it("the app's code reads TrackRow with no raw SQL but the inputs' own, which says COUNTED's rule (raw SQL would pass round it)", () => {
    const raw = SOURCE_DIRS.flatMap(sources).flatMap((f) => [...readFileSync(path.join(ROOT, f), "utf8").matchAll(/\$queryRaw[\s\S]{0,400}"TrackRow"[^`]*`/g)].map((m) => [f, /"origin" <> \$\{MTR_GONE\}/.test(m[0])]));
    expect(raw).toEqual([["lib/server/tracking.ts", true]]);
  });

  it("COUNTED and counted() are the one rule: a gone row out, every other origin in", () => {
    expect(COUNTED).toEqual({ origin: { not: MTR_GONE } });
    expect(MTR_GONE).toBe("sheet-gone");
    expect([counted({ origin: "sheet" }), counted({ origin: "app" }), counted({}), counted({ origin: null }), counted({ origin: MTR_GONE })]).toEqual([true, true, true, true, false]);
  });
});

/** A gone MTR row and a voided log row added to a real inputs set: the engine must see the set unchanged except the
 *  voided row, which is blank in its place. */
function withGoneAndVoided(inp: TrackInputs): { rows: InputRow[]; meta: ReturnType<typeof toRows>["meta"]; want: TrackInputs } {
  const { meta, rows } = toRows(inp);
  const lastMtr = Math.max(...rows.filter((r) => r.tab === "mtr").map((r) => r.rowNo));
  const lastLog = Math.max(...rows.filter((r) => r.tab === "log").map((r) => r.rowNo));
  const goneCells = inp.mtr[0];
  const voided = [...inp.log[inp.log.length - 1]];
  const extra: InputRow[] = [
    { tab: "mtr", rowNo: lastMtr + 1, cells: goneCells, origin: MTR_GONE },
    { tab: "log", rowNo: lastLog + 1, cells: voided, origin: "app", voidedAt: "2026-12-10T05:00:00.000Z" },
  ];
  return { meta, rows: [...rows, ...extra], want: { ...inp, log: [...inp.log, voidedCells(voided)] } };
}

const FIXTURE = path.join(ROOT, "tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const fixture = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(FIXTURE)).toString("utf8"));

describe("the readers that load rows for the engine", () => {
  it("fromRows (the app's loadInputs): a gone row left out, a voided row blank in its place", () => {
    const inp = fixture();
    const { meta, rows, want } = withGoneAndVoided(inp);
    expect(fromRows(meta, rows, inp.settings)).toEqual(want);
    expect(fromRows(meta, rows, inp.settings).mtr).toHaveLength(inp.mtr.length);
  });

  it("the number lock's export file ({ meta, rows, settingsRows }, .json and .json.gz) reads as the app does", () => {
    const inp = fixture(), { meta, rows, want } = withGoneAndVoided(inp);
    const settingsRows = tablesOfSettings(inp.settings); // the settings tables' rows, as DEPLOY.md exports them (ADR 0083)
    const dir = mkdtempSync(path.join(tmpdir(), "track-readers-"));
    const json = path.join(dir, "in.json"), gz = path.join(dir, "in.json.gz");
    const body = JSON.stringify({ meta, rows, settingsRows });
    writeFileSync(json, body);
    writeFileSync(gz, gzipSync(body));
    const asApp = { ...want, settings: settingsOfTables(settingsRows) };
    expect(readInputsFile(json)).toEqual(asApp);
    expect(readInputsFile(gz)).toEqual(asApp);
  });

  it("DEPLOY.md's export for the number lock carries origin and voidedAt, so fromRows applies the rule", () => {
    const line = readFileSync(path.join(ROOT, "DEPLOY.md"), "utf8").split("\n").find((l) => l.includes("json_build_object('tab',tab"));
    expect(line).toBeDefined();
    expect(line).toContain("'origin',origin");
    expect(line).toContain(`'voidedAt',\\"voidedAt\\"`);
  });
});
