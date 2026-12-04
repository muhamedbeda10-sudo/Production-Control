import type { NextRequest } from "next/server";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { MOVED_TO } from "@/proxy";
import { forwardVerdict, framedRedirect, PLANNING_PATH, plannerRequestHeaders, plannerResponseHeaders, plannerTarget } from "@/lib/domain/planning";
import { planningKey } from "@/lib/server/planningKey";

// Planning (lib/domain/planning.ts): every request under /planning/ reaches
// the planner (the planning app beside this one, PLANNER_INTERNAL_URL) through
// here, after this app's own sign-in and the account's Planning key — the
// planner answers only calls carrying the shared key (audit H1), which this
// route adds, and it is never published on its own. Pages,
// files and the engine's API alike; the address keeps /planning (the planner
// serves under it), and the person's session cookie never leaves this app.

export const dynamic = "force-dynamic";
// a plan build answers at once (it runs in the background); a big Excel or
// drawing download may take a while
export const maxDuration = 300;

const PLANNER = (process.env.PLANNER_INTERNAL_URL || "http://127.0.0.1:8765").replace(/\/+$/, "");

async function pass(request: NextRequest): Promise<Response> {
  // an old deployment still on Vercel sends every request to the server (as proxy.ts does — /planning skips it)
  if (process.env.VERCEL) return Response.redirect(new URL(request.nextUrl.pathname + request.nextUrl.search, MOVED_TO), 308);
  const user = await getCurrentUser();
  const verdict = forwardVerdict({
    signedIn: !!user,
    allowed: !!user && canSeePath(hiddenTabsOf(user), PLANNING_PATH),
    method: request.method,
    accept: request.headers.get("accept") ?? "",
  });
  if (verdict.status !== 200 || !user) {
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (verdict.location) headers.set("Location", verdict.location);
    const body = verdict.status === 403 ? "Planning is not opened for this account — ask the owner (Users & Permissions → Planning)." : null;
    return new Response(body, { status: verdict.status, headers });
  }

  // a page of the planner opened on its own goes into this app's frame (one menu)
  const framed = framedRedirect({
    method: request.method, accept: request.headers.get("accept") ?? "", dest: request.headers.get("sec-fetch-dest"),
    pathname: request.nextUrl.pathname, search: request.nextUrl.search,
  });
  if (framed) return new Response(null, { status: 302, headers: { Location: framed, "Cache-Control": "no-store" } });

  const url = plannerTarget(PLANNER, request.nextUrl.pathname, request.nextUrl.search);
  const hasBody = !["GET", "HEAD"].includes(request.method);
  let res: Response;
  let answer: ArrayBuffer | null = null;
  try {
    // the body is read whole and sent with its length: the planner reads a
    // body by its Content-Length alone, so a streamed (chunked) one reached
    // it empty — an upload saved as 0 bytes, every POST's JSON missing
    const body = hasBody ? await request.arrayBuffer() : undefined;
    res = await fetch(url, {
      method: request.method,
      headers: plannerRequestHeaders(request.headers, { id: user.id, name: user.name }, planningKey() ?? undefined),
      body,
      redirect: "manual",
      cache: "no-store",
      signal: request.signal,
    });
    // the answer is read whole before it is passed on: the planner closes its
    // connection after each answer, and a streamed body the browser read
    // slowly (or left, on a reload) then crashed fetch (undici's
    // assert(!this.paused)). Nothing of the planner streams — its pages, JSON
    // and Excel files are a few MB at most.
    if (request.method !== "HEAD" && ![204, 205, 304].includes(res.status)) answer = await res.arrayBuffer();
  } catch (e) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error(`[planning] the planner at ${PLANNER} did not answer:`, e);
    return new Response("Planning is not running right now — the planning service did not answer. Try again in a minute; if it stays, the planning service must be started.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(answer, {
    status: res.status,
    statusText: res.statusText,
    headers: plannerResponseHeaders(res.headers, PLANNER),
  });
}

export const GET = pass;
export const HEAD = pass;
export const POST = pass;
export const PUT = pass;
export const PATCH = pass;
export const DELETE = pass;
