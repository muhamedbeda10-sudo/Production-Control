import { redirect } from "next/navigation";
import { DayShift } from "@/components/new/DayShift";
import { NewCounts } from "@/components/new/NewCounts";
import { OneOrderPage } from "@/components/new/OneOrderPage";
import { Empty, Link, Page, PageHead } from "@/components/new/kit";
import { LINE_WORD, PRODUCT_LINES, hrefWithLine, lineParam } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { dayHref } from "@/lib/domain/pageDay";
import { canSeePath } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { orderPage } from "@/lib/server/orderPage";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { engineOrders } from "@/lib/server/tracking";

export const dynamic = "force-dynamic";
type Search = Promise<{ bom?: string; mo?: string; line?: string; day?: string; shift?: string }>;

/** The tab names what is open: the order or the BoM. */
export async function generateMetadata({ searchParams }: { searchParams: Search }) {
  const { mo, bom } = await searchParams;
  return { title: `${mo?.trim() || bom?.trim() || "Orders"} — ATC` };
}

/** One order, or every order of a BoM, built anew (ADR 0134): what is left and why on top, then what finishes it. */
export default async function NewOrderPage({ searchParams }: { searchParams: Search }) {
  await guardTab("/new/trace");
  const sp = await searchParams, mo = (sp.mo ?? "").trim(), bom = (sp.bom ?? "").trim(), name = mo || bom;
  // an order's own line, whatever line the link named: an order belongs to one
  const own = mo ? (await engineOrders()).find((o) => o.mo.toUpperCase() === mo.toUpperCase())?.line : null;
  const line = own ?? lineParam(sp.line) ?? await getActiveLine();
  if (!name) redirect(newHref(`${hrefWithLine("/orders", line)}&view=order&by=bom`));
  const [d, user] = await Promise.all([pageDay(sp), getCurrentUser()]);
  const page = await timed("new.order", () => orderPage(line, mo ? { mo } : { bom }, d.day, { closeout: canSeePath(hiddenTabsOf(user), "/handover") }));
  const top = <><DayShift d={d} /><NewCounts d={d} /></>;
  if (!page) {
    return <>{top}<Page><PageHead named title={name} />
      <Empty title={`Nothing found on the ${LINE_WORD[line]}`} action={<Link href={dayHref(newHref(hrefWithLine("/orders", line)), d)}>Back to the orders</Link>}>
        No plan and no recorded paper carries this {mo ? "order" : "BoM"}. Look for it on {PRODUCT_LINES.filter((l) => l !== line).map((l, i) => (
          <span key={l}>{i > 0 && " or "}<Link href={dayHref(newHref(traceHref({ ...(mo ? { mo } : { bom }), line: l })), d)}>the {LINE_WORD[l]}</Link></span>
        ))}.
      </Empty></Page></>;
  }
  return <>{top}<OneOrderPage key={`${line}|${name}`} page={page} line={line} d={d} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} canMap={!!user && userCan(user, "partsMap.edit", line)} /></>;
}
