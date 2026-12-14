"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { CalendarClock, PenLine } from "lucide-react";
import { FilterSelect, ResetFilters, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { matchesOrder } from "@/lib/tracking/dashboardInsights";
import { Button, DateInput, Field, FormError, IconButton, Input, Note, Select } from "@/components/primitives";
import { TableEmpty, TableFrame } from "@/components/DataTable";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { OrderLink, Soi, pctClass } from "@/components/ui";
import { saveDelayNoteAction } from "@/app/dashboard/management/actions";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { formatDate, formatPercent, formatQty } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { MGMT_STATUSES, isStatus, topExceptions, type MgmtLine, type MgmtReport, type MgmtRow, type MgmtStatus } from "@/lib/tracking/managementRows";

const STATUS_TONE: Record<MgmtStatus, BadgeTone> = { Delayed: "danger", "In Progress": "info", Completed: "success" };
const STATUS_WORD: Record<MgmtStatus, string> = { Delayed: "Delayed", "In Progress": "In progress", Completed: "Completed" };
/** The line's name as text, in an ink of its colour that reads in both themes (the Dashboard's). */
const lineInk = (l: ProductLine) => `var(--line-${l.toLowerCase()}-ink)`;
const fig = formatQty;
/** A figure that opens the rows behind it. */
const Go = ({ href, children }: { href: string; children: React.ReactNode }) => <Link prefetch={false} href={href} className="hover:underline">{children}</Link>;

function useOrderFilters() {
  const [lineRaw, setLine] = useSavedFilter("mgmt.line");
  const [statusRaw, setStatus] = useSavedFilter("mgmt.status");
  const [reason, setReason] = useSavedFilter("mgmt.reason");
  const [q, setQ] = useSavedFilter("mgmt.q");
  const line: ProductLine | "" = lineParam(lineRaw) ?? "";
  const status = isStatus(statusRaw) || statusRaw === "recovery" ? statusRaw : "";
  const reset = () => { setLine(""); setStatus(""); setReason(""); setQ(""); };
  return { line, setLine, status, setStatus, reason, setReason, q, setQ, reset } as const;
}

export function DelayChart({ groups, missing, scope }: {
  groups: [string, number][]; missing: number; scope: string;
}) {
  const { reset, setStatus, setReason } = useOrderFilters();
  const show = (status: string, reason = "") => {
    reset();
    setStatus(status);
    setReason(reason);
    document.getElementById("orders")?.scrollIntoView({ block: "start" });
  };
  const count = groups.reduce((n, [, size]) => n + size, 0);
  return (
    <section className="dash-plan" aria-label="Delay reasons">
      <div className="flex justify-between items-baseline gap-2">
        <h2 className="font-bold text-sm">Delay reasons</h2>
        <button className="text-xs font-semibold text-brand-ink hover:underline" disabled={!count}
          onClick={() => show("Delayed")}>{fig(count)} delayed MOs</button>
      </div>
      {count ? <div className="grid gap-2 max-h-44 overflow-auto">
        {groups.map(([reason, n]) => (
          <button className="reason-bar text-xs text-start" type="button" key={reason} onClick={() => show("Delayed", reason)}>
            <span className="flex justify-between gap-2"><span className="truncate">{reason}</span><b>{fig(n)}</b></span>
            <span className="target-track block"><span style={{ width: (n / count * 100) + "%", background: "var(--viz-2)" }} /></span>
          </button>
        ))}
      </div> : <p className="text-sm text-muted">No delayed orders in this plan.</p>}
      <div className="mt-auto space-y-1 text-xs text-muted">
        {missing > 0 && <button className="text-bad-fg font-semibold hover:underline" onClick={() => show("recovery")}>
          {fig(missing)} missing a reason or recovery plan →
        </button>}
        <p>{scope} · full day</p>
      </div>
    </section>
  );
}

export function ManagementReportView({ report, day, canEdit }: {
  report: MgmtReport;
  day: string;
  canEdit: boolean;
}) {
  const { line, setLine, status, setStatus, reason, setReason, q, setQ, reset } = useOrderFilters();
  const [editing, setEditing] = useState<MgmtRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const total = report.lines.reduce((n, l) => n + l.rows.length, 0);
  const shown = report.lines.filter((l) => !line || l.summary.line === line)
    .map((l) => ({ ...l, rows: l.rows.filter((r) => matchesOrder(r, status, reason, q)) }));
  const count = shown.reduce((n, l) => n + l.rows.length, 0);
  const filtered = !!(line || status || reason || q);
  return (
    <>
      <div className="flex items-center flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="MO, SOI, product or FG…" />
        <LinePicker mode="filter" label="Line" value={line} onChange={setLine} />
        <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setReason(""); }}
          options={[...MGMT_STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s] })), { value: "recovery", label: "Needs follow-up" }]} />
        {reason && <Button variant="ghost" size="sm" onClick={() => setReason("")}>{reason} ×</Button>}
        {filtered && <ResetFilters onReset={reset} />}
        <span className="ms-auto text-xs text-muted tabnum" aria-live="polite">{fig(count)} of {fig(total)} rows</span>
      </div>
      <Note msg={msg} />
      <TopExceptions rows={shown.flatMap((l) => l.rows)} day={day} onAll={() => { reset(); setStatus("Delayed"); }} />
      {shown.filter(l => l.rows.length).map((l) => <LineReport key={l.summary.line} l={l} day={day} canEdit={canEdit}
        onEdit={(r) => { setMsg(null); setEditing(r); }} />)}
      {!count && <TableEmpty framed title={filtered ? "No matching orders" : "No open orders for this day"} />}
      <p className="text-xs text-muted text-center">Open orders and orders worked or noted on {formatDate(day)} · both shifts · delayed first</p>
      {editing && (
        <DelayNoteModal row={editing} day={day} onClose={() => setEditing(null)}
          onSaved={() => { setMsg({ ok: true, text: `${editing.mo || editing.moKey}: the delay note is saved.` }); setEditing(null); }} />
      )}
    </>
  );
}

function LineReport({ l, day, canEdit, onEdit }: { l: MgmtLine; day: string; canEdit: boolean; onEdit: (r: MgmtRow) => void }) {
  const s = l.summary, tr = s.suppliedOnDay !== null, id = `mgmt-${s.line}`;
  return (
    <section className="space-y-2" aria-labelledby={id}>
      <h2 id={id} className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold" style={{ color: lineInk(s.line) }}>
        {s.name}<span className="text-xs font-normal text-muted">{fig(l.rows.length)} MO{l.rows.length === 1 ? "" : "s"}</span>
      </h2>
      <TableFrame card>
        <table className="erp-table grid-lines w-full border-collapse">
          <caption className="sr-only">{s.name}: each MO on {formatDate(day)}</caption>
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">MO · SOI</th>
              <th scope="col" className="max-md:hidden">Product · FG</th>
              <th scope="col">Planned</th>
              <th scope="col" className="max-sm:hidden" title="Whole units finished on the day shift">Day</th>
              <th scope="col" className="max-sm:hidden" title="Whole units finished on the night shift">Night</th>
              <th scope="col" title="Whole units done to date">Done</th>
              {tr && <th scope="col" className="max-sm:hidden" title="Units supplied to Area 2 (the MTR): on the day / to date">Supplied</th>}
              <th scope="col">Left</th>
              <th scope="col" title="Achievement: the average progress of all components, every stage counted">Achieved</th>
              <th scope="col" className="max-md:hidden" title="Shortage = 100% − achievement">Short</th>
              <th scope="col" className="max-md:hidden">Due</th>
              <th scope="col" title="Expected completion of a delayed MO: typed on its note, else computed">Expected</th>
              <th scope="col">Delay reason · recovery</th>
            </tr>
          </thead>
          <tbody>
            {l.rows.map((r) => (
              <tr key={r.key}>
                <td><Badge tone={STATUS_TONE[r.status]}>{STATUS_WORD[r.status]}</Badge></td>
                <td>
                  <span className="inline-flex flex-col items-center">
                    {r.mo ? <OrderLink mo={r.mo} line={r.line} className="font-semibold" /> : <span className="text-muted">No MO</span>}
                    <Soi soi={r.soi} link line={r.line} className="text-muted" />
                  </span>
                </td>
                <td className="max-md:hidden text-xs">{r.product || "—"}<span className="block text-muted ltr">{r.fg}{r.sub && r.sub !== r.line ? ` · ${r.sub}` : ""}</span></td>
                <td className="tabnum">{fig(r.planned)}</td>
                <td className="tabnum max-sm:hidden">{fig(r.dayShift)}</td>
                <td className="tabnum max-sm:hidden">{fig(r.nightShift)}</td>
                <td className="tabnum font-semibold">{r.mo ? <Go href={traceHref({ mo: r.mo, line: r.line })}>{fig(r.done)}</Go> : fig(r.done)}</td>
                {tr && <td className="tabnum max-sm:hidden">{fig(r.suppliedOnDay)} <span className="text-muted">/ {fig(r.suppliedToDate)}</span></td>}
                <td className="tabnum">{fig(r.remaining)}</td>
                <td className={`tabnum ${pctClass(r.achievement)}`}>{formatPercent(r.achievement)}</td>
                <td className="tabnum max-md:hidden">{formatPercent(r.shortage)}</td>
                <td className="max-md:hidden whitespace-nowrap">{r.due ? formatDate(r.due) : "—"}</td>
                <td className="whitespace-nowrap">
                  {r.expected ? <span title={r.expectedTyped ? "Typed on the delay note" : "Computed: the newest weekly plan, else the work left at the line's daily target"}>
                    {formatDate(r.expected)}{!r.expectedTyped && <span className="text-muted text-xs"> (computed)</span>}
                  </span> : "—"}
                </td>
                <td className="text-xs min-w-[12rem]">
                  <span className="inline-flex items-center gap-1">
                    <span className="text-start">
                      {r.reason ? <b>{r.reason}</b> : r.status === "Delayed" ? <span className="text-bad-fg">No reason yet</span> : <span className="text-muted">—</span>}
                      {r.action && <span className="block" dir="auto">{r.action}</span>}
                    </span>
                    {canEdit && r.status === "Delayed" && r.moKey && (
                      <IconButton icon={PenLine} label={`Delay note of ${r.mo || r.moKey}`} title="Type the delay reason, recovery plan and expected date" onClick={() => onEdit(r)} />
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}

/** A delayed MO's note: the reason from the fixed list, one recovery line, the expected date (empty: computed). */
function DelayNoteModal({ row, day, onClose, onSaved }: { row: MgmtRow; day: string; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState<DelayReason | "">(delayReasonOf(row.reason) ?? "");
  const [action, setAction] = useState(row.action);
  const [expected, setExpected] = useState(row.expectedTyped && row.expected ? row.expected : "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason) { setError("Pick the delay reason."); return; }
    start(async () => {
      setError("");
      const r = await saveDelayNoteAction({ day, moKey: row.moKey, reason, action, expected })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh and check the note before saving again." }));
      if (r.ok) onSaved(); else setError(r.error);
    });
  };

  return (
    <Modal title={`Delay note · ${row.mo || row.moKey}`} sub={`${row.product || row.fg} · ${formatDate(day)}`} icon={CalendarClock} busy={pending} onClose={onClose} width="max-w-lg">
      <form onSubmit={submit}>
        <ModalSection title="Why it is late, and how it recovers" hint="Kept in Change history with your name. It shows on this day's report and the days after, until a newer note.">
          <div className="space-y-3">
            <Field label="Delay reason" layout="stack">
              <Select value={reason} required onChange={(e) => setReason(e.target.value as DelayReason | "")}>
                <option value="">Pick the reason…</option>
                {DELAY_REASONS.map((x) => <option key={x} value={x}>{x}</option>)}
              </Select>
            </Field>
            <Field label="Recovery plan" hint={`One line, up to ${RECOVERY_MAX} characters`} layout="stack">
              <Input value={action} maxLength={RECOVERY_MAX} dir="auto" onChange={(e) => setAction(e.target.value)} placeholder="e.g. Second shift on welding until Thursday" />
            </Field>
            <Field label="Expected completion" hint={row.expected && !row.expectedTyped ? `Empty: the computed date (${formatDate(row.expected)})` : "Empty: the computed date"} layout="stack">
              <DateInput value={expected} min={day} onChange={(e) => setExpected(e.target.value)} />
            </Field>
          </div>
        </ModalSection>
        <FormError error={error} />
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" busy={pending}>Save note</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}

/** The five most consequential exceptions under the filters (brief phase 5): the Delayed MOs longest past due first. */
function TopExceptions({ rows, day, onAll }: { rows: MgmtRow[]; day: string; onAll: () => void }) {
  const top = topExceptions(rows, day);
  if (!top.length) return null;
  return (
    <details className="dashboard-detail">
      <summary>Top {top.length} exceptions · longest overdue</summary>
      <Button variant="ghost" size="sm" onClick={onAll}>All delayed MOs</Button>
      <TableFrame card enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse">
          <caption className="sr-only">The delayed MOs longest past due, under the filters</caption>
          <thead>
            <tr>
              <th scope="col">MO</th>
              <th scope="col" className="max-md:hidden">Model</th>
              <th scope="col">Due</th>
              <th scope="col" title="Units still to make">Shortage</th>
              <th scope="col">Cause</th>
              <th scope="col" className="max-sm:hidden">Corrective action</th>
              <th scope="col" title="The expected completion: typed on the delay note, else the engine's">Deadline</th>
            </tr>
          </thead>
          <tbody>
            {top.map(({ row: r, daysLate }) => (
              <tr key={r.key}>
                <td>{r.mo ? <OrderLink mo={r.mo} line={r.line} className="font-semibold" /> : <span className="text-muted">No MO</span>}</td>
                <td className="max-md:hidden text-xs">{r.fg || r.product}</td>
                <td className="tabnum">{formatDate(r.due)}{daysLate !== null && daysLate > 0 && <span className="text-xs text-bad-fg"> · {daysLate} d late</span>}</td>
                <td className="tabnum">{formatQty(r.remaining)} <span className="text-xs text-muted">of {formatQty(r.planned)}</span></td>
                <td className="text-xs">{r.reason || <span className="text-muted">No reason typed</span>}</td>
                <td className="max-sm:hidden text-xs">{r.action || <span className="text-muted">—</span>}</td>
                <td className="tabnum">{formatDate(r.expected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </details>
  );
}
