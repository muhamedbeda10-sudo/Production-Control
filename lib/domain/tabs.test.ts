import { describe, it, expect } from "vitest";
import { canSeePath, firstVisiblePath, NEW_ACCOUNT_HIDDEN_TABS, noAccessHref, screenLabel, hiddenWithKeys, parseHiddenTabs, serializeHiddenTabs, tabForPath, TAB_KEYS, TABS, TRACKER_DELIVERED_TAB, TRACKER_LV_TAB, TRACKER_MB_TAB, seesAnyTracker, trackerPartsSeen } from "./tabs";
import { PERM_KEYS } from "./permissions";

describe("tabs — which screens an account sees", () => {
  it("finds a path's screen — the home page is none (it opens the first screen the person sees)", () => {
    expect(tabForPath("/")).toBeNull();
    expect(tabForPath("/tracker")?.id).toBe("tracker");
    // the removed screens (Floor pages, 3D Floor, Daily log, daily report) are no screen of the catalogue any more
    for (const path of ["/worklist/cut", "/floor", "/dashboards/daily", "/import"]) expect(tabForPath(path), path).toBeNull();
    expect(tabForPath("/closeout?day=all")?.id).toBe("closeout");
    expect(tabForPath("/handover")?.id).toBe("closeout");
    expect(tabForPath("/trace?mo=SF01%2FMO%2F1")?.id).toBe("trace");
    expect(tabForPath("/admin/users")).toBeNull();
  });
  it("has no dashboard any more — their addresses are no screen", () => {
    for (const path of ["/dashboards/production", "/dashboards/material", "/dashboards/consumables", "/consumables", "/material"]) expect(tabForPath(path)).toBeNull();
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
    expect(firstVisiblePath(new Set())).toBe("/today"); // #1256: Today first
    // Reports and the transformers' Plan Tracker off: the panels' is the next, on its own line
    expect(firstVisiblePath(new Set(["report.production", "tracker"]))).toBe("/tracker?line=LV");
    // and the meter boxes' after it (ADR 0026)
    expect(firstVisiblePath(new Set(["tracker", TRACKER_LV_TAB, "report.production"]))).toBe("/tracker?line=MB");
    expect(firstVisiblePath(new Set(["tracker", TRACKER_LV_TAB, TRACKER_MB_TAB, "report.production"]))).toBe("/closeout");
    expect(firstVisiblePath(new Set(TABS.map((t) => t.id)))).toBeNull();
    // the screens taken off are nobody's: no tab covers them
    expect(tabForPath("/simulate")).toBeNull();
    expect(tabForPath("/admin/machines")).toBeNull();
    expect(tabForPath("/admin/standard-times")).toBeNull();
  });
  it("switches the Plan Tracker's parts off one by one, the tracker itself staying open", () => {
    expect(trackerPartsSeen(new Set())).toEqual({ delivered: true });
    // the 🧱 material's switch (11-12, #397) and the Closed columns' (12-12, #415) left the app: an old saved id is ignored
    const hidden = parseHiddenTabs("tracker.closeout-col,tracker.lv-closeout-col,tracker.mb-closeout-col,tracker.material");
    expect(hidden.size).toBe(0);
    const noDelivered = parseHiddenTabs(TRACKER_DELIVERED_TAB);
    expect(trackerPartsSeen(noDelivered).delivered).toBe(false);
    expect(canSeePath(noDelivered, "/tracker")).toBe(true);
    // no screen of its own: never a place to land
    expect(firstVisiblePath(new Set(TABS.filter((t) => t.id !== TRACKER_DELIVERED_TAB).map((t) => t.id)))).toBeNull();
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
    expect(seesAnyTracker(parseHiddenTabs(`tracker,${TRACKER_LV_TAB}`))).toBe(true);
    expect(seesAnyTracker(parseHiddenTabs(`tracker,${TRACKER_LV_TAB},${TRACKER_MB_TAB}`))).toBe(false);
    // the meter boxes' Plan Tracker is a screen of its own on the one route
    const mbOff = parseHiddenTabs(TRACKER_MB_TAB);
    expect(canSeePath(mbOff, "/tracker", "MB")).toBe(false);
    expect(canSeePath(mbOff, "/tracker", "LV")).toBe(true);
    // the landing address names the line, so it cannot open on the one switched off
    const noReports = (h: ReadonlySet<string>) => new Set([...h, "report.production"]);
    expect(firstVisiblePath(noReports(lvOff))).toBe("/tracker?line=TR");
    expect(firstVisiblePath(noReports(trOff))).toBe("/tracker?line=LV");
    expect(firstVisiblePath(new Set())).toBe("/today");
  });
  it("switches the transformers' Delivered column alone: the box lines keep none", () => {
    const hidden = parseHiddenTabs(TRACKER_DELIVERED_TAB);
    expect(trackerPartsSeen(hidden, "LV")).toEqual({ delivered: true });
    expect(trackerPartsSeen(hidden, "MB")).toEqual({ delivered: true });
    expect(trackerPartsSeen(hidden, "TR")).toEqual({ delivered: false });
    expect(trackerPartsSeen(parseHiddenTabs("tracker.lv-dlvd-col"), "LV").delivered).toBe(true); // the panels' Delivered column is gone; an old saved id is ignored
  });
  it("keeps the panels' Plan Tracker apart from the transformers' on the same route", () => {
    expect(tabForPath("/tracker?line=lv")?.id).toBe(TRACKER_LV_TAB);
    expect(tabForPath("/tracker?line=TR")?.id).toBe("tracker");
    // the line on screen, for an address that names none
    expect(tabForPath("/tracker", "LV")?.id).toBe(TRACKER_LV_TAB);
    expect(tabForPath("/tracker?line=TR", "LV")?.id).toBe("tracker");
    const trOff = parseHiddenTabs("tracker");
    expect(canSeePath(trOff, "/tracker")).toBe(false);
    expect(canSeePath(trOff, "/tracker?line=LV")).toBe(true);
    // the landing page keeps its line
    const onlyLv = new Set(TABS.filter((t) => t.id !== TRACKER_LV_TAB).map((t) => t.id));
    expect(firstVisiblePath(onlyLv)).toBe("/tracker?line=LV");
  });
  it("drops a removed screen's id an account still stores (the Floor pages, the 3D Floor, the Daily log, the daily report)", () => {
    const old = "worklist.cut,worklist.welding,worklist.lv-painting,worklist.punching,floor3d,handover,report.daily,shifts";
    expect([...parseHiddenTabs(old)]).toEqual(["shifts"]);
    expect(serializeHiddenTabs(old.split(","))).toBe("shifts");
  });
  it("stores the ids sorted, unknown ones dropped", () => {
    expect(serializeHiddenTabs(["closeout", "shifts", "closeout", "chat", "x"])).toBe("closeout,shifts");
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

describe("ADR 0009: tabs — a new account and the No access page", () => {
  it("starts a new account closed: every screen off, nothing to land on", () => {
    const hidden = parseHiddenTabs(NEW_ACCOUNT_HIDDEN_TABS());
    expect(hidden.size).toBe(TABS.length);
    expect(firstVisiblePath(hidden)).toBeNull();
    for (const path of ["/tracker", "/tracker?line=lv", "/shifts", "/closeout", "/trace"]) expect(canSeePath(hidden, path)).toBe(false);
  });
  it("keeps Trace for an account made before it was a screen: their stored hidden list does not name it", () => {
    const before = parseHiddenTabs("material,shifts,closeout");
    expect(canSeePath(before, "/trace")).toBe(true);
    expect(canSeePath(parseHiddenTabs(`${serializeHiddenTabs(before)},trace`), "/trace?bom=X")).toBe(false);
  });
  it("names the screen asked for, and nothing for an address off this app", () => {
    expect(screenLabel("/shifts")).toBe(TABS.find((t) => t.id === "shifts")!.label);
    expect(screenLabel("/admin/users")).toBe("Users & Permissions");
    expect(screenLabel("/admin/history")).toBe("Change history");
    expect(screenLabel("/admin")).toBe("Admin");
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "", "/" + "x".repeat(300)]) expect(screenLabel(bad)).toBeNull();
  });
  it("links the No access page with the path only, encoded", () => {
    expect(noAccessHref("/shifts?view=history")).toBe("/no-access?from=%2Fshifts");
    expect(noAccessHref("/admin/users#x")).toBe("/no-access?from=%2Fadmin%2Fusers");
  });
});

describe("ADR 0078: / opens the first screen the person sees", () => {
  it("is the first screen not hidden", () => {
    expect(firstVisiblePath(new Set())).toBe("/today"); // #1256: Today first
  });
});
