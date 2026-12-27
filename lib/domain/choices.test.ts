import { describe, expect, it } from "vitest";
import { bomChoices, choicesOf, choicesWord } from "./choices";

const known = new Set(["500 kVA", "1000 kVA", "Doors, main", "Doors", "Case"]);

describe("several choices in one word of the address", () => {
  it("reads one choice, as the older links name it", () => expect(choicesOf("500 kVA", known)).toEqual(["500 kVA"]));
  it("reads several, each once", () => expect(choicesOf("500 kVA,Case,Case", known)).toEqual(["500 kVA", "Case"]));
  it("keeps a choice that holds a comma whole", () => expect(choicesOf(choicesWord(["Doors, main", "Doors"]), known)).toEqual(["Doors, main", "Doors"]));
  it("keeps what no row has now, so the list never widens by itself", () => {
    expect(choicesOf("800 kVA,Case", known)).toEqual(["800 kVA", "Case"]);
    expect(choicesOf("", known)).toEqual([]);
  });
});

describe("bomChoices", () => {
  it("counts the rows of each BoM in the order of their numbers, a row without one left out", () => {
    expect(bomChoices([{ bom: "14003E11M11" }, { bom: "" }, { bom: "9001" }, { bom: "14003E11M11" }]).map((c) => [c.value, c.count])).toEqual([["9001", 1], ["14003E11M11", 2]]);
  });
});
