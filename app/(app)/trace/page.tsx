import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { OneOrderPage } from "@/components/pages/OneOrderPage";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { Empty, Link, Page, PageHead } from "@/components/pages/kit";
import { LINE_WORD, PRODUCT_LINES, hrefWithLine, lineParam } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref } from "@/lib/domain/pageDay";
import { canSeePath } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { orderPage } from "@/lib/server/orderPage";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { orderNamed } from "@/lib/server/tracking";

export const dynamic = "force-dynamic";
type Search = Promise<{ bom?: string; mo?: string; line?: string; day?: string; shift?: string }>;

/** The tab names what is open: the order or the BoM. */
export async function generateMetadata({ searchParams }: { searchParams: Search }) {
  const { mo, bom } = await searchParams;
  return { title: `${mo?.trim() || bom?.trim() || "Orders"} — ATC` };
}

/** One order, or every order of a BoM: what is left and why on top, then its tree. */
export default function NewOrderPage(props: { searchParams: Search }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Search }) {
  await guardTab("/trace");
  const sp = await searchParams, asked = (sp.mo ?? "").trim(), bom = (sp.bom ?? "").trim();
  // an order's own line, whatever line the link named: an order belongs to one; a paper names one of two made as one
  const own = asked ? await orderNamed(asked) : null, mo = own?.mo ?? asked, name = mo || bom;
  const line = own?.line ?? lineParam(sp.line) ?? await getActiveLine();
  if (!name) redirect(`${hrefWithLine("/orders", line)}&view=order&by=bom`);
  const [d, user] = await Promise.all([pageDay(sp), getCurrentUser()]);
  const read = await timed("new.order", () => orderPage(line, mo ? { mo } : { bom }, d.day, { closeout: canSeePath(hiddenTabsOf(user), "/handover") }));
  const top = <><DayPick d={d} /><NewCounts d={d} /></>;
  if (!read) {
    return <>{top}<Page><Strip label="Orders" views={<OrdersTabs d={d} />} /><PageHead named title={name} />
      <Empty title={`Nothing found on the ${LINE_WORD[line]}`} action={<Link href={dayHref(hrefWithLine("/orders", line), d)}>Back to the orders</Link>}>
        No plan and no recorded paper carries this {mo ? "order" : "BoM"}. Look for it on {PRODUCT_LINES.filter((l) => l !== line).map((l, i) => (
          <span key={l}>{i > 0 && " or "}<Link href={dayHref(traceHref({ ...(mo ? { mo } : { bom }), line: l }), d)}>the {LINE_WORD[l]}</Link></span>
        ))}.
      </Empty></Page></>;
  }
  return <>{top}<OneOrderPage key={`${line}|${name}`} page={read.page} later={read.later} line={line} d={d} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} canMap={!!user && userCan(user, "partsMap.edit", line)} /></>;
}
