import Link from "next/link";
import { Search, SearchX } from "lucide-react";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { getTrace } from "@/lib/server/trace";
import { bomHasPartsMap } from "@/lib/server/partsMap";
import { getActiveLine, withLine } from "@/lib/server/line";
import { engineOrders } from "@/lib/server/tracking";
import { LINE_UNIT, LINE_WORD, PRODUCT_LINES, isBoxLine, lineParam, type ProductLine } from "@/lib/domain/lines";
import { getLvTrace } from "@/lib/server/lvTrace";
import { LvTraceView } from "@/components/LvTraceView";
import { PageHeader } from "@/components/ui";
import { TraceSearch } from "@/components/TraceSearch";
import { TraceView } from "@/components/TraceView";
import { traceHref } from "@/lib/domain/links";
import { timed } from "@/lib/server/timing";
import { userCan } from "@/lib/server/access";
import { engineActiveBoms } from "@/lib/server/bomMap";
import { ActiveBomsList } from "@/components/BomMap";
import { DayBar } from "@/components/flow/DayBar";
import { OrderOverview, type OrderFiguresIn } from "@/components/flow/OrderOverview";
import type { OrderFrame } from "@/components/flow/OrderShell";
import { oneOrder, type OneOrder } from "@/lib/server/oneOrder";
import { pageDay } from "@/lib/server/pageDay";
import { dayHref } from "@/lib/domain/pageDay";
import { isCancelledStatus } from "@/lib/domain/closeout";
import { delaysView } from "@/lib/server/delays";
import { delaysOfMo } from "@/lib/tracking/delays";

export const dynamic = "force-dynamic";

export default async function TracePage({
  searchParams,
}: {
  searchParams: Promise<{ bom?: string; mo?: string; line?: string; day?: string; shift?: string }>;
}) {
  // the proxy only sees that a session cookie is there; the session itself is
  // checked here, before any order or log row is read
  await guardTab("/trace");
  const sp = await searchParams;
  const mo = (sp.mo ?? "").trim();
  const bom = (sp.bom ?? "").trim();
  // an order's own line — an MO belongs to one, so a trace of it opens on the
  // right side from any screen; else the line the link named (a code, or an MO
  // only in the log); else the line on screen
  // (the plan orders alone: the old registry is not read since #417)
  const orders = mo ? await engineOrders().catch(() => []) : [];
  const line: ProductLine = (mo ? orders.find((o) => o.mo.toUpperCase() === mo.toUpperCase())?.line : null)
    ?? lineParam(sp.line)
    ?? await getActiveLine();

  const me = await getCurrentUser();
  // no target yet → the BoMs active on the line, each opening its map (#536, ADR 0065); the search for any other
  const active = !bom && !mo && me && userCan(me, "tracker.read", line) ? await timed("trace.active", () => engineActiveBoms(line)) : null;
  if (!bom && !mo) {
    return (
      <div className="space-y-4">
        <PageHeader title="Trace" sub="Every BoM active now, drawn down to each part; or follow any order (MO) or code (BOM) through its whole life.">
          {!active && <TraceSearch line={line} />}
        </PageHeader>
        {active ? <ActiveBomsList line={line} boms={active.boms} month={active.month} countedTo={active.countedTo} /> : (
          <div className="rounded-2xl bg-surface border border-border/60 shadow-sm p-10 flex flex-col items-center gap-3 text-center">
            <Search size={36} className="text-muted" aria-hidden />
            <p className="text-sm text-muted">Type a code or an order number to trace it.</p>
          </div>
        )}
      </div>
    );
  }
  // whether the person may fix the line's parts maps from the map (matrix partsMap.edit)
  const canEditMap = !!me && userCan(me, "partsMap.edit", line);
  const d = await pageDay(sp);
  // an MO's delay notes, oldest first (#1006)
  const delays = mo ? await delaysView().catch(() => null) : null;
  const notes = delays ? delaysOfMo(delays.rows, mo).filter((n) => !n.noted || n.noted <= d.day) : null;
  const latest = notes?.at(-1);
  // a delay note is typed on the day on screen, for an order delayed on it (the write checks both)
  const note = latest && !!me && userCan(me, "report.delays") && latest.state === "Open" && d.days.includes(d.day)
    ? { moKey: latest.moKey, mo: latest.mo, product: latest.product, fg: latest.fg, reason: latest.reason, action: latest.action, expected: latest.expected ?? latest.expectedNow, expectedTyped: !!latest.expected } : null;
  const read = () => timed("trace.order", () => oneOrder(line, mo ? { mo } : { bom }, d.day)).catch(() => null);
  const frameOf = (one: OneOrder | null, f: OrderFiguresIn): OrderFrame => ({ line, d, group: one?.group ?? null, note, overview: <OrderOverview line={line} d={d} one={one} f={f} notes={notes} /> });
  // what the plan says of one order (rating, SOI, customer, fins, a hold's reason)
  const factsOf = (one: OneOrder | null) => (one?.rows.length === 1 ? [one.rows[0].soi, ...one.rows[0].facts.map((x) => (x.label === "Rating" ? x.value : `${x.label} ${x.value}`))].filter(Boolean).join(", ") : "");
  const wrap = (body: React.ReactNode) => <div className="fl-page"><DayBar d={d} />{body}</div>;

  // a panel's trace is its own shape: orders on the chain and the rows that
  // moved them, not six components in a pipeline
  if (isBoxLine(line)) {
    const [lt, one] = await Promise.all([timed("trace", () => withLine(line, () => getLvTrace({ mo, bom }, line, d.day))), read()]);
    const what = LINE_UNIT[line];
    if (!lt.exists) {
      return (
        <div className="space-y-6">
          <PageHeader title={`Trace — ${lt.key}`} sub={`No ${what} order or log row carries this code.`}>
            <Link href={dayHref(`/orders?line=${line}`, d)} className="text-brand-ink text-sm font-semibold">Back to the orders</Link>
          </PageHeader>
          <div className="rounded-2xl bg-surface border border-border/60 shadow-sm p-10 flex flex-col items-center gap-3 text-center">
            <SearchX size={36} className="text-muted" aria-hidden />
            <p className="text-sm text-muted">
              Nothing found for <b>{lt.key}</b> on the {LINE_WORD[line]} — try another code or order, or look for it on{" "}
              <OtherLines scope={lt.scope} name={lt.key} line={line} />.
            </p>
            <TraceSearch initial={lt.key} initialMode={lt.scope} line={line} />
          </div>
        </div>
      );
    }
    const { whole } = lt.progress;
    return wrap(<LvTraceView t={lt} canEditMap={canEditMap} facts={factsOf(one)}
      frame={frameOf(one, { ordered: whole.required, finished: whole.paint, delivered: whole.delivered || null, left: Math.max(0, whole.required - whole.paint), closed: { rows: 0, done: 0 } })} />);
  }

  // the order's rows on the Close-out log, for whoever sees the Close-out log
  const seesCloseout = canSeePath(hiddenTabsOf(me), "/closeout");
  const [t, one] = await Promise.all([timed("trace", () => withLine("TR", () => getTrace({ mo, bom }, { closeout: seesCloseout, day: d.day }))), read()]);

  if (!t.exists) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Trace — ${t.key}`} sub="This code or order does not appear in any plan or recorded paper yet.">
          <Link href={dayHref("/orders?line=TR", d)} className="text-brand-ink text-sm font-semibold">Back to the orders</Link>
        </PageHeader>
        <div className="rounded-2xl bg-surface border border-border/60 shadow-sm p-10 flex flex-col items-center gap-3 text-center">
          <SearchX size={36} className="text-muted" aria-hidden />
          <p className="text-sm text-muted">
            Nothing found for <b>{t.key}</b> — try another code or order, or look for it on{" "}
            <OtherLines scope={t.scope} name={t.key} line="TR" />.
          </p>
          <TraceSearch initial={t.key} initialMode={t.scope} line="TR" />
        </div>
      </div>
    );
  }

  // a transformer BOM with no parts map (#268): its Parts # papers make no units; the panels' and boxes' papers use
  // their line's form legend
  const noPartsMap = !!t.bom && (await bomHasPartsMap(t.bom).catch(() => null)) === false;
  const logged = t.closeout.filter((r) => !isCancelledStatus(r.status));
  return wrap(<TraceView t={t} closeout={seesCloseout} noPartsMap={noPartsMap} canEditMap={canEditMap} facts={factsOf(one)}
    frame={frameOf(one, { ordered: t.requiredSets, finished: t.completeSets, delivered: t.deliveredSets, left: Math.max(0, t.requiredSets - t.completeSets), closed: { rows: logged.length, done: logged.filter((r) => r.done).length } })} />);
}

/** "the panels or the meter boxes": links to the same search on the other two lines. */
function OtherLines({ scope, name, line }: { scope: "mo" | "bom"; name: string; line: ProductLine }) {
  const others = PRODUCT_LINES.filter((l) => l !== line);
  return (
    <>
      {others.map((l, i) => (
        <span key={l}>
          {i > 0 && " or "}
          <Link href={traceHref({ [scope]: name, line: l })} className="text-brand-ink font-semibold hover:underline">the {LINE_WORD[l]}</Link>
        </span>
      ))}
    </>
  );
}
