"use client";

import { groupAchievement } from "@/lib/domain/achievement";
import { groupByBomInFillOrder } from "@/lib/domain/sheetOrder";
import { MonthPill, planMonthOf } from "@/components/MonthPill";
import { LinePicker } from "@/components/LinePicker";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, CornerDownRight, History, ListTree, Puzzle, Search, EyeOff } from "lucide-react";
import { SearchBox, SelectFilter, FilterSelect, FilterBar, IconToggle, MoreFilters, useSavedFilter } from "@/components/FilterControls";
import { STAGE_ICON } from "@/components/icons";
import { useClosedRows } from "@/components/useSetParam";
import { Num, Soi } from "@/components/ui";
import { RING_GRID, RingCard } from "@/components/ProgressRing";
import { TrackerScope, type TrackerFilter } from "@/components/TrackerScope";
import { RowMenuButton, SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { Badge, IconTag } from "@/components/Badge";
import { moShort } from "@/lib/domain/mo";
import { AchCell, BOM_W, BOM_W_ALONE, FoldButton, GroupChevron, HOLD_EDGE, HOLD_TINT, HoldMark, REQ_W, RowMark, StatusCell, groupStatusWords, meterStyle, stageState, stageWords, stickAt, TrackerLegend, useAccountSet, useColumns } from "@/components/TrackerColumns";
import { HOLD_LOCKED, groupHoldWords, holdLabel } from "@/lib/domain/hold";
import { HistoryModal } from "@/components/HistoryModal";
import { OrderPartsModal } from "@/components/OrderParts";
import type { PartsOf } from "@/components/OrderPartsModal";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { LV_STAGES, LV_STAGE_LABEL, LV_STAGE_SHORT, lvComplete, type LvState, type LvStep } from "@/lib/domain/lv";
import { PartPerBoxTag } from "@/components/PartPerBoxTag";
import { MB_KIND_TAG, MB_PART_LABEL, madeOfLabel } from "@/lib/domain/meterBox";
import { filterLvTracker, isCancelledRow, lvDoneAt, orderStatusText, lvStageStats, lvStagesOf, lvWeldStats } from "@/lib/domain/trackerSummary";
import { lvPartGroups, lvPartSum, lvPartValue, lvRowBottleneck, type LvPartCol, type LvPartGroup } from "@/lib/domain/trackerView";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import type { LvTrackerRow } from "@/lib/tracking/trackerRows";
import type { BoxLine } from "@/lib/domain/lines";
import type { SheetCols } from "@/lib/domain/sheet";
import { NO_WEEK, comparePlanWeek, planWeekOptions } from "@/lib/domain/planWeek";
import { formatPercent } from "@/lib/domain/format";

/** The heads sort and filter the rows like a spreadsheet's (components/SheetHead.tsx):
 *  a column per field, one per part's step (added in the table: the parts are the rows'), Left and %. */
const SHEET_COLS: SheetCols<LvTrackerRow> = {
  mo: (r) => r.mo,
  soi: (r) => r.soi,
  customer: (r) => r.customer,
  bom: (r) => r.bom,
  product: (r) => r.product,
  sec: (r) => r.secItem,
  week: (r) => r.planWeek,
  required: (r) => r.state.required,
  left: (r) => r.remaining,
  pct: { get: (r) => r.achievement, text: (v) => (typeof v === "number" ? formatPercent(v) : "") },
  status: (r) => orderStatusText(r, r.state.required),
};

// The Plan Tracker's LV PANELS side.
//
// A panel is one thing that passes four stages in order, so its row is four
// cells — punched, bent, painted — where a transformer's
// is a grid. Every figure is the tracking engine's (the papers recorded through
// Record papers): the sheet only reads. It reads the way the transformer sheet
// does: frozen identifiers, quiet stage states, the stage holding an order back
// outlined, and each person's own columns.
//
// A meter box or a panel is made part by part: as the transformers' components (Beda 13-12, #619), each
// part is a column group on top — its Punch, Press (the box assembly and the bottom cover only: they are
// pressed after their punch), Bend, Weld where the plan counts it, and Paint — folding to one Made %;
// the order's row carries every part's own figures, in the part's own pieces.
//
// What belongs together is framed (app/globals.css, "the Cascade's frames"):
// an opened BOM with its MOs.


/** The frozen identifiers' widths — whichever of MO, SOI and Customer are
 *  shown, then BOM (wide enough for the longest code on the sheet, wider
 *  still when MO is hidden: it then carries the marks), then Required. */
const ID_W: Record<"mo" | "soi" | "customer", number> = { mo: 12.5, soi: 6.75, customer: 7.5 };
const BOM_W_MAX = 16;
/** A BOM code's room in rem: its characters (bold 12px, about half a rem
 *  each) plus the cell's padding — never narrower than the column's floor,
 *  never past its ceiling. */
const bomWidth = (boms: readonly string[], floor: number) => Math.min(BOM_W_MAX, Math.max(floor, 1.5 + Math.max(0, ...boms.map((b) => b.length)) * 0.5));

/** The sheet's optional columns. MO, SOI and Customer fold away behind
 *  BOM's arrow, Product and SEC Item behind Required's, Left behind %'s; the
 *  rest always draw — the table head's own chooser hides any column. BOM
 *  always shows. */
/** What a stage card says its pieces are ("bent", never "bended"). */
const LV_DONE_WORD: Record<(typeof LV_STAGES)[number], string> = { Punching: "punched", Bending: "bent", Painting: "painted" };

/** The last column of a part's group carries the group's border after it, as a transformer component's does. */
const PART_END = "border-r border-border-strong";
/** What each step's head says on hover. */
const STEP_TITLE: Record<LvPartCol, string> = {
  Punching: "Punching — recorded through Record papers",
  Pressing: "Pressing — after the punch, on the parts pressed (Box assy, Bottom cover assy); bending takes what is pressed",
  Bending: "Bending — recorded through Record papers",
  Welding: "Welding — as the sheet's MB and LV plans count it (their Weld cells); read only",
  Painting: "Painting — recorded through Record papers",
};

type ColKey = "mo" | "soi" | "customer" | "product" | "sec" | "week" | "required" | "left" | "pct" | "status";
const COL_KEYS: ColKey[] = ["mo", "soi", "customer", "product", "sec", "week", "required", "left", "pct", "status"];
/** What a first visit shows: BOM, the plan's Week, Required, the stages, %, Status. */
const DEFAULT_COLS: ColKey[] = ["week", "required", "pct", "status"];
const ID_GROUP: ColKey[] = ["mo", "soi", "customer"];
const SPEC_GROUP: ColKey[] = ["product", "sec", "week"];
const SUMMARY_GROUP: ColKey[] = ["left"];
/** No arrow folds these: an older save that hid them is read as shown. */
const ALWAYS_COLS: ColKey[] = ["required", "pct", "status"];

type MenuTarget = { kind: "mo"; row: LvTrackerRow } | { kind: "group"; bom: string; members: LvTrackerRow[] };

export function LvTrackerTable({ line, rows, hasClosed, closedTotal, prefs = {}, head, barTools = null }: {
  /** The box line on screen: the LV panels' plan or the meter boxes' (ADR 0026); `rows` are that line's alone. */
  line: BoxLine;
  /** The filter bar's tools: Record papers, for whom it is open (app/tracker/page.tsx). */
  barTools?: React.ReactNode;
  rows: LvTrackerRow[];
  /** Whether `rows` carries the closed orders too (asked for with ?closed=1). */
  hasClosed: boolean;
  /** How many closed orders there are, sent or not. */
  closedTotal: number;
  /** This account's saved view settings (the folded columns). */
  prefs?: UserPrefs;
  /** The page head — inside the sheet so only the table scrolls. */
  head?: React.ReactNode;
}) {
  // the row's right-click menu — parts, trace, history; the next action is one more entry
  const rowMenu = useContextMenu<MenuTarget>();
  const [q, setQ] = useSavedFilter("lvtracker.q");
  const [product, setProduct] = useSavedFilter("lvtracker.product");
  const [status, setStatus] = useSavedFilter("lvtracker.status");
  const closedLoading = useClosedRows(status, hasClosed);
  const [month, setMonth] = useSavedFilter("lvtracker.month");
  // the plan's week of the month (the sheet's WEEK column)
  const [week, setWeek] = useSavedFilter("lvtracker.week");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  // the parts folded to one Made % column, kept on the account as the transformers' components are
  const [collapsed, toggleCollapsed] = useAccountSet("lvtracker:collapsed", prefs["lvtracker:collapsed"]);

  // the sheet each person keeps on their account: the columns opened or
  // folded from their heads (any column hides from the head's chooser)
  const cols = useColumns("lvtracker:cols", prefs["lvtracker:cols"], DEFAULT_COLS, undefined, ALWAYS_COLS);
  // the plan's Week column only where an order on the sheet has a week: the panels' and meter boxes' plans mostly
  // carry none, and a column of "—" on every row says nothing (audit LIVE-9)
  const anyWeek = useMemo(() => rows.some((r) => !!r.planWeek), [rows]);
  const show = (k: ColKey) => (k === "week" ? anyWeek && cols.isOn(k) : cols.isOn(k));
  // the Dept filter, as on the transformers' sheet: only the picked stages'
  // columns (Press rides with Punching), the cards with them; Closed is one
  // more pick. Hide finished leaves out the orders through the picked stages
  // in full — painted in full with none picked.
  const [stagePick, setStagePick] = useSavedFilter("lvtracker.deptStage");
  const picked = useMemo(() => lvStagesOf(stagePick), [stagePick]);
  const stages = picked.length > 0 ? picked : LV_STAGES;
  // the Weld card (read only) rides with Bending, where the sheet's plans carry a Weld cell
  const anyWeld = useMemo(() => rows.some((r) => r.state.weld !== undefined), [rows]);
  const showWeld = stages.includes("Bending") && anyWeld;
  // the parts on top, each with the picked stages (#619); every part's every step for the heads' sort
  const partGroups = useMemo(() => lvPartGroups(rows, stages), [rows, stages]);
  const folded = (g: LvPartGroup) => collapsed.has(g.part);
  const groupCols = (g: LvPartGroup) => (folded(g) ? 1 : g.cols.length);
  const sheetCols = useMemo<SheetCols<LvTrackerRow>>(() => ({
    ...SHEET_COLS,
    ...Object.fromEntries(lvPartGroups(rows, LV_STAGES).flatMap((g) => {
      const of = (r: LvTrackerRow) => r.parts?.find((x) => x.part === g.part)?.state;
      return [
        ...g.cols.map((col) => [`${g.part}:${col}`, (r: LvTrackerRow) => { const st = of(r); return st ? lvPartValue(st, col) : null; }]),
        [`${g.part}:made`, { get: (r: LvTrackerRow) => { const st = of(r); return st && st.required > 0 ? lvComplete(st) / st.required : null; }, text: (v: unknown) => (typeof v === "number" ? formatPercent(v) : "") }],
      ];
    })),
  }), [rows]);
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
  const tableCols = 1 + COL_KEYS.filter(show).length + partGroups.reduce((n, g) => n + groupCols(g), 0);
  const headRows = partGroups.length ? 2 : 1; // the parts' steps under them

  const products = useMemo(() => [...new Set(rows.map((r) => r.product ?? ""))].filter(Boolean).sort(), [rows]);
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
  // the newest plan month listed (or the one picked): its rows carry no month pill, an older month's rows do (#452)
  const currentMonth = month || (months[0] ?? "");

  // the weeks the plan puts the orders in — a saved pick keeps its option
  const weeks = useMemo(() => {
    const opts = planWeekOptions(rows.map((r) => r.planWeek));
    return week && !opts.some((o) => o.value === week) ? [...opts, { value: week, label: week === NO_WEEK ? "No week" : week }] : opts;
  }, [rows, week]);
  const weekLabel = weeks.find((o) => o.value === week)?.label ?? week;

  const filtered = useMemo(
    () => {
      const base = filterLvTracker(rows, { q, month, product, status, week });
      return hideDone ? base.filter((r) => !lvDoneAt(r.state, picked)) : base;
    },
    [rows, q, month, product, status, week, hideDone, picked]
  );

  const resetFilters = () => { setQ(""); setProduct(""); setStatus(""); setMonth(""); setWeek(""); setStagePick(""); setHideDone(""); };
  const activeFilters: TrackerFilter[] = [];
  if (q) activeFilters.push({ key: "q", label: "Search", value: q, onClear: () => setQ("") });
  if (month) activeFilters.push({ key: "month", label: "Plan month", value: month, onClear: () => setMonth("") });
  if (week) activeFilters.push({ key: "week", label: "Week", value: weekLabel, onClear: () => setWeek("") });
  if (product) activeFilters.push({ key: "product", label: "Product", value: product, onClear: () => setProduct("") });
  if (status && status !== "open") activeFilters.push({ key: "status", label: "Status", value: status === "hold" ? "On hold" : status === "closed" ? "Closed" : "All", onClear: () => setStatus("") });
  for (const st of picked) activeFilters.push({ key: st, label: "Dept", value: LV_STAGE_LABEL[st], onClear: () => toggleStage(st) });
  if (hideDone) activeFilters.push({ key: "hideDone", label: "Hide finished", value: picked.length ? picked.map((st) => LV_STAGE_LABEL[st]).join(", ") : "Painted", onClear: () => setHideDone("") });

  // The cards report exactly the orders currently shown in the table — the picked stages' alone.
  const cards = lvStageStats(filtered).filter((c) => stages.includes(c.stage));
  const weldCard = lvWeldStats(filtered);

  // shared BOMs: one summary row per BOM, expandable to its MOs — the way the
  // planner reads the transformer tracker
  // the heads' own sort and filter, on what the bar's filters leave; the
  // groups follow them, so a BOM with no row left disappears
  const sheet = useSheet(filtered, sheetCols);
  const sheetRows = sheet.rows;
  // each group's MOs in the fill order, even under a head's sort
  const groups = useMemo(() => groupByBomInFillOrder(sheetRows, rows, planMonthOf), [sheetRows, rows]); // a group row never sums two plan months

  const toggleGroup = (bom: string) => setOpenGroups((s) => { const n = new Set(s); if (n.has(bom)) n.delete(bom); else n.add(bom); return n; });

  /** One stage cell — an order's part or a BOM's part summed. It only reads: every figure is the engine's, from the
   *  papers recorded through Record papers. */
  function cell(key: string, value: number, target: number, look: { held: boolean; bottleneck?: boolean; groupHold?: string; end?: boolean }, stage: LvStep, part: string) {
    const state = stageState(value, target, look.held);
    const meter = meterStyle(value, target);
    const words = `${part} · ${LV_STAGE_LABEL[stage]}: ${stageWords(value, target)}${look.bottleneck ? " · the stage holding this order back" : ""}${look.groupHold ? ` · ${look.groupHold}` : look.held ? ` · ${HOLD_LOCKED}` : ""} · recorded through Record papers`;
    return (
      <td
        key={key}
        className={`stage-cell ${state} ${meter ? "stage-meter" : ""} ${look.bottleneck ? "stage-bottleneck" : ""} ${look.end ? PART_END : ""} p-1 text-center tabnum`}
        style={meter}
        title={words}
      >
        {value > 0 ? value : ""}
        {/* the outline's meaning, for a screen reader (the legend under the cards says it on screen) */}
        {look.bottleneck && <span className="sr-only"> — the stage holding this order back</span>}
      </td>
    );
  }

  /** A part's cell with no such step (not pressed, no Weld on its plan, the part not on the order's plan): hatched. */
  function none(key: string, why: string, end: boolean) {
    return <td key={key} className={`na-cell ${end ? PART_END : ""}`} title={why} aria-label={why} />;
  }

  /** One part's group of cells on a row (an order's part, or a BOM's summed): its steps, or folded, its Made %. */
  function partCells(key: string, g: LvPartGroup, s: LvState | undefined, look: { held: boolean; groupHold?: string; outline?: LvPartCol }) {
    const name = MB_PART_LABEL[g.part];
    if (folded(g)) {
      if (!s) return none(`${key}|made`, `${name} is not on this order's plan`, true);
      return <AchCell key={`${key}|made`} ach={s.required > 0 ? lvComplete(s) / s.required : null} className={PART_END} />;
    }
    return g.cols.map((col, k) => {
      const end = k === g.cols.length - 1, v = s ? lvPartValue(s, col) : null;
      if (!s) return none(`${key}|${col}`, `${name} is not on this order's plan`, end);
      if (v === null) return none(`${key}|${col}`, col === "Pressing" ? `${name} is not pressed` : `No welding of ${name} on this order's plan`, end);
      return col === "Welding"
        ? <td key={`${key}|${col}`} className={`stage-cell ${stageState(v, s.required, look.held)} ${meterStyle(v, s.required) ? "stage-meter" : ""} ${end ? PART_END : ""} p-1 text-center tabnum`} style={meterStyle(v, s.required)} title={`${name} · Welding: ${stageWords(v, s.required)} · as the plan counts it`}>{v > 0 ? v : ""}</td>
        : cell(`${key}|${col}`, v, s.required, { held: look.held, groupHold: look.groupHold, bottleneck: look.outline === col, end }, col, name);
    });
  }

  // the order whose history is open (right-click → History)
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  // the order whose Parts window is open (right-click → Parts, #390)
  const [partsOf, setPartsOf] = useState<PartsOf | null>(null);
  function menuEntries(t: MenuTarget): MenuEntry[] {
    if (t.kind === "group") {
      const e: MenuEntry[] = [{ heading: `${t.bom} — ${t.members.length} MOs` }];
      e.push({ key: "parts", icon: Puzzle, label: "Parts of this BoM…", hint: "Every MO of this BoM summed, all plan months", onSelect: () => setPartsOf({ bom: t.bom }) });
      e.push({ key: "trace", icon: Search, label: "Open trace for this code", href: traceHref({ bom: t.bom, line }) });
      e.push({ key: "map", icon: ListTree, label: "Parts map", hint: "The line's parts maps on Admin › Planning library", href: partsMapHref(line) });
      return e;
    }
    const r = t.row;
    const e: MenuEntry[] = [{ heading: r.mo }];
    e.push({ key: "parts", icon: Puzzle, label: "Parts made / left…", onSelect: () => setPartsOf({ mo: r.mo }) });
    e.push({ key: "trace", icon: Search, label: "Open trace", href: traceHref({ mo: r.mo, line }) });
    e.push({ key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) });
    return e;
  }
  /** The row's ⋯: the same menu as a right-click — the keyboard's way in, and a touch screen's (audit UI-19). */
  const menuButton = (label: string, t: MenuTarget) => {
    const on = rowMenu.menu?.payload;
    const open = !!on && (t.kind === "mo" ? on.kind === "mo" && on.row.mo === t.row.mo : on.kind === "group" && on.bom === t.bom);
    return <RowMenuButton className="row-menu-btn no-print" label={label} expanded={open} onOpen={(at) => rowMenu.open(at, t)} />;
  };

  function orderRows(r: LvTrackerRow, inGroup: boolean, lastInGroup = false) {
    const held = r.hold.onHold;
    // the one cell holding the order back, as on the transformers' rows
    const bn = held || r.status === "closed" ? null : lvRowBottleneck(r.parts ?? []);
    const edge = held ? HOLD_EDGE : {};
    // inside an opened BOM: the BOM's frame down its sides, its rows tinted
    const frame = inGroup ? `casc-row ${lastInGroup ? "casc-end" : ""}` : "";
    const badges = (
      <>
        <MonthPill months={r.months} current={currentMonth} />
        {/* what it is made as: a Double / Single meter box, a USS panel (the parts' names on top are its kind's) */}
        {r.mbKind && <Badge title={madeOfLabel(r.mbKind, r.family) ?? undefined}>{MB_KIND_TAG[r.mbKind]}</Badge>}
        {r.urgent && <RowMark kind="urgent" title="Urgent order" />}
        {r.priority && <IconTag kind="priority" title="Priority order" />}
        {held && <HoldMark hold={r.hold} />}
      </>
    );
    const moLink = <Link href={traceHref({ mo: r.mo, line })} className="text-brand-ink hover:underline whitespace-nowrap">{r.mo}</Link>;
    const bomLink = <Link href={traceHref({ bom: r.bom, line })} className="text-brand-ink hover:underline whitespace-nowrap">{r.bom}</Link>;
    return (
      <tr
        key={r.mo}
        className={`${frame} ${r.status === "closed" ? "opacity-60" : ""}`}
        style={held ? { background: HOLD_TINT } : undefined}
        onContextMenu={(e) => rowMenu.open(e, { kind: "mo", row: r })}
        title={held ? `${holdLabel(r.hold)} · right-click or ⋯ for actions` : undefined}
      >
        {moOn && (
          <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick`} style={{ ...idLayout.at.mo, ...edge }}>
            <span className="flex flex-wrap items-center gap-1">
              {inGroup && <CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />}
              {moLink}
              {badges}
              {menuButton(`Actions for ${r.mo}`, { kind: "mo", row: r })}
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
          <td className="p-2 font-bold text-xs whitespace-nowrap stick stick-bom" style={idLayout.at.bom}>
            {inGroup ? <span className="text-muted">{r.bom}</span> : bomLink}
            {/* below a laptop only BOM stays pinned: an order inside an opened BOM shows its MO's number there too */}
            {inGroup && <span className="lg:hidden block text-label font-semibold">{moShort(r.mo)}</span>}
          </td>
        ) : (
          // without the MO column BOM carries the order's marks — and, inside
          // an opened BOM, the MO (the BOM is on the row above)
          <td className={`p-2 font-bold text-xs ${inGroup ? "pl-5" : ""} stick stick-bom`} style={{ ...idLayout.at.bom, ...edge }} title={`${r.mo} · ${r.bom}${r.customer ? ` · ${r.customer}` : ""}`}>
            <span className="flex flex-wrap items-center gap-1">
              {inGroup ? <><CornerDownRight size={12} className="text-muted shrink-0" aria-hidden />{moLink}</> : bomLink}
              {badges}
              {menuButton(`Actions for ${r.mo}`, { kind: "mo", row: r })}
            </span>
          </td>
        )}
        {show("product") && <td className="p-2 text-center"><Badge>{r.product ?? "—"}</Badge></td>}
        {show("sec") && <td className="p-2 text-xs whitespace-nowrap tabnum text-muted">{r.secItem ?? "—"}</td>}
        {show("week") && <td className="p-2 text-xs text-center whitespace-nowrap">{r.planWeek ?? <span className="text-muted">—</span>}</td>}
        {show("required") && (
          <td className="p-2 text-center font-bold tabnum stick stick-end req-col" style={idLayout.req}>
            {r.state.required}
          </td>
        )}
        {partGroups.map((g) => (
          <Fragment key={g.part}>{partCells(`${r.mo}|${g.part}`, g, r.parts?.find((p) => p.part === g.part)?.state, { held, outline: bn?.part === g.part ? bn.col : undefined })}</Fragment>
        ))}
        {show("left") && (
          <td className="p-2 text-center font-semibold tabnum border-l border-border-strong" style={{ color: r.remaining > 0 ? undefined : "var(--ok-fg)" }}>{r.remaining}</td>
        )}
        {show("pct") && <AchCell ach={r.achievement} />}
        {show("status") && <StatusCell closed={r.status === "closed"} cancelled={isCancelledRow(r, r.state.required)} />}
      </tr>
    );
  }

  return (
    // On desktop the page fills the viewport below the nav so the cards and
    // filters stay put and ONLY the table scrolls (its header pinned).
    <div className="tracker-view view-pinned print-flow md:flex md:flex-col md:h-[var(--page-fill)]">
      {head}

      <FilterBar count={sheet.rows.length} total={rows.length} onReset={resetFilters} showReset={false} hasActive={activeFilters.length > 0} exportHere={false}
        scope={<TrackerScope filters={activeFilters} onReset={resetFilters} />}
        head={<><LinePicker mode="route" /><SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / Customer / FG / SEC…" settle />{barTools}</>}
      >
        <SelectFilter label="Plan month" value={month} onChange={setMonth} options={months.map((m) => ({ value: m, label: m }))} />
        {products.length > 1 && <SelectFilter label="Product" value={product} onChange={setProduct} options={products.map((p) => ({ value: p, label: p }))} />}
        {/* the Dept filter: the picked stages' columns and cards only, Closed one more pick */}
        <div className="col-span-full flex min-w-0 flex-col gap-1 text-sm sm:col-span-1 sm:flex-row sm:items-center sm:gap-1.5">
          <span className="filter-label max-sm:hidden">Dept</span>
          <div className="chip-row sm:flex sm:flex-wrap sm:gap-1">
            {LV_STAGES.map((st) => (
              <IconToggle key={st} icon={STAGE_ICON[st] ?? STAGE_ICON.Painting} pressed={picked.includes(st)} onClick={() => toggleStage(st)} label={`${LV_STAGE_LABEL[st]}${st === "Punching" ? " (with Press)" : ""} — pick one or more stages; the table and the cards scope to them`} short={LV_STAGE_SHORT[st]} />
            ))}
          </div>
        </div>
        <IconToggle
          icon={EyeOff}
          short="Hide done"
          pressed={hideDone}
          onClick={() => setHideDone(hideDone ? "" : "1")}
          label={picked.length
            ? `Hide finished — leave out the orders through ${picked.map((st) => LV_STAGE_LABEL[st]).join(" and ")} in full`
            : "Hide finished — leave out the orders painted in full. Pick a stage to hide what it has finished"}
        />
        {/* the filters used now and then, and the table's export, behind one chip (Beda 09-12: one clean bar) */}
        <MoreFilters withExport active={week ? 1 : 0}>
          {weeks.length > 0 && <SelectFilter label="Week" value={week} onChange={setWeek} options={weeks} />}
        </MoreFilters>
        <FilterSelect label="Status" value={status || "open"} emptyValue="open" onChange={(v) => setStatus(v === "open" ? "" : v)} options={[{ value: "open", label: "Open" }, { value: "hold", label: `On hold (${rows.filter((r) => r.hold.onHold).length})` }, { value: "closed", label: `Closed (${closedTotal})` }, { value: "all", label: "All" }]} />
      </FilterBar>

      {/* the filtered orders at a glance: panels through each making stage */}
      <div className={`print-keep ${RING_GRID} mb-3`}>
        {cards.map((c) => (
          <Fragment key={c.stage}>
            <RingCard wide compact label={LV_STAGE_SHORT[c.stage]} note={LV_DONE_WORD[c.stage]} done={c.done} need={c.need} />
            {/* welding, read from the plans' Weld cells, rides with Bending — as its column does (audit LIVE-9) */}
            {c.stage === "Bending" && showWeld && weldCard && <RingCard wide compact label="Weld" note="welded" done={weldCard.done} need={weldCard.need} />}
          </Fragment>
        ))}
      </div>
      <TrackerLegend />

      <TableFrame card sheet={sheet} className="print-flow print-fit erp-scroll overflow-auto md:shrink md:min-h-0" density="own">
        <table className="erp-table grid-lines w-full border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {moOn && <th rowSpan={headRows} className="p-2 text-left stick" style={idLayout.at.mo}>MO<SheetButton col="mo" name="MO" /></th>}
              {show("soi") && <th rowSpan={headRows} className="p-2 text-left stick" style={idLayout.at.soi} title="Sales order item">SOI<SheetButton col="soi" name="SOI" /></th>}
              {show("customer") && <th rowSpan={headRows} className="p-2 text-left stick" style={idLayout.at.customer}>Customer<SheetButton col="customer" name="Customer" /></th>}
              <th rowSpan={headRows} className="p-1 text-left stick stick-bom" style={idLayout.at.bom}>
                <FoldButton open={cols.anyOn(ID_GROUP)} onClick={() => cols.toggle(ID_GROUP)} label="BOM" title={cols.anyOn(ID_GROUP) ? "Fold MO, SOI and Customer away — BOM stays" : "Show MO, SOI and Customer"} />
                <SheetButton col="bom" name="BOM" />
              </th>
              {show("product") && <th rowSpan={headRows} className="p-2" title="The panel or meter box type">Product<SheetButton col="product" name="Product" /></th>}
              {show("sec") && <th rowSpan={headRows} className="p-2 text-left">SEC Item<SheetButton col="sec" name="SEC Item" /></th>}
              {show("week") && <th rowSpan={headRows} className="p-2" title="The week of its month the plan puts the order in — the monthly sheet's WEEK column">Week<SheetButton col="week" name="Week" /></th>}
              {show("required") && (
                <th rowSpan={headRows} className="p-1 stick stick-end req-col" style={idLayout.req}>
                  <FoldButton open={cols.anyOn(SPEC_GROUP)} onClick={() => cols.toggle(SPEC_GROUP)} label="Required" title={cols.anyOn(SPEC_GROUP) ? "Fold Product, SEC Item and Week away" : "Show Product, SEC Item and Week"} back />
                  <SheetButton col="required" name="Required" />
                </th>
              )}
              {partGroups.map((g) => (
                <th key={g.part} colSpan={groupCols(g)} className={`p-1 ${PART_END}`}>
                  <button
                    type="button"
                    onClick={() => toggleCollapsed(g.part)}
                    aria-expanded={!folded(g)}
                    className="print-as-text inline-flex min-h-6 items-center gap-1 rounded px-1 hover:bg-surface-3"
                    title={folded(g) ? `${MB_PART_LABEL[g.part]} — show its stages` : `${MB_PART_LABEL[g.part]} — fold its stages into one made % column`}
                  >
                    <ChevronRight size={12} className={`shrink-0 transition-transform ${folded(g) ? "" : "rotate-90"}`} aria-hidden />
                    <span className="font-bold whitespace-nowrap">{MB_PART_LABEL[g.part]}</span>
                    <PartPerBoxTag part={g.part} />
                  </button>
                </th>
              ))}
              {show("left") && <th rowSpan={headRows} className="p-2 border-l border-border-strong" title="Required − painted">Left<SheetButton col="left" name="Left" /></th>}
              {show("pct") && (
                <th rowSpan={headRows} className="p-1" title="Painted ÷ required">
                  <FoldButton open={cols.anyOn(SUMMARY_GROUP)} onClick={() => cols.toggle(SUMMARY_GROUP)} label="%" title={cols.anyOn(SUMMARY_GROUP) ? "Fold Left away — % stays" : "Show Left beside %"} back />
                  <SheetButton col="pct" name="Painted share" />
                </th>
              )}
              {show("status") && <th rowSpan={headRows} className="p-2 no-print">Status<SheetButton col="status" name="Status" /></th>}
            </tr>
            {partGroups.length > 0 && <tr>
              {partGroups.map((g) => (
                <Fragment key={g.part}>
                  {folded(g)
                    ? <th className={`p-1 font-semibold ${PART_END}`} title={`${MB_PART_LABEL[g.part]} painted ÷ required`}>Made %<SheetButton col={`${g.part}:made`} name={`${MB_PART_LABEL[g.part]} made %`} /></th>
                    : g.cols.map((col, k) => (
                      <th key={col} className={`p-1 font-semibold ${k === g.cols.length - 1 ? PART_END : ""}`} title={`${MB_PART_LABEL[g.part]} · ${STEP_TITLE[col]}`}>
                        {col === "Welding" ? "Weld" : LV_STAGE_SHORT[col]}
                        <SheetButton col={`${g.part}:${col}`} name={`${MB_PART_LABEL[g.part]} ${col === "Welding" ? "Welding" : LV_STAGE_LABEL[col]}`} />
                      </th>
                    ))}
                </Fragment>
              ))}
            </tr>}
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={tableCols}>
                {closedLoading ? <div className="dt-note p-4 text-center text-muted">Loading closed orders…</div>
                  : rows.length === 0 && closedTotal === 0
                    ? <TableEmpty title="No LV panel orders yet" hint="The tracker fills from the panels' and meter boxes' monthly plans." />
                    : activeFilters.length > 0
                      ? <TableEmpty filtered title="No row matches the filters" onClear={resetFilters} />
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
                  <MonthPill months={gMonth ? [gMonth] : []} current={currentMonth} />
                  {urgentN > 0 && <RowMark kind="urgent" title={`${urgentN} urgent`} count={urgentN} />}
                  {heldCount > 0 && <RowMark kind="hold" title={allHeld ? "Every MO of this code is on hold" : `${heldCount} of ${members.length} MOs on hold — open the group`} count={allHeld ? undefined : `${heldCount}/${members.length}`} />}
                </>
              );
              const caret = <GroupChevron open={open} count={members.length} bom={bom} onToggle={() => toggleGroup(gKey)} />;
              const bomLink = <Link href={traceHref({ bom: bom, line })} onClick={(e) => e.stopPropagation()} className="text-brand-ink hover:underline whitespace-nowrap">{bom}</Link>;
              return (
                <Fragment key={`g|${gKey}`}>
                  <tr
                    className={`casc-head cursor-pointer ${open ? "is-open" : ""}`}
                    style={allHeld ? { background: HOLD_TINT } : undefined}
                    onClick={() => toggleGroup(gKey)}
                    onContextMenu={(e) => rowMenu.open(e, { kind: "group", bom, members })}
                    title={open ? "Collapse MOs" : "Show the MOs inside this BOM · right-click or ⋯ for actions"}
                  >
                    {moOn && (
                      <td className="p-2 font-bold text-xs stick" style={idLayout.at.mo}>
                        <span className="flex flex-wrap items-center gap-1">{caret}{members.length} MOs{marks}{menuButton(`Actions for ${bom} (${members.length} MOs)`, { kind: "group", bom, members })}</span>
                      </td>
                    )}
                    {show("soi") && <td className="p-2 whitespace-nowrap stick" style={idLayout.at.soi}><Soi soi={null} /></td>}
                    {show("customer") && (
                      <td className="p-2 text-xs text-muted stick" style={idLayout.at.customer} title={customers.join(" · ") || undefined}>
                        <span className="block truncate">{customers.join(" · ") || "—"}</span>
                      </td>
                    )}
                    <td className="p-2 font-bold text-xs stick stick-bom" style={idLayout.at.bom}>
                      {moOn ? bomLink : <span className="flex flex-wrap items-center gap-1">{caret}{bomLink}<span className="text-muted font-normal">×{members.length}</span>{marks}{menuButton(`Actions for ${bom} (${members.length} MOs)`, { kind: "group", bom, members })}</span>}
                    </td>
                    {show("product") && <td className="p-2 text-center">{[...new Set(members.map((m) => m.product).filter(Boolean))].map((p) => <Badge key={p} className="me-1">{p}</Badge>)}</td>}
                    {show("sec") && <td className="p-2 text-xs text-muted tabnum">{[...new Set(members.map((m) => m.secItem).filter(Boolean))].join(", ") || "—"}</td>}
                    {show("week") && <td className="p-2 text-xs text-center whitespace-nowrap">{[...new Set(members.map((m) => m.planWeek).filter(Boolean))].sort(comparePlanWeek).join(", ") || <span className="text-muted">—</span>}</td>}
                    {show("required") && <td className="p-2 text-center font-bold stick stick-end req-col" style={idLayout.req}><Num v={gReq} /></td>}
                    {partGroups.map((g) => {
                      const states = members.flatMap((m) => m.parts?.filter((p) => p.part === g.part).map((p) => p.state) ?? []);
                      return <Fragment key={g.part}>{partCells(`g|${gKey}|${g.part}`, g, states.length ? lvPartSum(states) : undefined, { held: allHeld, groupHold: groupHoldWords(heldCount, members.length) })}</Fragment>;
                    })}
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
      {rowMenu.menu && <ContextMenu x={rowMenu.menu.x} y={rowMenu.menu.y} entries={menuEntries(rowMenu.menu.payload)} onClose={rowMenu.close} />}
      {historyOf && <HistoryModal title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
      {partsOf && <OrderPartsModal line={line} of={partsOf} onClose={() => setPartsOf(null)} />}
    </div>
  );
}
