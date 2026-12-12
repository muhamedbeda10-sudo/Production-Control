import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { forwardVerdict, planningRefusal, PLANNING_PATH } from "@/lib/domain/planning";

// Forward auth for Planning (lib/domain/planning.ts): the server's router asks
// here, with the browser's cookie, before it lets a request through to the
// planner under /planning/. 200 = through (with who it is, for the planner's
// own log); a page load without a session goes to the sign-in page; 401 / 403
// otherwise. Left out of proxy.ts's sign-in redirect, which would send the
// router to this container's own address.

export const dynamic = "force-dynamic";

async function check(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  // the request the router holds: its path decides the admin-only pages (#416)
  const asked = new URL(request.headers.get("x-forwarded-uri") ?? PLANNING_PATH, "http://router.invalid").pathname;
  const refusal = user ? planningRefusal({ seesPlanning: canSeePath(hiddenTabsOf(user), PLANNING_PATH), isAdmin: user.isAdmin }, asked) : null;
  const verdict = forwardVerdict({
    signedIn: !!user,
    allowed: !!user && refusal === null,
    method: request.headers.get("x-forwarded-method") ?? request.method,
    accept: request.headers.get("accept") ?? "",
  });
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (verdict.location) headers.set("Location", verdict.location);
  if (verdict.status === 200 && user) {
    headers.set("X-Atc-User-Id", String(user.id));
    headers.set("X-Atc-User", encodeURIComponent(user.name));
  }
  const body = verdict.status === 403 ? refusal : null;
  return new Response(body, { status: verdict.status, headers });
}

export const GET = check;
export const HEAD = check;
