"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Pencil, Plus, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { Modal } from "@/components/Modal";
import { EmptyState } from "@/components/primitives";
import { ErrorState, useConfirm } from "@/components/DataTable";
import { restoreFromHistory } from "@/app/admin/history/actions";
import { IconTag } from "@/components/Badge";
import { auditLine, type AuditLine, type AuditRow } from "@/lib/domain/audit";
import { LINE_LABEL, type ProductLine } from "@/lib/domain/lines";
import { formatDateTime } from "@/lib/domain/format";

// The history of an order or of one row: every change the audit log holds on
// it, the newest first — who, when, what, and each changed field before and
// after. The log is written by the database itself (lib/domain/audit.ts reads
// it), so a change made by the assistant or a sync is here
// too. A deleted row still gone carries Restore for an admin (the server
// marks it; lib/server/auditRestore.ts puts it back).

/** Put a deleted row back: asks first, then says what the server answered.
 *  `onDone` runs once the row is back. */
export function RestoreButton({ line, onDone }: { line: AuditLine; onDone: () => void }) {
  const [confirm, dialog] = useConfirm();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const restore = async () => {
    const ok = await confirm({
      title: "Put this row back?",
      body: "It comes back exactly as it was when it was deleted, with what was deleted along with it. A recorded row is counted on its order again.",
      items: [`${line.kind}${line.subject ? ` — ${line.subject}` : ""}`, line.what],
      confirmLabel: "Put it back",
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      const res = await restoreFromHistory({ auditId: line.id });
      if (res.ok) onDone();
      else setError(res.error);
    });
  };
  return (
    <>
      <button type="button" className="btn btn-sm btn-secondary" onClick={restore} disabled={pending}>
        <Undo2 size={13} aria-hidden />{pending ? "Putting back…" : "Restore"}
      </button>
      {error && <p className="hist-error" role="alert">{error}</p>}
      {dialog}
    </>
  );
}

/** Why a change was made, when the log was told (the Change history and a screen's History). */
export function HistoryReason({ reason }: { reason: string }) {
  return reason ? <p className="hist-reason"><span className="hist-reason-label">Reason:</span> {reason}</p> : null;
}

/** The product line a change is on, by its code with its name on hover. */
export function HistoryLine({ line }: { line: ProductLine | null }) {
  return line ? <abbr className="hist-line" title={LINE_LABEL[line]}>{line}</abbr> : null;
}

export const HISTORY_TONE: Record<AuditLine["tone"], { icon: LucideIcon; cls: string }> = {
  add: { icon: Plus, cls: "hist-add" },
  edit: { icon: Pencil, cls: "hist-edit" },
  remove: { icon: Trash2, cls: "hist-remove" },
};

type Loaded = { lines: AuditLine[]; since: string | null } | { error: true } | null;

/** `query`: what to ask /api/history for — "mo=SF01/MO/1" or "table=HandoverEntry&id=9". */
export function HistoryModal({ title, query, onClose }: { title: string; query: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded>(null);
  // a failed read is asked again
  const [attempt, setAttempt] = useState(0);
  const router = useRouter();
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/history?${query}`, { signal: stop.signal })
      .then(async (r) => {
        if (!r.ok) return setData({ error: true });
        const body = (await r.json()) as { rows?: AuditRow[]; since?: string | null };
        setData({ lines: (body.rows ?? []).map(auditLine), since: body.since ?? null });
      })
      .catch(() => { if (!stop.signal.aborted) setData({ error: true }); });
    return () => stop.abort();
  }, [query, attempt]);

  const since = data && "since" in data && data.since ? `The history is kept since ${formatDateTime(data.since)}.` : undefined;
  return (
    <Modal icon={History} title={`History — ${title}`} sub="Every change, the newest first" onClose={onClose} width="max-w-2xl" focusField={false}>
      {data === null ? (
        <p className="text-sm text-muted" role="status">Reading the history…</p>
      ) : "error" in data ? (
        <ErrorState title="The history could not be read" detail="Check the connection, then try again." onRetry={() => { setData(null); setAttempt((n) => n + 1); }} />
      ) : data.lines.length === 0 ? (
        <EmptyState compact icon={History} title="No change recorded yet" hint={since ?? "Changes are listed here from now on."} />
      ) : (
        <>
          <ol className="hist-list" aria-label="Changes">
            {data.lines.map((l) => {
              const Icon = HISTORY_TONE[l.tone].icon;
              return (
                <li key={l.id} className="hist-item">
                  <span className={`hist-mark ${HISTORY_TONE[l.tone].cls}`} aria-hidden><Icon size={13} /></span>
                  <div className="min-w-0">
                    <p className="hist-what">{l.what}</p>
                    <p className="hist-meta">
                      <span className="font-semibold text-foreground">{l.who}</span>
                      {l.byAssistant && <IconTag kind="auto" label="By the assistant" />}
                      <span className="tabnum">{formatDateTime(l.atISO)}</span>
                      <HistoryLine line={l.line} />
                    </p>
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
                    {l.restorable && <div className="hist-restore"><RestoreButton line={l} onDone={() => { setAttempt((n) => n + 1); router.refresh(); }} /></div>}
                  </div>
                </li>
              );
            })}
          </ol>
          {since && <p className="hist-since">{since}</p>}
        </>
      )}
    </Modal>
  );
}
