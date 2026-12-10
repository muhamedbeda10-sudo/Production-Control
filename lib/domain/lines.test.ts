import { describe, expect, it } from "vitest";
import { DEFAULT_LINE, LINE_LABEL, PRODUCT_LINES, SHOP_LINES, hrefWithLine, lineSwitchHref, pinnedLine, isProductLine, isBoxLine, lineParam, resolveLine, shopOf, trackerFamilyHref } from "./lines";

describe("the meter boxes, a line of their own (ADR 0026)", () => {
  it("are built in the box shop with the panels: one attendance, one capacity setup, one set of machines", () => {
    expect(SHOP_LINES).toEqual(["TR", "LV"]);
    expect(PRODUCT_LINES.map(shopOf)).toEqual(["TR", "LV", "LV"]);
    expect(PRODUCT_LINES.filter(isBoxLine)).toEqual(["LV", "MB"]);
  });
  it("send an old Plan Tracker link that picked them by family to their line, the rest of the address kept", () => {
    expect(trackerFamilyHref({ family: "MB", month: "October 2026", line: "LV" })).toBe("/tracker?month=October+2026&line=MB");
    expect(trackerFamilyHref({ family: "USS", line: "LV" })).toBe("/tracker?line=LV");
    expect(trackerFamilyHref({ family: "PNL", status: "open" })).toBe("/tracker?status=open&line=LV");
    expect(trackerFamilyHref({ family: ["mb", "x"], view: "weekly" })).toBe("/tracker?view=weekly&line=MB");
  });
});

describe("product lines — transformers, LV panels and meter boxes, never mixed", () => {
  it("knows exactly three lines, transformers first (ADR 0026)", () => {
    expect(PRODUCT_LINES).toEqual(["TR", "LV", "MB"]);
    expect(LINE_LABEL.MB).toBe("Meter Boxes");
    expect(DEFAULT_LINE).toBe("TR");
    expect(LINE_LABEL.LV).toBe("LV Panels");
  });

  it("tells a line from anything else", () => {
    expect(isProductLine("TR")).toBe(true);
    expect(isProductLine("LV")).toBe(true);
    expect(isProductLine("MB")).toBe(true);
    expect(isProductLine("lv")).toBe(false);
    expect(isProductLine("")).toBe(false);
    expect(isProductLine(null)).toBe(false);
  });

  it("reads a line off a form or an address however it was spelled", () => {
    expect(resolveLine("lv")).toBe("LV");
    expect(resolveLine(" TR ")).toBe("TR");
  });

  it("lands on transformers when the value is missing or unknown — a screen has to land somewhere", () => {
    expect(resolveLine(undefined)).toBe("TR");
    expect(resolveLine("")).toBe("TR");
    expect(resolveLine("panels")).toBe("TR");
    expect(resolveLine(42)).toBe("TR");
  });


  it("reads the line an address names, and nothing else", () => {
    expect(lineParam("LV")).toBe("LV");
    expect(lineParam(" tr ")).toBe("TR");
    expect(lineParam(undefined)).toBeNull();
    expect(lineParam("")).toBeNull();
    expect(lineParam("panels")).toBeNull();
    expect(lineParam(["LV"])).toBeNull();
  });

  it("puts the line into an address, keeping its query and fragment", () => {
    expect(hrefWithLine("/tracker", "LV")).toBe("/tracker?line=LV");
    expect(hrefWithLine("/handover?q=MO%2F1", "LV")).toBe("/handover?q=MO%2F1&line=LV");
    expect(hrefWithLine("/orders?line=LV", "TR")).toBe("/orders?line=TR");
    expect(hrefWithLine("/material?view=x#row", "LV")).toBe("/material?view=x&line=LV#row");
  });
});

describe("screens pinned to one line", () => {
  it("names the transformers' and the panels' own screens", () => {
    expect(pinnedLine("/import")).toBeNull();
    // the material sheet is the transformers' — the panels consume as their BOM says
    expect(pinnedLine("/material")).toBe("TR");
    // the Floor pages left the app (D213): their addresses pin nothing (they open the Plan Tracker)
    expect(pinnedLine("/worklist/cut")).toBeNull();
    expect(pinnedLine("/worklist/punching")).toBeNull();
    expect(pinnedLine("/tracker")).toBeNull();
  });
});

describe("the line switch — the other line fresh, the tracker's view kept (UI-1)", () => {
  it("keeps the Weekly view on the Plan Tracker only", () => {
    expect(lineSwitchHref("/tracker", "LV", "weekly")).toBe("/tracker?view=weekly&line=LV");
    expect(lineSwitchHref("/tracker", "TR", null)).toBe("/tracker?line=TR");
    expect(lineSwitchHref("/tracker", "TR", "monthly")).toBe("/tracker?line=TR");
    expect(lineSwitchHref("/orders", "LV", "weekly")).toBe("/orders?line=LV");
  });
});
