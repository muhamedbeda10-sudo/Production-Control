import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, settingsFromLists, type TrackInputs } from "./engine";
import { readInputsFile } from "./numberLock";
import { inputsOfFile } from "./inputs";
import { settingsOfTables, tablesOfSettings } from "./plantSettings";

// ADR 0083 (#629): the Lists tab's settings live in Plant setup's and the library's tables. Through the tables and back,
// the engine counts exactly what it counted from the tab.
const base = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const viaTables = (inp: TrackInputs): TrackInputs => ({ ...inp, settings: settingsOfTables(tablesOfSettings(inp.settings)) });

describe("the plant's settings through Plant setup's and the library's tables (ADR 0083)", () => {
  it("every list comes back in its order: departments, papers, machine names, parts, MTR items, corrections", () => {
    const s = base.settings, t = viaTables(base).settings;
    for (const k of ["depts", "papers", "machines", "txParts", "lvParts", "mtrItems", "routes", "targets", "offDays"] as const) expect(t[k], k).toEqual(s[k]);
    // pieces per unit: one per line + part, in the components' order (the engine keys them, so order is not read)
    const key = (u: { line: string; part: string }) => `${u.line}|${u.part}`;
    expect([...t.perUnit].sort((a, b) => key(a).localeCompare(key(b)))).toEqual(s.perUnit.filter((u) => typeof u.perUnit === "number").sort((a, b) => key(a).localeCompare(key(b))));
  });

  it("an MTR item's pair part comes back (ADR 0108)", () => {
    const s = { ...base.settings, mtrItems: [...base.settings.mtrItems, { item: "hv cable box", part: "Cable Box", set: "HV" }] };
    expect(settingsOfTables(tablesOfSettings(s)).mtrItems).toEqual(s.mtrItems);
  });

  it("the engine's result is the same on every recorded day of the fixture", () => {
    const days = ENG.logDays(base).slice(0, 3);
    for (const rd of days) {
      const a = ENG.computeAll({ ...base, rd, shift: "Shift: Day + Night" }), b = ENG.computeAll({ ...viaTables(base), rd, shift: "Shift: Day + Night" });
      expect(JSON.stringify(b.result)).toEqual(JSON.stringify(a.result));
    }
  }, 30_000); // six engine runs: the CI runner is slower than a laptop (as the other engine-run tests)

  it("an old export's Lists tab is read as the settings", () => {
    const header: (string | number)[] = Array.from({ length: 44 }, () => "h"), row: (string | number)[] = Array.from({ length: 44 }, () => "");
    row[17] = "TX"; row[18] = 23; row[22] = "0000100"; row[28] = "Welding TX"; row[29] = "TR"; row[6] = "Tank"; row[9] = "TX"; row[10] = "Tank"; row[11] = 1;
    const { settings: _s, ...rest } = base;
    const inp = inputsOfFile({ ...rest, lists: [header, row] });
    expect(inp.settings).toEqual(settingsFromLists([header, row]));
    expect(inp.settings).toMatchObject({ targets: [{ line: "TX", target: 23 }], offDays: "0000100", depts: [{ dept: "Welding TX", area: "TR" }], txParts: ["Tank"], perUnit: [{ line: "TX", part: "Tank", perUnit: 1 }] });
  });
});
