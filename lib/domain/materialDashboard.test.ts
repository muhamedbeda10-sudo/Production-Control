import { describe, expect, it } from "vitest";
import {
  EMPTY_MATERIAL_DASH_FILTERS, buildMaterialDashboard, materialQuery, materialRequest, pickSheetVersions, sheetWeight, unitRate,
  utilizationFraction, type MaterialRequest, type SheetLine,
} from "./materialDashboard";

const L = (over: Partial<SheetLine>): SheetLine => ({
  month: "", mo: "SF01/MO/1", soi: "S1", bom: "B1", partCode: "FB-022", partName: "TANK", material: "HR Sheet", thicknessMm: 3, sheetSize: "1220x2440",
  units: 10, sheetsPerUnit: 1, actualPerUnit: null, sheetsUsed: null, weightKg: 100, utilization: null, ...over,
});

const REQ: MaterialRequest = { by: "thickness", filters: EMPTY_MATERIAL_DASH_FILTERS };

describe("utilizationFraction", () => {
  it("reads 0.86 and 86 alike, and nothing as unknown", () => {
    expect(utilizationFraction(0.86)).toBeCloseTo(0.86);
    expect(utilizationFraction(86)).toBeCloseTo(0.86);
    expect(utilizationFraction(null)).toBeNull();
    expect(utilizationFraction(0)).toBeNull();
  });
});

describe("one line's figures", () => {
  it("takes the sheet's weight first, then size × thickness × density, else unknown — never zero", () => {
    expect(sheetWeight(L({ weightKg: 70 }))).toEqual({ kg: 70, source: "sheet" });
    const computed = sheetWeight(L({ weightKg: null, sheetSize: "1000*2000", thicknessMm: 2, material: "Steel" }));
    expect(computed.source).toBe("computed");
    expect(computed.kg).toBeCloseTo(2 * 0.002 * 7850);
    expect(sheetWeight(L({ weightKg: null, sheetSize: "odd" }))).toEqual({ kg: null, source: "unknown" });
  });

  it("uses the nesting's rate, else the BOM's — and says which", () => {
    expect(unitRate(L({ actualPerUnit: 0.8 }))).toEqual({ perUnit: 0.8, source: "actual" });
    expect(unitRate(L({ sheetsUsed: 12, units: 10 }))).toEqual({ perUnit: 1.2, source: "actual" });
    expect(unitRate(L({}))).toEqual({ perUnit: 1, source: "bom" });
  });
});

describe("pickSheetVersions", () => {
  it("reads each MO from one sheet: the living one, else the newest month — older months stay in", () => {
    const { lines, versions } = pickSheetVersions([
      L({ month: "" }),
      L({ month: "August 2026", sheetsPerUnit: 9 }), // an older copy of MO 1: skipped
      L({ month: "July 2026", mo: "SF01/MO/2" }),
      L({ month: "August 2026", mo: "SF01/MO/2", thicknessMm: 5 }), // the newer copy of MO 2 wins, all its lines
      L({ month: "August 2026", mo: "SF01/MO/2", thicknessMm: 6 }),
      L({ month: "July 2026", mo: "SF01/MO/3" }), // only July has it: kept
    ]);
    expect(lines.map((l) => `${l.mo}|${l.month}|${l.thicknessMm}`)).toEqual([
      "SF01/MO/1||3", "SF01/MO/2|August 2026|5", "SF01/MO/2|August 2026|6", "SF01/MO/3|July 2026|3",
    ]);
    expect(versions).toEqual({ livingLines: 1, archivedLines: 3, archivedMonths: ["August 2026", "July 2026"], skippedLines: 2 });
  });
});

describe("buildMaterialDashboard", () => {
  const sheet = [
    // MO 1: two material lines, one nested (actual 0.8/unit), one not (BOM 0.5/unit)
    L({ actualPerUnit: 0.8, sheetsUsed: 8, utilization: 0.75 }),
    L({ thicknessMm: 5, weightKg: 200, sheetsPerUnit: 0.5 }),
    // MO 2: nested over its BOM, utilization 90 written as a percent
    L({ mo: "SF01/MO/2", partCode: "FB-051", partName: "TOP COVER", units: 4, sheetsUsed: 6, utilization: 90 }),
    // MO 3: no weight, no readable size — its tonnes unknown
    L({ mo: "SF01/MO/3", partCode: "FB-051", partName: "TOP COVER", units: 2, weightKg: null, sheetSize: "?", sheetsUsed: 2 }),
    // a blank-MO line: on the plan, under no MO
    L({ mo: "", bom: "B9", units: 1 }),
  ];
  const d = buildMaterialDashboard(sheet, REQ);

  it("reads the nesting whole: plan, nested, variance on the same lines, weighted utilization", () => {
    // BOM: 10 + 5 + 4 sheets of known weight (1000 + 1000 + 400 kg), MO 3's 2 and the blank line's 1 sheet
    expect(d.nesting.planned).toMatchObject({ sheets: 22, kg: 2500, unknownWeightSheets: 2, lines: 5, mos: 3 });
    expect(d.nesting.nested).toMatchObject({ sheets: 16, kg: 1400, unknownWeightSheets: 2, lines: 3, mos: 3 });
    // nested lines only: (8 − 10) + (6 − 4) + (2 − 2) sheets; kg on the weighed ones
    expect(d.nesting.variance).toMatchObject({ sheets: 0, kg: 0, bomSheets: 16, lines: 3 });
    expect(d.nesting.utilization).toBeCloseTo((0.75 * 800 + 0.9 * 600) / 1400);
    expect(d.nesting).toMatchObject({ utilizationKg: 1400, scrapKg: 260, netKg: 1140, unknownUtilKg: 0 });
  });

  it("keeps an unknown utilization unknown — no scrap, no 100 %", () => {
    const x = buildMaterialDashboard([L({ sheetsUsed: 10 })], REQ);
    expect(x.nesting.utilization).toBeNull();
    expect(x.nesting).toMatchObject({ scrapKg: 0, utilizationKg: 0, unknownUtilKg: 1000 });
  });

  it("the detail table adds up to the cards — units once per MO, not once per line", () => {
    expect(d.rowsTotal).toBe(5);
    // one key per line, even where two lines share MO, part and sheet spec (the panels' sheet has no part codes)
    const twins = buildMaterialDashboard([L({ partCode: "", partName: "USS" }), L({ partCode: "", partName: "LSS" })], REQ);
    expect(new Set(twins.rows.map((r) => r.key)).size).toBe(2);
    expect(d.rows.find((r) => r.mo === "SF01/MO/1" && r.thicknessMm === 5)?.rateSource).toBe("bom");
    expect(d.totals).toMatchObject({ bomSheets: d.nesting.planned.sheets, actualSheets: d.nesting.nested.sheets, deltaSheets: d.nesting.variance.sheets, units: 10 + 4 + 2 + 1, mos: 3 });
    // the heaviest BOM first
    expect(d.rows[0]).toMatchObject({ mo: "SF01/MO/1" });
  });

  it("caps the rows sent, the totals still covering them all", () => {
    const x = buildMaterialDashboard(sheet, REQ, { maxRows: 2 });
    expect(x.rows).toHaveLength(2);
    expect(x.rowsTotal).toBe(5);
    expect(x.totals.lines).toBe(5);
  });

  it("narrows everything to the groups picked", () => {
    const t = buildMaterialDashboard(sheet, { ...REQ, filters: { ...EMPTY_MATERIAL_DASH_FILTERS, thicknessMm: 5 } });
    expect(t.nesting.planned).toMatchObject({ sheets: 5, kg: 1000 });
    const p = buildMaterialDashboard(sheet, { ...REQ, filters: { ...EMPTY_MATERIAL_DASH_FILTERS, part: "top cover" } });
    expect(p.nesting.planned.mos).toBe(2);
    // the filter's choices stay the whole sheet's
    expect(p.options.thicknesses).toEqual([3, 5]);
  });

  it("finds the overruns and what to do", () => {
    expect(d.overruns.map((o) => [o.mo, o.deltaSheets, o.deltaKg])).toEqual([["SF01/MO/2", 2, 200]]);
    expect(d.parts.find((p) => p.partCode === "FB-022")).toMatchObject({ item: "TN", bomSheets: 10, actualSheets: 8, lines: 1 });
    expect(d.actions.map((a) => a.target.kind)).toEqual(["material", "material", "filter"]);
  });

  it("each group of the breakdown carries its own filter — a blank one none", () => {
    const x = buildMaterialDashboard([L({}), L({ mo: "SF01/MO/2", material: "" })], { ...REQ, by: "material" });
    expect(x.breakdown.map((b) => [b.key, b.filter])).toEqual(expect.arrayContaining([["HR Sheet", { material: "HR Sheet" }], ["—", null]]));
  });

  it("sums up the coverage once: the shares and the partial verdict", () => {
    expect(d.summary).toEqual({ weightKnown: 4 / 5, utilKnown: 1, partial: true });
    const whole = buildMaterialDashboard([L({ sheetsUsed: 10, utilization: 0.8 })], REQ);
    expect(whole.summary.partial).toBe(false);
  });

  it("reads the panels' sheet partially: no part, no weight, no utilization", () => {
    const lv = [
      L({ partCode: "", partName: "USS", weightKg: null, sheetSize: "1250*2500", thicknessMm: 2, material: "Steel", units: 3, sheetsPerUnit: 2, actualPerUnit: 1.8 }),
      L({ mo: "LV/MO/2", partCode: "", partName: "LSS", weightKg: null, sheetSize: "1250*2500", thicknessMm: 1.5, material: "Steel", units: 1, sheetsPerUnit: 4 }),
    ];
    const x = buildMaterialDashboard(lv, REQ);
    expect(x.nesting.utilization).toBeNull();
    expect(x.coverage).toMatchObject({ lines: 2, nestedLines: 1, utilizationLines: 0, actualRateLines: 1 });
    expect(x.coverage.weight).toEqual({ sheet: 0, computed: 2, unknown: 0 });
  });
});

describe("materialRequest", () => {
  it("opens by thickness with no filter", () => {
    const r = materialRequest({});
    expect(r).toEqual({ by: "thickness", filters: EMPTY_MATERIAL_DASH_FILTERS });
    expect(materialQuery(r, {})).toBe("");
  });

  it("reads the breakdown and the filters, and writes them back", () => {
    const r = materialRequest({ by: "size", thickness: "5", mo: "SF01/MO/1", part: "FB-022" });
    expect(r).toMatchObject({ by: "size", filters: { thicknessMm: 5, mo: "SF01/MO/1", part: "FB-022", material: "" } });
    expect(materialRequest(Object.fromEntries(new URLSearchParams(materialQuery(r, {}))))).toEqual(r);
  });

  it("reads past an older link's view and period", () => {
    expect(materialRequest({ view: "consumption", from: "2026-10-01", to: "2026-10-10", all: "1", days: "30", by: "material" })).toEqual({ by: "material", filters: EMPTY_MATERIAL_DASH_FILTERS });
  });

  it("ignores nonsense", () => {
    expect(materialRequest({ by: "y", thickness: "-3" })).toMatchObject({ by: "thickness", filters: { thicknessMm: null } });
  });
});
