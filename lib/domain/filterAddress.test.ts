import { describe, expect, it } from "vitest";
import { FILTER_PARAMS, filterFromAddress, filterParam, groupInAddress, historyMode, queryWith } from "@/lib/domain/filterAddress";

const sp = (s: string) => new URLSearchParams(s);

describe("filters in the address (#285)", () => {
  it("names each saved key's group and parameter, the Dashboard's names kept", () => {
    expect(filterParam("tracker.deptStage")).toEqual({ group: "tracker", param: "stage" });
    expect(filterParam("lvtracker.month")).toEqual({ group: "lvtracker", param: "month" });
    expect(filterParam("orders.weekly.q")).toEqual({ group: "orders.weekly", param: "q" });
    expect(filterParam("tracker.nothing")).toBeNull();
    expect(filterParam("plain")).toBeNull();
  });

  it("never uses ?line=, the line screens' own parameter, nor the tracker's view / plan / closed", () => {
    const reserved = new Set(["line", "view", "plan", "closed", "day", "family"]);
    for (const params of Object.values(FILTER_PARAMS)) for (const p of Object.values(params)) expect(reserved.has(p)).toBe(false);
  });

  it("an address naming any filter of a group names them all: one it leaves out is at its start", () => {
    const link = sp("view=monthly&line=TR&month=December 2026");
    expect(groupInAddress("tracker", link)).toBe(true);
    expect(filterFromAddress("tracker.month", link, "")).toBe("December 2026");
    expect(filterFromAddress("tracker.q", link, "")).toBe("");
    expect(groupInAddress("tracker", sp("view=monthly&line=TR"))).toBe(false);
  });

  it("a Dashboard figure opens the Log on its stage", () => {
    const link = sp("day=2026-12-08&stage=Cutting");
    expect(groupInAddress("log", link)).toBe(true);
    expect(filterFromAddress("log.stage", link, "")).toBe("Cutting");
    expect(filterFromAddress("log.shift", link, "")).toBe("");
  });

  it("sets one filter and keeps the rest of the query; a start value leaves the address", () => {
    expect(queryWith("?view=monthly&line=LV", "status", "all", "")).toBe("?view=monthly&line=LV&status=all");
    expect(queryWith("?line=LV&status=all", "status", "", "")).toBe("?line=LV");
    expect(queryWith("?q=x", "q", "", "")).toBe("");
    // a start that is not empty: "any" is written, the start is not
    expect(queryWith("", "source", "", "closed")).toBe("?source=");
    expect(filterFromAddress("material.source", sp("source="), "closed")).toBe("");
    expect(queryWith("?source=", "source", "closed", "closed")).toBe("");
  });

  it("typing replaces the history entry, a pick adds one", () => {
    expect(historyMode("q")).toBe("replace");
    expect(historyMode("month")).toBe("push");
  });
});
