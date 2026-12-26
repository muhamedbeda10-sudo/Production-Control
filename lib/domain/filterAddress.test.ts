import { describe, expect, it } from "vitest";
import { filterMatch, filterValues } from "@/lib/domain/filterAddress";

describe("a filter of several choices (Beda 15-12)", () => {
  it("passes every row when empty, else only its choices", () => {
    expect(filterValues("")).toEqual([]);
    expect(filterValues("Cutting|Welding")).toEqual(["Cutting", "Welding"]);
    expect(filterMatch("", "Painting")).toBe(true);
    expect(filterMatch("Cutting", "Cutting")).toBe(true);
    expect(filterMatch("Cutting|Welding", "Welding")).toBe(true);
    expect(filterMatch("Cutting|Welding", "Painting")).toBe(false);
    expect(filterMatch("Cutting", null)).toBe(false);
  });
});
