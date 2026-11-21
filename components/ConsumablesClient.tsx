"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDateTime, formatQty } from "@/lib/domain/format";
import { MomentText } from "@/components/DateText";
import { ITEM_STATUSES, ITEM_STATUS_LABEL, buildDepartmentRows, buildItemRows, itemsSummary, trendChange, type DepartmentRow, type ItemRow, type ItemStatus } from "@/lib/domain/consumablesItems";
import { Sparkline } from "@/components/charts/kit";
import { NEAR_RATIO, monthLong } from "@/lib/domain/consumableMonthly";
import type { ConsumableIssueView, ConsumablesPageData } from "@/lib/server/consumables";
import type { CatalogueItemDTO, LimitStandingView } from "@/lib/server/consumableLimits";
import { NOT_LINKED } from "@/lib/domain/consumables";
import { ItemLimitsDialog } from "@/components/ConsumableLimits";
import { Modal } from "@/components/Modal";
import { TableEmpty, TableFrame, Th, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { SearchBox, LiftedBar } from "@/components/FilterControls";
import { Meter } from "@/components/Meter";
import { AlertTriangle, Building2, Check, CircleCheck, CircleOff, Infinity as NoLimit, List, OctagonAlert, Package, Pencil, Gauge, PackageSearch } from "lucide-react";
import { TableExport } from "@/components/TableExport";
import { IconTag } from "@/components/Badge";

// The CONSUMABLES tab: the store's items — a row each, what went out of it in
// the period, and where its limits stand (the window holding the period's
// last day): a bar of the consumption and whether it is over. The cards over
// it sum it up. A row opens what was handed out of the item in the period —
// the hand-outs kept on the log, never typed or corrected here. The pencil on
// a row opens the item's limits, to read and set (consumables.edit).


const workerLabel = (w: { empId: string; name: string }) => `${w.empId} — ${w.name}`;

const STATUS_PILL: Record<ItemStatus, string> = { over: "pill-bad", near: "pill-warn", ok: "pill-ok", idle: "pill-muted", none: "pill-muted" };
const STATUS_TONE: Record<ItemStatus, string> = { over: "var(--bad-fg)", near: "var(--warn-fg)", ok: "var(--ok-fg)", idle: "var(--border-strong)", none: "var(--border-strong)" };

/** Who collected it, as a hand-out shows it. */
function CollectedBy({ e }: { e: ConsumableIssueView }) {
  return e.worker ? (
    <span className="sm:whitespace-nowrap">
      <code className="ltr tabnum text-xs px-1 py-0.5 rounded bg-surface-2 border mr-1">{e.worker.empId}</code>
      {e.worker.name}
    </span>
  ) : e.group && e.group.workers.length > 0 ? (
    <span className="text-xs max-w-xs inline-block" title={e.group.workers.map(workerLabel).join(" · ")}>{e.group.label}</span>
  ) : e.delivery?.recipient ? (
    <span className="text-xs">{e.delivery.recipient}</span>
  ) : (
    <span className="text-xs text-muted" title={e.delivery ? "The delivery named no recipient" : "Recorded to the department before the name was asked for"}>
      <span aria-hidden>—</span><span className="sr-only">{e.delivery ? "No recipient named" : "No name recorded"}</span>
    </span>
  );
}

const LOG_COLS: SheetCols<ConsumableIssueView> = {
  when: { get: (e) => e.issuedAtISO, text: (v) => (typeof v === "string" ? formatDateTime(v) : "") },
  item: (e) => e.item,
  qty: (e) => e.qty,
  department: (e) => e.departmentLabel,
  collectedBy: (e) => (e.worker ? e.worker.name : e.group && e.group.workers.length > 0 ? e.group.label : e.delivery?.recipient || null),
  recordedBy: (e) => (e.delivery ? `${e.delivery.ref} · ${e.recordedBy}` : e.recordedBy),
};

/**
 * What went out — of one item, or the hand-outs a dashboard row opened — in
 * a popup: when, how much, to which department and who, and the delivery it
 * was read from.
 */
function HandoutsDialog({ title, sub, entries, showItem, onClose }: {
  title: string;
  sub: string;
  entries: ConsumableIssueView[];
  /** The rows are of several items: an Item column. */
  showItem: boolean;
  onClose: () => void;
}) {
  const sheet = useSheet(entries, LOG_COLS);
  const hasNotes = entries.some((e) => e.notes);
  return (
    <Modal icon={PackageSearch} tone="material" title={title} sub={sub} onClose={onClose} width="max-w-6xl" focusField={false}>
      {entries.length === 0 ? (
        <TableEmpty title="Nothing went out of it in the period" hint="Pick a longer period at the top to see more." />
      ) : (
        <TableFrame sheet={sheet}>
          <table className="table-cards w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                <Th label="Date & time" col="when" />
                {showItem && <Th label="Item" col="item" />}
                <Th label="Qty" col="qty" num />
                <Th label="Department" col="department" />
                <Th label="Collected by" col="collectedBy" />
                {hasNotes && <Th label="Notes" />}
                <Th label="Recorded by" col="recordedBy" full="Delivery · recorded by" />
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((e) => {
                return (
                  <tr key={e.id} className="border-t">
                    <td className="p-2 ltr tabnum whitespace-nowrap"><MomentText at={e.issuedAtISO} exportAs={e.issuedAtLabel} /></td>
                    {showItem && <td className="p-2 font-semibold">{e.item}</td>}
                    <td className="p-2 text-right ltr tabnum font-extrabold whitespace-nowrap">
                      {e.qty}{e.uom && <span className="text-[11px] text-muted font-semibold ms-0.5">{e.uom}</span>}
                      {e.overLimit && <IconTag kind="over" className="ms-1.5" title={`Over the limit — ${e.overLimit.note ?? ""}${e.overLimit.reason ? ` · Reason: ${e.overLimit.reason}` : ""}`} />}
                    </td>
                    <td className="p-2">
                      {e.department === NOT_LINKED ? <IconTag kind="notLinked" title="Not linked — the delivery named someone the workers list does not hold" /> : e.departmentLabel}
                    </td>
                    <td className="p-2"><CollectedBy e={e} /></td>
                    {hasNotes && <td className="p-2 text-muted">{e.notes ?? ""}</td>}
                    <td className="p-2 text-xs text-muted whitespace-nowrap">
                      {e.delivery && <span className="block ltr font-semibold">{e.delivery.ref}</span>}
                      {e.recordedBy}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}
    </Modal>
  );
}

/** Where the item's fullest limit stands: the figures, the share and a bar —
 *  for a limit every department has its own of, the fullest department's. */
function Consumption({ r }: { r: ItemRow }) {
  if (!r.worst) return <span className="text-xs text-muted">{r.itemId === null ? "Not in the catalogue" : "No limit set"}</span>;
  const pct = Math.round(r.worst.ratio * 100);
  const more = [r.worst.scope, r.limits > 1 ? `fullest of ${r.limits} limits` : null].filter(Boolean).join(" · ");
  return (
    <div className="w-full min-w-0 sm:min-w-[10rem] max-w-[18rem]">
      <div className="flex items-baseline gap-2 text-xs">
        <span className="tabnum font-bold text-foreground">{formatQty(r.worst.used)}<span className="text-muted font-semibold"> / {formatQty(r.worst.limit)}</span></span>
        <span className="text-muted truncate min-w-0 flex-1" title={more || undefined}>{more}</span>
        <b className={`tabnum ${STATUS_TEXT[r.status]}`}>{pct}%</b>
      </div>
      <Meter value={r.worst.ratio} color={STATUS_TONE[r.status]} mark={r.worst.ratio > 1 ? 1 / r.worst.ratio : null} size="sm" label={`${r.name} — consumption`} valueText={`${pct}% of the limit`} className="mt-1" />
    </div>
  );
}

/**
 * One card over the table: a count, a line under it, and its tone on the
 * left edge. A click shows the rows it counts; the one picked is ringed.
 */
function Card({ label, value, sub, tone, on, onClick, title }: {
  label: string; value: number; sub: React.ReactNode; tone: "bad" | "warn" | "ok" | "muted" | "info"; on: boolean; onClick: () => void; title?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} aria-pressed={on} title={title}
      className={`kpi text-start flex flex-col gap-1 border-s-4 ${CARD_EDGE[tone]} hover:bg-surface-2 transition-colors ${on ? "ring-2 ring-[var(--brand)]" : ""}`}
    >
      <span className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</span>
      <span className={`kpi-value ${value > 0 ? CARD_TEXT[tone] : "text-muted"}`}>{formatQty(value)}</span>
      <span className="text-xs text-muted truncate">{sub}</span>
    </button>
  );
}
const CARD_EDGE = { bad: "border-s-[var(--bad-fg)]", warn: "border-s-[var(--warn-fg)]", ok: "border-s-[var(--ok-fg)]", muted: "border-s-[var(--border-strong)]", info: "border-s-[var(--info-fg)]" } as const;
const CARD_TEXT = { bad: "text-bad-fg", warn: "text-warn-fg", ok: "text-ok-fg", muted: "text-foreground", info: "text-foreground" } as const;
const STATUS_TEXT: Record<ItemStatus, string> = { over: "text-bad-fg", near: "text-warn-fg", ok: "text-ok-fg", idle: "text-muted", none: "text-muted" };

/** "Nov 2026" — how a month's own window is labelled. */
const monthShortLabel = (m: string) => { const l = monthLong(m); return `${l.slice(0, 3)} ${m.slice(0, 4)}`; };

/** The month the tab shows — ◀ the month ▶, first in the items' bar. */
function MonthPicker({ month, months }: { month: string; months: string[] }) {
  const router = useRouter();
  const idx = months.indexOf(month);
  const older = idx >= 0 && idx < months.length - 1 ? months[idx + 1] : null;
  const newer = idx > 0 ? months[idx - 1] : null;
  const hrefOf = (m: string) => `/consumables?month=${m}`;
  return (
    <span className="inline-flex items-center gap-1 flex-nowrap">
      {older ? <Link href={hrefOf(older)} className="btn btn-secondary btn-sm" aria-label={`Previous month — ${monthLong(older)}`}>◀</Link> : <span className="btn btn-secondary btn-sm opacity-40" aria-hidden>◀</span>}
      <select value={month} onChange={(e) => router.push(hrefOf(e.target.value))} aria-label="Month" className="ctl font-bold">
        {months.map((m) => <option key={m} value={m}>{m === months[0] ? `${monthLong(m)} (this month)` : monthLong(m)}</option>)}
      </select>
      {newer ? <Link href={hrefOf(newer)} className="btn btn-secondary btn-sm" aria-label={`Next month — ${monthLong(newer)}`}>▶</Link> : <span className="btn btn-secondary btn-sm opacity-40" aria-hidden>▶</span>}
    </span>
  );
}

/** What went out of an item month by month, and the month against the three before it. */
function Trend({ values, months, share }: { values: number[] | undefined; months: string[]; share: number }) {
  if (!values || values.every((v) => v === 0)) return <span className="text-xs text-muted">—</span>;
  const change = trendChange(values, share);
  const tip = months.map((m, i) => `${monthShortLabel(m)}: ${formatQty(values[i])}`).join(" · ");
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={tip}>
      <Sparkline values={values} width={64} height={22} />
      {change === null ? <span className="text-[11px] text-muted">new</span>
        : <span className={`text-[11px] font-bold tabnum ${change > 0.2 ? "text-bad-fg" : change < -0.2 ? "text-ok-fg" : "text-muted"}`}>{change > 0 ? "▲" : change < 0 ? "▼" : ""}{Math.abs(Math.round(change * 100))}%</span>}
      <span className="sr-only">{tip}</span>
    </span>
  );
}

/** The month by department: what went to each, and the limits each department has its own of. */
function DepartmentsTable({ rows, all, periodLabel, onOpen, onClear }: { rows: DepartmentRow[]; all: number; periodLabel: string; onOpen: (d: DepartmentRow) => void; onClear: () => void }) {
  return (
    <section className="bg-surface border rounded-xl overflow-hidden">
      {all === 0 ? <TableEmpty title={`Nothing handed out ${periodLabel}`} /> : rows.length === 0 ? (
        <TableEmpty title="No department matches" action={<button type="button" className="btn btn-sm btn-secondary" onClick={onClear}>Show every department</button>} filtered />
      ) : (
        <TableFrame className="min-h-[16rem]">
          <table className="table-cards w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                <Th label="Department" hint="Click a row for what went to it" />
                <Th label="Hand-outs" num />
                <Th label="Items" num />
                <Th label="Its own limits" hint="The limits each department has its own of (each department, per worker) that cover it — a shared limit is read on the items" />
                <Th label="Fullest" hint="Its fullest limit: the item, and how much of it is used" />
                <Th label="Status" />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.department} className="border-t cursor-pointer hover:bg-surface-2" onClick={() => onOpen(d)}>
                  <td className="px-3 py-2">
                    <button type="button" className="text-start font-semibold hover:underline decoration-dotted underline-offset-2" onClick={(ev) => { ev.stopPropagation(); onOpen(d); }}>{d.label}</button>
                  </td>
                  <td className="px-3 py-2 text-right tabnum font-bold">{d.handOuts}</td>
                  <td className="px-3 py-2 text-right tabnum">{d.items}</td>
                  <td className="px-3 py-2 text-xs">{d.limits ? <>{d.limits} limit{d.limits === 1 ? "" : "s"}{d.over > 0 && <b className="text-bad-fg"> · {d.over} over</b>}</> : <span className="text-muted">none of its own</span>}</td>
                  <td className="px-3 py-2">
                    {d.worst ? (
                      <div className="w-full min-w-0 sm:min-w-[10rem] max-w-[18rem]">
                        <div className="flex items-baseline gap-2 text-xs">
                          <span className="truncate min-w-0 flex-1 font-semibold" title={d.worst.item}>{d.worst.item}</span>
                          <span className="tabnum">{formatQty(d.worst.used)}<span className="text-muted"> / {formatQty(d.worst.limit)}</span></span>
                          <b className={`tabnum ${STATUS_TEXT[d.status]}`}>{Math.round(d.worst.ratio * 100)}%</b>
                        </div>
                        <Meter value={d.worst.ratio} color={STATUS_TONE[d.status]} mark={d.worst.ratio > 1 ? 1 / d.worst.ratio : null} size="sm" label={`${d.label} — ${d.worst.item}`} valueText={`${Math.round(d.worst.ratio * 100)}% of the limit`} className="mt-1" />
                      </div>
                    ) : <span className="text-xs text-muted">—</span>}
                  </td>
                  <td className="px-3 py-2"><span className={`pill ${STATUS_PILL[d.status]}`}>{d.status === "over" && <AlertTriangle size={11} aria-hidden />}{d.status === "none" ? "No own limit" : ITEM_STATUS_LABEL[d.status]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </section>
  );
}

const ROW_COLS: SheetCols<ItemRow> = {
  item: (r) => r.name,
  out: (r) => r.qty,
  limit: (r) => r.worst?.limit ?? null,
  use: (r) => (r.worst ? r.worst.ratio : null),
  status: { get: (r) => r.status, text: (v) => ITEM_STATUS_LABEL[v as ItemStatus] ?? "" },
};

type Filter = "all" | ItemStatus;

export function ConsumablesClient({
  data,
  catalogue,
  standings,
  canEdit,
  periodLabel,
  month,
  months,
  trend,
  trendMonths,
  trendShare,
  views,
  onlyIds = null,
}: {
  data: ConsumablesPageData;
  /** The catalogue, and where each limit stands in the window holding the period's last day. */
  catalogue: CatalogueItemDTO[];
  standings: Record<number, LimitStandingView>;
  /** consumables.edit — keeps the items' limits. */
  canEdit: boolean;
  periodLabel: string;
  /** The month shown (YYYY-MM), and the months that can be picked, newest first. */
  month: string;
  months: string[];
  /** What went out of each item (by row key) in trendMonths — the month and the three before. */
  trend: Record<string, number[]>;
  trendMonths: string[];
  /** How much of the month shown has run — a running month's trend is read at its pace. */
  trendShare: number;
  /** The tab's view switch — at the end of the items' bar. */
  views: React.ReactNode;
  /** ?ids= — the hand-outs a dashboard row opens, shown in their popup at once. */
  onlyIds?: number[] | null;
}) {
  const [q, setQ] = useState("");
  const [by, setBy] = useState<"items" | "departments">("items");
  const [openDept, setOpenDept] = useState<DepartmentRow | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<ItemRow | null>(null);
  const [limitsOf, setLimitsOf] = useState<ItemRow | null>(null);
  // a dashboard row's hand-outs open in their popup at once
  const [fromDashboard, setFromDashboard] = useState(() => !!onlyIds && onlyIds.length > 0);

  const rows = useMemo(() => buildItemRows(data.entries, catalogue, standings), [data.entries, catalogue, standings]);
  const sum = useMemo(() => itemsSummary(rows), [rows]);
  const counts = useMemo(() => Object.fromEntries(ITEM_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<ItemStatus, number>, [rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (filter === "all" || r.status === filter) && (!needle || [r.name, r.code ?? ""].some((v) => v.toLowerCase().includes(needle))));
  }, [rows, q, filter]);
  const rowCols = useMemo<SheetCols<ItemRow>>(() => ({ ...ROW_COLS, trend: (r) => trendChange(trend[r.key] ?? [], trendShare) }), [trend, trendShare]);
  const sheet = useSheet(shown, rowCols);
  const deptRows = useMemo(() => buildDepartmentRows(data.entries, catalogue, standings), [data.entries, catalogue, standings]);
  const deptShown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? deptRows.filter((d) => d.label.toLowerCase().includes(needle)) : deptRows;
  }, [deptRows, q]);
  const byId = useMemo(() => new Map(data.entries.map((e) => [e.id, e])), [data.entries]);
  const entriesOf = (ids: readonly number[]) => ids.map((id) => byId.get(id)).filter((e): e is ConsumableIssueView => !!e);
  // a card shows its rows; a second click shows them all again
  const pick = (f: Filter) => () => setFilter((cur) => (cur === f ? "all" : f));
  const names = (list: string[]) => (list.length ? `${list.slice(0, 2).join(", ")}${list.length > 2 ? ` +${list.length - 2}` : ""}` : null);

  const FILTERS: { key: Filter; label: string; n: number; icon: typeof List }[] = [
    { key: "all", label: "All", n: rows.length, icon: List },
    { key: "over", label: "Over the limit", n: counts.over, icon: OctagonAlert },
    { key: "near", label: "Close to the limit", n: counts.near, icon: AlertTriangle },
    { key: "ok", label: "Within the limit", n: counts.ok, icon: CircleCheck },
    { key: "none", label: "No limit", n: counts.none, icon: NoLimit },
    { key: "idle", label: "Not used", n: counts.idle, icon: CircleOff },
  ];

  return (
    <div className="space-y-3">

      <LiftedBar className="toolbar toolbar-row no-print !mb-0">
        <MonthPicker month={month} months={months} />
        <nav className="seg" aria-label="Rows">
          <button type="button" className={`seg-icon ${by === "items" ? "on" : ""}`} aria-pressed={by === "items"} onClick={() => setBy("items")} title="Items" aria-label="Items"><Package size={16} aria-hidden /></button>
          <button type="button" className={`seg-icon ${by === "departments" ? "on" : ""}`} aria-pressed={by === "departments"} onClick={() => setBy("departments")} title="Departments" aria-label="Departments"><Building2 size={16} aria-hidden /></button>
        </nav>
        <SearchBox value={q} onChange={setQ} placeholder={by === "items" ? "Search item or code…" : "Search department…"} wide />
        {by === "items" && <nav className="seg" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" className={`seg-icon ${filter === f.key ? "on" : ""}`} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key} title={f.label} aria-label={`${f.label} (${f.n})`}>
              <f.icon size={14} aria-hidden /><span className="tabnum">{f.n}</span>
            </button>
          ))}
        </nav>}
        {by === "items"
          ? <span className="ms-auto text-sm text-muted"><b className="text-foreground tabnum">{shown.length}</b> of <span className="tabnum">{rows.length}</span> items</span>
          : <span className="ms-auto text-sm text-muted"><b className="text-foreground tabnum">{deptShown.length}</b> departments</span>}
        {views}
        <TableExport />
      </LiftedBar>

      {by === "items" && <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        <Card label="Items handed out" value={sum.handedOut} sub={`${formatQty(sum.handOuts)} hand-out${sum.handOuts === 1 ? "" : "s"} ${periodLabel}`} tone="info" on={filter === "all"} onClick={() => setFilter("all")} title="Every item" />
        <Card label="Over a limit" value={sum.over} sub={names(sum.overNames) ?? <><Check size={12} className="inline -mt-0.5 me-1" aria-hidden />every limit holds</>} tone="bad" on={filter === "over"} onClick={pick("over")} title={sum.overNames.join(" · ") || undefined} />
        <Card label={`Close · ${Math.round(NEAR_RATIO * 100)}%+`} value={sum.near} sub={names(sum.nearNames) ?? "none near a limit"} tone="warn" on={filter === "near"} onClick={pick("near")} title={sum.nearNames.join(" · ") || undefined} />
        <Card label="Within the limit" value={sum.within} sub="used, under the number" tone="ok" on={filter === "ok"} onClick={pick("ok")} />
        <Card label="No limit" value={sum.noLimit} sub="handed out, nothing counts it" tone="muted" on={filter === "none"} onClick={pick("none")} title="Not in the catalogue, or in it with no limit — the pencil on its row sets one" />
      </div>}

      {by === "departments" ? (
        <DepartmentsTable rows={deptShown} all={deptRows.length} periodLabel={periodLabel} onOpen={setOpenDept} onClear={() => setQ("")} />
      ) : (
      <section className="bg-surface border rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <TableEmpty title={`Nothing handed out ${periodLabel}`} hint="Pick another month at the top to see more." />
        ) : shown.length === 0 ? (
          <TableEmpty
            title="No item matches"
            action={<button type="button" className="btn btn-sm btn-secondary" onClick={() => { setQ(""); setFilter("all"); }}>Show every item</button>}
            filtered
          />
        ) : (
          <TableFrame className="min-h-[16rem]" sheet={sheet}>
            <table className="table-cards w-full text-sm border-collapse">
              <thead>
                <tr className="text-left">
                  <Th label="Item" col="item" hint="Click a row for what went out of it" />
                  <Th label="Out" col="out" num full={`Handed out in ${monthLong(month)}`} />
                  <Th label="Limit" col="limit" hint="The limit that reads fullest — every limit opens from the pencil" />
                  <Th label="Consumption" col="use" hint="Used of the limit in its window: the month, or the months of a longer limit so far. A limit each department has its own of reads its fullest department." />
                  <Th label="Trend" col="trend" hint={`What went out month by month: ${trendMonths.map(monthShortLabel).join(", ")} — and the month against the three before`} />
                  <Th label="Status" col="status" />
                  <Th label="" className="no-print w-10" />
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => (
                  <tr key={r.key} className="border-t cursor-pointer hover:bg-surface-2" onClick={() => setOpen(r)}>
                    <td className="px-3 py-2">
                      <button type="button" className="text-start font-semibold hover:underline decoration-dotted underline-offset-2" onClick={(ev) => { ev.stopPropagation(); setOpen(r); }}>
                        {r.name}
                      </button>
                      <div className="text-xs text-muted ltr">{r.code ?? (r.itemId === null ? "not in the catalogue" : "no code")}</div>
                    </td>
                    <td className="px-3 py-2 text-right ltr tabnum whitespace-nowrap">
                      {r.handOuts > 0 ? (
                        <>
                          <b>{formatQty(r.qty)}</b>{r.uom && <span className="text-[11px] text-muted font-semibold ms-0.5">{r.uom}</span>}
                          <div className="text-[11px] text-muted">{r.handOuts}×{r.departments > 1 ? ` · ${r.departments} depts` : ""}</div>
                        </>
                      ) : <span className="text-muted">—</span>}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {r.worst ? (
                        <>
                          <div className="font-semibold text-foreground">{r.worst.text}</div>
                          <div className="text-muted" title={r.worst.coversTitle ?? undefined}>{r.worst.covers}</div>
                        </>
                      ) : <span className="text-muted">—</span>}
                    </td>
                    <td className="px-3 py-2">
                      <Consumption r={r} />
                      {r.worst && r.worst.windowLabel && r.worst.windowLabel !== monthShortLabel(month) && <div className="text-[11px] text-muted mt-0.5">{r.worst.windowLabel} so far</div>}
                    </td>
                    <td className="px-3 py-2"><Trend values={trend[r.key]} months={trendMonths} share={trendShare} /></td>
                    <td className="px-3 py-2"><span className={`pill ${STATUS_PILL[r.status]}`}>{r.status === "over" && <AlertTriangle size={11} aria-hidden />}{ITEM_STATUS_LABEL[r.status]}</span></td>
                    <td className="px-2 py-2 text-center no-print">
                      <button
                        type="button" className="btn btn-sm btn-ghost" onClick={(ev) => { ev.stopPropagation(); setLimitsOf(r); }}
                        aria-label={`The limits of ${r.name}`} title={canEdit ? "Its limits — read and set" : "Its limits"}
                      >
                        <Pencil size={14} aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>
      )}

      {openDept && (
        <HandoutsDialog
          title={openDept.label} sub={`${openDept.handOuts} hand-out${openDept.handOuts === 1 ? "" : "s"} ${periodLabel} · ${openDept.items} item${openDept.items === 1 ? "" : "s"}`}
          entries={entriesOf(openDept.entryIds)} showItem onClose={() => setOpenDept(null)}
        />
      )}
      {open && (
        <HandoutsDialog
          title={open.name} sub={`${open.handOuts} hand-out${open.handOuts === 1 ? "" : "s"} ${periodLabel}${open.handOuts ? ` · ${formatQty(open.qty)}${open.uom ? ` ${open.uom}` : ""}` : ""}`}
          entries={entriesOf(open.entryIds)} showItem={false} onClose={() => setOpen(null)}
        />
      )}
      {fromDashboard && onlyIds && (
        <HandoutsDialog
          title="Hand-outs from the dashboard" sub={`${onlyIds.length} hand-out${onlyIds.length === 1 ? "" : "s"} ${periodLabel}`}
          entries={entriesOf(onlyIds)} showItem onClose={() => setFromDashboard(false)}
        />
      )}
      {limitsOf && (limitsOf.itemId !== null && !catalogue.some((c) => c.id === limitsOf.itemId) ? (
        <Modal icon={Gauge} tone="material" title={limitsOf.name} onClose={() => setLimitsOf(null)}>
          <p className="text-sm text-muted">This item changed in the catalogue since the page was loaded — refresh the page to see its limits.</p>
        </Modal>
      ) : (
        <ItemLimitsDialog
          item={limitsOf.itemId !== null ? catalogue.find((c) => c.id === limitsOf.itemId) ?? null : null}
          name={limitsOf.name} standings={standings} departments={data.departments} canEdit={canEdit} onClose={() => setLimitsOf(null)}
        />
      ))}
    </div>
  );
}
