// The contract between this app and the planner beside it (audit DEBT-23). The app image deploys on every merge; the
// planner image is redeployed on its own (DEPLOY.md, Planning), so the two can run out of step. The planner says on
// /api/ping which API it speaks (`api`, planner/97_App/app.py API_VERSION) and the commit its image was built from
// (`build`); this app checks the number on first contact and warns its admins on the Planning screen when it differs.
// Bump PLANNER_API together with the planner's API_VERSION (plannerContract.test.ts holds them equal) whenever a call
// this app makes (lib/server/plannerApi.ts callers, the planner's reads of /api/planning/*) changes shape.

export const PLANNER_API = 5; // 5: no nesting method is taken (a removed one is refused), a comparison's `nest` is one rough nesting's totals (#464 part 2, ADR 0073)

/** What the planner's /api/ping answered (the fields this check reads). */
export interface PlannerPing {
  app?: unknown;
  version?: unknown;
  api?: unknown;
  build?: unknown;
}

export type PlannerContract =
  | { state: "ok"; api: number; build: string | null }
  | { state: "mismatch" | "unreachable"; api: number | null; build: string | null; message: string };

/** The verdict on one ping: null = the planner did not answer. */
export function plannerContract(ping: PlannerPing | null): PlannerContract {
  if (!ping || ping.app !== "atc-planning") {
    return { state: "unreachable", api: null, build: null, message: "Planning did not answer its version check, so this app cannot tell whether it is the right version." };
  }
  const build = typeof ping.build === "string" && ping.build ? ping.build.slice(0, 12) : null;
  const api = typeof ping.api === "number" && Number.isInteger(ping.api) ? ping.api : null;
  if (api === PLANNER_API) return { state: "ok", api, build };
  const theirs = api === null ? "an older planner with no API number" : `planner API ${api}`;
  const fix = api === null || api < PLANNER_API ? "redeploy atc-planner (Coolify) from the latest image" : "deploy this app from the latest master";
  return {
    state: "mismatch", api, build,
    message: `Planning runs ${theirs}${build ? ` (build ${build})` : ""}; this app speaks planner API ${PLANNER_API}. Some planning calls may fail or read wrong until both match: ${fix}.`,
  };
}
