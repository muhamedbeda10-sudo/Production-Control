import { describe, expect, it } from "vitest";
import { ASK_STATIONS, FINS } from "@/lib/domain/deptAsks";
import { papersFrom } from "./askPapers";

describe("whose papers a request waits for", () => {
  it("a department for every station of the three lines, as the engine names it", () => {
    for (const line of ["TR", "LV", "MB"] as const) for (const s of ASK_STATIONS) expect(papersFrom(line, s, "X").every(Boolean), `${line} ${s}`).toBe(true);
    expect(papersFrom("MB", "Cut", "BOX")).toEqual(["Laser Cutting LV/MB", "Punching LV/MB"]);
    expect(papersFrom("LV", "Pressing", "CASE")).toEqual(["Robot Press Machine"]);
    expect(papersFrom("LV", "Welding", "CASE")).toEqual(["Welding USS/LV"]);
    expect(papersFrom("TR", "Cut", "TN")[0]).toMatch(/^Laser Cutting /);
    expect(papersFrom("TR", "Painting", "TN")).toEqual(["Transformer Painting"]);
    expect(papersFrom("TR", "Welding", FINS)).toEqual(["Fin Folding"]);
    expect(papersFrom("TR", "Delivered", "TN")).toEqual([]);
  });
});
