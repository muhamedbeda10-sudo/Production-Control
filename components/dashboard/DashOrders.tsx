"use client";

import { useState, useTransition, type FormEvent } from "react";
import { CalendarClock, PenLine } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { Button, DateInput, Field, FormError, IconButton, Input, Note, Select } from "@/components/primitives";
import { EmptyRow, MoreRows, TableEmpty, TableFrame, useRowLimit } from "@/components/DataTable";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { OrderLink, Soi, pctClass } from "@/components/ui";
import { saveDelayNoteAction } from "@/app/dashboard/management/actions";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { formatDate, formatPercent, formatQty } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { MGMT_STATUSES, daysLateOf, filterReportRows, isStatus, topExceptions, type MgmtRow, type MgmtStatus } from "@/lib/tracking/managementReport";
import Link from "next/link";

// The Dashboard's one orders table (#782, was the Management report's per-line tables, spec #511): every MO of the three
// lines open or worked on the report day, its search and filters beside it, each in the address (line, status, delay
// reason, search: an old Management report link keeps its line and status). Display only: every figure is the engine's
// (lib/tracking/managementReport.ts); the one input is a delayed MO's note (right report.delays), saved by
// app/dashboard/management/actions.ts.

const STATUS_TONE: Record<MgmtStatus, BadgeTone> = { Delayed: "danger", "In Progress": "info", Completed: "success" };
const STATUS_WORD: Record<MgmtStatus, string> = { Delayed: "Delayed", "In Progress": "In progress", Completed: "Completed" };
const lineInk = (l: ProductLine) => `var(--line-${l.toLowerCase()}-ink)`;
const fig = formatQty;

export function DashOrders({ rows, day, reasons, canEdit }: {
  /** Every line's rows, delayed first (reportRows). */
  rows: readonly MgmtRow[];
  day: string;
  /** The delay reasons the delayed rows carry (the chart's bars), for the Reason filter. */
  reasons: readonly string[];
  canEdit: boolean;
}) {
  const [lineRaw, setLine] = useSavedFilter("mgmt.line");
  const line = lineParam(lineRaw) ?? "";
  const [statusRaw, setStatus] = useSavedFilter("mgmt.status");
  const status = isStatus(statusRaw) ? statusRaw : "";
  const [reason, setReason] = useSavedFilter("mgmt.reason");
  const [q, setQ] = useSavedFilter("mgmt.q");
  const [editing, setEditing] = useState<MgmtRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const shown = filterReportRows(rows, { line, status, reason, q });
  const limit = useRowLimit(shown);
  const reset = () => { setLine(""); setStatus(""); setReason(""); setQ(""); };
  const anyTr = shown.some((r) => r.suppliedOnDay !== null);

  return (
    <div className="space-y-3">
      <FilterBar count={shown.length} total={rows.length} onReset={reset} hasActive={!!(line || status || reason || q)}
        head={<SearchBox value={q} onChange={setQ} placeholder="Search MO / SOI / model…" wide />}>
        <LinePicker mode="filter" label="Line" value={line} onChange={setLine} />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={MGMT_STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s] }))} />
        <FilterSelect label="Delay reason" value={reason} onChange={setReason} options={reasons.map((r) => ({ value: r, label: r }))} />
      </FilterBar>
      <Note msg={msg} />
      <TopExceptions rows={shown} day={day} onAll={() => setStatus("Delayed")} />
      <TableFrame card>
        <table className="erp-table grid-lines w-full border-collapse">
          <caption className="sr-only">Every MO of the three lines on {formatDate(day)}, under the filters</caption>
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Line</th>
              <th scope="col">MO · SOI</th>
              <th scope="col" className="max-md:hidden">Product · FG</th>
              <th scope="col">Planned</th>
              <th scope="col" className="max-sm:hidden" title="Whole units finished on the day shift">Day</th>
              <th scope="col" className="max-sm:hidden" title="Whole units finished on the night shift">Night</th>
              <th scope="col" title="Whole units done to date">Done</th>
              {anyTr && <th scope="col" className="max-sm:hidden" title="TR units supplied to Area 2 (the MTR): on the day / to date; LV and MB have no supply stage">Supplied</th>}
              <th scope="col">Left</th>
              <th scope="col" title="Achievement: the average progress of all components, every stage counted">Achieved</th>
              <th scope="col" className="max-md:hidden" title="Shortage = 100% − achievement">Short</th>
              <th scope="col" className="max-md:hidden">Due</th>
              <th scope="col" className="max-md:hidden" title="Calendar days past the due day on the report day">Days late</th>
              <th scope="col" title="Expected completion of a delayed MO: typed on its note, else computed">Expected</th>
              <th scope="col">Delay reason · recovery</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <EmptyRow span={anyTr ? 16 : 15}><TableEmpty title={rows.length ? "No MO under these filters" : "No open MO on this day"} /></EmptyRow>}
            {limit.shown.map((r) => {
              const late = r.status === "Delayed" ? daysLateOf(r, day) : null;
              return (
                <tr key={r.key}>
                  <td><Badge tone={STATUS_TONE[r.status]}>{STATUS_WORD[r.status]}</Badge></td>
                  <td className="font-semibold" style={{ color: lineInk(r.line) }} title={r.sub !== r.line ? r.sub : undefined}>{r.line}</td>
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
                  <td className="tabnum font-semibold">{r.mo ? <Link prefetch={false} className="hover:underline" href={traceHref({ mo: r.mo, line: r.line })}>{fig(r.done)}</Link> : fig(r.done)}</td>
                  {anyTr && <td className="tabnum max-sm:hidden">{r.suppliedOnDay === null ? <span className="text-muted">—</span> : <>{fig(r.suppliedOnDay)} <span className="text-muted">/ {fig(r.suppliedToDate)}</span></>}</td>}
                  <td className="tabnum">{fig(r.remaining)}</td>
                  <td className={`tabnum ${pctClass(r.achievement)}`}>{formatPercent(r.achievement)}</td>
                  <td className="tabnum max-md:hidden">{formatPercent(r.shortage)}</td>
                  <td className="max-md:hidden whitespace-nowrap">{r.due ? formatDate(r.due) : "—"}</td>
                  <td className="max-md:hidden tabnum">{late !== null && late > 0 ? <b className="text-bad-fg">{late}</b> : <span className="text-muted">—</span>}</td>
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
                        <IconButton icon={PenLine} label={`Delay note of ${r.mo || r.moKey}`} title="Type the delay reason, recovery plan and expected date" onClick={() => { setMsg(null); setEditing(r); }} />
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
      <MoreRows limit={limit} noun="MOs" />
      {editing && (
        <DelayNoteModal row={editing} day={day} onClose={() => setEditing(null)}
          onSaved={() => { setMsg({ ok: true, text: `${editing.mo || editing.moKey}: the delay note is saved.` }); setEditing(null); }} />
      )}
    </div>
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
function TopExceptions({ rows, day, onAll }: { rows: readonly MgmtRow[]; day: string; onAll: () => void }) {
  const top = topExceptions(rows, day);
  const all = rows.filter((r) => r.status === "Delayed").length;
  if (!top.length) return null;
  return (
    <section className="space-y-2" aria-labelledby="mgmt-top">
      <h3 id="mgmt-top" className="text-sm font-bold">Top {top.length} exceptions
        <Button variant="ghost" size="sm" className="ms-3" onClick={onAll}>All {all} delayed MOs</Button>
      </h3>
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
              <th scope="col" className="max-md:hidden" title="Not recorded in the app">Owner</th>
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
                <td className="max-md:hidden text-xs text-muted">Not available</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}
