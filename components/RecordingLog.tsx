"use client";

import { filterMatch } from "@/lib/domain/filterAddress";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCheck, Copy, FileImage, History, Pencil, Undo2, SkipForward } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HistoryModal } from "@/components/HistoryModal";
import { PaperPanel, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
import { Button } from "@/components/primitives";
import { LogTabs, type LogTabCounts } from "@/components/LogTabs";
import { HoverSelect } from "@/components/HoverSelect";
import { CellEditor, ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import type { MenuEntry } from "@/components/ContextMenu";
import { PickFoot, useRowPick } from "@/components/RowPick";
import dynamic from "next/dynamic";
import { FIELD_NAME, fixOf, moFill, NO_PICKS, rowsWord, type Change } from "@/components/logChange";
import { typedFrom, typedOfPaste, type TypedRow } from "@/lib/tracking/logTyping";
import type { SheetCols } from "@/lib/domain/sheet";
import { LinePicker } from "@/components/LinePicker";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { PERIOD_PRESETS, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useHrefWith } from "@/components/useSetParam";
import { formatDate, formatDateTime, formatQty } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { stepPaper, sumOf } from "@/lib/domain/rowPick";
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import { countedOf, nextToReview, type Reviewed } from "@/lib/tracking/logReview";
import type { MissingPaper } from "@/lib/tracking/papersNudge";
import { fixOptions, recordedPieces, type AttEntry, type FixPicks, type LogEntry, type LogFix, type PaperStop } from "@/lib/tracking/recordingLog";
import type { RecordedFile } from "@/lib/server/tracking";
import { fixVocab, markReviewed } from "@/app/log/actions";
import { lineParam, type ProductLine } from "@/lib/domain/lines";

// The Log (H4, Beda 10-12 04:16-04:52): everything recorded on a day — the production rows and the extra work — with
// the paper each came from; fix / void, never delete, each reviewed first (the MOs whose figures move) and kept in
// Change history. The attendance is Log › Attendance (the Shifts page): no second list or summary of it here (Beda
// 15-12, #836); Machine output left the Log 16-12 (#910).
// Worked as in Excel (Beda 16-12, #931): a click on a row opens its paper beside the rows (zoomed onto the row when the
// reader said where it was written) and lights the paper's rows; a double click edits the row, or the cell clicked in
// place (qty, stage, machine, part, MO); a right click opens the menu over the rows picked (Ctrl / Shift + click picks
// several: edit or void them together); the keys ↑ ↓ ← → E Delete, Ctrl + Z undoes the last change, N the next paper
// not reviewed, R marks the paper reviewed. The rows that need a look are tinted (lib/tracking/logReview.ts).
// One Log (#1003, Beda 16-12): the tabs Production | Attendance | Stops over the paper's records (components/LogTabs.tsx);
// the extra work is among the production rows, marked; each row says whether it counts and opens its paper.

/** The shift as a switch (#842): both, or one of them. */
const SHIFT_OPTIONS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const timeOf = (iso: string | null) => (iso ? formatDateTime(iso) : "");

/** A production row in words, as a confirm names it. */
const whatOf = (e: LogEntry) => `${formatQty(e.qty)} × ${e.part || "units"} at ${e.stage}`;

/** What undoes a change just saved (Ctrl + Z): a fix fixed back, a void put back, a put-back voided again. */
function undoOf(c: Change): Change | null {
  if (c.kind === "fix") return { kind: "fixes", rows: [c.row], fixes: [{ id: c.row.id, fix: fixOf(c.row) }], undo: true };
  if (c.kind === "fixes") return { kind: "fixes", rows: c.rows, fixes: c.rows.map((r) => ({ id: r.id, fix: fixOf(r) })), undo: true };
  if (c.kind === "void") return { kind: "restore", ids: c.ids, what: c.what, undo: true };
  return { kind: "void", ids: c.ids, what: c.what, reason: "Undo of a put-back", undo: true };
}

export function RecordingLog({ from, to, today, days, entries, att, extra, stops = [], files, texts, counted, canFix, canRecord = false, reviewed: reviewedIn, hrs, tabs, missing }: {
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
  /** the machine stops read from the papers (#969), shown with their paper */
  stops?: PaperStop[];
  files: Record<number, RecordedFile[]>;
  /** the words each recording's rows were read from, when kept (#673) */
  texts: Record<number, string>;
  /** The selected dashboard stage's pieces by log row ID. */
  counted?: Record<number, number>;
  canFix: boolean;
  /** may type rows on the Log (#941: the right that records papers) */
  canRecord?: boolean;
  /** each paper's review mark (#931) */
  reviewed: Record<number, Reviewed>;
  /** the shift and overtime hours (Factory settings): the open paper's attendance man-hours */
  hrs: { short: number; overtime: number };
  /** the Log's tabs' counts (#1003) */
  tabs: LogTabCounts;
  /** the papers the day still misses (one day shown) */
  missing: MissingPaper[];
}) {
  const router = useRouter();
  const { ready } = useAddressFilter();
  const hrefWith = useHrefWith();
  const [output, setOutput] = useSavedFilter("log.output");
  const pieceRows = output ? counted : undefined;
  // the filters are in the address (lib/domain/filterAddress.ts): a link opens the Log on a stage, Back undoes a pick
  const [lineRaw, setLine] = useSavedFilter("log.line");
  const line = lineParam(lineRaw) ?? "";
  const [shift, setShift] = useSavedFilter("log.shift");
  const [stage, setStage] = useSavedFilter("log.stage");
  const [onlyChanged, setOnlyChanged] = useSavedToggle("log.changed");
  const [onlyVoided, setOnlyVoided] = useSavedToggle("log.voided");
  const [onlyReview, setOnlyReview] = useSavedToggle("log.review");
  const [onlyUnreviewed, setOnlyUnreviewed] = useSavedToggle("log.unreviewed");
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
  const stages = useMemo(() => [...new Set([...entries, ...extra].filter((e) => !line || e.line === line).map((e) => e.stage).filter(Boolean))].sort(), [extra, entries, line]);
  const needle = q.trim().toLowerCase();
  const hit = (...xs: string[]) => !needle || xs.some((x) => x.toLowerCase().includes(needle));
  const needsLook = (e: LogEntry) => (e.review?.length ?? 0) > 0;
  // the production rows and the extra work in one table (#1003), newest day first, each day's extra work after its rows
  const allRows = useMemo(() => [...entries, ...extra].sort((a, b) => b.day.localeCompare(a.day)), [entries, extra]);
  const unreviewed = (e: LogEntry) => e.recording !== null && !reviewed[e.recording];
  // one search over every column the row shows (#1003)
  const words = (e: LogEntry) => [e.day, e.shift, e.stage, e.machine, e.fg, e.bom, e.part, e.partsNo, e.partsName ?? "", String(e.qty ?? ""), e.mo, e.placed, e.extra ?? "", countedOf(e).word, e.source, e.note, e.by ?? "", ...(e.review ?? [])];
  const rows = allRows.filter((e) => (!pieceRows || pieceRows[e.id] !== undefined) && (!line || e.line === line) && (!shift || e.shift.toLowerCase() === shift.toLowerCase()) && filterMatch(stage, e.stage)
    && (!onlyChanged || e.changed) && (!onlyVoided || e.voided) && (!onlyReview || needsLook(e)) && (!onlyUnreviewed || unreviewed(e)) && hit(...words(e)));
  const hasActive = !!(line || shift || stage || pieceRows || onlyChanged || onlyVoided || onlyReview || onlyUnreviewed || q);
  const reset = () => { setOutput(""); setLine(""); setShift(""); setStage(""); setOnlyChanged(false); setOnlyVoided(false); setOnlyReview(false); setOnlyUnreviewed(false); setQ(""); };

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
  // rows typed on the Log (#941): on one day, the production tab; a paste of Excel rows anywhere outside a field adds them
  const [typed, setTyped] = useState<TypedRow[]>([]);
  const canType = canRecord && !isPeriod;
  // typed rows are of the day shown: another day starts with none
  const [typedDay, setTypedDay] = useState(from);
  if (typedDay !== from) { setTypedDay(from); setTyped([]); }
  useEffect(() => {
    if (!canType) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target instanceof Element ? e.target : null, text = e.clipboardData?.getData("text/plain") ?? "";
      if (el?.closest("input, textarea, [contenteditable]") || !text.includes("\t") || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setTyped((t) => [...t, ...typedOfPaste(text, from, Math.max(0, ...t.map((r) => r.key)) + 1)]);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [canType, from]);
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
  // "the day is reviewed" (#1003): every paper of the day's rows marked reviewed at once; a change on it then asks why
  const dayPapers = [...new Set(allRows.map((e) => e.recording).filter((x): x is number => x !== null))];
  const dayLeft = dayPapers.filter((id) => !reviewed[id]);
  const reviewDay = () => { for (const id of dayLeft) mark(id, true); };
  // a change on a row of a reviewed paper needs its reason (kept in Change history)
  const byId = useMemo(() => new Map(allRows.map((e) => [e.id, e])), [allRows]);
  const changeIds = (c: Change) => (c.kind === "fix" ? [c.row.id] : c.kind === "fixes" ? c.rows.map((r) => r.id) : c.ids);
  const lockedBy = change ? changeIds(change).map((id) => byId.get(id)?.recording ?? null).find((r) => r !== null && reviewed[r]) : undefined;
  const locked = lockedBy !== undefined && lockedBy !== null ? reviewed[lockedBy] : undefined;

  return (
    <>
      <FilterBar head={head} count={rows.length} total={allRows.length} onReset={reset} hasActive={hasActive}
        actions={canFix && !isPeriod && dayPapers.length > 0 ? <Button size="sm" variant={dayLeft.length ? "secondary" : "primary"} icon={CheckCheck} disabled={!dayLeft.length} onClick={reviewDay}
          title={dayLeft.length ? `Mark the ${dayLeft.length} paper${dayLeft.length === 1 ? "" : "s"} of the day not reviewed yet reviewed: a change on them then asks why` : "Every paper of the day is reviewed"}>{dayLeft.length ? "Day reviewed" : "Day is reviewed"}</Button> : undefined}>
        <LinePicker mode="filter" label="Line" value={line} word={false} onChange={(l) => { setLine(l); if (l) setStage(""); }} />
        <SearchBox value={q} onChange={setQ} placeholder="Search every column…" settle />
        <FilterSelect label="Shift" value={shift} onChange={setShift} allLabel="Day + Night" options={SHIFT_OPTIONS} />
        <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={stages.map((s) => ({ value: s, label: s }))} />
        {/* the rows of one state (Beda 16-12: the Log is rows only, no strip above them, #977) */}
        <FilterSelect label="Show" value={onlyReview ? "review" : onlyUnreviewed ? "unreviewed" : onlyChanged ? "fixed" : onlyVoided ? "voided" : ""} allLabel="All rows"
          onChange={(v) => { setOnlyReview(v === "review"); setOnlyUnreviewed(v === "unreviewed"); setOnlyChanged(v === "fixed"); setOnlyVoided(v === "voided"); }}
          options={[
            { value: "review", label: `Needs a look (${allRows.filter(needsLook).length})` },
            { value: "unreviewed", label: `Paper not reviewed (${allRows.filter(unreviewed).length})` },
            { value: "fixed", label: `Fixed (${allRows.filter((e) => e.changed && !e.voided).length})` },
            { value: "voided", label: `Voided (${allRows.filter((e) => e.voided).length})` },
          ]} />
      </FilterBar>
      {/* one row of tabs over the paper's records (#1003): Production | Attendance | Stops */}
      <LogTabs here="prod" day={to} counts={tabs} missing={missing} />

      <PaperPanel papers={papers} className="space-y-3" actions={(id) => <ReviewButtons id={id} reviewed={reviewed[id]} canFix={canFix} onMark={mark} order={paperOrder} all={reviewed} />}>
        {pieceRows && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-brand-light text-brand-ink rounded-card px-3 py-2 text-body">
            <b>{output} · {formatQty(rows.reduce((sum, e) => sum + (pieceRows[e.id] ?? 0), 0))} pieces</b>
            <span>Dashboard contributions for the visible rows. Qty shows the original paper.</span>
            <Button className="ms-auto" size="sm" variant="ghost" onClick={() => setOutput("")}>Clear output filter</Button>
          </div>
        )}
        <LogTable counted={pieceRows} rows={rows} dated={isPeriod} canFix={canFix} paperOrder={paperOrder} reviewed={reviewed} onMark={mark}
          typing={canType ? { day: from, rows: typed, set: setTyped, line, onSaved: () => { setTyped([]); router.refresh(); } } : undefined}
          also={{ att, stops, hrs }}
          onHistory={setHistoryOf} onChange={setChange} onUndo={lastDone ? () => { const u = undoOf(lastDone); if (u) setChange(u); } : undefined}
          empty={allRows.length === 0 ? { title: isPeriod ? "Nothing recorded in this period" : "Nothing recorded on this day" } : NO_MATCH} />
      </PaperPanel>

      {historyOf && <HistoryModal title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
      {change && <ChangeModal change={change} reviewed={locked} onClose={() => setChange(null)} onDone={onDone} />}
    </>
  );
}

/** One recording (one Confirm) of the rows shown: who recorded it, when, its rows and its kept files. */
type Recording = { id: number; by: string | null; at: string | null; rows: number; files: RecordedFile[] };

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
  day: (e) => e.day, shift: (e) => e.shift, stage: (e) => e.stage, machine: (e) => e.machine, fg: (e) => (e.extra !== undefined ? `Extra · ${e.extra}` : e.fg), part: (e) => e.part,
  partsNo: (e) => e.partsNo, qty: (e) => e.qty, placed: (e) => e.placed || e.placedMo, counted: (e) => countedOf(e).word, paper: (e) => (e.recording !== null ? "Paper" : "None"),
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

/** A focus on CellEditor's input takes it at once; it starts focused. */
function useFixPicks(canFix: boolean) {
  const [picks, setPicks] = useState<FixPicks | null>(null);
  useEffect(() => { if (canFix) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [canFix]);
  return picks;
}

/** The Log's rows (production or extra work), worked with the mouse and the keys as in Excel (#931). */
const ChangeModal = dynamic(() => import("@/components/LogChangeModal").then((m) => m.ChangeModal), { ssr: false });
// typing rows (#941) loads with its first use: the Log's own bundle stays within its budget (ADR 0117)
const TypedRows = dynamic(() => import("@/components/LogTyping").then((m) => m.TypedRows), { ssr: false });
const PaperAlso = dynamic(() => import("@/components/PaperAlso").then((m) => m.PaperAlso), { ssr: false });
const TypedModal = dynamic(() => import("@/components/LogTyping").then((m) => m.TypedModal), { ssr: false });

/** The rows typed on the Log (#941), held by the page, drawn and saved by the table (beside the paper open). */
interface Typing { day: string; rows: TypedRow[]; set: (rows: TypedRow[]) => void; line: ProductLine | ""; onSaved: () => void }

function LogTable({ rows: all, dated, canFix, empty, counted, paperOrder, reviewed, onMark, onHistory, onChange, onUndo, typing, also }: {
  rows: LogEntry[]; /** a period: each row says its day (#455) */ dated: boolean; canFix: boolean; empty: { title: string; filtered?: boolean };
  counted?: Record<number, number>; paperOrder: number[]; reviewed: Record<number, Reviewed | undefined>; onMark: (id: number, on: boolean) => void;
  onHistory: (h: { id: number; title: string }) => void; onChange: (c: Change) => void; onUndo?: () => void; typing?: Typing;
  /** the open paper's attendance and stops, shown above the rows (#952) */ also?: { att: AttEntry[]; stops: PaperStop[]; hrs: { short: number; overtime: number } };
}) {
  const [saving, setSaving] = useState(false);
  const duplicate = (rs: LogEntry[]) => {
    if (!typing) return;
    const k = Math.max(0, ...typing.rows.map((r) => r.key)) + 1;
    typing.set([...typing.rows, ...rs.map((e, i) => typedFrom(e, k + i, typing.day))]);
  };
  const isExtra = (e: LogEntry) => e.extra !== undefined;
  const { shown: shownRec, open, close } = usePaperPanel();
  const sheet = useSheet(all, PROD_COLS, "log.production");
  const rows = sheet.rows;
  const picks = useFixPicks(canFix || !!typing);
  const openPaper = (e: LogEntry) => { if (e.recording !== null) open(e.recording, 0, e.place ?? null); else close(); };
  const edit = (e: LogEntry) => { if (canFix && !isExtra(e) && !e.voided) onChange({ kind: "fix", row: e }); };
  const voidRows = (rs: LogEntry[]) => {
    const live = rs.filter((r) => !r.voided);
    if (canFix && live.length) onChange({ kind: "void", ids: live.map((r) => r.id), what: live.length === 1 ? whatOf(live[0]) : rowsWord(live.length) });
  };
  const restore = (rs: LogEntry[]) => { const back = rs.filter((r) => r.voided); if (canFix && back.length) onChange({ kind: "restore", ids: back.map((r) => r.id), what: back.length === 1 ? whatOf(back[0]) : rowsWord(back.length) }); };
  const titleOf = (e: LogEntry) => `${e.day} ${e.shift} · ${e.stage} · ${isExtra(e) ? `${e.part} · Extra work` : e.fg}`;
  const paperRows = useMemo(() => (shownRec === null ? [] : rows.filter((r) => r.recording === shownRec).map((r) => r.id)), [rows, shownRec]);
  const pick = useRowPick(rows, {
    follow: { key: shownRec, ids: paperRows },
    onOpen: openPaper,
    onEdit: edit,
    onVoid: voidRows,
    onUndo,
    onDuplicate: typing ? duplicate : undefined,
    onPaper: (dir) => { const id = stepPaper(rows.map((r) => r.recording).filter((x): x is number => x !== null), shownRec, dir); if (id !== null) open(id, 0); },
    keys: {
      n: () => { const next = nextToReview(paperOrder.map((id) => ({ id })), reviewed, shownRec); if (next) open(next.id, 0); },
      r: () => { if (canFix && shownRec !== null) onMark(shownRec, !reviewed[shownRec]); },
    },
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null, live = rs.filter((r) => !r.voided), back = rs.filter((r) => r.voided), fixable = live.filter((r) => !isExtra(r));
      const papers = [...new Set(rs.map((r) => r.recording).filter((x): x is number => x !== null))];
      const entries: MenuEntry[] = [{ heading: one ? whatOf(one) : `${rowsWord(rs.length)} picked` }];
      if (one?.recording !== null && one) entries.push({ key: "paper", label: "Show its paper", icon: FileImage, onSelect: () => openPaper(one) });
      if (canFix && fixable.length) entries.push(fixable.length === 1
        ? { key: "edit", label: "Edit…", icon: Pencil, hint: "Or double-click the row (E)", onSelect: () => edit(fixable[0]) }
        : { key: "edit", label: `Edit ${rowsWord(fixable.length)} together…`, icon: Pencil, onSelect: () => onChange({ kind: "fixes", rows: fixable }) });
      if (canFix && papers.length === 1) entries.push(reviewed[papers[0]]
        ? { key: "unreview", label: "Take its paper's review mark off", icon: CheckCheck, onSelect: () => onMark(papers[0], false) }
        : { key: "review", label: "Mark its paper reviewed", icon: CheckCheck, hint: "R with the paper open", onSelect: () => onMark(papers[0], true) });
      if (typing) entries.push({ key: "dup", label: rs.length === 1 ? "Duplicate as a new row" : `Duplicate as ${rowsWord(rs.length)}`, icon: Copy, hint: "Ctrl + D: every field but the Qty", onSelect: () => duplicate(rs) });
      if (one) entries.push({ key: "history", label: "History", icon: History, onSelect: () => onHistory({ id: one.id, title: titleOf(one) }) });
      if (canFix && (live.length || back.length)) entries.push({ sep: true });
      if (canFix && live.length) entries.push({ key: "void", label: live.length === 1 ? "Void…" : `Void ${rowsWord(live.length)}…`, icon: Ban, danger: true, hint: "Kept, struck through, left out of the figures (Delete)", onSelect: () => voidRows(live) });
      if (canFix && back.length) entries.push({ key: "restore", label: back.length === 1 ? "Put back" : `Put back ${rowsWord(back.length)}`, icon: Undo2, onSelect: () => restore(back) });
      return entries;
    },
  });
  const inline = (e: LogEntry, field: InlineField, className: string | undefined, children: ReactNode) =>
    <InlineCell row={e} field={field} canEdit={canFix && !isExtra(e) && !e.voided} picks={picks} onFix={(row, fix) => onChange({ kind: "fix", row, preset: fix })} className={className}>{children}</InlineCell>;
  const counts = (rs: LogEntry[]) => rs.filter((r) => !r.voided);
  // the Total row over the rows shown and the sum of the rows picked (voided rows count in neither)
  const qtyBefore = (dated ? 1 : 0) + 6;
  const foot = (which: "total" | "picked") => {
    const rs = counts(which === "total" ? rows : pick.picked);
    const pcs = sumOf(rs.filter((r) => !isExtra(r)), (r) => (counted ? counted[r.id] : r.partsNo ? recordedPieces(r) : null));
    return (
      <>
        <td colSpan={qtyBefore}>{which === "total" ? "Total" : "Picked"} · {rowsWord(rs.length)}</td>
        <td className="tabnum">{formatQty(sumOf(rs, (r) => r.qty))}{pcs ? <small className="block text-brand-ink">{formatQty(pcs)} pcs</small> : null}</td>
        <td colSpan={3} />
      </>
    );
  };
  return (
    <>
      {also && shownRec !== null && <PaperAlso recording={shownRec} att={also.att} stops={also.stops} hrs={also.hrs} canFix={canFix} />}
      <TableFrame card density="own" sheet={sheet}>
        <table className="table-cards erp-table grid-lines w-full border-collapse log-table">
          <thead>
            <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="shift" name="Shift" /><ColTh col="stage" name="Stage" /><ColTh col="machine" name="Machine" /><ColTh col="fg" name="FG · BOM" title="The FG and BoM; extra work (on no plan) says so here" /><ColTh col="part" name="Part" /><ColTh col="partsNo" name="Parts #" title="The Parts # the paper wrote, each with its name on the parts map" /><ColTh col="qty" name="Qty" title="Original paper quantity per part" /><ColTh col="placed" name="Placed on" /><ColTh col="counted" name="Counted?" title="Whether the row counts in the figures: hover a row's word for why" /><ColTh col="paper" name="Paper" title="The paper the row was read from: a click opens it" /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={dated ? 12 : 11}><TableEmpty {...empty} /></EmptyRow>}
            {rows.map((e) => {
              const rp = pick.rowProps(e), look = !!e.review?.length;
              const cls = [rp.className, e.voided && "log-voided", e.changed && !e.voided && "log-edited", look && "row-review", shownRec !== null && e.recording === shownRec && "paper-shown"].filter(Boolean).join(" ") || undefined;
              const title = [look && `Needs a look: ${e.review!.join(" · ")}`, e.changed && !e.voided && "Fixed in the app: its History shows before and after", e.by && `Recorded by ${e.by} ${timeOf(e.at)}${e.source ? ` from ${e.source}` : ""}`].filter(Boolean).join("\n") || undefined;
              const extra = isExtra(e), counts = countedOf(e);
              return (
                <tr key={e.id} {...rp} className={cls} title={title}>
                  {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                  <td>{e.shift || "—"}</td>
                  {inline(e, "stage", undefined, e.stage)}
                  {inline(e, "machine", undefined, e.machine || "—")}
                  {extra
                    ? <td><span className="badge badge-info" title="Extra work: a line on no plan, kept with its paper, in no figure">Extra · {e.extra}</span></td>
                    : <td className="log-code">{e.fg ? <a href={traceHref({ bom: e.bom || e.fg, line: e.line })} title="Open its BoM on Trace">{e.fg}</a> : <span>—</span>}{e.bom && e.bom !== e.fg && <small><a href={traceHref({ bom: e.bom, line: e.line })} title="Open its BoM on Trace">{e.bom}</a></small>}</td>}
                  {inline(e, "part", "log-wrap", e.part || "—")}
                  <td className="log-wrap" title={e.partsName && e.partsName !== e.partsNo ? `Parts # ${e.partsNo}` : undefined}>{e.partsName || e.partsNo || "—"}</td>
                  {inline(e, "qty", "tabnum font-bold", <>{formatQty(e.qty)}{!extra && (counted || e.partsNo) && <small className="block text-brand-ink">{formatQty(counted ? counted[e.id] : recordedPieces(e))} pcs</small>}</>)}
                  <td className="log-code log-wrap">
                    {extra ? (e.mo ? <a href={traceHref({ mo: e.mo, line: e.line })} title="The MO the paper named for it">{e.mo}</a> : <span className="text-muted">—</span>)
                      : !e.placed ? <span className="text-muted">{e.voided ? "not counted" : "—"}</span>
                      : e.placedMo ? <a href={traceHref({ mo: e.placedMo, line: e.line })} className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? "The MO the engine counted it on" : "The engine flagged this row"}>{e.placed}</a>
                        : <span className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? undefined : "The engine flagged this row"}>{e.placed}</span>}
                    {e.offWeek && <small className="block text-warn-fg" title="Its MO is not on the weekly plan in force on its day: work off the week's plan">off the week plan</small>}
                    {e.voided && <VoidNote v={e.voided} />}
                  </td>
                  <td className={`log-counted log-counted-${counts.word.replace(/ /g, "-").toLowerCase()}`} title={counts.why}>{counts.word}</td>
                  <td>{e.recording !== null
                    ? <button type="button" className="icon-btn" onClick={(ev) => { ev.stopPropagation(); openPaper(e); }} title="Open its paper" aria-label="Open its paper"><FileImage size={15} aria-hidden /></button>
                    : <span className="text-muted" title={e.origin === "sheet" ? "From the planning sheet: no paper kept" : "Typed in the app: no paper"}>—</span>}</td>
                </tr>
              );
            })}
            {typing && <TypedRows rows={typing.rows} set={typing.set} picks={picks} line={typing.line} dated={dated} day={typing.day} onReview={() => setSaving(true)} />}
          </tbody>
          <PickFoot shown={rows.length} picked={pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
      {saving && typing && <TypedModal rows={typing.rows} into={shownRec} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); typing.onSaved(); }} />}
    </>
  );
}
