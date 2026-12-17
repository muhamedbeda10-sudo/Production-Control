import { describe, expect, it } from "vitest";
import { isoOf } from "@/lib/domain/dates";
import { mtrCounted, mtrEntries, mtrInPeriod, mtrLive, mtrRunFrom } from "./mtrView";
import { MTR_GONE } from "./inputs";

// The MTR page (#456): the stored rows of the hourly pull, the gone ones marked and added up nowhere.
const D = 46000; // a day serial, as the sheet stores it
const cells = (date: number | string, qty: number | string, soi = "S01360-2") => [date, "Dec 26", soi, "10017E11M11", "Core Frame", "FB-058", "SF01/INT/01689", qty, "Ready", ""];

describe("mtrView", () => {
  const rows = mtrEntries([
    { id: 3, rowNo: 3, cells: cells(D + 1, 4), origin: "sheet" },
    { id: 1, rowNo: 1, cells: cells(D, 2), origin: "sheet" },
    { id: 2, rowNo: 2, cells: cells(D, 5), origin: MTR_GONE },
    { id: 4, rowNo: 4, cells: cells("12/31", 1), origin: "sheet" },
    { id: 5, rowNo: 5, cells: cells(D, "two"), origin: "sheet" },
  ]);

  it("reads each row's day, figures and whether the sheet still has it", () => {
    expect(rows.map((r) => [r.id, r.day, r.qty, r.gone])).toEqual([
      [1, isoOf(D), 2, false], [2, isoOf(D), 5, true], [3, isoOf(D + 1), 4, false], [4, "", 1, false], [5, isoOf(D), null, false],
    ]);
    expect(rows[3].dateText).toBe("12/31");
    expect(rows[0]).toMatchObject({ soi: "S01360-2", product: "Core Frame", mtrNo: "SF01/INT/01689", status: "Ready" });
  });

  it("lists a period newest first; an undated row only with no period", () => {
    expect(mtrInPeriod(rows, isoOf(D), isoOf(D + 1)).map((r) => r.id)).toEqual([3, 5, 2, 1]);
    expect(mtrInPeriod(rows, null, null).map((r) => r.id)).toContain(4);
  });

  it("adds up the live, dated, numeric rows only", () => {
    expect(mtrCounted(rows)).toBe(6);
  });

  it("keeps a voided row with its reason and counts it nowhere (#1135)", () => {
    const [v] = mtrEntries([{ id: 6, rowNo: 6, cells: cells(D, 4), origin: "sheet", voidedAt: new Date(), voidReason: "older batch" }]);
    expect(v).toMatchObject({ voided: "older batch", gone: false });
    expect(mtrLive(v)).toBe(false);
    expect(mtrCounted([...rows, v])).toBe(6);
    expect(rows.filter(mtrLive).map((r) => r.id)).toEqual([1, 3, 4, 5]);
  });
});

describe("where a sync run's rows came from (ADR 0086)", () => {
  it("names n8n's rows, the app's own read and the API's account", () => {
    expect(mtrRunFrom({ source: "body", by: null })).toBe("n8n's rows");
    expect(mtrRunFrom({ source: "sheet", by: null })).toBe("the sheet");
    expect(mtrRunFrom({ source: "api", by: "Hermes" })).toBe("the API (Hermes)");
    expect(mtrRunFrom({ source: "sheet", by: "Hermes" })).toBe("the sheet, asked through the API (Hermes)");
  });
});
