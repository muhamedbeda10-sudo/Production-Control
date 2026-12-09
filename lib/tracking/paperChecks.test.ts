import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { logCells, type LogDraft } from "./intake";
import { delayedExtras, expectedPapers, stageWarnings } from "./paperChecks";

// Paper gaps' content where Beda works (09-12 15:25-15:26, D208), read from the engine's own whole-day result.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0], WHOLE = "Shift: Day + Night";
const before = ENG.computeAll({ ...inp, rd, shift: WHOLE });

describe("papers strip, stage warnings, Delayed MOs lists", () => {
  it("lists the day's expected papers, received or not (Tue 08-12: 4 not received of 26)", () => {
    const chips = expectedPapers(before).flatMap((p) => (["day", "night"] as const).filter((s) => p[s] !== "none").map((s) => `${p.dept}|${p.line}|${s}|${p[s]}`));
    expect(chips.filter((c) => c.endsWith("|missing")).sort()).toEqual([
      "Bending LV/MB|USS|day|missing", "Punching LV/MB|MB|night|missing", "USS/MB Painting|USS|day|missing", "USS/MB Painting|USS|night|missing",
    ]);
    expect(chips.filter((c) => c.endsWith("|ok")).length).toBeGreaterThan(15);
  });

  it("warns on a row that pushes a stage past the stage before it, and only on that row", () => {
    const row = (stage: string, qty: number): LogDraft => ({ date: "2026-12-08", shift: "Day", stage, machine: "", fg: "", part: "IN. D. B", qty, partsNo: "", mo: "16639", bom: "", note: "", sure: true, file: -1 });
    const rows = [row("Welding", 400), row("Cutting", 1)];
    const after = ENG.computeAll({ ...inp, log: [...inp.log, ...rows.map((r) => logCells(r, ""))], rd, shift: WHOLE });
    const w = stageWarnings(before, after, rows, "2026-12-08");
    expect(w[0].join(" ")).toMatch(/^Bending not finished: Bending has [\d,]+ IN\. D\. B on SF01\/MO\/16639/);
    expect(w[1]).toEqual([]);
  });

  it("gives Delayed MOs the two lists Paper gaps held", () => {
    const titles = delayedExtras(before).filter((r) => r[0] === "S").map((r) => String(r[1]));
    expect(titles[0]).toMatch(/SUPPLIED TO AREA 2 WITH NO PAINTING RECORD/);
    expect(titles[1]).toMatch(/^RECORDED BELOW A LATER STAGE/);
  });
});
