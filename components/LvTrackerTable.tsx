"use client";

import { groupAchievement } from "@/lib/domain/achievement";
import { groupByBomInFillOrder } from "@/lib/domain/sheetOrder";
import { MonthPill, planMonthOf } from "@/components/MonthPill";
import { LineSwitch } from "@/components/LineSwitch";
import { traceHref } from "@/lib/domain/links";
import { Fragment, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { X, Check, ChevronRight, Circle, CircleDot, CornerDownRight, Pause, PencilLine, PencilRuler, Play, RotateCcw, History, Search, Star, EyeOff } from "lucide-react";
import { BomPrepModal, BomPrepTag } from "@/components/BomPrepPopup";
import { BOM_PREP_WORDS, bomPrepKey, isBomPrepFilter, matchesPrepFilter, prepFilterOptions, prepStateOf, type BomPrepFilter, type BomPrepMark, type BomPrepState } from "@/lib/domain/bomPrep";
import { SearchBox, SelectFilter, FilterSelect, FilterBar, IconToggle, CloseoutPick, MoreFilters, useSavedFilter, useFiltersFromAddress } from "@/components/FilterControls";
import { STAGE_ICON } from "@/components/icons";
import { useClosedRows } from "@/components/useSetParam";
import { Num, Soi } from "@/components/ui";
import { RING_GRID, RingCard } from "@/components/ProgressRing";
import { TrackerScope, type TrackerFilter } from "@/components/TrackerScope";
import { SheetButton, useConfirm, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { PageLink } from "@/components/PageLink";
import { IconTag } from "@/components/Badge";
import { AchCell, BOM_W, BOM_W_ALONE, FoldButton, HOLD_EDGE, HOLD_TINT, HoldMark, CloseoutCell, REQ_W, RowMark, StatusCell, groupStatusWords, meterStyle, stageState, stageWords, stickAt, useColumns } from "@/components/TrackerColumns";
import { recordLvTotal, setMeterBoxKind } from "@/app/lv/actions";
import { ShiftPicker, withShift } from "@/components/ShiftPicker";
import { SHIFT_REQUIRED } from "@/lib/domain/recordingSlot";
import { setOrderHold, setOrderPriority, setOrderStatus } from "@/app/orders/actions";
import { HOLD_LOCKED, groupHoldWords, holdLabel } from "@/lib/domain/hold";
import { HistoryModal } from "@/components/HistoryModal";
import { OrderEditModal } from "@/components/OrderEditModal";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { LV_ITEM, LV_DELIVERED, LV_PRESS, LV_STAGES, LV_FAMILIES, LV_FAMILY_LABEL, LV_STAGE_LABEL, LV_STAGE_SHORT, lvComplete, lvFloorRecordedWords, lvStageOf, type LvMakeStep, type LvStep } from "@/lib/domain/lv";
import { PartPerBoxTag } from "@/components/PartPerBoxTag";
import { MB_KIND_LABEL, MB_KIND_TAG, mbKindOf, mbKindOfProduct, mbPartName, type MbPartState } from "@/lib/domain/meterBox";
import { filterLvTracker, lvDoneAt, lvStageStats, lvStagesOf, showsCloseoutColumns } from "@/lib/domain/trackerSummary";
import { lvBottleneck } from "@/lib/domain/trackerView";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import type { LvTrackerRow } from "@/lib/server/lvTracker";
import type { SheetCols } from "@/lib/domain/sheet";
import { NO_WEEK, comparePlanWeek, planWeekOptions } from "@/lib/domain/planWeek";

/** The heads sort and filter the rows like a spreadsheet's (components/SheetHead.tsx):
 *  a column per field, one per stage, the ERP closings, Left and %. */
const SHEET_COLS: SheetCols<LvTrackerRow> = {
  mo: (r) => r.mo,
  soi: (r) => r.soi,
  customer: (r) => r.customer,
  bom: (r) => r.bom,
  product: (r) => r.product,
  sec: (r) => r.secItem,
  week: (r) => r.planWeek,
  required: (r) => r.state.required,
  ...Object.fromEntries(LV_STAGES.map((st) => [`stage:${st}`, (r: LvTrackerRow) => lvStageOf(r.state, st)])),
  closeout: (r) => r.closeoutClosed ?? null,
  left: (r) => r.remaining,
  pct: { get: (r) => r.achievement, text: (v) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "") },
  status: (r) => (r.status === "closed" ? "Closed" : r.hold.onHold ? "On hold" : "Open"),
};

// The Plan Tracker's LV PANELS side.
//
// A panel is one thing that passes four stages in order, so its row is four
// cells — punched, bent, painted — where a transformer's
// is a grid. The cells record the way the transformer tracker's do: click,
// type the NEW total, the difference lands in today's daily log; a merged
// BOM row spreads a total over its MOs in order and shows which before it
// is saved. Same ledger, same corrections, same guard. It reads the way the
// transformer sheet does, too: frozen identifiers, quiet stage states, the
// stage holding an order back outlined, and each person's own columns.
//
// A Double or Single meter box (and a USS panel: skid + case) is made part by part: its row is the box —
// where its slowest part stands, recorded whole (every part at once) — and
// opens, like a merged BOM, into its eight parts, each recorded on its own.
// The box assembly and the bottom cover are pressed after their punch: they
// carry a figure in the Press column, right after Punch, each typed on its
// own; every other part, and a panel or a whole box, has nothing to press —
// its Press cell is hatched.
//
// What belongs together is framed (app/globals.css, "the Cascade's frames"):
// an opened BOM with its MOs, and inside it — or on its own — an order
// opened into its parts.


/** The frozen identifiers' widths — whichever of MO, SOI and Customer are
 *  shown, then BoM (wide enough for the longest code on the sheet, wider
 *  still when MO is hidden: it then carries the marks), then Required. */
const ID_W: Record<"mo" | "soi" | "customer", number> = { mo: 12.5, soi: 6.75, customer: 7.5 };
const BOM_W_MAX = 16;
/** A BoM code's room in rem: its characters (bold 12px, about half a rem
 *  each) plus the cell's padding — never narrower than the column's floor,
 *  never past its ceiling. */
const bomWidth = (boms: readonly string[], floor: number) => Math.min(BOM_W_MAX, Math.max(floor, 1.5 + Math.max(0, ...boms.map((b) => b.length)) * 0.5));

/** The sheet's optional columns. MO, SOI and Customer fold away behind
 *  BoM's arrow, Product and SEC Item behind Required's, Left behind %'s; the
 *  rest always draw — the table head's own chooser hides any column. BoM
 *  always shows. */
type ColKey = "mo" | "soi" | "customer" | "product" | "sec" | "week" | "required" | "left" | "pct" | "status";
const COL_KEYS: ColKey[] = ["mo", "soi", "customer", "product", "sec", "week", "required", "left", "pct", "status"];
/** What a first visit shows: BoM, the plan's Week, Required, the stages, %, Status. */
const DEFAULT_COLS: ColKey[] = ["week", "required", "pct", "status"];
const ID_GROUP: ColKey[] = ["mo", "soi", "customer"];
const SPEC_GROUP: ColKey[] = ["product", "sec", "week"];
const SUMMARY_GROUP: ColKey[] = ["left"];
/** No arrow folds these: an older save that hid them is read as shown. */
const ALWAYS_COLS: ColKey[] = ["required", "pct", "status"];

type MenuTarget = { kind: "mo"; row: LvTrackerRow } | { kind: "group"; bom: string; members: LvTrackerRow[] };

export function LvTrackerTable({ rows, hasClosed, closedTotal, canStatus, canPriority = false, prefs = {}, head, seeCloseout = true, canEdit = false, prepMarks = {}, canPrep = false, barTools = null, editableStages = [] }: {
  /** The filter bar's tools: "Read a photo" and the daily report's upload, for whom they are open. */
  barTools?: React.ReactNode;
  /** The stages this person types here — every one for whom holds the Plan
   *  Tracker's own key (tracker.editAll); none otherwise: each stage is recorded on its Floor page. */
  editableStages?: LvStep[];
  /** Each BOM's drawing & nesting mark, by its key (lib/domain/bomPrep.ts) — a BOM with none is left out. */
  prepMarks?: Record<string, BomPrepMark>;
  /** lv.prep: may mark a BOM's drawing & nesting. */
  canPrep?: boolean;
  /** The Closed column, switched off per account on Users & Permissions
   *  (lib/domain/tabs.ts — TRACKER_PARTS). */
  seeCloseout?: boolean;
  /** The account may open "Edit order" — the one place an order's data, its Required and its
   *  Closed (Odoo) quantities are edited (components/OrderEditModal.tsx). */
  canEdit?: boolean;
  rows: LvTrackerRow[];
  /** Whether `rows` carries the closed orders too (asked for with ?closed=1). */
  hasClosed: boolean;
  /** How many closed orders there are, sent or not. */
  closedTotal: number;
  canStatus: boolean;
  /** The panels' priority flag (lv.priority). */
  canPriority?: boolean;
  /** This account's saved view settings (the folded columns). */
  prefs?: UserPrefs;
  /** The page head — inside the sheet so only the table scrolls. */
  head?: React.ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  // the stage cell being typed, its figure and what the server said of it
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editVal, setEditVal] = useState("");
  const [cellErr, setCellErr] = useState("");
  // the row's right-click menu — hold, close, trace; the next action is one more entry
  const rowMenu = useContextMenu<MenuTarget>();
  const [confirmIt, confirmDialog] = useConfirm();
  const [q, setQ] = useSavedFilter("lvtracker.q");
  const [product, setProduct] = useSavedFilter("lvtracker.product");
  const [family, setFamily] = useSavedFilter("lvtracker.family");
  const [status, setStatus] = useSavedFilter("lvtracker.status");
  const closedLoading = useClosedRows(status, hasClosed);
  const [month, setMonth] = useSavedFilter("lvtracker.month");
  // the plan's week of the month (the sheet's WEEK column)
  const [week, setWeek] = useSavedFilter("lvtracker.week");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  // the meter boxes opened into their parts
  const [openParts, setOpenParts] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  // the sheet each person keeps on their account: the columns opened or
  // folded from their heads (any column hides from the head's chooser)
  const cols = useColumns("lvtracker:cols", prefs["lvtracker:cols"], DEFAULT_COLS, undefined, ALWAYS_COLS);
  const show = cols.isOn;
  // the Dept filter, as on the transformers' sheet: only the picked stages'
  // columns (Press rides with Punching), the cards with them; Closed is one
  // more pick. Hide finished leaves out the orders through the picked stages
  // in full — painted in full with none picked.
  const [stagePick, setStagePick] = useSavedFilter("lvtracker.deptStage");
  const picked = useMemo(() => lvStagesOf(stagePick), [stagePick]);
  const stages = picked.length > 0 ? picked : LV_STAGES;
  // the Weld column (read only) rides with Bending, where the sheet's plans carry a Weld cell
  const anyWeld = useMemo(() => rows.some((r) => r.state.weld !== undefined), [rows]);
  const showWeld = stages.includes("Bending") && anyWeld;
  const [closeoutSaved, setCloseoutPick] = useSavedFilter("lvtracker.closeoutCol");
  const closeoutPicked = seeCloseout && closeoutSaved === "1";
  const showCloseout = showsCloseoutColumns(seeCloseout, picked.length > 0 || closeoutPicked, closeoutPicked);
  const [hideDoneSaved, setHideDone] = useSavedFilter("lvtracker.hideDone");
  const hideDone = hideDoneSaved === "1";
  const toggleStage = (v: string) => {
    const sel = new Set(picked as string[]);
    if (sel.has(v)) sel.delete(v); else sel.add(v);
    setStagePick(LV_STAGES.filter((x) => sel.has(x)).join(","));
  };
  const moOn = show("mo");
  const idLayout = (() => {
    let left = 0;
    const at: Partial<Record<"mo" | "soi" | "customer" | "bom", React.CSSProperties>> = {};
    for (const k of ["mo", "soi", "customer"] as const) {
      if (!show(k)) continue;
      at[k] = stickAt(left, ID_W[k]);
      left += ID_W[k];
    }
    const bomW = bomWidth(rows.map((r) => r.bom), moOn ? BOM_W : BOM_W_ALONE);
    at.bom = stickAt(left, bomW);
    left += bomW;
    return { at, req: stickAt(left, REQ_W) };
  })();
  const tableCols = 1 + COL_KEYS.filter(show).length + stages.length + (stages.includes("Punching") ? 1 : 0) + (showWeld ? 1 : 0) + (showCloseout ? 1 : 0); // + Press, Weld, Close-out

  // the products of the picked plan only — a meter box type is no panel's
  const products = useMemo(
    () => [...new Set(rows.filter((r) => !family || r.family === (family === "PNL" ? "" : family)).map((r) => r.product ?? ""))].filter(Boolean).sort(),
    [rows, family]
  );
  // "September 2026" → a sortable key, newest month first in the picker
  const monthKey = (label: string) => {
    const m = /^([A-Za-z]+)\s+(\d{4})$/.exec(label);
    const idx = m ? ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].indexOf(m[1].toLowerCase()) : -1;
    return m && idx >= 0 ? Number(m[2]) * 12 + idx : -1;
  };
  const months = useMemo(() => {
    const seen = new Set<string>();
    for (const r of rows) for (const m of r.months) seen.add(m);
    // a saved month whose orders are all closed keeps its option
    if (month) seen.add(month);
    return [...seen].sort((a, b) => monthKey(b) - monthKey(a));
  }, [rows, month]);

  // the weeks the plan puts the orders in — a saved pick keeps its option
  const weeks = useMemo(() => {
    const opts = planWeekOptions(rows.map((r) => r.planWeek));
    return week && !opts.some((o) => o.value === week) ? [...opts, { value: week, label: week === NO_WEEK ? "No week" : week }] : opts;
  }, [rows, week]);
  const weekLabel = weeks.find((o) => o.value === week)?.label ?? week;

  // the line's plans present — the panels' and the meter boxes'
  const families = useMemo(() => LV_FAMILIES.filter((f) => rows.some((r) => r.family === f)), [rows]);

  const beforePrep = useMemo(
    () => {
      const base = filterLvTracker(rows, { q, month, family, product, status, week });
      return hideDone ? base.filter((r) => !lvDoneAt(r.state, picked)) : base;
    },
    [rows, q, month, family, product, status, week, hideDone, picked]
  );
  // the drawing & nesting filter: the orders whose BOM is at the picked mark
  const [prepSaved, setPrepFilter] = useSavedFilter("lvtracker.prep");
  // a link that names filters (the Dashboard's) opens the sheet on exactly those
  useFiltersFromAddress({ q: setQ, month: setMonth, status: setStatus, family: setFamily, product: setProduct, week: setWeek, stage: setStagePick, hideDone: setHideDone, prep: setPrepFilter });
  const prepFilter: BomPrepFilter = isBomPrepFilter(prepSaved) ? prepSaved : "";
  const prepCounts = useMemo(() => {
    const n: Record<BomPrepState, number> = { none: 0, drawing: 0, nesting: 0 };
    for (const r of beforePrep) n[prepStateOf(prepMarks, r.bom)] += 1;
    return n;
  }, [beforePrep, prepMarks]);
  const filtered = useMemo(
    () => (prepFilter === "" ? beforePrep : beforePrep.filter((r) => matchesPrepFilter(prepStateOf(prepMarks, r.bom), prepFilter))),
    [beforePrep, prepFilter, prepMarks]
  );
  // the BOM whose drawing & nesting popup is open (from a row's menu)
  const [prepOf, setPrepOf] = useState<string | null>(null);
  const prepTag = (bom: string) => <BomPrepTag line="LV" bom={bom} mark={prepMarks[bomPrepKey(bom)]} canMark={canPrep} />;

  const resetFilters = () => { setQ(""); setProduct(""); setFamily(""); setStatus(""); setMonth(""); setWeek(""); setStagePick(""); setCloseoutPick(""); setHideDone(""); setPrepFilter(""); };
  const activeFilters: TrackerFilter[] = [];
  if (q) activeFilters.push({ key: "q", label: "Search", value: q, onClear: () => setQ("") });
  if (month) activeFilters.push({ key: "month", label: "Plan month", value: month, onClear: () => setMonth("") });
  if (week) activeFilters.push({ key: "week", label: "Week", value: weekLabel, onClear: () => setWeek("") });
  if (family) activeFilters.push({ key: "family", label: "Plan", value: family === "MB" ? "Meter boxes" : "LV panels", onClear: () => setFamily("") });
  if (product) activeFilters.push({ key: "product", label: "Product", value: product, onClear: () => setProduct("") });
  if (status && status !== "open") activeFilters.push({ key: "status", label: "Status", value: status === "hold" ? "On hold" : status === "closed" ? "Closed" : "All", onClear: () => setStatus("") });
  for (const st of picked) activeFilters.push({ key: st, label: "Dept", value: LV_STAGE_LABEL[st], onClear: () => toggleStage(st) });
  if (closeoutPicked) activeFilters.push({ key: "closeout", label: "Dept", value: "Closed", onClear: () => setCloseoutPick("") });
  if (prepFilter) activeFilters.push({ key: "prep", label: "Drawing", value: prepFilterOptions(prepCounts).find((o) => o.value === prepFilter)?.label.replace(/ \(\d+\)$/, "") ?? "", onClear: () => setPrepFilter("") });
  if (hideDone) activeFilters.push({ key: "hideDone", label: "Hide finished", value: picked.length ? picked.map((st) => LV_STAGE_LABEL[st]).join(", ") : "Painted", onClear: () => setHideDone("") });

  // The cards report exactly the orders currently shown in the table — the picked stages' alone.
  const cards = lvStageStats(filtered).filter((c) => stages.includes(c.stage));

  // shared BOMs: one summary row per BOM, expandable to its MOs — the way the
  // planner reads the transformer tracker
  // the heads' own sort and filter, on what the bar's filters leave; the
  // groups follow them, so a BoM with no row left disappears
  const sheet = useSheet(filtered, SHEET_COLS);
  const sheetRows = sheet.rows;
  // each group's MOs in the fill order, even under a head's sort
  const groups = useMemo(() => groupByBomInFillOrder(sheetRows, rows, planMonthOf), [sheetRows, rows]); // a group row never sums two plan months

  function run(fn: (fd: FormData) => Promise<{ ok: boolean; error?: string }>, fd: FormData, after?: () => void) {
    setMsg(null);
    startTransition(async () => {
      const res = await fn(fd);
      if (res.ok) after?.();
      else setMsg({ text: res.error ?? "Failed", ok: false });
    });
  }

  const orderLine = (r: LvTrackerRow) => `${r.mo} · ${r.bom}${r.customer ? ` · ${r.customer}` : ""} — ${r.state.required} pcs`;

  // every close names the orders first; a reopen just happens
  async function changeStatus(r: LvTrackerRow, next: "open" | "closed") {
    if (next === "closed") {
      const ok = await confirmIt({
        title: `Close order ${r.mo}?`,
        body: <>It drops out of the daily screens; you can reopen it any time.</>,
        items: [orderLine(r)],
        confirmLabel: "Close order",
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mo", r.mo);
    fd.set("status", next);
    run(setOrderStatus, fd);
  }

  async function changeGroupStatus(bom: string, members: LvTrackerRow[], next: "open" | "closed") {
    if (members.length === 0) return;
    if (next === "closed") {
      const ok = await confirmIt({
        title: `Close ${members.length} order${members.length === 1 ? "" : "s"} of ${bom}?`,
        body: <>They drop out of the daily screens; you can reopen any of them any time.</>,
        items: members.map(orderLine),
        confirmLabel: `Close ${members.length}`,
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mos", members.map((m) => m.mo).join(","));
    fd.set("status", next);
    run(setOrderStatus, fd);
  }

  const toggleGroup = (bom: string) => setOpenGroups((s) => { const n = new Set(s); if (n.has(bom)) n.delete(bom); else n.add(bom); return n; });
  const toggleParts = (mo: string) => setOpenParts((s) => { const n = new Set(s); if (n.has(mo)) n.delete(mo); else n.add(mo); return n; });

  /** One stage cell — a single MO's, a part's or a merged BOM row's. It only
   *  reads: every panel stage is recorded on its Floor page. */
  function cell(key: string, value: number, target: number, look: { held: boolean; urgent: boolean; bottleneck?: boolean; whole?: boolean; slowest?: number; groupHold?: string }, stage: LvStep, save?: (total: string) => void) {
    const editing = editKey === key;
    // on hold: its cells take no total until the hold is released
    const editable = !!save && editableStages.includes(stage) && !look.held;
    const state = stageState(value, target, look.held);
    const meter = editing ? undefined : meterStyle(value, target);
    const page = stage === LV_DELIVERED ? null : lvFloorRecordedWords(stage as LvMakeStep);
    const words = `${LV_STAGE_LABEL[stage]}: ${stageWords(value, target)}${look.bottleneck ? " · the stage holding this order back" : ""}${look.slowest !== undefined ? ` · the average of its parts; the slowest part at ${look.slowest}` : look.whole ? " · the whole box: where its slowest part stands — a new total moves every part at once" : ""}${look.groupHold ? ` · ${look.groupHold}` : look.held ? ` · ${HOLD_LOCKED}` : ""}${page ? ` · ${page}` : ""}`;
    const added = editing && editVal !== "" ? Number(editVal) - value : 0;
    return (
      <td
        key={key}
        className={`stage-cell ${editable ? "stage-editable" : ""} ${state} ${meter ? "stage-meter" : ""} ${look.bottleneck ? "stage-bottleneck" : ""} p-1 text-center tabnum`}
        style={meter}
        title={editable ? undefined : words}
        onClick={editable ? (e) => e.stopPropagation() : undefined}
      >
        {editing ? (
          <span className="inline-flex flex-col items-center gap-0.5">
            <span className="inline-flex items-center gap-1">
              <input
                type="number" min={0} value={editVal} autoFocus disabled={pending} aria-label={`${LV_STAGE_LABEL[stage]} — the new total`}
                onChange={(e) => { setEditVal(e.target.value); setCellErr(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") save!(editVal); if (e.key === "Escape") setEditKey(null); }}
                className="w-16 border rounded-md px-1 py-0.5 text-center font-bold tabnum bg-surface text-foreground"
              />
              <button type="button" onClick={() => save!(editVal)} disabled={pending} className="text-ok-fg font-extrabold px-0.5" title="Save — the difference lands in today's Daily Log" aria-label="Save"><Check size={14} strokeWidth={3} aria-hidden /></button>
              <button type="button" onClick={() => setEditKey(null)} disabled={pending} className="text-muted px-0.5" title="Cancel" aria-label="Cancel"><X size={14} aria-hidden /></button>
            </span>
            {added !== 0 && !cellErr && <span className={`text-[11px] font-bold whitespace-nowrap ${added > 0 ? "text-ok-fg" : "text-bad-fg"}`}>{added > 0 ? `+${added} today` : `−${-added} correction`}</span>}
            {cellErr && <span className="text-[11px] text-bad-fg whitespace-normal max-w-48 text-start leading-tight font-normal">{cellErr}{cellErr === SHIFT_REQUIRED && <ShiftPicker className="mt-1 flex" />}</span>}
          </span>
        ) : editable ? (
          <button
            type="button" disabled={pending}
            onClick={() => { setEditKey(key); setEditVal(String(value)); setCellErr(""); }}
            className="print-as-text w-full min-w-8 rounded px-1 py-1 tabnum hover:ring-2 hover:ring-brand/60 transition-shadow cursor-text"
            title={`${words} — type the new total; the difference is recorded in today's Daily Log`}
          >
            {value > 0 ? value : <span className="print-only">0</span>}
          </button>
        ) : value > 0 ? value : ""}
      </td>
    );
  }

  /** A cell's new total on one order — the panel or whole box (every part at
   *  once), or one part — typed behind the Plan Tracker's own key; the
   *  difference lands in today's Daily log through the Floor's chain checks. */
  function saveTotal(mo: string, item: string, stage: LvStep, base: number, total: string) {
    if (total === "" || Number(total) === base) { setEditKey(null); return; }
    const fd = new FormData();
    if (!withShift(fd, stage)) { setCellErr(SHIFT_REQUIRED); return; }
    fd.set("source", "tracker"); fd.set("mo", mo); fd.set("item", item); fd.set("stage", stage); fd.set("total", total); fd.set("base", String(base));
    setCellErr("");
    startTransition(async () => {
      const res = await recordLvTotal(fd);
      if (res.ok) setEditKey(null);
      else setCellErr(res.error ?? "Failed");
    });
  }

  /** The Press column's cell where nothing is pressed: hatched. */
  function noPress(key: string, why: string) {
    return <td key={key} className="na-cell" title={why} aria-label="Not pressed" />;
  }

  /** The Weld cell, read only: welded as the sheet's plan counts it (no stage the app records). */
  function weldCell(key: string, value: number | undefined, target: number, held: boolean) {
    if (value === undefined) return <td key={key} className="na-cell" title="No welding on this order's plan" aria-label="Not welded" />;
    const meter = meterStyle(value, target);
    return (
      <td key={key} className={`stage-cell ${stageState(value, target, held)} ${meter ? "stage-meter" : ""} p-1 text-center tabnum`} style={meter} title={`Welding: ${stageWords(value, target)} · as the plan counts it`}>
        {value > 0 ? value : ""}
      </td>
    );
  }

  /** The Closed column, read-only: an order's — or a merged BoM's MOs' summed. */
  function closeoutCell(members: LvTrackerRow[], label: string) {
    return (
      <CloseoutCell
        className="p-1"
        value={members.reduce((s, m) => s + (m.closeoutClosed ?? 0), 0)}
        of={members.reduce((s, m) => s + m.state.required, 0)}
        label={label}
      />
    );
  }

  // ⏸️ hold / release — a held order stays here, yellow, and leaves every
  // stage's worklist until released
  function setHold(mos: string[], hold: boolean, note = "") {
    const fd = new FormData();
    fd.set("mos", mos.join(","));
    fd.set("hold", String(hold));
    fd.set("note", note);
    run(setOrderHold, fd);
  }
  // ⭐ priority — a flagged panel order comes first on the panels' Floor pages
  function setPriority(mos: string[], priority: boolean) {
    const fd = new FormData();
    fd.set("mos", mos.join(","));
    fd.set("priority", String(priority));
    run(setOrderPriority, fd);
  }
  // the order whose history is open (right-click → History)
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  // the order open in "Edit order" (right-click, or a click on its Required)
  const [editOf, setEditOf] = useState<string | null>(null);
  function menuEntries(t: MenuTarget): MenuEntry[] {
    if (t.kind === "group") {
      const open = t.members.filter((m) => m.status === "open");
      // a release also lifts the hold of an MO closed since
      const held = t.members.filter((m) => m.hold.onHold);
      const free = open.filter((m) => !m.hold.onHold);
      const e: MenuEntry[] = [{ heading: `${t.bom} — ${t.members.length} MOs` }];
      if (canStatus) {
        e.push(
          { key: "hold", icon: Pause, label: `Put ${free.length} open MO${free.length === 1 ? "" : "s"} on hold`, disabled: free.length === 0, prompt: { placeholder: "Reason (optional)", submit: "Hold", onSubmit: (note) => setHold(free.map((m) => m.mo), true, note) } },
          { key: "release", icon: Play, label: `Release ${held.length} from hold`, disabled: held.length === 0, onSelect: () => setHold(held.map((m) => m.mo), false) },
          { sep: true }
        );
        // the head row reopens its closed MOs — each closes on its own row
        const closed = t.members.filter((m) => m.status === "closed");
        e.push(
          { key: "reopen", icon: RotateCcw, label: `Reopen ${closed.length} closed MO${closed.length === 1 ? "" : "s"}`, disabled: closed.length === 0, hint: "They come back on the open screens; the log is untouched", onSelect: () => void changeGroupStatus(t.bom, closed, "open") },
          { sep: true }
        );
      }
      if (canPriority && free.length > 0) {
        const allPrio = free.every((m) => m.priority);
        e.push({ key: "prio", icon: Star, label: allPrio ? `Remove priority from ${free.length} MO${free.length === 1 ? "" : "s"}` : `Flag ${free.length} MO${free.length === 1 ? "" : "s"} as priority`, hint: "A priority order comes first on the panels' Floor pages", onSelect: () => setPriority(free.map((m) => m.mo), !allPrio) });
        e.push({ sep: true });
      }
      e.push({ key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `${BOM_PREP_WORDS[prepStateOf(prepMarks, t.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(t.bom) });
      e.push({ key: "trace", icon: Search, label: "Open trace for this code", href: traceHref({ bom: t.bom, line: "LV" }) });
      return e;
    }
    const r = t.row;
    const closed = r.status === "closed";
    const e: MenuEntry[] = [{ heading: r.mo }];
    if (canEdit) e.push({ key: "edit", icon: PencilLine, label: "Edit order…", hint: "The order's data, its Required and Closed (Odoo) quantities", onSelect: () => setEditOf(r.mo) }, { sep: true });
    if (canStatus) {
      if (r.hold.onHold) e.push({ key: "release", icon: Play, label: "Release hold", hint: holdLabel(r.hold), onSelect: () => setHold([r.mo], false) });
      else e.push({ key: "hold", icon: Pause, label: "Put on hold", disabled: closed, hint: closed ? "A closed order cannot be held — reopen it first" : "Pauses the order: it stays here, yellow, leaves every stage's worklist, and nothing is recorded on it until released", prompt: { placeholder: "Reason (optional) — e.g. waiting for enclosure", submit: "Hold", onSubmit: (note) => setHold([r.mo], true, note) } });
      e.push({ sep: true });
      e.push(closed
        ? { key: "reopen", icon: RotateCcw, label: "Reopen order", hint: "It comes back on the open screens; the log is untouched", onSelect: () => void changeStatus(r, "open") }
        : { key: "close", icon: Check, label: "Close order", hint: "It leaves the open screens; the log is untouched", onSelect: () => void changeStatus(r, "closed") });
      e.push({ sep: true });
    }
    if (canPriority && !closed) {
      e.push({ key: "prio", icon: Star, label: r.priority ? "Remove priority flag" : "Flag as priority", hint: "A priority order comes first on the panels' Floor pages", onSelect: () => setPriority([r.mo], !r.priority) });
      e.push({ sep: true });
    }
    // made part by part (a double / single meter box, a USS panel's skid and
    // case) or one piece — the product decides unless the planner says otherwise
    const byProduct = mbKindOfProduct(r.product);
    const meterBox = r.family === "MB";
    if (canStatus && (meterBox || byProduct === "U" || r.mbKindSet)) {
      const current = r.mbKindSet ?? "";
      const auto = mbKindOf({ family: r.family, product: r.product });
      const kinds: { kind: string; label: string; hint: string }[] = [
        ...(meterBox
          ? [
              { kind: "D", label: "Double meter box — part by part", hint: "Eight DM parts, each punched, bent and painted on its own" },
              { kind: "S", label: "Single meter box — part by part", hint: "Eight SM parts, each punched, bent and painted on its own" },
            ]
          : [{ kind: "U", label: "Skid + Case — part by part", hint: "The skid and the case, each punched, bent and painted on its own" }]),
        { kind: "N", label: "One piece", hint: "Recorded whole — not possible once its parts carry records" },
        { kind: "", label: "As the product says", hint: auto ? `${r.product}: ${MB_KIND_LABEL[auto]}` : `${r.product ?? "No product"}: one piece` },
      ];
      e.push({ heading: "Made of" });
      for (const k of kinds) {
        e.push({ key: `mb-${k.kind || "auto"}`, icon: current === k.kind ? CircleDot : Circle, label: k.label, hint: k.hint, disabled: current === k.kind, onSelect: () => setKind(r.mo, k.kind) });
      }
      e.push({ sep: true });
    }
    e.push({ key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `BOM ${r.bom}: ${BOM_PREP_WORDS[prepStateOf(prepMarks, r.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(r.bom) });
    e.push({ key: "trace", icon: Search, label: "Open trace", href: traceHref({ mo: r.mo, line: "LV" }) });
    e.push({ key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) });
    return e;
  }

  function setKind(mo: string, kind: string) {
    const fd = new FormData();
    fd.set("mo", mo);
    fd.set("kind", kind);
    setMsg(null);
    startTransition(async () => {
      const res = await setMeterBoxKind(fd);
      if (!res.ok) setMsg({ text: res.error ?? "Failed", ok: false });
    });
  }

  function moRow(r: LvTrackerRow, inGroup: boolean, lastInGroup = false) {
    const held = r.hold.onHold;
    const bn = held || r.status === "closed" ? null : lvBottleneck(r.state);
    const edge = held ? HOLD_EDGE : {};
    // inside an opened BOM: the BOM's frame down its sides, its rows tinted; opened
    // into its parts: the head of a frame of its own, drawn a few pixels in
    const partsOpen = openParts.has(r.mo);
    const frame = `${inGroup ? `casc-row ${lastInGroup ? "casc-end" : ""}` : ""} ${r.parts && partsOpen ? "row-frame row-frame-top" : ""}`;
    const badges = (
      <>
        <MonthPill months={r.months} />
        {r.parts && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); toggleParts(r.mo); }}
            aria-expanded={partsOpen}
            aria-label={`${partsOpen ? "Hide" : "Show"} the ${r.parts.length} parts of ${r.mo}`}
            className="pill pill-muted cursor-pointer"
            title={`${r.mbKind ? MB_KIND_LABEL[r.mbKind] : "Made part by part"} — made part by part. ${partsOpen ? "Hide" : "Show"} its ${r.parts.length} parts`}
          >
            <ChevronRight size={10} className={`shrink-0 transition-transform duration-150 ${partsOpen ? "rotate-90" : ""}`} aria-hidden />
            {r.mbKind ? MB_KIND_TAG[r.mbKind] : ""} ×{r.parts.length}
          </button>
        )}
        {r.urgent && <RowMark kind="urgent" title="Urgent order" />}
        {r.priority && <IconTag kind="priority" title="Priority order — first on the panels' Floor pages" />}
        {held && <HoldMark hold={r.hold} />}
      </>
    );
    const moLink = <Link href={traceHref({ mo: r.mo, line: "LV" })} className="text-brand-ink hover:underline whitespace-nowrap">{r.mo}</Link>;
    const bomLink = <Link href={traceHref({ bom: r.bom, line: "LV" })} className="text-brand-ink hover:underline whitespace-nowrap">{r.bom}</Link>;
    return (
      <tr
        key={r.mo}
        className={`${frame} ${r.status === "closed" ? "opacity-60" : ""}`}
        style={held ? { background: HOLD_TINT } : undefined}
        onContextMenu={(e) => rowMenu.open(e, { kind: "mo", row: r })}
        title={held ? `${holdLabel(r.hold)} · right-click for actions` : undefined}
      >
        {moOn && (
          <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick`} style={{ ...idLayout.at.mo, ...edge }}>
            <span className="flex flex-wrap items-center gap-1">
              {inGroup && <CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />}
              {moLink}
              {!inGroup && prepTag(r.bom)}
              {badges}
            </span>
          </td>
        )}
        {show("soi") && <td className="p-2 whitespace-nowrap stick" style={idLayout.at.soi}><Soi soi={r.soi} /></td>}
        {show("customer") && (
          <td className="p-2 text-xs stick" style={idLayout.at.customer} title={r.customer || undefined}>
            <span className="block truncate">{r.customer || <span className="text-muted">—</span>}</span>
          </td>
        )}
        {moOn ? (
          <td className="p-2 font-bold text-xs whitespace-nowrap stick" style={idLayout.at.bom}>{inGroup ? <span className="text-muted">{r.bom}</span> : bomLink}</td>
        ) : (
          // without the MO column BoM carries the order's marks — and, inside
          // an opened BoM, the MO (the BoM is on the row above)
          <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick`} style={{ ...idLayout.at.bom, ...edge }} title={`${r.mo} · ${r.bom}${r.customer ? ` · ${r.customer}` : ""}`}>
            <span className="flex flex-wrap items-center gap-1">
              {inGroup ? <><CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />{moLink}</> : <>{bomLink}{prepTag(r.bom)}</>}
              {badges}
            </span>
          </td>
        )}
        {show("product") && <td className="p-2 text-center"><span className="pill pill-muted">{r.product ?? "—"}</span></td>}
        {show("sec") && <td className="p-2 text-xs whitespace-nowrap tabnum text-muted">{r.secItem ?? "—"}</td>}
        {show("week") && <td className="p-2 text-xs text-center whitespace-nowrap">{r.planWeek ?? <span className="text-muted">—</span>}</td>}
        {show("required") && (
          <td className="p-2 text-center font-bold tabnum stick stick-end req-col" style={idLayout.req}>
            {canEdit
              ? <button type="button" className="tabnum font-bold hover:underline" title="Edit the order — its Required quantity is changed in Edit order" onClick={() => setEditOf(r.mo)}>{r.state.required}</button>
              : r.state.required}
          </td>
        )}
        {stages.map((stage) => (
          <Fragment key={stage}>
            {cell(`${r.mo}|${stage}`, lvStageOf(r.avg ?? r.state, stage), r.state.required, { held, urgent: r.urgent, bottleneck: bn === stage, whole: !!r.parts, ...(r.avg ? { slowest: lvStageOf(r.state, stage) } : {}) }, stage, (t) => saveTotal(r.mo, LV_ITEM, stage, lvStageOf(r.state, stage), t))}
            {stage === "Punching" && noPress(`${r.mo}|press`, r.parts ? "Pressed part by part — the Box assy and the Bottom cover assy carry it on their own rows" : "A panel is not pressed")}
            {stage === "Bending" && showWeld && weldCell(`${r.mo}|weld`, (r.avg ?? r.state).weld, r.state.required, held)}
          </Fragment>
        ))}
        {showCloseout && closeoutCell([r], r.mo)}
        {show("left") && (
          <td className="p-2 text-center font-semibold tabnum border-l border-border-strong" style={{ color: r.remaining > 0 ? undefined : "var(--ok-fg)" }}>{r.remaining}</td>
        )}
        {show("pct") && <AchCell ach={r.achievement} />}
        {show("status") && <StatusCell closed={r.status === "closed"} />}
      </tr>
    );
  }

  /** One part of a meter box made part by part, under its order's row:
   *  its own stages, recorded on their own — in its own pieces, the order's
   *  boxes times what one box takes of it (×3 hinge covers, ×2 glass holders). */
  function partRow(r: LvTrackerRow, p: MbPartState, inGroup: boolean, last: boolean, lastPart: boolean) {
    const held = r.hold.onHold;
    const bn = held || r.status === "closed" ? null : lvBottleneck(p.state);
    const name = mbPartName(p.part, r.mbKind);
    // inside its order's frame — the last part closes it — and, under a BOM, inside the BOM's too
    const frame = `part-row row-frame ${lastPart ? "row-frame-end" : ""} ${inGroup ? `casc-row ${last ? "casc-end" : ""}` : ""}`;
    const label = (
      <span className={`flex items-center gap-1 text-xs font-semibold ${inGroup ? "pl-8" : "pl-5"}`}>
        <CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />
        <span className="truncate" title={`${r.mo} · ${name}`}>{name}</span>
        <PartPerBoxTag part={p.part} kind={r.mbKind} />
      </span>
    );
    const done = lvComplete(p.state);
    const left = Math.max(0, p.state.required - done);
    return (
      <tr key={`${r.mo}|${p.item}`} className={`${frame} ${r.status === "closed" ? "opacity-60" : ""}`} style={held ? { background: HOLD_TINT } : undefined}>
        {moOn && <td className="p-1.5 stick" style={idLayout.at.mo}>{label}</td>}
        {show("soi") && <td className="p-1.5 stick" style={idLayout.at.soi} />}
        {show("customer") && <td className="p-1.5 stick" style={idLayout.at.customer} />}
        <td className="p-1.5 stick" style={idLayout.at.bom}>{moOn ? null : label}</td>
        {show("product") && <td className="p-1.5" />}
        {show("sec") && <td className="p-1.5" />}
        {show("week") && <td className="p-1.5" />}
        {show("required") && <td className="p-1.5 text-center tabnum text-muted stick stick-end req-col" style={idLayout.req}>{p.state.required}</td>}
        {stages.map((stage) => {
          const punched = p.state.punched;
          if (stage !== "Punching") {
            return (
              <Fragment key={stage}>
                {cell(`${r.mo}|${p.item}|${stage}`, lvStageOf(p.state, stage), p.state.required, { held, urgent: r.urgent, bottleneck: bn === stage }, stage, (t) => saveTotal(r.mo, p.item, stage, lvStageOf(p.state, stage), t))}
                {stage === "Bending" && showWeld && weldCell(`${r.mo}|${p.item}|weld`, p.state.weld, p.state.required, held)}
              </Fragment>
            );
          }
          if (punched === undefined) {
            return (
              <Fragment key={stage}>
                {cell(`${r.mo}|${p.item}|${stage}`, p.state.punch, p.state.required, { held, urgent: r.urgent, bottleneck: bn === stage }, stage, (t) => saveTotal(r.mo, p.item, stage, p.state.punch, t))}
                {noPress(`${r.mo}|${p.item}|press`, `${name} is not pressed`)}
              </Fragment>
            );
          }
          // pressed after its punch: Punch and Press are its two steps, each
          // typed in its own column — the one still short of the order carries the outline
          const short = bn === stage;
          const punchShort = punched < p.state.required;
          return (
            <Fragment key={stage}>
              {cell(`${r.mo}|${p.item}|${stage}`, punched, p.state.required, { held, urgent: r.urgent, bottleneck: short && punchShort }, stage, (t) => saveTotal(r.mo, p.item, stage, punched, t))}
              {cell(`${r.mo}|${p.item}|${LV_PRESS}`, p.state.punch, p.state.required, { held, urgent: r.urgent, bottleneck: short && !punchShort }, LV_PRESS, (t) => saveTotal(r.mo, p.item, LV_PRESS, p.state.punch, t))}
            </Fragment>
          );
        })}
        {showCloseout && <td className="p-1.5" />}
        {show("left") && <td className="p-1.5 text-center tabnum border-l border-border-strong text-muted">{left}</td>}
        {show("pct") && <AchCell ach={p.state.required > 0 ? done / p.state.required : null} />}
        {show("status") && <td className="p-1.5 no-print" />}
      </tr>
    );
  }

  /** An order's row, and — opened — its meter box parts under it. */
  function orderRows(r: LvTrackerRow, inGroup: boolean, lastInGroup = false) {
    const parts = r.parts && openParts.has(r.mo) ? r.parts : null;
    if (!parts) return moRow(r, inGroup, lastInGroup);
    return (
      <Fragment key={r.mo}>
        {moRow(r, inGroup, false)}
        {parts.map((p, i) => partRow(r, p, inGroup, lastInGroup && i === parts.length - 1, i === parts.length - 1))}
      </Fragment>
    );
  }

  return (
    // On desktop the page fills the viewport below the nav so the cards and
    // filters stay put and ONLY the table scrolls (its header pinned).
    <div className="tracker-view view-pinned print-flow md:flex md:flex-col md:h-[var(--page-fill)]">
      {head}
      <TrackerScope filters={activeFilters} onReset={resetFilters} />

      <FilterBar count={sheet.rows.length} total={rows.length} onReset={resetFilters} showReset={false} hasActive={activeFilters.length > 0} exportHere={false}
        head={<><LineSwitch /><SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / FG / SEC…" settle />{barTools}</>}
      >
        <SelectFilter label="Plan month" value={month} onChange={setMonth} options={months.map((m) => ({ value: m, label: m }))} />
        {products.length > 1 && <SelectFilter label="Product" value={product} onChange={setProduct} options={products.map((p) => ({ value: p, label: p }))} />}
        {/* the Dept filter: the picked stages' columns and cards only, Closed one more pick */}
        <div className="col-span-full flex min-w-0 flex-col gap-1 text-sm sm:col-span-1 sm:flex-row sm:items-center sm:gap-1.5">
          <span className="filter-label max-sm:hidden">Dept</span>
          <div className="chip-row sm:flex sm:flex-wrap sm:gap-1">
            {LV_STAGES.map((st) => (
              <IconToggle key={st} icon={STAGE_ICON[st] ?? STAGE_ICON.Painting} pressed={picked.includes(st)} onClick={() => toggleStage(st)} label={`${LV_STAGE_LABEL[st]}${st === "Punching" ? " (with Press)" : ""} — pick one or more stages; the table and the cards scope to them`} />
            ))}
            {seeCloseout && <CloseoutPick pressed={closeoutPicked} onToggle={() => setCloseoutPick(closeoutPicked ? "" : "1")} />}
          </div>
        </div>
        <IconToggle
          icon={EyeOff}
          pressed={hideDone}
          onClick={() => setHideDone(hideDone ? "" : "1")}
          label={picked.length
            ? `Hide finished — leave out the orders through ${picked.map((st) => LV_STAGE_LABEL[st]).join(" and ")} in full`
            : "Hide finished — leave out the orders painted in full. Pick a stage to hide what it has finished"}
        />
        {/* the filters used now and then, and the table's export, behind one chip (Beda 09-12: one clean bar) */}
        <MoreFilters withExport active={(week ? 1 : 0) + (family ? 1 : 0) + (prepFilter ? 1 : 0)}>
          {weeks.length > 0 && <SelectFilter label="Week" value={week} onChange={setWeek} options={weeks} />}
          {families.length > 1 && <SelectFilter label="Plan" value={family} onChange={(v) => { setFamily(v); setProduct(""); }} options={families.map((f) => ({ value: f || "PNL", label: LV_FAMILY_LABEL[f] }))} />}
          <FilterSelect label="Drawing" value={prepFilter} onChange={(v) => setPrepFilter(v)} title="The orders whose BOM's drawing & nesting is at this mark" options={prepFilterOptions(prepCounts)} />
        </MoreFilters>
        <FilterSelect label="Status" value={status || "open"} emptyValue="open" onChange={(v) => setStatus(v === "open" ? "" : v)} options={[{ value: "open", label: "Open" }, { value: "hold", label: `On hold (${rows.filter((r) => r.hold.onHold).length})` }, { value: "closed", label: `Closed (${closedTotal})` }, { value: "all", label: "All" }]} />
        {msg && <span role="status" className={`text-xs font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</span>}
      </FilterBar>

      {/* the filtered orders at a glance: panels through each making stage */}
      <div className={`print-keep ${RING_GRID} mb-3`}>
        {cards.map((c) => (
          <RingCard wide compact key={c.stage} label={LV_STAGE_SHORT[c.stage]} note={`${c.stage.toLowerCase().replace(/ing$/, "ed")}`} done={c.done} need={c.need} />
        ))}
      </div>

      <TableFrame sheet={sheet} className="print-flow print-fit erp-scroll bg-surface border rounded-[10px] overflow-auto md:shrink md:min-h-0" density="own">
        <table className="erp-table grid-lines w-full border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {moOn && <th className="p-2 text-left stick" style={idLayout.at.mo}>MO<SheetButton col="mo" name="MO" /></th>}
              {show("soi") && <th className="p-2 text-left stick" style={idLayout.at.soi} title="Sales order item">SOI<SheetButton col="soi" name="SOI" /></th>}
              {show("customer") && <th className="p-2 text-left stick" style={idLayout.at.customer}>Customer<SheetButton col="customer" name="Customer" /></th>}
              <th className="p-1 text-left stick" style={idLayout.at.bom}>
                <FoldButton open={cols.anyOn(ID_GROUP)} onClick={() => cols.toggle(ID_GROUP)} label="BoM" title={cols.anyOn(ID_GROUP) ? "Fold MO, SOI and Customer away — BoM stays" : "Show MO, SOI and Customer"} />
                <SheetButton col="bom" name="BoM" />
              </th>
              {show("product") && <th className="p-2" title="The panel or meter box type">Product<SheetButton col="product" name="Product" /></th>}
              {show("sec") && <th className="p-2 text-left">SEC Item<SheetButton col="sec" name="SEC Item" /></th>}
              {show("week") && <th className="p-2" title="The week of its month the plan puts the order in — the monthly sheet's WEEK column">Week<SheetButton col="week" name="Week" /></th>}
              {show("required") && (
                <th className="p-1 stick stick-end req-col" style={idLayout.req}>
                  <FoldButton open={cols.anyOn(SPEC_GROUP)} onClick={() => cols.toggle(SPEC_GROUP)} label="Required" title={cols.anyOn(SPEC_GROUP) ? "Fold Product, SEC Item and Week away" : "Show Product, SEC Item and Week"} back />
                  <SheetButton col="required" name="Required" />
                </th>
              )}
              {stages.map((s) => (
                <Fragment key={s}>
                <th className="p-2" title={`${LV_STAGE_LABEL[s]} — ${lvFloorRecordedWords(s)}; the LV Plan Tracker only reads${s === "Punching" ? ". A meter box's Box assy and Bottom cover assy are then pressed (Press)" : ""}`}>{LV_STAGE_SHORT[s]}<SheetButton col={`stage:${s}`} name={LV_STAGE_LABEL[s]} /></th>
                {s === "Bending" && showWeld && <th className="p-2" title="Welding — as the sheet's MB and LV plans count it (their Weld cells); read only">Weld</th>}
                {s === "Punching" && <th className="p-2" title={`${LV_STAGE_LABEL[LV_PRESS]} — only a meter box's Box assy and Bottom cover assy are pressed after their punch, ${lvFloorRecordedWords(LV_PRESS)}; bending takes what is pressed. Every other row is hatched`}>{LV_STAGE_SHORT[LV_PRESS]}</th>}
                </Fragment>
              ))}
              {showCloseout && <th className="p-2 closeout-col" title="Closed — each order's Delivered when this column was opened, plus the Closing rows born from its paintings and ticked Done since">Closed<SheetButton col="closeout" name="Closed" /></th>}
              {show("left") && <th className="p-2 border-l border-border-strong" title="Required − painted">Left<SheetButton col="left" name="Left" /></th>}
              {show("pct") && (
                <th className="p-1" title="Painted ÷ required">
                  <FoldButton open={cols.anyOn(SUMMARY_GROUP)} onClick={() => cols.toggle(SUMMARY_GROUP)} label="%" title={cols.anyOn(SUMMARY_GROUP) ? "Fold Left away — % stays" : "Show Left beside %"} back />
                  <SheetButton col="pct" name="Painted share" />
                </th>
              )}
              {show("status") && <th className="p-2 no-print">Status<SheetButton col="status" name="Status" /></th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={tableCols}>
                {closedLoading ? <div className="dt-note p-4 text-center text-muted">Loading closed orders…</div>
                  : rows.length === 0 && closedTotal === 0
                    ? <TableEmpty title="No LV panel orders yet" hint="The tracker fills from the panels' monthly plan, imported on the Orders Registry." action={<PageLink admin href="/orders?line=LV">Import the panels&apos; plan</PageLink>} />
                    : activeFilters.length > 0
                      ? <TableEmpty filtered title="No row matches the filters" action={<button type="button" className="btn btn-sm btn-secondary" onClick={resetFilters}>Clear the filters</button>} />
                      : <TableEmpty title="No open order" hint="Every order is closed — pick Closed or All in Status to read them." />}
              </EmptyRow>
            )}
            {groups.map(([bom, members, gKey, gMonth]) => {
              if (members.length === 1) return orderRows(members[0], false);
              const open = openGroups.has(gKey);
              const sum = (f: (r: LvTrackerRow) => number) => members.reduce((s, r) => s + f(r), 0);
              const gReq = sum((r) => r.state.required);
              const gComplete = sum((r) => r.complete);
              const urgentN = members.filter((m) => m.urgent).length;
              const heldCount = members.filter((m) => m.hold.onHold).length;
              const allHeld = heldCount === members.length;
              const customers = [...new Set(members.map((m) => m.customer).filter(Boolean))];
              const marks = (
                <>
                  <MonthPill months={gMonth ? [gMonth] : []} />
                  {urgentN > 0 && <RowMark kind="urgent" title={`${urgentN} urgent`} count={urgentN} />}
                  {heldCount > 0 && <RowMark kind="hold" title={allHeld ? "Every MO of this code is on hold" : `${heldCount} of ${members.length} MOs on hold — open the group`} count={allHeld ? undefined : `${heldCount}/${members.length}`} />}
                </>
              );
              const caret = <ChevronRight size={12} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`} aria-hidden />;
              const bomLink = <Link href={traceHref({ bom: bom, line: "LV" })} onClick={(e) => e.stopPropagation()} className="text-brand-ink hover:underline whitespace-nowrap">{bom}</Link>;
              return (
                <Fragment key={`g|${gKey}`}>
                  <tr
                    className={`casc-head cursor-pointer ${open ? "is-open" : ""}`}
                    style={allHeld ? { background: HOLD_TINT } : undefined}
                    onClick={() => toggleGroup(gKey)}
                    onContextMenu={(e) => rowMenu.open(e, { kind: "group", bom, members })}
                    title={open ? "Collapse MOs" : "Show the MOs inside this BOM · right-click for actions"}
                  >
                    {moOn && (
                      <td className="p-2 font-bold text-xs stick" style={idLayout.at.mo}>
                        <span className="flex flex-wrap items-center gap-1">{caret}{members.length} MOs{prepTag(bom)}{marks}</span>
                      </td>
                    )}
                    {show("soi") && <td className="p-2 whitespace-nowrap stick" style={idLayout.at.soi}><Soi soi={null} /></td>}
                    {show("customer") && (
                      <td className="p-2 text-xs text-muted stick" style={idLayout.at.customer} title={customers.join(" · ") || undefined}>
                        <span className="block truncate">{customers.join(" · ") || "—"}</span>
                      </td>
                    )}
                    <td className="p-2 font-bold text-xs stick" style={idLayout.at.bom}>
                      {moOn ? bomLink : <span className="flex flex-wrap items-center gap-1">{caret}{bomLink}<span className="text-muted font-normal">×{members.length}</span>{prepTag(bom)}{marks}</span>}
                    </td>
                    {show("product") && <td className="p-2 text-center">{[...new Set(members.map((m) => m.product).filter(Boolean))].map((p) => <span key={p} className="pill pill-muted me-1">{p}</span>)}</td>}
                    {show("sec") && <td className="p-2 text-xs text-muted tabnum">{[...new Set(members.map((m) => m.secItem).filter(Boolean))].join(", ") || "—"}</td>}
                    {show("week") && <td className="p-2 text-xs text-center whitespace-nowrap">{[...new Set(members.map((m) => m.planWeek).filter(Boolean))].sort(comparePlanWeek).join(", ") || <span className="text-muted">—</span>}</td>}
                    {show("required") && <td className="p-2 text-center font-bold stick stick-end req-col" style={idLayout.req}><Num v={gReq} /></td>}
                    {stages.map((stage) => (
                      <Fragment key={stage}>
                      {cell(
                        `g|${bom}|${stage}`,
                        sum((r) => lvStageOf(r.avg ?? r.state, stage)),
                        gReq,
                        { held: allHeld, urgent: urgentN > 0, groupHold: groupHoldWords(heldCount, members.length) },
                        stage,
                      )}
                      {stage === "Punching" && noPress(`g|${bom}|press`, "Pressed part by part — open an order into its parts")}
                      {stage === "Bending" && showWeld && (() => {
                        // against the orders that have a Weld cell only: one without it is no welding owed
                        let weld: number | undefined, owed = 0;
                        for (const m of members) { const w = (m.avg ?? m.state).weld; if (w !== undefined) { weld = (weld ?? 0) + w; owed += m.state.required; } }
                        return weldCell(`g|${bom}|weld`, weld, owed, allHeld);
                      })()}
                      </Fragment>
                    ))}
                    {showCloseout && closeoutCell(members, bom)}
                    {show("left") && <td className="p-2 text-center font-semibold border-l border-border-strong" style={{ color: gReq - gComplete > 0 ? undefined : "var(--ok-fg)" }}><Num v={Math.max(0, gReq - gComplete)} /></td>}
                    {show("pct") && <AchCell ach={groupAchievement(members.map((m) => ({ required: m.state.required, complete: m.complete, achievement: m.achievement })))} />}
                    {show("status") && (() => {
                      const closedN = members.filter((m) => m.status === "closed").length;
                      return <StatusCell closed={closedN === members.length} {...groupStatusWords(closedN, members.length)} />;
                    })()}
                  </tr>
                  {open && members.map((m, i) => orderRows(m, true, i === members.length - 1))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
      {rowMenu.menu && <ContextMenu x={rowMenu.menu.x} y={rowMenu.menu.y} entries={menuEntries(rowMenu.menu.payload)} target={rowMenu.menu.target} onClose={rowMenu.close} />}
      {confirmDialog}
      {historyOf && <HistoryModal title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
      {editOf && <OrderEditModal mo={editOf} onClose={() => setEditOf(null)} />}
      {prepOf && <BomPrepModal line="LV" bom={prepOf} onClose={() => setPrepOf(null)} />}
    </div>
  );
}
