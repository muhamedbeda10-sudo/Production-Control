"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { CalendarClock, PenLine } from "lucide-react";
import { FilterBar, FilterSelect, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Button, DateInput, Field, FormError, IconButton, Input, Kpi, KpiStrip, Note, Select } from "@/components/primitives";
import { EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { OrderLink, Soi, pctClass } from "@/components/ui";
import { saveDelayNoteAction } from "@/app/dashboard/management/actions";
import { DAY_PRESETS, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { formatDate, formatPercent, formatQty } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { MGMT_STATUSES, isStatus, topExceptions, type MgmtLine, type MgmtReport, type MgmtRow, type MgmtStatus } from "@/lib/tracking/managementReport";

// The Management report's page body (spec #511): the day, a line and a status filter, then each line on its own: its
// headline and its MOs. Display only: every figure is the engine's (lib/tracking/managementReport.ts); the one input is a
// delayed MO's note, saved by app/dashboard/management/actions.ts.

const STATUS_TONE: Record<MgmtStatus, BadgeTone> = { Delayed: "danger", "In Progress": "info", Completed: "success" };
const STATUS_WORD: Record<MgmtStatus, string> = { Delayed: "Delayed", "In Progress": "In progress", Completed: "Completed" };
/** The line's name as text, in an ink of its colour that reads in both themes (the Dashboard's). */
const lineInk = (l: ProductLine) => `var(--line-${l.toLowerCase()}-ink)`;
const fig = formatQty;
/** A line's Plan Tracker on its open orders ("") or all of them ("all"), every saved filter named (the Dashboard's links). */
const trackerOf = (line: ProductLine, status: "" | "all") => `/tracker?${new URLSearchParams({ line, month: "", status, stage: "", ...(status ? { closed: "1" } : {}) })}`;
/** A figure that opens the rows behind it. */
const Go = ({ href, children }: { href: string; children: React.ReactNode }) => <Link prefetch={false} href={href} className="hover:underline">{children}</Link>;

export function ManagementReportView({ report, day, days, today, canEdit, kpis }: {
  report: MgmtReport;
  /** The week's and month's KPIs (a server-rendered table), shown under the day. */
  kpis?: React.ReactNode;
  day: string;
  /** The recorded days, newest first. */
  days: string[];
  today: string;
  canEdit: boolean;
}) {
  const [lineRaw, setLine] = useSavedFilter("mgmt.line");
  const line = lineParam(lineRaw) ?? "";
  const [statusRaw, setStatus] = useSavedFilter("mgmt.status");
  const status = isStatus(statusRaw) ? statusRaw : "";
  const [editing, setEditing] = useState<MgmtRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const total = report.lines.reduce((n, l) => n + l.rows.length, 0);
  const shown = report.lines.filter((l) => !line || l.summary.line === line)
    .map((l) => ({ ...l, rows: status ? l.rows.filter((r) => r.status === status) : l.rows }));
  const count = shown.reduce((n, l) => n + l.rows.length, 0);
  const reset = () => { setLine(""); setStatus(""); };

  return (
    <>
      <FilterBar count={count} total={total} onReset={reset} hasActive={!!(line || status)}
        head={<UrlDateSlicer inline encoding="day" mode="day" label="Day" from={day} to={day} today={today} presets={DAY_PRESETS} marks={days}
          min={slicerMin(DAY_PRESETS, today, days.at(-1), day)} max={slicerMax(today, days[0], day)} />}>
        <LinePicker mode="filter" label="Line" value={line} onChange={setLine} />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={MGMT_STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s] }))} />
      </FilterBar>
      <Note msg={msg} />
      <TopExceptions rows={shown.flatMap((l) => l.rows)} day={day} onAll={() => setStatus("Delayed")} />
      {kpis}
      {shown.map((l) => <LineReport key={l.summary.line} l={l} day={day} filtered={!!status} canEdit={canEdit} onEdit={(r) => { setMsg(null); setEditing(r); }}
        onDelayed={() => { setLine(l.summary.line); setStatus("Delayed"); }} />)}
      <p className="text-xs text-muted text-center">
        Every figure is the engine&apos;s, from the recorded papers and the MTR, whole day (day + night shift) of {formatDate(day)}. The rows: the MOs open on the day and those worked or noted on it, delayed first.
      </p>
      {editing && (
        <DelayNoteModal row={editing} day={day} onClose={() => setEditing(null)}
          onSaved={() => { setMsg({ ok: true, text: `${editing.mo || editing.moKey}: the delay note is saved.` }); setEditing(null); }} />
      )}
    </>
  );
}

function LineReport({ l, day, filtered, canEdit, onEdit, onDelayed }: { l: MgmtLine; day: string; filtered: boolean; canEdit: boolean; onEdit: (r: MgmtRow) => void; onDelayed: () => void }) {
  const s = l.summary, tr = s.suppliedOnDay !== null, id = `mgmt-${s.line}`;
  const cols = tr ? 14 : 13;
  return (
    <section className="space-y-2" aria-labelledby={id}>
      <h2 id={id} className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold" style={{ color: lineInk(s.line) }}>
        {s.name}<span className="text-xs font-normal text-muted">{fig(l.rows.length)} MO{l.rows.length === 1 ? "" : "s"} {filtered ? "shown · figures below cover the entire line" : "on this report"}</span>
      </h2>
      {s.none ? <p className="text-sm text-muted">No {s.name.toLowerCase()} planned.</p> : (
        <KpiStrip tight label={`${s.name} on ${formatDate(day)}`}>
          <Kpi label="Plan MOs" value={<Go href={trackerOf(s.line, "all")}>{fig(s.mos)}</Go>} sub={`${fig(s.completed)} completed · ${fig(s.inProgress)} in progress`} />
          <Kpi label="Delayed" tone={s.delayed ? "text-bad-fg" : ""} sub="MOs past their plan day: the list below"
            value={s.delayed ? <button type="button" className="hover:underline" onClick={onDelayed}>{fig(s.delayed)}</button> : fig(0)} />
          <Kpi label="Made on the day" value={<Go href={`/log?${new URLSearchParams({ day, lineOf: s.line })}`}>{fig(s.madeOnDay)}</Go>} sub={`Day ${fig(s.madeDay)} · Night ${fig(s.madeNight)}`} />
          {tr && <Kpi label="Supplied to Area 2 (pcs)" value={<Go href={`/log/mtr?${new URLSearchParams({ from: day, to: day })}`}>{fig(s.suppliedOnDay)}</Go>} sub="pieces on the MTR that day, every item" />}
          <Kpi label="Done to date" value={<Go href={trackerOf(s.line, "all")}>{fig(s.done)}</Go>} sub={`of ${fig(s.planned)} planned`} />
          <Kpi label="Remaining" value={<Go href={trackerOf(s.line, "")}>{fig(s.remaining)}</Go>} sub="planned − done" />
          <Kpi label="Achievement" value={<Go href={trackerOf(s.line, "all")}>{formatPercent(s.achievement)}</Go>} sub="average progress of all components" />
        </KpiStrip>
      )}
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
            {l.rows.length === 0 && <EmptyRow span={cols}><TableEmpty title={filtered ? "No MO of this status" : "No open MO on this day"} /></EmptyRow>}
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
  const all = rows.filter((r) => r.status === "Delayed").length;
  if (!top.length) return null;
  return (
    <section className="space-y-2" aria-labelledby="mgmt-top">
      <h2 id="mgmt-top" className="text-sm font-bold">Top {top.length} exceptions
        <Button variant="ghost" size="sm" className="ms-3" onClick={onAll}>All {all} delayed MOs</Button>
      </h2>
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
