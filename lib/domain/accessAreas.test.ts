import { describe, it, expect } from "vitest";
import { ACCESS_AREAS, AREA_PERM_KEYS, RETIRED_PERM_KEYS, accessItemHint, areaCount, rightsHeld, unplacedArea } from "./accessAreas";
import { ACCESS_PERM_KEYS, PERM_ALERTS, permDef } from "./permissions";
import { TABS, TRACKER_LV_TAB, hiddenFromTicked } from "./tabs";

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
    expect(other.edit.map((i) => i.id).sort()).toEqual(["lv.prep", "lv.priority", "lv.qty", "lv.status"]);
  });

  it("keeps each line's Plan Tracker in a card of its own", () => {
    expect(area("tracker-tr").see.map((i) => i.id)).toContain("tracker");
    // the Plan Tracker records nothing: its card holds the order's own keys; the stages' keys are the Floor's
    expect(area("tracker-tr").edit.map((i) => i.id)).toEqual(expect.arrayContaining(["tracker.status", "tracker.qty", "tracker.priority"]));
    expect(area("tracker-tr").edit.map((i) => i.id)).not.toContain("cut.edit");
    expect(area("floor").edit.map((i) => i.id)).toEqual(expect.arrayContaining(["cut.edit", "welding.edit", "tracker.shp", "painting.edit", "tracker.delivered"]));
    expect(area("floor").see.map((i) => i.id)).toContain("worklist.delivered");
    expect(area("tracker-lv").see.map((i) => i.id)).toEqual([TRACKER_LV_TAB, "tracker.lv-closeout-col"]);
    // the LV Plan Tracker records nothing: its card holds the order's own keys; the stages' keys are the Floor's
    expect(area("tracker-lv").edit.map((i) => i.id)).toEqual(["lv.status", "lv.qty", "lv.priority", "lv.prep"]);
    expect(area("floor").edit.map((i) => i.id)).toEqual(expect.arrayContaining(["lv.punching", "lv.bending", "lv.painting"]));
  });

  it("counts an area's ticks and an account's rights", () => {
    const lv = area("tracker-lv");
    expect(areaCount(lv, new Set(["lv.qty", "cut.edit"]), new Set(["tracker.lv-closeout-col"]))).toEqual({ see: 1, edit: 1 });
    // keys the app no longer knows (the assistant's old ones) are not rights of the page
    expect(rightsHeld(new Set(["lv.qty", "cut.edit", "ai.suggestions", "ai.act.tracker"]))).toBe(2);
  });

  it("explains a box: the key's description, the screen's full name", () => {
    expect(accessItemHint(area("tracker-lv").edit[1], "edit")).toBe(permDef("lv.qty")!.desc);
    expect(accessItemHint(area("tracker-lv").see[0], "see")).toBe("Plan Tracker — LV Panels");
  });
});
