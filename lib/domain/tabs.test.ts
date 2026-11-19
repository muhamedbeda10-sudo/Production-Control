import { describe, it, expect } from "vitest";
import { canSeePath, firstVisiblePath, hiddenWithKeys, parseHiddenTabs, serializeHiddenTabs, tabForPath, TAB_KEYS, TABS, TRACKER_DELIVERED_TAB, TRACKER_LV_DELIVERED_TAB, TRACKER_LV_CLOSEOUT_TAB, TRACKER_LV_TAB, TRACKER_MATERIAL_TAB, TRACKER_CLOSEOUT_TAB, seesAnyTracker, trackerPartsSeen } from "./tabs";
import { PERM_KEYS } from "./permissions";

describe("tabs — which screens an account sees", () => {
  it("finds a path's screen, the home page only for /", () => {
    expect(tabForPath("/")?.id).toBe("dashboard");
    expect(tabForPath("/tracker")?.id).toBe("tracker");
    expect(tabForPath("/worklist/cut")?.id).toBe("worklist.cut");
    expect(tabForPath("/import")?.id).toBe("orders");
    expect(tabForPath("/closeout?day=all")?.id).toBe("closeout");
    expect(tabForPath("/trace")).toBeNull();
    expect(tabForPath("/admin/users")).toBeNull();
  });
  it("sees each dashboard with the screen it reads, so nobody's access changes with the Dashboards tab", () => {
    // the old Production address only sends to the home page, which holds its figures behind Shifts
    expect(tabForPath("/dashboards/production")).toBeNull();
    expect(tabForPath("/dashboards/material?days=30")?.id).toBe("analytics");
    expect(tabForPath("/dashboards/consumables")?.id).toBe("consumables");
    expect(tabForPath("/dashboards/closeout")?.id).toBe("closeout");
    expect(tabForPath("/analytics")?.id).toBe("analytics");
    const hidden = parseHiddenTabs("shifts,consumables");
    expect(canSeePath(hidden, "/shifts")).toBe(false);
    // a view of a screen (the green bar's Shifts places) is that screen
    expect(canSeePath(hidden, "/shifts?view=history")).toBe(false);
    // the home page holds Shifts' Production section: seen with either tab, closed with both off
    expect(canSeePath(parseHiddenTabs("dashboard"), "/")).toBe(true);
    expect(canSeePath(parseHiddenTabs("dashboard,shifts"), "/")).toBe(false);
    expect(canSeePath(parseHiddenTabs("shifts"), "/")).toBe(true);
    expect(canSeePath(hidden, "/dashboards/consumables")).toBe(false);
    expect(canSeePath(hidden, "/dashboards/closeout")).toBe(true);
  });
  it("keeps what is not hidden, and every screen outside the catalog", () => {
    const hidden = parseHiddenTabs("closeout,dashboard,nonsense");
    expect([...hidden].sort()).toEqual(["closeout", "dashboard"]);
    expect(canSeePath(hidden, "/closeout")).toBe(false);
    // the home page is off, but it also holds the Production section of Shifts, still on
    expect(canSeePath(hidden, "/")).toBe(true);
    expect(canSeePath(hidden, "/tracker")).toBe(true);
    expect(canSeePath(hidden, "/admin/users")).toBe(true);
  });
  it("sends a hidden screen's visitor to the first one they see", () => {
    expect(firstVisiblePath(new Set())).toBe("/tracker");
    // the transformers' Plan Tracker off: the panels' is the next, on its own line
    expect(firstVisiblePath(new Set(["tracker", "dashboard"]))).toBe("/tracker?line=LV");
    expect(firstVisiblePath(new Set(["tracker", TRACKER_LV_TAB, "dashboard"]))).toBe("/material");
    expect(firstVisiblePath(new Set(TABS.map((t) => t.id)))).toBeNull();
    // the what-ifs have no screen: never a place to land, nor a path's screen
    expect(firstVisiblePath(new Set(TABS.filter((t) => t.id !== "simulate").map((t) => t.id)))).toBeNull();
    expect(tabForPath("/simulate")).toBeNull();
    expect(TABS.find((t) => t.id === "simulate")).toMatchObject({ paths: [] });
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
    expect(trackerPartsSeen(parseHiddenTabs(TRACKER_LV_DELIVERED_TAB), "LV").delivered).toBe(false);
    // no screen of their own
    for (const id of [TRACKER_LV_CLOSEOUT_TAB, TRACKER_LV_DELIVERED_TAB]) expect(TABS.find((t) => t.id === id)).toMatchObject({ paths: [] });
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
    expect(serializeHiddenTabs(["closeout", "chat", "closeout", "x"])).toBe("chat,closeout");
  });
});

describe("keyed tabs — a tab that opens only with its own key", () => {
  it("hides nothing more when no tab has a key", () => {
    expect([...hiddenWithKeys("", () => false)]).toEqual([]);
    expect(firstVisiblePath(new Set(TABS.map((t) => t.id)))).toBeNull();
  });
  it("names a tab and a key that exist", () => {
    for (const [tab, key] of Object.entries(TAB_KEYS)) {
      expect(TABS.some((t) => t.id === tab)).toBe(true);
      expect(PERM_KEYS.has(key)).toBe(true);
    }
  });
});
