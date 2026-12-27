"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { Badge, Button, DataTable, DateRange, Empty, Link, Fold, Notice, useConfirm, useToast, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { restoreFromHistory } from "@/app/admin/history/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { auditLine, type AuditLine, type AuditRow } from "@/lib/domain/audit";
import { formatDateTime } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { LINE_NAME } from "@/lib/domain/lines";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { Choice } from "@/components/pages/strip/Choice";

export interface HistoryFilter { table: string; action: string; q: string; from: string; to: string }

const NONE = "–", SETTLE_MS = 450;
const ACTIONS = [{ value: "insert", label: "Added" }, { value: "update", label: "Changed" }, { value: "delete", label: "Deleted" }];
const DID = { add: <Plus size={16} />, edit: <Pencil size={16} />, remove: <Trash2 size={16} /> };
/** Longer than this, such as a report's whole definition, a cell's text opens on a press: the list stays a list. */
const LONG = 160;
const Change = ({ c }: { c: AuditLine["changes"][number] }) => <><span className="hd-muted">{c.label}:</span> <span dir="auto">{c.from && c.from !== "—" ? <><s>{c.from}</s> becomes <b>{c.to}</b></> : <b>{c.to}</b>}</span></>;
const aboutOf = (l: AuditLine) => l.subject || (l.order?.mo ?? l.order?.bom ?? l.order?.soi) || null;

/** Every change kept, the newest first (#1289): who, when, what, and each cell before and after. The server narrows it,
 *  a page at a time: it is far too long to send whole. A deleted row that may come back has its button. */
export function HistoryView({ rows, more, since, filter, paged, tables }: { rows: AuditRow[]; more: boolean; since: string | null; filter: HistoryFilter; /** An older page is on screen. */ paged: boolean; tables: { value: string; label: string }[] }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams(), toast = useToast(), [confirm, dialog] = useConfirm(), [busy, start] = useTransition(), [error, setError] = useState(""), [q, setQ] = useState(filter.q);
  const hrefOf = (change: Partial<HistoryFilter> & { before?: string }) => {
    const next = new URLSearchParams(sp.toString());
    next.delete("before");
    for (const [k, v] of Object.entries(change)) if (v) next.set(k, v); else next.delete(k);
    return `${path}${next.size ? `?${next}` : ""}`;
  };
  const go = (change: Partial<HistoryFilter>) => start(() => router.replace(hrefOf(change), { scroll: false }));
  // the box answers at once; the server's read follows when the typing rests
  useEffect(() => {
    if (q.trim() === filter.q) return;
    const t = window.setTimeout(() => go({ q: q.trim() }), SETTLE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the typing alone starts the wait
  }, [q]);
  const lines = rows.map(auditLine), last = rows.at(-1)?.id, on = [filter.table, filter.action, filter.q, filter.from || filter.to].filter(Boolean).length;
  const clear = () => { setQ(""); go({ table: "", action: "", q: "", from: "", to: "" }); };
  const { onShown, shown } = useShown(lines, (l) => String(l.id)), excel = (shown: AuditLine[]) => downloadXlsx(shown.map((l) => ({ When: formatDateTime(l.atISO), Who: l.who, Record: l.kind, About: aboutOf(l) ?? "", "What changed": [l.what, ...l.changes.map((c) => `${c.label}: ${c.from ? `${c.from} becomes ` : ""}${c.to}`)].join("; "), Why: l.reason })), "Change history", "Changes");
  const restore = async (l: AuditLine) => {
    if (!(await confirm({ title: "Put this row back?", body: `${l.kind}${l.subject ? `, ${l.subject}` : ""}. It comes back as it was when it was deleted, with what was deleted along with it.`, confirm: "Put it back" }))) return;
    start(async () => {
      const r = await restoreFromHistory({ auditId: l.id }).catch(() => ({ ok: false as const, error: "Not put back: check your connection and try again." }));
      if (r.ok) { setError(""); toast("The row is back"); router.refresh(); } else setError(r.error);
    });
  };
  const plain = { sortable: false, filterable: false } as const; // one page of many is on screen: the server orders and narrows
  const columns: Column<AuditLine>[] = [
    { ...plain, id: "when", header: "When", kind: "date", width: 150, pinned: true, value: (l) => l.atISO, cell: (l) => formatDateTime(l.atISO) },
    { ...plain, id: "who", header: "Who", width: 140, value: (l) => l.who, cell: (l) => <span className="new-two"><span>{l.who}</span>{l.byAssistant && <span className="hd-muted">by the assistant</span>}</span> },
    { ...plain, id: "kind", header: "Record", width: 175, value: (l) => l.kind, cell: (l) => <>{l.kind}{l.line && <> <Badge>{LINE_NAME[l.line]}</Badge></>}</> },
    { ...plain, id: "about", header: "About", width: 185, value: aboutOf, cell: (l) => <span className="new-wrap">{l.order && (l.order.mo || l.order.bom) ? <Link href={traceHref({ mo: l.order.mo, bom: l.order.bom, line: l.line ?? undefined })}>{aboutOf(l)}</Link> : aboutOf(l) ?? NONE}</span> },
    { ...plain, id: "what", header: "What changed", mark: (l) => <span aria-hidden className="did" data-did={l.tone}>{DID[l.tone]}</span>, width: 420, value: (l) => l.what, cell: (l) => (
      <span className="new-wrap new-changes"><span>{l.what}{l.reason && <span className="hd-muted">. Why: <span dir="auto">{l.reason}</span></span>}</span>
        {l.changes.map((c) => (c.from.length + c.to.length > LONG ? <Fold key={c.label} title={`${c.label}: a long text, before and after`}><Change c={c} /></Fold> : <span key={c.label}><Change c={c} /></span>))}</span>) },
    { ...plain, id: "back", header: "Put back", width: 160, hidden: !lines.some((l) => l.restorable), value: () => null, cell: (l) => l.restorable && <Button icon={<Undo2 size={16} aria-hidden />} disabled={busy} onClick={() => void restore(l)}>Put back</Button> },
  ];
  return (
    <>
      {dialog}
      <DataPage title="Change history"
        strip={<>
          <Strip label="Change history" views={<b className="new-name">Change history</b>}
            filters={<>
              <DateRange label="Days" value={filter.from && filter.to ? { from: filter.from, to: filter.to } : null} onChange={(r) => go({ from: r?.from ?? "", to: r?.to ?? "" })} />
              <Choice label="Record" all="Every record" value={filter.table} options={tables} onChange={(v) => go({ table: v })} />
              <Choice label="Kind of change" all="Every change" value={filter.action} options={ACTIONS} onChange={(v) => go({ action: v })} />
            </>}
            find={{ label: "Search the history", placeholder: "Order or person", value: q, onChange: setQ }} on={on} onClear={clear} excel={{ run: () => excel(shown()), off: !lines.length }} />
          {error && <div className="new-says"><Notice tone="danger">{error}</Notice></div>}
        </>}
        table={<div className="new-list"><DataTable onShown={onShown} fill full phone="cards" name="setup-history" label="Change history" noun={{ one: "change", other: "changes" }} busy={busy} columns={columns} rows={lines} rowKey={(l) => String(l.id)}
          note={<>{paged && <><Link href={hrefOf({})}>Back to the newest</Link> </>}{more && last !== undefined && <><Link href={hrefOf({ before: String(last) })}>Older changes</Link> </>}{since && <span className="hd-muted">Kept since {formatDateTime(since)}.</span>}</>}
          empty={<Empty title={on || paged ? "No change matches" : "No change yet"} action={on ? <Button onClick={clear}>Clear the filters</Button> : undefined}>{on || paged ? "Wider dates or another word may have some." : "Every change to an order, a record, an account or a setting shows here."}</Empty>} /></div>} />
    </>
  );
}
