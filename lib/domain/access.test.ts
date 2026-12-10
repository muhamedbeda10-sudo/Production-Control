import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { accessDoc, ACTION_IDS, ACTIONS, can, canSee, linesFor, type Who } from "./access";
import { PERM_KEYS } from "./permissions";
import { PRODUCT_LINES } from "./lines";
import { tabForPath } from "./tabs";

// The access matrix (#272, ADR 0033): screen + key + lines, one `can` for every gate.

const who = (keys: string[] = [], hidden: string[] = []): Who => ({ hidden: new Set(hidden), holds: (k) => keys.includes(k) });

describe("the matrix", () => {
  it("names screens of the catalogue and keys the owner can tick", () => {
    for (const id of ACTION_IDS) {
      const d: { screen: string; key?: string | ((l: (typeof PRODUCT_LINES)[number]) => string); lines?: readonly string[] } = ACTIONS[id];
      expect(tabForPath(d.screen), `${id}: ${d.screen}`).not.toBeNull();
      for (const l of d.lines ?? PRODUCT_LINES) {
        const key = typeof d.key === "function" ? d.key(l as never) : d.key;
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
    const lvOnly = who(["lv.prep", "tracker.prep"], ["tracker", "tracker.mb"]);
    expect(can(lvOnly, "prep.mark", "LV")).toBe(true);
    expect(can(lvOnly, "prep.mark", "TR")).toBe(false);       // the key, but not the sheet
    expect(can(lvOnly, "prep.mark", "MB")).toBe(false);
    expect(can(lvOnly, "prep.mark")).toBe(true);              // on some line
    expect(linesFor(lvOnly, "prep.mark")).toEqual(["LV"]);
    expect(linesFor(who(["report.record"], ["tracker"]), "papers.record")).toEqual(["LV", "MB"]);
  });
  it("keeps an action to its lines", () => {
    expect(can(who(["material.actual"]), "material.enter", "TR")).toBe(true);
    expect(can(who(["material.actual"]), "material.enter", "LV")).toBe(false);
  });
  it("reads where sight is more than one screen: the material by its tab or the 🧱", () => {
    expect(canSee(new Set(["tracker"]), "material.read")).toBe(true);
    expect(canSee(new Set(["material"]), "material.read")).toBe(true);
    expect(canSee(new Set(["material", "tracker.material"]), "material.read")).toBe(false);
    expect(can(who(["material.actual"], ["material", "tracker"]), "material.enter")).toBe(false);
  });
});
