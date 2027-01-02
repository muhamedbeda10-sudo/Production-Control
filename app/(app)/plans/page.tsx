import { redirect } from "next/navigation";
import { opened, ready } from "@/components/pages/opened";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Loading, Page, PageHead } from "@/components/pages/kit";
import { ComparePage, EndedAt, EndedCard, LateDays, MachineDay, MachinesPlan, MonthPage, MonthsPage, PlanGridPage, PlansView, WeekPlans, WeekView } from "@/components/pages/OrdersLazyViews";
import { lineParam, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { serialOf } from "@/lib/domain/dates";
import type { PageDay } from "@/lib/domain/pageDay";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { pageDay } from "@/lib/server/pageDay";
import { lateOfMonth, planOrders, plansOpening } from "@/lib/server/plansPage";
import { deptsCompare, handedCompare } from "@/lib/server/monthCompare";
import { planGrid } from "@/lib/server/planGrid";
import { monthPlans, weekPlan, weekPlans } from "@/lib/server/planViews";
import { weekRealityOf } from "@/lib/server/weekReality";
import { logError } from "@/lib/server/errorLog";
import { userCan } from "@/lib/server/access";
import { machineDay, machinePlan } from "@/lib/server/machinePlan";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Plans — ATC" };
export const dynamic = "force-dynamic";

const NOTHING = <Page><PageHead title="Plans" /><Empty title="No tracking data yet">The plans show once they are in.</Empty></Page>;

/** Plans (#1325, ADR 0141): opens on one month plan of a line as a grid (#1459: `?line=`, `?month=`). `?view=month` will
 *  the month finish, what is left and what holds it, `?view=all` every plan and what
 *  happened to it, `?view=week` one week's promises by oven day (the transformers' alone), `?view=months` this month beside the one before (#1348), `?view=compare` a list somebody
 *  sent beside the plan, `?view=machines` what each machine works on day by day (ADR 0153; `?went=` an approved day beside its papers). */
export default function PlansPage(props: { searchParams: Promise<{ day?: string; shift?: string; view?: string; plan?: string; line?: string; month?: string; of?: string; went?: string }> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; view?: string; plan?: string; line?: string; month?: string; of?: string; went?: string }> }) {
  const sp = await searchParams, d = await pageDay(sp), hidden = hiddenTabsOf(await getCurrentUser());
  const lines = PRODUCT_LINES.filter((l) => canSeePath(hidden, "/plans", l)), top = <><DayPick d={d} /><NewCounts d={d} /></>;
  if (!lines.length) await guardTab("/plans", await getActiveLine());
  if (sp.view === "week") {
    await guardTab("/plans", "TR");
    const feed = await timed("new.week", () => weekPlan(Number(sp.plan) || null, d.day));
    // only the week in work has an end still to reach; a failure leaves the sheet as it stands
    const later = feed && feed.plan.planNo === feed.plan.currentPlanNo ? weekRealityOf(d.day).catch((e: unknown) => { logError("[plans] the week's likely days failed", e); return null; }) : null;
    return (
      <>{top}
        {feed ? <WeekView key={`${feed.plan.planNo}|${d.day}`} {...feed} d={d} seeDelivered={trackerPartsSeen(hidden, "TR").delivered} later={later}>{await ready(Ended({ day: d.day, week: feed.plan.planNo!, card: true }), null)}</WeekView>
          : <Page><PageHead title="Weekly plan" /><Empty title="No weekly plan yet">It shows once a weekly sheet is in.</Empty></Page>}</>
    );
  }
  if (sp.view === "all") {
    const plans = await timed("new.plans", () => monthPlans(d.day));
    return <>{top}{plans ? <PlansView plans={plans.filter((p) => lines.includes(p.line))} d={d} week={lines.includes("TR")}>{lines.includes("TR") && await ready(Weeks({ day: d.day }), <Loading />)}</PlansView> : NOTHING}</>;
  }
  if (sp.view === "machines") {
    // the plan is of the days ahead: the day of the other pages moves nothing in it
    const went = sp.went && serialOf(sp.went) !== null ? await timed("new.plans.machineday", () => machineDay(sp.went!)) : null;
    if (went) return <MachineDay key={went.day} went={went} lines={lines} d={d} />;
    const user = await getCurrentUser(), feed = await timed("new.plans.machines", () => machinePlan());
    return !feed ? NOTHING : <MachinesPlan feed={feed} lines={lines} canPlan={!!user && userCan(user, "plans.machines")} d={d} />;
  }
  if (sp.view === "months") {
    // the departments follow: each recorded day of both sides is of today's inputs first
    const depts = timed("new.plans.months.depts", () => deptsCompare(d.day, lines)).catch((e: unknown) => { logError("[plans] the departments' comparison failed", e); return "failed" as const; });
    const handed = lines.includes("TR") ? await timed("new.plans.months", () => handedCompare(d.day)) : null;
    return <>{top}<MonthsPage key={d.day} handed={handed} depts={depts} d={d} week={lines.includes("TR")} /></>;
  }
  if (sp.view === "compare") {
    const orders = await timed("new.plans.orders", () => planOrders(d.day, lines));
    return <>{top}{orders ? <ComparePage orders={orders} lines={lines} d={d} /> : NOTHING}</>;
  }
  // an address kept from when Plans opened on Will it finish names its line so
  if (!sp.view && sp.of) redirect(`/plans?${new URLSearchParams({ view: "month", of: sp.of, ...(sp.day ? { day: sp.day } : {}) })}`);
  if (sp.view !== "month") {
    const line = lines.find((l) => l === lineParam(sp.line)) ?? lines[0], feed = await timed("new.plans.grid", () => planGrid(d.day, line, sp.month));
    return <>{top}{feed ? <PlanGridPage key={`${line}|${feed.grid?.month}|${d.day}`} {...feed} line={line} lines={lines} d={d} /> : NOTHING}</>;
  }
  const got = await timed("new.plans.month", () => plansOpening(d.day, lines));
  if (!got) return <>{top}{NOTHING}</>;
  const [late, ended] = await Promise.all([ready(Late({ d, lines }), <Loading />), got.plan.week && ready(Ended({ day: d.day, week: got.plan.week.week - 1 }), null)]);
  return <>{top}<MonthPage {...got} d={d} late={late} ended={ended} /></>;
}

/** The week plans come in after the month plans: a week that is over is read on its own last day's run. */
async function Weeks({ day }: { day: string }) {
  return <WeekPlans weeks={await timed("new.plans.weeks", () => weekPlans(day))} />;
}

/** What the weeks before the one on the page ended at, after the page itself for the same reason. */
async function Ended({ day, week, card = false }: { day: string; week: number; /** Over the week's table, as a card. */ card?: boolean }) {
  const weeks = (await timed("new.plans.weeks", () => weekPlans(day))).filter((w) => w.replacedBy !== null && w.week <= week);
  return card ? <EndedCard weeks={weeks} week={week} /> : <EndedAt weeks={weeks} />;
}

/** The late orders by day, after the page: each day is that day's own run. */
async function Late({ d, lines }: { d: PageDay; lines: readonly ProductLine[] }) {
  return <LateDays {...await timed("new.plans.late", () => lateOfMonth(d, lines))} />;
}
