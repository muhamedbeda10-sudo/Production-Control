import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WENT_LABEL } from "./rowPlaces";
import { allSaid, meaningOf, saidOn } from "./explains";

const on = (address: string) => { const u = new URL(address, "http://x"); return saidOn(u.pathname, u.searchParams); };

describe("the words of the pages", () => {
  it("knows the page an address shows", () => {
    expect(on("/orders")).toBe("station");
    expect(on("/orders?line=MB&view=plans")).toBe("plans");
    expect(on("/records?view=stops")).toBe("records");
    expect(on("/records?view=outside")).toBe("outside");
    expect(on("/reports/checks")).toBe("checks");
    expect(on("/reports/production")).toBeNull();
    expect(on("/admin/library")).toBeNull();
  });
  it("says one word by its page, else as everywhere", () => {
    expect(meaningOf("handover", "Late")?.counts).toContain("Days");
    expect(meaningOf("today", "Late")?.counts).toContain("Orders");
    expect(meaningOf("records", "Voided")?.counts).toBe(meaningOf("handover", "Voided")?.counts);
    expect(meaningOf("outside", "Quantity")?.counts).toContain("beyond the orders");
    expect(meaningOf("outside", "Voided")).toEqual(meaningOf("records", "Voided"));
    expect(meaningOf("today", "constructor")).toBeNull();
    expect(meaningOf(null, "Late")).toBeNull();
  });
  it("explains only words a page still draws", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith(".tsx") ? [readFileSync(join(dir, f.name), "utf8")] : []));
    const drawn = files("components/pages").join("\n"), stages = Object.values(WENT_LABEL) as string[];
    expect(allSaid().map((s) => s.word).filter((w) => !stages.includes(w) && !drawn.includes(`"${w}"`) && !drawn.includes(`>${w}<`))).toEqual([]);
  });
});
