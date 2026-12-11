import { NextResponse, type NextRequest } from "next/server";
import { LINE_HEADER, LINE_PARAM, lineParam, pinnedLine } from "@/lib/domain/lines";
import { stripTrailingSlash } from "@/lib/domain/planning";

// Optimistic gate (Next 16 proxy — no DB here): no session cookie means
// straight to /login. Real validation happens server-side in lib/server/auth.
//
// It also hands the page the product line its address names (`?line=LV`) as
// a request header, which lib/server/line.ts reads. A server action posts to
// the page's own address, so it gets the same line. The header is always set
// here or dropped — never one the browser sent. A screen pinned to one line
// (PINNED_LINE) always gets its own, and an address naming the other is sent
// to the right one, the rest of it kept.
// The app moved to its own server (Coolify on the VPS). A deployment still
// on Vercel only sends every request there — the address kept, nothing read
// or written on the old database any more.
export const MOVED_TO = "https://atc.bedaaps.tech";

/** The same address on the server. Leading slashes and backslashes are dropped first: "//evil.example/x"
 *  read against the base is a different host (audit SEC-6), so the result always stays on MOVED_TO. */
export function movedUrl(pathname: string, search: string): URL {
  const to = new URL(`/${pathname.replace(/^[/\\]+/, "")}${search}`, MOVED_TO);
  return to.origin === MOVED_TO ? to : new URL("/", MOVED_TO);
}

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  if (process.env.VERCEL) return NextResponse.redirect(movedUrl(pathname, request.nextUrl.search), 308);
  // this app's pages have no trailing slash (Next's own redirect is off for
  // the planner's sake, next.config.ts); the planner's keep theirs
  // (served as the bare path: a redirect's Location gets the slash put back
  // on by Next while its own redirect is off)
  const bare = stripTrailingSlash(pathname);
  const onward = (init?: Parameters<typeof NextResponse.next>[0]) => {
    if (bare === pathname) return NextResponse.next(init);
    const to = request.nextUrl.clone();
    to.pathname = bare;
    return NextResponse.rewrite(to, init);
  };
  if (bare === "/login") return onward();
  if (!request.cookies.get("atc_session")?.value) {
    const login = new URL("/login", request.url);
    return NextResponse.redirect(login);
  }
  const pinned = pinnedLine(bare);
  const asked = lineParam(searchParams.get(LINE_PARAM));
  if (pinned && asked && asked !== pinned && request.method === "GET") {
    const to = request.nextUrl.clone();
    to.searchParams.set(LINE_PARAM, pinned);
    return NextResponse.redirect(to);
  }
  const headers = new Headers(request.headers);
  const line = pinned ?? asked;
  if (line) headers.set(LINE_HEADER, line);
  else headers.delete(LINE_HEADER);
  const res = onward({ request: { headers } });
  // the line used to be a cookie set by a switch in the top bar — gone now
  if (request.cookies.has("line")) res.cookies.delete("line");
  return res;
}

export const config = {
  // everything except static assets and Next internals — and the clock's
  // tick, which the server's cron calls with its own secret (no session); the
  // route itself checks the secret, or a session for a page's tick — n8n's
  // hourly MTR sync (its own secret, MTR_SYNC_TOKEN, checked by the route) — and
  // Planning's own address (app/planning checks the session itself): a body
  // passing through here is cut at 10 MB, and the planner takes uploads
  // bigger than that
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|brand/|icons/|manifest.webmanifest|notify-sw.js|api/automations/tick|api/version|api/tracking/warm|api/tracking/mtr-sync|api/auth/forward|api/planning/|planning/).*)"],
};
