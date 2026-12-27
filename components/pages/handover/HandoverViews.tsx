"use client";

import { useSearchParams } from "next/navigation";
import { ViewTabs } from "@/components/pages/ViewTabs";
import { handoverHref, type HandoverStep } from "@/lib/domain/links";
import type { HandoverCounts } from "@/lib/server/handoverPage";

const VIEWS: readonly [HandoverStep, string][] = [["give", "To give to Area 2"], ["tolog", "To log"], ["logged", "On the closing log"], ["closed", "Closed on the ERP"], ["mtr", "MTR rows"]];

/** The lists of the handover inside Orders (`?view=handover&step=`), with what waits on each. The MTR's rows need the right to the records. */
export function HandoverViews({ here, counts, mtr }: { here: HandoverStep; counts: HandoverCounts; mtr: boolean }) {
  const sp = useSearchParams();
  const href = (step: HandoverStep) => {
    const q = new URLSearchParams(handoverHref(step).split("?")[1]);
    for (const k of ["day", "shift"]) { const v = sp.get(k); if (v) q.set(k, v); }
    return `/orders?${q}`;
  };
  const count = (v: HandoverStep) => (v !== "give" && v !== "tolog" ? undefined : counts[v] ?? undefined);
  return <ViewTabs label="Handover" value={here} tabs={VIEWS.filter(([v]) => v !== "mtr" || mtr).map(([value, label]) => ({ value, label, count: count(value), href: href(value) }))} />;
}

/** What every view of the page is given. */
export interface ViewProps { counts: HandoverCounts; /** may open the MTR's rows */ mtr: boolean }
