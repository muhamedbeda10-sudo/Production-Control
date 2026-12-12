import { describe, expect, it } from "vitest";
import { appNav, navHere, navSearchPages, type NavAccess, type NavLocation } from "./appNav";
import { matchPages } from "./globalSearch";

const ALL_PERMS = ["welding.edit", "tracker.shp", "painting.edit", "tracker.delivered", "lv.punching", "lv.bending", "lv.painting", "plant.manage", "workers.manage"];
const owner: NavAccess = { canSee: () => true, isAdmin: true, isOwner: true, perms: ALL_PERMS };
const at = (pathname: string, more: Partial<NavLocation> = {}): NavLocation => ({ pathname, line: "TR", ...more });
const hiding = (...hidden: string[]): NavAccess["canSee"] => (href) => !hidden.includes(href);
const pagesOf = (a: NavAccess, loc = at("/tracker")) => appNav(a, loc).map((s) => [s.id, s.pages.map((p) => p.label)]);

describe("appNav: the approved map (spec #103)", () => {
  it("offers the owner the assistant, then the two priorities, then Setup (ADR 0059, #509)", () => {
    expect(pagesOf({ ...owner, ai: true })).toEqual([
      ["assistant", ["AI assistant"]],
      ["tracking", ["Dashboard", "Plan Tracker", "Trace", "Log", "Shifts", "Closing"]],
      ["planning", ["Orders", "Plans", "Machine plan", "Capacity"]],
      ["setup", ["Plant", "Planning library", "Users", "Change history"]],
    ]);
  });

  it("leaves the assistant out for an account it is closed to, and lights it on its pages", () => {
    expect(pagesOf(owner).map(([id]) => id)).toEqual(["tracking", "planning", "setup"]);
    const nav = appNav({ ...owner, ai: true }, at("/ai", { search: "c=7" }));
    expect(navHere(nav)?.section.id).toBe("assistant");
    expect(nav[0].pages[0]).toMatchObject({ href: "/ai", views: [] });
  });

  it("opens Tracking on the Dashboard", () => {
    expect(appNav(owner, at("/tracker")).find((s) => s.id === "tracking")!.pages.find((p) => p.main)?.label).toBe("Dashboard");
  });

  it("keeps what were menu entries as views of a page", () => {
    const views = (label: string) => appNav(owner, at("/tracker")).flatMap((s) => s.pages).find((p) => p.label === label)!.views.map((v) => v.label);
    expect(views("Closing")).toEqual(["Waiting", "Closed"]);
    expect(views("Plant")).toEqual(["Machines", "Workers"]);
    expect(views("Planning library")).toEqual([]); // one view: the planner's Database left with ADR 0043 (#418)
    expect(views("Users")).toEqual(["Accounts", "AI assistant", "Feature flags"]);
    expect(views("Shifts")).toEqual(["Attendance", "Machine stops"]);
    expect(views("Plans")).toEqual([]);
  });

  it("opens Plans as Planning's main page", () => {
    const nav = appNav({ ...owner, perms: ["welding.edit"] }, at("/tracker"));
    expect(nav.find((s) => s.id === "planning")!.pages.find((p) => p.main)?.label).toBe("Plans");
    expect(nav.map((s) => s.id)).not.toContain("floor" as string);
  });
});

describe("appNav: what an account may open", () => {
  it("an admin who is not the owner has no Users page", () => {
    const admin = appNav({ ...owner, isOwner: false }, at("/tracker")).find((s) => s.id === "setup")!;
    expect(admin.pages.map((p) => p.label)).toEqual(["Plant", "Planning library", "Change history"]);
  });

  it("leaves out a screen switched off, and a page opens on the view that is left", () => {
    const nav = appNav({ ...owner, canSee: hiding("/closeout", "/trace", "/log") }, at("/tracker"));
    const tracking = nav.find((s) => s.id === "tracking")!;
    expect(tracking.pages.map((p) => p.label)).toEqual(["Dashboard", "Plan Tracker", "Shifts", "Closed dashboard"]);
    expect(tracking.pages[3]).toMatchObject({ href: "/dashboards/closeout", views: [] });
  });

  it("opens the Plan Tracker on the line whose tracker the account sees", () => {
    const nav = appNav({ ...owner, canSee: hiding("/tracker", "/tracker?line=TR") }, at("/handover"));
    expect(nav.find((s) => s.id === "tracking")!.pages[1]).toMatchObject({ label: "Plan Tracker", href: "/tracker?line=LV" });
  });

  it("a non-admin holding one admin key sees that page under its own name", () => {
    const nav = appNav({ canSee: () => true, isAdmin: false, isOwner: false, perms: ["plant.manage"] }, at("/tracker"));
    const admin = nav.find((s) => s.id === "setup")!;
    // Planning's library is open to whoever opens Planning (ADR 0043)
    expect(admin.pages.map((p) => p.label)).toEqual(["Plant Setup", "Planning library"]);
    expect(admin.pages.find((p) => p.label === "Planning library")!.views).toEqual([]);
    expect(nav.find((s) => s.id === "planning")!.pages.map((p) => p.label)).toEqual(["Plans", "Machine plan", "Capacity"]);
  });

  it("with Planning closed to the account, its pages are gone", () => {
    const nav = appNav({ ...owner, canSee: hiding("/planner", "/admin/library") }, at("/tracker"));
    expect(nav.find((s) => s.id === "planning")!.pages.map((p) => p.label)).toEqual(["Orders", "Machine plan", "Capacity"]);
    expect(nav.find((s) => s.id === "setup")!.pages.map((p) => p.label)).toEqual(["Plant", "Users", "Change history"]);
  });
});

describe("navHere: the section, page and view of an address", () => {
  const here = (loc: NavLocation, a: NavAccess = owner) => {
    const h = navHere(appNav(a, loc));
    return h ? [h.section.id, h.page.label, h.view?.label ?? null] : null;
  };

  it("lights a view's page and the view", () => {
    expect(here(at("/dashboards/closeout"))).toEqual(["tracking", "Closing", "Closed"]);
    expect(here(at("/closeout"))).toEqual(["tracking", "Closing", "Waiting"]);
    expect(here(at("/admin/workers"))).toEqual(["setup", "Plant", "Workers"]);
    expect(here(at("/admin/ai"))).toEqual(["setup", "Users", "AI assistant"]);
  });

  it("reads the planner's page from the frame's address", () => {
    expect(here(at("/planner"))).toEqual(["planning", "Plans", null]);
    expect(here(at("/planner", { search: "p=/planning/new/" }))).toEqual(["planning", "Plans", null]);
    expect(here(at("/planner", { search: "p=/planning/plans/view/%3Fpath%3Dx" }))).toEqual(["planning", "Plans", null]);
    expect(here(at("/admin/library"))?.slice(0, 2)).toEqual(["setup", "Planning library"]);
  });

  it("keeps the day and the section between the Shifts page's two views", () => {
    const views = navHere(appNav(owner, at("/shifts", { search: "day=2026-12-01&sec=welding&view=downtime" })))!.page.views;
    expect(views.map((v) => [v.href, v.on])).toEqual([["/shifts?day=2026-12-01&sec=welding", false], ["/shifts?day=2026-12-01&sec=welding&view=downtime", true]]);
    // from another page they open plain
    expect(appNav(owner, at("/tracker", { search: "view=weekly" })).find((s) => s.id === "tracking")!.pages.find((p) => p.id === "shifts")!.views.map((v) => v.href)).toEqual(["/shifts", "/shifts?view=downtime"]);
  });

  it("lights the page of an address under it, and nothing outside the menu", () => {
    expect(here(at("/orders", { search: "view=weekly" }))?.[0]).toBe("planning");
    expect(here(at("/import"))).toBeNull(); // an old address, sent on to /orders
    expect(here(at("/tracker/find"))).toEqual(["tracking", "Plan Tracker", null]);
    expect(here(at("/shifts"))).toEqual(["tracking", "Shifts", "Attendance"]);
    expect(here(at("/shifts", { search: "view=downtime" }))).toEqual(["tracking", "Shifts", "Machine stops"]);
    expect(here(at("/dashboard"))).toEqual(["tracking", "Dashboard", "Overview"]);
    expect(here(at("/dashboard/management"))).toEqual(["tracking", "Dashboard", "Management report"]);
    expect(here(at("/inbox"))).toBeNull();
    expect(here(at("/"))).toBeNull();
  });
});

describe("navSearchPages: every page and view by a name of its own", () => {
  const found = navSearchPages(appNav(owner, at("/tracker")));
  const hrefOf = (label: string) => found.find((p) => p.label === label)?.href;

  it("finds what the menu no longer lists", () => {
    expect(hrefOf("New plan")).toBe("/planner?p=%2Fplanning%2Fnew%2F");
    // D124 (Planning-) the manual plan method: New plan opened on Manual
    expect(hrefOf("Manual plan")).toBe("/planner?p=%2Fplanning%2Fnew%2F%3Fmethod%3Dmanual");
    // #378 free nesting: a free list of parts nested without a plan
    expect(hrefOf("Free nesting")).toBe("/planner?p=%2Fplanning%2Ffree-nest%2F");
    expect(hrefOf("Machine stops")).toBe("/shifts?view=downtime");
    expect(hrefOf("Closed dashboard")).toBe("/dashboards/closeout");
    expect(hrefOf("Planning library")).toBe("/admin/library");
    expect(hrefOf("LV Punching")).toBeUndefined(); // the Floor left the app (Beda 09-12 17:29)
    expect(hrefOf("AI assistant settings")).toBe("/admin/ai");
  });

  it("finds a view by the name its page's switch shows", () => {
    const first = (text: string) => matchPages(found, text)[0]?.href;
    expect(first("machines")).toBe("/admin/plant");
    expect(first("accounts")).toBe("/admin/users");
    expect(first("waiting")).toBe("/closeout");
  });

  it("says each one's section and lists none twice", () => {
    expect(found.find((p) => p.label === "Plan Tracker")?.group).toBe("Tracking");
    expect(found.some((p) => p.label === "Daily log")).toBe(false); // out of the app (Beda 09-12 16:04)
    expect(new Set(found.map((p) => p.href)).size).toBe(found.length);
  });
});
