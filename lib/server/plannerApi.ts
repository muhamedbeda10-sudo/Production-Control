import "server-only";
import { UserError } from "@/lib/server/errors";
import { planningKey } from "@/lib/server/planningKey";

// The planner's API (the planning app beside this one, PLANNER_INTERNAL_URL),
// as this server calls it — never a browser's request (app/planning): it
// shows the planner's key. Shared by the machine plan (lib/server/cutPlan.ts)
// and the assistant's planner tools (lib/server/ai/tools/planner.ts).

const PLANNER = () => (process.env.PLANNER_INTERNAL_URL || "http://127.0.0.1:8765").replace(/\/+$/, "");

/** One call to the planner (it serves under /planning): its JSON, or a
 *  UserError in words a person can act on. */
export async function planner<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init?.timeoutMs ?? 30_000);
  try {
    const res = await fetch(`${PLANNER()}/planning${path}`, {
      ...init,
      // the caller's own stop (a question stopped) ends the call too
      signal: init?.signal ? AbortSignal.any([ctl.signal, init.signal]) : ctl.signal,
      headers: { "Content-Type": "application/json", "X-Forwarded-Prefix": "/planning", ...(planningKey() ? { "X-Planning-Key": planningKey()! } : {}), ...(init?.headers ?? {}) },
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
      throw new UserError(`Planning answered: ${msg}`);
    }
    return body as T;
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("Planning is not reachable right now — is the planner running?");
  } finally {
    clearTimeout(t);
  }
}

/** A POST of a JSON body to the planner. */
export function plannerPost<T>(path: string, body: unknown, opts?: { timeoutMs?: number; signal?: AbortSignal }): Promise<T> {
  return planner<T>(path, { method: "POST", body: JSON.stringify(body ?? {}), ...opts });
}

/** An accepted plan's Actual cuts in the planner: its id (the run) and the
 *  units it credits each row with (read only: the planner does not read the
 *  machines for this). Null when the planner did not say. */
export interface PlannerActuals {
  accepted: boolean;
  plan_id?: string;
  rows: { model: string; mo: string; assy: string; cut_units: number }[];
}
export function plannerActuals(path: string): Promise<PlannerActuals | null> {
  return planner<PlannerActuals>(`/api/plan/actuals?path=${encodeURIComponent(path)}`, { timeoutMs: 15_000 }).catch(() => null);
}

/** Whether a plan is accepted in the planner (its units are the open demand
 *  being cut) — null when the planner did not say. */
export function plannerAccepted(path: string): Promise<boolean | null> {
  return plannerActuals(path).then((a) => (a ? !!a.accepted : null));
}
