import { describe, expect, it } from "vitest";
import { forwardVerdict, framedRedirect, isPlanningHref, isAdminOnlyPlannerPath, planningRefusal, plannerFrameSrc, plannerHref, plannerRequestHeaders, plannerResponseHeaders, plannerSectionOf, plannerTarget, PLANNING_HREF, stripTrailingSlash } from "./planning";
import { canSeePath, hiddenWithKeys } from "./tabs";

describe("planning links", () => {
  it("knows a link into the planner from one of this app", () => {
    expect(isPlanningHref(PLANNING_HREF)).toBe(true);
    expect(isPlanningHref("/planning")).toBe(true);
    expect(isPlanningHref("/planning/plans/?path=x")).toBe(true);
    expect(isPlanningHref("/planningx")).toBe(false);
    expect(isPlanningHref("/tracker")).toBe(false);
  });
});

describe("forward auth", () => {
  const page = { method: "GET", accept: "text/html,application/xhtml+xml" };
  it("lets a signed-in account with the key through", () => {
    expect(forwardVerdict({ signedIn: true, allowed: true, ...page })).toEqual({ status: 200 });
    expect(forwardVerdict({ signedIn: true, allowed: true, method: "POST", accept: "application/json" })).toEqual({ status: 200 });
  });
  it("sends a page load without a session to the sign-in page, a fetch gets 401", () => {
    expect(forwardVerdict({ signedIn: false, allowed: false, ...page })).toEqual({ status: 302, location: "/login" });
    expect(forwardVerdict({ signedIn: false, allowed: false, method: "GET", accept: "*/*" })).toEqual({ status: 401 });
    expect(forwardVerdict({ signedIn: false, allowed: false, method: "POST", accept: "text/html" })).toEqual({ status: 401 });
  });
  it("refuses an account without the key", () => {
    expect(forwardVerdict({ signedIn: true, allowed: false, ...page })).toEqual({ status: 403 });
  });
});

describe("the planning screen", () => {
  it("is hidden from whoever lacks its key, wherever the screens are read", () => {
    const hidden = hiddenWithKeys("", () => false);
    expect(canSeePath(hidden, "/planning")).toBe(false);
    expect(canSeePath(hiddenWithKeys("", (k) => k === "planning.use"), "/planning")).toBe(true);
  });
});

describe("the way to the planner", () => {
  it("keeps the path under /planning and the query", () => {
    expect(plannerTarget("http://planner:8765/", "/planning/plans/", "?path=a%2Fb")).toBe("http://planner:8765/planning/plans/?path=a%2Fb");
    expect(plannerTarget("http://planner:8765", "/planning", "")).toBe("http://planner:8765/planning");
  });
  it("never passes the session cookie, and says who asks", () => {
    const h = plannerRequestHeaders(new Headers({ cookie: "atc_session=secret", accept: "text/html", host: "x", "x-atc-user": "forged" }), { id: 7, name: "Bēda A" });
    expect(h.get("cookie")).toBeNull();
    expect(h.get("host")).toBeNull();
    expect(h.get("accept")).toBe("text/html");
    expect(h.get("x-atc-user-id")).toBe("7");
    expect(decodeURIComponent(h.get("x-atc-user")!)).toBe("Bēda A");
    expect(h.get("x-forwarded-prefix")).toBe("/planning");
  });
  it("never forwards the planner's key from a browser", () => {
    const h = plannerRequestHeaders(new Headers({ "x-planning-key": "guessed-key-0123456789", "content-length": "12" }), { id: 1, name: "A" });
    expect(h.get("x-planning-key")).toBeNull();
    expect(h.get("content-length")).toBeNull();
  });
  it("adds this server's own key for a signed-in person (audit H1: the planner answers only with it)", () => {
    const h = plannerRequestHeaders(new Headers({ "x-planning-key": "guessed-key-0123456789" }), { id: 1, name: "A" }, "server-key-0123456789abc");
    expect(h.get("x-planning-key")).toBe("server-key-0123456789abc");
    expect(plannerRequestHeaders(new Headers(), { id: 1, name: "A" }).get("x-planning-key")).toBeNull(); // no key (planningKey: unset or too short)
  });
  it("drops the planner's cookies and coding, and maps its own redirects here", () => {
    const h = plannerResponseHeaders(new Headers({ "set-cookie": "a=b", "content-encoding": "gzip", "content-type": "text/html", location: "http://planner:8765/plans/" }), "http://planner:8765");
    expect(h.get("set-cookie")).toBeNull();
    expect(h.get("content-encoding")).toBeNull();
    expect(h.get("content-type")).toBe("text/html");
    expect(h.get("location")).toBe("/planning/plans/");
    expect(plannerResponseHeaders(new Headers({ location: "http://planner:8765/planning/x" }), "http://planner:8765").get("location")).toBe("/planning/x");
    expect(plannerResponseHeaders(new Headers({ location: "/planning/y" }), "http://planner:8765").get("location")).toBe("/planning/y");
  });
  it("opens an SVG or XML file of the planner sandboxed; its pages and scripts as they are (SEC-9)", () => {
    const csp = (type: string) => plannerResponseHeaders(new Headers({ "content-type": type }), "http://planner:8765").get("content-security-policy");
    expect(csp("image/svg+xml")).toMatch(/sandbox/);
    expect(csp("application/xhtml+xml")).toMatch(/sandbox/);
    expect(csp("text/xml; charset=utf-8")).toMatch(/sandbox/);
    expect(csp("text/html; charset=utf-8")).toBeNull();
    expect(csp("application/javascript")).toBeNull();
    expect(csp("application/json")).toBeNull();
    expect(csp("image/png")).toBeNull();
  });
});

describe("trailing slashes", () => {
  it("strips this app's, keeps the planner's and the root", () => {
    expect(stripTrailingSlash("/tracker/")).toBe("/tracker");
    expect(stripTrailingSlash("/tracker")).toBe("/tracker");
    expect(stripTrailingSlash("/")).toBe("/");
    expect(stripTrailingSlash("/planning/plans/")).toBe("/planning/plans/");
    expect(stripTrailingSlash("/planning/")).toBe("/planning/");
  });
});

describe("Planning in this app's frame", () => {
  const page = { method: "GET", accept: "text/html,application/xhtml+xml", dest: "document", pathname: "/planning/plans/", search: "?path=a" };
  it("sends a page of the planner loaded on its own into the frame", () => {
    expect(framedRedirect(page)).toBe("/planner?p=%2Fplanning%2Fplans%2F%3Fpath%3Da");
  });
  it("serves the frame's own loads, the API, downloads and posts", () => {
    expect(framedRedirect({ ...page, dest: "iframe" })).toBeNull();
    expect(framedRedirect({ ...page, pathname: "/planning/api/download" })).toBeNull();
    expect(framedRedirect({ ...page, method: "POST" })).toBeNull();
    expect(framedRedirect({ ...page, accept: "application/json" })).toBeNull();
    expect(framedRedirect({ ...page, dest: null })).toBeNull();
  });
  it("frames only the planner's own pages", () => {
    expect(plannerFrameSrc("/planning/plans/?path=a")).toBe("/planning/plans/?path=a");
    expect(plannerFrameSrc(null)).toBe("/planning/");
    expect(plannerFrameSrc("https://evil.example/")).toBe("/planning/");
    expect(plannerFrameSrc("/planning//evil.example")).toBe("/planning/");
    expect(plannerFrameSrc("/tracker")).toBe("/planning/");
    // ".." (or its %2e spelling) never leads out of the planner
    expect(plannerFrameSrc("/planning/../admin/users")).toBe("/planning/");
    expect(plannerFrameSrc("/planning/%2e%2e/planner?p=x")).toBe("/planning/");
    expect(plannerFrameSrc("/planning/library/../plans/")).toBe("/planning/library/../plans/");
  });
});

describe("Planning's admin-only pages (#416)", () => {
  it("keeps the Database and Settings screens and the database calls for admins", () => {
    for (const p of ["/planning/database/", "/planning/database", "/planning/settings/", "/planning/settings/?x=1", "/planning/api/db/sync", "/planning/api/db/status"]) expect(isAdminOnlyPlannerPath(p), p).toBe(true);
    for (const p of ["/planning/", "/planning/library/", "/planning/new/", "/planning/api/table", "/planning/api/dbx", "/planning/databases/"]) expect(isAdminOnlyPlannerPath(p), p).toBe(false);
  });
  it("answers the same refusal to the router and to this app's pass-through", () => {
    expect(planningRefusal({ seesPlanning: true, isAdmin: false }, "/planning/new/")).toBeNull();
    expect(planningRefusal({ seesPlanning: true, isAdmin: false }, "/planning/database/")).toMatch(/for admins/);
    expect(planningRefusal({ seesPlanning: true, isAdmin: true }, "/planning/api/db/sync")).toBeNull();
    expect(planningRefusal({ seesPlanning: false, isAdmin: true }, "/planning/")).toMatch(/not opened/);
  });
});

describe("Planning's pages in this app's menu", () => {
  it("links each page into the frame", () => {
    expect(plannerHref("/planning/")).toBe("/planner");
    expect(plannerHref("/planning/library/")).toBe("/planner?p=%2Fplanning%2Flibrary%2F");
  });
  it("lights the section the frame is on", () => {
    expect(plannerSectionOf(null)).toBe("/planning/");
    expect(plannerSectionOf("/planning/plans/view/?path=x")).toBe("/planning/");
    expect(plannerSectionOf("/planning/settings/")).toBe("/planning/");
    expect(plannerSectionOf("/planning/library/")).toBe("/planning/library/");
    expect(plannerSectionOf("/planning/unknown/")).toBe("/planning/");
  });
});
