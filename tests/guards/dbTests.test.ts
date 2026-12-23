import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// The records' tests on a real database skip themselves without TRACKING_TEST_DATABASE_URL. A release was checked for
// weeks without them and two had gone stale unseen (ADR 0133): a check on GitHub has to have the database.
const FILES = readdirSync("tests").filter((f) => f.endsWith("Db.test.ts"));

describe("the tests on a real database", () => {
  it("are never skipped in a check on GitHub", () => {
    if (process.env.GITHUB_ACTIONS) expect(process.env.TRACKING_TEST_DATABASE_URL, "ci.yml gives the tests their empty database").toBeTruthy();
  });

  it("skip on that one switch only", () => {
    expect(FILES.length).toBeGreaterThan(0);
    for (const f of FILES) {
      const src = readFileSync(`tests/${f}`, "utf8");
      expect(src, f).toContain("process.env.TRACKING_TEST_DATABASE_URL");
      expect(src.match(/\b(?:describe|it|test)\.(?:skip(?!If)|todo|only)\b/g), f).toBeNull();
    }
  });
});
