import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// ADR 0147: what stands on top of every page and view is one component, so its order cannot differ from page to page.
describe("ADR 0147: one strip on top of every page", () => {
  it("no page builds a bar of its own", () => {
    const files = execSync("grep -rlE '\\bPageBar\\b' app components --include=*.tsx || true").toString().trim().split("\n");
    expect(files).toEqual(["components/pages/strip/Strip.tsx"]);
  });
});
