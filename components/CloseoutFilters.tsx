"use client";

import { useSyncExternalStore } from "react";
import { FilterX } from "lucide-react";
import { FilterSelect, SearchBox } from "@/components/FilterControls";
import { ItemCard, ItemCards } from "@/components/ItemCards";
import { EMPTY_CLOSEOUT_FILTERS, CLOSEOUT_STATUSES, type CloseoutEntryView, type CloseoutFilters, type CloseoutItemTotal } from "@/lib/domain/closeout";

// ---- filters: one row above the table ----
// The first visit opens on the rows still marked "MO to be close" — the
// office's to-do list. After that the log reopens on the filters last left on
// it (kept on this browser, per line), like every other tab; Reset comes back
// to this.
export const DEFAULT_CLOSEOUT_FILTERS: CloseoutFilters = { ...EMPTY_CLOSEOUT_FILTERS, status: "MO to be close" };
const DEFAULT_CLOSEOUT_FILTERS_JSON = JSON.stringify(DEFAULT_CLOSEOUT_FILTERS);
export const filtersChanged = (f: CloseoutFilters) => JSON.stringify(f) !== DEFAULT_CLOSEOUT_FILTERS_JSON;

/** Back to the tab's first filters — in the bar, and under "No row matches". */
export function ResetFilters({ onChange }: { onChange: (f: CloseoutFilters) => void }) {
  return <button type="button" className="btn btn-sm btn-ghost text-bad-fg" onClick={() => onChange(DEFAULT_CLOSEOUT_FILTERS)} title="Back to the rows marked MO to be close"><FilterX size={13} aria-hidden />Reset</button>;
}

/** A string kept on this browser under `key`, read after hydration (the
 *  server renders null). A write is held in memory as well, so a filter still
 *  works for the visit where storage is blocked or full. */
const storedMemory = new Map<string, string>();
const storedListeners = new Set<() => void>();
export function useStoredString(key: string): [string | null, (v: string) => void] {
  const value = useSyncExternalStore(
    (cb) => { storedListeners.add(cb); return () => { storedListeners.delete(cb); }; },
    () => {
      if (storedMemory.has(key)) return storedMemory.get(key)!;
      try { return localStorage.getItem(key); } catch { return null; }
    },
    () => null,
  );
  const set = (v: string) => {
    storedMemory.set(key, v);
    try { localStorage.setItem(key, v); } catch { /* kept for this visit only */ }
    storedListeners.forEach((l) => l());
  };
  return [value, set];
}

/** The log's filters, in the page's one bar after the period. */
export function FilterFields({ entries, filters, onChange }: {
  entries: CloseoutEntryView[]; filters: CloseoutFilters; onChange: (f: CloseoutFilters) => void;
}) {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const statuses = uniq([...CLOSEOUT_STATUSES, ...entries.map((e) => e.status)]);
  const set = (patch: Partial<CloseoutFilters>) => onChange({ ...filters, ...patch });
  return (
    <>
      <SearchBox value={filters.q} onChange={(v) => set({ q: v })} placeholder="Search SOI, BOM, MO, product, notes…" wide settle />
      <FilterSelect label="Line" title="Product line" value={filters.line} allLabel="both" onChange={(v) => set({ line: v })} options={[{ value: "TR", label: "Transformers" }, { value: "LV", label: "LV Panels" }]} />
      <FilterSelect label="Status" value={filters.status} onChange={(v) => set({ status: v })} options={statuses.map((st) => ({ value: st, label: st }))} />
      {filtersChanged(filters) && <ResetFilters onChange={onChange} />}
    </>
  );
}

/**
 * How much of each item the rows on screen carry — the period's summary.
 * Every other filter applies; the product filter is lifted so every card
 * stays on screen, and a card IS that filter: click one to narrow the log
 * to it, click it again to clear it.
 */
export function CloseoutItemCards({ totals, selected, onPick, periodLabel }: { totals: CloseoutItemTotal[]; selected: string; onPick: (product: string) => void; periodLabel: string }) {
  if (totals.length === 0) return null;
  const all = totals.reduce((a, t) => ({ qty: a.qty + t.qty, rows: a.rows + t.rows, doneQty: a.doneQty + t.doneQty, openQty: a.openQty + t.openQty }), { qty: 0, rows: 0, doneQty: 0, openQty: 0 });
  const card = (key: string, label: string, t: { qty: number; rows: number; doneQty: number; openQty: number }, on: boolean, onClick: () => void, title: string) => (
    <ItemCard key={key} label={label} product={key !== "all" ? key : undefined} on={on} onClick={onClick} title={title} value={t.qty}>
      <span title={`${t.rows} row${t.rows === 1 ? "" : "s"} · ${t.doneQty} closed · ${t.openQty} open`}>
        <span className="text-ok-fg font-semibold">{t.doneQty.toLocaleString("en")} closed</span>
        {t.openQty > 0 && <> · <span className="text-bad-fg font-semibold">{t.openQty.toLocaleString("en")} open</span></>}
      </span>
    </ItemCard>
  );
  return (
    <ItemCards label="Quantity per item">
      {card("all", "All items", all, selected === "", () => onPick(""), `Everything the rows ${periodLabel || "in the whole log"} carry, with the other filters applied`)}
      {totals.map((t) => card(t.product, t.product, t, selected === t.product, () => onPick(selected === t.product ? "" : t.product), `${t.product}: ${t.qty} ${periodLabel} — click to show only these rows`))}
    </ItemCards>
  );
}
