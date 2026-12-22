import { describe, expect, it } from "vitest";
import { FILTER_PARAMS, filterParam, filtersOnlyDiffer, queryWith } from "@/lib/domain/filterAddress";

describe("filters in the address (#285)", () => {
  it("names each saved key's parameter, the Dashboard's names kept", () => {
    expect(filterParam("tracker.deptStage")).toBe("stage");
    expect(filterParam("lvtracker.month")).toBe("month");
    expect(filterParam("orders.weekly.q")).toBe("q");
    expect(filterParam("log.line")).toBe("lineOf");
  });

  it("never uses ?line=, the line screens' own parameter, nor the tracker's view / plan / closed", () => {
    const reserved = new Set(["line", "view", "plan", "closed", "day", "family"]);
    for (const params of Object.values(FILTER_PARAMS)) for (const p of Object.values(params)) expect(reserved.has(p)).toBe(false);
  });

  it("tells a move the browser can draw (filters only) from one that needs the server", () => {
    expect(filtersOnlyDiffer("/orders?line=TR", "/orders?line=TR&month=December+2026&q=x")).toBe(true);
    expect(filtersOnlyDiffer("/orders?line=TR", "/orders?line=TR&closed=1&status=all")).toBe(false);
    expect(filtersOnlyDiffer("/orders?line=TR", "/orders?line=LV")).toBe(false);
    expect(filtersOnlyDiffer("/records?day=2026-12-08", "/records?view=attendance&q=x")).toBe(false);
    expect(filtersOnlyDiffer("/records", "/records?kind=att&shift=Night")).toBe(true);
    expect(filtersOnlyDiffer("/records", "/records?output=Cutting")).toBe(false);
  });

  it("sets one filter and keeps the rest of the query; a start value leaves the address", () => {
    expect(queryWith("?view=monthly&line=LV", "status", "all", "")).toBe("?view=monthly&line=LV&status=all");
    expect(queryWith("?line=LV&status=all", "status", "", "")).toBe("?line=LV");
    expect(queryWith("?q=x", "q", "", "")).toBe("");
    // a start that is not empty: "any" is written, the start is not
    expect(queryWith("", "source", "", "closed")).toBe("?source=");
    expect(queryWith("?source=", "source", "closed", "closed")).toBe("");
  });
});

describe("a filter of several choices (Beda 15-12)", () => {
  it("passes every row when empty, else only its choices", async () => {
    const { filterMatch, filterValues } = await import("./filterAddress");
    expect(filterValues("")).toEqual([]);
    expect(filterValues("Cutting|Welding")).toEqual(["Cutting", "Welding"]);
    expect(filterMatch("", "Painting")).toBe(true);
    expect(filterMatch("Cutting", "Cutting")).toBe(true);
    expect(filterMatch("Cutting|Welding", "Welding")).toBe(true);
    expect(filterMatch("Cutting|Welding", "Painting")).toBe(false);
    expect(filterMatch("Cutting", null)).toBe(false);
  });
});
