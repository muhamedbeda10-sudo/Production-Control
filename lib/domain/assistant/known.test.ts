import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KNOWN_FILES, knownBy, knownOf, plain } from "./known";
import { READY, readyFor } from "./ready";

const all = Object.entries(KNOWN_FILES).flatMap(([file, kind]) => knownOf(readFileSync(file, "utf8"), kind));
const best = (asked: string) => knownBy(asked, all)[0];

describe("what the app knows of itself", () => {
  it("its documents are there and go into the image", () => {
    const image = readFileSync(".dockerignore", "utf8").split("\n");
    for (const f of Object.keys(KNOWN_FILES)) { expect(existsSync(f), f).toBe(true); expect(image, f).toContain(`!${f}`); }
    expect(image).not.toContain("docs"); // a folder left out whole gives none of its files back
  });
  it("each document gives pieces with a name and words, none about who builds the app", () => {
    for (const [file, kind] of Object.entries(KNOWN_FILES)) expect(knownOf(readFileSync(file, "utf8"), kind).length, file).toBeGreaterThan(5);
    for (const k of all) {
      expect(k.term, k.text).not.toBe("");
      expect(`${k.term} ${k.text}`).not.toMatch(/\bADR\b|#\d{3}|\.tsx?\b|\bBeda\b|\]\(/);
    }
  });
  it("keeps the sentences whole and gives no name without its meaning", () => {
    const text = all.map((k) => k.text).join("\n");
    for (const w of ["Ctrl+K", "Bottom cover assy", "pressed after their punch", "there are no roles"]) expect(text).toContain(w);
    for (const k of all) expect(k.text.length, k.term).toBeGreaterThan(20);
    expect(all.find((k) => k.term === "Made")!.text).toMatch(/last missing piece/);
    expect(text).not.toMatch(/Management report|Plan Tracker's|Executive overview|1890 x 930/);
  });
  it.each([
    ["late order", /^Delayed$|late/i], ["delays", /^Delay/], ["stuck", /^Stopped$/], ["missing papers", /paper|Missing/i], ["parts map", /^Parts map$/],
    ["order", /^MO$|Order/], ["meter boxes", /Meter box/i], ["routing", /Routing/], ["painted not sent out", /Handover|MTR|Closing|Waiting/], ["achieve", /achieve/i],
  ])("%s finds it among the first three", (q, name) => { expect(knownBy(q, all, 3).some((k) => name.test(k.term))).toBe(true); });
  it("finds the piece that answers", () => {
    expect(best("machine usual day").term).toMatch(/usual day/);
    expect(best("will be late")).toMatchObject({ kind: "rule" });
    expect(best("MTR").term).toBe("MTR");
    expect(best("department achieved").text).toMatch(/target/);
    expect(best("Handover page")).toMatchObject({ kind: "page", term: expect.stringMatching(/handover/i) });
    expect(knownBy("the of what", all)).toEqual([]);
    expect(knownBy("zebra", all)).toEqual([]);
  });
  it("stays short, whatever is asked", () => {
    for (const q of ["order", "paper stage component order day", "target"]) expect(knownBy(q, all).reduce((n, k) => n + k.text.length, 0)).toBeLessThan(8000);
  });
  it("reads a table by its heads, a rule by its name and a word by its line", () => {
    expect(knownOf("## Rules\n\n| No. | Rule | State |\n|---|---|---|\n| R1 | Ready = done before (`a/b.ts`) | in use |", "rule")).toEqual([{ term: "Ready", also: "Rules", kind: "rule", text: "Rule: Ready = done before" }]);
    expect(knownOf("## Words\n\n**Kit**:\nAll parts of one unit (ADR 0001).\n_Avoid_: set", "word")).toMatchObject([{ term: "Kit", text: "All parts of one unit." }]);
    expect(plain("see [the page](x.md) and `lib/a.ts`")).toBe("see the page and");
  });
});

describe("the questions that stand ready", () => {
  it("three for each page, whole, the narrower view first", () => {
    for (const r of READY) { expect(new Set(r.ask).size).toBe(3); for (const q of r.ask) expect(q.length).toBeLessThan(45); }
    expect(readyFor("/admin/library?table=targets")).not.toEqual(readyFor("/admin/library"));
    expect(readyFor("/plans?view=week&line=TR")).not.toEqual(readyFor("/plans"));
    expect(readyFor("/reports/checks")).not.toEqual(readyFor("/reports/production"));
    expect(readyFor("/orders", 2)).toEqual(readyFor("/records", 1));
    expect(readyFor("/nowhere")).toEqual(readyFor("/today"));
  });
});
