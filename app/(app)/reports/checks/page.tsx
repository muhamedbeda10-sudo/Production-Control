import { opened } from "@/components/pages/opened";
import { ChecksView } from "@/components/pages/report/ChecksView";
import { NewCounts } from "@/components/pages/NewCounts";
import { DayPick } from "@/components/pages/DayPick";
import { Empty, Page, PageHead } from "@/components/pages/kit";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { dataQuality } from "@/lib/server/dataQuality";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Data checks — ATC" };
export const dynamic = "force-dynamic";

/** Report, every check (brief phase 4): what needs correcting in the records of all days, each finding with where to
 *  correct it, read afresh at each open. */
export default function Checks(props: { searchParams: Promise<{ day?: string; shift?: string }> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  await guardTab("/reports/checks");
  const [user, dq, d] = await Promise.all([getCurrentUser(), timed("quality", () => dataQuality()), pageDay(await searchParams)]);
  return <><DayPick d={d} /><NewCounts d={d} />{dq ? <ChecksView dq={dq} canAccept={!!user && userCan(user, "quality.accept")} d={d} /> : <Page><PageHead title="Data checks" /><Empty title="Nothing is recorded yet" /></Page>}</>;
}
