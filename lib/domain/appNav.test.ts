import { describe, expect, it } from "vitest";
import { appNav, navHere, navSearchPages, type NavAccess, type NavLocation } from "./appNav";
import { matchPages } from "./globalSearch";

const ALL_PERMS = ["welding.edit", "tracker.shp", "painting.edit", "tracker.delivered", "lv.punching", "lv.bending", "lv.painting"];
const owner: NavAccess = { canSee: () => true, isAdmin: true, isOwner: true, perms: ALL_PERMS };
const at = (pathname: string, more: Partial<NavLocation> = {}): NavLocation => ({ pathname, line: "TR", ...more });
const hiding = (...hidden: string[]): NavAccess["canSee"] => (href) => !hidden.includes(href);
const pagesOf = (a: NavAccess, loc = at("/tracker")) => appNav(a, loc).map((s) => [s.id, s.pages.map((p) => p.label)]);

describe("appNav: the approved map (spec #103)", () => {
  it("ADR 0078: offers the owner Tracking, then Setup, and no assistant (Planning left 15-12)", () => {
    expect(pagesOf(owner)).toEqual([
      ["tracking", ["Dashboard", "Reports", "Plan Tracker", "Log"]],
      ["setup", ["Planning library", "Users & Permissions", "Change history"]],
    ]);
  });

  it("opens Tracking on the Dashboard, an entry of its own before Reports (#960)", () => {
    expect(appNav(owner, at("/tracker")).find((s) => s.id === "tracking")!.pages.find((p) => p.main)?.label).toBe("Dashboard");
    expect(navHere(appNav(owner, at("/dashboard")))?.page.label).toBe("Dashboard");
  });

  it("keeps what were menu entries as views of a page", () => {
    const views = (label: string) => appNav(owner, at("/tracker")).flatMap((s) => s.pages).find((p) => p.label === label)!.views.map((v) => v.label);
    // Beda 15-12: Closing's two screens are of the Log's views, switched on the screen (ENTRY_FACES);
    // the Shifts page's two views are two entries of the Log
    expect(views("Log")).toEqual(["Recorded", "Attendance", "Machine stops", "Closing", "MTR", "Data quality"]);
    // two entries (Beda 15-12: no stacked tab rows): the parts maps + gaps, and the factory settings
    expect(views("Planning library")).toEqual(["Planning library", "Factory settings"]);
    expect(views("Users & Permissions")).toEqual([]); // Feature flags left the app (Beda 15-12)
  });

  it("ADR 0110, ADR 0111: the planner's pages are not in the app; nor are Orders and Capacity (Beda 15-12)", () => {
    const nav = appNav({ ...owner, perms: ["welding.edit"] }, at("/tracker"));
    expect(nav.map((s) => s.id)).not.toContain("floor" as string);
    expect(nav.map((s) => s.id)).not.toContain("planning" as string);
    const labels = navSearchPages(nav).map((p) => p.label);
    for (const gone of ["Plans", "New plan", "Manual plan", "Free nesting", "Machine plan", "Orders Registry", "Capacity"]) expect(labels).not.toContain(gone);
    expect(navHere(appNav(owner, at("/planner")))).toBeNull();
    expect(navHere(appNav(owner, at("/orders")))).toBeNull();
    expect(navHere(appNav(owner, at("/capacity")))).toBeNull();
  });
});

describe("appNav: what an account may open", () => {
  it("an admin who is not the owner has no Users page", () => {
    const admin = appNav({ ...owner, isOwner: false }, at("/tracker")).find((s) => s.id === "setup")!;
    expect(admin.pages.map((p) => p.label)).toEqual(["Planning library", "Change history"]);
  });

  it("leaves out a screen switched off, and a page opens on the view that is left", () => {
    const nav = appNav({ ...owner, canSee: hiding("/closeout", "/trace", "/log", "/shifts") }, at("/tracker"));
    const tracking = nav.find((s) => s.id === "tracking")!;
    expect(tracking.pages.map((p) => p.label)).toEqual(["Dashboard", "Reports", "Plan Tracker", "Closing"]);
    expect(tracking.pages[3]).toMatchObject({ href: "/dashboards/closeout", views: [] });
    expect(navSearchPages(nav).map((p) => p.label)).not.toContain("Trace");
  });

  it("opens the Plan Tracker on the line whose tracker the account sees", () => {
    const nav = appNav({ ...owner, canSee: hiding("/tracker", "/tracker?line=TR") }, at("/handover"));
    expect(nav.find((s) => s.id === "tracking")!.pages[2]).toMatchObject({ label: "Plan Tracker", href: "/tracker?line=LV" });
  });

  it("a non-admin sees the Planning library, open to whoever opens it (ADR 0043)", () => {
    const nav = appNav({ canSee: () => true, isAdmin: false, isOwner: false, perms: [] }, at("/tracker"));
    const admin = nav.find((s) => s.id === "setup")!;
    expect(admin.pages.map((p) => p.label)).toEqual(["Planning library"]);
    expect(admin.pages.find((p) => p.label === "Planning library")!.views.map((v) => v.href)).toEqual(["/admin/library", "/admin/library?table=depts"]);
  });

  it("with the Planning library closed to the account, its page is gone", () => {
    const nav = appNav({ ...owner, canSee: hiding("/admin/library") }, at("/tracker"));
    expect(nav.find((s) => s.id === "setup")!.pages.map((p) => p.label)).toEqual(["Users & Permissions", "Change history"]);
  });
});

describe("navHere: the section, page and view of an address", () => {
  const here = (loc: NavLocation, a: NavAccess = owner) => {
    const h = navHere(appNav(a, loc));
    return h ? [h.section.id, h.page.label, h.view?.label ?? null] : null;
  };

  it("lights a view's page and the view", () => {
    expect(here(at("/dashboards/closeout"))).toEqual(["tracking", "Log", "Closing"]);
    expect(here(at("/closeout"))).toEqual(["tracking", "Log", "Closing"]);
    expect(here(at("/log"))).toEqual(["tracking", "Log", "Recorded"]);
    expect(here(at("/log/mtr"))).toEqual(["tracking", "Log", "MTR"]);
    expect(here(at("/log/quality"))).toEqual(["tracking", "Log", "Data quality"]);
    // Trace opens from the Plan Tracker and lights it (no entry of its own, Beda 15-12)
    expect(here(at("/trace", { search: "mo=MO-1" }))).toEqual(["tracking", "Plan Tracker", null]);
    expect(here(at("/admin/library"))).toEqual(["setup", "Planning library", "Planning library"]);
    expect(here(at("/admin/library", { search: "table=gaps&gap=maps" }))).toEqual(["setup", "Planning library", "Planning library"]);
    expect(here(at("/admin/library", { search: "table=routing" }))).toEqual(["setup", "Planning library", "Factory settings"]);
    expect(here(at("/admin/library", { search: "table=hours" }))).toEqual(["setup", "Planning library", "Factory settings"]);
  });

  it("lights the Planning library", () => {
    expect(here(at("/admin/library"))?.slice(0, 2)).toEqual(["setup", "Planning library"]);
  });

  it("keeps the day and the section between Attendance and Machine stops (the Shifts page's two views)", () => {
    const shiftViews = (loc: NavLocation) => appNav(owner, loc).flatMap((s) => s.pages).find((p) => p.id === "log")!.views
      .filter((v) => v.href.startsWith("/shifts")).map((v) => [v.href, v.on]);
    expect(shiftViews(at("/shifts", { search: "day=2026-12-01&sec=welding&view=downtime" }))).toEqual([["/shifts?day=2026-12-01&sec=welding&view=attendance", false], ["/shifts?day=2026-12-01&sec=welding&view=downtime", true]]);
    // from another page they open plain
    expect(shiftViews(at("/tracker", { search: "view=weekly" }))).toEqual([["/shifts?view=attendance", false], ["/shifts?view=downtime", false]]);
  });

  it("lights the page of an address under it, and nothing outside the menu", () => {
    expect(here(at("/import"))).toBeNull(); // an old address
    expect(here(at("/tracker/find"))).toEqual(["tracking", "Plan Tracker", null]);
    expect(here(at("/shifts"))).toEqual(["tracking", "Log", "Attendance"]);
    expect(here(at("/shifts", { search: "view=downtime" }))).toEqual(["tracking", "Log", "Machine stops"]);
    expect(here(at("/reports/dashboard"))).toEqual(["tracking", "Reports", "Reports"]);
    expect(here(at("/reports/catalog"))).toEqual(["tracking", "Reports", "Catalog"]); // #953
    expect(here(at("/inbox"))).toBeNull();
    expect(here(at("/"))).toBeNull();
  });
});

describe("navSearchPages: every page and view by a name of its own", () => {
  const found = navSearchPages(appNav(owner, at("/tracker")));
  const hrefOf = (label: string) => found.find((p) => p.label === label)?.href;

  it("finds what the menu no longer lists", () => {
    expect(hrefOf("Machine stops")).toBe("/shifts?view=downtime");
    expect(hrefOf("Closed dashboard")).toBe("/dashboards/closeout");
    expect(hrefOf("Machine output")).toBeUndefined(); // left the app: the Recorded rows hold it (Beda 16-12, #910)
    expect(hrefOf("Assembly readiness")).toBeUndefined(); // left the app: the Plan Tracker's statuses (Beda 15-12)
    expect(hrefOf("Trace")).toBe("/trace");
    expect(hrefOf("Feature flags")).toBeUndefined(); // left the app (Beda 15-12)
    expect(hrefOf("Planning library")).toBe("/admin/library");
    expect(hrefOf("LV Punching")).toBeUndefined(); // the Floor left the app (Beda 09-12 17:29)
    expect(hrefOf("AI assistant settings")).toBeUndefined(); // the assistant left the app (ADR 0077)
  });

  it("finds a view by the name its page's switch shows", () => {
    const first = (text: string) => matchPages(found, text)[0]?.href;
    expect(first("permissions")).toBe("/admin/users");
    expect(first("waiting")).toBe("/closeout");
  });

  it("says each one's section and lists none twice", () => {
    expect(found.find((p) => p.label === "Plan Tracker")?.group).toBe("Tracking");
    expect(found.some((p) => p.label === "Daily log")).toBe(false); // out of the app (Beda 09-12 16:04)
    expect(new Set(found.map((p) => p.href)).size).toBe(found.length);
  });
});
