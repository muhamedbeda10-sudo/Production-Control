import { describe, it, expect } from "vitest";
import { ACCESS_AREAS, AREA_PERM_KEYS, RETIRED_PERM_KEYS, accessItemHint, areaCount, rightsHeld, unplacedArea } from "./accessAreas";
import { ACCESS_PERM_KEYS, PERM_ALERTS, isAiPerm, permDef } from "./permissions";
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

  it("holds every access key that is not the assistant's exactly once, the retired ones left out", () => {
    const keys = ACCESS_AREAS.flatMap((a) => a.edit.map((i) => i.id));
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys)).toEqual(new Set(AREA_PERM_KEYS));
    expect(new Set([...keys, ...RETIRED_PERM_KEYS])).toEqual(new Set(ACCESS_PERM_KEYS.filter((k) => !isAiPerm(k))));
    for (const k of keys) expect(permDef(k), k).toBeDefined();
    // a notification is never an area's key
    for (const k of PERM_ALERTS) expect(keys).not.toContain(k);
  });

  it("leaves nothing unplaced — and would still give a box to what a card forgot", () => {
    expect(unplacedArea()).toBeNull();
    const without = ACCESS_AREAS.filter((a) => a.id !== "tracker-lv");
    const other = unplacedArea(without)!;
    expect(other.see.map((i) => i.id)).toEqual([TRACKER_LV_TAB, "tracker.lv-closeout-col", "tracker.lv-dlvd-col"]);
    expect(other.edit.map((i) => i.id).sort()).toEqual(["lv.priority", "lv.punching", "lv.qty", "lv.status", "lv.tracker.delivered"]);
  });

  it("keeps each line's Plan Tracker in a card of its own", () => {
    expect(area("tracker-tr").see.map((i) => i.id)).toContain("tracker");
    expect(area("tracker-tr").edit.map((i) => i.id)).toEqual(expect.arrayContaining(["cut.edit", "tracker.delivered", "tracker.status", "tracker.qty", "tracker.priority"]));
    expect(area("tracker-lv").see.map((i) => i.id)).toEqual([TRACKER_LV_TAB, "tracker.lv-closeout-col", "tracker.lv-dlvd-col"]);
    expect(area("tracker-lv").edit.map((i) => i.id)).toEqual(["lv.punching", "lv.tracker.delivered", "lv.status", "lv.qty", "lv.priority"]);
  });

  it("counts an area's ticks and an account's rights", () => {
    const lv = area("tracker-lv");
    expect(areaCount(lv, new Set(["lv.qty", "cut.edit"]), new Set(["tracker.lv-dlvd-col"]))).toEqual({ see: 2, edit: 1 });
    // the notifications and the assistant's keys are not rights of the page
    expect(rightsHeld(new Set(["lv.qty", "cut.edit", "ai.suggestions", "ai.act.tracker"]))).toBe(2);
  });

  it("explains a box: the key's description, the screen's full name", () => {
    expect(accessItemHint(area("tracker-lv").edit[3], "edit")).toBe(permDef("lv.qty")!.desc);
    expect(accessItemHint(area("tracker-lv").see[0], "see")).toBe("Plan Tracker — LV Panels");
  });
});
