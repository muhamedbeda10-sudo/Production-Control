import { redirect } from "next/navigation";
import { DayShift } from "@/components/pages/DayShift";
import { NewCounts } from "@/components/pages/NewCounts";
import { ClosedView, LogView, MtrView, ToLogView } from "@/components/pages/handover/LazyViews";
import { PaintedView } from "@/components/pages/handover/PaintedView";
import { closeoutScopeKey, parseCloseoutScope } from "@/lib/domain/closeout";
import { resolveClosedBasis, resolveClosedPeriod } from "@/lib/domain/closeoutStats";
import { periodFromAddress } from "@/lib/domain/dateSlicer";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { HandoverStep } from "@/lib/domain/links";
import { linePermKey } from "@/lib/domain/permissions";
import { canSeePath } from "@/lib/domain/tabs";
import { getCurrentUser, guardTab, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { getCloseoutData, getClosed } from "@/lib/server/closeout";
import { handoverFeed } from "@/lib/server/handoverPage";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { mtrPageView } from "@/lib/server/tracking";

type Query = Partial<Record<"step" | "day" | "shift" | "log" | "range" | "from" | "to" | "basis", string>>;
const STEPS: Record<string, HandoverStep> = { tolog: "tolog", logged: "logged", closed: "closed", mtr: "mtr" };

/** The handover's lists inside Orders (`?view=handover&step=`, ADR 0141): what is painted and still in our area, what is
 *  finished and not logged, the closing log, what was closed on the ERP, and the MTR's own rows. Their right keeps the
 *  address the page once had ("/handover", lib/domain/tabs.ts). */
export async function HandoverPart({ sp }: { sp: Query }) {
  const step = STEPS[sp.step ?? ""] ?? "give";
  await guardTab(step === "mtr" ? "/records" : "/handover");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const d = await pageDay(sp), feed = await timed("new.handover", () => handoverFeed(d.day));
  const can = Object.fromEntries(PRODUCT_LINES.map((l) => [l, hasPerm(me, linePermKey(l, "closeout"))])) as Record<ProductLine, boolean>;
  const top = <><DayShift d={d} /><NewCounts d={d} /></>, of = { counts: feed.counts, mtr: canSeePath(hiddenTabsOf(me), "/records") };
  if (step === "tolog") return <>{top}<ToLogView {...of} rows={feed.toLog} d={d} can={can} /></>;
  if (step === "logged") {
    const scope = parseCloseoutScope(sp.log ?? "all", d.today), c = await timed("new.handover.log", () => getCloseoutData(scope));
    return <>{top}<LogView key={closeoutScopeKey(scope)} {...of} entries={c.entries} scope={scope} totalRows={c.totalRows} knownSois={c.knownSois} d={d} can={can} /></>;
  }
  if (step === "closed") {
    const c = await timed("new.handover.closed", () => getClosed(resolveClosedPeriod(sp, d.today), resolveClosedBasis(sp)));
    return <>{top}<ClosedView {...of} data={c.data} rows={c.rows} d={d} can={can} /></>;
  }
  if (step === "mtr") {
    const { from, to } = periodFromAddress(sp, "last30", d.today), v = await timed("new.handover.mtr", () => mtrPageView(from, to));
    return <>{top}<MtrView key={`${from}|${to}`} {...of} rows={v.rows} runs={v.runs} readAt={v.readAt} from={from} to={to} d={d} /></>;
  }
  return <>{top}<PaintedView key={d.day} {...of} rows={feed.painted} mtrTo={feed.mtrTo} d={d} /></>;
}
