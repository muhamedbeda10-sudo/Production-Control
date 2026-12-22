import { Suspense } from "react";
import { SetNavCounts } from "@/components/flow/navCounts";
import type { PageDay } from "@/lib/domain/pageDay";
import { navCounts } from "@/lib/server/today";

/** The top bar's counts for the day a page shows: late orders, missing papers, lines to log. They stream in after the page. */
export function TopCounts({ d }: { d: PageDay }) {
  return <Suspense fallback={null}><Counts d={d} /></Suspense>;
}

async function Counts({ d }: { d: PageDay }) {
  return <SetNavCounts {...await navCounts(d.day, d.shift)} />;
}
