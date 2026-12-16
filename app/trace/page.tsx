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
import { traceHref, trackerHref } from "@/lib/domain/links";
import { timed } from "@/lib/server/timing";
import { userCan } from "@/lib/server/access";
import { engineActiveBoms } from "@/lib/server/bomMap";
import { ActiveBomsList } from "@/components/BomMap";
import { TraceDelays } from "@/components/DelaysView";
import { delaysView } from "@/lib/server/delays";
import { delaysOfMo } from "@/lib/tracking/delays";

export const dynamic = "force-dynamic";

export default async function TracePage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; bom?: string; mo?: string; view?: string; line?: string }>;
}) {
  // the proxy only sees that a session cookie is there; the session itself is
  // checked here, before any order or log row is read
  await guardTab("/trace");
  const sp = await searchParams;
  const planNo = Number(sp.plan) || 0;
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
  // which tracker view the visitor came from — `plan` alone can't say, and the
  // tracker opens MONTHLY unless the URL asks for weekly, so a reader who
  // arrived from the weekly plan would be sent back to the wrong table
  const view = sp.view === "weekly" ? "weekly" : "";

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
  // an MO's delay notes, oldest first (#1006)
  const delays = mo ? await delaysView().catch(() => null) : null;
  const delayBlock = delays && <TraceDelays rows={delaysOfMo(delays.rows, mo)} day={delays.day} canNote={!!me && userCan(me, "report.delays")} />;

  // a panel's trace is its own shape: orders on the chain and the rows that
  // moved them, not six components in a pipeline
  if (isBoxLine(line)) {
    const lt = await timed("trace", () => withLine(line, () => getLvTrace({ mo, bom }, line)));
    const what = LINE_UNIT[line];
    if (!lt.exists) {
      return (
        <div className="space-y-6">
          <PageHeader title={`Trace — ${lt.key}`} sub={`No ${what} order or log row carries this code.`}>
            <Link href={trackerHref(0, undefined, line)} className="text-brand-ink text-sm font-semibold">→ Back to tracker</Link>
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
    return <div className="space-y-3"><LvTraceView t={lt} canEditMap={canEditMap} />{delayBlock}</div>;
  }

  // the order's rows on the Close-out log, for whoever sees the Close-out log
  const seesCloseout = canSeePath(hiddenTabsOf(me), "/closeout");
  const t = await timed("trace", () => withLine("TR", () => getTrace({ mo, bom }, { closeout: seesCloseout })));

  if (!t.exists) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Trace — ${t.key}`} sub="This code or order does not appear in any plan or recorded paper yet.">
          <Link href={trackerHref(planNo, view, "TR")} className="text-brand-ink text-sm font-semibold">→ Back to tracker</Link>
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
  return <div className="space-y-3"><TraceView t={t} planNo={planNo} view={view} closeout={seesCloseout} noPartsMap={noPartsMap} canEditMap={canEditMap} />{delayBlock}</div>;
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
