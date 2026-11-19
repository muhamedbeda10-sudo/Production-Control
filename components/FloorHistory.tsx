"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Modal } from "@/components/Modal";
import { EmptyState } from "@/components/primitives";
import { ErrorState, TableFrame, Th } from "@/components/DataTable";
import { IconTag, IconTagSlot, ShiftTag } from "@/components/Badge";
import { MoCode } from "@/components/ui";
import { FLOOR_HISTORY_READ, floorHistoryQuery, floorHistoryTotals, type FloorHistoryScope } from "@/lib/domain/floorHistory";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { LV_ITEM } from "@/lib/domain/lv";
import type { FloorHistory } from "@/lib/server/floorHistory";

// The history of a Floor line (lib/domain/floorHistory.ts): every record its
// department made on it, the newest first — who typed it, when, how many
// pieces, on which order, for which day and shift, and from which screen. A
// record changed since it was typed carries a mark that says who changed
// what; a deleted one stays listed, struck through, with who deleted it.

/** `error`: why the server refused, in its own words — "" when it never answered. */
type Loaded = FloorHistory | { error: string } | null;

/** `name`: the line as its page names it — "12007E17M15 Tank"; `dept`: the page's department — "Welding", "LV Bending". */
export function FloorHistoryModal({ scope, name, dept, onClose }: { scope: FloorHistoryScope; name: string; dept: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded>(null);
  // a failed read is asked again
  const [attempt, setAttempt] = useState(0);
  const query = floorHistoryQuery(scope);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/floor-history?${query}`, { signal: stop.signal })
      .then(async (r) => {
        const body = (await r.json()) as FloorHistory & { error?: string };
        setData(r.ok ? body : { error: typeof body.error === "string" ? body.error : "" });
      })
      .catch(() => { if (!stop.signal.aborted) setData({ error: "" }); });
    return () => stop.abort();
  }, [query, attempt]);

  // a panel's line counts panels; a part's, like a transformer's component, pieces
  const unit = scope.item === LV_ITEM ? "panel" : "piece";
  // a line of one order names it in its title — the column would repeat it on every row
  const several = scope.mos.length > 1;
  return (
    <Modal icon={History} title={`History — ${name} · ${dept}`} sub={`Every record ${dept} made on this line, the newest first`} onClose={onClose} width="max-w-5xl" focusField={false}>
      {data === null ? (
        <p className="text-sm text-muted" role="status">Reading the records…</p>
      ) : "error" in data ? (
        <ErrorState title="The records could not be read" detail={data.error || "Check the connection, then try again."} onRetry={() => { setData(null); setAttempt((n) => n + 1); }} />
      ) : data.records.length === 0 ? (
        <EmptyState compact icon={History} title="No record yet" hint={`${dept} has recorded nothing on this line.`} />
      ) : (
        <Records {...data} unit={unit} several={several} />
      )}
    </Modal>
  );
}

function Records({ records, more, since, unit, several }: FloorHistory & { unit: string; several: boolean }) {
  const totals = floorHistoryTotals(records);
  const s = (n: number) => (Math.abs(n) === 1 ? "" : "s");
  return (
    <>
      <p className="text-sm text-muted mb-3">
        <b className="text-foreground tabnum">{totals.pieces}</b> {unit}{s(totals.pieces)} in <b className="text-foreground tabnum">{totals.records}</b> record{s(totals.records)}
        {totals.people.length > 0 && <> — {totals.people.map((p, i) => <span key={p.name}>{i > 0 && " · "}<span className="text-foreground font-semibold">{p.name}</span> <span className="tabnum">{p.pieces}</span></span>)}</>}
      </p>
      <TableFrame enlarge={false}>
        <table className="w-full text-sm border-collapse" aria-label="The line's records, the newest first">
          <thead>
            <tr>
              <Th label="Recorded" hint="When the record was typed" />
              <Th label="By" hint="Who typed it" />
              <Th label="Qty" hint="The pieces recorded — a minus is a figure taken back" num />
              {several && <Th label="MO" />}
              <Th label="Counts on" hint="The day and shift the pieces count on — the night shift's are typed the next morning" />
              <Th label="From" hint="The screen the record was typed on" />
              <Th label="Note" />
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id} className={r.removed ? "text-muted" : undefined}>
                <td className="p-2 tabnum whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <IconTagSlot>
                      {r.removed
                        ? <IconTag kind="deletion" label="Deleted" title={`Deleted by ${r.removed.by} on ${formatDateTime(r.removed.atISO)} — it counts no more`} />
                        : r.edited && <IconTag kind="edited" label="Changed" title={`Changed by ${r.edited.by} on ${formatDateTime(r.edited.atISO)}${r.edited.what ? ` — ${r.edited.what}` : ""}`} />}
                    </IconTagSlot>
                    {formatDateTime(r.atISO)}
                  </span>
                </td>
                <td className="p-2 font-semibold whitespace-nowrap">{r.by || <span className="text-muted font-normal" title="The record names nobody — an import, or a row older than the name was kept">—</span>}</td>
                <td className={`p-2 tabnum font-bold ${r.removed ? "line-through" : r.qty < 0 ? "text-bad-fg" : "text-ok-fg"}`}>{r.qty > 0 ? `+${r.qty}` : r.qty}</td>
                {several && <td className="p-2 whitespace-nowrap"><MoCode mo={r.mo} className="text-xs font-semibold" /></td>}
                <td className="p-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <IconTagSlot><ShiftTag shift={r.shift} /></IconTagSlot>
                    <span className="tabnum">{formatDate(r.dayISO)}</span>
                  </span>
                </td>
                <td className="p-2 whitespace-nowrap">{r.from}</td>
                <td className="p-2 text-sm text-muted min-w-40">{r.note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {more && <p className="hist-since">The {FLOOR_HISTORY_READ} newest records are listed — the older ones are on the Daily log.</p>}
      {since && <p className="hist-since">A record changed or deleted is marked since {formatDateTime(since)}.</p>}
    </>
  );
}
