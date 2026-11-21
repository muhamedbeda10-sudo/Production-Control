// The plant's one dashboard (the home page, /): the plan — will we make it,
// where is the shortfall — and the floor — what we made, at what efficiency —
// on one page under one bar. One address carries both: the line (?scope=),
// the department (?dept=, a centre ?centre=, the panels' ?lvDept=) and the
// period (?from=&to=) are shared; the plan's own filters (?plan=, ?item=,
// ?q=, ?family=) and the floor's (?shift=, ?stage=) are each side's alone.
// A department names its line, so the scope both sides show is the floor's
// request's (productionRequest) — the plan reads the same line and the
// department's centre, so the two halves never show different choices.
// Pure; the page and the assistant read it.

import { isWorkCentre, type WorkCentre } from "./shifts";
import { productionRequest, type ProductionRequest } from "./productionDashboard";
import { planningFiltersOf, scopeOfLine, type PlanningFilters } from "./planningDashboard";
import { one, type Search } from "./dashboardLinks";
import { lineParam } from "./lines";

/** The page's address read once for both halves. The line switch is written
 *  lower case (tr, lv) and read either way — an older Production link wrote it
 *  upper case. */
export function plantDashboardOf(sp: Search, todayISO: string): { f: PlanningFilters; req: ProductionRequest } {
  const req = productionRequest({ ...sp, scope: lineParam(one(sp, "scope")) ?? undefined }, todayISO);
  const base = planningFiltersOf(sp);
  return {
    req,
    f: { ...base, scope: scopeOfLine(req.scope === "all" ? null : req.scope), centre: planCentreOf(req), lvDept: req.lvDept === "all" ? null : req.lvDept },
  };
}

/** The plan's work centre for the floor's choice: the centre named, else a
 *  department that is one centre (welding, shot blast, painting). Fabrication
 *  as a whole is three centres — the plan stays whole for it. */
export function planCentreOf(req: Pick<ProductionRequest, "centre" | "trDept">): WorkCentre | null {
  if (req.centre) return req.centre;
  return req.trDept !== "all" && isWorkCentre(req.trDept) ? req.trDept : null;
}
