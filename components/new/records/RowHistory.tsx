"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Empty, Failed, History, Loading, Notice, useConfirm } from "hadi-next";
import { restoreFromHistory } from "@/app/admin/history/actions";
import { auditLine, type AuditLine, type AuditRow } from "@/lib/domain/audit";
import { factoryStamp, formatDateTime } from "@/lib/domain/format";

type Loaded = { lines: AuditLine[]; since: string | null } | "failed" | null;

/** Every change kept on one record (or one order), the newest first, off the change history; a row deleted and still
 *  gone is put back from here. `query`: what `/api/history` is asked for. */
export function RowHistory({ query, label, onRestored }: { query: string; label: string; onRestored?: () => void }) {
  const [data, setData] = useState<Loaded>(null), [attempt, setAttempt] = useState(0), [error, setError] = useState(""), [busy, start] = useTransition(), [confirm, dialog] = useConfirm();
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/history?${query}`, { signal: stop.signal }).then(async (r) => {
      if (!r.ok) return setData("failed");
      const body = (await r.json()) as { rows?: AuditRow[]; since?: string | null };
      setData({ lines: (body.rows ?? []).map(auditLine), since: body.since ?? null });
    }).catch(() => { if (!stop.signal.aborted) setData("failed"); });
    return () => stop.abort();
  }, [query, attempt]);
  const again = () => { setData(null); setAttempt((n) => n + 1); };
  if (data === null) return <Loading />;
  if (data === "failed") return <Failed title="The history did not open" onRetry={again}>Nothing was changed. Try again.</Failed>;
  if (!data.lines.length) return <Empty title="No change kept">{data.since ? `The history is kept since ${formatDateTime(data.since)}.` : "Nothing was changed on it."}</Empty>;
  const back = data.lines.find((l) => l.restorable);
  const restore = async () => {
    if (!back || !(await confirm({ title: "Put this row back?", body: "It comes back as it was when it was deleted, with what was deleted along with it.", confirm: "Put it back" }))) return;
    start(async () => {
      const r = await restoreFromHistory({ auditId: back.id }).catch(() => ({ ok: false as const, error: "Not put back: check your connection and try again." }));
      if (r.ok) { setError(""); again(); onRestored?.(); } else setError(r.error);
    });
  };
  return (
    <>
      {dialog}
      {error && <Notice tone="danger">{error}</Notice>}
      {back && <Notice tone="warning" action={<Button busy={busy} onClick={() => void restore()}>Put it back</Button>}>This row was deleted.</Notice>}
      <History label={`Changes of ${label}`} changes={data.lines.flatMap((l) => {
        const base = { who: l.who, when: factoryStamp(l.atISO), what: [l.what, l.reason].filter(Boolean).join(". ") };
        return l.changes.length ? l.changes.map((c, i) => ({ id: `${l.id}-${i}`, ...base, field: c.label, before: c.from, after: c.to })) : [{ id: String(l.id), ...base }];
      })} />
    </>
  );
}
