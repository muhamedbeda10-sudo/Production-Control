import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KIT_CSS, KIT_DIR, TOKENS, kitOnDisk, plannerKit, plannerKitCss, plannerTokens } from "../../scripts/planner-copy.mjs";

// The planner's web UI takes the app's design tokens and its kit components with their styles (ADR 0038)
// by copy: one source, the app. Each copy fails here when it is stale: run `npm run planner:copy`.
const STALE = "stale: run `npm run planner:copy`";

describe("planner web copies of the app (ADR 0038)", () => {
  it("app/tokens.css is the app's tokens as they are now", () => {
    expect(readFileSync(TOKENS, "utf8"), STALE).toBe(plannerTokens());
  });

  it("kit/ holds the app's kit components and what they import, as they are now, and nothing else", () => {
    const kit = plannerKit();
    expect(kitOnDisk().sort(), STALE).toEqual([...kit.keys()].sort());
    for (const [file, text] of kit) {
      const copy = path.join(KIT_DIR, file);
      expect(existsSync(copy) && readFileSync(copy, "utf8"), `${file}: ${STALE}`).toBe(text);
    }
  });

  it("app/kit.css is the app's rules for the kit's classes as they are now", () => {
    expect(readFileSync(KIT_CSS, "utf8"), STALE).toBe(plannerKitCss());
  });

  it("the kit holds only code the planner's web app can build (no server code, no package it lacks)", () => {
    for (const [file, text] of plannerKit()) {
      expect(text, file).not.toMatch(/"use server"|from "@kit\/lib\/server|from "@kit\/app\//);
    }
  });
});
