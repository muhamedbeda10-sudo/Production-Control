import Link from "next/link";
import { redirect } from "next/navigation";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { ClosedOnErp } from "@/components/flow/ClosedOnErp";
import { CloseoutClient, MtrRowsView } from "@/components/flow/LazyFloor";
import { DayBar } from "@/components/flow/DayBar";
import { TopCounts } from "@/components/flow/TopCounts";
import { PaintedList, ToLogList } from "@/components/flow/HandoverLists";
import { HowCard } from "@/components/flow/HowCard";
import { FlowHead } from "@/components/flow/parts";
import { closeoutScopeKey, parseCloseoutScope } from "@/lib/domain/closeout";
import { PERIOD_PRESETS, periodFromAddress, slicerMax, slicerMin, type PresetKey } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { linePermKey } from "@/lib/domain/permissions";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { getCloseoutData } from "@/lib/server/closeout";
import { handoverOf, type Handover } from "@/lib/server/handover";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { mtrPageView } from "@/lib/server/tracking";
import type { How } from "@/lib/domain/how";
import { CLOSED_HOW, CLOSING_FROM, LOGGED_HOW, TO_LOG_HOW } from "@/lib/tracking/closingFeed";
import { PAINTED_HOW } from "@/lib/tracking/paintedNotOnMtr";

export const metadata = { title: "Handover — ATC" };
export const dynamic = "force-dynamic";

const LOG_PRESETS: readonly PresetKey[] = ["today", "yesterday", "last3", "last7", "thisMonth", "lastMonth", "last30"];
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

type Query = { step?: string; day?: string; shift?: string; log?: string; range?: string; from?: string; to?: string; basis?: string; q?: string };
type StepKey = "" | "logged" | "closed" | "mtr";

/** The four steps a finished piece goes through; one with something to do is amber, a press opens its rows. */
function Steps({ h, d, on }: { h: Handover; d: PageDay; on: StepKey }) {
  const orders = new Set(h.toLog.map((w) => w.mo)).size, toLog = h.toLog.reduce((n, w) => n + w.waiting, 0), painted = h.painted ?? [];
  const steps: { key: StepKey; n: number; label: string; sub: string; href: string; act: boolean; how: How }[] = [
    { key: "", n: painted.reduce((n, o) => n + o.pieces, 0), label: "Painted, not on the MTR", sub: `Pieces still in our area, ${some(painted.length, "order")}`, href: "/handover#painted", act: painted.length > 0, how: PAINTED_HOW },
    { key: "", n: toLog, label: "Finished, not logged", sub: toLog ? `${some(h.toLog.length, "row")}, ${some(orders, "order")}` : "Everything finished is logged", href: "/handover#to-log", act: toLog > 0, how: TO_LOG_HOW },
    { key: "logged", n: h.logged.pieces, label: "Logged, waits for its ERP number", sub: h.logged.rows ? `${some(h.logged.rows, "row")}, ${formatFigure(h.logged.noNumber)} with no number yet` : "Type the number once it is printed", href: "/handover?step=logged", act: h.logged.rows > 0, how: LOGGED_HOW },
    { key: "closed", n: h.closed.pieces, label: `Closed since ${formatDayShort(CLOSING_FROM)}`, sub: "Moves to the closed list by day", href: `/handover?step=closed&range=custom&from=${CLOSING_FROM}&to=${d.today}`, act: false, how: CLOSED_HOW },
  ];
  return (
    <nav className="fl-steps fl-steps-strip" aria-label="The steps out">
      {steps.map((s) => (
        <div key={s.label} className="fl-step" data-on={s.act || undefined}>
          <Link href={dayHref(s.href, d)} className="fl-step-link" aria-current={on !== "" && s.key === on ? "page" : undefined}>
            <span className="fl-fig-md">{formatFigure(s.n)}</span><span className="fl-step-words"><b>{s.label}</b><span className="fl-muted">{s.sub}</span></span>
          </Link>
          <HowCard label={s.label} how={s.how} />
        </div>
      ))}
    </nav>
  );
}

/** Handover (#1257, ADR 0130): from painted, to Area 2, to closed on the ERP. The steps on top; under them what to chase and
 *  what to log, or the rows of the step opened: the Closing log, what was closed, the MTR's own rows. */
export default async function HandoverPage({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams, step: StepKey = sp.step === "logged" || sp.step === "closed" || sp.step === "mtr" ? sp.step : "";
  await guardTab(step === "mtr" ? "/records" : "/handover");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const d = await pageDay(sp), h = await timed("handover", () => handoverOf(d));
  const can = Object.fromEntries(PRODUCT_LINES.map((l) => [l, hasPerm(me, linePermKey(l, "closeout"))])) as Record<ProductLine, boolean>;
  const back = <Link className="fl-link" href={dayHref("/handover", d)}>Back to the two lists</Link>;
  return (
    <div className="fl-page fl-page-tight">
      <DayBar d={d} /><TopCounts d={d} />
      <div className="fl-bar"><h1>Handover</h1><span className="fl-muted">From painted, to Area 2, to closed on the ERP</span></div>
      <Steps h={h} d={d} on={step} />
      {step === "logged" ? <LoggedRows sp={sp} today={d.today} can={can} back={back} />
        : step === "closed" ? <section className="fl-section gap-3"><FlowHead title="Closed on the ERP" sub="By day and product" end={back} /><ClosedOnErp sp={sp} path="/handover" /></section>
        : step === "mtr" ? <MtrRows sp={sp} today={d.today} back={back} />
        : (
          <div className="fl-handover">
            <div><PaintedList rows={h.painted ?? []} mtrHref={dayHref("/handover?step=mtr", d)} /></div>
            <div><ToLogList rows={h.toLog} canAdd={can} /></div>
          </div>
        )}
    </div>
  );
}

/** The Closing log: every row not closed yet, all days unless a period is picked (`?log=`). */
async function LoggedRows({ sp, today, can, back }: { sp: Query; today: string; can: Record<ProductLine, boolean>; back: React.ReactNode }) {
  const scope = parseCloseoutScope(sp.log ?? "all", today), c = await getCloseoutData(scope);
  const sel = scope.kind === "all" ? { from: null, to: null } : scope.kind === "day" ? { from: scope.iso, to: scope.iso } : { from: scope.from, to: scope.to };
  return (
    <section className="fl-section gap-3">
      <FlowHead title="Logged, not closed yet" sub="Type each row's ERP number, then tick it Done once it is closed" end={back} />
      <CloseoutClient entries={c.entries} day={closeoutScopeKey(scope)} knownSois={c.knownSois} canEditLine={can} totalRows={c.totalRows} openRows={c.openRows}
        period={<UrlDateSlicer inline encoding="closeoutDay" from={sel.from} to={sel.to} min={slicerMin(LOG_PRESETS, today, c.days.at(-1))} max={[today, c.days[0] ?? today].sort().reverse()[0]} today={today} presets={LOG_PRESETS} allLabel="All days" marks={c.days} />} />
    </section>
  );
}

/** The MTR sheet's rows as the hourly pull takes them, and its runs. */
async function MtrRows({ sp, today, back }: { sp: Query; today: string; back: React.ReactNode }) {
  const { from, to, fallback } = periodFromAddress(sp, "last30", today), v = await mtrPageView(from, to);
  return (
    <section className="fl-section gap-3">
      <FlowHead title="The MTR's own rows" sub="As the hourly pull takes them from the MTR sheet" end={back} />
      <MtrRowsView rows={v.rows} runs={v.runs} readAt={v.readAt} from={from} to={to} today={today} month={fallback} min={slicerMin(PERIOD_PRESETS, today, v.days[0], from)} max={slicerMax(today, v.days.at(-1), to)} days={v.days} />
    </section>
  );
}
