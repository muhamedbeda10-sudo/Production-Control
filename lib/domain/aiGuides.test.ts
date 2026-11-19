import { describe, expect, it } from "vitest";
import { AI_GUIDE_NAMES, guideBlock, guidesIn, isGuideName, tableBlock, tablesIn, tablesInSql } from "./aiGuides";

describe("the assistant's guides", () => {
  it("are every part but core", () => {
    expect(AI_GUIDE_NAMES).toEqual(["planning", "floor", "material", "reports", "automation", "admin"]);
    expect(isGuideName("core")).toBe(false);
    expect(isGuideName("floor")).toBe(true);
    expect(isGuideName(undefined)).toBe(false);
  });
  it("are found again in what was sent, by their tag", () => {
    const sent = [`Rows…\n\n${guideBlock("planning", "rules")}`, guideBlock("floor", "more"), '<guide name="nonsense">x</guide>'];
    expect([...guidesIn(sent)]).toEqual(["planning", "floor"]);
    expect(guidesIn(["no guide here"]).size).toBe(0);
  });
});

describe("table definitions in the chat", () => {
  it("are tagged and found again by name", () => {
    expect([...tablesIn([tableBlock("MasterOrder", "model MasterOrder {}"), tableBlock("HandoverEntry", "x")])]).toEqual(["MasterOrder", "HandoverEntry"]);
  });
  it("a query names the known tables it double-quotes, once each, in order", () => {
    const known = new Set(["MasterOrder", "HandoverEntry", "Machine"]);
    const sql = 'SELECT m."mo", SUM(h."qty") FROM "HandoverEntry" h JOIN "MasterOrder" m ON m."mo" = h."mo" JOIN "HandoverEntry" x ON true JOIN file_1 f ON true';
    expect(tablesInSql(sql, known)).toEqual(["HandoverEntry", "MasterOrder"]);
    // an unquoted name or a column of the same spelling as no table is not one
    expect(tablesInSql("SELECT * FROM Machine", known)).toEqual([]);
  });
});
