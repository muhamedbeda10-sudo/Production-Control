import { Suspense } from "react";
import { SetNavCounts } from "@/components/flow/navCounts";
import type { PageDay } from "@/lib/domain/pageDay";
import { lateList } from "@/lib/server/ordersByStation";
import { navCounts } from "@/lib/server/today";

/** The menu's counts on a page under /new: today's, with the late orders of the one late list the page itself shows. */
export function NewCounts({ d }: { d: PageDay }) {
  return <Suspense fallback={null}><Counts d={d} /></Suspense>;
}

async function Counts({ d }: { d: PageDay }) {
  const [counts, late] = await Promise.all([navCounts(d.day, d.shift), lateList(d.day).catch(() => null)]);
  return <SetNavCounts {...counts} late={late ? late.length : counts.late} />;
}
