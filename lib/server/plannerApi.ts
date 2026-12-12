import "server-only";
import { randomUUID } from "node:crypto";
import { UserError } from "@/lib/server/errors";
import { planningKey } from "@/lib/server/planningKey";
import { plannerContract, type PlannerContract, type PlannerPing } from "@/lib/domain/plannerContract";

// The planner's API (the planning app beside this one, PLANNER_INTERNAL_URL),
// as this server calls it — never a browser's request (app/planning): it
// shows the planner's key. Shared by the machine plan (lib/server/cutPlan.ts)
// and the assistant's planner tools (lib/server/ai/tools/planner.ts).

const LOCAL = "http://127.0.0.1:8765";
let unsetWarned = false;
/** The planner's address (PLANNER_INTERNAL_URL), the one place it is read: the API calls and Planning's pages. */
export function plannerBase(): string {
  const set = process.env.PLANNER_INTERNAL_URL;
  if (!set && process.env.NODE_ENV === "production" && !unsetWarned) {
    unsetWarned = true; // a Coolify variable on the server (DEPLOY.md)
    console.error(`[planner] PLANNER_INTERNAL_URL is not set: calling the planner at ${LOCAL}. Set it to the planner's address.`);
  }
  return (set || LOCAL).replace(/\/+$/, "");
}

export interface PlannerInit extends Omit<RequestInit, "signal"> {
  /** How long to wait for the answer (default 30 s). */
  timeoutMs?: number;
  /** The caller's own stop (a question stopped) ends the call too. */
  signal?: AbortSignal;
  /** Sent as Idempotency-Key: the planner answers the same key once (it honours it on /api/plan/accept). With a key,
   *  a call that times out is asked once more with the same key — it waits for the first and gets its answer. */
  idempotencyKey?: string;
}

/** Why a call got no answer, in words a person can act on (audit DEBT-22): the planner may still be working on a
 *  call that timed out or was stopped, so a change must not simply be tried again. */
export function plannerFailure(kind: "timeout" | "stopped" | "network", change: boolean): string {
  const check = change ? " It may still finish: check the plan list in Planning before trying again." : "";
  if (kind === "timeout") return `Planning is still working on it and did not answer in time.${check || " Try again in a minute."}`;
  if (kind === "stopped") return `Stopped before Planning answered.${check}`;
  return "Planning is not reachable right now — is the planner running?";
}

/** One request; the timer and the caller's stop told apart. */
async function ask<T>(path: string, init: PlannerInit): Promise<T> {
  const { timeoutMs = 30_000, signal, idempotencyKey, headers: given, ...rest } = init;
  const timer = new AbortController();
  const t = setTimeout(() => timer.abort(), timeoutMs);
  const headers = new Headers(given);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  headers.set("X-Forwarded-Prefix", "/planning");
  const key = planningKey();
  if (key) headers.set("X-Planning-Key", key);
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  const change = !!rest.method && !["GET", "HEAD"].includes(rest.method.toUpperCase());
  try {
    const res = await fetch(`${plannerBase()}/planning${path}`, {
      ...rest,
      headers,
      signal: signal ? AbortSignal.any([timer.signal, signal]) : timer.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new UserError(`Planning answered ${path.split("?")[0]} with something that is not data (HTTP ${res.status}).`);
      body = null;
    }
    if (!res.ok) {
      const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
      throw new UserError(`Planning answered: ${msg}`);
    }
    return body as T;
  } catch (e) {
    if (e instanceof UserError) throw e;
    if (signal?.aborted) throw new UserError(plannerFailure("stopped", change));
    if (timer.signal.aborted) throw new PlannerTimeout(plannerFailure("timeout", change));
    throw new UserError(plannerFailure("network", change));
  } finally {
    clearTimeout(t);
  }
}

class PlannerTimeout extends UserError {}

/** One call to the planner (it serves under /planning): its JSON, or a
 *  UserError in words a person can act on. */
export async function planner<T>(path: string, init: PlannerInit = {}): Promise<T> {
  checkContractOnce();
  try {
    return await ask<T>(path, init);
  } catch (e) {
    // the same key again: the planner holds the second until the first is done and answers it with the first's result
    if (e instanceof PlannerTimeout && init.idempotencyKey && !init.signal?.aborted) return ask<T>(path, init);
    throw e;
  }
}

/** The changes the planner answers once per Idempotency-Key (planner/97_App/app.py): each call gets its own key, so a
 *  call that timed out is asked again safely (audit DEBT-22). */
const KEYED = new Set(["/api/plan/accept"]);

/** A POST of a JSON body to the planner. */
export function plannerPost<T>(path: string, body: unknown, opts?: { timeoutMs?: number; signal?: AbortSignal; idempotencyKey?: string }): Promise<T> {
  const idempotencyKey = opts?.idempotencyKey ?? (KEYED.has(path) ? randomUUID() : undefined);
  return planner<T>(path, { method: "POST", body: JSON.stringify(body ?? {}), ...opts, idempotencyKey });
}

// ---------- the version handshake (audit DEBT-23) ----------

const CONTRACT_TTL = 5 * 60_000;
let contract: { at: number; got: Promise<PlannerContract> } | null = null;

/** The planner's API contract against this app's (lib/domain/plannerContract.ts), asked at most every 5 minutes. */
export function plannerContractNow(): Promise<PlannerContract> {
  if (!contract || Date.now() - contract.at > CONTRACT_TTL) {
    // a ping is instant: the Planning page waits at most this
    const got = ask<PlannerPing>("/api/ping", { timeoutMs: 2_000 }).catch(() => null).then(plannerContract);
    contract = { at: Date.now(), got };
    void got.then((c) => {
      if (c.state === "mismatch") console.warn(`[planner] ${c.message}`);
    });
  }
  return contract.got;
}

/** On this process's first call to the planner: the check, in the background (a mismatch is logged). */
let checked = false;
function checkContractOnce(): void {
  if (checked) return;
  checked = true;
  void plannerContractNow();
}

/** An accepted plan's Actual cuts in the planner: its id (the run) and the
 *  units it credits each row with (read only: the planner does not read the
 *  machines for this). Null when the planner did not say. */
export interface PlannerActuals {
  accepted: boolean;
  plan_id?: string;
  rows: { model: string; mo: string; assy: string; cut_units: number }[];
  /** ADR 0072: the plan is a re-plan of the accepted plan `of`, which keeps its days up to `kept_until` (ISO day). */
  replan?: { of: string; kept_until: string };
}
export function plannerActuals(path: string): Promise<PlannerActuals | null> {
  return planner<PlannerActuals>(`/api/plan/actuals?path=${encodeURIComponent(path)}`, { timeoutMs: 15_000 }).catch(() => null);
}

/** Why the planner would refuse accepting a plan now (ADR 0030: another plan of the same week accepted, the backlog
 *  changed since the build, or the plan's own checks), or null. An older planner without the check answers nothing:
 *  its accept still checks. */
export function plannerAcceptRefusal(path: string): Promise<string | null> {
  return planner<{ ok: boolean; reason: string | null }>(`/api/plan/accept_check?path=${encodeURIComponent(path)}`, { timeoutMs: 15_000 })
    .then((r) => (r.ok ? null : r.reason ?? "the planner refuses it"), () => null);
}

/** The days of a Fit-the-nesting plan that would nest badly, in the planner's own words (ADR 0067; [] = none, or a
 *  plan of another method) — null when the planner did not say. */
export function plannerBadNestDays(path: string): Promise<string[] | null> {
  return planner<{ available?: boolean; warnings?: string[] }>(`/api/plan/fit?path=${encodeURIComponent(path)}`, { timeoutMs: 15_000 })
    .then((f) => (f.available ? f.warnings ?? [] : []), () => null);
}

/** ADR 0072 (#518) a plan's re-plan side in the planner (core/runner.py plan_replan): whether it can be planned again
 *  now (`ok`, else `reason`; `offer` = an accepted plan of the method Fit the nesting) with the day it would keep, the
 *  re-plan's first day and the units it would take by the cuts last read; the accepted re-plan that took its later
 *  days over; and, for a plan that is itself a re-plan, the plan it plans again and what it moved against it. */
export interface PlannerReplan {
  ok: boolean;
  reason: string | null;
  offer: boolean;
  plan?: string;
  frozen_day?: string | null;
  first_day?: string | null;
  units?: Record<string, number> | null;
  replaced_by?: string;
  replaced_by_path?: string | null;
  kept_until?: string;
  of: {
    plan: string; path: string | null; frozen_day: string; first_day: string;
    moved: {
      days: { date: string; day: string; before: Record<string, number>; after: Record<string, number> }[];
      lines: { model: string; so: string; mo: string; assy: string; units_before: number; units_after: number; change: string; ends: string; before: unknown[]; after: unknown[] }[];
      totals: { lines: number; sooner: number; later: number; more_units: number; fewer_units: number };
    } | null;
  } | null;
}
export function plannerReplan(path: string, signal?: AbortSignal): Promise<PlannerReplan> {
  return planner<PlannerReplan>(`/api/plan/replan?path=${encodeURIComponent(path)}`, { timeoutMs: 30_000, signal });
}

/** Whether a plan is accepted in the planner (its units are the open demand
 *  being cut) — null when the planner did not say. */
export function plannerAccepted(path: string): Promise<boolean | null> {
  return plannerActuals(path).then((a) => (a ? !!a.accepted : null));
}
