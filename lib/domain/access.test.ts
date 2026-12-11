import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { accessDoc, ACTION_IDS, ACTIONS, can, canSee, keyOf, linesFor, type ActionDef, type Who } from "./access";
import { PERM_KEYS } from "./permissions";
import { PRODUCT_LINES } from "./lines";
import { tabForPath } from "./tabs";

// The access matrix (#272, ADR 0034): screen + key + lines, one `can` for every gate.

const who = (keys: string[] = [], hidden: string[] = []): Who => ({ hidden: new Set(hidden), holds: (k) => keys.includes(k) });

describe("ADR 0034: the matrix", () => {
  it("names screens of the catalogue and keys the owner can tick", () => {
    for (const id of ACTION_IDS) {
      const d: ActionDef = ACTIONS[id];
      expect(tabForPath(d.screen), `${id}: ${d.screen}`).not.toBeNull();
      for (const l of d.lines ?? PRODUCT_LINES) {
        const key = keyOf(d, l);
        if (key) expect(PERM_KEYS.has(key), `${id} ${l}: ${key}`).toBe(true);
      }
    }
  });
  it("is the table docs/permissions.md shows (`npm run access:doc` writes it)", () => {
    const doc = readFileSync(new URL("../../docs/permissions.md", import.meta.url), "utf8");
    expect(accessDoc(doc)).toBe(doc);
  });
});

describe("can", () => {
  it("asks the screen and the key", () => {
    expect(can(who(["report.record"]), "papers.record")).toBe(true);
    expect(can(who([]), "papers.record")).toBe(false);
    expect(can(who(["report.record"], ["tracker", "tracker.lv", "tracker.mb"]), "papers.record")).toBe(false);
    expect(can(who(["report.record"], ["log"]), "papers.fix")).toBe(false);
    expect(can(who([], []), "log.read")).toBe(true);
  });
  it("asks the line's own screen and key, each line apart", () => {
    const lvOnly = who(["lv.plans", "plans.import"], ["tracker", "tracker.mb"]);
    expect(can(lvOnly, "partsMap.edit", "LV")).toBe(true);
    expect(can(lvOnly, "partsMap.edit", "TR")).toBe(false);       // the key, but not the sheet
    expect(can(lvOnly, "partsMap.edit", "MB")).toBe(false);
    expect(can(lvOnly, "partsMap.edit")).toBe(true);              // on some line
    expect(linesFor(lvOnly, "partsMap.edit")).toEqual(["LV"]);
    expect(linesFor(who(["report.record"], ["tracker"]), "papers.record")).toEqual(["LV", "MB"]);
  });
});
