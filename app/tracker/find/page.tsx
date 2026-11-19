import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { TrackerFind } from "@/components/TrackerFind";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { orderLanding, trackerHref } from "@/lib/domain/links";
import { canSeePath } from "@/lib/domain/tabs";

export const dynamic = "force-dynamic";

// Where an order's (MO), a code's (BOM) or a sales order's (SOI) link lands
// from any screen but the Plan Tracker (orderHref): its line's Plan Tracker, every saved filter off
// and the sheet searched for it. The tracker keeps its filters in the browser,
// so this page only works out the line and whether the closed orders are
// needed, and hands the search to the browser (TrackerFind), which opens the
// tracker in its place. What the tracker has no row of — and an account that
// does not see the tracker — gets the trace, as these links always did.
export default async function TrackerFindPage({
  searchParams,
}: {
  searchParams: Promise<{ mo?: string; bom?: string; soi?: string; line?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const mo = (sp.mo ?? "").trim();
  const bom = mo ? "" : (sp.bom ?? "").trim();
  const soi = mo || bom ? "" : (sp.soi ?? "").trim();
  if (!mo && !bom && !soi) redirect(trackerHref());

  // an order's own line, whatever the link named — as its trace opens; a
  // code's is the link's, else the line on screen
  const order = mo ? await prisma.masterOrder.findUnique({ where: { mo }, select: { line: true, status: true } }) : null;
  // an SOI's orders, as the tracker's search finds them (its letters anywhere in the order's SOI)
  const ofSoi = soi ? await prisma.masterOrder.findMany({ where: { soi: { contains: soi, mode: "insensitive" } }, select: { mo: true, line: true, status: true }, orderBy: { id: "asc" } }) : [];
  // the line the link named when the SOI has orders there, else its first order's
  const named = lineParam(sp.line);
  const soiLine = ofSoi.some((o) => o.line === named) ? named : lineParam(ofSoi[0]?.line);
  const line: ProductLine = lineParam(order?.line) ?? soiLine ?? named ?? await getActiveLine();
  const onLine = ofSoi.filter((o) => o.line === line);
  // a code's open orders are what the tracker shows; all of them are counted only when none is open
  const openOfCode = bom ? await prisma.masterOrder.count({ where: { bom, line, status: { not: "closed" } } }) : 0;
  const found = mo
    ? { orders: order ? 1 : 0, open: order && order.status !== "closed" ? 1 : 0 }
    : soi
      ? { orders: onLine.length, open: onLine.filter((o) => o.status !== "closed").length }
      : { orders: openOfCode || await prisma.masterOrder.count({ where: { bom, line } }), open: openOfCode };

  const landing = orderLanding({ mo, bom, soi, soiMo: onLine[0]?.mo, line }, found, canSeePath(hiddenTabsOf(user), "/tracker", line));
  if (landing.to === "trace") redirect(landing.href);
  return <TrackerFind line={landing.line} text={landing.text} closed={landing.closed} />;
}
