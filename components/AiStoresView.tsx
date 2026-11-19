"use client";

import { useState } from "react";
import { Database, RefreshCw } from "lucide-react";
import { EmptyState } from "@/components/primitives";
import { MoreRows, TableEmpty, TableFrame, Th, useRowLimit } from "@/components/DataTable";
import { Loading, useTabData } from "@/components/useTabData";
import { loadStoreRows } from "@/app/ai/panel/actions";
import { STORE_COLUMN_TYPE_LABEL, rowsWord, storeCellText, storeTotals } from "@/lib/domain/aiStores";
import { formatDateTime } from "@/lib/domain/format";
import type { StoreListItem } from "@/lib/server/ai/stores";

// The assistant's own tables, to look at: the stores it keeps on people's
// word, each with what it is for, its rules and its rows. Read-only — they are
// made and kept by telling the assistant (AI — its own tables), so every
// change has its card and its undo.

export function AiStoresView({ stores, initial, onReload }: { stores: StoreListItem[]; initial?: number | null; onReload?: () => void }) {
  // a link to a retired store opens with the retired ones shown
  const [showRetired, setShowRetired] = useState(() => stores.some((s) => s.id === initial && !s.active));
  const shown = stores.filter((s) => s.active || showRetired);
  const [picked, setPicked] = useState<number | null>(initial ?? null);
  const store = shown.find((s) => s.id === picked) ?? shown[0] ?? null;
  const retired = stores.filter((s) => !s.active).length;
  const [q, setQ] = useState("");
  const [version, setVersion] = useState(0);

  if (stores.length === 0) {
    return (
      <div className="rounded-xl border border-dashed">
        <EmptyState
          icon={Database}
          title="No tables yet"
          hint="Ask the assistant to keep one — “make a store for the extra units fabrication made, with the BOM, the unit, the quantity and the date” — then tell it what to add and what to do when something happens. It answers from them at once."
        />
      </div>
    );
  }

  const refresh = () => {
    setVersion((v) => v + 1);
    onReload?.();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className="ctl" value={store?.id ?? ""} onChange={(e) => { setPicked(Number(e.target.value)); setQ(""); }} aria-label="Table">
          {shown.map((s) => (
            <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (retired)"} · {s.rowCount}</option>
          ))}
        </select>
        <input type="search" className="ctl" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the rows" aria-label="Search the rows" dir="auto" />
        {retired > 0 && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowRetired((v) => !v)}>{showRetired ? "Hide" : "Show"} {retired} retired</button>
        )}
        <button type="button" className="icon-btn ms-auto" onClick={refresh} aria-label="Read again" title="Read again"><RefreshCw size={14} aria-hidden /></button>
      </div>

      {store && (
        <>
          <div className="text-sm space-y-1">
            {store.about && <p dir="auto">{store.about}</p>}
            {store.rules && (
              <p className="text-muted whitespace-pre-wrap" dir="auto"><span className="font-semibold">Rules: </span>{store.rules}</p>
            )}
            <p className="text-[11px] text-muted">
              #{store.id} · {rowsWord(store.rowCount)}{!store.active && " · retired"}
              {store.updatedBy ? ` · ${store.updatedBy}` : ""} · {formatDateTime(store.updatedAt)}
            </p>
          </div>
          {/* keyed: another store (or Read again) starts its own load */}
          <StoreRows key={`${store.id}:${version}`} store={store} q={q} onClear={() => setQ("")} />
        </>
      )}
    </div>
  );
}

function StoreRows({ store, q, onClear }: { store: StoreListItem; q: string; onClear: () => void }) {
  const { data, error, reload } = useTabData(() => loadStoreRows(store.id), true, true);
  const rows = data?.rows ?? [];
  const needle = q.trim().toLowerCase();
  const filtered = needle ? rows.filter((r) => store.columns.some((c) => storeCellText(c, r.data[c.key]).toLowerCase().includes(needle))) : rows;
  const limit = useRowLimit(filtered);
  const totals = storeTotals(store.columns, filtered);
  const hasTotals = Object.keys(totals).length > 0;

  if (!data) return <Loading error={error} onRetry={reload} />;
  if (rows.length === 0) return <TableEmpty title="No rows yet" hint="Tell the assistant what to add to it." />;
  if (filtered.length === 0) {
    return <TableEmpty filtered title="No row matches the search" action={<button type="button" className="btn btn-sm btn-secondary" onClick={onClear}>Clear the search</button>} />;
  }
  return (
    <>
      <TableFrame>
        <table className="erp-table w-full border-collapse text-sm">
          <thead>
            <tr>
              <Th label="#" num className="w-12" />
              {store.columns.map((c) => (
                <Th key={c.key} label={c.label} num={c.type === "number"} hint={STORE_COLUMN_TYPE_LABEL[c.type]} />
              ))}
            </tr>
          </thead>
          <tbody>
            {limit.shown.map((r) => (
              <tr key={r.id}>
                <td className="num px-2 text-muted tabnum">{r.id}</td>
                {store.columns.map((c) => (
                  <td key={c.key} className={`px-2 ${c.type === "number" ? "num tabnum" : ""}`} dir={c.type === "text" ? "auto" : undefined}>
                    {storeCellText(c, r.data[c.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {hasTotals && (
            <tfoot>
              <tr className="font-semibold">
                <td className="px-2 text-muted">Total</td>
                {store.columns.map((c) => (
                  <td key={c.key} className={`px-2 ${c.type === "number" ? "num tabnum" : ""}`}>
                    {c.type === "number" ? storeCellText(c, totals[c.label]) : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </TableFrame>
      <MoreRows limit={limit} />
    </>
  );
}
