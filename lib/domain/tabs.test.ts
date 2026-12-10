import { describe, it, expect } from "vitest";
import { canSeePath, firstVisiblePath, NEW_ACCOUNT_HIDDEN_TABS, noAccessHref, screenLabel, hiddenWithKeys, parseHiddenTabs, serializeHiddenTabs, tabForPath, TAB_KEYS, TABS, TRACKER_DELIVERED_TAB, TRACKER_LV_CLOSEOUT_TAB, TRACKER_LV_TAB, TRACKER_MATERIAL_TAB, TRACKER_CLOSEOUT_TAB, seesAnyTracker, trackerPartsSeen } from "./tabs";
import { PERM_KEYS } from "./permissions";

describe("tabs — which screens an account sees", () => {
  it("finds a path's screen — the home page is none (it opens the first screen the person sees)", () => {
    expect(tabForPath("/")).toBeNull();
    expect(tabForPath("/tracker")?.id).toBe("tracker");
    expect(tabForPath("/worklist/cut")?.id).toBe("worklist.cut");
    expect(tabForPath("/import")?.id).toBe("orders");
    expect(tabForPath("/closeout?day=all")?.id).toBe("closeout");
    expect(tabForPath("/trace")).toBeNull();
    expect(tabForPath("/admin/users")).toBeNull();
  });
  it("has no dashboard any more — their addresses are no screen", () => {
    for (const path of ["/dashboards/production", "/dashboards/material", "/dashboards/consumables", "/consumables"]) expect(tabForPath(path)).toBeNull();
    expect(tabForPath("/dashboards/closeout")?.id).toBe("closeout");
    const hidden = parseHiddenTabs("shifts,closeout");
    expect(canSeePath(hidden, "/shifts")).toBe(false);
    // a view of a screen (the green bar's Shifts places) is that screen
    expect(canSeePath(hidden, "/shifts?view=history")).toBe(false);
  });
  it("keeps what is not hidden, and every screen outside the catalog", () => {
    // "dashboard" and "consumables" were screens once: an account that kept it off loses nothing now
    const hidden = parseHiddenTabs("closeout,dashboard,consumables,nonsense");
    expect([...hidden].sort()).toEqual(["closeout"]);
    expect(canSeePath(hidden, "/closeout")).toBe(false);
    expect(canSeePath(hidden, "/tracker")).toBe(true);
    expect(canSeePath(hidden, "/admin/users")).toBe(true);
  });
  it("sends a hidden screen's visitor to the first one they see", () => {
    expect(firstVisiblePath(new Set())).toBe("/tracker");
    // the transformers' Plan Tracker off: the panels' is the next, on its own line
    expect(firstVisiblePath(new Set(["tracker", "dashboard"]))).toBe("/tracker?line=LV");
    expect(firstVisiblePath(new Set(["tracker", TRACKER_LV_TAB, "dashboard"]))).toBe("/material");
    expect(firstVisiblePath(new Set(TABS.map((t) => t.id)))).toBeNull();
    // the screens taken off are nobody's: no tab covers them
    expect(tabForPath("/simulate")).toBeNull();
    expect(tabForPath("/admin/machines")).toBeNull();
    expect(tabForPath("/admin/standard-times")).toBeNull();
  });
  it("switches the Plan Tracker's parts off one by one, the tracker itself staying open", () => {
    expect(trackerPartsSeen(new Set())).toEqual({ closeout: true, delivered: true, material: true });
    const hidden = parseHiddenTabs(`${TRACKER_CLOSEOUT_TAB},${TRACKER_MATERIAL_TAB}`);
    expect(trackerPartsSeen(hidden)).toEqual({ closeout: false, delivered: true, material: false });
    expect(trackerPartsSeen(parseHiddenTabs(TRACKER_DELIVERED_TAB)).delivered).toBe(false);
    expect(canSeePath(hidden, "/tracker")).toBe(true);
    // no screen of their own: never a place to land
    expect(firstVisiblePath(new Set(TABS.filter((t) => t.id !== TRACKER_CLOSEOUT_TAB).map((t) => t.id)))).toBeNull();
  });
  it("keeps each line's Plan Tracker a screen of its own on the one route", () => {
    expect(tabForPath("/tracker")?.id).toBe("tracker");
    expect(tabForPath("/tracker?view=weekly")?.id).toBe("tracker");
    expect(tabForPath("/tracker?line=LV")?.id).toBe(TRACKER_LV_TAB);
    expect(tabForPath("/tracker", "LV")?.id).toBe(TRACKER_LV_TAB);
    const lvOff = parseHiddenTabs(TRACKER_LV_TAB);
    expect(canSeePath(lvOff, "/tracker")).toBe(true);
    expect(canSeePath(lvOff, "/tracker", "TR")).toBe(true);
    expect(canSeePath(lvOff, "/tracker?line=LV")).toBe(false);
    expect(canSeePath(lvOff, "/tracker", "LV")).toBe(false);
    const trOff = parseHiddenTabs("tracker");
    expect(canSeePath(trOff, "/tracker")).toBe(false);
    expect(canSeePath(trOff, "/tracker", "LV")).toBe(true);
    expect(seesAnyTracker(lvOff)).toBe(true);
    expect(seesAnyTracker(trOff)).toBe(true);
    expect(seesAnyTracker(parseHiddenTabs(`tracker,${TRACKER_LV_TAB}`))).toBe(false);
    // the landing address names the line, so it cannot open on the one switched off
    expect(firstVisiblePath(lvOff)).toBe("/tracker?line=TR");
    expect(firstVisiblePath(trOff)).toBe("/tracker?line=LV");
    expect(firstVisiblePath(new Set())).toBe("/tracker");
  });
  it("switches each line's Close-out and Delivered columns apart", () => {
    const hidden = parseHiddenTabs(`${TRACKER_LV_CLOSEOUT_TAB},${TRACKER_DELIVERED_TAB}`);
    expect(trackerPartsSeen(hidden, "LV")).toEqual({ closeout: false, delivered: true, material: false });
    expect(trackerPartsSeen(hidden, "TR")).toEqual({ closeout: true, delivered: false, material: true });
    expect(trackerPartsSeen(parseHiddenTabs("tracker.lv-dlvd-col"), "LV").delivered).toBe(true); // the panels' Delivered column is gone; an old saved id is ignored
    // no screen of their own
    for (const id of [TRACKER_LV_CLOSEOUT_TAB]) expect(TABS.find((t) => t.id === id)).toMatchObject({ paths: [] });
  });
  it("keeps the panels' painting screen apart from the transformers' on the same route", () => {
    expect(tabForPath("/worklist/painting")?.id).toBe("worklist.painting");
    expect(tabForPath("/worklist/painting?day=1&line=lv")?.id).toBe("worklist.lv-painting");
    expect(tabForPath("/worklist/painting?line=TR")?.id).toBe("worklist.painting");
    // the line on screen, for an address that names none
    expect(tabForPath("/worklist/painting", "LV")?.id).toBe("worklist.lv-painting");
    expect(tabForPath("/worklist/painting?line=TR", "LV")?.id).toBe("worklist.painting");
    // punching has one screen whatever the line
    expect(tabForPath("/worklist/punching?line=LV")?.id).toBe("worklist.punching");
    const trOff = parseHiddenTabs("worklist.painting");
    expect(canSeePath(trOff, "/worklist/painting")).toBe(false);
    expect(canSeePath(trOff, "/worklist/painting?line=LV")).toBe(true);
    expect(canSeePath(parseHiddenTabs("worklist.lv-painting"), "/worklist/painting")).toBe(true);
    expect(canSeePath(parseHiddenTabs("worklist.lv-painting"), "/worklist/painting", "LV")).toBe(false);
    // the landing page keeps its line
    const onlyLvPainting = new Set(TABS.filter((t) => t.id !== "worklist.lv-painting").map((t) => t.id));
    expect(firstVisiblePath(onlyLvPainting)).toBe("/worklist/painting?line=LV");
  });
  it("has no welding screen for the panels: /worklist/welding is the transformers' whatever the line", () => {
    expect(TABS.some((t) => t.id === "worklist.lv-welding")).toBe(false);
    expect(tabForPath("/worklist/welding")?.id).toBe("worklist.welding");
    expect(tabForPath("/worklist/welding?line=LV")?.id).toBe("worklist.welding");
    expect(tabForPath("/worklist/welding", "LV")?.id).toBe("worklist.welding");
    expect(tabForPath("/worklist/welding?line=TR", "LV")?.id).toBe("worklist.welding");
    // an account the old screen was switched off for no longer stores it
    expect([...parseHiddenTabs("worklist.lv-welding,worklist.welding")]).toEqual(["worklist.welding"]);
    const trOff = parseHiddenTabs("worklist.welding");
    expect(canSeePath(trOff, "/worklist/welding")).toBe(false);
    expect(canSeePath(trOff, "/worklist/welding?line=LV")).toBe(false);
  });
  it("stores the ids sorted, unknown ones dropped", () => {
    expect(serializeHiddenTabs(["closeout", "handover", "closeout", "chat", "x"])).toBe("closeout,handover");
  });
});

describe("keyed tabs — a tab that opens only with its own key", () => {
  it("hides only the keyed tabs whose key is missing", () => {
    expect([...hiddenWithKeys("", () => false)]).toEqual(Object.keys(TAB_KEYS));
    expect([...hiddenWithKeys("", () => true)]).toEqual([]);
    expect(firstVisiblePath(new Set(TABS.map((t) => t.id)))).toBeNull();
  });
  it("names a tab and a key that exist", () => {
    for (const [tab, key] of Object.entries(TAB_KEYS)) {
      expect(TABS.some((t) => t.id === tab)).toBe(true);
      expect(PERM_KEYS.has(key)).toBe(true);
    }
  });
});

describe("tabs — a new account and the No access page", () => {
  it("starts a new account closed: every screen off, nothing to land on", () => {
    const hidden = parseHiddenTabs(NEW_ACCOUNT_HIDDEN_TABS());
    expect(hidden.size).toBe(TABS.length);
    expect(firstVisiblePath(hidden)).toBeNull();
    for (const path of ["/tracker", "/tracker?line=lv", "/shifts", "/closeout"]) expect(canSeePath(hidden, path)).toBe(false);
  });
  it("names the screen asked for, and nothing for an address off this app", () => {
    expect(screenLabel("/shifts")).toBe(TABS.find((t) => t.id === "shifts")!.label);
    expect(screenLabel("/admin/users")).toBe("Users & Permissions");
    expect(screenLabel("/admin/plant")).toBe("Plant setup");
    expect(screenLabel("/admin/history")).toBe("Change history");
    expect(screenLabel("/admin")).toBe("Admin");
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "", "/" + "x".repeat(300)]) expect(screenLabel(bad)).toBeNull();
  });
  it("links the No access page with the path only, encoded", () => {
    expect(noAccessHref("/shifts?view=history")).toBe("/no-access?from=%2Fshifts");
    expect(noAccessHref("/admin/users#x")).toBe("/no-access?from=%2Fadmin%2Fusers");
  });
});
