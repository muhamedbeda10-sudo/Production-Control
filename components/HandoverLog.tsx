"use client";

import { History, Pencil, Trash2 } from "lucide-react";
import { HistoryModal } from "@/components/HistoryModal";

import { useMemo, useRef, useState, useTransition } from "react";
import { updateHandover, deleteHandover, bulkDeleteHandover, bulkSetHandoverDate, bulkSetHandoverShift } from "@/app/handover/actions";
import { factoryDayISO, toISODate } from "@/lib/domain/dates";
import type { SoiLookup } from "@/lib/server/soi";
import { OrderLink, SAVE_UNCONFIRMED, Soi } from "@/components/ui";
import { soiOf } from "@/lib/domain/soi";
import { SearchBox, SelectFilter, FilterBar, useSavedFilter } from "@/components/FilterControls";
import { SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { PageLink } from "@/components/PageLink";
import type { SheetCols } from "@/lib/domain/sheet";
import { DateSlicer } from "@/components/DateSlicer";
import { addDaysISO, slicerPresets } from "@/lib/domain/dateSlicer";
import { ITEMS, DEPTS, DELIVERED_STAGE, deptLabel } from "@/lib/domain/constants";
import { LV_ITEM, LV_STEPS } from "@/lib/domain/lv";
import { isLvPartItem, lvItemLabel } from "@/lib/domain/meterBox";
import type { ProductLine } from "@/lib/domain/lines";
import { trackerHref } from "@/lib/domain/links";
import { filterLogRows, type LogRow } from "@/lib/domain/dailyLogView";
import { IconTag, ShiftTag } from "@/components/Badge";
import { SHIFT_CODE_OF, SHIFT_NAME_LABEL, type ShiftName } from "@/lib/domain/recordingSlot";
import { formatDate } from "@/lib/domain/format";
import { DayText } from "@/components/DateText";

export type { LogRow };

// every ledger stage the log can carry — production depts + the tracker-only Delivered
const LOG_DEPTS = [...DEPTS, DELIVERED_STAGE];

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const itemText = (item: string) => (item === LV_ITEM ? "Panel" : isLvPartItem(item) ? lvItemLabel(item) : item);
const COLS: SheetCols<LogRow> = {
  date: { get: (r) => r.date, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
  shift: { get: (r) => r.shift, text: (v) => (v === "day" || v === "night" ? SHIFT_NAME_LABEL[v] : "") },
  dept: { get: (r) => r.dept, text: (v) => (typeof v === "string" ? deptLabel(v) : "") },
  bom: (r) => r.bom,
  mo: (r) => r.mo,
  item: { get: (r) => r.item, text: (v) => (typeof v === "string" ? itemText(v) : "") },
  qty: (r) => r.qty,
  source: (r) => r.source,
  by: (r) => r.createdBy,
};

/** The form's value for a row's shift: its code, or "none". */
const shiftValue = (shift: ShiftName | null) => (shift ? SHIFT_CODE_OF[shift] : "none");
const SHIFT_OPTIONS = [["S9", "Day"], ["S11", "Night"], ["none", "No shift"]] as const;

// A factory day (Cairo) offset from today — the log's exact-day presets.
// 0 = today (what has been recorded so far), -1 = yesterday (the last whole
// recorded day). The rows are dated with the factory day the pieces were
// made on: the night shift's, typed the next morning, are the day before's
// (lib/domain/recordingSlot.ts).
function dayISO(offset: number): string {
  return addDaysISO(factoryDayISO(new Date()), offset);
}

export function HandoverLog({ rows, editableDepts = [], soi, line = "TR", head }: {
  rows: LogRow[];
  editableDepts?: string[];
  /** Whose log this is — the transformers' departments and components, or the panels' stages. */
  line?: ProductLine;
  /** First in the filter bar: the page's Transformers | LV Panels switch. */
  head?: React.ReactNode;
  soi?: SoiLookup;
}) {
  const canEditRow = (r: LogRow) => editableDepts.includes(r.dept);
  const [editing, setEditing] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const [date, setDate] = useState("");
  const [shift, setShift] = useState("none");
  const [rowErr, setRowErr] = useState<Record<number, string>>({});
  const [pending, startTransition] = useTransition();

  // bulk actions: tick rows, then re-date them all or delete them all
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkDate, setBulkDate] = useState("");
  const [bulkShift, setBulkShift] = useState("");
  const [bulkMsg, setBulkMsg] = useState("");
  // a delete or an edit that went through with something to know
  const [notice, setNotice] = useState("");
  // the entry whose history is open
  const [historyOf, setHistoryOf] = useState<LogRow | null>(null);

  // filters — survive navigating away and back (sessionStorage per tab)
  const [q, setQ] = useSavedFilter("log.q");
  const [dept, setDept] = useSavedFilter("log.dept");
  const [item, setItem] = useSavedFilter("log.item");
  const [from, setFrom] = useSavedFilter("log.from");
  const [to, setTo] = useSavedFilter("log.to");
  // default window: the log opens on the LAST 3 recorded days, not everything —
  // presets and the custom range below widen it
  const [period, setPeriod] = useSavedFilter("log.period", "3");
  // today, computed once (impure Date only in the lazy initializer)
  const [tISO] = useState(() => dayISO(0));
  // the days on screen: a range picked on the slicer, else the saved quick
  // window ("t" today, "y" yesterday, or the last N days — 3 by default)
  const range = useMemo(() => {
    if (from || to) return { from: from || to, to: to || from };
    if (period === "t") return { from: tISO, to: tISO };
    if (period === "y") { const y = addDaysISO(tISO, -1); return { from: y, to: y }; }
    return { from: addDaysISO(tISO, -((Number(period) || 3) - 1)), to: tISO };
  }, [from, to, period, tISO]);
  const pickRange = (f: string | null, t: string | null) => { setFrom(f ?? ""); setTo(t ?? ""); setPeriod(""); };
  const loggedDays = useMemo(() => [...new Set(rows.map((r) => r.date))].sort(), [rows]);
  const filtered = useMemo(
    () => filterLogRows(rows, { q, dept, item, from: range.from, to: range.to }),
    [rows, q, dept, item, range]
  );
  // with no row in the days on screen: the last day that holds a row the other
  // filters keep — where "Show that day" leads; null when they keep none
  const lastMatch = useMemo(
    () => (filtered.length > 0 ? null : filterLogRows(rows, { q, dept, item, from: "", to: "" }).reduce<string | null>((d, r) => (d === null || r.date > d ? r.date : d), null)),
    [filtered.length, rows, q, dept, item]
  );
  const sheet = useSheet(filtered, COLS);

  const hasActive = !!(q || dept || item || from || to || period !== "3");
  const reset = () => { setQ(""); setDept(""); setItem(""); setFrom(""); setTo(""); setPeriod("3"); };

  // only VISIBLE selected rows count (hiding a row by filtering un-selects it
  // effectively — nothing off-screen ever gets re-dated by surprise)
  const editableVisible = useMemo(() => sheet.rows.filter((r) => canEditRow(r)), [sheet.rows, editableDepts]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedVisible = useMemo(() => editableVisible.filter((r) => selected.has(r.id)).map((r) => r.id), [editableVisible, selected]);
  const allVisibleSelected = editableVisible.length > 0 && selectedVisible.length === editableVisible.length;

  // shift-click ticks everything between the last tick and this one — thirty
  // rows of one wrong import are a range, not thirty clicks
  const lastTicked = useRef<number | null>(null);
  const toggleRow = (id: number, shift = false) => {
    const anchor = lastTicked.current;
    lastTicked.current = id;
    setSelected((s) => {
      const n = new Set(s);
      if (shift && anchor !== null && anchor !== id) {
        const order = editableVisible.map((r) => r.id);
        const a = order.indexOf(anchor);
        const b = order.indexOf(id);
        if (a >= 0 && b >= 0) {
          const on = !n.has(id); // the clicked row decides: tick the range, or clear it
          for (const rid of order.slice(Math.min(a, b), Math.max(a, b) + 1)) {
            if (on) n.add(rid);
            else n.delete(rid);
          }
          return n;
        }
      }
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const toggleAll = () =>
    setSelected(allVisibleSelected ? new Set() : new Set(editableVisible.map((r) => r.id)));

  /** Delete every ticked row in one go. The server judges the batch as a
   *  batch, so rows that only break the chain individually (a cut row and the
   *  weld row it fed) go together; anything it refuses leaves all of them. */
  function deleteSelected() {
    const n = selectedVisible.length;
    if (n === 0) return;
    if (!confirm(`Delete ${n} record${n === 1 ? "" : "s"} permanently?\n\nTheir quantities return to the pending balance on every screen. This cannot be undone.`)) return;
    const fd = new FormData();
    fd.set("ids", selectedVisible.join(","));
    setBulkMsg("");
    startTransition(async () => {
      // A rejected action stays a message on the bar — thrown, it would replace
      // the whole log with the route's error page and claim nothing changed.
      try {
        const r = await bulkDeleteHandover(fd);
        if (r.ok) {
          setSelected(new Set());
          setNotice(r.notice ?? "");
        } else {
          setBulkMsg(r.error ?? "Failed");
        }
      } catch {
        setBulkMsg(SAVE_UNCONFIRMED);
      }
    });
  }

  /** Put every ticked row on one shift — the correction for a morning whose
   *  records were the day people's own, or a night's that came in late. */
  function applyBulkShift() {
    if (!bulkShift || selectedVisible.length === 0) return;
    const fd = new FormData();
    fd.set("ids", selectedVisible.join(","));
    fd.set("shift", bulkShift);
    setBulkMsg("");
    startTransition(async () => {
      try {
        const r = await bulkSetHandoverShift(fd);
        if (r.ok) {
          setSelected(new Set());
          setBulkShift("");
        } else {
          setBulkMsg(r.error ?? "Failed");
        }
      } catch {
        setBulkMsg(SAVE_UNCONFIRMED);
      }
    });
  }

  function applyBulkDate() {
    if (!bulkDate || selectedVisible.length === 0) return;
    if (!confirm(`Change the date of ${selectedVisible.length} record(s) to ${bulkDate}?`)) return;
    const fd = new FormData();
    fd.set("ids", selectedVisible.join(","));
    fd.set("date", bulkDate);
    setBulkMsg("");
    startTransition(async () => {
      try {
        const r = await bulkSetHandoverDate(fd);
        if (r.ok) {
          setSelected(new Set());
          setBulkDate("");
        } else {
          setBulkMsg(r.error ?? "Failed");
        }
      } catch {
        setBulkMsg(SAVE_UNCONFIRMED);
      }
    });
  }

  function save(id: number) {
    const fd = new FormData();
    fd.set("id", String(id));
    fd.set("qty", qty);
    fd.set("date", date);
    fd.set("shift", shift);
    startTransition(async () => {
      try {
        const r = await updateHandover(fd);
        if (r.ok) {
          setEditing(null);
          setRowErr((s) => ({ ...s, [id]: "" }));
          setNotice(r.notice ?? "");
        } else {
          setRowErr((s) => ({ ...s, [id]: r.error ?? "Failed" }));
        }
      } catch {
        setRowErr((s) => ({ ...s, [id]: SAVE_UNCONFIRMED }));
      }
    });
  }
  function remove(id: number) {
    if (!confirm("Delete this record permanently? Its quantity will return to the pending balance on every screen.")) return;
    const fd = new FormData();
    fd.set("id", String(id));
    startTransition(async () => {
      try {
        const r = await deleteHandover(fd);
        if (r.ok) {
          setRowErr((s) => ({ ...s, [id]: "" }));
          setNotice(r.notice ?? "");
        } else {
          setRowErr((s) => ({ ...s, [id]: r.error ?? "Failed" }));
        }
      } catch {
        setRowErr((s) => ({ ...s, [id]: SAVE_UNCONFIRMED }));
      }
    });
  }

  return (
    <>
      <FilterBar
        count={sheet.rows.length} total={rows.length} onReset={reset} hasActive={hasActive}
        head={
          <>
            {head}
            {/* the period sits in the bar with the other filters */}
            <DateSlicer
              inline mode="range" from={range.from} to={range.to} min={[loggedDays[0] ?? tISO, addDaysISO(tISO, -60)].sort()[0]} max={tISO}
              presets={slicerPresets(["today", "yesterday", "last3", "last7", "thisMonth", "lastMonth", "last30"], tISO)}
              marks={loggedDays} onChange={pickRange}
            />
          </>
        }
      >
        <SearchBox value={q} onChange={setQ} placeholder="Search BOM or MO…" settle />
        <SelectFilter label={line === "LV" ? "Stage" : "Dept"} value={dept} onChange={setDept} options={(line === "LV" ? [...LV_STEPS] : LOG_DEPTS).map((d) => ({ value: d, label: deptLabel(d) }))} />
        {line !== "LV" && <SelectFilter label="Item" value={item} onChange={setItem} options={ITEMS.map((i) => ({ value: i, label: i }))} />}
      </FilterBar>

      {notice && (
        <div className="no-print flex flex-wrap items-center gap-2.5 bg-warn-bg text-warn-fg rounded-md px-3 py-2 mb-3 text-sm font-semibold" role="status">
          <span className="flex-1 min-w-0">{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="btn btn-ghost btn-sm">Dismiss</button>
        </div>
      )}

      {/* bulk re-date bar — appears once rows are ticked */}
      {selectedVisible.length > 0 && (
        <div className="no-print flex flex-wrap items-center gap-2.5 bg-brand-light/70 border rounded-xl px-3.5 py-2.5 mb-3 text-sm" style={{ borderColor: "color-mix(in srgb, var(--brand) 40%, transparent)" }}>
          <b className="tabnum">{selectedVisible.length}</b> record{selectedVisible.length === 1 ? "" : "s"} selected
          <label className="inline-flex items-center gap-1.5">
            <span className="text-muted text-[11px] font-bold uppercase tracking-wide">New date</span>
            <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} className="ctl" disabled={pending} />
          </label>
          <button type="button" onClick={applyBulkDate} disabled={pending || !bulkDate} className="btn btn-primary btn-sm">
            {pending ? "Applying…" : "Apply to all"}
          </button>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-muted text-[11px] font-bold uppercase tracking-wide">Shift</span>
            <select value={bulkShift} onChange={(e) => setBulkShift(e.target.value)} className="ctl" disabled={pending}>
              <option value="">Choose…</option>
              {SHIFT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <button type="button" onClick={applyBulkShift} disabled={pending || !bulkShift} className="btn btn-secondary btn-sm">
            {pending ? "Applying…" : "Set shift"}
          </button>
          <button type="button" onClick={() => { setSelected(new Set()); setBulkMsg(""); }} className="btn btn-ghost btn-sm">
            Clear selection
          </button>
          {/* the one destructive button on the bar sits apart from the date
              controls, so a stray click lands on nothing */}
          <button
            type="button"
            onClick={deleteSelected}
            disabled={pending}
            className="btn btn-sm btn-danger ms-auto"
            title="Delete the ticked records permanently — their quantities return to the pending balance everywhere"
          >
            <Trash2 size={13} aria-hidden /> Delete {selectedVisible.length} selected
          </button>
          {bulkMsg && <span className="order-last w-full text-xs font-semibold text-bad-fg">{bulkMsg}</span>}
        </div>
      )}

      <TableFrame sheet={sheet} className="bg-surface border rounded-xl">
        <table className="table-cards w-full text-sm border-collapse">
          <thead>
            <tr className="bg-brand-fill text-white text-left">
              <th className="p-2 no-print w-8 text-center">
                {editableVisible.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAll}
                    title="Select all visible rows you can edit"
                    className="cursor-pointer"
                  />
                )}
              </th>
              <th className="p-2">Date<SheetButton col="date" name="Date" /></th>
              <th className="p-2 text-center" title="The shift the pieces were made on, by the time the record was typed — the plant's recording windows (Admin → Settings)">Shift<SheetButton col="shift" name="Shift" /></th>
              <th className="p-2">Dept<SheetButton col="dept" name="Department" /></th>
              <th className="p-2">BOM<SheetButton col="bom" name="BOM" /></th>
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2" title="Sales order item">SOI</th>
              <th className="p-2 text-center">Item<SheetButton col="item" name="Item" /></th>
              <th className="p-2 text-center">Qty<SheetButton col="qty" name="Qty" /></th>
              <th className="p-2">Source<SheetButton col="source" name="Source" /></th>
              <th className="p-2">By<SheetButton col="by" name="By" /></th>
              <th className="p-2 no-print"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={12}>
                {rows.length === 0 ? (
                  <TableEmpty title="No records yet" hint="What the floor records on the Plan Tracker and the worklists lands here, entry by entry." action={<PageLink href={trackerHref(0, undefined, line)}>Open the Plan Tracker</PageLink>} />
                ) : (
                  <TableEmpty
                    filtered
                    title={lastMatch ? "No row in these days" : "No row matches the filters"}
                    // the log opens on its last few days: say where the rows are when those days hold none
                    hint={lastMatch ? `The last row${q || dept || item ? " the filters keep" : ""} was recorded on ${formatDate(lastMatch)}.` : undefined}
                    action={<>
                      {lastMatch && <button type="button" className="btn btn-sm btn-secondary" onClick={() => pickRange(lastMatch, lastMatch)}>Show {formatDate(lastMatch)}</button>}
                      {hasActive && <button type="button" className="btn btn-sm btn-ghost" onClick={reset}>Clear the filters</button>}
                    </>}
                  />
                )}
              </EmptyRow>
            )}
            {sheet.rows.map((r, i) => (
              <tr key={r.id} className={`${i % 2 ? "bg-zebra" : ""} ${selected.has(r.id) ? "!bg-brand-light/50" : ""}`}>
                <td className="p-2 no-print text-center">
                  {canEditRow(r) && (
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      // the shift key rides on the click behind the change —
                      // preventing the click instead would leave React's
                      // controlled box out of step with the range
                      onChange={(e) => toggleRow(r.id, (e.nativeEvent as MouseEvent).shiftKey)}
                      title="Tick to select · Shift-click to select a range"
                      className="cursor-pointer"
                    />
                  )}
                </td>
                <td className="p-2 whitespace-nowrap">
                  {editing === r.id ? (
                    <input type="date" defaultValue={r.date} onChange={(e) => setDate(e.target.value)} className="border rounded px-1 py-0.5 text-xs" />
                  ) : (
                    <DayText day={r.date} />
                  )}
                </td>
                <td className="p-2 text-center">
                  {editing === r.id && r.dept !== DELIVERED_STAGE ? (
                    <select defaultValue={shiftValue(r.shift)} onChange={(e) => setShift(e.target.value)} className="border rounded px-1 py-0.5 text-xs" aria-label="Shift">
                      {SHIFT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  ) : (
                    <ShiftTag shift={r.shift} />
                  )}
                </td>
                <td className="p-2">{deptLabel(r.dept)}</td>
                {/* the BOM, the MO and the SOI each open the Plan Tracker searched for it */}
                <td className="p-2 font-bold whitespace-nowrap">
                  <OrderLink bom={r.bom} line={line} />
                  {r.bomRaw && r.bomRaw !== r.bom && (
                    <IconTag kind="fixed" className="ml-1" title={`Corrected from ${r.bomRaw}`} />
                  )}
                </td>
                <td className="p-2 text-xs whitespace-nowrap text-muted">{r.mo ? <OrderLink mo={r.mo} line={line} /> : "—"}</td>
                <td className="p-2 whitespace-nowrap"><Soi soi={soiOf(soi, r.mo, r.bom)} link line={line} /></td>
                <td className="p-2 text-center font-bold">{r.item === LV_ITEM ? <span title="An LV panel — one item through its stages (or a whole meter box / USS panel: every part at once)">Panel</span> : isLvPartItem(r.item) ? <span className="whitespace-nowrap" title="A meter box part — each part is worked and recorded on its own">{lvItemLabel(r.item)}</span> : r.item}</td>
                <td className="p-2 text-center font-bold tabnum">
                  {editing === r.id ? (
                    <input type="number" min={0} defaultValue={r.qty} onChange={(e) => setQty(e.target.value)} className="w-16 border rounded px-1 py-0.5" autoFocus />
                  ) : (
                    r.qty
                  )}
                </td>
                <td className="p-2 text-xs text-muted">{r.source}</td>
                <td className="p-2 text-xs whitespace-nowrap">{r.createdBy ?? <span className="text-muted">—</span>}</td>
                <td className="p-2 no-print text-right">
                  <span className="whitespace-nowrap">
                    {editing === r.id ? (
                      <span className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => save(r.id)} disabled={pending} className="btn btn-primary btn-sm">Save</button>
                        <button type="button" onClick={() => { setEditing(null); setRowErr((s) => ({ ...s, [r.id]: "" })); }} className="btn btn-ghost btn-sm">Cancel</button>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5">
                        <button type="button" onClick={() => setHistoryOf(r)} className="icon-btn" title="History" aria-label="History of this entry"><History size={14} /></button>
                        {canEditRow(r) && <>
                        <button type="button" onClick={() => { setEditing(r.id); setQty(String(r.qty)); setDate(r.date); setShift(shiftValue(r.shift)); }} className="icon-btn" title="Edit" aria-label="Edit this entry"><Pencil size={14} /></button>
                        <button type="button" onClick={() => remove(r.id)} disabled={pending} className="icon-btn icon-btn-danger" title="Delete" aria-label="Delete this entry"><Trash2 size={14} /></button>
                        </>}
                      </span>
                    )}
                  </span>
                  {rowErr[r.id] && <div className="text-[11px] text-bad-fg mt-0.5 max-w-72 whitespace-normal text-left">{rowErr[r.id]}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {historyOf && (
        <HistoryModal
          title={`${historyOf.mo ?? historyOf.bom} ${historyOf.item} · ${deptLabel(historyOf.dept)}`}
          query={`table=HandoverEntry&id=${historyOf.id}`}
          onClose={() => setHistoryOf(null)}
        />
      )}
    </>
  );
}

export { toISODate };
