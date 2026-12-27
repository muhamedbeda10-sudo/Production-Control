"use client";

import { ViewTabs } from "@/components/pages/ViewTabs";
import type { ProductLine } from "@/lib/domain/lines";
import { plansHref, type PlansView } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** The parts of the Plans page, from any of them. The week plan is the transformers' alone; a pasted list is compared from
 *  Every plan (#1400). */
export function PlansTabs({ here, d, week }: { here: PlansView; d: PageDay; /** The reader sees the transformers. */ week: boolean }) {
  const to = (view: PlansView, line?: ProductLine) => dayHref(plansHref(view, line), d);
  return (
    <ViewTabs label="Plans" value={here === "compare" ? "all" : here} tabs={[
      { value: "month", label: "Will it finish", href: to("month") },
      { value: "all", label: "Every plan", href: to("all") },
      ...(week ? [{ value: "week", label: "The week", href: to("week") }] : []),
      { value: "months", label: "Month against month", href: to("months") },
    ]} />
  );
}
