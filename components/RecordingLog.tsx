"use client";

import { filterMatch } from "@/lib/domain/filterAddress";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCheck, FileImage, History, Pencil, Undo2, Factory, PackagePlus, SkipForward } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HistoryModal } from "@/components/HistoryModal";
import { PaperPanel, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
import { MovedMos } from "@/components/MovedMos";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Button, DateInput, Checkbox, Kpi, KpiStrip } from "@/components/primitives";
import { ViewTabs } from "@/components/ViewTabs";
import { HoverSelect } from "@/components/HoverSelect";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { CellEditor, ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import type { MenuEntry } from "@/components/ContextMenu";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { SheetCols } from "@/lib/domain/sheet";
import { useLeaveGuard } from "@/components/useUnsaved";
import { LinePicker } from "@/components/LinePicker";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { PERIOD_PRESETS, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useHrefWith } from "@/components/useSetParam";
import { formatDate, formatDateTime, formatQty } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { stepPaper, sumOf } from "@/lib/domain/rowPick";
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import { nextToReview, type LogStrip, type Reviewed } from "@/lib/tracking/logReview";
import { fixOptions, recordedPieces, type AttEntry, type FixField, type FixPicks, type LogEntry, type LogFix } from "@/lib/tracking/recordingLog";
import type { LogChange, RecordedFile } from "@/lib/server/tracking";
import { fixVocab, markReviewed, reviewLog, saveLog } from "@/app/log/actions";
import { lineParam } from "@/lib/domain/lines";

// The Log (H4, Beda 10-12 04:16-04:52): everything recorded on a day — the production rows and the extra work — with
// the paper each came from; fix / void, never delete, each reviewed first (the MOs whose figures move) and kept in
// Change history. The attendance is Log › Attendance (the Shifts page): no second list or summary of it here (Beda
// 15-12, #836); Machine output left the Log 16-12 (#910).
// Worked as in Excel (Beda 16-12, #931): a click on a row opens its paper beside the rows (zoomed onto the row when the
// reader said where it was written) and lights the paper's rows; a double click edits the row, or the cell clicked in
// place (qty, stage, machine, part, MO); a right click opens the menu over the rows picked (Ctrl / Shift + click picks
// several: edit or void them together); the keys ↑ ↓ ← → E Delete, Ctrl + Z undoes the last change, N the next paper
// not reviewed, R marks the paper reviewed. The rows that need a look are tinted (lib/tracking/logReview.ts); the strip
// above counts the day's papers, attendance, reviews, the rows to look at, fixed and voided, each a filter.

type Kind = "prod" | "extra";
type Change =
  | { kind: "fix"; row: LogEntry; preset?: LogFix }
  | { kind: "fixes"; rows: LogEntry[]; fixes?: { id: number; fix: LogFix }[]; undo?: true }
  | { kind: "void"; ids: number[]; what: string; reason?: string; undo?: true }
  | { kind: "restore"; ids: number[]; what: string; undo?: true };

/** The shift as a switch (#842): both, or one of them. */
const SHIFT_OPTIONS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const timeOf = (iso: string | null) => (iso ? formatDateTime(iso) : "");

/** A production row in words, as a confirm names it. */
const whatOf = (e: LogEntry) => `${formatQty(e.qty)} × ${e.part || "units"} at ${e.stage}`;
const rowsWord = (n: number) => `${n} row${n === 1 ? "" : "s"}`;

/** What undoes a change just saved (Ctrl + Z): a fix fixed back, a void put back, a put-back voided again. */
function undoOf(c: Change): Change | null {
  if (c.kind === "fix") return { kind: "fixes", rows: [c.row], fixes: [{ id: c.row.id, fix: fixOf(c.row) }], undo: true };
  if (c.kind === "fixes") return { kind: "fixes", rows: c.rows, fixes: c.rows.map((r) => ({ id: r.id, fix: fixOf(r) })), undo: true };
  if (c.kind === "void") return { kind: "restore", ids: c.ids, what: c.what, undo: true };
  return { kind: "void", ids: c.ids, what: c.what, reason: "Undo of a put-back", undo: true };
}

export function RecordingLog({ from, to, today, days, entries, att, extra, files, texts, counted, canFix, reviewed: reviewedIn, strip }: {
  /** The day shown, or the period (from < to, #455). */
  from: string;
  to: string;
  /** The factory's today: the date filter's quick picks count from it. */
  today: string;
  days: string[];
  entries: LogEntry[];
  /** the attendance rows: only for the papers that hold them; listed on Log › Attendance */
  att: AttEntry[];
  /** extra work (ADR 0090): lines on no plan, kept with their paper, in no figure */
  extra: LogEntry[];
  files: Record<number, RecordedFile[]>;
  /** the words each recording's rows were read from, when kept (#673) */
  texts: Record<number, string>;
  /** The selected dashboard stage's pieces by log row ID. */
  counted?: Record<number, number>;
  canFix: boolean;
  /** each paper's review mark (#931) */
  reviewed: Record<number, Reviewed>;
  /** the figures above the rows (#931) */
  strip: LogStrip;
}) {
  const router = useRouter();
  const { ready } = useAddressFilter();
  const hrefWith = useHrefWith();
  const [tab, setTab] = useSavedFilter("log.kind", "prod");
  const kind: Kind = tab === "extra" ? tab : "prod";
  const [output, setOutput] = useSavedFilter("log.output");
  const pieceRows = kind === "prod" && output ? counted : undefined;
  // the filters are in the address (lib/domain/filterAddress.ts): a link opens the Log on a stage, Back undoes a pick
  const [lineRaw, setLine] = useSavedFilter("log.line");
  const line = lineParam(lineRaw) ?? "";
  const [shift, setShift] = useSavedFilter("log.shift");
  const [stage, setStage] = useSavedFilter("log.stage");
  const [onlyChanged, setOnlyChanged] = useSavedToggle("log.changed");
  const [onlyVoided, setOnlyVoided] = useSavedToggle("log.voided");
  const [onlyReview, setOnlyReview] = useSavedToggle("log.review");
  const [q, setQ] = useSavedFilter("log.q");
  const [historyOf, setHistoryOf] = useState<{ id: number; title: string } | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [lastDone, setLastDone] = useState<Change | null>(null);
  // the review marks as this screen last set them (the server's until a mark is pressed)
  const [marks, setMarks] = useState<Record<number, Reviewed | null>>({});
  const reviewed = useMemo(() => {
    const out: Record<number, Reviewed | undefined> = { ...reviewedIn };
    for (const [id, m] of Object.entries(marks)) out[Number(id)] = m ?? undefined;
    return out;
  }, [reviewedIn, marks]);
  const stages = useMemo(() => [...new Set((kind === "extra" ? extra : entries).filter((e) => !line || e.line === line).map((e) => e.stage).filter(Boolean))].sort(), [kind, extra, entries, line]);
  const needle = q.trim().toLowerCase();
  const hit = (...xs: string[]) => !needle || xs.some((x) => x.toLowerCase().includes(needle));
  const needsLook = (e: LogEntry) => (e.review?.length ?? 0) > 0;
  const prod = entries.filter((e) => (!pieceRows || pieceRows[e.id] !== undefined) && (!line || e.line === line) && (!shift || e.shift.toLowerCase() === shift.toLowerCase()) && filterMatch(stage, e.stage)
    && (!onlyChanged || e.changed) && (!onlyVoided || e.voided) && (!onlyReview || needsLook(e)) && hit(e.mo, e.fg, e.bom, e.machine, e.part, e.partsNo, e.partsName ?? "", e.placed, e.source, e.note, e.by ?? ""));
  const xtra = extra.filter((e) => (!line || e.line === line) && (!shift || e.shift.toLowerCase() === shift.toLowerCase()) && filterMatch(stage, e.stage)
    && (!onlyChanged || e.changed) && (!onlyVoided || e.voided) && (!onlyReview || needsLook(e)) && hit(e.machine, e.part, e.stage, e.mo, e.extra ?? "", e.source, e.note, e.by ?? ""));
  const shown = kind === "prod" ? prod.length : xtra.length, total = kind === "prod" ? entries.length : extra.length;
  const hasActive = !!(line || shift || stage || (kind === "prod" && pieceRows) || onlyChanged || onlyVoided || onlyReview || q);
  const reset = () => { setOutput(""); setLine(""); setShift(""); setStage(""); setOnlyChanged(false); setOnlyVoided(false); setOnlyReview(false); setQ(""); };

  // who recorded each paper, when, its rows and its kept files: what the viewer opens
  const recordings = useMemo(() => {
    const by = new Map<number, Recording>();
    for (const e of [...entries, ...att, ...extra]) {
      if (e.recording === null) continue;
      const r = by.get(e.recording) ?? { id: e.recording, by: e.by, at: e.at, rows: 0, files: files[e.recording] ?? [] };
      r.rows++;
      by.set(e.recording, r);
    }
    return [...by.values()];
  }, [entries, att, extra, files]);
  // what the viewer opens for each paper of the rows shown: its files, words, who recorded it, when, how many rows
  const papers = useMemo<Record<number, PaperSet>>(() => Object.fromEntries(recordings.map((r) => [r.id, { files: r.files, text: texts[r.id], by: r.by, at: r.at, rows: r.rows }])), [recordings, texts]);
  // the papers in the order the rows show them (newest first), for ← → and "the next paper not reviewed"
  const paperOrder = useMemo(() => recordings.map((r) => r.id), [recordings]);
  const reviewedCount = paperOrder.filter((id) => reviewed[id]).length;

  // Ctrl + Z undoes the last change once (an undo is not undone again), on the day or period it was made on
  const onDone = (c: Change) => { setLastDone("undo" in c && c.undo ? null : c); router.refresh(); };
  const [doneOn, setDoneOn] = useState(`${from}|${to}`);
  if (doneOn !== `${from}|${to}`) { setDoneOn(`${from}|${to}`); setLastDone(null); }
  const mark = (recording: number, on: boolean) => {
    setMarks((m) => ({ ...m, [recording]: on ? { at: new Date().toISOString(), by: "you" } : null }));
    void markReviewed({ recording, on }).then((r) => { if (!r.ok) setMarks((m) => ({ ...m, [recording]: on ? null : reviewed[recording] ?? null })); });
  };

  // another day or period keeps the filters picked (they are in the address): one day is ?day=, a period ?from=&to=
  const periodHref = (f: string | null, t: string | null) => (f && t && f !== t ? hrefWith({ day: null, from: f, to: t, output: null }) : hrefWith({ day: f ?? days[0] ?? null, from: null, to: null }));
  const isPeriod = from !== to;
  const head = (
    <>
      <span onPointerEnter={() => ready(days.slice(0, 3).map((d) => periodHref(d, d)))}>
        <UrlDateSlicer inline encoding="day" hrefFor={periodHref} from={from} to={to} today={today}
          min={slicerMin(PERIOD_PRESETS, today, days.at(-1), from)} max={slicerMax(today, days[0], to)}
          presets={PERIOD_PRESETS} marks={days}
          defaultRange={days[0] && days[0] !== today ? { label: "Last recorded day", from: days[0], to: days[0] } : undefined} />
      </span>
    </>
  );
  const rowsOf = kind === "prod" ? entries : extra;

  return (
    <>
      <FilterBar head={head} count={shown} total={total} onReset={reset} hasActive={hasActive} exportHere={false}>
        <LinePicker mode="filter" label="Line" value={line} word={false} onChange={(l) => { setLine(l); if (l) setStage(""); }} />
        <SearchBox value={q} onChange={setQ} placeholder={kind === "prod" ? "Search production…" : "Search item, machine, MO…"} settle />
        <FilterSelect label="Shift" value={shift} onChange={setShift} allLabel="Day + Night" options={SHIFT_OPTIONS} />
        <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={stages.map((s) => ({ value: s, label: s }))} />
      </FilterBar>
      {/* one row of tabs: Production / Extra work (Beda 15-12; Machine output left 16-12, #910) */}
      <ViewTabs faces={ENTRY_FACES.log} label="Log" here={{ value: kind, onChange: (v) => {
        if (v === kind) return;
        setTab(v); setOutput(""); setStage(""); setQ("");
      }, options: [
        { value: "prod", label: "Production rows", icon: <Factory size={15} aria-hidden />, word: "Production", count: entries.length },
        { value: "extra", label: "Extra work: lines on no plan", icon: <PackagePlus size={15} aria-hidden />, word: "Extra work", count: extra.length },
      ] }} />

      <PaperPanel papers={papers} className="space-y-3" actions={(id) => <ReviewButtons id={id} reviewed={reviewed[id]} canFix={canFix} onMark={mark} order={paperOrder} all={reviewed} />}>
        <KpiStrip label="The day at a glance" tight>
          {strip.papers && <Kpi label="Papers" value={`${strip.papers.received} / ${strip.papers.expected}`} tone={strip.papers.missing.length ? "text-warn-fg" : "text-ok-fg"}
            hint={strip.papers.missing.length ? `Not received: ${strip.papers.missing.join(", ")}` : "Every paper the day expects is in"} />}
          {strip.noAttendance && <Kpi label="No attendance" value={strip.noAttendance.length} tone={strip.noAttendance.length ? "text-bad-fg" : "text-ok-fg"}
            hint={strip.noAttendance.length ? `Production and no attendance paper: ${strip.noAttendance.join(", ")}. Opens Log › Attendance` : "Every department shift with production has its attendance"}
            onPress={strip.noAttendance.length ? () => router.push(`/shifts?day=${from}`) : undefined} />}
          <ReviewedKpi done={reviewedCount} of={paperOrder.length} order={paperOrder} reviewed={reviewed} />
          <Kpi label="Needs a look" value={rowsOf.filter(needsLook).length} tone={rowsOf.some(needsLook) ? "text-warn-fg" : "text-ok-fg"} pressed={onlyReview}
            hint="Rows the engine flagged, more than the plan needs, counted in pieces only, hard to read, off route, possibly twice, or on no plan" onPress={() => setOnlyReview(!onlyReview)} />
          <Kpi label="Fixed" value={rowsOf.filter((e) => e.changed && !e.voided).length} pressed={onlyChanged} hint="Rows fixed in the app: their History shows before and after" onPress={() => setOnlyChanged(!onlyChanged)} />
          <Kpi label="Voided" value={rowsOf.filter((e) => e.voided).length} pressed={onlyVoided} hint="Rows voided: kept struck through, in no figure" onPress={() => setOnlyVoided(!onlyVoided)} />
        </KpiStrip>
        {pieceRows && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-brand-light text-brand-ink rounded-card px-3 py-2 text-body">
            <b>{output} · {formatQty(prod.reduce((sum, e) => sum + pieceRows[e.id], 0))} pieces</b>
            <span>Dashboard contributions for the visible rows. Qty shows the original paper.</span>
            <Button className="ms-auto" size="sm" variant="ghost" onClick={() => setOutput("")}>Clear output filter</Button>
          </div>
        )}
        <LogTable kind={kind} counted={pieceRows} rows={kind === "extra" ? xtra : prod} dated={isPeriod} canFix={canFix} paperOrder={paperOrder} reviewed={reviewed} onMark={mark}
          onHistory={setHistoryOf} onChange={setChange} onUndo={lastDone ? () => { const u = undoOf(lastDone); if (u) setChange(u); } : undefined}
          empty={(kind === "extra" ? extra : entries).length === 0 ? { title: kind === "extra" ? (isPeriod ? "No extra work recorded in this period" : "No extra work recorded on this day") : (isPeriod ? "Nothing recorded in this period" : "Nothing recorded on this day") } : NO_MATCH} />
      </PaperPanel>

      {historyOf && <HistoryModal title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
      {change && <ChangeModal change={change} onClose={() => setChange(null)} onDone={onDone} />}
    </>
  );
}

/** One recording (one Confirm) of the rows shown: who recorded it, when, its rows and its kept files. */
type Recording = { id: number; by: string | null; at: string | null; rows: number; files: RecordedFile[] };

/** The papers reviewed of the papers shown; a press opens the next one not reviewed. */
function ReviewedKpi({ done, of, order, reviewed }: { done: number; of: number; order: number[]; reviewed: Record<number, Reviewed | undefined> }) {
  const { shown, open } = usePaperPanel();
  const next = nextToReview(order.map((id) => ({ id })), reviewed, shown);
  return <Kpi label="Papers reviewed" value={`${done} / ${of}`} tone={of && done === of ? "text-ok-fg" : ""}
    hint={next ? "Open the next paper not reviewed (N); R marks the one open reviewed" : "Every paper of these rows is reviewed"} onPress={next ? () => open(next.id, 0) : undefined} />;
}

/** The paper panel's own buttons on the Log: the review mark of the paper shown and the next paper not reviewed. */
function ReviewButtons({ id, reviewed, canFix, onMark, order, all }: { id: number; reviewed?: Reviewed; canFix: boolean; onMark: (id: number, on: boolean) => void; order: number[]; all: Record<number, Reviewed | undefined> }) {
  const { open } = usePaperPanel();
  const next = nextToReview(order.map((x) => ({ id: x })), all, id);
  return (
    <span className="inline-flex items-center gap-1">
      {canFix && <Button size="sm" variant={reviewed ? "primary" : "secondary"} icon={CheckCheck} aria-pressed={!!reviewed} onClick={() => onMark(id, !reviewed)}
        title={reviewed ? `Reviewed by ${reviewed.by ?? "—"} ${timeOf(reviewed.at)}: press to take the mark off` : "Mark every row of this paper reviewed (R)"}>{reviewed ? "Reviewed" : "Mark reviewed"}</Button>}
      {next && <Button size="sm" variant="ghost" icon={SkipForward} onClick={() => open(next.id, 0)} title="The next paper not reviewed (N)">Next</Button>}
    </span>
  );
}

const NO_MATCH = { title: "No row matches the filters", filtered: true };

function VoidNote({ v }: { v: NonNullable<LogEntry["voided"]> }) {
  return <div className="log-void-note">Voided by {v.by ?? "—"} · {timeOf(v.at)}{v.reason ? ` — ${v.reason}` : ""}</div>;
}

/** The heads' sort and filter of the Log's tables (Beda 15-12: every table filters from its column heads). */
export const PROD_COLS: SheetCols<LogEntry> = {
  day: (e) => e.day, shift: (e) => e.shift, stage: (e) => e.stage, machine: (e) => e.machine, fg: (e) => e.fg, part: (e) => e.part,
  partsNo: (e) => e.partsNo, qty: (e) => e.qty, placed: (e) => e.placed,
};
export const EXTRA_COLS: SheetCols<LogEntry> = {
  day: (e) => e.day, shift: (e) => e.shift, line: (e) => e.line, stage: (e) => e.stage, machine: (e) => e.machine, part: (e) => e.part,
  kind: (e) => e.extra ?? "", qty: (e) => e.qty, mo: (e) => e.mo,
};

/** A cell a double click edits in place (#931): the quantity typed, a stage / machine / part / MO picked from the fix's
 *  own lists; Enter (or the pick) opens the review of what it moves, a second Enter saves. */
type InlineField = "qty" | "stage" | "machine" | "part" | "mo";
function InlineCell({ row, field, canEdit, picks, onFix, className, children }: { row: LogEntry; field: InlineField; canEdit: boolean; picks: FixPicks | null; onFix: (row: LogEntry, fix: LogFix) => void; className?: string; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const cell = useRef<HTMLTableCellElement>(null);
  // the quantity's box takes the typing at once (the list's search box focuses itself)
  useEffect(() => { if (editing && field === "qty") cell.current?.querySelector("input")?.focus(); }, [editing, field]);
  const start = (e: ReactMouseEvent) => { if (!canEdit) return; e.stopPropagation(); window.getSelection()?.removeAllRanges(); setEditing(true); };
  const commit = (v: string) => {
    setEditing(false);
    const was = fixOf(row);
    const fix = field === "qty" ? { ...was, qty: v === "" ? null : Number(v) } : field === "mo" ? { ...was, mo: v, ...moFill(picks, v) } : { ...was, [field]: v };
    if (JSON.stringify(fix) !== JSON.stringify(was)) onFix(row, fix);
  };
  if (!editing) return <td className={className} onDoubleClick={start} title={canEdit ? "Double-click to change it here" : undefined}>{children}</td>;
  return (
    <td ref={cell} className={className} data-own-click="" onBlur={field === "qty" ? () => setEditing(false) : undefined}>
      {field === "qty"
        ? <CellEditor col="qty" value={row.qty === null ? "" : String(row.qty)} onCommit={commit} ariaLabel={`Qty of ${whatOf(row)}`} min="1" step="1" inputMode="numeric" className="cell-inline" />
        : <HoverSelect hover={false} startOpen label={FIELD_NAME[field]} value={row[field]} options={fixOptions(picks ?? NO_PICKS, fixOf(row), row.line)[field]} onChange={commit} onClose={() => setEditing(false)} />}
    </td>
  );
}
/** An MO picked brings its FG and BOM (an order has one). */
const moFill = (picks: FixPicks | null, mo: string): Partial<LogFix> => {
  const o = picks?.orders.find((x) => x.mo === mo);
  return o ? { ...(o.fg ? { fg: o.fg } : {}), ...(o.bom ? { bom: o.bom } : {}) } : {};
};

/** A focus on CellEditor's input takes it at once; it starts focused. */
function useFixPicks(canFix: boolean) {
  const [picks, setPicks] = useState<FixPicks | null>(null);
  useEffect(() => { if (canFix) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [canFix]);
  return picks;
}

/** The Log's rows (production or extra work), worked with the mouse and the keys as in Excel (#931). */
function LogTable({ kind, rows: all, dated, canFix, empty, counted, paperOrder, reviewed, onMark, onHistory, onChange, onUndo }: {
  kind: Kind; rows: LogEntry[]; /** a period: each row says its day (#455) */ dated: boolean; canFix: boolean; empty: { title: string; filtered?: boolean };
  counted?: Record<number, number>; paperOrder: number[]; reviewed: Record<number, Reviewed | undefined>; onMark: (id: number, on: boolean) => void;
  onHistory: (h: { id: number; title: string }) => void; onChange: (c: Change) => void; onUndo?: () => void;
}) {
  const extra = kind === "extra";
  const { shown: shownRec, open, close } = usePaperPanel();
  const sheet = useSheet(all, extra ? EXTRA_COLS : PROD_COLS, extra ? "log.extra" : "log.production");
  const rows = sheet.rows;
  const picks = useFixPicks(canFix && !extra);
  const openPaper = (e: LogEntry) => { if (e.recording !== null) open(e.recording, 0, e.place ?? null); else close(); };
  const edit = (e: LogEntry) => { if (canFix && !extra && !e.voided) onChange({ kind: "fix", row: e }); };
  const voidRows = (rs: LogEntry[]) => {
    const live = rs.filter((r) => !r.voided);
    if (canFix && live.length) onChange({ kind: "void", ids: live.map((r) => r.id), what: live.length === 1 ? whatOf(live[0]) : rowsWord(live.length) });
  };
  const restore = (rs: LogEntry[]) => { const back = rs.filter((r) => r.voided); if (canFix && back.length) onChange({ kind: "restore", ids: back.map((r) => r.id), what: back.length === 1 ? whatOf(back[0]) : rowsWord(back.length) }); };
  const titleOf = (e: LogEntry) => `${e.day} ${e.shift} · ${e.stage} · ${extra ? `${e.part} · Extra work` : e.fg}`;
  const paperRows = useMemo(() => (shownRec === null ? [] : rows.filter((r) => r.recording === shownRec).map((r) => r.id)), [rows, shownRec]);
  const pick = useRowPick(rows, {
    follow: { key: shownRec, ids: paperRows },
    onOpen: openPaper,
    onEdit: edit,
    onVoid: voidRows,
    onUndo,
    onPaper: (dir) => { const id = stepPaper(rows.map((r) => r.recording).filter((x): x is number => x !== null), shownRec, dir); if (id !== null) open(id, 0); },
    keys: {
      n: () => { const next = nextToReview(paperOrder.map((id) => ({ id })), reviewed, shownRec); if (next) open(next.id, 0); },
      r: () => { if (canFix && shownRec !== null) onMark(shownRec, !reviewed[shownRec]); },
    },
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null, live = rs.filter((r) => !r.voided), back = rs.filter((r) => r.voided);
      const entries: MenuEntry[] = [{ heading: one ? whatOf(one) : `${rowsWord(rs.length)} picked` }];
      if (one?.recording !== null && one) entries.push({ key: "paper", label: "Show its paper", icon: FileImage, onSelect: () => openPaper(one) });
      if (canFix && !extra && live.length) entries.push(live.length === 1
        ? { key: "edit", label: "Edit…", icon: Pencil, hint: "Or double-click the row (E)", onSelect: () => edit(live[0]) }
        : { key: "edit", label: `Edit ${rowsWord(live.length)} together…`, icon: Pencil, onSelect: () => onChange({ kind: "fixes", rows: live }) });
      if (one) entries.push({ key: "history", label: "History", icon: History, onSelect: () => onHistory({ id: one.id, title: titleOf(one) }) });
      if (canFix && (live.length || back.length)) entries.push({ sep: true });
      if (canFix && live.length) entries.push({ key: "void", label: live.length === 1 ? "Void…" : `Void ${rowsWord(live.length)}…`, icon: Ban, danger: true, hint: "Kept, struck through, left out of the figures (Delete)", onSelect: () => voidRows(live) });
      if (canFix && back.length) entries.push({ key: "restore", label: back.length === 1 ? "Put back" : `Put back ${rowsWord(back.length)}`, icon: Undo2, onSelect: () => restore(back) });
      return entries;
    },
  });
  const inline = (e: LogEntry, field: InlineField, className: string | undefined, children: ReactNode) =>
    <InlineCell row={e} field={field} canEdit={canFix && !extra && !e.voided} picks={picks} onFix={(row, fix) => onChange({ kind: "fix", row, preset: fix })} className={className}>{children}</InlineCell>;
  const counts = (rs: LogEntry[]) => rs.filter((r) => !r.voided);
  // the Total row over the rows shown and the sum of the rows picked (voided rows count in neither)
  const qtyBefore = (dated ? 1 : 0) + 6;
  const foot = (which: "total" | "picked") => {
    const rs = counts(which === "total" ? rows : pick.picked);
    const pcs = extra ? null : sumOf(rs, (r) => (counted ? counted[r.id] : r.partsNo ? recordedPieces(r) : null));
    return (
      <>
        <td colSpan={qtyBefore}>{which === "total" ? "Total" : "Picked"} · {rowsWord(rs.length)}</td>
        <td className="tabnum">{formatQty(sumOf(rs, (r) => r.qty))}{pcs ? <small className="block text-brand-ink">{formatQty(pcs)} pcs</small> : null}</td>
        <td />
      </>
    );
  };
  return (
    <>
      <TableFrame card density="own" sheet={sheet}>
        <table className="table-cards erp-table grid-lines w-full border-collapse log-table">
          {extra && <caption className="sr-only">Extra work: lines on no plan, kept with their paper, counted in no plan figure</caption>}
          <thead>
            {extra
              ? <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="shift" name="Shift" /><ColTh col="line" name="Line" /><ColTh col="stage" name="Stage" /><ColTh col="machine" name="Machine" /><ColTh col="part" name="Item" /><ColTh col="kind" name="Kind" /><ColTh col="qty" name="Qty" /><ColTh col="mo" name="For MO" /></tr>
              : <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="shift" name="Shift" /><ColTh col="stage" name="Stage" /><ColTh col="machine" name="Machine" /><ColTh col="fg" name="FG · BOM" /><ColTh col="part" name="Part" /><ColTh col="partsNo" name="Parts #" title="The Parts # the paper wrote, each with its name on the parts map" /><ColTh col="qty" name="Qty" title="Original paper quantity per part" /><ColTh col="placed" name="Placed on" /></tr>}
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={dated ? 9 : 8}><TableEmpty {...empty} /></EmptyRow>}
            {rows.map((e) => {
              const rp = pick.rowProps(e), look = !!e.review?.length;
              const cls = [rp.className, e.voided && "log-voided", e.changed && !e.voided && "log-edited", look && "row-review", shownRec !== null && e.recording === shownRec && "paper-shown"].filter(Boolean).join(" ") || undefined;
              const title = [look && `Needs a look: ${e.review!.join(" · ")}`, e.changed && !e.voided && "Fixed in the app: its History shows before and after", e.by && `Recorded by ${e.by} ${timeOf(e.at)}${e.source ? ` from ${e.source}` : ""}`].filter(Boolean).join("\n") || undefined;
              return extra ? (
                <tr key={e.id} {...rp} className={cls} title={title}>
                  {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                  <td>{e.shift || "—"}</td>
                  <td>{e.line}</td>
                  <td>{e.stage}</td>
                  <td>{e.machine || "—"}</td>
                  <td className="log-wrap">{e.part}{e.voided && <VoidNote v={e.voided} />}</td>
                  <td>{e.extra}</td>
                  <td className="tabnum font-bold">{formatQty(e.qty)}</td>
                  <td className="log-code">{e.mo ? <a href={traceHref({ mo: e.mo, line: e.line })}>{e.mo}</a> : "—"}</td>
                </tr>
              ) : (
                <tr key={e.id} {...rp} className={cls} title={title}>
                  {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                  <td>{e.shift || "—"}</td>
                  {inline(e, "stage", undefined, e.stage)}
                  {inline(e, "machine", undefined, e.machine || "—")}
                  <td className="log-code">{e.fg ? <a href={traceHref({ bom: e.bom || e.fg, line: e.line })} title="Open its BoM on Trace">{e.fg}</a> : <span>—</span>}{e.bom && e.bom !== e.fg && <small><a href={traceHref({ bom: e.bom, line: e.line })} title="Open its BoM on Trace">{e.bom}</a></small>}</td>
                  {inline(e, "part", "log-wrap", e.part || "—")}
                  <td className="log-wrap" title={e.partsName && e.partsName !== e.partsNo ? `Parts # ${e.partsNo}` : undefined}>{e.partsName || e.partsNo || "—"}</td>
                  {inline(e, "qty", "tabnum font-bold", <>{formatQty(e.qty)}{(counted || e.partsNo) && <small className="block text-brand-ink">{formatQty(counted ? counted[e.id] : recordedPieces(e))} pcs</small>}</>)}
                  <td className="log-code log-wrap">
                    {!e.placed ? <span className="text-muted">{e.voided ? "not counted" : "—"}</span>
                      : e.placedMo ? <a href={traceHref({ mo: e.placedMo, line: e.line })} className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? "The MO the engine counted it on" : "The engine flagged this row"}>{e.placed}</a>
                        : <span className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? undefined : "The engine flagged this row"}>{e.placed}</span>}
                    {e.voided && <VoidNote v={e.voided} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <PickFoot shown={rows.length} picked={pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
    </>
  );
}

const fixOf = (e: LogEntry): LogFix => ({ day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, qty: e.qty, mo: e.mo, bom: e.bom });
const SHIFT_PICKS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
/** The lists before they come (or when they cannot be read): the row's own values only. */
const NO_PICKS: FixPicks = { stages: [], machines: [], orders: [], lineParts: { TR: [], LV: [], MB: [] }, bomParts: {} };
const FIELD_NAME: Record<FixField, string> = { stage: "Stage", machine: "Machine", fg: "FG", part: "Part", mo: "MO", bom: "BOM" };

/** A change's review as the server answered it. */
type LogReviewed = Extract<Awaited<ReturnType<typeof reviewLog>>, { ok: true }>["data"];

/** Fix / void / put back: the form (a fix's fields, a void's reason), then the review (the MOs whose figures move), then
 *  Confirm. Nothing is written before Confirm; a review taken before someone else recorded is asked again. */
function ChangeModal({ change, onClose, onDone }: { change: Change; onClose: () => void; onDone: (c: Change) => void }) {
  const [fix, setFix] = useState<LogFix | null>(change.kind === "fix" ? change.preset ?? fixOf(change.row) : null);
  // several rows fixed together (#931): a field typed or picked here goes on every row, a field left empty keeps each row's own
  const [bulk, setBulk] = useState<Partial<LogFix>>({});
  const [reason, setReason] = useState(change.kind === "void" ? change.reason ?? "" : "");
  const [review, setReview] = useState<LogReviewed | null>(null);
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // a fix or a reason typed and not saved: the popup's ways out ask first (#265)
  const typed = (change.kind === "fix" && JSON.stringify(fix) !== JSON.stringify(fixOf(change.row))) || (change.kind === "fixes" && Object.keys(bulk).length > 0) || reason.trim() !== "";
  const { guard, dialog: leaveDialog } = useLeaveGuard(typed && (change.kind === "fix" || change.kind === "fixes" ? "The fix typed here" : "The reason typed here"));
  const [picks, setPicks] = useState<FixPicks | null>(null);
  const formId = useId();
  // the lists a fix picks from, fetched when the fix opens (#904): the row's BoM's parts first, its line's orders first
  const form = change.kind === "fix" || (change.kind === "fixes" && !change.fixes);
  useEffect(() => { if (form) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [form]);
  // what the form shows: the row fixed, or for several rows the first row under the fields typed
  const shownFix = change.kind === "fix" ? fix : change.kind === "fixes" && !change.fixes ? { ...fixOf(change.rows[0]), ...bulk } : null;
  const line = change.kind === "fix" ? change.row.line : change.kind === "fixes" ? change.rows[0].line : null;
  const options = shownFix && line ? fixOptions(picks ?? NO_PICKS, shownFix, line) : null;
  const fixes = change.kind !== "fixes" ? null : change.fixes ?? change.rows.map((r) => ({ id: r.id, fix: { ...fixOf(r), ...bulk } }));
  const input: LogChange | null = change.kind === "fix" ? (fix && { kind: "fix", id: change.row.id, fix, anyway: [...anyway] })
    : change.kind === "fixes" ? { kind: "fixes", fixes: fixes!, anyway: [...anyway] }
      : change.kind === "void" ? { kind: "void", ids: change.ids, reason } : { kind: "restore", ids: change.ids, anyway: [...anyway] };
  // a flagged row (already recorded, a possible re-read, its paper recorded again) needs its own tick (REC-3)
  const undecided = review?.flags.filter((f) => !anyway.has(f.id)).length ?? 0;
  const tick = (id: number, on: boolean) => setAnyway((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const title = change.kind === "fix" ? "Fix a production row" : change.kind === "fixes" ? (change.fixes ? `Undo the fix of ${rowsWord(change.rows.length)}` : `Fix ${rowsWord(change.rows.length)} together`)
    : change.kind === "void" ? `Void ${change.what}` : `Put back ${change.what}`;
  // an empty quantity is no quantity (never 0): the server says so, as for a row of Record papers (REC-4)
  const valueOf = (k: keyof LogFix, v: string) => (k === "qty" ? (v === "" ? null : Number(v)) : v);
  const set = (k: keyof LogFix, v: string) => {
    setReview(null);
    if (change.kind === "fixes") setBulk((b) => { const n = { ...b }; if (v === "") delete n[k]; else Object.assign(n, { [k]: valueOf(k, v) }); return n; });
    else setFix((f) => (f ? { ...f, [k]: valueOf(k, v) } : f));
  };
  // an MO picked brings its FG and BOM (an order has one): the review shows what moves before Confirm
  const pickMo = (mo: string) => {
    set("mo", mo);
    const fill = moFill(picks, mo);
    if (change.kind === "fixes") setBulk((b) => ({ ...b, ...fill })); else setFix((f) => (f ? { ...f, ...fill } : f));
  };
  const kept = (field: keyof LogFix) => change.kind === "fixes" && !(field in bulk);
  const pick = (field: FixField) => shownFix && options && (
    <HoverSelect hover={false} label={FIELD_NAME[field]} value={kept(field) ? "" : shownFix[field]} options={options[field]} onChange={(v) => (field === "mo" ? pickMo(v) : set(field, v))}
      display={kept(field) ? "Each row's own" : shownFix[field] || (field === "mo" ? "The engine picks" : picks ? "—" : "Loading…")} />
  );
  const submit = (e: FormEvent) => { e.preventDefault(); if (!review) doReview(); else if (!undecided) doSave(); };

  const doReview = () => start(async () => {
    setError("");
    if (!input) return;
    const r = await reviewLog({ change: input }).catch(() => ({ ok: false as const, error: "The review could not be made: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  // a cell changed in place, an undo: what to save is known, so the review comes at once (a second Enter saves)
  const ready = (change.kind === "fix" && !!change.preset) || (change.kind === "fixes" && !!change.fixes) || (change.kind === "void" && !!change.reason) || change.kind === "restore";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the popup opens
  useEffect(() => { if (ready) doReview(); }, []);
  const doSave = () => review && input && start(async () => {
    setError("");
    const r = await saveLog({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) { onClose(); onDone(change); return; }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });

  return (
    <Modal title={title} icon={change.kind === "void" ? Ban : change.kind === "restore" ? Undo2 : Pencil} tone={change.kind === "void" ? "danger" : "brand"} busy={pending} onClose={() => guard(onClose)} width="max-w-2xl">
      {leaveDialog}
      <form id={formId} onSubmit={submit}>
      {shownFix && (
        <ModalSection title={change.kind === "fixes" ? `The ${rowsWord(change.rows.length)}` : "The row"} hint={change.kind === "fixes" ? "A field set here goes on every row; a field left as it is keeps each row's own." : undefined}>
          <div className="fix-grid">
            <label>Day<DateInput compact required={!kept("day")} value={kept("day") ? "" : shownFix.day} onChange={(e) => set("day", e.target.value)} /></label>
            <label>Shift<HoverSelect hover={false} label="Shift" value={kept("shift") ? "" : shownFix.shift} options={SHIFT_PICKS} onChange={(v) => set("shift", v)} display={kept("shift") ? "Each row's own" : undefined} /></label>
            <label>Stage{pick("stage")}</label>
            <label>Machine{pick("machine")}</label>
            <label>FG{pick("fg")}</label>
            <label>Part{pick("part")}</label>
            <label>Qty<input className="ctl tabnum" type="number" inputMode="numeric" min={1} step={1} required={!kept("qty")} value={kept("qty") ? "" : shownFix.qty ?? ""} placeholder={kept("qty") ? "Each row's own" : undefined} onChange={(e) => set("qty", e.target.value)} /></label>
            <label>MO{pick("mo")}</label>
            <label>BOM{pick("bom")}</label>
          </div>
        </ModalSection>
      )}
      {change.kind !== "restore" && (
        <label className="fix-reason">{change.kind === "void" ? "Why is it voided?" : "Why (optional)"}
          <input className="ctl w-full" type="text" value={reason} onChange={(e) => { setReason(e.target.value); if (change.kind === "void") setReview(null); }} placeholder={change.kind === "void" ? "A paper read twice, a wrong day…" : "What was wrong"} maxLength={300} />
        </label>
      )}
      </form>
      {review && review.flags.length > 0 && (
        <ModalSection title={change.kind === "fix" || change.kind === "fixes" ? "Already recorded" : "Recorded again since"} hint={change.kind === "fix" || change.kind === "fixes" ? "The fixed row meets another row still counted. Tick it only if it should count twice." : "Each of these meets a row recorded while it was voided. Tick a row only if it should count twice."}>
          <ul className="grid gap-2 text-sm">
            {review.flags.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-center gap-2">
                <b>{f.what}</b>
                <span className="font-semibold text-warn-fg">{f.why.join(" · ")}</span>
                <Checkbox warn label={change.kind === "fix" || change.kind === "fixes" ? "Save anyway" : "Put back anyway"} checked={anyway.has(f.id)} onChange={(e) => tick(f.id, e.target.checked)} />
              </li>
            ))}
          </ul>
        </ModalSection>
      )}
      {review && (
        <ModalSection title="What it changes" hint="The engine run with and without it, every MO whose figures move.">
          <MovedMos moved={review.moved} />
        </ModalSection>
      )}
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions start={review ? <span className="text-sm text-muted">{review.rows} row{review.rows === 1 ? "" : "s"}</span> : null}>
        <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
        {review
          ? <Button type="submit" form={formId} variant={change.kind === "void" ? "danger-solid" : "primary"} busy={pending} busyLabel="Saving…" disabled={undecided > 0} title={undecided ? "Tick each flagged row, or Cancel" : undefined}>Confirm</Button>
          : <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Checking…" disabled={change.kind === "void" && !reason.trim()}>Review</Button>}
      </ModalActions>
    </Modal>
  );
}
