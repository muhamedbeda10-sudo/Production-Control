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
/** The key that opens it: the owner holds it; anyone else is ticked for it. */
export const PLANNING_PERM = "planning.use";

/** A link into the planner — a page of another app: the browser loads it
 *  whole, never Next's client navigation. */
export function isPlanningHref(href: string): boolean {
  return href === PLANNING_PATH || href.startsWith(`${PLANNING_PATH}/`) || href.startsWith(`${PLANNING_PATH}?`);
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
    const page = /^(GET|HEAD)$/i.test(ask.method || "GET") && /text\/html/i.test(ask.accept);
    return page ? { status: 302, location: "/login" } : { status: 401 };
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
