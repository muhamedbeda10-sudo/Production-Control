"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { History } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox } from "@/components/FilterControls";
import { TableEmpty, TableFrame, Th } from "@/components/DataTable";
import { EmptyState } from "@/components/primitives";
import { DateSlicer } from "@/components/DateSlicer";
import { IconTag } from "@/components/Badge";
import { OrderLink } from "@/components/ui";
import { HISTORY_TONE, HistoryLine, HistoryReason, RestoreButton } from "@/components/HistoryModal";
import { auditLine, type AuditRow } from "@/lib/domain/audit";
import { formatDateTime } from "@/lib/domain/format";
import { factoryDayISO } from "@/lib/domain/dates";
import { slicerMin, slicerPresets, type PresetKey } from "@/lib/domain/dateSlicer";

// The admins' Change history (/admin/history): the audit log, the newest
// first, a page at a time. The filters live in the address, so the server
// narrows the log itself — it is far too long to send whole. A deleted row
// still gone carries Restore.

export interface AuditTrailFilter {
  table: string;
  action: string;
  q: string;
  from: string;
  to: string;
}

const ACTIONS = [
  { value: "insert", label: "Added" },
  { value: "update", label: "Changed" },
  { value: "delete", label: "Deleted" },
];

const PRESETS: readonly PresetKey[] = ["today", "last7", "thisMonth", "last30", "last90"];

export function AuditTrail({ rows, more, since, today, filter, paged, tables }: {
  rows: AuditRow[];
  /** The factory day today: the period strip ends here. */
  today: string;
  more: boolean;
  /** When the log began. */
  since: string | null;
  filter: AuditTrailFilter;
  /** An older page is on screen. */
  paged: boolean;
  tables: { value: string; label: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  // the box answers at once; the address (and the server's read) follows
  const [q, setQ] = useState(filter.q);
  // the period strip reaches back to the log's first day, the quick picks and the day picked
  const stripMin = slicerMin(PRESETS, today, since ? factoryDayISO(new Date(since)) : null, filter.from);
  const presets = slicerPresets(PRESETS, today, stripMin);

  const href = (next: Partial<AuditTrailFilter> & { before?: number }) => {
    const all = { ...filter, ...next };
    const params = new URLSearchParams();
    for (const k of ["table", "action", "q", "from", "to"] as const) if (all[k]) params.set(k, all[k]);
    if (next.before) params.set("before", String(next.before));
    const text = params.toString();
    return text ? `${pathname}?${text}` : pathname;
  };
  const go = (next: Partial<AuditTrailFilter>) => start(() => router.replace(href(next), { scroll: false }));
  const hasActive = !!(filter.table || filter.action || filter.q || filter.from || filter.to);
  const lines = rows.map(auditLine);
  const last = rows.at(-1)?.id;

  return (
    <div className="space-y-3" aria-busy={pending}>
      <FilterBar
        count={lines.length}
        total={lines.length}
        showCount={false}
        hasActive={hasActive}
        onReset={() => { setQ(""); go({ table: "", action: "", q: "", from: "", to: "" }); }}
        head={<SearchBox value={q} onChange={(v) => { setQ(v); go({ q: v.trim() }); }} placeholder="Search an MO, an email or a person…" wide settle />}
      >
        <FilterSelect label="Record" value={filter.table} onChange={(v) => go({ table: v })} options={tables} />
        <FilterSelect label="Change" value={filter.action} onChange={(v) => go({ action: v })} options={ACTIONS} />
        <DateSlicer
          inline mode="range" label="Changed" allLabel="All dates" from={filter.from || null} to={filter.to || null}
          min={stripMin} max={today} presets={presets}
          onChange={(from, to) => go({ from: from ?? "", to: to ?? "" })}
        />
      </FilterBar>

      {lines.length === 0 ? (
        hasActive || paged
          ? <TableEmpty filtered title="No change matches" hint="Widen the dates or clear a filter." />
          : <EmptyState icon={History} title="No change recorded yet" hint="Every change to an order, a record, the Closing page, an account or the settings is listed here from now on." />
      ) : (
        <TableFrame card>
          <table className="table-cards erp-table grid-lines w-full border-collapse">
            <thead className="sticky top-0 z-10">
              <tr>
                <Th label="When" />
                <Th label="Who" />
                <Th label="Record" />
                <Th label="About" full="What the row is about: an order's MO, an account's email — an order's opens it on the Plan Tracker" />
                <Th label="What changed" className="w-full" />
                <Th label={<span className="sr-only">Put back</span>} full="Put a deleted row back" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const Icon = HISTORY_TONE[l.tone].icon;
                return (
                  <tr key={l.id} className="align-top">
                    <td className="px-2 py-1.5 whitespace-nowrap tabnum" data-label="When">{formatDateTime(l.atISO)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap" data-label="Who">
                      <span className="inline-flex items-center gap-1.5">{l.who}{l.byAssistant && <IconTag kind="auto" label="By the assistant" />}</span>
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap" data-label="Record"><span className="inline-flex items-center gap-1.5">{l.kind}<HistoryLine line={l.line} /></span></td>
                    {/* an order's, a code's or a sales order's row opens it on the Plan Tracker */}
                    <td className="px-2 py-1.5 ltr" data-label="About">{l.order ? <>{l.subject && l.subject !== (l.order.mo ?? l.order.bom ?? l.order.soi) && <>{l.subject} · </>}<OrderLink {...l.order} /></> : l.subject || "—"}</td>
                    <td className="hist-cell px-2 py-1.5" data-label="What changed">
                      <div className="hist-item">
                        <span className={`hist-mark ${HISTORY_TONE[l.tone].cls}`} aria-hidden><Icon size={13} /></span>
                        <div className="min-w-0">
                          <p className="hist-what">{l.what}</p>
                          <HistoryReason reason={l.reason} />
                          {l.changes.length > 0 && (
                            <dl className="hist-changes">
                              {l.changes.map((c) => (
                                <div key={c.label} className="hist-change">
                                  <dt>{c.label}</dt>
                                  <dd>{c.from && <><span className="hist-from">{c.from}</span><span aria-hidden> → </span><span className="sr-only"> changed to </span></>}<span className="hist-to">{c.to}</span></dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap" data-label="">
                      {l.restorable && <RestoreButton line={l} onDone={() => router.refresh()} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        {paged && <Link href={href({})} className="btn btn-sm btn-secondary">Back to the newest</Link>}
        {more && last !== undefined && <Link href={href({ before: last })} className="btn btn-sm btn-secondary">Older changes</Link>}
        {since && <span>The history is kept since {formatDateTime(since)}.</span>}
      </div>
    </div>
  );
}
