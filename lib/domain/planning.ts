// The Planning section: the cutting-plan app (the planning engine and its
// screens, this repo's planner/ folder) runs beside Production-Control on the same server
// and is opened under this app's own address, /planning/. The server's router
// sends /planning/* to it only after this app says the person may: it asks
// GET /api/auth/forward with the person's cookie (forward auth), so the one
// sign-in of Production-Control opens both and nobody reaches the planner
// without it. Pure: the paths and the answer the check gives.

/** Where the planner is served — the router strips it before the planner. */
export const PLANNING_PATH = "/planning";
/** The link the menus open (its home page). */
export const PLANNING_HREF = "/planning/";
/** This app's page that holds Planning in a frame, under this app's own
 *  menu — the planner's own bar and menu hide inside a frame, so there is
 *  one navigation. A page of the planner opened on its own is sent here. */
export const PLANNER_PAGE = "/planner";

/** A link into the planner — a page of another app: the browser loads it
 *  whole, never Next's client navigation. */
export function isPlanningHref(href: string): boolean {
  return href === PLANNING_PATH || href.startsWith(`${PLANNING_PATH}/`) || href.startsWith(`${PLANNING_PATH}?`);
}

/** The planner's Library and Database pages, gone since the library is this app's (ADR 0043, #418): an old link to
 *  either opens Admin › Planning library. */
const RETIRED_PLANNER = ["/planning/library/", "/planning/database/"];
export const PLAN_LIBRARY_PAGE = "/admin/library";
/** Where an old link to a retired page of Planning goes now (null: the page is still the planner's). */
export function retiredPlannerPage(p: string | null | undefined): string | null {
  const path = `${(p ?? "").split("?")[0].replace(/\/+$/, "")}/`;
  return RETIRED_PLANNER.some((r) => path.startsWith(r)) ? PLAN_LIBRARY_PAGE : null;
}

/** Planning's pages for admins alone (#416): its Settings screen (version, paths). */
const ADMIN_ONLY_PLANNER = [`${PLANNING_PATH}/settings/`];

/** A request under /planning only an admin (the owner is one) may make. */
export function isAdminOnlyPlannerPath(pathname: string): boolean {
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return ADMIN_ONLY_PLANNER.some((p) => path.startsWith(p));
}

/** Why a signed-in account may not make this request under /planning — null: it may. One answer for the
 *  router's forward auth (app/api/auth/forward) and this app's own pass-through (app/planning). */
export function planningRefusal(a: { seesPlanning: boolean; isAdmin: boolean }, pathname: string): string | null {
  if (!a.seesPlanning) return "Planning is not opened for this account — ask the owner (Users & Permissions → Planning).";
  return isAdminOnlyPlannerPath(pathname) && !a.isAdmin ? "Planning's Settings are for admins." : null;
}

/** This app's link to a page of Planning: the page with the frame, opened on it. */
export const plannerHref = (path: string): string => (path === PLANNING_HREF ? PLANNER_PAGE : `${PLANNER_PAGE}?p=${encodeURIComponent(path)}`);

/** What the frame opens: a page of the planner the address names (?p=), else its home. */
export function plannerFrameSrc(p: string | null | undefined): string {
  const asked = (p ?? "").trim();
  // only a path of the planner — never another site or another of this app's
  // pages, also not by way of "..": the path as the browser resolves it must
  // still be the planner's
  if (!isPlanningHref(asked) || asked.includes("//") || /[\\\s]/.test(asked)) return PLANNING_HREF;
  const resolved = new URL(asked, "http://frame.invalid");
  return resolved.host === "frame.invalid" && isPlanningHref(resolved.pathname) ? asked : PLANNING_HREF;
}

/** A browser loading a page (not a fetch, a script or a file). */
function isPageLoad(method: string, accept: string): boolean {
  return /^(GET|HEAD)$/i.test(method || "GET") && /text\/html/i.test(accept);
}

/** A page of the planner loaded on its own (the browser's address bar, a
 *  bookmark) goes into the frame on this app's page instead — its API,
 *  downloads, and the frame's own loads pass. Null: serve it. */
export function framedRedirect(ask: { method: string; accept: string; dest: string | null; pathname: string; search: string }): string | null {
  if (ask.dest !== "document" || !isPageLoad(ask.method, ask.accept)) return null;
  if (ask.pathname.startsWith(`${PLANNING_PATH}/api/`)) return null;
  return plannerHref(ask.pathname + ask.search);
}

export interface ForwardAsk {
  /** A live session. */
  signedIn: boolean;
  /** The session's account may open the planner (the key and the screen). */
  allowed: boolean;
  /** The method of the request the router holds (X-Forwarded-Method). */
  method: string;
  /** Its Accept header — a page load asks for text/html. */
  accept: string;
}

export interface ForwardVerdict {
  status: 200 | 302 | 401 | 403;
  /** Where a page load without a session goes — the sign-in page. */
  location?: string;
}

/** The forward-auth answer: 200 lets the request through to the planner;
 *  anything else is sent back to the browser as it is. A page load without a
 *  session goes to the sign-in page; a fetch gets a bare 401 it can read. */
export function forwardVerdict(ask: ForwardAsk): ForwardVerdict {
  if (!ask.signedIn) {
    return isPageLoad(ask.method, ask.accept) ? { status: 302, location: "/login" } : { status: 401 };
  }
  return ask.allowed ? { status: 200 } : { status: 403 };
}

/** The planner's address for a request to this app under /planning: the
 *  same path (the planner serves under /planning too) and query. */
export function plannerTarget(base: string, pathname: string, search: string): string {
  const path = isPlanningHref(pathname) ? pathname : PLANNING_PATH + (pathname.startsWith("/") ? pathname : `/${pathname}`);
  return `${base.replace(/\/+$/, "")}${path}${search}`;
}

// what never crosses to the planner: the connection's own headers, and this
// app's session (the cookie) — the planner learns who it is from X-Atc-User —
// and any key a browser sends (this server adds its own: the planner answers only with it)
const DROP_TO_PLANNER = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization", "proxy-connection", "cookie", "content-length", "x-atc-user", "x-atc-user-id", "x-forwarded-prefix", "x-planning-key"]);
// what never comes back: the connection's own, the length and coding of a
// body fetch already decoded, and any cookie the planner sets
const DROP_FROM_PLANNER = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "set-cookie", "upgrade", "trailer"]);

/** The headers the planner gets: the browser's, less the session and the
 *  hop's own, plus who is asking and the prefix it is served under. */
export function plannerRequestHeaders(from: Headers, user: { id: number; name: string }, key?: string): Headers {
  const out = new Headers();
  from.forEach((v, k) => {
    if (!DROP_TO_PLANNER.has(k.toLowerCase())) out.set(k, v);
  });
  out.set("X-Forwarded-Prefix", PLANNING_PATH);
  out.set("X-Atc-User-Id", String(user.id));
  out.set("X-Atc-User", encodeURIComponent(user.name));
  // audit H1: the planner answers only a call with the shared key; this app's
  // sign-in stands in front of it, so the key is added here, never the browser's
  if (key) out.set("X-Planning-Key", key);
  return out;
}

/** The headers the browser gets back; a redirect to the planner's own
 *  address is turned into this app's. */
export function plannerResponseHeaders(from: Headers, base: string): Headers {
  const out = new Headers();
  from.forEach((v, k) => {
    if (!DROP_FROM_PLANNER.has(k.toLowerCase())) out.set(k, v);
  });
  const loc = out.get("location");
  const root = base.replace(/\/+$/, "");
  if (loc && loc.startsWith(root)) {
    const rest = loc.slice(root.length) || "/";
    out.set("location", isPlanningHref(rest) ? rest : PLANNING_PATH + rest);
  }
  out.set("Cache-Control", from.get("cache-control") ?? "no-store");
  // an SVG or XML file opened on its own runs its scripts with this app's sign-in (the planner serves files
  // inline by their extension): it opens sandboxed, as the app's own uploads do (audit SEC-9)
  if (/^(image\/svg\+xml|text\/xml|application\/(?:[\w.+-]+\+)?xml)\b/i.test(out.get("content-type") ?? "")) {
    out.set("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
  }
  return out;
}

/** A path of this app without its trailing slash (as Next's own redirect
 *  did); the root and the planner's paths keep theirs. */
export function stripTrailingSlash(pathname: string): string {
  if (pathname === "/" || !pathname.endsWith("/") || isPlanningHref(pathname)) return pathname;
  return pathname.replace(/\/+$/, "") || "/";
}
