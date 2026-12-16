"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleDot, Copy, History, Mail, MailCheck, Pencil, Archive } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { PickFoot, useRowPick } from "@/components/RowPick";
import { PaperPanel, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
import type { MenuEntry } from "@/components/ContextMenu";
import { HistoryModal } from "@/components/HistoryModal";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Badge } from "@/components/Badge";
import { Button, Checkbox, DateInput, Field, FormError, Input, Select } from "@/components/primitives";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { saveRequestAction } from "@/app/requests/actions";
import type { SheetCols } from "@/lib/domain/sheet";
import { filterMatch } from "@/lib/domain/filterAddress";
import { formatDate, formatFigure, formatQty } from "@/lib/domain/format";
import { LINE_LABEL, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import {
  REF_KIND_LABEL, REQUEST_KINDS, REQUEST_PRIORITIES, REQUEST_STATUSES, isOpenRequest, isOverdue, requestKindLabel, requestPriorityLabel, requestStatusLabel,
  requestStatusTone, type RequestStatus,
} from "@/lib/domain/requests";
import type { RequestInput } from "@/lib/schemas/requests";
import type { RequestView } from "@/lib/server/requests";

// Requests (#998, Beda 16-12): what management asks of Beda, one plain row each as on the Log: a click opens the email
// beside the table, a double click opens the request (its orders now, the draft reply, its fields to change), a right
// click sets its status, copies the draft reply or opens its history. Shows only: the orders' state is the engine's
// (lib/tracking/requests.ts), the saves are lib/server/requests.ts's.

export const COLS: SheetCols<RequestView> = {
  received: { get: (r) => r.received, text: (v) => formatDate(String(v ?? "")) },
  from: (r) => r.fromName,
  subject: (r) => r.subject,
  kind: (r) => requestKindLabel(r.kind),
  priority: (r) => requestPriorityLabel(r.priority),
  due: { get: (r) => r.due ?? "", text: (v) => (v ? formatDate(String(v)) : "") },
  status: (r) => requestStatusLabel(r.status),
  refs: (r) => r.refs.join(", "),
  orders: (r) => r.summary,
};

const formOf = (r: RequestView): RequestInput => ({
  id: r.id, received: r.received, fromName: r.fromName, subject: r.subject, ask: r.ask, kind: r.kind as RequestInput["kind"], priority: r.priority as RequestInput["priority"],
  status: r.status as RequestInput["status"], due: r.due, lines: r.lines, refs: r.refs, answer: r.answer,
});

const STATUS_ICON = { new: Mail, doing: CircleDot, answered: MailCheck, closed: Archive } as const;

export function RequestsView({ rows, asOf, today, canEdit }: { rows: RequestView[]; asOf: string | null; today: string; canEdit: boolean }) {
  const papers = useMemo(() => Object.fromEntries(rows.filter((r) => r.files.length || r.sourceText.trim()).map((r): [number, PaperSet] => [r.id, {
    files: r.files, text: r.sourceText || null, by: r.fromName, at: null,
  }])), [rows]);
  return (
    <PaperPanel papers={papers} keepTurn={false} className="space-y-3">
      <RequestsTable rows={rows} asOf={asOf} today={today} canEdit={canEdit} />
    </PaperPanel>
  );
}

function RequestsTable({ rows, asOf, today, canEdit }: { rows: RequestView[]; asOf: string | null; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [q, setQ] = useSavedFilter("requests.q");
  const [status, setStatus] = useSavedFilter("requests.status", "new|doing");
  const [kind, setKind] = useSavedFilter("requests.kind");
  const [from, setFrom] = useSavedFilter("requests.from");
  const [opened, setOpened] = useState<RequestView | null>(null);
  const [history, setHistory] = useState<RequestView | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [, start] = useTransition();
  const { shown: paperShown, open: openPaper } = usePaperPanel();
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) => filterMatch(status, r.status) && filterMatch(kind, r.kind) && filterMatch(from, r.fromName)
    && (!needle || [r.fromName, r.subject, r.ask, r.answer, ...r.refs].some((x) => x.toLowerCase().includes(needle)))), [rows, status, kind, from, needle]);
  const sheet = useSheet(shown, COLS, "requests");
  const limit = useRowLimit(sheet.rows);
  const froms = useMemo(() => [...new Set(rows.map((r) => r.fromName))].sort().map((v) => ({ value: v, label: v })), [rows]);

  const setRowStatus = (rs: RequestView[], to: RequestStatus) => {
    setMsg(null);
    start(async () => {
      try {
        for (const r of rs) {
          const res = await saveRequestAction({ ...formOf(r), status: to });
          if (!res.ok) { setMsg(res.error); return; }
        }
        router.refresh();
      } catch { setMsg(SAVE_UNCONFIRMED); }
    });
  };
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => setMsg(null), () => setMsg("The draft could not be copied: open the request and copy it from there.")); };

  const pick = useRowPick(sheet.rows, {
    onOpen: (r) => { if (hasEmail(r)) openPaper(r.id, 0); },
    onEdit: (r) => setOpened(r),
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `#${one.id} · ${one.subject}` : `${rs.length} requests picked` }];
      if (one) entries.push({ key: "open", label: canEdit ? "Open / change" : "Open", icon: Pencil, onSelect: () => setOpened(one) });
      if (one) entries.push({ key: "copy", label: "Copy the draft reply", icon: Copy, onSelect: () => copy(one.draft) });
      if (canEdit) {
        entries.push({ sep: true });
        for (const s of REQUEST_STATUSES) {
          const to = rs.filter((r) => r.status !== s.id);
          if (to.length) entries.push({ key: `status-${s.id}`, label: `Mark ${s.label.toLowerCase()}`, icon: STATUS_ICON[s.id], onSelect: () => setRowStatus(to, s.id) });
        }
      }
      if (one) entries.push({ sep: true }, { key: "history", label: "History", icon: History, onSelect: () => setHistory(one) });
      return entries;
    },
  });
  const hasEmail = (r: RequestView) => r.files.length > 0 || r.sourceText.trim() !== "";
  const foot = (which: "total" | "picked") => {
    const rs = which === "total" ? sheet.rows : pick.picked;
    const open = rs.filter((r) => isOpenRequest(r.status)).length, late = rs.filter((r) => isOverdue(r, today)).length;
    return <td colSpan={9}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} request{rs.length === 1 ? "" : "s"} · {formatFigure(open)} open{late ? ` · ${formatFigure(late)} overdue` : ""}</td>;
  };
  const filtered = !!(q || kind || from || status !== "new|doing");
  const reset = () => { setQ(""); setStatus("new|doing"); setKind(""); setFrom(""); };

  return (
    <>
      <FilterBar count={sheet.rows.length} total={rows.length} onReset={reset} hasActive={filtered}
        head={<SearchBox value={q} onChange={setQ} placeholder="Search subject, from, numbers, answer…" settle />}
        actions={asOf ? <span className="text-xs text-muted whitespace-nowrap" title="The orders' state is the engine's on the newest recorded day">Orders as of {formatDate(asOf)}</span> : undefined}>
        <FilterSelect label="Status" multi value={status} onChange={setStatus} options={REQUEST_STATUSES.map((s) => ({ value: s.id, label: s.label }))} />
        <FilterSelect label="Kind" multi value={kind} onChange={setKind} options={REQUEST_KINDS.map((k) => ({ value: k.id, label: k.label }))} />
        <FilterSelect label="From" multi value={from} onChange={setFrom} options={froms} />
      </FilterBar>
      <FormError error={msg} />
      <TableFrame card sheet={sheet}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="sr-only">Requests from management</caption>
          <thead>
            <tr>
              <th scope="col">Received<SheetButton col="received" name="Received" /></th>
              <th scope="col">From<SheetButton col="from" name="From" /></th>
              <th scope="col">Subject<SheetButton col="subject" name="Subject" /></th>
              <th scope="col" className="max-sm:hidden">Kind<SheetButton col="kind" name="Kind" /></th>
              <th scope="col" className="max-sm:hidden">Priority<SheetButton col="priority" name="Priority" /></th>
              <th scope="col">Due<SheetButton col="due" name="Due" /></th>
              <th scope="col">Status<SheetButton col="status" name="Status" /></th>
              <th scope="col" className="max-sm:hidden">Numbers<SheetButton col="refs" name="Numbers" /></th>
              <th scope="col" className="max-sm:hidden">Orders now<SheetButton col="orders" name="Orders now" /></th>
            </tr>
          </thead>
          <tbody>
            {limit.shown.length === 0 && <EmptyRow span={9}><TableEmpty title="No request" hint="Send Claude the email (a screenshot or its text) and it is added here." filtered={filtered} onClear={reset} /></EmptyRow>}
            {limit.shown.map((r) => { const rp = pick.rowProps(r); const late = isOverdue(r, today); return (
              <tr key={r.id} {...rp} className={[rp.className, paperShown === r.id && "paper-shown"].filter(Boolean).join(" ") || undefined}>
                <td className="tabnum whitespace-nowrap">{formatDate(r.received)}</td>
                <td className="whitespace-nowrap">{r.fromName}</td>
                <td className="log-wrap"><b className="font-semibold">{r.subject}</b>{r.ask && <small className="block text-muted">{r.ask}</small>}</td>
                <td className="max-sm:hidden whitespace-nowrap">{requestKindLabel(r.kind)}</td>
                <td className="max-sm:hidden text-center">{r.priority === "high" ? <Badge tone="danger">High</Badge> : requestPriorityLabel(r.priority)}</td>
                <td className={`tabnum whitespace-nowrap ${late ? "text-bad-fg font-semibold" : ""}`} title={late ? "Past its due day" : undefined}>{r.due ? formatDate(r.due) : "—"}</td>
                <td className="text-center"><Badge tone={requestStatusTone(r.status)}>{requestStatusLabel(r.status)}</Badge></td>
                <td className="log-code log-wrap max-sm:hidden">{r.refs.join(", ") || "—"}</td>
                <td className="log-wrap max-sm:hidden">{r.summary || "—"}</td>
              </tr>
            ); })}
          </tbody>
          <PickFoot shown={limit.shown.length} picked={pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
      <MoreRows limit={limit} noun="requests" />
      {opened && <RequestModal key={opened.id} r={opened} asOf={asOf} canEdit={canEdit} onCopy={copy} onClose={() => setOpened(null)} onSaved={() => { setOpened(null); router.refresh(); }} />}
      {history && <HistoryModal title={`Request #${history.id} · ${history.subject}`} query={`table=Request&id=${history.id}`} onClose={() => setHistory(null)} />}
    </>
  );
}

/** One request: the orders it names now and the draft reply, and (for whom may) its fields to change. */
function RequestModal({ r, asOf, canEdit, onCopy, onClose, onSaved }: { r: RequestView; asOf: string | null; canEdit: boolean; onCopy: (text: string) => void; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<RequestInput>(() => formOf(r));
  const [refs, setRefs] = useState(r.refs.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof RequestInput>(k: K, v: RequestInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = () => {
    setError(null);
    start(async () => {
      try {
        const res = await saveRequestAction({ ...f, refs: refs.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean) });
        if (res.ok) onSaved(); else setError(res.error);
      } catch { setError(SAVE_UNCONFIRMED); }
    });
  };
  const lines = (l: ProductLine, on: boolean) => set("lines", PRODUCT_LINES.filter((x) => (x === l ? on : f.lines.includes(x))));
  return (
    <Modal title={`#${r.id} · ${r.subject}`} sub={`${r.fromName} · ${formatDate(r.received)}`} icon={Mail} width="max-w-5xl" busy={pending} onClose={onClose} focusField={false}>
      <ModalSection title="Orders now" hint={asOf ? `The engine's figures on ${formatDate(asOf)}, every line` : "Nothing recorded yet"}>
        {r.items.length === 0 ? <p className="text-muted text-sm">No number on this request.</p> : (
          <TableFrame>
            <table className="erp-table grid-lines w-full border-collapse">
              <thead><tr><th scope="col">Number</th><th scope="col">Line</th><th scope="col">MO · SOI</th><th scope="col">FG</th><th scope="col">Status</th><th scope="col">Planned</th><th scope="col">Done</th><th scope="col">Left</th><th scope="col">Due</th><th scope="col">Expected</th><th scope="col">Reason · action</th></tr></thead>
              <tbody>
                {r.items.flatMap((it) => (it.orders.length ? it.orders : [null]).map((o, n) => (
                  <tr key={`${it.ref}-${o?.key ?? n}`}>
                    <td className="log-code whitespace-nowrap" title={REF_KIND_LABEL[it.kind]}>{n === 0 ? it.ref : ""}</td>
                    {o ? <>
                      <td>{LINE_LABEL[o.line]}</td>
                      <td className="log-code">{o.mo ? <a href={traceHref({ mo: o.mo })} title="Open it on Trace">{o.mo}</a> : "No MO"}<small className="block text-muted">{o.soi}</small></td>
                      <td className="log-code log-wrap">{o.fg || o.product}</td>
                      <td className="text-center"><Badge tone={o.status === "Delayed" ? "danger" : o.status === "Completed" ? "success" : o.atRisk ? "warning" : "info"}>{o.status}{o.atRisk ? " · at risk" : ""}</Badge></td>
                      <td className="tabnum">{formatQty(o.planned)}</td>
                      <td className="tabnum">{formatQty(o.done)}</td>
                      <td className="tabnum font-bold">{formatQty(o.remaining)}</td>
                      <td className="tabnum whitespace-nowrap">{o.due ? formatDate(o.due) : "—"}</td>
                      <td className="tabnum whitespace-nowrap">{o.expected ?? o.projected ? formatDate(o.expected ?? o.projected) : "—"}</td>
                      <td className="log-wrap">{o.reason || "—"}{o.action && <small className="block text-muted">{o.action}</small>}</td>
                    </> : <td colSpan={10} className="text-muted">Not on the current plans</td>}
                  </tr>
                )))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </ModalSection>
      <ModalSection title="Draft reply" hint="Written from the figures above; review it and send it yourself">
        <pre className="input whitespace-pre-wrap max-h-80 overflow-auto font-sans" aria-label="Draft reply">{r.draft}</pre>
        <div className="flex justify-end mt-2"><Button size="sm" icon={<Copy size={14} aria-hidden />} onClick={() => onCopy(r.draft)}>Copy</Button></div>
      </ModalSection>
      {canEdit ? (
        <ModalSection title="The request">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Received" layout="stack"><DateInput value={f.received} onChange={(e) => set("received", e.target.value)} /></Field>
            <Field label="From" layout="stack"><Input value={f.fromName} maxLength={120} onChange={(e) => set("fromName", e.target.value)} /></Field>
            <Field label="Subject" layout="stack" className="sm:col-span-2"><Input value={f.subject} maxLength={300} onChange={(e) => set("subject", e.target.value)} /></Field>
            <Field label="Request" layout="stack" className="sm:col-span-2"><textarea className="input w-full" rows={3} maxLength={4000} value={f.ask} onChange={(e) => set("ask", e.target.value)} /></Field>
            <Field label="Kind" layout="stack"><Select value={f.kind} onChange={(e) => set("kind", e.target.value as RequestInput["kind"])}>{REQUEST_KINDS.map((k) => <option key={k.id} value={k.id} title={k.hint}>{k.label}</option>)}</Select></Field>
            <Field label="Priority" layout="stack"><Select value={f.priority} onChange={(e) => set("priority", e.target.value as RequestInput["priority"])}>{REQUEST_PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
            <Field label="Status" layout="stack"><Select value={f.status} onChange={(e) => set("status", e.target.value as RequestInput["status"])}>{REQUEST_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
            <Field label="Due" layout="stack"><DateInput value={f.due ?? ""} onChange={(e) => set("due", e.target.value || null)} /></Field>
            <Field label="Lines" layout="stack"><span className="flex gap-3">{PRODUCT_LINES.map((l) => <Checkbox key={l} label={l} checked={f.lines.includes(l)} onChange={(e) => lines(l, e.target.checked)} />)}</span></Field>
            <Field label="Numbers" hint="SOI, MO, FG … one a line" layout="stack"><textarea className="input w-full font-mono" rows={3} value={refs} onChange={(e) => setRefs(e.target.value)} /></Field>
            <Field label="Answer" hint="The reply given, or what was done" layout="stack" className="sm:col-span-2"><textarea className="input w-full" rows={4} maxLength={8000} value={f.answer} onChange={(e) => set("answer", e.target.value)} /></Field>
          </div>
          <FormError error={error} />
          <ModalActions>
            <Button onClick={onClose} disabled={pending}>Cancel</Button>
            <Button variant="primary" icon={<CircleCheck size={15} aria-hidden />} busy={pending} busyLabel="Saving…" onClick={save}>Save</Button>
          </ModalActions>
        </ModalSection>
      ) : r.answer ? <ModalSection title="Answer"><p className="whitespace-pre-wrap text-sm">{r.answer}</p></ModalSection> : null}
    </Modal>
  );
}
