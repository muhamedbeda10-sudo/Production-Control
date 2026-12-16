"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, CircleCheck, CircleDot, ClipboardList, Copy, History, Mail, MailCheck, Pencil, Reply } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { PickFoot, useRowPick } from "@/components/RowPick";
import { PaperPanel, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
import type { MenuEntry } from "@/components/ContextMenu";
import { HistoryModal } from "@/components/HistoryModal";
import { Modal, ModalActions } from "@/components/Modal";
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
import type { OrderState } from "@/lib/tracking/managementReport";
import { itemsSummary, type ItemCounts, type RequestItem } from "@/lib/tracking/requests";

// Requests (#998, Beda 16-12; one line a request #1023): what management asks of Beda, one plain row each as on the Log:
// a click opens the request in the paper panel beside the table (its Request page, the Reply Claude prepared when there is one, then the email), a double
// click changes its fields, a right click sets its status, copies the reply or opens its history. The app writes no reply (#1037). Shows only: the
// orders' state is the engine's (lib/tracking/requests.ts), the saves are lib/server/requests.ts's.

export const COLS: SheetCols<RequestView> = {
  priority: { get: (r) => PRIORITY_RANK[r.priority] ?? 1, text: (v) => requestPriorityLabel(REQUEST_PRIORITIES[Number(v)]?.id ?? "normal") },
  due: { get: (r) => r.due ?? "", text: (v) => (v ? formatDate(String(v)) : "") },
  from: (r) => r.fromName,
  subject: (r) => r.subject,
  orders: (r) => r.summary,
  status: (r) => requestStatusLabel(r.status),
  received: { get: (r) => r.received, text: (v) => formatDate(String(v ?? "")) },
};

const PRIORITY_RANK: Record<string, number> = Object.fromEntries(REQUEST_PRIORITIES.map((p, i) => [p.id, i]));

const formOf = (r: RequestView): RequestInput => ({
  id: r.id, received: r.received, fromName: r.fromName, subject: r.subject, ask: r.ask, kind: r.kind as RequestInput["kind"], priority: r.priority as RequestInput["priority"],
  status: r.status as RequestInput["status"], due: r.due, lines: r.lines, refs: r.refs, answer: r.answer,
});

const STATUS_ICON = { new: Mail, doing: CircleDot, answered: MailCheck, closed: Archive } as const;

/** An order's state as a badge tone: late red, at risk amber, done green, the rest blue. */
const orderTone = (o: OrderState) => (o.status === "Delayed" ? "danger" : o.status === "Completed" ? "success" : o.atRisk ? "warning" : "info");
/** A number's chip tone: the worst of its orders (none: not on the plans). */
const refTone = (it: RequestItem) => (!it.orders.length ? "neutral" : it.orders.some((o) => o.status === "Delayed") ? "danger"
  : it.orders.some((o) => o.atRisk) ? "warning" : it.orders.every((o) => o.status === "Completed") ? "success" : "info");

export function RequestsView({ rows, asOf, today, canEdit }: { rows: RequestView[]; asOf: string | null; today: string; canEdit: boolean }) {
  const papers = useMemo(() => Object.fromEntries(rows.map((r): [number, PaperSet] => [r.id, {
    files: r.files, text: r.sourceText || null, by: r.fromName, at: null, title: `#${r.id} · ${r.subject}`,
    pages: [
      { key: "request", name: "Request", icon: <ClipboardList size={14} aria-hidden />, body: <RequestPage r={r} asOf={asOf} today={today} /> },
      ...(r.reply ? [{ key: "reply", name: "Reply", icon: <Reply size={14} aria-hidden />, body: <ReplyPage r={r} /> }] : []),
    ],
  }])), [rows, asOf, today]);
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
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => setMsg(null), () => setMsg("The reply could not be copied: open the request's Reply and copy it from there.")); };

  const pick = useRowPick(sheet.rows, {
    onOpen: (r) => openPaper(r.id, 0),
    onEdit: (r) => { if (canEdit) setOpened(r); else openPaper(r.id, 0); },
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `#${one.id} · ${one.subject}` : `${rs.length} requests picked` }];
      if (one) entries.push({ key: "open", label: "Open", icon: ClipboardList, onSelect: () => openPaper(one.id, 0) });
      if (one && canEdit) entries.push({ key: "edit", label: "Change", icon: Pencil, onSelect: () => setOpened(one) });
      if (one?.reply) entries.push({ key: "copy", label: "Copy the reply", icon: Copy, onSelect: () => copy(one.reply) });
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
  const foot = (which: "total" | "picked") => {
    const rs = which === "total" ? sheet.rows : pick.picked;
    const open = rs.filter((r) => isOpenRequest(r.status)).length, late = rs.filter((r) => isOverdue(r, today)).length;
    return <td colSpan={7}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} request{rs.length === 1 ? "" : "s"} · {formatFigure(open)} open{late ? ` · ${formatFigure(late)} overdue` : ""}</td>;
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
              <th scope="col">Priority<SheetButton col="priority" name="Priority" /></th>
              <th scope="col">Due<SheetButton col="due" name="Due" /></th>
              <th scope="col">From<SheetButton col="from" name="From" /></th>
              <th scope="col" className="w-full">Subject<SheetButton col="subject" name="Subject" /></th>
              <th scope="col" className="max-sm:hidden">Orders<SheetButton col="orders" name="Orders" /></th>
              <th scope="col">Status<SheetButton col="status" name="Status" /></th>
              <th scope="col" className="max-md:hidden">Received<SheetButton col="received" name="Received" /></th>
            </tr>
          </thead>
          <tbody>
            {limit.shown.length === 0 && <EmptyRow span={7}><TableEmpty title="No request" hint="Send Claude the email (a screenshot or its text) and it is added here." filtered={filtered} onClear={reset} /></EmptyRow>}
            {limit.shown.map((r) => { const rp = pick.rowProps(r); return (
              <tr key={r.id} {...rp} className={[rp.className, paperShown === r.id && "paper-shown"].filter(Boolean).join(" ") || undefined}>
                <td className="text-center"><PriorityMark p={r.priority} /></td>
                <td className="tabnum whitespace-nowrap"><DueMark r={r} today={today} /></td>
                <td className="whitespace-nowrap">{r.fromName}</td>
                <td className="max-w-0 min-w-64"><span className="block truncate font-semibold" title={`${requestKindLabel(r.kind)} · ${r.ask || r.subject}`}>{r.subject}</span></td>
                <td className="max-sm:hidden whitespace-nowrap"><OrderChips c={r.counts} /></td>
                <td className="text-center"><Badge tone={requestStatusTone(r.status)}>{requestStatusLabel(r.status)}</Badge></td>
                <td className="max-md:hidden tabnum whitespace-nowrap text-muted">{formatDate(r.received)}</td>
              </tr>
            ); })}
          </tbody>
          <PickFoot shown={limit.shown.length} picked={pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
      <MoreRows limit={limit} noun="requests" />
      {opened && <RequestModal key={opened.id} r={opened} onClose={() => setOpened(null)} onSaved={() => { setOpened(null); router.refresh(); }} />}
      {history && <HistoryModal title={`Request #${history.id} · ${history.subject}`} query={`table=Request&id=${history.id}`} onClose={() => setHistory(null)} />}
    </>
  );
}

function PriorityMark({ p }: { p: string }) {
  return p === "high" ? <Badge tone="danger">High</Badge> : <span className={p === "low" ? "text-muted text-fine" : "text-fine"}>{requestPriorityLabel(p)}</span>;
}

/** The due day: past it red, today amber, none a dash. */
function DueMark({ r, today }: { r: RequestView; today: string }) {
  if (!r.due) return <span className="text-muted">—</span>;
  const open = isOpenRequest(r.status);
  if (open && r.due < today) return <span className="text-bad-fg font-semibold" title="Past its due day">{formatDate(r.due)}</span>;
  if (open && r.due === today) return <Badge tone="warning" title="Due today">Today</Badge>;
  return <>{formatDate(r.due)}</>;
}

/** A request's orders as small counts, each order once (#1023). */
function OrderChips({ c }: { c: ItemCounts }) {
  if (!c.orders && !c.missing) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex gap-1">
      {c.delayed > 0 && <Badge tone="danger" title="Delayed orders">{formatFigure(c.delayed)} late</Badge>}
      {c.doing > 0 && <Badge tone="info" title="Orders in progress">{formatFigure(c.doing)} open</Badge>}
      {c.done > 0 && <Badge tone="success" title="Completed orders">{formatFigure(c.done)} done</Badge>}
      {c.missing > 0 && <Badge tone="neutral" title="Numbers on no plan">{formatFigure(c.missing)} off plan</Badge>}
    </span>
  );
}

/** The request's page in the panel: what is asked, each number with its orders' state, the orders, the answer. */
function RequestPage({ r, asOf, today }: { r: RequestView; asOf: string | null; today: string }) {
  const orders = [...new Map(r.items.flatMap((it) => it.orders).map((o) => [o.key, o])).values()];
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <PriorityMark p={r.priority} />
        <Badge tone={requestStatusTone(r.status)}>{requestStatusLabel(r.status)}</Badge>
        <span className="text-muted">{requestKindLabel(r.kind)}</span>
        <span className="text-muted">·</span>
        <span>Due <DueMark r={r} today={today} /></span>
        {r.lines.length > 0 && <span className="text-muted">· {r.lines.map((l) => LINE_LABEL[l]).join(", ")}</span>}
      </div>
      {r.ask && <section><h3 className="text-fine font-semibold uppercase text-muted mb-1">Asked</h3><p className="whitespace-pre-wrap">{r.ask}</p></section>}
      {r.items.length > 0 && (
        <section>
          <h3 className="text-fine font-semibold uppercase text-muted mb-1">Numbers</h3>
          <div className="flex flex-wrap gap-1">
            {r.items.map((it) => (
              <Badge key={it.ref} tone={refTone(it)} title={`${REF_KIND_LABEL[it.kind]}: ${it.orders.length ? itemsSummary([it]) : "not on the current plans"}`}>
                <span className="log-code">{it.ref}</span>{it.orders.length > 1 ? ` · ${it.orders.length}` : ""}
              </Badge>
            ))}
          </div>
        </section>
      )}
      {orders.length > 0 && (
        <section>
          <h3 className="text-fine font-semibold uppercase text-muted mb-1">Orders{asOf ? ` · as of ${formatDate(asOf)}` : ""}</h3>
          <TableFrame>
            <table className="erp-table grid-lines w-full border-collapse">
              <thead><tr><th scope="col">MO</th><th scope="col">Status</th><th scope="col">Done</th><th scope="col">Due</th><th scope="col">Expected</th><th scope="col">Reason</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.key}>
                    <td className="log-code whitespace-nowrap">{o.mo ? <a href={traceHref({ mo: o.mo })} title={`${o.fg || o.product} · SOI ${o.soi || "—"} · open it on Trace`}>{o.mo}</a> : "No MO"}<small className="block text-muted">{LINE_LABEL[o.line]}</small></td>
                    <td className="text-center"><Badge tone={orderTone(o)}>{o.status}{o.atRisk ? " · at risk" : ""}</Badge></td>
                    <td className="tabnum whitespace-nowrap pe-3">{formatQty(o.done)} / {formatQty(o.planned)}</td>
                    <td className="tabnum whitespace-nowrap">{o.due ? formatDate(o.due) : "—"}</td>
                    <td className="tabnum whitespace-nowrap">{o.expected ?? o.projected ? formatDate(o.expected ?? o.projected) : "—"}</td>
                    <td className="log-wrap">{o.reason || "—"}{o.action && <small className="block text-muted">{o.action}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        </section>
      )}
      {r.answer && <section><h3 className="text-fine font-semibold uppercase text-muted mb-1">Answer</h3><p className="whitespace-pre-wrap">{r.answer}</p></section>}
    </div>
  );
}

/** The reply Claude prepared through the API when Beda asked (#1037), to copy and send by hand. */
function ReplyPage({ r }: { r: RequestView }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = () => { void navigator.clipboard?.writeText(r.reply).then(() => setCopied("yes"), () => setCopied("no")); };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-fine text-muted">Prepared by Claude; review it and send it yourself.</span>
        <Button size="sm" className="ms-auto" icon={<Copy size={14} aria-hidden />} onClick={copy}>{copied === "yes" ? "Copied" : "Copy"}</Button>
      </div>
      {copied === "no" && <FormError error="The reply could not be copied: select it and copy it by hand." />}
      <pre className="input whitespace-pre-wrap font-sans text-sm" aria-label="Reply">{r.reply}</pre>
    </div>
  );
}

/** One request's fields to change (the owner). */
function RequestModal({ r, onClose, onSaved }: { r: RequestView; onClose: () => void; onSaved: () => void }) {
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
    <Modal title={`#${r.id} · ${r.subject}`} sub={`${r.fromName} · ${formatDate(r.received)}`} icon={Pencil} width="max-w-3xl" busy={pending} onClose={onClose} focusField={false}>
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
    </Modal>
  );
}
