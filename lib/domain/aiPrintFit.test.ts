import { describe, expect, it } from "vitest";
import { PRINT_LANDSCAPE_WIDTH, PRINT_MIN_ZOOM, PRINT_PORTRAIT_WIDTH, printFit, printZoom } from "./aiPrintFit";

describe("printZoom", () => {
  it("leaves a sheet that fits the page as it is", () => {
    expect(printZoom(400, PRINT_PORTRAIT_WIDTH)).toBe(1);
    expect(printZoom(PRINT_PORTRAIT_WIDTH - 2, PRINT_PORTRAIT_WIDTH)).toBe(1);
  });
  it("shrinks a wider sheet just enough, never past the smallest readable size", () => {
    const z = printZoom(1000, PRINT_PORTRAIT_WIDTH);
    expect(z).toBeCloseTo(0.724, 3);
    expect(1000 * z).toBeLessThanOrEqual(PRINT_PORTRAIT_WIDTH - 2);
    expect(printZoom(10_000, PRINT_PORTRAIT_WIDTH)).toBe(PRINT_MIN_ZOOM);
  });
  it("reads a sheet not measured yet as fitting", () => {
    expect(printZoom(0, PRINT_PORTRAIT_WIDTH)).toBe(1);
    expect(printZoom(Number.NaN, PRINT_PORTRAIT_WIDTH)).toBe(1);
  });
});

describe("printFit", () => {
  it("keeps a report of narrow sheets portrait, each at its own size", () => {
    expect(printFit([300, 700], "auto")).toEqual({ landscape: false, width: PRINT_PORTRAIT_WIDTH, zooms: [1, 1] });
    // a little over the page: scaled a little, still portrait
    const fit = printFit([800], "auto");
    expect(fit.landscape).toBe(false);
    expect(fit.zooms[0]).toBeCloseTo(0.905, 3);
  });
  it("turns the report landscape when its widest sheet would print too small", () => {
    const fit = printFit([300, 1100], "auto");
    expect(fit.landscape).toBe(true);
    // the narrow sheet is untouched, the wide one fits the landscape page
    expect(fit.zooms[0]).toBe(1);
    expect(1100 * fit.zooms[1]).toBeLessThanOrEqual(PRINT_LANDSCAPE_WIDTH - 2);
    expect(fit.zooms[1]).toBeGreaterThan(0.89);
    // a sheet the landscape page holds whole is not scaled at all
    expect(printFit([950], "auto")).toEqual({ landscape: true, width: PRINT_LANDSCAPE_WIDTH, zooms: [1] });
  });
  it("prints a report with no sheet portrait", () => {
    expect(printFit([], "auto")).toEqual({ landscape: false, width: PRINT_PORTRAIT_WIDTH, zooms: [] });
  });
  it("lays the page the way the person chose, and fits the sheets to it", () => {
    // a narrow report asked landscape
    expect(printFit([300], "landscape")).toEqual({ landscape: true, width: PRINT_LANDSCAPE_WIDTH, zooms: [1] });
    // a wide one kept portrait is scaled as far as it takes
    const fit = printFit([1100], "portrait");
    expect(fit.landscape).toBe(false);
    expect(1100 * fit.zooms[0]).toBeLessThanOrEqual(PRINT_PORTRAIT_WIDTH - 2);
  });
});
