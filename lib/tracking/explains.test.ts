import { STAGE_HEAD } from "@/lib/domain/planGrid";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ASK_STATE_LABEL } from "@/lib/domain/deptAsks";
import { WENT_LABEL } from "./rowPlaces";
import { allSaid, meaningOf, saidOn } from "./explains";

const on = (address: string) => { const u = new URL(address, "http://x"); return saidOn(u.pathname, u.searchParams); };

describe("the words of the pages", () => {
  it("knows the page an address shows", () => {
    expect(on("/orders")).toBe("calls");
    expect(on("/orders?line=MB&view=station")).toBe("station");
    expect(on("/orders?view=handover&step=mtr")).toBe("handover");
    expect(on("/orders?view=now")).toBe("now");
    expect(on("/plans")).toBe("plan");
    expect(on("/plans?view=month&of=MB")).toBe("month");
    expect(on("/plans?view=all&line=MB")).toBe("plans");
    expect(on("/plans?view=compare")).toBeNull();
    expect(on("/records?view=stops")).toBe("records");
    expect(on("/today?view=outside")).toBe("outside");
    expect(on("/reports/checks")).toBe("checks");
    expect(on("/reports/production")).toBeNull();
    expect(on("/admin/library")).toBeNull();
  });
  it("says one word by its page, else as everywhere", () => {
    expect(meaningOf("handover", "Late")?.counts).toContain("Days");
    expect(meaningOf("today", "Little")?.counts).toContain("half");
    expect(meaningOf("records", "Voided")?.counts).toBe(meaningOf("handover", "Voided")?.counts);
    expect(meaningOf("outside", "Quantity")?.counts).toContain("beyond the orders");
    expect(meaningOf("outside", "Voided")).toEqual(meaningOf("records", "Voided"));
    expect(meaningOf("today", "constructor")).toBeNull();
    expect(meaningOf(null, "Late")).toBeNull();
  });
  it("explains only words a page still draws", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [readFileSync(join(dir, f.name), "utf8")] : []));
    const drawn = files("components/pages").join("\n"), stages = [...Object.values(WENT_LABEL), ...Object.values(ASK_STATE_LABEL), ...Object.values(STAGE_HEAD)] as string[];
    expect(allSaid().map((s) => s.word).filter((w) => !stages.includes(w) && !drawn.includes(`"${w}"`) && !drawn.includes(`>${w}<`))).toEqual([]);
  });
});
