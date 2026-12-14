import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { accessDoc, ACTION_IDS, ACTIONS, can, canSee, keyOf, linesFor, type ActionDef, type Who } from "./access";
import { PERM_KEYS } from "./permissions";
import { PRODUCT_LINES } from "./lines";
import { screenLabel, tabForPath } from "./tabs";

// The access matrix (#272, ADR 0034): screen + key + lines, one `can` for every gate.

const who = (keys: string[] = [], hidden: string[] = []): Who => ({ hidden: new Set(hidden), holds: (k) => keys.includes(k) });

describe("ADR 0034: the matrix", () => {
  it("names screens of the catalogue and keys the owner can tick", () => {
    for (const id of ACTION_IDS) {
      const d: ActionDef = ACTIONS[id];
      // an action of the owner's or an admin's standing may live on a page of its own (Users, Feature flags)
      expect(d.who ? screenLabel(d.screen) : tabForPath(d.screen), `${id}: ${d.screen}`).not.toBeNull();
      for (const l of PRODUCT_LINES) {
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
    // the Log is one screen for all lines: its fix / void reach the lines whose Plan Tracker is seen (#635)
    expect(linesFor(who(["report.record"], ["tracker.lv"]), "papers.fix")).toEqual(["TR", "MB"]);
    expect(linesFor(who(["report.record"], ["log"]), "papers.fix")).toEqual([]);
    expect(can(who(["report.record"], ["tracker", "tracker.lv", "tracker.mb"]), "papers.fix")).toBe(false);
  });
  it("asks the standing an action needs (ADR 0080): the owner's alone, or an admin's", () => {
    const keys = [...PERM_KEYS];
    expect(can(who(keys), "accounts.manage")).toBe(false);                       // every key, no standing
    expect(can({ ...who(keys), admin: true }, "accounts.manage")).toBe(false);   // an admin is not the owner
    expect(can({ ...who(), owner: true }, "accounts.manage")).toBe(true);
    expect(can({ ...who(), owner: true }, "flags.manage")).toBe(true);
    expect(can({ ...who(), admin: true }, "settings.shiftHours")).toBe(true);
    expect(can({ ...who(), owner: true }, "settings.shiftHours")).toBe(true);
    expect(can({ ...who(), admin: true }, "flags.manage")).toBe(false);
    expect(can(who(keys), "settings.shiftHours")).toBe(false);
    expect(can({ ...who([], ["workers"]), admin: true }, "settings.shiftHours")).toBe(false); // its screen off
  });
});
