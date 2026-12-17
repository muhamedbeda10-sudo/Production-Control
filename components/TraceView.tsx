"use client";

import { LiftedBar } from "@/components/LiftedBar";
import { formatDate, formatDateTime, formatFigure, formatQty } from "@/lib/domain/format";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RotateCw, PanelRightClose, PanelRightOpen, Star, FileText,
  ScrollText, Boxes, CalendarRange, ArrowLeft, Layers, Puzzle, ListTree,
} from "lucide-react";
import { IconTag, Badge, STATUS_TONE } from "@/components/Badge";
import { OrderPartsButton } from "@/components/OrderPartsButton";
import { OrderPartsPanel } from "@/components/OrderParts";
import { BomMapPanel } from "@/components/BomMap";
import { isCancelledStatus } from "@/lib/domain/closeout";
import type { TraceResult, TracePipelineRow, TraceCloseoutRow } from "@/lib/server/trace";
import { trackerHref, traceHref } from "@/lib/domain/links";
import { deptLabel, SHOT_BLAST } from "@/lib/domain/terms";
import { ITEM_NAME } from "@/lib/domain/constants";
import { TRACE_STAGES, type TraceStage } from "@/lib/domain/traceSets";
import { TraceSearch } from "@/components/TraceSearch";
import { STAGE_ICON } from "@/components/icons";
import { Soi } from "@/components/ui";
import { Meter } from "@/components/Meter";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import type { ProductLine } from "@/lib/domain/lines";
import { Segmented } from "@/components/primitives";
import { DayText } from "@/components/DateText";
import { LEDGER_KIND_HINT, LEDGER_NO_PAPER, type LedgerKind } from "@/lib/domain/traceLedger";

/* ============================================================================
   Trace — one order's (or one code's) record.
   Layout: one bar (what is traced · search · actions) → the figures in SETS →
   progress by item and stage, with the sets through each stage → the records
   one at a time (ledger · Close-out · plan) | the details beside them.
   Every figure comes straight from lib/server/trace (the master tracker's
   netted numbers); a trace counts sets and items, never pieces added up
   across items.
   ========================================================================== */

const pctOf = (v: number, req: number) => (req > 0 ? Math.round((v / req) * 100) : 0);

type RecordTab = "map" | "ledger" | "parts" | "closeout" | "orders";

function onHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function TraceView({ t, planNo, view = "", closeout = true, noPartsMap = false, canEditMap = false }: {
  t: TraceResult; planNo: number; view?: string;
  /** The person may fix the line's parts maps from the Map tab (matrix partsMap.edit, #536). */
  canEditMap?: boolean;
  /** The BOM has no Parts Map lines: its Parts # papers make no units (#268). */
  noPartsMap?: boolean;
  /** Whether the person sees the Close-out log — its tab is theirs only then. */
  closeout?: boolean;
}) {
  const [sidebar, setSidebar] = useState(true);
  // a link that names a record (the tracker's Close-out cell → #on-closeout) opens on
  // it, until a tab is picked here
  const hash = useSyncExternalStore(onHash, () => window.location.hash, () => "");
  const [picked, setTab] = useState<RecordTab | null>(null);
  // the Map draws an order of the plans only: one known from the papers or a weekly sheet alone opens on its Ledger
  const tab: RecordTab = picked ?? (hash === "#on-closeout" && closeout ? "closeout" : t.members.length ? "map" : "ledger");

  // every link out of here keeps the origin, so hopping BOM → sibling → MO and
  // then back still lands on the tracker table the reader started from
  const trace = (target: { mo?: string | null; bom?: string | null }) => traceHref({ ...target, line: "TR" }, planNo, view);

  const remaining = Math.max(0, t.requiredSets - t.completeSets);
  const openOrders = t.members.filter((m) => m.status === "open").length;
  const monthsAll = [...new Set(t.members.flatMap((m) => m.months))];
  const closeoutQty = t.closeout.filter((r) => !isCancelledStatus(r.status)).reduce((n, r) => n + r.qty, 0);
  const closeoutClosed = t.closeout.filter((r) => r.done).reduce((n, r) => n + r.qty, 0);

  const tabs: { key: RecordTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: "map", label: "Map — the BoM drawn down to each part", icon: <ListTree size={14} aria-hidden /> },
    { key: "ledger", label: "Ledger — every record of the floor", icon: <ScrollText size={14} aria-hidden />, count: t.ledger.length },
    { key: "parts", label: "Parts — each part made, left and missing", icon: <Puzzle size={14} aria-hidden /> },
    ...(closeout ? [{ key: "closeout" as const, label: "On Close-out — its closing rows, waiting or closed on the ERP", icon: <Boxes size={14} aria-hidden />, count: t.closeout.length }] : []),
    { key: "orders", label: "Plan orders — the plans it was planned in", icon: <CalendarRange size={14} aria-hidden />, count: t.orders.length },
  ];

  return (
    <div className="space-y-3">
      <TraceToolbar scope={t.scope} name={t.key} line="TR" back={trackerHref(planNo, view, "TR")}
        chips={<>
          {t.members.length > 0 && (openOrders > 0 ? <Chip tone="ok">Open</Chip> : <Chip tone="muted">Closed</Chip>)}
          {t.anyUrgent && <IconTag kind="urgent" />}
          {noPartsMap && <IconTag kind="notLinked" label="No parts map" title={`No parts map for ${t.bom}: its Parts # papers are counted as pieces, never as units — add it on Admin › Planning library › Parts maps`} />}
          {t.members.some((m) => m.priority) && <Badge tone="warning" icon={<Star size={11} />}>Priority</Badge>}
        </>}
        end={<>
          <OrderPartsButton line="TR" of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} />
          <span className="hidden lg:inline-flex"><button
            type="button"
            onClick={() => setSidebar((v) => !v)}
            className="btn btn-ghost btn-sm"
            title={sidebar ? "Hide the details" : "Show the details"}
            aria-label={sidebar ? "Hide the details" : "Show the details"}
            aria-pressed={sidebar}
          >
            {sidebar ? <PanelRightClose size={15} aria-hidden /> : <PanelRightOpen size={15} aria-hidden />}
          </button></span>
        </>}
      />

      {/* ================= the figures, in sets ================= */}
      <div className="kpi-strip kpi-strip-line" role="group" aria-label="The order in sets">
        <TraceStat label="Ordered" value={t.requiredSets} sub={t.scope === "bom" ? `sets · ${t.members.length} order${t.members.length === 1 ? "" : "s"}` : "sets"} />
        <TraceStat label="Complete" value={t.completeSets} of={t.requiredSets} sub="every item finished" />
        <TraceStat label="Delivered" value={t.deliveredSets} of={t.requiredSets} sub="every item handed on" />
        <TraceStat label="Remaining" value={remaining} sub="sets to complete" tone={remaining > 0 ? "text-warn-fg" : "text-ok-fg"} />
        {t.closeout.length > 0 && <TraceStat label="On Close-out" value={closeoutClosed} of={closeoutQty} sub="pieces closed" />}
      </div>

      {/* ================= body: main | details ================= */}
      <div className={`grid gap-3 items-start ${sidebar ? "lg:grid-cols-[minmax(0,1fr)_280px]" : ""}`}>
        <div className="min-w-0 space-y-3">
          <Progress t={t} />

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <Segmented tabs label="Records" value={tab} onChange={setTab} options={tabs.map((x) => ({ value: x.key, label: x.label, icon: x.icon, count: x.count }))} />
            <span className="text-xs text-muted">{tabs.find((x) => x.key === tab)?.label}</span>
          </div>
          {tab === "map" && <BomMapPanel key={`TR|${t.scope}|${t.key}`} line="TR" of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} canEdit={canEditMap} />}
          {tab === "ledger" && <Ledger t={t} />}
          {tab === "parts" && <OrderPartsPanel line="TR" of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} />}
          {tab === "closeout" && <OnCloseout rows={t.closeout} />}
          {tab === "orders" && <PlanOrders t={t} />}
        </div>

        {sidebar && (
          <aside className="space-y-3 lg:sticky lg:top-32">
            <SideCard title="Details">
              <dl className="divide-y divide-border/60">
                {t.scope === "mo" ? (
                  <Prop k="BOM">
                    <Link href={trace({ bom: t.bom })} className="text-brand-ink font-bold hover:underline ltr">{t.bom}</Link>
                  </Prop>
                ) : (
                  <Prop k="Orders">{t.members.length || "—"}{t.members.length > 0 && openOrders < t.members.length ? ` · ${openOrders} open` : ""}</Prop>
                )}
                {t.scope === "mo" && t.members[0]?.soi && <Prop k="SOI"><Soi soi={t.members[0].soi} /></Prop>}
                {t.kva && <Prop k="KVA">{t.kva}</Prop>}
                {t.rating && <Prop k="Rating">{t.rating}</Prop>}
                {monthsAll.length > 0 && <Prop k="Plan months">{monthsAll.join(" · ")}</Prop>}
                {t.siblings.length > 0 && (
                  <Prop k="Family">
                    <span className="flex flex-wrap justify-end gap-x-2">
                      {t.siblings.map((s) => (
                        <Link key={s} href={trace({ bom: s })} className="text-brand-ink font-semibold hover:underline ltr">{s}</Link>
                      ))}
                    </span>
                  </Prop>
                )}
              </dl>
            </SideCard>

            {t.scope === "bom" && t.members.length > 0 && (
              <SideCard title="Orders">
                <ul className="divide-y divide-border/60">
                  {t.members.map((m) => (
                    <li key={m.mo} className="px-3 py-2 hover:bg-brand-light/20 transition-colors">
                      <div className="flex items-center justify-between gap-2">
                        <Link href={trace({ mo: m.mo })} className="font-bold text-brand-ink hover:underline text-xs ltr">{m.mo}</Link>
                        <span className="flex items-center gap-1.5">
                          {m.urgent && <IconTag kind="urgent" />}
                          {m.priority && <IconTag kind="priority" />}
                          {m.status === "closed"
                            ? <Chip tone="muted">closed</Chip>
                            : <span className="text-xs tabnum font-bold" title="Complete sets of the order's quantity">{m.complete}<span className="text-muted font-normal">/{m.planQty}</span></span>}
                        </span>
                      </div>
                      {m.soi && <div className="mt-0.5 text-label text-muted ltr">{m.soi}</div>}
                      {m.status !== "closed" && <TraceBar pct={pctOf(m.complete, m.planQty)} className="mt-1" />}
                    </li>
                  ))}
                </ul>
              </SideCard>
            )}

          </aside>
        )}
      </div>
    </div>
  );
}

/** The page's one bar, on both lines' traces: what is traced, the search, and
 *  the actions at its end. */
export function TraceToolbar({ scope, name, line, back, chips, end }: {
  scope: "mo" | "bom"; name: string; line: ProductLine; back: string; chips?: React.ReactNode; end?: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <>
    <h1 className="sr-only">Trace — {name}</h1>
    <LiftedBar className="toolbar md:sticky md:top-16 z-20">
      <div className="toolbar-row">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="filter-label">{scope === "mo" ? "MO" : "BOM"}</span>
          <h2 className="text-base font-extrabold leading-tight tracking-tight ltr select-all">{name}</h2>
          {chips}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <TraceSearch initialMode={scope} line={line} />
          <button type="button" onClick={() => router.refresh()} className="btn btn-ghost btn-sm" title="Refresh the data" aria-label="Refresh the data">
            <RotateCw size={14} aria-hidden />
          </button>
          <Link href={back} className="btn btn-ghost btn-sm" title="Back to the tracker" aria-label="Back to the tracker">
            <ArrowLeft size={14} aria-hidden />
          </Link>
          {end}
        </div>
      </div>
    </LiftedBar>
    </>
  );
}

/* ====================== progress: item × stage, in sets ====================== */

/** What a component has through a stage — the core is shot blasted, never painted. */
const stageValue = (p: TracePipelineRow, s: TraceStage): number | null =>
  s === "Cut" ? p.cut : s === "Welding" ? p.weld : s === "ShotBlast" ? p.blasted : s === "Painting" ? (p.finishLabel === "SHB" ? null : p.finished) : p.delivered;

const STAGE_SHORT: Record<TraceStage, string> = { Cut: "Fab", Welding: "Weld", ShotBlast: "Shot blast", Painting: "Paint", Delivered: "Delivered" };

function componentStatus(p: TracePipelineRow): { label: string; tone: "ok" | "info" | "warn" | "muted" } {
  if (p.required > 0 && p.delivered >= p.required) return { label: "Delivered", tone: "ok" };
  if (p.required > 0 && p.finished >= p.required) return { label: "Awaiting delivery", tone: "info" };
  if (p.finished > 0 || p.blasted > 0 || p.weld > 0) {
    // the core's last stage is its shot blast; the others are painted after it
    const after = p.finishLabel === "SHB" || p.blasted < p.required ? SHOT_BLAST : "Painting";
    return { label: p.weld >= p.required ? `In ${after}` : "In Welding", tone: "info" };
  }
  if (p.cut > 0) return { label: p.cut >= p.required ? "In Welding" : "In Fabrication", tone: "info" };
  return { label: "Not started", tone: "muted" };
}

/** One figure of the grid: done of required over its bar — a fixed width in
 *  the middle of the cell, so every column lines up under its head. */
export function StageCell({ done, of, strong = false }: { done: number; of: number; strong?: boolean }) {
  const pct = pctOf(Math.min(done, of), of);
  return (
    <td className="px-3 py-1.5 align-middle">
      <div className="mx-auto w-24">
        <div className="flex items-baseline justify-center gap-0.5 tabnum">
          <span className={`${strong ? "font-extrabold" : "font-bold"} ${of > 0 && done >= of ? "text-ok-fg" : done > 0 ? "" : "text-muted"}`}>{done}</span>
          <span className="text-label text-muted">/{of}</span>
        </div>
        <TraceBar pct={pct} className="mt-1" />
      </div>
    </td>
  );
}

/** A Ledger line's tint by where it comes from (#1156): a line no paper made, or extra work, reads apart from the papers. */
export const ledgerRowClass = (kind: LedgerKind) => (kind === "paper" ? "" : kind === "extra" ? "bg-warn-bg/30" : "bg-surface-2/60 text-muted");

/** A Ledger line's day: the paper's, or "No paper" on a line no paper made; extra work marked Extra. */
export function LedgerWhen({ kind, dateISO }: { kind: LedgerKind; dateISO: string }) {
  if (kind === "noPaper" || !dateISO) return <span className="text-muted italic" title={LEDGER_KIND_HINT.noPaper}>{LEDGER_NO_PAPER}</span>;
  return <span className="inline-flex items-center gap-1.5"><DayText day={dateISO} />{kind === "extra" && <Badge tone="warning" title={LEDGER_KIND_HINT.extra}>Extra</Badge>}</span>;
}

/** A Ledger line's units: what it counted toward the order's figure; extra work's quantity counts nowhere. */
export function LedgerQty({ kind, qty }: { kind: LedgerKind; qty: number }) {
  if (kind === "extra") return <span className="tabnum text-muted" title="Not counted in the order's figures">({formatQty(qty)})</span>;
  return (
    <span className={`inline-block min-w-9 rounded-md px-1.5 py-0.5 font-bold tabnum text-xs ${qty < 0 ? "bg-bad-bg text-bad-fg" : qty === 0 ? "text-muted" : "bg-brand-light text-brand-ink"}`}>
      {qty > 0 ? `+${qty}` : qty}
    </span>
  );
}

/** One figure of the strip on top: its name, the figure (of its whole, with
 *  the share and a bar, when it has one) and what it counts. */
export function TraceStat({ label, value, of, sub, tone = "" }: { label: string; value: number; of?: number; sub: string; tone?: string }) {
  const pct = of !== undefined ? pctOf(Math.min(value, of), of) : null;
  const done = of !== undefined && of > 0 && value >= of;
  return (
    <div className="kpi">
      <div className="flex items-baseline justify-between gap-2">
        <div className="kpi-label">{label}</div>
        {pct !== null && <span className={`text-xs font-bold tabnum ${done ? "text-ok-fg" : "text-muted"}`}>{pct}%</span>}
      </div>
      <div className="kpi-line">
        <span className={`kpi-value ${done ? "text-ok-fg" : tone}`}>
          {formatFigure(value)}
          {of !== undefined && <span className="text-muted text-sm font-semibold"> / {formatFigure(of)}</span>}
        </span>
        <span className="kpi-sub">{sub}</span>
      </div>
      {pct !== null && <TraceBar pct={pct} className="mt-1.5" />}
    </div>
  );
}

function Progress({ t }: { t: TraceResult }) {
  const active = t.pipeline.filter((p) => p.active);
  const idle = t.pipeline.filter((p) => !p.active).map((p) => p.item);
  return (
    <section className="rounded-card bg-surface border border-frame overflow-hidden">
      <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">Progress</h2>
        <span className="text-xs text-muted">by item and stage — a set is through a stage once every item it needs is</span>
        {idle.length > 0 && <span className="ms-auto text-xs text-muted" title="Not needed on this project">N/A: {idle.join(" · ")}</span>}
      </div>
      {active.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted text-center">No component is planned for this project.</p>
      ) : (
        <TableFrame enlarge={false}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">Item</th>
                {TRACE_STAGES.map((s) => {
                  const Icon = STAGE_ICON[s];
                  return (
                    <th key={s} className="px-3 py-2 text-right whitespace-nowrap" title={s === "Painting" ? "Painting — the core frame is shot blasted, never painted" : deptLabel(s)}>
                      <span className="inline-flex items-center gap-1.5"><Icon size={13} aria-hidden />{STAGE_SHORT[s]}</span>
                    </th>
                  );
                })}
                <th className="px-3 py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-border/60 bg-brand-light/20">
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 font-extrabold"><Layers size={14} aria-hidden />Sets</span> <span className="text-muted text-xs">every item</span>
                </td>
                {TRACE_STAGES.map((s) => <StageCell key={s} done={t.stageSets[s]} of={t.requiredSets} strong />)}
                <td className="px-3 py-1.5 text-right">
                  {t.requiredSets > 0 && t.deliveredSets >= t.requiredSets ? <Chip tone="ok">Delivered</Chip>
                    : t.requiredSets > 0 && t.completeSets >= t.requiredSets ? <Chip tone="info">Awaiting delivery</Chip>
                    : <span className="text-xs text-muted tabnum">{Math.max(0, t.requiredSets - t.completeSets)} to complete</span>}
                </td>
              </tr>
              {active.map((p) => {
                const st = componentStatus(p);
                return (
                  <tr key={p.item} className="border-b border-border/40 last:border-0 hover:bg-brand-light/20 transition-colors">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <b>{p.item}</b> <span className="text-muted text-xs">{ITEM_NAME[p.item]}</span>
                      {p.osp > 0 && <span className="ms-1.5 text-label font-semibold text-muted" title="Outsourced — counts as covered">OSP {p.osp}</span>}
                    </td>
                    {TRACE_STAGES.map((s) => {
                      const v = stageValue(p, s);
                      return v === null
                        ? <td key={s} className="px-3 py-1.5 text-right text-muted" title="Shot blasted, never painted"><span aria-hidden>—</span><span className="sr-only">Not painted</span></td>
                        : <StageCell key={s} done={v} of={p.required} />;
                    })}
                    <td className="px-3 py-1.5 text-right"><Chip tone={st.tone}>{st.label}</Chip></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}
    </section>
  );
}

/* ============================== records (tabbed) ============================== */

type LedgerRow = TraceResult["ledger"][number];
type PlanOrderRow = TraceResult["orders"][number];

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const LEDGER_COLS: SheetCols<LedgerRow> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" && v ? formatDate(v) : LEDGER_NO_PAPER) },
  mo: (r) => r.mo,
  stage: { get: (r) => r.dept, text: (v) => (typeof v === "string" ? deptLabel(v) : "") },
  machine: (r) => r.machine || null,
  item: (r) => r.item,
  partsNo: (r) => r.partsNo || null,
  pieces: (r) => r.pieces,
  qty: (r) => r.qty,
  source: (r) => r.source,
};
const ORDER_COLS: SheetCols<PlanOrderRow> = {
  plan: (r) => r.planLabel,
  mo: (r) => r.mo,
  description: (r) => r.description,
  item: (r) => r.item,
  required: (r) => r.requiredQty,
  balance: (r) => r.plannerBalance,
  target: (r) => r.targetQty,
  remark: (r) => r.remark || null,
};
const CLOSEOUT_COLS: SheetCols<TraceCloseoutRow> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
  item: (r) => r.item || r.product,
  closeoutMo: (r) => r.closeoutMo || null,
  fgCode: (r) => r.fgCode || null,
  qty: (r) => r.qty,
  status: (r) => r.status,
  closedOn: { get: (r) => r.doneAtISO, text: (v) => (typeof v === "string" ? formatDateTime(v) : "") },
  by: (r) => r.by,
};

/** Every record the floor wrote for it, newest first. */
function Ledger({ t }: { t: TraceResult }) {
  // the papers newest first, then what no paper made, then extra work (lib/domain/traceLedger.ts, ordered on the server)
  const ledger = t.ledger;
  const ledgerSheet = useSheet(ledger, LEDGER_COLS);
  // a code's page spans several orders: each record says which
  const byOrder = t.scope === "bom";
  // papers written by Parts # (#453): the part numbers and the pieces each paper wrote, beside the units it counted
  const hasParts = t.ledger.some((l) => l.partsNo);
  // recording is per machine (#475): the machine each paper names
  const hasMachine = t.ledger.some((l) => l.machine);
  const span = 5 + (byOrder ? 1 : 0) + (hasParts ? 2 : 0) + (hasMachine ? 1 : 0);
  return (
    <Card title="Ledger" sub="the papers counted on it, then what no paper made (opening, a later stage done), then its extra work: an item's counted rows of a stage add up to its figure">
        <TableFrame sheet={ledgerSheet} className="max-h-[34rem] overflow-y-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-4 py-2 font-bold">Date<SheetButton col="date" name="Date" /></th>
                {byOrder && <th className="px-3 py-2 font-bold">MO<SheetButton col="mo" name="MO" /></th>}
                <th className="px-3 py-2 font-bold">Stage<SheetButton col="stage" name="Stage" /></th>
                {hasMachine && <th className="px-3 py-2 font-bold" title="The machine the paper names">Machine<SheetButton col="machine" name="Machine" /></th>}
                <th className="px-3 py-2 font-bold text-center">Item<SheetButton col="item" name="Item" /></th>
                {hasParts && <th className="px-3 py-2 font-bold text-center" title="The Parts # the paper wrote">Parts #<SheetButton col="partsNo" name="Parts #" /></th>}
                {hasParts && <th className="px-3 py-2 font-bold text-center" title="The pieces the paper wrote">Pieces<SheetButton col="pieces" name="Pieces" /></th>}
                <th className="px-3 py-2 font-bold text-center" title="Units it counted toward the order's figure">Qty<SheetButton col="qty" name="Qty" /></th><th className="px-3 py-2 font-bold pr-4">Source<SheetButton col="source" name="Source" /></th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 && (
                <tr><td colSpan={span} className="p-8 text-center text-muted"><div className="dt-note">No records yet.</div></td></tr>
              )}
              {ledgerSheet.rows.map((l, i) => (
                <tr key={l.id} className={`border-b border-border/30 last:border-0 hover:bg-brand-light/25 transition-colors ${ledgerRowClass(l.kind) || (i % 2 ? "bg-brand-light/[0.06]" : "")}`}>
                  <td className="px-4 py-1.5 whitespace-nowrap tabnum text-muted"><LedgerWhen kind={l.kind} dateISO={l.dateISO} /></td>
                  {byOrder && (
                    <td className="px-3 py-1.5 text-xs whitespace-nowrap ltr">
                      <Link href={traceHref({ mo: l.mo, line: "TR" })} className="text-brand-ink hover:underline">{l.mo}</Link>
                    </td>
                  )}
                  <td className="px-3 py-1.5">{deptLabel(l.dept)}</td>
                  {hasMachine && <td className="px-3 py-1.5 text-xs whitespace-nowrap">{l.machine || "—"}</td>}
                  <td className="px-3 py-1.5 text-center font-bold">{l.item}</td>
                  {hasParts && <td className="px-3 py-1.5 text-center tabnum">{l.partsNo || "—"}</td>}
                  {hasParts && <td className="px-3 py-1.5 text-center tabnum">{l.partsNo && l.pieces !== null ? formatQty(l.pieces) : "—"}</td>}
                  <td className="px-3 py-1.5 text-center"><LedgerQty kind={l.kind} qty={l.qty} /></td>
                  <td className="px-3 py-1.5 pr-4 text-xs text-muted">{l.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
    </Card>
  );
}

/** The plans it was planned in, a row an order and item. */
function PlanOrders({ t }: { t: TraceResult }) {
  // the plan rows name an MO; its SOI already sits on the order's card
  const soiOfMo = (mo: string) => t.members.find((m) => m.mo === mo)?.soi ?? null;
  const orderSheet = useSheet(t.orders, ORDER_COLS);
  return (
    <Card title="Plan orders" sub={t.orderPlans.length ? t.orderPlans.join(" · ") : undefined}>
        <TableFrame sheet={orderSheet} className="max-h-[34rem] overflow-y-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-4 py-2.5 font-bold">Plan<SheetButton col="plan" name="Plan" /></th><th className="px-3 py-2.5 font-bold">MO<SheetButton col="mo" name="MO" /></th>
                <th className="px-3 py-2.5 font-bold" title="Sales order item">SOI</th>
                <th className="px-3 py-2.5 font-bold">Description<SheetButton col="description" name="Description" /></th><th className="px-3 py-2.5 font-bold text-center">Item<SheetButton col="item" name="Item" /></th>
                <th className="px-3 py-2.5 font-bold text-center">Required<SheetButton col="required" name="Required" /></th><th className="px-3 py-2.5 font-bold text-center">Planner balance<SheetButton col="balance" name="Planner balance" /></th>
                <th className="px-3 py-2.5 font-bold text-center">Target<SheetButton col="target" name="Target" /></th><th className="px-3 py-2.5 font-bold pr-4">Remark<SheetButton col="remark" name="Remark" /></th>
              </tr>
            </thead>
            <tbody>
              {t.orders.length === 0 && (
                <tr><td colSpan={9} className="p-10 text-center text-muted"><div className="dt-note">
                  <FileText size={24} className="mx-auto mb-1" aria-hidden />Not in any imported plan.
                </div></td></tr>
              )}
              {orderSheet.rows.map((o, i) => (
                <tr key={o.id} className={`border-b border-border/30 last:border-0 hover:bg-brand-light/25 transition-colors ${i % 2 ? "bg-brand-light/[0.06]" : ""}`}>
                  <td className="px-4 py-2 font-bold text-xs whitespace-nowrap">{o.planLabel}</td>
                  <td className="px-3 py-2 text-xs">{o.mo}</td>
                  <td className="px-3 py-2"><Soi soi={soiOfMo(o.mo)} /></td>
                  <td className="px-3 py-2 text-xs text-muted max-w-56 truncate" title={o.description ?? ""}>{o.description}</td>
                  <td className="px-3 py-2 text-center font-bold">{o.item}</td>
                  <td className="px-3 py-2 text-center tabnum font-bold">{o.requiredQty}</td>
                  <td className="px-3 py-2 text-center tabnum text-muted">{o.plannerBalance ?? "—"}</td>
                  <td className="px-3 py-2 text-center tabnum text-muted">{o.targetQty}</td>
                  <td className="px-3 py-2 pr-4 text-xs text-muted">{o.remark || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
    </Card>
  );
}

/* ============================ building blocks ============================ */

function Card({ title, sub, actions, children }: { title: string; sub?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface border border-frame overflow-hidden">
      <div className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/40">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">{title}</h2>
        {sub && <span className="text-xs text-muted">{sub}</span>}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** What of this order reached the Close-out log: every row born from its
 *  closings (a transformer's deliveries — its painting / shot blast before
 *  24 Nov 2026 — an LV order's paintings), with the ERP's MO the clerk typed (the child
 *  MO), and whether it is closed. */
function OnCloseout({ rows }: { rows: TraceCloseoutRow[] }) {
  const sheet = useSheet(rows, CLOSEOUT_COLS);
  // a cancelled row holds nothing: it is neither closed nor still to close
  const live = rows.filter((r) => !isCancelledStatus(r.status));
  const total = live.reduce((n, r) => n + r.qty, 0);
  const closed = live.filter((r) => r.done).reduce((n, r) => n + r.qty, 0);
  const needMo = live.filter((r) => !r.closeoutMo.trim() && !r.done).length;
  // per component: closed of booked
  const byItem = new Map<string, { qty: number; closed: number }>();
  for (const r of live) {
    const k = r.item || r.product;
    const v = byItem.get(k) ?? { qty: 0, closed: 0 };
    v.qty += r.qty;
    if (r.done) v.closed += r.qty;
    byItem.set(k, v);
  }
  return (
    <section id="on-closeout" className="rounded-card bg-surface border border-frame overflow-hidden scroll-mt-28">
      <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div>
          <h2 className="text-sm font-extrabold uppercase tracking-wide">On Close-out</h2>
        </div>
        {rows.length > 0 && (
          <div className="ms-auto flex flex-wrap items-center gap-1.5">
            {[...byItem.entries()].map(([k, v]) => (
              <Chip key={k} tone={v.closed >= v.qty ? "ok" : "muted"}>{k} {v.closed}/{v.qty}</Chip>
            ))}
            <Chip tone={closed >= total ? "ok" : "warn"}>closed {closed}/{total}</Chip>
            {needMo > 0 && <Chip tone="bad">{needMo} need an MO</Chip>}
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted text-center">No closing row yet.</p>
      ) : (
        <TableFrame sheet={sheet}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                <th className="px-4 py-2">Date<SheetButton col="date" name="Date" /></th>
                <th className="px-4 py-2">Item<SheetButton col="item" name="Item" /></th>
                <th className="px-4 py-2">ERP MO<SheetButton col="closeoutMo" name="ERP MO" /></th>
                <th className="px-4 py-2">FG-CODE<SheetButton col="fgCode" name="FG-CODE" /></th>
                <th className="px-4 py-2 text-end">Qty<SheetButton col="qty" name="Qty" /></th>
                <th className="px-4 py-2">Status<SheetButton col="status" name="Status" /></th>
                <th className="px-4 py-2">Closed on<SheetButton col="closedOn" name="Closed on" /></th>
                <th className="px-4 py-2">By<SheetButton col="by" name="By" /></th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.id} className="border-t border-border/40 hover:bg-brand-light/20">
                  <td className="px-4 py-2 tabnum ltr whitespace-nowrap">{formatDate(r.dateISO)}</td>
                  <td className="px-4 py-2 whitespace-nowrap"><b>{r.item || "—"}</b> <span className="text-muted text-xs">{r.product}</span></td>
                  <td className="px-4 py-2 ltr font-bold whitespace-nowrap select-all">{r.closeoutMo || (r.done ? <span className="text-muted font-normal" title="Closed with no ERP MO typed">—</span> : <IconTag kind="needsMo" />)}</td>
                  <td className="px-4 py-2 ltr text-xs text-muted whitespace-nowrap">{r.fgCode || "—"}</td>
                  <td className="px-4 py-2 text-end tabnum font-bold">{r.qty}</td>
                  <td className="px-4 py-2"><Chip tone={r.done ? "ok" : r.status === "Blocked" ? "bad" : r.status === "Cancelled" ? "muted" : "warn"}>{r.status}</Chip></td>
                  <td className="px-4 py-2 tabnum ltr whitespace-nowrap">{formatDateTime(r.doneAtISO)}</td>
                  <td className="px-4 py-2 text-xs text-muted whitespace-nowrap">{r.by ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </section>
  );
}

function SideCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface border border-frame overflow-hidden">
      <div className="px-3 py-2 border-b border-border/40">
        <h3 className="text-label font-extrabold uppercase tracking-wide text-muted">{title}</h3>
      </div>
      {children}
    </section>
  );
}

/** A status in the domain's words (ok / warn / bad / info / muted) as the kit's badge. */
function Chip({ tone, children }: { tone: keyof typeof STATUS_TONE; children: React.ReactNode }) {
  return <Badge tone={STATUS_TONE[tone]}>{children}</Badge>;
}

function Prop({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="px-3 py-1.5 flex items-start justify-between gap-3 text-sm">
      <dt className="text-label font-bold uppercase tracking-wide text-muted pt-0.5 shrink-0">{k}</dt>
      <dd className="text-right min-w-0">{children}</dd>
    </div>
  );
}

/** Trace's progress: the brand green until done, then the done green. */
function TraceBar({ pct, className }: { pct: number; className?: string }) {
  return <Meter value={pct / 100} color={pct >= 100 ? "var(--ok-fg)" : "var(--brand)"} className={className} />;
}
