// The Planning section: the cutting-plan app (the planning engine and its
// screens, repo planning-) runs beside Production-Control on the same server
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
/** The key that opens it: the owner holds it; anyone else is ticked for it. */
export const PLANNING_PERM = "planning.use";

/** A link into the planner — a page of another app: the browser loads it
 *  whole, never Next's client navigation. */
export function isPlanningHref(href: string): boolean {
  return href === PLANNING_PATH || href.startsWith(`${PLANNING_PATH}/`) || href.startsWith(`${PLANNING_PATH}?`);
}

/** Planning's own pages, as this app's menu lists them (the planner hides
 *  its own menu in the frame): the plans and a new one in the Planning
 *  group, the library and the database under Administration. Its other
 *  pages have no entry: What-if is a step of New plan, its settings (light
 *  or dark) are this app's account menu, and its home is the Plans page. */
export type PlannerGroup = "planning" | "admin";
/** In menu order; `main` is the page the phone bar's Planning tab opens. */
export const PLANNER_SECTIONS: readonly { path: string; label: string; group: PlannerGroup; main?: true }[] = [
  { path: "/planning/new/", label: "New plan", group: "planning" },
  { path: "/planning/", label: "Plans", group: "planning", main: true },
  { path: "/planning/library/", label: "Planning library", group: "admin" },
  { path: "/planning/database/", label: "Planning database", group: "admin" },
];

/** This app's link to a page of Planning: the page with the frame, opened on it. */
export const plannerHref = (path: string): string => (path === PLANNING_HREF ? PLANNER_PAGE : `${PLANNER_PAGE}?p=${encodeURIComponent(path)}`);

/** The section a page of Planning belongs to (no section's path holds another's, home aside). */
export function plannerSectionOf(p: string | null | undefined): string {
  const path = (p || PLANNING_HREF).split("?")[0];
  return PLANNER_SECTIONS.find((s) => s.path !== PLANNING_HREF && path.startsWith(s.path))?.path ?? PLANNING_HREF;
}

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
// and the planner's key, which only this server's own calls carry, never a browser's
const DROP_TO_PLANNER = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization", "proxy-connection", "cookie", "content-length", "x-atc-user", "x-atc-user-id", "x-forwarded-prefix", "x-planning-key"]);
// what never comes back: the connection's own, the length and coding of a
// body fetch already decoded, and any cookie the planner sets
const DROP_FROM_PLANNER = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "set-cookie", "upgrade", "trailer"]);

/** The headers the planner gets: the browser's, less the session and the
 *  hop's own, plus who is asking and the prefix it is served under. */
export function plannerRequestHeaders(from: Headers, user: { id: number; name: string }): Headers {
  const out = new Headers();
  from.forEach((v, k) => {
    if (!DROP_TO_PLANNER.has(k.toLowerCase())) out.set(k, v);
  });
  out.set("X-Forwarded-Prefix", PLANNING_PATH);
  out.set("X-Atc-User-Id", String(user.id));
  out.set("X-Atc-User", encodeURIComponent(user.name));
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
  return out;
}

/** A path of this app without its trailing slash (as Next's own redirect
 *  did); the root and the planner's paths keep theirs. */
export function stripTrailingSlash(pathname: string): string {
  if (pathname === "/" || !pathname.endsWith("/") || isPlanningHref(pathname)) return pathname;
  return pathname.replace(/\/+$/, "") || "/";
}
