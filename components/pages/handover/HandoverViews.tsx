"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Segmented } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";
import { handoverHref, type HandoverStep } from "@/lib/domain/links";
import type { HandoverCounts } from "@/lib/server/handoverPage";

const VIEWS: readonly [HandoverStep, string][] = [["give", "To give to Area 2"], ["tolog", "To log"], ["logged", "Closing log"], ["closed", "Closed on the ERP"], ["mtr", "MTR rows"]];

/** The lists of the handover inside Orders (`?view=handover&step=`), with what waits on each; the day and the line picked go along. The MTR's rows need the right to the records. */
export function HandoverViews({ here, counts, mtr }: { here: HandoverStep; counts: HandoverCounts; mtr: boolean }) {
  const sp = useSearchParams(), router = useRouter();
  const go = (step: HandoverStep) => {
    const q = new URLSearchParams(handoverHref(step).split("?")[1]), kept = ["day", "lineOf"] as const;
    for (const k of kept) { const v = sp.get(k); if (v) q.set(k, v); }
    router.push(`/orders?${q}`);
  };
  const count = (v: HandoverStep) => (v === "give" || v === "tolog" ? counts[v] : null);
  return <Segmented label="Handover" value={here} onChange={(v) => go(v as HandoverStep)} options={VIEWS.filter(([v]) => v !== "mtr" || mtr).map(([value, label]) => { const n = count(value); return { value, label: n ? `${label} (${formatFigure(n)})` : label }; })} />;
}

/** What every view of the page is given. */
export interface ViewProps { counts: HandoverCounts; /** may open the MTR's rows */ mtr: boolean }
