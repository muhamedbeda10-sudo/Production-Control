import { TopCounts } from "@/components/flow/TopCounts";
import { DayShift } from "@/components/new/DayShift";
import { LineSwitch } from "@/components/new/LineSwitch";
import { Empty, PageBar, PageHead, Page } from "@/components/new/kit";
import { guardTab } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { pageDay } from "@/lib/server/pageDay";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

/** Orders, built anew (ADR 0134): the orders by the station they wait at. The frame first; its list comes with T6. */
export default async function NewOrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  const line = await getActiveLine(), d = await pageDay(await searchParams);
  await guardTab("/new/orders", line);
  return (
    <Page>
      <DayShift d={d} /><TopCounts d={d} />
      <PageHead title="Orders" />
      <PageBar label="Orders: line" filters={<LineSwitch line={line} />} />
      <Empty title="The list of orders is being built here">Today&apos;s Orders page has everything meanwhile: Setup, then Open the page as it is now.</Empty>
    </Page>
  );
}
