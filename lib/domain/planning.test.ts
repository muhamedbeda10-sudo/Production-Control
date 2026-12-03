import { describe, expect, it } from "vitest";
import { forwardVerdict, isPlanningHref, PLANNING_HREF } from "./planning";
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

describe("the way to the planner", async () => {
  const { plannerTarget, plannerRequestHeaders, plannerResponseHeaders } = await import("./planning");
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
  it("drops the planner's cookies and coding, and maps its own redirects here", () => {
    const h = plannerResponseHeaders(new Headers({ "set-cookie": "a=b", "content-encoding": "gzip", "content-type": "text/html", location: "http://planner:8765/plans/" }), "http://planner:8765");
    expect(h.get("set-cookie")).toBeNull();
    expect(h.get("content-encoding")).toBeNull();
    expect(h.get("content-type")).toBe("text/html");
    expect(h.get("location")).toBe("/planning/plans/");
    expect(plannerResponseHeaders(new Headers({ location: "http://planner:8765/planning/x" }), "http://planner:8765").get("location")).toBe("/planning/x");
    expect(plannerResponseHeaders(new Headers({ location: "/planning/y" }), "http://planner:8765").get("location")).toBe("/planning/y");
  });
});

describe("trailing slashes", async () => {
  const { stripTrailingSlash } = await import("./planning");
  it("strips this app's, keeps the planner's and the root", () => {
    expect(stripTrailingSlash("/tracker/")).toBe("/tracker");
    expect(stripTrailingSlash("/tracker")).toBe("/tracker");
    expect(stripTrailingSlash("/")).toBe("/");
    expect(stripTrailingSlash("/planning/plans/")).toBe("/planning/plans/");
    expect(stripTrailingSlash("/planning/")).toBe("/planning/");
  });
});
