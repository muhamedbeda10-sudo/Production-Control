"use client";

import { groupAchievement } from "@/lib/domain/achievement";
import { groupByBomInFillOrder } from "@/lib/domain/sheetOrder";
import { MonthPill, planMonthOf } from "@/components/MonthPill";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { traceHref } from "@/lib/domain/links";
import { Fragment, useMemo, useState } from "react";
import { useClosedRows } from "@/components/useSetParam";
import Link from "next/link";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { Num, PageHead, Soi } from "@/components/ui";
import { MARK_WORDS, MaterialBrick, MoMaterialButton } from "@/components/MoMaterialPopup";
import { ENTRY_MATERIAL_STATES, combineMaterialStates, type EntryMaterialState } from "@/lib/domain/moMaterial";
import { hasMaterialPart } from "@/lib/domain/moMaterial";
import { LinePicker } from "@/components/LinePicker";
import { RING_GRID, RingCard } from "@/components/ProgressRing";
import { MtrNote, UnplacedShotNote } from "@/components/MtrNote";
import { TrackerScope, type TrackerFilter } from "@/components/TrackerScope";
import { PrintScope } from "@/components/PrintHeader";
import { SearchBox, SelectFilter, FilterSelect, FilterBar, IconToggle, CloseoutPick, MoreFilters, useSavedFilter } from "@/components/FilterControls";
import { STAGE_ICON } from "@/components/icons";
import { PlanViewToggle } from "@/components/PlanViewToggle";
import { STAGE_SHORT, deptLabel } from "@/lib/domain/terms";
import { ITEMS, ITEM_NAME, DEPTS, DELIVERED_STAGE, TRACKER_STAGE_ORDER, isPaintExempt, finishDeptOf, stageValue, trackerStagesFor, type Item, type TrackerStage } from "@/lib/domain/constants";
import { agreedSpec, finsGroup } from "@/lib/domain/groupSpread";
import { HOLD_LOCKED, holdLabel } from "@/lib/domain/hold";
import { HistoryModal } from "@/components/HistoryModal";
import { OrderPartsModal } from "@/components/OrderParts";
import { BomPrepModal, BomPrepTag } from "@/components/BomPrepPopup";
import { Badge, IconTag } from "@/components/Badge";
import { BOM_PREP_WORDS, bomPrepKey, isBomPrepFilter, matchesPrepFilter, prepFilterOptions, prepStateOf, type BomPrepFilter, type BomPrepMark, type BomPrepState } from "@/lib/domain/bomPrep";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { itemColor } from "@/lib/domain/productColors";
import { ChevronRight, CornerDownRight, EyeOff, Repeat, History, Puzzle, Search, Star, PencilRuler } from "lucide-react";
import { RowMenuButton, SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import { moShort } from "@/lib/domain/mo";
import { AchCell, BOM_W, BOM_W_ALONE, FoldButton, GroupChevron, HOLD_EDGE, HOLD_TINT, HoldMark, CloseoutCell, REQ_W, RowMark, StatusCell, groupStatusWords, meterStyle, stageState, stickAt, TrackerLegend, useAccountSet, useColumns } from "@/components/TrackerColumns";
import { itemFinishShare, rowBottleneck } from "@/lib/domain/trackerView";
import type { SheetCols } from "@/lib/domain/sheet";

import { NO_WEEK, planWeekOptions } from "@/lib/domain/planWeek";
import { filterMasterTracker, isCancelledOrder, masterDoneAt, showsCloseoutColumns, trackerItemStats, trackerStagesOf } from "@/lib/domain/trackerSummary";
import { formatFigure, formatPercent } from "@/lib/domain/format";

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
  achv: { get: (r) => r.achievement, text: (v) => (typeof v === "number" ? formatPercent(v) : "") },
  status: (r) => ((r.status === "closed" && isCancelledOrder(r.required)) ? "Cancelled" : r.status === "closed" ? "Closed" : r.hold.onHold ? "On hold" : "Open"),
  ...Object.fromEntries(ITEMS.flatMap((it) => {
    const needed = (r: MasterTrackerRow) => r.items[it].eligible && !r.items[it].excluded && !(r.items[it].osp > 0 && r.items[it].osp >= r.required);
    return [
      [`${it}:made`, { get: (r: MasterTrackerRow) => (needed(r) ? itemFinishShare(r.required, it, r.items[it]) : null), text: (v) => (typeof v === "number" ? formatPercent(v) : "") }],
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
  fins: "Fins",
  colorRal: "Colour RAL",
  crcSize: "CRC size",
  sfm: "SFM",
};

// the tracker's stage columns, in pipeline order — the Dept filter picks any
// subset of these (the core frame has no Painting column: it is only shot blasted)
/** A zero cell: blank, but shot blast comes off its own papers, so none recorded is "-". */
/** Where every figure comes from: the papers recorded through Read papers, counted by the tracking engine. */
const RECORDED_WORDS = "recorded through Read papers; it reads only here";
const emptyText = (dept: string) => (dept === "ShotBlast" ? "-" : "");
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
  materialMarks = {},
  prepMarks = {},
  noPartsMap = [],
  prefs = {},
  seeCloseout = true,
  closeoutLog = false,
  seeDelivered = true,
  seeMaterial = true,
  barTools = null,
  mtrTo = null,
  papersTo = null,
  countedTo = null,
  shotUnplaced = null,
}: {
  /** The last day the MTR has a delivery on, the newest paper day and the day the figures count to (ISO): the note under
   *  the cards (MtrNote). */
  mtrTo?: string | null;
  papersTo?: string | null;
  countedTo?: string | null;
  /** The shot blasting no order could take, per item (UnplacedShotNote). */
  shotUnplaced?: Partial<Record<Item, number>> | null;
  /** The filter bar's tools — Read papers and the plan orders (app/tracker/page.tsx). */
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
  rows: MasterTrackerRow[];
  /** Whether `rows` carries the closed orders too (asked for with ?closed=1). */
  hasClosed: boolean;
  /** How many closed orders there are, sent or not. */
  closedTotal: number;
  /** The tracker feature keys this user holds: tracker.prep marks a BOM's drawing & nesting. The orders and
   *  their numbers are the plan's and the engine's — nothing on an order is changed here. */
  features?: string[];
  /** The 🧱 of each order, by MO: green every BOM material set, red none, yellow some. */
  materialMarks?: Record<string, EntryMaterialState>;
  /** Each BOM's drawing & nesting mark, by its key (lib/domain/bomPrep.ts) — a BOM with none is left out. */
  prepMarks?: Record<string, BomPrepMark>;
  /** The BOMs (lower case) with no Parts Map lines: their Parts # papers make no units (#268). */
  noPartsMap?: readonly string[];
}) {
  const can = (k: string) => features.includes(k);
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
      short={STAGE_SHORT[o.value]}
    />
  );
  // the cards talk about ONE stage: the furthest (most downstream) picked one
  // (Close-out picked alone leaves them at the final stage)
  const cardStage = stages.at(-1) ?? "";
  const holdCount = useMemo(() => rows.filter((r) => r.hold.onHold).length, [rows]);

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
  const noMap = useMemo(() => new Set(noPartsMap), [noPartsMap]);
  const prepTag = (bom: string) => <>
    <BomPrepTag line="TR" bom={bom} mark={prepMarks[bomPrepKey(bom)]} canMark={can("tracker.prep")} />
    {noMap.has(bom.trim().toLowerCase()) && <IconTag kind="notLinked" label="No parts map" title={`No parts map for ${bom}: its Parts # papers are counted as pieces, never as units — seed it on Plan orders › Parts maps`} />}
  </>;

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
  const groups = useMemo(() => groupByBomInFillOrder(sheetRows, rows, planMonthOf), [sheetRows, rows]); // a group row never sums two plan months

  // the order whose history is open (right-click → History)
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  // the order whose Parts window is open (right-click → Parts, #390)
  const [partsOf, setPartsOf] = useState<string | null>(null);
  /** What the right-click menu offers for a row: the MO's, or the whole merged BOM's. */
  function menuEntries(t: MenuTarget): MenuEntry[] {
    if (t.kind === "group") {
      const e: MenuEntry[] = [{ heading: `${t.bom} — ${t.members.length} MOs` }];
      e.push({ key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `${BOM_PREP_WORDS[prepStateOf(prepMarks, t.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(t.bom) });
      e.push({ key: "trace", icon: Search, label: "Open trace for this BOM", href: traceHref({ bom: t.bom, line: "TR" }) });
      return e;
    }
    const r = t.row;
    const e: MenuEntry[] = [{ heading: r.mo }];
    e.push({ key: "prep", icon: PencilRuler, label: "Drawing & nesting…", hint: `BOM ${r.bom}: ${BOM_PREP_WORDS[prepStateOf(prepMarks, r.bom)]} — mark it, or read its history`, onSelect: () => setPrepOf(r.bom) });
    e.push({ key: "parts", icon: Puzzle, label: "Parts made / left…", onSelect: () => setPartsOf(r.mo) });
    e.push({ key: "trace", icon: Search, label: "Open trace", href: traceHref({ mo: r.mo, line: "TR" }) });
    e.push({ key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) });
    return e;
  }
  /** The row's ⋯: the same menu as a right-click — the keyboard's way in, and a touch screen's (audit UI-19). */
  const menuButton = (label: string, t: MenuTarget) => {
    const on = rowMenu.menu?.payload;
    const open = !!on && (t.kind === "mo" ? on.kind === "mo" && on.row.mo === t.row.mo : on.kind === "group" && on.bom === t.bom);
    return <RowMenuButton className="row-menu-btn no-print" label={label} expanded={open} onOpen={(at) => rowMenu.open(at, t)} />;
  };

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

      <FilterBar
        count={sheet.rows.length}
        total={rows.length}
        onReset={resetFilters}
        showReset={false}
        hasActive={hasActive}
        exportHere={false}
        head={
          <>
            <LinePicker mode="route" />
            <PlanViewToggle value="monthly" />
            <SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / Customer / KVA…" settle />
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
          short="Hide done"
          pressed={hideDone}
          onClick={() => setHideDone(hideDone ? "" : "1")}
          label={madeStages.length
            ? `Hide finished — leave out the orders done at ${madeStages.map(deptLabel).join(" and ")} in full`
            : "Hide finished — leave out the orders finished in full (painted; the core frame shot blasted). Pick a department to hide what it has finished"}
        />
        {/* the filters used now and then, and the table's export, behind one chip (Beda 09-12: one clean bar) */}
        <MoreFilters withExport active={(week ? 1 : 0) + matPicked.size + (prepFilter ? 1 : 0)}>
          {weeks.length > 0 && <SelectFilter label="Week" value={week} onChange={setWeek} options={weeks} />}
          {seeMaterial && <div className="flex min-w-0 items-center gap-1.5 text-sm">
            <span className="filter-label">Material</span>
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
        </MoreFilters>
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
      </FilterBar>


      {/* per-component plan progress — remaining / of total / execution % (display only) */}
      {/* the cards share the page's width between them */}
      <div className={`print-keep ${RING_GRID} mb-3`}>
        {itemStats.map(({ it, doneWord, need, done }) => (
          <RingCard key={it} label={it} name={ITEM_NAME[it]} color={itemColor(it)} note={doneWord} done={done} need={need} wide compact />
        ))}
      </div>
      <TrackerLegend />
      {(mtrTo || shotUnplaced) && (
        <p className="print-keep -mt-1 mb-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-xs" role="note">
          <MtrNote mtrTo={mtrTo} papersTo={papersTo} countedTo={countedTo} />
          <UnplacedShotNote unplaced={shotUnplaced} />
        </p>
      )}


      <TableFrame card sheet={sheet} className={`print-flow print-fit print-tracker ${stageCols > 12 ? "print-tight" : ""} erp-scroll overflow-auto md:shrink md:min-h-0`} density="own">
        <table className="erp-table grid-lines w-full border-collapse" data-cols-named>
          <thead className="sticky top-0 z-10">
            <tr>
              {show("mo") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.mo}>MO<SheetButton col="mo" name="MO" /></th>}
              {show("soi") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.soi} title="Sales order item">SOI<SheetButton col="soi" name="SOI" /></th>}
              {show("customer") && <th rowSpan={2} className={`p-2 text-left stick`} style={idLayout.at.customer} title="The plan sheet's customer column">Customer<SheetButton col="customer" name="Customer" /></th>}
              <th rowSpan={2} className={`p-1 text-left stick stick-bom`} style={idLayout.at.bom}>
                <FoldButton open={anyOn(ID_GROUP)} onClick={() => toggleCols(ID_GROUP)} label="BOM" title={anyOn(ID_GROUP) ? "Fold MO, SOI and Customer away — BOM stays" : "Show MO, SOI and Customer"} />
                <SheetButton col="bom" name="BOM" />
              </th>
              {show("kva") && <th rowSpan={2} className="p-2">KVA<SheetButton col="kva" name="KVA" /></th>}
              {show("color") && <th rowSpan={2} className="p-2" title="Colour RAL — the plan's; read only">Color<SheetButton col="color" name="Color" /></th>}
              {show("crc") && <th rowSpan={2} className="p-2" title="CRC size — the plan's; read only">CRC<SheetButton col="crc" name="CRC" /></th>}
              {show("sfm") && <th rowSpan={2} className="p-2" title="SFM — the plan's; read only">SFM<SheetButton col="sfm" name="SFM" /></th>}
              {show("required") && (
                <th rowSpan={2} className={`p-1 ${REQ_CLS}`} style={REQ_STICK}>
                  <FoldButton open={anyOn(SPEC_GROUP)} onClick={() => toggleCols(SPEC_GROUP)} label="Required" title={anyOn(SPEC_GROUP) ? "Fold KVA, Color, CRC and SFM away" : "Show KVA, Color, CRC and SFM"} back />
                  <SheetButton col="required" name="Required" />
                </th>
              )}
              {/* Fins belongs with the components, not with the specs: it is
                  welded onto the tank like the rest, so it reads immediately
                  before the Core Frame. */}
              {show("fins") && <th rowSpan={2} className="p-2" title="Fins — welded to date, or OSP where the plan buys them; read only">Fins<SheetButton col="fins" name="Fins" /></th>}
              {ITEMS.map((it) => (
                <th key={it} colSpan={itemColsOf(it)} className="p-1 border-r border-border-strong on-tint" style={{ boxShadow: `inset 0 3px 0 ${ITEM_TINT[it]}` }}>
                  <button
                    type="button"
                    onClick={() => toggleCollapsed(it)}
                    aria-expanded={!folded(it)}
                    className="print-as-text inline-flex min-h-6 items-center gap-1 rounded px-1 hover:bg-surface-3"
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
                      {showCloseout && <th data-col={`${it}:closeout`} className={`p-1 font-semibold closeout-col ${closeoutEnd(it)}`} title="Closed — each order's Delivered when this column was opened, plus the Closing rows ticked Done since, each on the MO it was recorded against">Closed<SheetButton col={`${it}:closeout`} name={`${ITEM_NAME[it]} closed`} /></th>}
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
                    ? <TableEmpty title="No orders yet" hint="The tracker fills from the month's plan: Plan orders on this bar brings the transformer plan in." />
                    : hasActive
                      ? <TableEmpty filtered title="No row matches the filters" onClear={resetFilters} />
                      : <TableEmpty title="No open order" hint="Every order is closed — pick Closed or All in Status to read them." />}
              </EmptyRow>
            )}
            {groups.map(([gBom, members, gKey, gMonth]) => {
              if (members.length === 1) return renderRow(members[0]);
              const open = openGroups.has(gKey);
              const sum = (f: (r: MasterTrackerRow) => number) => members.reduce((s, r) => s + f(r), 0);
              const gReq = sum((r) => r.required);
              const gAch = groupAchievement(members);
              const urgentCount = members.filter((m) => m.urgent).length;
              const gKva = members.find((m) => m.kva)?.kva ?? "—";
              const heldCount = members.filter((m) => m.hold.onHold).length;
              const allHeld = heldCount === members.length;
              // one customer reads as itself; a BOM shared by two reads "…" until the group is opened
              const gCustomer = agreedSpec(members.map((m) => m.customer));
              return (
                <Fragment key={`g|${gKey}`}>
                  <tr
                    className={`casc-head cursor-pointer ${open ? "is-open" : ""}`}
                    onClick={() => toggleGroup(gKey)}
                    onContextMenu={(e) => rowMenu.open(e, { kind: "group", bom: gBom, members })}
                    style={allHeld ? { background: HOLD_TINT } : undefined}
                    title={open ? "Collapse MOs" : "Show the MOs inside this BOM · right-click or ⋯ for actions"}
                  >
                    {(() => {
                      const pills = (
                        <>
                          <MonthPill months={gMonth ? [gMonth] : []} />
                          <Badge title={`${members.length} MOs share this BOM${gMonth ? ` in ${gMonth}` : ""}`}>{members.length} MOs</Badge>
                          {urgentCount > 0 && <RowMark kind="urgent" title={`${urgentCount} urgent`} count={urgentCount} />}
                          {heldCount > 0 && <RowMark kind="hold" title={allHeld ? "Every MO of this BOM is on hold" : `${heldCount} of ${members.length} MOs on hold — open the group`} count={allHeld ? undefined : `${heldCount}/${members.length}`} />}
                        </>
                      );
                      const chevron = <GroupChevron open={open} count={members.length} bom={gBom} onToggle={() => toggleGroup(gKey)} />;
                      const bomLink = <Link href={traceHref({ bom: gBom, line: "TR" })} onClick={(e) => e.stopPropagation()} className="text-brand-ink hover:underline whitespace-nowrap">{gBom}</Link>;
                      return (
                        <>
                          {moOn && (
                            <td className={`p-2 font-bold text-xs stick`} style={idLayout.at.mo}>
                              <span className="flex flex-wrap items-center gap-1">{chevron}{pills}{prepTag(gBom)}{seeMaterial && <MoMaterialButton mos={members.map((m) => m.mo)} items={materialItems(members)} label={`${gBom} — ${members.length} MOs`} state={combineMaterialStates(members.flatMap((m) => (materialMarks[m.mo] ? [materialMarks[m.mo]] : [])))} />}{menuButton(`Actions for ${gBom} (${members.length} MOs)`, { kind: "group", bom: gBom, members })}</span>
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
                          <td className={`p-2 font-bold text-xs whitespace-nowrap stick stick-bom`} style={idLayout.at.bom} title={gCustomer ? `${gBom} · ${gCustomer}` : gBom}>
                            {moOn ? bomLink : <span className="flex flex-wrap items-center gap-1">{chevron}{bomLink}{pills}{prepTag(gBom)}{seeMaterial && <MoMaterialButton mos={members.map((m) => m.mo)} items={materialItems(members)} label={`${gBom} — ${members.length} MOs`} state={combineMaterialStates(members.flatMap((m) => (materialMarks[m.mo] ? [materialMarks[m.mo]] : [])))} />}{menuButton(`Actions for ${gBom} (${members.length} MOs)`, { kind: "group", bom: gBom, members })}</span>}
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
      {historyOf && <HistoryModal title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
      {partsOf && <OrderPartsModal line="TR" mo={partsOf} onClose={() => setPartsOf(null)} />}
      {prepOf && <BomPrepModal line="TR" bom={prepOf} onClose={() => setPrepOf(null)} />}
    </div>
  );

  /** One spec cell on an MO row — read only: the plan's. */
  function specCell(r: MasterTrackerRow, field: SpecField) {
    const val = r[field];
    return (
      <td key={field} className="p-2 text-xs whitespace-nowrap text-center" title={SPEC_TITLE[field]}>
        <span className={val ? "font-semibold" : "text-muted"}>{val || "—"}</span>
      </td>
    );
  }

  /** The same spec cell on a MERGED BOM row: the value its MOs agree on, "…"
   *  where they differ. It only reads. */
  function groupSpecCell(gBom: string, members: MasterTrackerRow[], field: SpecField) {
    const val = agreedSpec(members.map((m) => m[field]));
    const shown = val === null ? "…" : val || "—";
    return (
      <td key={field} className="p-2 text-xs whitespace-nowrap text-center" title={`${SPEC_TITLE[field]} of the ${members.length} MOs of ${gBom}${val === null ? " — they differ" : ""}`}>
        <span className={val ? "font-semibold" : "text-muted"}>{shown}</span>
      </td>
    );
  }

  /** Fins on a merged row is a COUNT, not a shared spec: its figure is the sum
   *  of the MOs under it, the way every other number on this row is. It only
   *  adds up while each MO's Fins reads as a number — the column is free text,
   *  and a group holding "2 rows" beside "3" would sum to nonsense, so that
   *  one falls back to the agreed-value reading instead. It only reads. */
  function groupFinsCell(gBom: string, members: MasterTrackerRow[]) {
    const group = finsGroup(members.map((m) => ({ mo: m.mo, required: m.required, fins: m.fins })));
    return (
      <td className="p-2 text-xs whitespace-nowrap text-center font-semibold tabnum" title={`Fins on the whole BOM ${gBom} — the sum of its MOs`}>
        {group ? (
          group.current > 0 ? formatFigure(group.current) : <span className="opacity-60">—</span>
        ) : (
          <span title="One of these MOs has Fins written as text — expand the group to read them one at a time">
            {agreedSpec(members.map((m) => m.fins)) || "…"}
          </span>
        )}
      </td>
    );
  }

  /** One stage cell on a single-MO row: the engine's figure, read only (recorded through Read papers). */
  function stageCell(r: MasterTrackerRow, it: Item, dept: string, value: number, bottleneck = false) {
    const target = Math.max(0, r.required - r.items[it].osp);
    const state = stageState(value, target, r.hold.onHold);
    const left = Math.max(0, target - value);
    const status = value <= 0 ? `nothing yet of ${target}` : left > 0 ? `${value} of ${target} — ${left} left` : `all ${target} done`;
    return (
      <td
        className={`stage-cell ${state} ${meterStyle(value, target) ? "stage-meter" : ""} ${bottleneck ? "stage-bottleneck" : ""} p-1 text-center tabnum ${stageEnd(it, dept)}`}
        style={meterStyle(value, target)}
        title={`${deptLabel(dept)} · ${it}: ${status}${bottleneck ? " · the stage holding this order back" : ""}${r.hold.onHold ? ` · ${HOLD_LOCKED}` : ""} · ${RECORDED_WORDS}`}
      >
        {value > 0 ? value : emptyText(dept)}
        {/* the outline's meaning, for a screen reader (the legend under the cards says it on screen) */}
        {bottleneck && <span className="sr-only"> — the stage holding this order back</span>}
      </td>
    );
  }

  /** One stage cell on a BOM GROUP row: the members' sum, read only. */
  function groupCell(gBom: string, members: MasterTrackerRow[], it: Item, dept: string) {
    const at = (r: MasterTrackerRow) => stageValue(r.items[it], dept);
    const eligible = members.filter((m) => m.items[it].eligible && !m.items[it].excluded);
    // the figure shown is the members that need the component: output once recorded on a member whose component is
    // N/A now is hidden on its own row too
    const value = eligible.reduce((s, r) => s + at(r), 0);
    // what the BOM's MOs need of this component, less what is bought out
    const target = eligible.reduce((s, m) => s + Math.max(0, m.required - m.items[it].osp), 0);
    const state = stageState(value, target, members.every((m) => m.hold.onHold));

    // no MO of this BOM needs the component, or every piece it needs is
    // bought out (OSP): hatched, like the MO rows
    const allOsp = eligible.length > 0 && target === 0 && members.some((m) => m.items[it].osp > 0);
    if (eligible.length === 0 || allOsp) {
      return (
        <td
          className={`na-cell ${stageEnd(it, dept)}`}
          title={allOsp ? `${it}: every piece of the ${members.length} MOs of ${gBom} is outsourced (OSP)` : `${it} is not required for any of the ${members.length} MOs of ${gBom}`}
          aria-label={`${it} not required`}
          onClick={(e) => e.stopPropagation()}
        />
      );
    }
    return (
      <td
        className={`stage-cell ${state} ${meterStyle(value, target) ? "stage-meter" : ""} p-1 text-center tabnum ${stageEnd(it, dept)}`}
        style={meterStyle(value, target)}
        title={`${deptLabel(dept)} · ${gBom} · ${it}: ${RECORDED_WORDS}`}
        onClick={(e) => e.stopPropagation()}
      >
        {value > 0 ? value : emptyText(dept)}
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
                title={r.hold.onHold ? `${holdLabel(r.hold)} · right-click or ⋯ for actions` : undefined}
              >
                {(() => {
                  const badges = (
                    <>
                  <MonthPill months={r.months} />
                  {r.priority && <Star size={12} className="shrink-0 fill-[var(--warn-fg)] text-[var(--warn-fg)]" aria-label="Priority order" />}
                  {r.months.length > 1 && (
                    <Badge title={`Carried across ${r.months.length} monthly plans: ${r.months.join(" · ")}`} tone="warning" icon={<Repeat size={10} />}>
                      ×{r.months.length}
                    </Badge>
                  )}
                  {r.urgent && <RowMark kind="urgent" title="Urgent order" />}
                  {r.hold.onHold && <HoldMark hold={r.hold} />}
                  {ITEMS.filter((it) => r.items[it].osp > 0).map((it) => (
                    <Badge key={it} title={`${it}: ${r.items[it].osp} pcs outsourced (OSP) — not made by our departments`} tone="info">
                      OSP {it}×{r.items[it].osp}
                    </Badge>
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
                            {menuButton(`Actions for ${r.mo}`, { kind: "mo", row: r })}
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
                        <td className={`p-2 font-bold whitespace-nowrap stick stick-bom`} style={idLayout.at.bom}>
                          {bomLink}
                          {/* below a laptop only BOM stays pinned: an order inside an opened BOM shows its MO's number there too */}
                          {inGroup && <span className="lg:hidden block text-label font-semibold text-muted">{moShort(r.mo)}</span>}
                        </td>
                      ) : (
                        // without the MO column BOM carries the order's marks — and,
                        // inside an opened BOM, the MO (the BOM is on the row above)
                        <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick stick-bom`} style={{ ...idLayout.at.bom, ...holdEdge }} title={tip}>
                          <span className="flex flex-wrap items-center gap-1">
                            {inGroup ? <><CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />{moLink}</> : <>{bomLink}{prepTag(r.bom)}</>}
                            {seeMaterial && <MoMaterialButton mos={[r.mo]} items={materialItems([r])} label={r.mo} state={materialMarks[r.mo] ?? null} />}
                            {badges}
                            {menuButton(`Actions for ${r.mo}`, { kind: "mo", row: r })}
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
                  <Num v={r.required} />
                </td>}
                {show("fins") && specCell(r, "fins")}
                {ITEMS.map((it) => {
                  const c = r.items[it];
                  // AR/MB the order's KVA/rating rule doesn't match, or a manual
                  // N/A: hatched cells — not needed, not gating completion
                  if (!c.eligible || c.excluded) {
                    const why = c.excluded
                      ? `${it} is marked not required for this project — it doesn't gate completion`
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
                {show("status") && <StatusCell closed={r.status === "closed"} cancelled={(r.status === "closed" && isCancelledOrder(r.required))} />}
              </tr>
      </Fragment>
    );
  }
}

// stage sub-headers sit on the same tints as their data columns — readable
// in both themes (the old dark-green fill swallowed the muted header text)
const STAGE_TITLE: Partial<Record<string, string>> = {
  Cut: `Fabrication — ${RECORDED_WORDS}`,
  Welding: `Welding — ${RECORDED_WORDS}`,
  ShotBlast: `Shot Blast — after welding; the core frame's last stage, the other parts' before painting. ${RECORDED_WORDS}`,
  Painting: `Painting — ${RECORDED_WORDS}`,
  Delivered: `Delivered — what was handed over to PF01. ${RECORDED_WORDS}`,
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
