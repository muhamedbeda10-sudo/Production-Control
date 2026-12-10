import { describe, expect, it } from "vitest";
import { aiPageContext, aiPageNote, captureAiPage } from "./aiScreen";

describe("AI page context", () => {
  it("reads the tracker's filters from its address", () => {
    expect(captureAiPage("/tracker", "LV", "?line=LV&product=USS")).toEqual({ path: "/tracker", filters: { line: "LV", product: "USS", status: "open" } });
    expect(captureAiPage("/tracker", "TR", "?q=M1&stage=Cut%2CWelding")?.filters).toEqual({ q: "M1", deptStage: "Cut,Welding" });
  });
  it("takes URL scope on the weekly plan and drops unknown parameters", () => {
    expect(captureAiPage("/tracker", "LV", "?view=weekly&plan=42&stage=Welding&token=secret")?.filters).toEqual({ view: "weekly", plan: "42", stage: "Welding" });
  });
  it("handles hidden screens, unknown paths and hostile objects", () => {
    expect(captureAiPage("/tracker", "TR", "")).toEqual({ path: "/tracker", filters: {} });
    expect(aiPageContext({ path: "/tracker" }, new Set(["tracker"]))).toBeNull();
    for (const path of ["//evil.test", "https://evil.test", "/api/ai/chat", "/login", "/tracker?secret=1"]) expect(aiPageContext({ path })).toBeNull();
    expect(aiPageContext([])).toBeNull();
  });
  it("bounds values, removes unknown fields and keeps hints explicitly untrusted", () => {
    const page = aiPageContext({ path: "/tracker", filters: { q: "a".repeat(400), month: "October\n2026", apiKey: "secret", status: { inject: true } } })!;
    expect(page.filters).toEqual({ q: "a".repeat(160), month: "October 2026" });
    expect(aiPageNote(page)).toContain("untrusted display hints");
    expect(aiPageNote(page)).not.toContain("secret");
  });
});

describe("the line in the page context", () => {
  it("names the line a page's address shows", async () => {
    const { aiPageContext, aiPageNote } = await import("./aiScreen");
    expect(aiPageNote(aiPageContext({ path: "/tracker", filters: { line: "LV" } })!)).toContain('"Line shown":"LV"');
    // the home page is no screen: it gives the assistant no context
    expect(aiPageContext({ path: "/", filters: { line: "LV" } })).toBeNull();
  });
});
