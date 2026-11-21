import { describe, it, expect } from "vitest";
import { planLastVisit, reopenStep, viewStorageKey } from "./lastVisit";

const store = (entries: Record<string, string>) => (key: string) => entries[key] ?? null;

describe("planLastVisit", () => {
  it("reopens the tab's last URL on a bare arrival, and saves nothing then", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "", arriving: true, read: store({ "closeout:last": "/closeout?view=dashboard&range=month" }) });
    expect(p).toEqual({ redirect: "/closeout?view=dashboard&range=month", save: [] });
  });

  it("opens on the defaults when nothing was left, and remembers them", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "", arriving: true, read: store({}) });
    expect(p).toEqual({ redirect: null, save: [{ key: "closeout:last", url: "/closeout" }] });
  });

  it("lets an explicit link win over the memory, and remembers it in turn", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "view=dashboard&range=7d", arriving: true, view: "dashboard", read: store({ "closeout:last": "/closeout?view=dashboard&range=month", "closeout:last:dashboard": "/closeout?view=dashboard&range=month" }) });
    expect(p.redirect).toBeNull();
    expect(p.save).toEqual([{ key: "closeout:last", url: "/closeout?view=dashboard&range=7d" }, { key: "closeout:last:dashboard", url: "/closeout?view=dashboard&range=7d" }]);
  });

  it("reopens a view as it was left when only the view switch is in the link — on landing, or on the switch itself", () => {
    const saved = "/closeout?view=dashboard&range=month&compare=lastMonth&product=Mono+Box";
    const read = store({ "closeout:last": "/closeout?view=log", "closeout:last:dashboard": saved });
    expect(planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "view=dashboard", arriving: true, view: "dashboard", read })).toEqual({ redirect: saved, save: [] });
    expect(planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "view=dashboard", arriving: false, viewChanged: true, view: "dashboard", read })).toEqual({ redirect: saved, save: [] });
  });

  it("a switch to the bare path opens that view, never the tab's last one", () => {
    // Consumables: "Log" is /consumables itself, while the tab's last URL is the dashboard's
    const p = planLastVisit({ storageKey: "consumables:last", pathname: "/consumables", qs: "", arriving: false, viewChanged: true, view: "log", read: store({ "consumables:last": "/consumables?view=dashboard&from=2026-10-01&to=2026-10-15" }) });
    expect(p.redirect).toBeNull();
    expect(p.save).toEqual([{ key: "consumables:last", url: "/consumables" }, { key: "consumables:last:log", url: "/consumables?view=log" }]);
  });

  it("keeps each view's memory apart: the log does not overwrite the dashboard's", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "view=log", arriving: false, forget: ["day"], view: "log", read: store({}) });
    expect(p.save).toEqual([{ key: "closeout:last", url: "/closeout?view=log" }, { key: "closeout:last:log", url: "/closeout?view=log" }]);
    expect(p.save.some((s) => s.key === "closeout:last:dashboard")).toBe(false);
  });

  it("does not reopen anything once on the page, only remembers", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "view=dashboard", arriving: false, view: "dashboard", read: store({ "closeout:last:dashboard": "/closeout?view=dashboard&range=month" }) });
    expect(p.redirect).toBeNull();
    expect(p.save[1]).toEqual({ key: "closeout:last:dashboard", url: "/closeout?view=dashboard" });
  });

  it("lays what the switch carries over the view's memory", () => {
    const read = store({ "consumables:last:powder": "/consumables?view=powder&month=2026-09&from=2026-08-01&to=2026-08-31" });
    const p = planLastVisit({ storageKey: "consumables:last", pathname: "/consumables", qs: "from=2026-10-01&to=2026-10-15&view=powder", arriving: false, viewChanged: true, view: "powder", carry: ["from", "to"], read });
    expect(p.redirect).toBe("/consumables?view=powder&month=2026-09&from=2026-10-01&to=2026-10-15");
    // no period on the link: none on the reopened view either
    const q = planLastVisit({ storageKey: "consumables:last", pathname: "/consumables", qs: "view=powder", arriving: false, viewChanged: true, view: "powder", carry: ["from", "to"], read });
    expect(q.redirect).toBe("/consumables?view=powder&month=2026-09");
    // a link with anything else on it is explicit
    const r = planLastVisit({ storageKey: "consumables:last", pathname: "/consumables", qs: "view=powder&month=2026-07", arriving: true, view: "powder", carry: ["from", "to"], read });
    expect(r.redirect).toBeNull();
  });

  it("remembers a view under the name the page resolved, not the link's alias", () => {
    const p = planLastVisit({ storageKey: "consumables:last", pathname: "/consumables", qs: "view=monthly&from=2026-10-01", arriving: false, view: "dashboard", read: store({}) });
    expect(p.save).toEqual([{ key: "consumables:last", url: "/consumables?view=monthly&from=2026-10-01" }, { key: "consumables:last:dashboard", url: "/consumables?view=dashboard&from=2026-10-01" }]);
  });

  it("drops the forgotten keys from what is remembered", () => {
    const p = planLastVisit({ storageKey: "closeout:last", pathname: "/closeout", qs: "day=2026-09-01&view=log", arriving: false, forget: ["day"], read: store({}) });
    expect(p.save).toEqual([{ key: "closeout:last", url: "/closeout?view=log" }]);
  });

  it("never reopens a forgotten key kept before it was forgotten (the dashboard's TR plan)", () => {
    const read = store({ "dashboard:last": "/?plan=46&scope=TR" });
    expect(planLastVisit({ storageKey: "dashboard:last", pathname: "/", qs: "", arriving: true, forget: ["plan"], read })).toEqual({ redirect: "/?scope=TR", save: [] });
    // only the plan was kept: the page opens bare, on this week's
    expect(planLastVisit({ storageKey: "dashboard:last", pathname: "/", qs: "", arriving: true, forget: ["plan"], read: store({ "dashboard:last": "/?plan=46" }) }).redirect).toBeNull();
  });

  it("never reopens the URL already on screen, nor one of another path", () => {
    expect(planLastVisit({ storageKey: "k", pathname: "/closeout", qs: "", arriving: true, read: store({ k: "/closeout" }) }).redirect).toBeNull();
    expect(planLastVisit({ storageKey: "k", pathname: "/closeout", qs: "", arriving: true, read: store({ k: "/material?x=1" }) }).redirect).toBeNull();
    expect(planLastVisit({ storageKey: "k", pathname: "/closeout", qs: "view=dashboard", arriving: true, view: "dashboard", read: store({ "k:dashboard": "/closeout?view=dashboard" }) }).redirect).toBeNull();
  });

  it("names a view's memory after the tab's key", () => {
    expect(viewStorageKey("consumables:last", "powder")).toBe("consumables:last:powder");
  });
});

describe("planLastVisit and the product line", () => {
  it("keeps the line out of a line's own memory — a bare arrival opens on the person's own", () => {
    const p = planLastVisit({ storageKey: "material:last", pathname: "/material", qs: "line=LV&month=2026-10", arriving: false, read: store({}) });
    expect(p.save).toEqual([{ key: "material:last", url: "/material?month=2026-10" }]);
  });

  it("reopens the tab as it was left on the line the address names", () => {
    const p = planLastVisit({ storageKey: "material:last", pathname: "/material", qs: "line=LV", arriving: true, read: store({ "material:last": "/material?month=2026-10" }) });
    expect(p).toEqual({ redirect: "/material?month=2026-10&line=LV", save: [] });
  });

  it("lets the view switch reopen a view with the line carried along", () => {
    const p = planLastVisit({ storageKey: "consumables:views", pathname: "/consumables", qs: "view=powder&line=LV", arriving: true, view: "powder", read: store({ "consumables:views:powder": "/consumables?view=powder&month=2026-09" }) });
    expect(p.redirect).toBe("/consumables?view=powder&month=2026-09&line=LV");
  });
});

describe("planLastVisit on a screen with a line switch of its own", () => {
  const tracker = { storageKey: "TR:tracker:last", pathname: "/tracker", lineMemory: { key: "tracker:last", own: "TR" as const } };

  it("remembers the line the screen was left on, unless it is the person's own", () => {
    const lv = planLastVisit({ ...tracker, storageKey: "LV:tracker:last", qs: "line=LV&closed=1", arriving: false, read: store({}) });
    expect(lv.save).toEqual([{ key: "LV:tracker:last", url: "/tracker?closed=1" }, { key: "tracker:last", url: "/tracker?closed=1&line=LV" }]);
    const own = planLastVisit({ ...tracker, qs: "line=TR&view=weekly", arriving: false, read: store({}) });
    expect(own.save).toEqual([{ key: "TR:tracker:last", url: "/tracker?view=weekly" }, { key: "tracker:last", url: "/tracker?view=weekly" }]);
    expect(planLastVisit({ ...tracker, qs: "", arriving: false, read: store({}) }).save[1]).toEqual({ key: "tracker:last", url: "/tracker" });
  });

  it("reopens the other line, or the view, on an arrival that names no line", () => {
    expect(planLastVisit({ ...tracker, qs: "", arriving: true, read: store({ "tracker:last": "/tracker?line=LV" }) })).toEqual({ redirect: "/tracker?line=LV", save: [] });
    expect(planLastVisit({ ...tracker, qs: "", arriving: true, read: store({ "tracker:last": "/tracker?view=weekly&plan=11", "TR:tracker:last": "/tracker?view=weekly&plan=11" }) }).redirect).toBe("/tracker?view=weekly&plan=11");
  });

  it("leaves a line the address names to that line's own memory", () => {
    // carried from the transformers' Daily log while the tracker was left on the panels
    const p = planLastVisit({ ...tracker, qs: "line=TR", arriving: true, read: store({ "tracker:last": "/tracker?line=LV", "TR:tracker:last": "/tracker?view=weekly" }) });
    expect(p.redirect).toBe("/tracker?view=weekly&line=TR");
  });

  it("opens an explicit link as it is, and stays put once on the page", () => {
    const read = store({ "tracker:last": "/tracker?line=LV" });
    expect(planLastVisit({ ...tracker, qs: "view=monthly", arriving: true, read }).redirect).toBeNull();
    // the Monthly switch leads to the bare path: that view, not the one left before
    expect(planLastVisit({ ...tracker, qs: "", arriving: false, read: store({ "tracker:last": "/tracker?view=weekly" }) }).redirect).toBeNull();
  });

  it("opens on the person's own line when the screen was left there on its defaults", () => {
    const p = planLastVisit({ ...tracker, qs: "", arriving: true, read: store({ "tracker:last": "/tracker", "TR:tracker:last": "/tracker" }) });
    expect(p.redirect).toBeNull();
  });

  it("keeps no line memory on a screen without the switch", () => {
    const p = planLastVisit({ storageKey: "TR:closeout:log", pathname: "/closeout", qs: "line=LV", arriving: false, read: store({}) });
    expect(p.save).toEqual([{ key: "TR:closeout:log", url: "/closeout" }]);
  });
});

describe("reopenStep", () => {
  const r = { from: "/tracker", to: "/tracker?line=LV" };

  it("has nothing to do with no reopen on its way, or once it has arrived", () => {
    expect(reopenStep(null, "/tracker")).toBe("go");
    expect(reopenStep(r, "/tracker?line=LV")).toBe("go");
  });

  it("waits while the address is still the one it left", () => {
    expect(reopenStep(r, "/tracker")).toBe("wait");
  });

  it("reopens once more when a navigation of the page's own took its place", () => {
    // the transformers' Status filter on All asks for the closed orders as the sheet mounts
    expect(reopenStep(r, "/tracker?closed=1")).toBe("again");
  });
});
