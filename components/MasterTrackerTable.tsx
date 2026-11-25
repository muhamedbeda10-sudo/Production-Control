"use client";

import { LooseOutputBanner } from "@/components/LooseOutputBanner";
import type { LooseBom } from "@/lib/domain/looseOutput";
import { useFillOrderGuard } from "@/components/useFillOrderGuard";
import { groupByBomInFillOrder } from "@/lib/domain/sheetOrder";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { traceHref } from "@/lib/domain/links";
import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { CellInput, cellKeys } from "@/components/TrackerCellNav";
import { PendingQty, PendingQtyBanner } from "@/components/TrackerPendingQty";
import { useClosedRows } from "@/components/useSetParam";
import Link from "next/link";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import { setOrderStatus, setExcludedItems, setOrderQty, setOrderSpec, setGroupOrderSpec, setGroupFins, setOrderPriority, setOrderHold, pushOrderToWorklist, removeOrderMonth } from "@/app/orders/actions";
import { recordTrackerTotal, recordGroupOutput } from "@/app/worklist/actions";
import { Num, PageHead, Soi } from "@/components/ui";
import { MARK_WORDS, MaterialBrick, MoMaterialButton } from "@/components/MoMaterialPopup";
import { ENTRY_MATERIAL_STATES, combineMaterialStates, type EntryMaterialState } from "@/lib/domain/moMaterial";
import { hasMaterialPart } from "@/lib/domain/moMaterial";
import { LineSwitch } from "@/components/LineSwitch";
import { RING_GRID, RingCard } from "@/components/ProgressRing";
import { TrackerScope, type TrackerFilter } from "@/components/TrackerScope";
import { PrintScope } from "@/components/PrintHeader";
import { SearchBox, SelectFilter, FilterSelect, FilterBar, IconToggle, CloseoutPick, useSavedFilter } from "@/components/FilterControls";
import { STAGE_ICON } from "@/components/icons";
import { PlanViewToggle } from "@/components/PlanViewToggle";
import { ITEMS, ITEM_NAME, DEPTS, DELIVERED_STAGE, STAGE_SHORT, TRACKER_STAGE_ORDER, isPaintExempt, finishDeptOf, floorRecordedWords, stageValue, trackerStagesFor, deptLabel, type Item, type Dept, type TrackerStage } from "@/lib/domain/constants";
import { HELD_ROOM, agreedSpec, capsFor, finsGroup, spreadOverGroup, spreadWeeksFirst, spreadWords, type GroupMember } from "@/lib/domain/groupSpread";
import { weeklyStageOfDept } from "@/lib/domain/weeklyPlanView";
import { HOLD_LOCKED, groupHoldWords, holdLabel } from "@/lib/domain/hold";
import { HistoryModal } from "@/components/HistoryModal";
import { OrderEditModal } from "@/components/OrderEditModal";
import { BomPrepModal, BomPrepTag } from "@/components/BomPrepPopup";
import { BOM_PREP_WORDS, bomPrepKey, isBomPrepFilter, matchesPrepFilter, prepFilterOptions, prepStateOf, type BomPrepFilter, type BomPrepMark, type BomPrepState } from "@/lib/domain/bomPrep";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { Modal, ModalSection } from "@/components/Modal";
import { itemColor } from "@/lib/domain/productColors";
import { CalendarDays, Check, ChevronRight, CornerDownRight, EyeOff, Pause, Pencil, PencilLine, Play, Repeat, RotateCcw, History, Search, Send, Settings, Star, X, Puzzle, PencilRuler } from "lucide-react";
import { useConfirm, SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { PageLink } from "@/components/PageLink";
import { PhotoOutputReader } from "@/components/PhotoOutputReader";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import { AchCell, BOM_W, BOM_W_ALONE, FoldButton, HOLD_EDGE, HOLD_TINT, HoldMark, CloseoutCell, REQ_W, RowMark, StatusCell, groupStatusWords, meterStyle, stageState, stickAt, useAccountSet, useColumns } from "@/components/TrackerColumns";
import { itemFinishShare, rowBottleneck } from "@/lib/domain/trackerView";
import type { SheetCols } from "@/lib/domain/sheet";

import { NO_WEEK, planWeekOptions } from "@/lib/domain/planWeek";
import { filterMasterTracker, masterDoneAt, showsCloseoutColumns, trackerItemStats, trackerStagesOf } from "@/lib/domain/trackerSummary";
import { CellAlert } from "@/components/CellAlert";

/** The order's spec columns. Every one of them is the planner's own — the
 *  monthly import writes none of them, so a re-import can never blank what he
 *  typed. Fins sits with the components (it is one of them, welded onto the
 *  tank); the others sit beside KVA. */
/** The grid is coloured by COMPONENT, not by stage: all four of an item's
 *  stage columns wear one wash, so a block of twenty-four numbers reads as six
 *  components rather than one undifferentiated field. The hues are ordered so
 *  that NEIGHBOURING items separate best (every adjacent pair ≥ 8 ΔE OKLab in
 *  both themes); non-adjacent ones never touch, so their distance does not
 *  matter. Colour is never the only cue — the item's own header spans its
 *  columns and a strong divider closes each block, which is what carries the
 *  grouping for a colour-blind reader, where green and orange converge. */
/** Each component's colour from the app's ONE product map — drawn as a thin
 *  line along the top of its header, never as a filled block of cells. */
const ITEM_TINT: Record<Item, string> = Object.fromEntries(ITEMS.map((it) => [it, itemColor(it)])) as Record<Item, string>;

/** The identifiers stay on screen while the stages scroll past: whichever of
 *  MO, SOI, Customer and BOM are shown are pinned (from a laptop up), each at
 *  a fixed width so the next one knows where to sit; Required freezes right
 *  after them. BOM widens when MO is hidden — it then carries the order's marks. */
const ID_W: Record<"mo" | "soi" | "customer", number> = { mo: 11.5, soi: 6.75, customer: 7.5 };
/** Required reads in its own teal down the whole column (.req-col) — the
 *  figure every stage is measured against, found without counting across. */
const REQ_CLS = "stick stick-end req-col";
/** The last column of a component carries the component's border after it:
 *  Delivered when it is shown (it comes after Close-out — made, closed on the ERP,
 *  then handed over), else the Close-out column, else its last making stage. */
const COMPONENT_END = "border-r border-border-strong";
const CLOSEOUT_CELL = "p-1";

/** The sheet's optional columns. MO, SOI and Customer fold away behind
 *  BOM's arrow, KVA to SFM behind Required's; the rest always draw — the
 *  table head's own chooser hides any column. BOM always shows. */
type ColKey = "mo" | "soi" | "customer" | "kva" | "color" | "crc" | "sfm" | "required" | "fins" | "achv" | "status";
const COL_KEYS: ColKey[] = ["mo", "soi", "customer", "kva", "color", "crc", "sfm", "required", "fins", "achv", "status"];
/** The heads sort and filter the rows like a spreadsheet's (components/SheetHead.tsx):
 *  a column per field, a Made % per component, and one per component stage
 *  and its Close-out closings. A stage's figure is what the tracker shows in the
 *  cell; a component the order does not need reads blank. */
const SHEET_COLS: SheetCols<MasterTrackerRow> = {
  mo: (r) => r.mo,
  soi: (r) => r.soi,
  customer: (r) => r.customer,
  bom: (r) => r.bom,
  kva: (r) => r.kva,
  color: (r) => r.colorRal,
  crc: (r) => r.crcSize,
  sfm: (r) => r.sfm,
  required: (r) => r.required,
  fins: (r) => r.fins,
  achv: { get: (r) => r.achievement, text: (v) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "") },
  status: (r) => (r.status === "closed" ? "Closed" : r.hold.onHold ? "On hold" : "Open"),
  ...Object.fromEntries(ITEMS.flatMap((it) => {
    const needed = (r: MasterTrackerRow) => r.items[it].eligible && !r.items[it].excluded && !(r.items[it].osp > 0 && r.items[it].osp >= r.required);
    return [
      [`${it}:made`, { get: (r: MasterTrackerRow) => (needed(r) ? itemFinishShare(r.required, it, r.items[it]) : null), text: (v) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "") }],
      ...DEPTS.map((st) => [`${it}:${st}`, (r: MasterTrackerRow) => (needed(r) && !(st === "Painting" && isPaintExempt(it)) ? stageValue(r.items[it], st) : null)]),
      [`${it}:closeout`, (r: MasterTrackerRow) => (needed(r) ? r.items[it].closeoutClosed ?? 0 : null)],
      [`${it}:${DELIVERED_STAGE}`, (r: MasterTrackerRow) => (needed(r) ? stageValue(r.items[it], DELIVERED_STAGE) : null)],
    ];
  })),
};
/** What a first visit shows: BOM, Required, Fins, the components, Achv., Status. */
const DEFAULT_COLS: ColKey[] = ["required", "fins", "achv", "status"];
const ID_GROUP: ColKey[] = ["mo", "soi", "customer"];
const SPEC_GROUP: ColKey[] = ["kva", "color", "crc", "sfm"];
/** No arrow folds these: an older save that hid them is read as shown. */
const ALWAYS_COLS: ColKey[] = ["required", "fins", "achv", "status"];

type SpecField = "fins" | "colorRal" | "crcSize" | "sfm";

const SPEC_TITLE: Record<SpecField, string> = {
  fins: "Fins — type it here",
  colorRal: "Colour RAL — type it here",
  crcSize: "CRC size — type it here",
  sfm: "SFM — type it here",
};

// the tracker's stage columns, in pipeline order — the Dept filter picks any
// subset of these (the core frame has no Painting column: it is only shot blasted)
const STAGE_OPTS = TRACKER_STAGE_ORDER.map((value) => ({ value, label: deptLabel(value) }));


/** What a right-click landed on: one MO's row, or a merged BOM's. */
type MenuTarget = { kind: "mo"; row: MasterTrackerRow } | { kind: "group"; bom: string; members: MasterTrackerRow[] };

/** The components with a material part an order makes (eligible, not N/A) —
 *  what its 🧱 reads the BOM and the material of (components/MoMaterialPopup.tsx). */
function materialItems(rows: readonly MasterTrackerRow[]): Item[] {
  return ITEMS.filter((it) => hasMaterialPart(it) && rows.some((r) => r.items[it]?.eligible && !r.items[it]?.excluded));
}
export function MasterTrackerTable({
  rows,
  hasClosed,
  closedTotal,
  features = [],
  editableDepts = [],
  weekNeeds = [],
  materialMarks = {},
  prepMarks = {},
  prefs = {},
  loose = null,
  seeCloseout = true,
  closeoutLog = false,
  seeDelivered = true,
  seeMaterial = true,
  photoDepts = [],
  barTools = null,
}: {
  /** The departments this person records, when they may use the AI: the
   *  filter bar's "Read a photo" (components/PhotoOutputReader.tsx). Empty: no button. */
  photoDepts?: string[];
  /** More of the filter bar's tools — the daily report's upload (components/DailySheetImport.tsx). */
  barTools?: React.ReactNode;
  /** The sheet's parts switched off for this account on Users & Permissions
   *  (lib/domain/tabs.ts — TRACKER_PARTS): the Close-out column, the Delivered
   *  column, and the 🧱 with its filter. */
  seeCloseout?: boolean;
  /** A close-out figure links to the order's rows on the Close-out log — for whom that tab is on. */
  closeoutLog?: boolean;
  seeDelivered?: boolean;
  seeMaterial?: boolean;
  /** This person's saved view settings (columns, folded / hidden components). */
  prefs?: UserPrefs;
  /** BOMs with Daily log rows that carry no MO (LooseOutputBanner). */
  loose?: LooseBom[] | null;
  rows: MasterTrackerRow[];
  /** Whether `rows` carries the closed orders too (asked for with ?closed=1). */
  hasClosed: boolean;
  /** How many closed orders there are, sent or not. */
  closedTotal: number;
  /** The tracker feature-permission keys this user holds (admin = all):
   *  tracker.status / tracker.components / tracker.qty / tracker.priority / tracker.push */
  features?: string[];
  /** Stage columns this user may type here: every one (Fab, Weld, SHB,
   *  Paint, Delivered) for whom holds the Plan Tracker's own key
   *  (tracker.editAll); none otherwise — each stage is recorded on its Floor page. */
  editableDepts?: string[];
  /** What each weekly plan still asks of each MO, "mo|item|stage" → pieces
   *  (trackerWeekNeed), the oldest plan first — a merged BOM row fills these
   *  first, the oldest week first (spreadWeeksFirst). */
  weekNeeds?: Record<string, number>[];
  /** The 🧱 of each order, by MO: green every BOM material set, red none, yellow some. */
  materialMarks?: Record<string, EntryMaterialState>;
  /** Each BOM's drawing & nesting mark, by its key (lib/domain/bomPrep.ts) — a BOM with none is left out. */
  prepMarks?: Record<string, BomPrepMark>;
}) {
  const can = (k: string) => features.includes(k);
  const [pending, startTransition] = useTransition();
  // the row's right-click menu — every row action in one place, so the next
  // one is an entry here rather than another button in the Status cell
  const rowMenu = useContextMenu<MenuTarget>();
  // what this person's sheet shows, kept on the account: the identifier and
  // spec columns opened or folded from their heads, each component with its
  // stages or folded to "made %" (any column hides from the head's chooser)
  const cols = useColumns("tracker:cols", prefs["tracker:cols"], DEFAULT_COLS, undefined, ALWAYS_COLS);
  const show = cols.isOn;
  const [collapsed, toggleCollapsed] = useAccountSet("tracker:collapsed", prefs["tracker:collapsed"]);
  const folded = (it: Item) => collapsed.has(it);
  // the header arrows open and close a run of columns at once
  const anyOn = cols.anyOn;
  const toggleCols = cols.toggle;
  // the frozen identifiers, left to right, and where each one sits
  const moOn = show("mo");
  const idLayout = (() => {
    let left = 0;
    const at: Partial<Record<"mo" | "soi" | "customer" | "bom", React.CSSProperties>> = {};
    for (const k of ["mo", "soi", "customer"] as const) {
      if (!show(k)) continue;
      at[k] = stickAt(left, ID_W[k]);
      left += ID_W[k];
    }
    const bomW = moOn ? BOM_W : BOM_W_ALONE;
    at.bom = stickAt(left, bomW);
    left += bomW;
    return { at, req: stickAt(left, REQ_W) };
  })();
  const REQ_STICK = idLayout.req;
  // every action that changes more than one record names them first
  const [confirmIt, confirmDialog] = useConfirm();
  const [recordInOrder, fillOrderDialog] = useFillOrderGuard();
  // inline stage-cell editor: one cell at a time (mo|item|dept)
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editVal, setEditVal] = useState("");
  // a refusal stays on ITS cell after the entry closed — the planner has
  // usually moved on to the next cell by the time the server answers
  const [cellErr, setCellErrState] = useState<{ key: string; msg: string } | null>(null);
  const setCellErr = (msg: string, key = editKey ?? "") => setCellErrState(msg ? { key, msg } : null);
  const errFor = (k: string) => (cellErr?.key === k ? cellErr.msg : "");
  // the cell whose entry is open: a commit fired for any other key is stale
  // (the entry was already recorded or dropped) and does nothing
  const openRef = useRef<string | null>(null);
  const selectRef = useRef(true); // opened by a click (select the figure) or by a digit
  function openCell(k: string, initial: string, selectAll: boolean) {
    openRef.current = k;
    selectRef.current = selectAll;
    setEditKey(k);
    setEditVal(initial);
    setCellErrState(null);
  }
  function closeCell(k: string) {
    if (openRef.current !== k) return false;
    openRef.current = null;
    setEditKey(null);
    return true;
  }
  // inline Required-qty editor (manual order-qty change, e.g. after a revision
  // lowered a quantity — the import never lowers it automatically)
  const [qtyEditMo, setQtyEditMo] = useState<string | null>(null);
  const [qtyVal, setQtyVal] = useState("");
  const [qtyErr, setQtyErr] = useState("");
  // The spec columns — Fins, Colour, CRC, SFM. No plan sheet carries them in a
  // form the import can trust, so all four are typed here and a re-import
  // never touches them. One cell at a time, keyed "mo|field".
  const [specEdit, setSpecEdit] = useState<string | null>(null);
  const [specVal, setSpecVal] = useState("");

  // the same three cells on a merged BOM row, where one value covers every MO —
  // it writes every MO underneath, so it names them and their values first
  const askingRef = useRef(false);
  async function commitGroupSpec(bom: string, members: MasterTrackerRow[], field: SpecField) {
    if (askingRef.current) return; // the dialog taking focus blurs the field
    const next = specVal.trim();
    const changing = members.filter((m) => (m[field] ?? "").trim() !== next);
    if (changing.length === 0) { setSpecEdit(null); return; }
    askingRef.current = true;
    const label = SPEC_TITLE[field].split(" —")[0];
    const ok = await confirmIt({
      title: `Set ${label} on ${changing.length} MO${changing.length === 1 ? "" : "s"} of ${bom}?`,
      body: <>Every MO of this BOM takes the same {label}: <b>{next || "blank"}</b>.</>,
      items: changing.map((m) => `${m.mo}: ${m[field] || "—"} → ${next || "—"}`),
      confirmLabel: `Set ${label}`,
    });
    askingRef.current = false;
    if (ok) saveGroupSpec(bom, field);
    else setSpecEdit(null);
  }
  function saveGroupSpec(bom: string, field: SpecField) {
    const fd = new FormData();
    fd.set("bom", bom);
    fd.set("field", field);
    fd.set("value", specVal);
    startTransition(async () => {
      const res = await setGroupOrderSpec(fd);
      if (res.ok) {
        setSpecEdit(null);
      } else setCellErr(res.error ?? "Failed", `g|${bom}|${field}`);
    });
  }

  function saveSpec(mo: string, field: SpecField) {
    const fd = new FormData();
    fd.set("mo", mo);
    fd.set("field", field);
    fd.set("value", specVal);
    startTransition(async () => {
      const res = await setOrderSpec(fd);
      if (res.ok) {
        setSpecEdit(null);
      } else setCellErr(res.error ?? "Failed", `${mo}|${field}`);
    });
  }

  function saveQty(mo: string) {
    const fd = new FormData();
    fd.set("mo", mo);
    fd.set("qty", qtyVal);
    setQtyErr("");
    startTransition(async () => {
      const res = await setOrderQty(fd);
      if (res.ok) {
        setQtyEditMo(null);
      } else {
        setQtyErr(res.error ?? "Failed");
      }
    });
  }
  // filters survive navigating away and back (sessionStorage per tab)
  const [q, setQ] = useSavedFilter("tracker.q");
  // lifecycle: open orders unless the planner asks for more ("" = open, as on
  // the panels). Closed ones only come from the server when asked for: they
  // pile up month after month and made the sheet heavy.
  const [status, setStatus] = useSavedFilter("tracker.status");
  const closedLoading = useClosedRows(status, hasClosed);
  const [month, setMonth] = useSavedFilter("tracker.month"); // monthly plan (import source), "" = all months
  // stage scope: only the picked depts' columns per item (one or SEVERAL), and
  // the summary cards report the furthest picked stage — the wide table
  // becomes readable per department. Stored as a comma-separated list.
  const [stage, setStage] = useSavedFilter("tracker.deptStage"); // e.g. "" | "Cut" | "Cut,Welding"
  // pipeline order, whatever the click order was — Delivered never, for whom its column is switched off
  const stages = useMemo(() => trackerStagesOf(stage).filter((s) => seeDelivered || s !== DELIVERED_STAGE), [stage, seeDelivered]);
  const stageOpts = seeDelivered ? STAGE_OPTS : STAGE_OPTS.filter((o) => o.value !== DELIVERED_STAGE);
  // Close-out is one more pick of the Dept filter: its columns show with nothing
  // picked, and once anything is picked only when Close-out is picked too
  const [closeoutSaved, setCloseoutPick] = useSavedFilter("tracker.closeoutCol"); // "1" = picked
  const closeoutPicked = seeCloseout && closeoutSaved === "1";
  // a department's view has no Achv.; Close-out picked alone keeps it
  const deptScoped = stages.length > 0;
  const scoped = deptScoped || closeoutPicked;
  const showCloseout = showsCloseoutColumns(seeCloseout, scoped, closeoutPicked);
  const toggleStage = (v: string) => {
    const sel = new Set(stage.split(",").filter(Boolean));
    if (sel.has(v)) sel.delete(v);
    else sel.add(v);
    setStage(stageOpts.map((o) => o.value).filter((x) => sel.has(x)).join(","));
  };
  const deptToggle = (o: (typeof STAGE_OPTS)[number]) => (
    <IconToggle
      key={o.value}
      icon={STAGE_ICON[o.value]}
      pressed={stages.includes(o.value)}
      onClick={() => toggleStage(o.value)}
      label={`${o.label} — pick one or more departments; the table and the cards scope to them`}
    />
  );
  // the cards talk about ONE stage: the furthest (most downstream) picked one
  // (Close-out picked alone leaves them at the final stage)
  const cardStage = stages.at(-1) ?? "";
  const [openConfig, setOpenConfig] = useState<string | null>(null); // per-MO "required components" editor

  function saveExcluded(r: MasterTrackerRow, form: HTMLFormElement) {
    const fd = new FormData(form);
    // the six ticks, as ticked — the server turns them into the order's
    // overrides against the KVA/rating rule (forced on, or N/A)
    const required = fd.getAll("req").map(String);
    const out = new FormData();
    out.set("mo", r.mo);
    out.set("required", required.join(","));
    startTransition(async () => {
      const res = await setExcludedItems(out);
      if (res.ok) {
        setOpenConfig(null);
      } else {
        alert(res.error ?? "Failed");
      }
    });
  }

  const holdCount = useMemo(() => rows.filter((r) => r.hold.onHold).length, [rows]);
  // what a close or a reopen from the row menu could not do
  const [closeMsg, setCloseMsg] = useState<{ text: string; ok: boolean } | null>(null);

  // the monthly plans present in the registry, newest first ("July 2026" labels)
  const months = useMemo(() => {
    const seen = new Set<string>();
    for (const r of rows) for (const m of r.months) seen.add(m);
    // a saved month whose orders are all closed keeps its option
    if (month && month !== "—") seen.add(month);
    const key = monthLabelSortKey;
    return [...seen].sort((a, b) => key(b) - key(a)); // unparseable labels sort last
  }, [rows, month]);
  const hasNoMonth = useMemo(() => month === "—" || rows.some((r) => r.months.length === 0), [rows, month]);
  // the plan's week of the month (the sheet's WEEK column) — offered once any order carries one
  const [week, setWeek] = useSavedFilter("tracker.week");
  const weeks = useMemo(() => {
    const opts = rows.some((r) => r.planWeek) ? planWeekOptions(rows.map((r) => r.planWeek)) : [];
    return week && !opts.some((o) => o.value === week) ? [...opts, { value: week, label: week === NO_WEEK ? "No week" : week }] : opts;
  }, [rows, week]);

  // the 🧱 filter: the orders whose material reads green, yellow or red (several may be picked)
  const [matFilter, setMatFilter] = useSavedFilter("tracker.material");
  const matPicked = useMemo(() => new Set(seeMaterial ? matFilter.split(",").filter((m): m is EntryMaterialState => (ENTRY_MATERIAL_STATES as readonly string[]).includes(m)) : []), [matFilter, seeMaterial]);
  const toggleMat = (m: EntryMaterialState) => {
    const next = new Set(matPicked);
    if (next.has(m)) next.delete(m); else next.add(m);
    setMatFilter(ENTRY_MATERIAL_STATES.filter((x) => next.has(x)).join(","));
  };
  // Hide finished: the orders done at the picked departments (or, with none
  // picked, finished) leave the sheet — a department reads only what it owes
  const [hideDoneSaved, setHideDone] = useSavedFilter("tracker.hideDone");
  const hideDone = hideDoneSaved === "1";
  // the picked departments, Delivered with them: done there means delivered in full
  const madeStages = stages;
  const beforeMat = useMemo(
    () => {
      const base = filterMasterTracker(rows, { q, month, status, week });
      return hideDone ? base.filter((r) => !masterDoneAt(r, madeStages)) : base;
    },
    [rows, q, month, status, week, hideDone, madeStages]
  );
  // how many orders each brick would show, under the other filters
  const matCounts = useMemo(() => {
    const n: Record<EntryMaterialState, number> = { ok: 0, partial: 0, missing: 0 };
    for (const r of beforeMat) { const m = materialMarks[r.mo]; if (m) n[m] += 1; }
    return n;
  }, [beforeMat, materialMarks]);
  const afterMat = useMemo(
    () => (matPicked.size === 0 ? beforeMat : beforeMat.filter((r) => { const m = materialMarks[r.mo]; return !!m && matPicked.has(m); })),
    [beforeMat, matPicked, materialMarks]
  );
  // the drawing & nesting filter: the orders whose BOM is at the picked mark
  const [prepSaved, setPrepFilter] = useSavedFilter("tracker.prep");
  const prepFilter: BomPrepFilter = isBomPrepFilter(prepSaved) ? prepSaved : "";
  const prepCounts = useMemo(() => {
    const n: Record<BomPrepState, number> = { none: 0, drawing: 0, nesting: 0 };
    for (const r of afterMat) n[prepStateOf(prepMarks, r.bom)] += 1;
    return n;
  }, [afterMat, prepMarks]);
  const filtered = useMemo(
    () => (prepFilter === "" ? afterMat : afterMat.filter((r) => matchesPrepFilter(prepStateOf(prepMarks, r.bom), prepFilter))),
    [afterMat, prepFilter, prepMarks]
  );
  // the BOM whose drawing & nesting popup is open (from a row's menu)
  const [prepOf, setPrepOf] = useState<string | null>(null);
  const prepTag = (bom: string) => <BomPrepTag line="TR" bom={bom} mark={prepMarks[bomPrepKey(bom)]} canMark={can("tracker.prep")} />;

  const hasActive = !!(q || month || week || scoped || hideDone || matPicked.size > 0 || prepFilter || (status && status !== "open"));
  const resetFilters = () => { setQ(""); setStatus(""); setMonth(""); setWeek(""); setStage(""); setCloseoutPick(""); setMatFilter(""); setHideDone(""); setPrepFilter(""); };
  const activeFilters: TrackerFilter[] = [];
  if (q) activeFilters.push({ key: "q", label: "Search", value: q, onClear: () => setQ("") });
  if (month) activeFilters.push({ key: "month", label: "Plan month", value: month === "—" ? "No month" : month, onClear: () => setMonth("") });
  if (week) activeFilters.push({ key: "week", label: "Week", value: weeks.find((o) => o.value === week)?.label ?? week, onClear: () => setWeek("") });
  if (status && status !== "open") activeFilters.push({ key: "status", label: "Status", value: status === "hold" ? "On hold" : status === "closed" ? "Closed" : "All", onClear: () => setStatus("") });
  for (const m of ENTRY_MATERIAL_STATES.filter((x) => matPicked.has(x))) activeFilters.push({ key: `mat-${m}`, label: "Material", value: MARK_WORDS[m], onClear: () => toggleMat(m) });
  for (const s of stageOpts.filter((o) => stages.includes(o.value))) activeFilters.push({ key: s.value, label: "Dept", value: s.label, onClear: () => toggleStage(s.value) });
  if (closeoutPicked) activeFilters.push({ key: "closeout", label: "Dept", value: "Closed", onClear: () => setCloseoutPick("") });
  if (prepFilter) activeFilters.push({ key: "prep", label: "Drawing", value: prepFilterOptions(prepCounts).find((o) => o.value === prepFilter)?.label.replace(/ \(\d+\)$/, "") ?? "", onClear: () => setPrepFilter("") });
  if (hideDone) activeFilters.push({ key: "hideDone", label: "Hide finished", value: madeStages.length ? madeStages.map(deptLabel).join(", ") : "Finished", onClear: () => setHideDone("") });

  // table shape under the stage filter: only the picked columns per item, no Achv.
  // MO, SOI, BOM, KVA, Required lead the row before the per-item stage columns
  // MO · SOI · Customer · BOM · KVA · Fins · Color · CRC · SFM · Required, then the items
  // an unfolded component ends with its Close-out column, then Delivered
  // the stage columns a component shows: the picked ones, or its own chain
  // (the core frame's has no Painting)
  const stagesOf = (it: Item): readonly string[] => (scoped ? stages : trackerStagesFor(it).filter((s) => seeDelivered || s !== DELIVERED_STAGE));
  // a component's columns in order: the stages it is made through, Close-out, then Delivered
  const madeStagesOf = (it: Item): readonly string[] => stagesOf(it).filter((s) => s !== DELIVERED_STAGE);
  const showsDelivered = (it: Item) => stagesOf(it).includes(DELIVERED_STAGE);
  const closeoutEnd = (it: Item) => (showsDelivered(it) ? "" : COMPONENT_END);
  const closeoutCols = showCloseout ? 1 : 0;
  /** The border after a component, on a stage's cell when it is the component's last column. */
  const stageEnd = (it: Item, s: string) => {
    if (s === DELIVERED_STAGE) return COMPONENT_END;
    return !showCloseout && !showsDelivered(it) && madeStagesOf(it).at(-1) === s ? COMPONENT_END : "";
  };
  const itemColsOf = (it: Item) => (folded(it) ? 1 : stagesOf(it).length + closeoutCols);
  const tableCols =
    1 + COL_KEYS.filter((k) => show(k) && !(deptScoped && k === "achv")).length +
    ITEMS.reduce((n, it) => n + itemColsOf(it), 0);

  // shared BOMs: one summary row per BOM, expandable to its MOs
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (gk: string) =>
    setOpenGroups((s) => {
      const n = new Set(s);
      if (n.has(gk)) n.delete(gk);
      else n.add(gk);
      return n;
    });
  // the heads' own sort and filter, on what the bar's filters leave; the
  // groups follow them, so a BOM with no row left disappears
  const sheet = useSheet(filtered, SHEET_COLS);
  const sheetRows = sheet.rows;
  // each group's MOs in the fill order, even under a head's sort
  const groups = useMemo(() => groupByBomInFillOrder(sheetRows, rows), [sheetRows, rows]);

  // 🔁 months editor: fix a wrongly-tagged plan month (admin)
  const [openMonths, setOpenMonths] = useState<string | null>(null);

  async function dropMonth(r: MasterTrackerRow, m: string) {
    const ok = await confirmIt({
      title: `Remove "${m}" from ${r.mo}?`,
      body: <>It stops showing under that month&apos;s filter. It keeps {r.months.filter((x) => x !== m).join(", ")}.</>,
      confirmLabel: "Remove month",
      danger: true,
    });
    if (!ok) return;
    const fd = new FormData();
    fd.set("mo", r.mo);
    fd.set("month", m);
    startTransition(async () => {
      const res = await removeOrderMonth(fd);
      if (res.ok) {
        setOpenMonths(null);
      } else {
        alert(res.error ?? "Failed");
      }
    });
  }

  // ⭐ priority toggle — the order shows in the priority table on every worklist
  function togglePriority(r: MasterTrackerRow) {
    setPriority([r.mo], !r.priority);
  }
  function setPriority(mos: string[], priority: boolean) {
    const fd = new FormData();
    fd.set("mos", mos.join(","));
    fd.set("priority", String(priority));
    startTransition(async () => {
      const res = await setOrderPriority(fd);
      if (!res.ok) alert(res.error ?? "Failed");
    });
  }

  // 📤 send-to-worklist panel: one MO at a time, dept + qty per item
  const [openPush, setOpenPush] = useState<string | null>(null);
  const [pushDept, setPushDept] = useState<Dept>("Cut");
  const [pushQty, setPushQty] = useState<Record<string, string>>({}); // item -> qty
  const [pushErr, setPushErr] = useState("");

  // what each dept still owes on an item — the push panel's ceiling
  function remainingFor(r: MasterTrackerRow, it: Item, dept: Dept): number {
    const c = r.items[it];
    if (!c.eligible || c.excluded) return 0; // AR/MB the order doesn't need, or N/A
    if (dept === "Painting" && isPaintExempt(it)) return 0; // the core is never painted
    const need = Math.max(0, r.required - c.osp);
    const done = stageValue(c, dept);
    return Math.max(0, need - done);
  }

  function openPushPanel(r: MasterTrackerRow) {
    setOpenPush(openPush === r.mo ? null : r.mo);
    setPushDept("Cut");
    setPushQty(Object.fromEntries(ITEMS.map((it) => [it, String(remainingFor(r, it, "Cut"))])));
    setPushErr("");
  }

  function submitPush(r: MasterTrackerRow) {
    const fd = new FormData();
    fd.set("mo", r.mo);
    fd.set("dept", pushDept);
    for (const it of ITEMS) fd.set(`qty${it}`, pushQty[it] ?? "");
    setPushErr("");
    startTransition(async () => {
      const res = await pushOrderToWorklist(fd);
      if (res.ok) {
        setOpenPush(null);
      } else {
        setPushErr(res.error ?? "Failed");
      }
    });
  }

  // ⏸️ hold / release — from the row's menu. A held order stays here, tinted,
  // and leaves every worklist queue until released.
  function setHold(mos: string[], hold: boolean, note = "") {
    const fd = new FormData();
    fd.set("mos", mos.join(","));
    fd.set("hold", String(hold));
    fd.set("note", note);
    startTransition(async () => {
      const res = await setOrderHold(fd);
      if (!res.ok) alert(res.error ?? "Failed");
    });
  }

  /** What the right-click menu offers for a row: the MO's actions, or the
   *  whole merged BOM's. Permissions decide which entries appear. */
  // the order whose history is open (right-click → History)
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  // the order open in "Edit order" (right-click, admins)
  const [editOf, setEditOf] = useState<string | null>(null);
  function menuEntries(t: MenuTarget): MenuEntry[] {
    if (t.kind === "group") {
      const open = t.members.filter((m) => m.status === "open");
      // a release also lifts the hold of an MO closed since
      const held = t.members.filter((m) => m.hold.onHold);
      const free = open.filter((m) => !m.hold.onHold);
      const e: MenuEntry[] = [{ heading: `${t.bom} — ${t.members.length} MOs` }];
      if (can("tracker.status")) {
        e.push(
          { key: "hold", icon: Pause, label: `Put ${free.length} open MO${free.length === 1 ? "" : "s"} on hold`, disabled: free.length === 0, hint: "Pauses every open MO of this BOM: they stay here, tinted, leave every worklist queue, and nothing is recorded on them until released", prompt: { placeholder: "Reason (optional) — e.g. waiting for CRC", submit: "Hold", onSubmit: (note) => setHold(free.map((m) => m.mo), true, note) } },
          { key: "release", icon: Play, label: `Release ${held.length} from hold`, disabled: held.length === 0, onSelect: () => setHold(held.map((m) => m.mo), false) },
          { sep: true }
        );
      }
      // the head row does what an MO row does — for every MO under it
      const live = t.members.filter((m) => m.status !== "closed");
      if (can("tracker.priority") && live.length > 0) {
        const allPrio = live.every((m) => m.priority);
        e.push({ key: "prio", icon: Star, label: allPrio ? `Remove priority from ${live.length} MOs` : `Flag ${live.length} MOs as priority`, onSelect: () => setPriority(live.map((m) => m.mo), !allPrio) });
      }
      if (can("tracker.status")) {
        const done = groupDone(t.members);
        const closed = t.members.filter((m) => m.status === "closed");
        e.push(
          { key: "close", icon: Check, label: `Close ${done.length} finished MO${done.length === 1 ? "" : "s"}`, disabled: done.length === 0, hint: "Only a finished order — every component through its last stage — can close by hand", onSelect: () => void changeGroupStatus(t.bom, done, "closed") },
          { key: "reopen", icon: RotateCcw, label: `Reopen ${closed.length} closed MO${closed.length === 1 ? "" : "s"}`, disabled: closed.length === 0, hint: "They come back on the daily screens; close them again any time", onSelect: () => void changeGroupStatus(t.bom, closed, "open") },
          { sep: true }
        );
      }
      e.push({ key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `${BOM_PREP_WORDS[prepStateOf(prepMarks, t.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(t.bom) });
      e.push({ key: "trace", icon: Search, label: "Open trace for this BOM", href: traceHref({ bom: t.bom, line: "TR" }) });
      return e;
    }
    const r = t.row;
    const closed = r.status === "closed";
    const done = r.required > 0 && r.complete >= r.required;
    const e: MenuEntry[] = [{ heading: r.mo }];
    if (can("admin")) e.push({ key: "edit", icon: PencilLine, label: "Edit order…", hint: "Every field of the order, the MO included", onSelect: () => setEditOf(r.mo) }, { sep: true });
    if (can("tracker.status")) {
      if (r.hold.onHold) e.push({ key: "release", icon: Play, label: "Release hold", hint: holdLabel(r.hold), onSelect: () => setHold([r.mo], false) });
      else e.push({ key: "hold", icon: Pause, label: "Put on hold", disabled: closed, hint: closed ? "A closed order cannot be held — reopen it first" : "Pauses the order: it stays here, tinted, leaves every worklist queue, and nothing is recorded on it until released", prompt: { placeholder: "Reason (optional) — e.g. waiting for CRC", submit: "Hold", onSubmit: (note) => setHold([r.mo], true, note) } });
    }
    if (can("tracker.priority") && !closed) e.push({ key: "prio", icon: Star, label: r.priority ? "Remove priority flag" : "Flag as priority", hint: "A priority order shows in the dedicated table on top of every dept worklist", onSelect: () => togglePriority(r) });
    if (can("tracker.push") && !closed) e.push({ key: "push", icon: Send, label: "Send to a worklist", hint: "Pick the dept, items and quantities", onSelect: () => openPushPanel(r) });
    if (can("tracker.components")) e.push({ key: "comp", icon: Settings, label: "Required components", hint: "Which components this project actually needs", onSelect: () => setOpenConfig(openConfig === r.mo ? null : r.mo) });
    if (can("tracker.status")) {
      e.push({ sep: true });
      if (closed) e.push({ key: "reopen", icon: RotateCcw, label: "Reopen order", hint: "It comes back on the daily screens; close it again any time", onSelect: () => changeStatus(r.mo, "open") });
      else e.push({ key: "close", icon: Check, label: "Close order", disabled: !done, hint: done ? "It leaves the daily screens; reopen any time" : "Only a finished order — every component through its last stage — can close", onSelect: () => changeStatus(r.mo, "closed") });
    }
    e.push({ sep: true }, { key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `BOM ${r.bom}: ${BOM_PREP_WORDS[prepStateOf(prepMarks, r.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(r.bom) });
    e.push({ key: "trace", icon: Search, label: "Open trace", href: traceHref({ mo: r.mo, line: "TR" }) });
    e.push({ key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) });
    return e;
  }

  /** The open MOs of a merged BOM the customer has received in full. */
  function groupDone(members: MasterTrackerRow[]) {
    return members.filter((m) => m.status === "open" && m.required > 0 && m.complete >= m.required);
  }

  async function changeGroupStatus(bom: string, members: MasterTrackerRow[], next: "open" | "closed") {
    if (members.length === 0) return;
    if (next === "closed") {
      const ok = await confirmIt({
        title: `Close ${members.length} order${members.length === 1 ? "" : "s"} of ${bom}?`,
        body: <>They drop out of the daily screens; you can reopen any of them any time.</>,
        items: members.map((r) => `${r.mo} · ${r.bom}${r.customer ? ` · ${r.customer}` : ""} — ${r.required} pcs`),
        confirmLabel: `Close ${members.length}`,
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mos", members.map((m) => m.mo).join(","));
    fd.set("status", next);
    startTransition(async () => {
      const res = await setOrderStatus(fd);
      if (!res.ok) alert(res.error ?? "Failed");
    });
  }

  async function changeStatus(mo: string, next: "open" | "closed") {
    if (next === "closed") {
      const r = rows.find((x) => x.mo === mo);
      const ok = await confirmIt({
        title: `Close order ${mo}?`,
        body: <>It drops out of the daily screens; you can reopen it any time.</>,
        items: r ? [`${r.mo} · ${r.bom}${r.customer ? ` · ${r.customer}` : ""} — ${r.required} pcs`] : undefined,
        confirmLabel: "Close order",
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mo", mo);
    fd.set("status", next);
    setCloseMsg(null);
    startTransition(async () => {
      const res = await setOrderStatus(fd);
      if (!res.ok) setCloseMsg({ text: res.error ?? "Failed", ok: false });
    });
  }

  // Per-component progress for exactly the orders shown in the table:
  // need = required − OSP (excluded items don't count). Done = the FINAL stage
  // by default, or the FILTERED stage when a dept is picked — cards and table
  // always talk about the same stage.
  const itemStats = trackerItemStats(filtered, cardStage);

  // the printed sheet is very wide unfiltered (six components × four stages);
  // it only fits A4 landscape at the tighter `print-tight` step. A dept-scoped
  // view has far fewer columns and keeps the roomier size.
  const stageCols = ITEMS.reduce((n, it) => n + stagesOf(it).length + closeoutCols, 0);

  return (
    // On desktop the page fills the viewport below the nav so the cards +
    // filters stay put and ONLY the table scrolls (with its header pinned).
    // `print-flow` hands the height back to the paper: a fixed-height scroller
    // would print one page and clip everything under it.
    <div className="tracker-view view-pinned print-flow md:flex md:flex-col md:h-[var(--page-fill)]">
      {/* a plan import brought a different qty for these orders — waiting on the planner */}
      <PendingQtyBanner rows={rows} />
      {loose && <LooseOutputBanner boms={loose} />}
      {/* what the sheet is showing — filters don't survive onto paper otherwise */}
      <PrintScope
        parts={[
          scoped && `Departments: ${[...stages.map(deptLabel), ...(closeoutPicked ? ["Closed"] : [])].join(", ")}`,
          !!month && `Plan month: ${month}`,
          `Status: ${status === "closed" ? "Closed" : status === "open" ? "Open" : "All"}`,
          !!q && `Search: "${q}"`,
          `${filtered.length} of ${rows.length} rows`,
        ]}
      />

      <PageHead title="Plan Tracker" sub="One row per order, every stage" />

      <TrackerScope filters={activeFilters} onReset={resetFilters} />

      <FilterBar wrapUp
        count={sheet.rows.length}
        total={rows.length}
        onReset={resetFilters}
        showReset={false}
        hasActive={hasActive}
        head={
          <>
            <LineSwitch />
            <PlanViewToggle value="monthly" />
            <SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / Customer / KVA…" settle />
            {photoDepts.length > 0 && <PhotoOutputReader depts={photoDepts} iconOnly />}
            {barTools}
          </>
        }
      >
        <SelectFilter
          label="Plan month"
          value={month}
          onChange={setMonth}
          options={[
            ...months.map((m) => ({ value: m, label: m })),
            ...(hasNoMonth ? [{ value: "—", label: "No month" }] : []),
          ]}
        />
        {weeks.length > 0 && <SelectFilter label="Week" value={week} onChange={setWeek} options={weeks} />}
        {/* multi-pick dept toggle: show only the ticked stages' columns */}
        <div className="col-span-full flex min-w-0 flex-col gap-1 text-sm sm:col-span-1 sm:flex-row sm:items-center sm:gap-1.5">
          <span className="filter-label max-sm:hidden">Dept</span>
          <div className="chip-row sm:flex sm:flex-wrap sm:gap-1">
            {stageOpts.filter((o) => o.value !== DELIVERED_STAGE).map(deptToggle)}
            {/* Close-out sits where its column does: after the making stages, before Delivered */}
            {seeCloseout && <CloseoutPick pressed={closeoutPicked} onToggle={() => setCloseoutPick(closeoutPicked ? "" : "1")} />}
            {stageOpts.filter((o) => o.value === DELIVERED_STAGE).map(deptToggle)}
          </div>
        </div>
        {/* the 🧱 filter: green every BOM material set, yellow some, red none */}
        <IconToggle
          icon={EyeOff}
          pressed={hideDone}
          onClick={() => setHideDone(hideDone ? "" : "1")}
          label={madeStages.length
            ? `Hide finished — leave out the orders done at ${madeStages.map(deptLabel).join(" and ")} in full`
            : "Hide finished — leave out the orders finished in full (painted; the core frame shot blasted). Pick a department to hide what it has finished"}
        />
        {seeMaterial && <div className="col-span-full flex min-w-0 items-center gap-1.5 text-sm sm:col-span-1">
          <div className="flex flex-wrap gap-1">
            {(["ok", "partial", "missing"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => toggleMat(m)}
                aria-pressed={matPicked.has(m)}
                // the brick keeps its own colour, so a picked one is marked by its frame, not a fill
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition-colors hover:border-brand ${matPicked.has(m) ? "border-brand bg-brand-light ring-1 ring-brand" : "bg-surface"}`}
                title={`Show only the orders with ${MARK_WORDS[m]} — pick one or more`}
                aria-label={`Material: ${MARK_WORDS[m]} (${matCounts[m]})`}
              >
                <MaterialBrick state={m} />
                <span className="tabnum">{matCounts[m]}</span>
              </button>
            ))}
          </div>
        </div>}
        <FilterSelect
          label="Drawing"
          value={prepFilter}
          onChange={(v) => setPrepFilter(v)}
          title="The orders whose BOM's drawing & nesting is at this mark"
          options={prepFilterOptions(prepCounts)}
        />
        <FilterSelect
          label="Status"
          value={status || "open"}
          emptyValue="open"
          onChange={(v) => setStatus(v === "open" ? "" : v)}
          options={[
            { value: "open", label: "Open" },
            { value: "closed", label: `Closed (${closedTotal})` },
            { value: "hold", label: `On hold (${holdCount})` },
            { value: "all", label: "All" },
          ]}
        />
        {closeMsg && <span role="status" className={`text-xs font-semibold ${closeMsg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{closeMsg.text}</span>}
      </FilterBar>


      {/* per-component plan progress — remaining / of total / execution % (display only) */}
      {/* the cards share the page's width between them */}
      <div className={`print-keep ${RING_GRID} mb-3`}>
        {itemStats.map(({ it, doneWord, need, done }) => (
          <RingCard key={it} label={it} name={ITEM_NAME[it]} color={itemColor(it)} note={doneWord} done={done} need={need} wide compact />
        ))}
      </div>


      <TableFrame sheet={sheet} className={`print-flow print-fit print-tracker ${stageCols > 12 ? "print-tight" : ""} erp-scroll bg-surface border rounded-[10px] overflow-auto md:shrink md:min-h-0`} density="own">
        <table className="erp-table grid-lines w-full border-collapse" data-cols-named>
          <thead className="sticky top-0 z-10">
            <tr>
              {show("mo") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.mo}>MO<SheetButton col="mo" name="MO" /></th>}
              {show("soi") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.soi} title="Sales order item">SOI<SheetButton col="soi" name="SOI" /></th>}
              {show("customer") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.customer} title="The plan sheet's customer column">Customer<SheetButton col="customer" name="Customer" /></th>}
              <th rowSpan={2} className={`p-1 text-left stick`} style={idLayout.at.bom}>
                <FoldButton open={anyOn(ID_GROUP)} onClick={() => toggleCols(ID_GROUP)} label="BOM" title={anyOn(ID_GROUP) ? "Fold MO, SOI and Customer away — BOM stays" : "Show MO, SOI and Customer"} />
                <SheetButton col="bom" name="BOM" />
              </th>
              {show("kva") && <th rowSpan={2} className="p-2">KVA<SheetButton col="kva" name="KVA" /></th>}
              {show("color") && <th rowSpan={2} className="p-2" title="Colour RAL — typed here; the import never writes it">Color<SheetButton col="color" name="Color" /></th>}
              {show("crc") && <th rowSpan={2} className="p-2" title="CRC size — typed here; the import never writes it">CRC<SheetButton col="crc" name="CRC" /></th>}
              {show("sfm") && <th rowSpan={2} className="p-2" title="SFM — typed here; the import never writes it">SFM<SheetButton col="sfm" name="SFM" /></th>}
              {show("required") && (
                <th rowSpan={2} className={`p-1 ${REQ_CLS}`} style={REQ_STICK}>
                  <FoldButton open={anyOn(SPEC_GROUP)} onClick={() => toggleCols(SPEC_GROUP)} label="Required" title={anyOn(SPEC_GROUP) ? "Fold KVA, Color, CRC and SFM away" : "Show KVA, Color, CRC and SFM"} back />
                  <SheetButton col="required" name="Required" />
                </th>
              )}
              {/* Fins belongs with the components, not with the specs: it is
                  welded onto the tank like the rest, so it reads immediately
                  before the Core Frame. Typed here, never imported. */}
              {show("fins") && <th rowSpan={2} className="p-2" title="Fins — typed here; the import never writes it">Fins<SheetButton col="fins" name="Fins" /></th>}
              {ITEMS.map((it) => (
                <th key={it} colSpan={itemColsOf(it)} className="p-1 border-r border-border-strong on-tint" style={{ boxShadow: `inset 0 3px 0 ${ITEM_TINT[it]}` }}>
                  <button
                    type="button"
                    onClick={() => toggleCollapsed(it)}
                    aria-expanded={!folded(it)}
                    className="print-as-text inline-flex items-center gap-1 rounded px-1 hover:bg-surface-3"
                    title={folded(it) ? `${ITEM_NAME[it]} — show its stages` : `${ITEM_NAME[it]} — fold its stages into one made % column`}
                  >
                    <ChevronRight size={12} className={`shrink-0 transition-transform ${folded(it) ? "" : "rotate-90"}`} aria-hidden />
                    <span className="font-bold tracking-wider">{it}</span>
                    {!folded(it) && <span className="ml-0.5 font-medium normal-case tracking-normal text-muted">{ITEM_NAME[it]}</span>}
                  </button>
                </th>
              ))}
              {!deptScoped && show("achv") && <th rowSpan={2} className="p-2">Achv.<SheetButton col="achv" name="Achievement" /></th>}
              {show("status") && <th rowSpan={2} className="p-2 no-print">Status<SheetButton col="status" name="Status" /></th>}
            </tr>
            <tr>
              {ITEMS.map((it) => (
                <Fragment key={it}>
                  {folded(it) ? <th data-col={`${it}:made`} className="p-1 font-semibold on-tint border-r border-border-strong" title={`${ITEM_NAME[it]} made through its final stage`}>Made %<SheetButton col={`${it}:made`} name={`${ITEM_NAME[it]} made %`} /></th>
                    : <>
                      {madeStagesOf(it).map((s) => <StageHead key={s} stage={s} item={it} end={!!stageEnd(it, s)} />)}
                      {showCloseout && <th data-col={`${it}:closeout`} className={`p-1 font-semibold closeout-col ${closeoutEnd(it)}`} title="Closed — each order's Delivered when this column was opened, plus the Close-out log rows ticked Done since, each on the MO it was recorded against">Closed<SheetButton col={`${it}:closeout`} name={`${ITEM_NAME[it]} closed`} /></th>}
                      {showsDelivered(it) && <StageHead stage={DELIVERED_STAGE} item={it} end />}
                    </>}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={tableCols}>
                {closedLoading ? <div className="dt-note p-4 text-center text-muted">Loading closed orders…</div>
                  : rows.length === 0 && closedTotal === 0
                    ? <TableEmpty title="No orders yet" hint="The tracker fills from the month's plan, imported on the Orders Registry." action={<PageLink admin href="/orders">Import a monthly plan</PageLink>} />
                    : hasActive
                      ? <TableEmpty filtered title="No row matches the filters" action={<button type="button" className="btn btn-sm btn-secondary" onClick={resetFilters}>Clear the filters</button>} />
                      : <TableEmpty title="No open order" hint="Every order is closed — pick Closed or All in Status to read them." />}
              </EmptyRow>
            )}
            {groups.map(([gBom, members]) => {
              if (members.length === 1) return renderRow(members[0]);
              const open = openGroups.has(gBom);
              const sum = (f: (r: MasterTrackerRow) => number) => members.reduce((s, r) => s + f(r), 0);
              const gReq = sum((r) => r.required);
              const gComplete = sum((r) => r.complete);
              const gAch = gReq > 0 ? gComplete / gReq : null;
              const urgentCount = members.filter((m) => m.urgent).length;
              const gKva = members.find((m) => m.kva)?.kva ?? "—";
              const heldCount = members.filter((m) => m.hold.onHold).length;
              const allHeld = heldCount === members.length;
              // one customer reads as itself; a BOM shared by two reads "…" until the group is opened
              const gCustomer = agreedSpec(members.map((m) => m.customer));
              return (
                <Fragment key={`g|${gBom}`}>
                  <tr
                    className={`casc-head cursor-pointer ${open ? "is-open" : ""}`}
                    onClick={() => toggleGroup(gBom)}
                    onContextMenu={(e) => rowMenu.open(e, { kind: "group", bom: gBom, members })}
                    style={allHeld ? { background: HOLD_TINT } : undefined}
                    title={open ? "Collapse MOs" : "Show the MOs inside this BOM · right-click for actions"}
                  >
                    {(() => {
                      const pills = (
                        <>
                          <span className="pill pill-muted" title={`${members.length} MOs share this BOM`}>{members.length} MOs</span>
                          {urgentCount > 0 && <RowMark kind="urgent" title={`${urgentCount} urgent`} count={urgentCount} />}
                          {heldCount > 0 && <RowMark kind="hold" title={allHeld ? "Every MO of this BOM is on hold" : `${heldCount} of ${members.length} MOs on hold — open the group`} count={allHeld ? undefined : `${heldCount}/${members.length}`} />}
                        </>
                      );
                      const chevron = <ChevronRight size={14} className={`shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-90" : ""}`} aria-hidden />;
                      const bomLink = <Link href={traceHref({ bom: gBom, line: "TR" })} onClick={(e) => e.stopPropagation()} className="text-brand-ink hover:underline whitespace-nowrap">{gBom}</Link>;
                      return (
                        <>
                          {moOn && (
                            <td className={`p-2 font-bold text-xs stick`} style={idLayout.at.mo}>
                              <span className="flex flex-wrap items-center gap-1">{chevron}{pills}{prepTag(gBom)}{seeMaterial && <MoMaterialButton mos={members.map((m) => m.mo)} items={materialItems(members)} label={`${gBom} — ${members.length} MOs`} state={combineMaterialStates(members.flatMap((m) => (materialMarks[m.mo] ? [materialMarks[m.mo]] : [])))} />}</span>
                            </td>
                          )}
                          {/* the group names its MOs by count, not by list — its SOIs
                              read the same way: each one sits on its own MO row, which
                              expanding the group reveals. */}
                          {show("soi") && (
                            <td className={`p-2 whitespace-nowrap stick`} style={idLayout.at.soi}>
                              <Soi soi={null} />
                            </td>
                          )}
                          {show("customer") && (
                            <td className={`p-2 text-xs stick`} style={idLayout.at.customer} title={gCustomer === null ? `${members.length} MOs for more than one customer — open the group` : gCustomer || undefined}>
                              <span className="block truncate">{gCustomer === null ? <span className="text-muted">…</span> : gCustomer || <span className="text-muted">—</span>}</span>
                            </td>
                          )}
                          {/* without the MO column, BOM carries the group's chevron and marks */}
                          <td className={`p-2 font-bold text-xs whitespace-nowrap stick`} style={idLayout.at.bom} title={gCustomer ? `${gBom} · ${gCustomer}` : gBom}>
                            {moOn ? bomLink : <span className="flex flex-wrap items-center gap-1">{chevron}{bomLink}{pills}{prepTag(gBom)}{seeMaterial && <MoMaterialButton mos={members.map((m) => m.mo)} items={materialItems(members)} label={`${gBom} — ${members.length} MOs`} state={combineMaterialStates(members.flatMap((m) => (materialMarks[m.mo] ? [materialMarks[m.mo]] : [])))} />}</span>}
                          </td>
                        </>
                      );
                    })()}
                    {show("kva") && <td className="p-2 text-xs whitespace-nowrap text-muted text-center">{gKva}</td>}
                    {show("color") && groupSpecCell(gBom, members, "colorRal")}
                    {show("crc") && groupSpecCell(gBom, members, "crcSize")}
                    {show("sfm") && groupSpecCell(gBom, members, "sfm")}
                    {show("required") && <td className={`p-2 text-center font-bold ${REQ_CLS}`} style={REQ_STICK}><Num v={gReq} /></td>}
                    {show("fins") && groupFinsCell(gBom, members)}
                    {ITEMS.map((it) =>
                      folded(it) ? (
                        <Fragment key={it}>{groupShareCell(members, it)}</Fragment>
                      ) : (
                        <Fragment key={it}>
                          {madeStagesOf(it).map((s) => (
                            <Fragment key={s}>{s === "Painting" && isPaintExempt(it) ? notPaintedCell(it) : groupCell(gBom, members, it, s)}</Fragment>
                          ))}
                          {showCloseout && groupCloseoutCell(gBom, members, it)}
                          {showsDelivered(it) && groupCell(gBom, members, it, DELIVERED_STAGE)}
                        </Fragment>
                      )
                    )}
                    {!deptScoped && show("achv") && <AchCell ach={gAch} />}
                    {show("status") && (() => {
                      // the MO rows' status cell, for all of them
                      const closedN = members.filter((m) => m.status === "closed").length;
                      return <StatusCell closed={closedN === members.length} {...groupStatusWords(closedN, members.length)} />;
                    })()}
                  </tr>
                  {open && members.map((m, i) => renderRow(m, true, i === members.length - 1))}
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
      {prepOf && <BomPrepModal line="TR" bom={prepOf} onClose={() => setPrepOf(null)} />}
      {fillOrderDialog}
    </div>
  );

  /** One spec cell on an MO row: click the value to type a new one. Free text
   *  — a spec is a size on some orders and a dash on others, and the dashes he
   *  types are worth keeping as typed. */
  function specCell(r: MasterTrackerRow, field: SpecField) {
    const key = `${r.mo}|${field}`;
    const val = r[field];
    return (
      <td key={field} className="p-2 text-xs whitespace-nowrap text-center">
        {specEdit === key ? (
          <input
            value={specVal}
            autoFocus
            onChange={(e) => setSpecVal(e.target.value)}
            onBlur={() => saveSpec(r.mo, field)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveSpec(r.mo, field);
              if (e.key === "Escape") setSpecEdit(null);
            }}
            className="w-20 border rounded-md px-1 py-0.5 text-center bg-surface"
            disabled={pending}
            aria-label={`${SPEC_TITLE[field].split(" —")[0]} for ${r.mo}`}
          />
        ) : can("tracker.qty") ? (
          <button
            type="button"
            className={`w-full ${val ? "font-semibold" : "text-muted"}`}
            title={SPEC_TITLE[field]}
            onClick={() => { setSpecEdit(key); setSpecVal(val ?? ""); }}
          >
            {val || "—"}
          </button>
        ) : (
          <span className={val ? "font-semibold" : "text-muted"}>{val || "—"}</span>
        )}
      </td>
    );
  }

  /** The same spec cell on a MERGED BOM row. The value there stands for the
   *  whole group, so typing it writes it to EVERY MO underneath — the planner
   *  sets a BOM's colour once, not once per MO. A group whose MOs disagree
   *  reads "…" until he types a value, which then makes them agree. */
  function groupSpecCell(gBom: string, members: MasterTrackerRow[], field: SpecField) {
    const key = `g|${gBom}|${field}`;
    const val = agreedSpec(members.map((m) => m[field]));
    const label = SPEC_TITLE[field].split(" —")[0];
    const shown = val === null ? "…" : val || "—";
    const note = `${label} — typing it here sets the SAME value on all ${members.length} MOs of ${gBom}`;
    return (
      <td key={field} className="p-2 text-xs whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
        {specEdit === key ? (
          <input
            value={specVal}
            autoFocus
            onChange={(e) => setSpecVal(e.target.value)}
            onBlur={() => commitGroupSpec(gBom, members, field)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitGroupSpec(gBom, members, field);
              if (e.key === "Escape") setSpecEdit(null);
            }}
            className="w-20 border rounded-md px-1 py-0.5 text-center bg-surface"
            disabled={pending}
            aria-label={`${label} for every MO of ${gBom}`}
          />
        ) : can("tracker.qty") ? (
          <button
            type="button"
            className={`w-full ${val ? "font-semibold" : "text-muted"}`}
            title={note}
            onClick={() => { setCellErr(""); setSpecEdit(key); setSpecVal(val ?? ""); }}
          >
            {shown}
          </button>
        ) : (
          <span className={val ? "font-semibold" : "text-muted"}>{shown}</span>
        )}
      </td>
    );
  }

  /** Fins on a merged row is a COUNT, not a shared spec: its figure is the sum
   *  of the MOs under it, the way every other number on this row is. It only
   *  adds up while each MO's Fins reads as a number — the column is free text,
   *  and a group holding "2 rows" beside "3" would sum to nonsense, so that
   *  one falls back to the agreed-value reading instead. */
  function groupFinsCell(gBom: string, members: MasterTrackerRow[]) {
    const group = finsGroup(members.map((m) => ({ mo: m.mo, required: m.required, fins: m.fins })));
    const k = `g|${gBom}|fins`;
    const editing = editKey === k;
    const editable = group !== null && can("tracker.qty");
    const added = editing && group ? Number(editVal) - group.current : 0;
    const tanks = members.reduce((s, m) => s + m.required, 0);
    const cellErr = errFor(k);

    function save() {
      const fd = new FormData();
      fd.set("bom", gBom);
      fd.set("total", editVal);
      fd.set("mos", members.map((m) => m.mo).join(","));
      setCellErr("");
      startTransition(async () => {
        const res = await setGroupFins(fd);
        if (res.ok) {
          setEditKey(null);
        } else setCellErr(res.error ?? "Failed", k);
      });
    }

    return (
      <td className="p-2 text-xs whitespace-nowrap text-center font-semibold tabnum" onClick={(e) => e.stopPropagation()}>
        {editing && group ? (
          <span className="inline-flex flex-col items-center gap-0.5">
            <span className="inline-flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={tanks}
                value={editVal}
                autoFocus
                onChange={(e) => { setEditVal(e.target.value); setCellErr(""); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") save();
                  if (e.key === "Escape") setEditKey(null);
                }}
                className="w-16 border rounded-md px-1 py-0.5 text-center font-bold tabnum bg-surface text-foreground"
                disabled={pending}
              />
              <button type="button" onClick={save} disabled={pending} className="text-ok-fg font-extrabold px-0.5" title={`Save — spread over the ${members.length} MOs in order`} aria-label="Save"><Check size={14} strokeWidth={3} aria-hidden /></button>
              <button type="button" onClick={() => setEditKey(null)} disabled={pending} className="text-muted px-0.5" title="Cancel" aria-label="Cancel"><X size={14} aria-hidden /></button>
            </span>
            {/* which MOs the number lands on, before it is saved — the same
                rule the server writes with */}
            {added !== 0 && !cellErr && (
              <span className={`text-[11px] font-bold whitespace-nowrap ${added > 0 ? "text-ok-fg" : "text-bad-fg"}`}>
                {spreadWords(spreadOverGroup(group.members, added)) || (added > 0 ? `+${added}` : `−${-added}`)}
              </span>
            )}
            {cellErr && <span className="text-[11px] text-bad-fg whitespace-normal max-w-48 text-start leading-tight font-normal">{cellErr}</span>}
          </span>
        ) : editable ? (
          <button
            type="button"
            onClick={() => { setEditKey(k); setEditVal(String(group!.current)); setCellErr(""); }}
            disabled={pending}
            className="print-as-text w-full min-w-8 rounded px-1 py-0.5 tabnum hover:ring-2 hover:ring-brand/60 transition-shadow cursor-text"
            title={`Fins on the WHOLE BOM — how many of its ${tanks} tanks carry fins. Type the group's figure: it fills each MO to its own quantity before the next, and a reduction comes off the last MOs first.`}
          >
            {group!.current > 0 ? group!.current.toLocaleString("en-US") : <span className="opacity-60">—</span>}
          </button>
        ) : group ? (
          group.current > 0 ? group.current.toLocaleString("en-US") : <span className="opacity-60">—</span>
        ) : (
          <span title="One of these MOs has Fins written as text — expand the group and set them one at a time">
            {agreedSpec(members.map((m) => m.fins)) || "…"}
          </span>
        )}
      </td>
    );
  }

  /** One stage cell on a single-MO row. For depts the user can edit, clicking
   *  the number opens an inline editor: type the NEW cumulative total, the
   *  difference is recorded in the Daily Log dated today (and flows to the
   *  dept's worklist). A LOWER total records a NEGATIVE correction entry —
   *  the chain guard (painted ≤ welded ≤ cut ≤ order) blocks contradictions. */
  function stageCell(r: MasterTrackerRow, it: Item, dept: string, value: number, bottleneck = false) {
    const k = `${r.mo}|${it}|${dept}`;
    const target = Math.max(0, r.required - r.items[it].osp);
    const state = stageState(value, target, r.hold.onHold);
    const left = Math.max(0, target - value);
    const status = value <= 0 ? `nothing yet of ${target}` : left > 0 ? `${value} of ${target} — ${left} left` : `all ${target} done`;
    const col = `${it}|${dept}`;
    const editing = editKey === k;
    // on hold: its cells take no total until the hold is released
    const editable = editableDepts.includes(dept) && !r.hold.onHold;
    const added = editing && editVal !== "" ? Number(editVal) - value : 0;
    const err = errFor(k);

    // leaving the cell records it: an unchanged or emptied figure just closes
    function commit() {
      const typed = editVal;
      if (!closeCell(k)) return;
      if (typed === "" || Number(typed) === value) return;
      const fd = new FormData();
      // typed on the Plan Tracker, behind its own key (tracker.editAll)
      fd.set("source", "tracker");
      fd.set("dept", dept);
      fd.set("bom", r.bom);
      fd.set("mo", r.mo);
      fd.set("item", it);
      fd.set("total", typed);
      // the figure the total was typed from — the server refuses it if the
      // ledger has moved on since the page loaded
      fd.set("base", String(value));
      startTransition(async () => {
        // more on this MO while one ahead of it in the BOM's fill order still
        // has room is asked about first (the server judges it)
        const res = await recordInOrder(recordTrackerTotal, fd);
        if (!res.ok) setCellErr(res.error ?? "Failed", k);
      });
    }

    return (
      <td
        className={`stage-cell ${editable ? "stage-editable" : ""} ${state} ${!editing && meterStyle(value, target) ? "stage-meter" : ""} ${bottleneck ? "stage-bottleneck" : ""} p-1 text-center tabnum ${stageEnd(it, dept)}`}
        style={editing ? undefined : meterStyle(value, target)}
        title={editable ? undefined : `${deptLabel(dept)} · ${it}: ${status}${bottleneck ? " · the stage holding this order back" : ""}${r.hold.onHold ? ` · ${HOLD_LOCKED}` : ""} · ${floorRecordedWords(dept)}`}
      >
        {editing ? (
          <span className="inline-flex flex-col items-center gap-0.5">
            <CellInput
              col={col}
              value={editVal}
              selectAll={selectRef.current}
              label={`${deptLabel(dept)} ${it} total for ${r.mo}`}
              onChange={(v) => { setEditVal(v); setCellErrState(null); }}
              onCommit={commit}
              onCancel={() => closeCell(k)}
            />
            {added > 0 && <span className="text-[11px] font-bold text-ok-fg whitespace-nowrap">+{added} today</span>}
            {added < 0 && (
              <span className="text-[11px] font-bold text-bad-fg whitespace-nowrap" title="Recorded as a negative correction entry in today's Daily Log">
                −{-added} correction
              </span>
            )}
            {/* the editor itself never prints — the sheet still shows the
                figure on record, not a blank cell mid-edit */}
            <span className="print-only tabnum">{value}</span>
          </span>
        ) : editable ? (
          <span className="relative inline-flex flex-col items-center gap-0.5 w-full">
            <button
              type="button"
              data-nav={col}
              onClick={() => openCell(k, String(value), true)}
              onKeyDown={(e) => cellKeys(e, (d) => openCell(k, d, false))}
              // print-as-text: the figure IS the cell — print CSS blanks buttons
              // inside tables, which would empty every editable stage cell
              className={`print-as-text w-full min-w-8 rounded px-1 py-1 tabnum hover:ring-2 hover:ring-brand/60 focus:ring-2 focus:ring-brand focus:outline-none transition-shadow cursor-text ${err ? "ring-2 ring-bad-fg" : ""}`}
              title={`${deptLabel(dept)} · ${r.mo} · ${it}: ${status}${bottleneck ? " · the stage holding this order back" : ""} — type the NEW total (a lower one records a correction in today's Daily Log); arrows move, Escape drops it`}
              aria-label={`${deptLabel(dept)} ${it} for ${r.mo}: ${value}`}
            >
              {value > 0 ? value : <span className="print-only">0</span>}
            </button>
            {err && <CellAlert>{err}</CellAlert>}
          </span>
        ) : (
          value > 0 ? value : ""
        )}
      </td>
    );
  }

/** The spread a group-row edit will make, in words — the same rule the server
 *  records with, read off the rows already on screen. Empty when nothing of
 *  the quantity fits, which is the server's refusal shown early. */
function spreadPreview(members: MasterTrackerRow[], it: Item, dept: string, delta: number, weekNeeds: readonly Record<string, number>[]): string {
  const stage = weeklyStageOfDept(dept, it);
  const needs = weekNeeds.map((w) => new Map(members.map((m) => [m.mo, stage ? (w[`${m.mo}|${it}|${stage}`] ?? 0) : 0])));
  return spreadWords(spreadWeeksFirst(groupCaps(members, it, dept), needs, delta));
}

/** The members that take this component, each with the room it has at the
 *  stage — what a group spread (and the out-of-order check) reads. */
function groupCaps(members: readonly MasterTrackerRow[], it: Item, dept: string): GroupMember[] {
  return members
    .filter((m) => m.items[it].eligible && !m.items[it].excluded)
    .map((m) => {
      // on hold: no part in a spread until released — the server's own rule (memberRoom)
      if (m.hold.onHold) return { mo: m.mo, ...HELD_ROOM };
      const c = m.items[it];
      const caps = capsFor(
        { required: m.required, cut: c.cut, weld: c.weld, paint: c.paint, shp: c.shp, delivered: c.delivered, osp: c.osp, eligible: true, paintExempt: isPaintExempt(it) },
        dept
      );
      return { mo: m.mo, capAdd: caps.add, capSub: caps.sub };
    });
}

  /** One stage cell on a BOM GROUP row: shows the members' sum, and (with the
   *  stage's tracker permission) records directly on the whole BOM — type the
   *  NEW group total and the difference is DISTRIBUTED over the member MOs in
   *  the order shown: each absorbs up to its chain headroom, the rest flows
   *  to the next; corrections come back off the last MOs first. */
  function groupCell(gBom: string, members: MasterTrackerRow[], it: Item, dept: string) {
    const at = (r: MasterTrackerRow) => stageValue(r.items[it], dept);
    const eligible = members.filter((m) => m.items[it].eligible && !m.items[it].excluded);
    const eligibleMos = eligible.map((m) => m.mo);
    // the figure shown, the base the server checks and the MOs the difference
    // lands on are ONE set: the members that need the component. Output once
    // recorded on a member whose component is N/A now is hidden on its own row
    // too, and must not inflate the total the planner types over.
    const value = eligible.reduce((s, r) => s + at(r), 0);
    // what the BOM's MOs need of this component, less what is bought out
    const target = eligible.reduce((s, m) => s + Math.max(0, m.required - m.items[it].osp), 0);
    const state = stageState(value, target, members.every((m) => m.hold.onHold));
    const k = `g|${gBom}|${it}|${dept}`;
    const col = `${it}|${dept}`;
    const editing = editKey === k;
    // the MOs on hold take no part in a typed total (groupCaps): the row
    // opens while one of its MOs is free to take the difference
    const heldCount = eligible.filter((m) => m.hold.onHold).length;
    const freeCount = eligible.length - heldCount;
    const holdWords = groupHoldWords(heldCount, eligible.length);
    const editable = editableDepts.includes(dept) && freeCount > 0;
    const added = editing && editVal !== "" ? Number(editVal) - value : 0;
    const err = errFor(k);

    // no MO of this BOM needs the component, or every piece it needs is
    // bought out (OSP): hatched, like the MO rows
    const allOsp = eligibleMos.length > 0 && target === 0 && members.some((m) => m.items[it].osp > 0);
    if (eligibleMos.length === 0 || allOsp) {
      return (
        <td
          className={`na-cell ${stageEnd(it, dept)}`}
          title={allOsp ? `${it}: every piece of the ${members.length} MOs of ${gBom} is outsourced (OSP)` : `${it} is not required for any of the ${members.length} MOs of ${gBom}`}
          aria-label={`${it} not required`}
          onClick={(e) => e.stopPropagation()}
        />
      );
    }

    function commit() {
      const typed = editVal;
      if (!closeCell(k)) return;
      if (typed === "" || Number(typed) === value) return;
      const fd = new FormData();
      fd.set("source", "tracker");
      fd.set("dept", dept);
      fd.set("bom", gBom);
      fd.set("item", it);
      fd.set("total", typed);
      fd.set("mos", eligibleMos.join(","));
      // what the MOs it lands on showed — the server refuses a stale page
      fd.set("base", String(eligible.reduce((s, r) => s + at(r), 0)));
      startTransition(async () => {
        const res = await recordGroupOutput(fd);
        if (!res.ok) setCellErr(res.error ?? "Failed", k);
      });
    }

    return (
      <td
        className={`stage-cell ${editable ? "stage-editable" : ""} ${state} ${!editing && meterStyle(value, target) ? "stage-meter" : ""} p-1 text-center tabnum ${stageEnd(it, dept)}`}
        style={editing ? undefined : meterStyle(value, target)}
        title={!editable && holdWords && editableDepts.includes(dept) ? `${deptLabel(dept)} · ${gBom} · ${it}: ${holdWords}` : `${deptLabel(dept)} · ${gBom} · ${it}: ${floorRecordedWords(dept)}`}
        onClick={(e) => e.stopPropagation()}
      >
        {editing ? (
          <span className="inline-flex flex-col items-center gap-0.5">
            <CellInput
              col={col}
              value={editVal}
              selectAll={selectRef.current}
              label={`${deptLabel(dept)} ${it} total for every MO of ${gBom}`}
              onChange={(v) => { setEditVal(v); setCellErrState(null); }}
              onCommit={commit}
              onCancel={() => closeCell(k)}
            />
            {/* What the number will actually do, before it is saved. The
                planner's question about a merged row is always "which MO does
                this land on" — so it says so, in fill order. The rule is the
                same function the server records with; the server still decides
                and refuses anything that does not fit. */}
            {added !== 0 && (
              <span className={`text-[11px] font-bold whitespace-nowrap ${added > 0 ? "text-ok-fg" : "text-bad-fg"}`} title={added > 0 ? "Each MO is filled to its own limit before the next is touched" : "Taken back off the LAST MOs first — recorded as negative corrections in today's Daily Log"}>
                {spreadPreview(members, it, dept, added, weekNeeds) || (added > 0 ? `+${added}` : `−${-added} correction`)}
              </span>
            )}
            <span className="print-only tabnum">{value}</span>
          </span>
        ) : editable ? (
          <span className="relative inline-flex flex-col items-center gap-0.5 w-full">
            <button
              type="button"
              data-nav={col}
              onClick={() => openCell(k, String(value), true)}
              onKeyDown={(e) => cellKeys(e, (d) => openCell(k, d, false))}
              className={`print-as-text w-full min-w-8 rounded px-1 py-1 tabnum hover:ring-2 hover:ring-brand/60 focus:ring-2 focus:ring-brand focus:outline-none transition-shadow cursor-text ${err ? "ring-2 ring-bad-fg" : ""}`}
              title={`${deptLabel(dept)} · ${gBom} · ${it}: ${value} of ${target}${target > value ? ` — ${target - value} left` : ""} — record on the WHOLE BOM: type the new group total, the difference is distributed over its ${freeCount} MO${freeCount === 1 ? "" : "s"} in order${holdWords ? ` (${holdWords})` : ""}; arrows move, Escape drops it`}
              aria-label={`${deptLabel(dept)} ${it} for every MO of ${gBom}: ${value}`}
            >
              {value > 0 ? value : <span className="print-only">0</span>}
            </button>
            {err && <CellAlert>{err}</CellAlert>}
          </span>
        ) : (
          value > 0 ? value : ""
        )}
      </td>
    );
  }

  /** The Painting column of the core frame when Painting is picked in the
   *  Dept filter: it is shot blasted, never painted. */
  function notPaintedCell(it: Item) {
    return <td className={`na-cell ${stageEnd(it, "Painting")}`} title={`${ITEM_NAME[it]} is shot blasted, never painted`} aria-label={`${it} not painted`} />;
  }

  /** The Close-out log searched for an order or a BOM — every day, both lines' rows. */
  function closeoutLogHref(q: string) {
    return closeoutLog ? `/closeout?day=all&q=${encodeURIComponent(q)}` : undefined;
  }

  /** An order's Closed figure of one component — its Delivered when the column
   *  was opened plus the Close-out log rows ticked Done since on its MO,
   *  read-only — a click opens its rows on the Close-out log. */
  function closeoutCell(r: MasterTrackerRow, it: Item) {
    const cls = `${CLOSEOUT_CELL} ${closeoutEnd(it)}`;
    return <CloseoutCell className={cls} value={r.items[it].closeoutClosed ?? 0} of={Math.max(0, r.required - r.items[it].osp)} label={`${r.mo} · ${it}`} href={closeoutLogHref(r.mo)} />;
  }
  /** The same on a merged BOM row: the sum over the MOs that need it. */
  function groupCloseoutCell(gBom: string, members: MasterTrackerRow[], it: Item) {
    const needed = members.filter((m) => m.items[it].eligible && !m.items[it].excluded);
    const cls = `${CLOSEOUT_CELL} ${closeoutEnd(it)}`;
    if (needed.length === 0) {
      return <td className={`na-cell ${closeoutEnd(it)}`} title={`${it} is not required for any of these ${members.length} MOs`} aria-label={`${it} not required`} />;
    }
    const value = needed.reduce((s, m) => s + (m.items[it].closeoutClosed ?? 0), 0);
    const target = needed.reduce((s, m) => s + Math.max(0, m.required - m.items[it].osp), 0);
    // every piece bought out (OSP): hatched, like the stage cells beside it
    if (target === 0 && value === 0 && needed.some((m) => m.items[it].osp > 0)) {
      return <td className={`na-cell ${closeoutEnd(it)}`} title={`${it}: all outsourced (OSP) — nothing to close in the ERP`} aria-label={`${it} outsourced`} />;
    }
    return <CloseoutCell className={cls} value={value} of={target} label={`${gBom} · ${it}`} href={closeoutLogHref(gBom)} />;
  }

  /** A folded component: how much of it is made through its last stage. */
  function shareCell(share: number | null, it: Item, label: string) {
    const pct = share === null ? null : Math.round(share * 100);
    const cls = pct === null ? "" : pct >= 100 ? "stage-done" : pct > 0 ? "stage-part" : "stage-idle";
    return (
      <td className={`stage-cell ${cls} p-1 text-center tabnum font-semibold border-r border-border-strong`} title={`${label} · ${ITEM_NAME[it]}: ${pct === null ? "nothing owed" : `${pct}% made through ${isPaintExempt(it) ? "shot blast" : "painting"}`} — open the column for its stages`}>
        {pct === null ? "" : `${pct}%`}
      </td>
    );
  }
  function groupShareCell(members: MasterTrackerRow[], it: Item) {
    let made = 0, owed = 0;
    for (const m of members) {
      const c = m.items[it];
      if (!c.eligible || c.excluded) continue;
      const t = Math.max(0, m.required - c.osp);
      owed += t;
      made += Math.min(t, isPaintExempt(it) ? c.shp : c.paint);
    }
    if (!members.some((m) => m.items[it].eligible && !m.items[it].excluded) || owed === 0) {
      return <td className="na-cell border-r border-border-strong" title={`${it} is not required for any of these ${members.length} MOs`} aria-label={`${it} not required`} />;
    }
    return shareCell(owed > 0 ? made / owed : null, it, `${members.length} MOs`);
  }


  function renderRow(r: MasterTrackerRow, inGroup = false, lastInGroup = false) {
    // frame: open groups get a clear border so their extent is obvious
    // inside an opened BOM: its frame down the sides, and the row tinted as one of its MOs
    const frame = inGroup ? `casc-row ${lastInGroup ? "casc-end" : ""}` : "";
    // the one cell holding the order back — none on a held or closed order
    const bn = r.hold.onHold || r.status === "closed" ? null : rowBottleneck(r.required, r.items);
    const isBn = (it: Item, dept: string) =>
      !!bn && bn.item === it && (bn.stage === "Finish" ? dept === finishDeptOf(it) : bn.stage === dept);
    return (
      <Fragment key={r.mo}>
              <tr
                className={frame}
                style={r.hold.onHold ? { background: HOLD_TINT } : undefined}
                onContextMenu={(e) => rowMenu.open(e, { kind: "mo", row: r })}
                title={r.hold.onHold ? `${holdLabel(r.hold)} · right-click for actions` : undefined}
              >
                {(() => {
                  const badges = (
                    <>
                  {r.priority && <Star size={12} className="shrink-0 fill-[var(--warn-fg)] text-[var(--warn-fg)]" aria-label="Priority order — shown on top of every dept worklist" />}
                  {r.months.length > 1 && (
                    can("admin") ? (
                      <button
                        type="button"
                        onClick={() => setOpenMonths(openMonths === r.mo ? null : r.mo)}
                        disabled={pending}
                        // prints like the read-only span a non-admin sees, so
                        // the same MO reads the same on paper for everyone
                        className="print-as-text pill pill-warn cursor-pointer hover:ring-2 hover:ring-brand/60 transition-shadow"
                        title={`Carried across ${r.months.length} monthly plans: ${r.months.join(" · ")} — click to fix a wrong tag`}
                      >
                        <Repeat size={10} aria-hidden />×{r.months.length}
                      </button>
                    ) : (
                      <span
                        className="pill pill-warn"
                        title={`Carried across ${r.months.length} monthly plans: ${r.months.join(" · ")}`}
                      >
                        <Repeat size={10} aria-hidden />×{r.months.length}
                      </span>
                    )
                  )}
                  {r.pendingQty && <PendingQty r={r} canDecide={can("tracker.qty")} />}
                  {r.urgent && <RowMark kind="urgent" title="Urgent order" />}
                  {r.hold.onHold && <HoldMark hold={r.hold} />}
                  {ITEMS.filter((it) => r.items[it].osp > 0).map((it) => (
                    <span key={it} className="pill pill-info" title={`${it}: ${r.items[it].osp} pcs outsourced (OSP) — not made by our departments`}>
                      OSP {it}×{r.items[it].osp}
                    </span>
                  ))}
                    </>
                  );
                  const holdEdge = r.hold.onHold ? HOLD_EDGE : {};
                  const tip = `${r.mo} · ${r.bom}${r.soi ? ` · SOI ${r.soi}` : ""}${r.customer ? ` · ${r.customer}` : ""}`;
                  const moLink = <Link href={traceHref({ mo: r.mo, line: "TR" })} className="text-brand-ink hover:underline whitespace-nowrap">{r.mo}</Link>;
                  const bomLink = <Link href={traceHref({ bom: r.bom, line: "TR" })} className="text-brand-ink hover:underline whitespace-nowrap">{r.bom}</Link>;
                  return (
                    <>
                      {moOn && (
                        <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick`} style={{ ...idLayout.at.mo, ...holdEdge }}>
                          <span className="flex flex-wrap items-center gap-1">
                            {inGroup && <CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />}
                            {moLink}
                            {!inGroup && prepTag(r.bom)}
                            {seeMaterial && <MoMaterialButton mos={[r.mo]} items={materialItems([r])} label={r.mo} state={materialMarks[r.mo] ?? null} />}
                            {badges}
                          </span>
                        </td>
                      )}
                      {show("soi") && (
                        <td className={`p-2 whitespace-nowrap stick`} style={idLayout.at.soi}>
                          <Soi soi={r.soi} />
                        </td>
                      )}
                      {show("customer") && (
                        <td className={`p-2 text-xs stick`} style={idLayout.at.customer} title={r.customer || undefined}>
                          <span className="block truncate">{r.customer || <span className="text-muted">—</span>}</span>
                        </td>
                      )}
                      {moOn ? (
                        <td className={`p-2 font-bold whitespace-nowrap stick`} style={idLayout.at.bom}>{bomLink}</td>
                      ) : (
                        // without the MO column BOM carries the order's marks — and,
                        // inside an opened BOM, the MO (the BOM is on the row above)
                        <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick`} style={{ ...idLayout.at.bom, ...holdEdge }} title={tip}>
                          <span className="flex flex-wrap items-center gap-1">
                            {inGroup ? <><CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />{moLink}</> : <>{bomLink}{prepTag(r.bom)}</>}
                            {seeMaterial && <MoMaterialButton mos={[r.mo]} items={materialItems([r])} label={r.mo} state={materialMarks[r.mo] ?? null} />}
                            {badges}
                          </span>
                        </td>
                      )}
                    </>
                  );
                })()}
                {show("kva") && <td className="p-2 text-xs whitespace-nowrap text-muted text-center">{r.kva ?? "—"}</td>}
                {show("color") && specCell(r, "colorRal")}
                {show("crc") && specCell(r, "crcSize")}
                {show("sfm") && specCell(r, "sfm")}
                {show("required") && <td className={`p-2 text-center font-bold ${REQ_CLS}`} style={REQ_STICK}>
                  {qtyEditMo === r.mo ? (
                    <span className="inline-flex flex-col items-center gap-0.5">
                      <span className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          value={qtyVal}
                          autoFocus
                          onChange={(e) => { setQtyVal(e.target.value); setQtyErr(""); }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveQty(r.mo);
                            if (e.key === "Escape") setQtyEditMo(null);
                          }}
                          className="w-16 border rounded-md px-1 py-0.5 text-center font-bold tabnum bg-surface"
                          disabled={pending}
                        />
                        <button type="button" onClick={() => saveQty(r.mo)} disabled={pending} className="text-ok-fg font-extrabold px-0.5" title="Save the new order quantity" aria-label="Save the new order quantity">
                          <Check size={14} strokeWidth={3} aria-hidden />
                        </button>
                        <button type="button" onClick={() => setQtyEditMo(null)} disabled={pending} className="text-muted px-0.5" title="Cancel" aria-label="Cancel">
                          <X size={14} aria-hidden />
                        </button>
                      </span>
                      {qtyErr && <span className="text-[11px] text-bad-fg whitespace-normal max-w-48 leading-tight">{qtyErr}</span>}
                      <span className="print-only tabnum"><Num v={r.required} /></span>
                    </span>
                  ) : can("tracker.qty") ? (
                    <button
                      type="button"
                      onClick={() => { setQtyEditMo(r.mo); setQtyVal(String(r.required)); setQtyErr(""); }}
                      disabled={pending}
                      className="print-as-text w-full min-w-10 rounded px-1 py-1 tabnum font-bold hover:ring-2 hover:ring-brand/60 transition-shadow cursor-text"
                      title={`${r.mo} — click to change the required quantity (revisions that LOWER a qty are applied here manually)`}
                    >
                      <Num v={r.required} />
                    </button>
                  ) : (
                    <Num v={r.required} />
                  )}
                </td>}
                {show("fins") && specCell(r, "fins")}
                {ITEMS.map((it) => {
                  const c = r.items[it];
                  // AR/MB the order's KVA/rating rule doesn't match, or a manual
                  // N/A: hatched cells — not needed, not gating completion
                  if (!c.eligible || c.excluded) {
                    const why = c.excluded
                      ? `${it} is marked not required for this project — it doesn't gate completion and never appears in the worklists`
                      : `${it} is not part of this order (the KVA / rating rule leaves it out)`;
                    const n = itemColsOf(it);
                    return (
                      <Fragment key={it}>
                        {Array.from({ length: n }, (_, i) => (
                          <td key={i} className={`na-cell ${i === n - 1 ? "border-r border-border-strong" : ""}`} title={why} aria-label={`${it} not required`}>
                            {i === 0 && <span className="sr-only">N/A</span>}
                          </td>
                        ))}
                      </Fragment>
                    );
                  }
                  // every piece bought out (OSP): nothing for our departments —
                  // hatched like a component the order does not need
                  if (c.osp > 0 && c.osp >= r.required) {
                    const n = itemColsOf(it);
                    return (
                      <Fragment key={it}>
                        {Array.from({ length: n }, (_, i) => (
                          <td key={i} className={`na-cell ${i === n - 1 ? "border-r border-border-strong" : ""}`} title={`${it}: all ${c.osp} pcs outsourced (OSP) — nothing for our departments`} aria-label={`${it} outsourced`}>
                            {i === 0 && <span className="sr-only">OSP</span>}
                          </td>
                        ))}
                      </Fragment>
                    );
                  }
                  if (folded(it)) return <Fragment key={it}>{shareCell(itemFinishShare(r.required, it, c), it, r.mo)}</Fragment>;
                  // the component's stage columns — the picked ones, or its own
                  // chain; then Close-out, then Delivered — the last closes its border
                  return (
                    <Fragment key={it}>
                      {madeStagesOf(it).map((s) => (
                        <Fragment key={s}>
                          {s === "Painting" && isPaintExempt(it) ? notPaintedCell(it) : stageCell(r, it, s, stageValue(c, s), isBn(it, s))}
                        </Fragment>
                      ))}
                      {showCloseout && closeoutCell(r, it)}
                      {showsDelivered(it) && stageCell(r, it, DELIVERED_STAGE, c.delivered, isBn(it, DELIVERED_STAGE))}
                    </Fragment>
                  );
                })}
                {!deptScoped && show("achv") && <AchCell ach={r.achievement} />}
                {show("status") && <StatusCell closed={r.status === "closed"} />}
              </tr>
              {/* the inline editor panels are controls, not data — off the paper */}
              {openMonths === r.mo && (
                <tr className={`no-print ${inGroup ? "casc-row" : ""}`}>
                  <td colSpan={tableCols} className="cell-panel p-3 bg-brand-light/30 border-y">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-bold text-xs"><Repeat size={12} className="inline -mt-0.5 me-1" aria-hidden />{r.mo} appears under:</span>
                      {r.months.map((m) => (
                        <span key={m} className="pill pill-muted inline-flex items-center gap-1">
                          {m}
                          <button
                            type="button"
                            onClick={() => dropMonth(r, m)}
                            disabled={pending || r.months.length <= 1}
                            className="text-bad-fg font-extrabold px-0.5 disabled:opacity-30"
                            title={r.months.length <= 1 ? "An order must keep at least one plan month" : `Remove "${m}" — wrong tag`}
                            aria-label={`Remove "${m}"`}
                          >
                            <X size={11} strokeWidth={3} aria-hidden />
                          </button>
                        </span>
                      ))}
                      <button type="button" onClick={() => setOpenMonths(null)} className="text-muted text-xs hover:underline">Close</button>
                      <span className="explain text-[11px] text-muted w-full">
                        A month is tagged automatically when the MO appears as a row in that month&apos;s imported sheet. Remove a wrong tag here — re-importing that month&apos;s file would tag it again only if the MO is still in the file.
                      </span>
                    </div>
                  </td>
                </tr>
              )}
              {openPush === r.mo && (
                <Modal icon={Send} tone="brand" title={`Send ${r.mo} to a worklist`} onClose={() => setOpenPush(null)} busy={pending}>
                    <form
                      onSubmit={(e) => { e.preventDefault(); submitPush(r); }}
                      className="text-sm"
                    >
                      <ModalSection title="Send to">
                      <select
                        value={pushDept}
                        onChange={(e) => {
                          const d = e.target.value as Dept;
                          setPushDept(d);
                          setPushQty(Object.fromEntries(ITEMS.map((it) => [it, String(remainingFor(r, it, d))])));
                          setPushErr("");
                        }}
                        className="ctl font-semibold"
                        disabled={pending}
                      >
                        {DEPTS.map((d) => (
                          <option key={d} value={d}>{deptLabel(d)} worklist</option>
                        ))}
                      </select>
                      </ModalSection>
                      <ModalSection title="Quantities" hint={<>Quantities are capped at what the department still owes on this order. The line lands date-less on the chosen worklist — schedule it there (<CalendarDays size={11} className="inline -mt-0.5" aria-hidden /><Pencil size={11} className="inline -mt-0.5" aria-hidden />). Sending again replaces the previous push; all-zero clears it.</>}>
                      <div className="flex flex-wrap items-center gap-3">
                      {ITEMS.filter((it) => r.items[it].eligible).map((it) => {
                        const max = remainingFor(r, it, pushDept);
                        return (
                          <label key={it} className={`inline-flex items-center gap-1 font-semibold ${max === 0 ? "opacity-40" : ""}`}>
                            {it}
                            <input
                              type="number"
                              min={0}
                              max={max}
                              value={pushQty[it] ?? ""}
                              onChange={(e) => { setPushQty((s) => ({ ...s, [it]: e.target.value })); setPushErr(""); }}
                              className="w-16 border rounded-md px-1 py-0.5 text-center tabnum bg-surface"
                              disabled={pending || max === 0}
                              title={max === 0 ? `${it}: nothing left for ${deptLabel(pushDept)}` : `${it}: up to ${max} pcs still open`}
                            />
                            <span className="text-[11px] text-muted tabnum">/{max}</span>
                          </label>
                        );
                      })}
                      </div>
                      </ModalSection>
                      {pushErr && <p className="text-xs text-bad-fg font-semibold mt-2">{pushErr}</p>}
                      <div className="modal-actions">
                        <button type="button" onClick={() => setOpenPush(null)} disabled={pending} className="btn btn-sm btn-ghost">Cancel</button>
                        <button type="submit" disabled={pending} className="btn btn-sm btn-primary">Send</button>
                      </div>
                    </form>
                </Modal>
              )}
              {openConfig === r.mo && (
                <Modal icon={Puzzle} tone="material" title={`Components ${r.mo} actually needs`} onClose={() => setOpenConfig(null)} busy={pending}>
                    <form
                      onSubmit={(e) => { e.preventDefault(); saveExcluded(r, e.currentTarget); }}
                      className="text-sm"
                    >
                      <ModalSection title="Components" hint={<>Ticked components are what this project is made of — all six are yours to switch, whatever the KVA/rating rule says. Unticked ones leave the worklists and stop gating completion &amp; OTD.</>}>
                      <div className="flex flex-wrap items-center gap-4">
                      {ITEMS.map((it) => {
                        const c = r.items[it];
                        const needed = c.eligible && !c.excluded;
                        return (
                          <label key={it} className="inline-flex items-center gap-1.5 font-semibold cursor-pointer" title={it === "AR" ? "Arrester — the KVA rule adds it on 100–300 kVA; tick or untick it here regardless" : it === "MB" ? "Mono Box — the rating rule adds it when the secondary lists two voltages; tick or untick it here regardless" : undefined}>
                            <input type="checkbox" name="req" value={it} defaultChecked={needed} />
                            {it}
                          </label>
                        );
                      })}
                      </div>
                      </ModalSection>
                      <div className="modal-actions">
                        <button type="button" onClick={() => setOpenConfig(null)} disabled={pending} className="btn btn-sm btn-ghost">Cancel</button>
                        <button type="submit" disabled={pending} className="btn btn-sm btn-primary">Save</button>
                      </div>
                    </form>
                </Modal>
              )}
      </Fragment>
    );
  }
}

// stage sub-headers sit on the same tints as their data columns — readable
// in both themes (the old dark-green fill swallowed the muted header text)
const STAGE_TITLE: Partial<Record<string, string>> = {
  Cut: "Fabrication — recorded on Floor → Fabrication (due today, the backlog, and the rest of the orders cut ahead); it reads only here",
  Welding: "Welding — recorded on Floor → Welding, on what Fabrication handed over; it reads only here",
  ShotBlast: "Shot Blast — after welding; the core frame's last stage, the other parts' before painting. Recorded on Floor → Shot Blast; it reads only here",
  Painting: "Painting — recorded on Floor → Painting, on what Shot Blast handed over; it reads only here",
  Delivered: "Delivered — what was handed over to PF01, recorded on Floor → Delivered (Delivered — record); it cannot pass what was finished, and it reads only here",
};
function StageHead({ stage, item, end = false }: { stage: string; item: Item; /** The component's last column: its border after it. */ end?: boolean }) {
  // The sub-header wears its ITEM's wash like the numbers under it, so the
  // whole column reads as one block. Which stage a column is stays in the
  // label — Fab / Weld / SHB / Paint / Dlvd — not in a colour of its own.
  return (
    <th data-col={`${item}:${stage}`} className={`p-1 font-semibold on-tint ${end ? COMPONENT_END : ""}`} title={STAGE_TITLE[stage]}>
      {STAGE_SHORT[stage as TrackerStage] ?? stage}
      <SheetButton col={`${item}:${stage}`} name={`${ITEM_NAME[item]} ${deptLabel(stage)}`} />
    </th>
  );
}
