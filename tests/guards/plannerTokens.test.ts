import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plannerTokens, TARGET } from "../../scripts/planner-tokens.mjs";

// The planner's web UI takes the app's design tokens by copy (ADR 0036): one source, app/globals.css.
describe("planner web tokens (ADR 0036)", () => {
  it("planner/97_App/web/app/tokens.css is the app's tokens as they are now", () => {
    expect(readFileSync(TARGET, "utf8"), "stale: run `npm run planner:tokens`").toBe(plannerTokens());
  });
});
