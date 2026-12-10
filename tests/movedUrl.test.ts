import { describe, expect, it } from "vitest";
import { MOVED_TO, movedUrl } from "@/proxy";

describe("movedUrl — the old Vercel deployment's redirect stays on the server (SEC-6)", () => {
  it("keeps the address and its query", () => {
    expect(movedUrl("/tracker", "?line=LV").href).toBe(`${MOVED_TO}/tracker?line=LV`);
    expect(movedUrl("/", "").href).toBe(`${MOVED_TO}/`);
  });

  it("never sends a //host or /\\host path to that host", () => {
    for (const p of ["//evil.example/login", "/\\\\evil.example/x", "///evil.example", "/\t/evil.example", "/\n/evil.example", "/%09/evil.example"]) {
      expect(movedUrl(p, "?x=1").origin).toBe(MOVED_TO);
    }
  });
});
