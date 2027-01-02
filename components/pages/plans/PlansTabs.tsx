"use client";

import { SubViews, ViewTabs } from "@/components/pages/ViewTabs";
import type { ProductLine } from "@/lib/domain/lines";
import { plansHref, type PlansView } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** The parts of the Plans page, from any of them. The week plan is the transformers' alone; Every plan stands inside The
 *  plan (`PlanLists`), and a pasted list is compared from it (#1400). */
export function PlansTabs({ here, d, week }: { here: PlansView; d: PageDay; /** The reader sees the transformers. */ week: boolean }) {
  const to = (view: PlansView, line?: ProductLine) => dayHref(plansHref(view, line), d);
  return (
    <ViewTabs label="Plans" value={here === "compare" || here === "all" ? "plan" : here} tabs={[
      { value: "plan", label: "The plan", href: to("plan") },
      { value: "machines", label: "Machines", href: to("machines") },
      { value: "month", label: "Will it finish", href: to("month") },
      ...(week ? [{ value: "week", label: "The week", href: to("week") }] : []),
      { value: "months", label: "Month against month", href: to("months") },
    ]} />
  );
}

/** The lists inside The plan: one month plan as a grid, or every plan and what happened to it. */
export function PlanLists({ here, d }: { here: "plan" | "all"; d: PageDay }) {
  return <SubViews label="Plans" value={here} views={[{ value: "plan", label: "One plan", href: dayHref(plansHref("plan"), d) }, { value: "all", label: "Every plan", href: dayHref(plansHref("all"), d) }]} />;
}
