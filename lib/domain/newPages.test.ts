import { describe, expect, it } from "vitest";
import { newHref, plainPath } from "./newPages";
import { canSeePath, noAccessHref, screenLabel, TABS } from "./tabs";

describe("the new pages beside today's (ADR 0134)", () => {
  it("a link opens the new page when it is made, else today's", () => {
    expect(newHref("/orders?line=LV&day=2026-12-22")).toBe("/new/orders?line=LV&day=2026-12-22");
    expect(newHref("/reports?day=2026-12-22")).toBe("/new/reports?day=2026-12-22");
    expect(newHref("/ordersheet")).toBe("/ordersheet");
    expect(newHref("/orders/find?q=1")).toBe("/orders/find?q=1");
  });

  it("the plain address of a new page", () => {
    expect(plainPath("/new/orders")).toBe("/orders");
    expect(plainPath("/new")).toBe("/");
    expect(plainPath("/newer")).toBe("/newer");
    expect(plainPath("/orders")).toBe("/orders");
  });

  it("a new page has the rights of today's, on each line", () => {
    for (const t of TABS) for (const p of t.paths) {
      const hidden = new Set([t.id]);
      for (const line of ["TR", "LV", "MB"] as const) expect(canSeePath(hidden, `/new${p}`, line), `${t.id} ${p} ${line}`).toBe(canSeePath(hidden, p, line));
    }
    expect(canSeePath(new Set(["tracker.lv"]), "/new/orders?line=LV")).toBe(false);
    expect(canSeePath(new Set(["tracker.lv"]), "/new/orders?line=TR")).toBe(true);
  });

  it("the No access page names it", () => {
    expect(screenLabel("/new/orders")).toBe(screenLabel("/orders"));
    expect(noAccessHref("/new/orders")).toContain("new");
  });
});
