import { describe, expect, it } from "vitest";
import { appNav, navHere, navSearchPages, type NavAccess, type NavLocation } from "./appNav";
import { matchPages } from "./globalSearch";

const ALL_PERMS = ["cut.edit", "welding.edit", "tracker.shp", "painting.edit", "tracker.delivered", "lv.punching", "lv.bending", "lv.painting", "plant.manage", "workers.manage"];
const owner: NavAccess = { canSee: () => true, isAdmin: true, isOwner: true, perms: ALL_PERMS };
const at = (pathname: string, more: Partial<NavLocation> = {}): NavLocation => ({ pathname, line: "TR", ...more });
const hiding = (...hidden: string[]): NavAccess["canSee"] => (href) => !hidden.includes(href);
const pagesOf = (a: NavAccess, loc = at("/tracker")) => appNav(a, loc).map((s) => [s.id, s.pages.map((p) => p.label)]);

describe("appNav: the approved map (spec #103)", () => {
  it("offers the owner 14 pages in 6 sections (the old app's menu, the tracking engine's screens inside it: Beda 9 Dec 2026)", () => {
    expect(pagesOf(owner)).toEqual([
      ["planning", ["Orders", "Plans", "Machine plan", "Capacity"]],
      ["tracking", ["Production dashboard", "Plan Tracker", "Daily log", "Closing", "Trace"]],
      ["floor", ["Floor"]],
      ["material", ["Material"]],
      ["shifts", ["Shifts"]],
      ["admin", ["Plant", "Planning library", "Users", "Change history"]],
    ]);
  });

  it("keeps what were menu entries as views of a page", () => {
    const views = (label: string) => appNav(owner, at("/tracker")).flatMap((s) => s.pages).find((p) => p.label === label)!.views.map((v) => v.label);
    expect(views("Closing")).toEqual(["Waiting", "Closed"]);
    expect(views("Plant")).toEqual(["Machines", "Workers"]);
    expect(views("Planning library")).toEqual(["Library", "Database"]);
    expect(views("Users")).toEqual(["Accounts", "AI assistant"]);
    expect(views("Floor")).toEqual(["3D Floor", "Fabrication", "Welding", "Shot Blast", "Painting", "Delivered", "Punching", "Bending", "Painting"]);
    expect(views("Shifts")).toEqual(["Attendance", "Machine Logs", "Machine stops"]);
    expect(views("Plans")).toEqual([]);
    expect(views("Plan Tracker")).toEqual(["TX", "MB", "LV", "Delayed MOs", "MTR / W49"]);
    expect(views("Daily log")).toEqual(["Report", "MO Items", "Paper gaps"]);
  });

  it("names the Floor's departments under their line", () => {
    const floor = appNav(owner, at("/floor"))[2].pages[0];
    expect(floor.views.map((v) => v.group)).toEqual([undefined, "Transformers", "Transformers", "Transformers", "Transformers", "Transformers", "LV Panels", "LV Panels", "LV Panels"]);
  });

  it("opens Plans as Planning's main page and Floor on the first department the person records in", () => {
    const nav = appNav({ ...owner, perms: ["welding.edit"] }, at("/tracker"));
    expect(nav[0].pages.find((p) => p.main)?.label).toBe("Plans");
    expect(nav[2].pages[0].href).toBe("/worklist/welding?line=TR");
  });
});

describe("appNav: what an account may open", () => {
  it("a worker of one department gets Floor as that department, and no Administration", () => {
    const worker: NavAccess = { canSee: hiding("/floor", "/planner", "/cutplan", "/capacity"), isAdmin: false, isOwner: false, perms: ["cut.edit"] };
    const nav = appNav(worker, at("/worklist/cut"));
    expect(nav.map((s) => s.id)).toEqual(["tracking", "floor", "material", "shifts"]);
    const floor = nav[1].pages[0];
    expect(floor).toMatchObject({ label: "Fabrication Worklist", href: "/worklist/cut?line=TR", views: [], on: true });
  });

  it("names the page Floor when a one-department worker opens another department", () => {
    const worker: NavAccess = { canSee: hiding("/floor"), isAdmin: false, isOwner: false, perms: ["cut.edit"] };
    const floor = (path: string) => appNav(worker, at(path)).find((s) => s.id === "floor")!.pages[0];
    expect(floor("/worklist/cut")).toMatchObject({ label: "Fabrication Worklist", icon: "laser", on: true });
    expect(floor("/worklist/welding")).toMatchObject({ label: "Floor", icon: "floor", href: "/worklist/cut?line=TR", on: true });
  });

  it("an admin who is not the owner has no Users page", () => {
    const admin = appNav({ ...owner, isOwner: false }, at("/tracker")).find((s) => s.id === "admin")!;
    expect(admin.pages.map((p) => p.label)).toEqual(["Plant", "Planning library", "Change history"]);
  });

  it("someone who records on the panels alone opens Floor on Punching, with the whole picker", () => {
    const lv: NavAccess = { canSee: () => true, isAdmin: false, isOwner: false, perms: ["lv.punching", "lv.bending", "lv.painting"] };
    const nav = appNav(lv, at("/tracker", { line: "LV" }));
    expect(nav.map((s) => s.id)).toEqual(["planning", "tracking", "floor", "material", "shifts", "admin"]);
    expect(nav[2].pages[0]).toMatchObject({ label: "Floor", href: "/worklist/punching?line=LV" });
    expect(nav[2].pages[0].views).toHaveLength(9);
  });

  it("leaves out a screen switched off, and a page opens on the view that is left", () => {
    const nav = appNav({ ...owner, canSee: hiding("/closeout", "/trace") }, at("/tracker"));
    const tracking = nav.find((s) => s.id === "tracking")!;
    expect(tracking.pages.map((p) => p.label)).toEqual(["Production dashboard", "Plan Tracker", "Daily log", "Closed dashboard"]);
    expect(tracking.pages[3]).toMatchObject({ href: "/dashboards/closeout", views: [] });
  });

  it("opens the Dashboard first and the Plan Tracker on TX; without the report neither is there", () => {
    expect(appNav(owner, at("/orders"))[1].pages[0]).toMatchObject({ href: "/report/dashboard" });
    expect(appNav(owner, at("/orders"))[1].pages[1]).toMatchObject({ label: "Plan Tracker", href: "/report/tx-plan" });
    const nav = appNav({ ...owner, canSee: hiding("/report") }, at("/orders"));
    expect(nav.find((s) => s.id === "tracking")!.pages.map((p) => p.label)).toEqual(["Closing", "Trace"]);
  });

  it("a non-admin holding one admin key sees that page under its own name", () => {
    const nav = appNav({ canSee: () => true, isAdmin: false, isOwner: false, perms: ["plant.manage"] }, at("/tracker"));
    const admin = nav.find((s) => s.id === "admin")!;
    // Planning's library is open to whoever opens Planning, as before
    expect(admin.pages.map((p) => p.label)).toEqual(["Plant Setup", "Planning library"]);
    expect(nav[0].pages.map((p) => p.label)).toEqual(["Plans", "Machine plan", "Capacity"]);
  });

  it("with Planning closed to the account, its pages are gone", () => {
    const nav = appNav({ ...owner, canSee: hiding("/planner") }, at("/tracker"));
    expect(nav[0].pages.map((p) => p.label)).toEqual(["Orders", "Machine plan", "Capacity"]);
    expect(nav.find((s) => s.id === "admin")!.pages.map((p) => p.label)).toEqual(["Plant", "Users", "Change history"]);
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
    expect(here(at("/admin/workers"))).toEqual(["admin", "Plant", "Workers"]);
    expect(here(at("/admin/ai"))).toEqual(["admin", "Users", "AI assistant"]);
  });

  it("reads the planner's page from the frame's address", () => {
    expect(here(at("/planner"))).toEqual(["planning", "Plans", null]);
    expect(here(at("/planner", { search: "p=/planning/new/" }))).toEqual(["planning", "Plans", null]);
    expect(here(at("/planner", { search: "p=/planning/plans/view/%3Fpath%3Dx" }))).toEqual(["planning", "Plans", null]);
    expect(here(at("/planner", { search: "p=/planning/library/" }))).toEqual(["admin", "Planning library", "Library"]);
    expect(here(at("/planner", { search: "p=/planning/database/" }))).toEqual(["admin", "Planning library", "Database"]);
  });

  it("keeps the day and the section between the Shifts page's two views", () => {
    const views = navHere(appNav(owner, at("/shifts", { search: "day=2026-12-01&sec=welding&view=downtime" })))!.page.views;
    expect(views.map((v) => [v.href, v.on])).toEqual([["/report/attendance", false], ["/report/machines", false], ["/shifts?day=2026-12-01&sec=welding&view=downtime", true]]);
    // from another page they open plain
    expect(appNav(owner, at("/tracker", { search: "view=weekly" })).find((s) => s.id === "shifts")!.pages[0].views.map((v) => v.href)).toEqual(["/report/attendance", "/report/machines", "/shifts?view=downtime"]);
  });

  it("tells the two lines' Painting apart", () => {
    const view = (line: "TR" | "LV") => navHere(appNav(owner, at("/worklist/painting", { line })))!.view!;
    expect(view("TR")).toMatchObject({ label: "Painting", group: "Transformers" });
    expect(view("LV")).toMatchObject({ label: "Painting", group: "LV Panels" });
  });

  it("lights the page of an address under it, and nothing outside the menu", () => {
    expect(here(at("/import"))).toEqual(["planning", "Orders", null]);
    expect(here(at("/report/tx-plan"))).toEqual(["tracking", "Plan Tracker", "TX"]);
    expect(here(at("/report/details"))).toEqual(["tracking", "Plan Tracker", null]);
    expect(here(at("/report/daily"))).toEqual(["tracking", "Daily log", "Report"]);
    expect(here(at("/report/attendance"))).toEqual(["shifts", "Shifts", "Attendance"]);
    expect(here(at("/shifts", { search: "view=downtime" }))).toEqual(["shifts", "Shifts", "Machine stops"]);
    expect(here(at("/floor"))).toEqual(["floor", "Floor", "3D Floor"]);
    expect(here(at("/inbox"))).toBeNull();
    expect(here(at("/"))).toBeNull();
  });
});

describe("navSearchPages: every page and view by a name of its own", () => {
  const found = navSearchPages(appNav(owner, at("/tracker")));
  const hrefOf = (label: string) => found.find((p) => p.label === label)?.href;

  it("finds what the menu no longer lists", () => {
    expect(hrefOf("New plan")).toBe("/planner?p=%2Fplanning%2Fnew%2F");
    // D190 (Planning-, was D124) the manual plan method: New plan opened on Manual
    expect(hrefOf("Manual plan")).toBe("/planner?p=%2Fplanning%2Fnew%2F%3Fmethod%3Dmanual");
    expect(hrefOf("Machine stops")).toBe("/shifts?view=downtime");
    expect(hrefOf("Closed dashboard")).toBe("/dashboards/closeout");
    expect(hrefOf("Planning database")).toBe("/planner?p=%2Fplanning%2Fdatabase%2F");
    expect(hrefOf("LV Punching")).toBe("/worklist/punching?line=LV");
    expect(hrefOf("AI assistant settings")).toBe("/admin/ai");
  });

  it("finds a view by the name its page's switch shows", () => {
    const first = (text: string) => matchPages(found, text)[0]?.href;
    expect(first("machines")).toBe("/admin/plant");
    expect(first("accounts")).toBe("/admin/users");
    expect(first("waiting")).toBe("/closeout");
  });

  it("says each one's section and lists none twice", () => {
    expect(found.find((p) => p.label === "Daily report")?.group).toBe("Tracking");
    expect(new Set(found.map((p) => p.href)).size).toBe(found.length);
  });

  it("lists every department for someone the menu shows one", () => {
    const worker: NavAccess = { canSee: hiding("/floor"), isAdmin: false, isOwner: false, perms: ["cut.edit"] };
    const labels = navSearchPages(appNav(worker, at("/tracker"))).map((p) => p.label);
    expect(labels).toContain("Welding Worklist");
    expect(labels).toContain("LV Bending");
  });
});
