import { Suspense } from "react";
import { SetNavCounts } from "@/components/navCounts";
import type { PageDay } from "@/lib/domain/pageDay";
import { canSeePath } from "@/lib/domain/tabs";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { lateList } from "@/lib/server/ordersByStation";
import { paintedOf } from "@/lib/server/handoverPage";
import { navCounts } from "@/lib/server/today";

/** The menu's counts beside the pages' names: the day's, with the late orders of the one late list
 *  the page itself shows, and beside Handover the orders to give to Area 2. */
export function NewCounts({ d }: { d: PageDay }) {
  return <Suspense fallback={null}><Counts d={d} /></Suspense>;
}

async function Counts({ d }: { d: PageDay }) {
  const hidden = hiddenTabsOf(await getCurrentUser()), sees = (path: string) => canSeePath(hidden, path);
  const [counts, late, painted] = await Promise.all([navCounts(d.day, d.shift), lateList(d.day).catch(() => null), paintedOf(d.day).catch(() => null)]);
  // a count goes only to who sees its page
  return <SetNavCounts late={sees("/orders") ? late?.length ?? counts.late : undefined} missing={sees("/records") ? counts.missing : undefined} toLog={sees("/handover") ? counts.toLog : undefined} toGive={sees("/handover") ? painted?.rows.length : undefined} />;
}
