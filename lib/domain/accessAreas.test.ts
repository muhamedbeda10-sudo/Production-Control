import { describe, it, expect } from "vitest";
import { ACCESS_AREAS, AREA_PERM_KEYS, RETIRED_PERM_KEYS, accessItemHint, areaCount, rightsHeld, unplacedArea } from "./accessAreas";
import { ACCESS_PERM_KEYS, PERM_ALERTS, permDef } from "./permissions";
import { TABS, TRACKER_LV_TAB, TRACKER_MB_TAB, hiddenFromTicked } from "./tabs";

const area = (id: string) => ACCESS_AREAS.find((a) => a.id === id)!;

describe("the access areas of Users & Permissions", () => {
  it("holds every screen exactly once — a save hides only what was left unticked", () => {
    const seen = ACCESS_AREAS.flatMap((a) => a.see.map((i) => i.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(new Set(seen)).toEqual(new Set(TABS.map((t) => t.id)));
    // every box ticked hides nothing
    expect(hiddenFromTicked(seen)).toBe("");
  });

  it("holds every access key exactly once, the retired ones left out", () => {
    const keys = ACCESS_AREAS.flatMap((a) => a.edit.map((i) => i.id));
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys)).toEqual(new Set(AREA_PERM_KEYS));
    expect(new Set([...keys, ...RETIRED_PERM_KEYS])).toEqual(new Set(ACCESS_PERM_KEYS));
    for (const k of keys) expect(permDef(k), k).toBeDefined();
    // a notification is never an area's key
    for (const k of PERM_ALERTS) expect(keys).not.toContain(k);
  });

  it("leaves nothing unplaced — and would still give a box to what a card forgot", () => {
    expect(unplacedArea()).toBeNull();
    const without = ACCESS_AREAS.filter((a) => a.id !== "tracker-lv");
    const other = unplacedArea(without)!;
    expect(other.see.map((i) => i.id)).toEqual([TRACKER_LV_TAB, "tracker.lv-closeout-col"]);
    expect(other.edit.map((i) => i.id).sort()).toEqual(["lv.plans", "lv.prep"].sort());
  });

  it("keeps each line's Plan Tracker in a card of its own", () => {
    expect(area("tracker-tr").see.map((i) => i.id)).toContain("tracker");
    // the transformers' plan orders come in on the Plan Tracker: their import key sits on its card
    expect(area("tracker-tr").edit.map((i) => i.id)).toEqual(expect.arrayContaining(["plans.import", "tracker.prep"]));
    expect(area("tracker-tr").edit.map((i) => i.id)).not.toContain("cut.edit");
    expect(area("tracker-lv").see.map((i) => i.id)).toEqual([TRACKER_LV_TAB, "tracker.lv-closeout-col"]);
    expect(area("tracker-lv").edit.map((i) => i.id)).toEqual(["lv.prep", "lv.plans"]);
    // the meter boxes' own card (ADR 0026): their screen, their Closed column, their keys
    expect(area("tracker-mb").see.map((i) => i.id)).toEqual([TRACKER_MB_TAB, "tracker.mb-closeout-col"]);
    expect(area("tracker-mb").edit.map((i) => i.id)).toEqual(["mb.prep", "mb.plans"]);
    expect(area("closeout").edit.map((i) => i.id)).toContain("mb.closeout");
    // the Floor's card is gone with the Floor pages (D213); Fabrication's key ticks the Machine plan
    expect(ACCESS_AREAS.some((a) => a.id === "floor")).toBe(false);
    expect(area("planning").edit.map((i) => i.id)).toContain("cut.edit");
  });

  it("counts an area's ticks and an account's rights", () => {
    const lv = area("tracker-lv");
    expect(areaCount(lv, new Set(["lv.prep", "cut.edit"]), new Set(["tracker.lv-closeout-col"]))).toEqual({ see: 1, edit: 1 });
    // keys the app no longer knows (the assistant's old ones, a removed screen's) are not rights of the page
    expect(rightsHeld(new Set(["lv.prep", "cut.edit", "ai.suggestions", "ai.act.tracker", "lv.qty"]))).toBe(2);
  });

  it("explains a box: the key's description, the screen's full name", () => {
    expect(accessItemHint(area("tracker-lv").edit[0], "edit")).toBe(permDef("lv.prep")!.desc);
    expect(accessItemHint(area("tracker-lv").see[0], "see")).toBe("Plan Tracker — LV Panels");
  });
});
