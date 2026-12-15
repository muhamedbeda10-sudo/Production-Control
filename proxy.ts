import { NextResponse, type NextRequest } from "next/server";
import { LINE_HEADER, LINE_PARAM, lineParam } from "@/lib/domain/lines";

// Optimistic gate (Next 16 proxy — no DB here): no session cookie means
// straight to /login. Real validation happens server-side in lib/server/auth.
//
// It also hands the page the product line its address names (`?line=LV`) as
// a request header, which lib/server/line.ts reads. A server action posts to
// the page's own address, so it gets the same line. The header is always set
// here or dropped — never one the browser sent.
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
  if (pathname === "/login") return NextResponse.next();
  if (!request.cookies.get("atc_session")?.value) {
    const login = new URL("/login", request.url);
    return NextResponse.redirect(login);
  }
  const line = lineParam(searchParams.get(LINE_PARAM));
  const headers = new Headers(request.headers);
  if (line) headers.set(LINE_HEADER, line);
  else headers.delete(LINE_HEADER);
  const res = NextResponse.next({ request: { headers } });
  // the line used to be a cookie set by a switch in the top bar — gone now
  if (request.cookies.has("line")) res.cookies.delete("line");
  return res;
}

export const config = {
  // everything except static assets and Next internals — and the clock's
  // tick, which the server's cron calls with its own secret (no session); the
  // route itself checks the secret, or a session for a page's tick — n8n's
  // hourly MTR sync (its own secret, MTR_SYNC_TOKEN, checked by the route) — Meta's WhatsApp webhook (its signature,
  // checked by the route, ADR 0079) — and the API (an account's token, checked by each route's apiCall, ADR 0076)
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|brand/|icons/|manifest.webmanifest|notify-sw.js|api/automations/tick|api/version|api/tracking/warm|api/tracking/mtr-sync|api/whatsapp|api/v1/).*)"],
};
