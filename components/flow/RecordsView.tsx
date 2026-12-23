"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Ban, CheckCheck, Copy, FileImage, History, Pencil, Plus, SkipBack, SkipForward, Undo2 } from "lucide-react";
import { DayBar } from "@/components/flow/DayBar";
import { FlowHead } from "@/components/flow/parts";
import { PapersGrid } from "@/components/flow/PapersGrid";
import type { MenuEntry } from "@/components/ContextMenu";
import { CellEditor, ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import { FilterSelect, PhoneFold, ResetFilters, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HoverSelect } from "@/components/HoverSelect";
import { PageActions } from "@/components/PageBar";
import { LinePicker } from "@/components/LinePicker";
import { LogTabs, type LogTabCounts } from "@/components/LogTabs";
import { FIELD_NAME, fixOf, NO_PICKS, rowsWord, type Change } from "@/components/logChange";
import { PaperPanel, usePaperOnly, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
import { Button } from "@/components/primitives";
import { PickFoot, useRowPick } from "@/components/RowPick";
import { TableExport } from "@/components/TableExport";
import { fixVocab, markReviewed, quantityRight } from "@/app/records/actions";
import { componentName, componentWords } from "@/lib/domain/componentName";
import { filterMatch } from "@/lib/domain/filterAddress";
import { formatDate, formatDateTime, formatQty } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import type { PageDay } from "@/lib/domain/pageDay";
import { stepPaper, sumOf } from "@/lib/domain/rowPick";
import type { SheetCols } from "@/lib/domain/sheet";
import type { RecordedFile } from "@/lib/server/tracking";
import { countedOf, lookKindOf, missingPartOf, nextToReview, oneMapOf, reviewCounts, reviewKindOf, rightQtyMark, whyWords, type Reviewed } from "@/lib/tracking/logReview";
import { blankTyped, typedFrom, typedOfPaste, type TypedRow } from "@/lib/tracking/logTyping";
import { deptLabel, paperOfKey, type PaperGroup } from "@/lib/domain/paperCells";
import { fixOptions, recordedPieces, type AttEntry, type FixPicks, type LogEntry, type LogFix } from "@/lib/tracking/recordingLog";

// Records › Production (#1257, ADR 0130): the papers of the day by department and shift, the rows of the one picked (those
// that need a look first, the rest folded behind one button) and its photo beside them. Above them, what needs a look by
// reason; a press filters. The rows are worked as in Excel (#931, #941): a click opens the row's paper on its line, a
// double click edits a cell in place, a right click opens the menu over the rows picked, the keys ↑ ↓ ← → E Delete,
// Ctrl + Z / D, N, R; rows are typed at the foot or pasted. Never deleted: voided, each change reviewed first and kept in
// Change history. The day (or a period) and the shift are the page's own (DayBar).

const HistoryPanel = dynamic(() => import("@/components/HistoryPanel").then((m) => m.HistoryPanel), { ssr: false });
const ChangeModal = dynamic(() => import("@/components/LogChangeModal").then((m) => m.ChangeModal), { ssr: false });
// typing rows and a map's line load with their first use: the page's own bundle stays within its budget (ADR 0117)
const TypedRows = dynamic(() => import("@/components/LogTyping").then((m) => m.TypedRows), { ssr: false });
const TypedModal = dynamic(() => import("@/components/LogTyping").then((m) => m.TypedModal), { ssr: false });
const AddToMap = dynamic(() => import("@/components/flow/AddToMap").then((m) => m.AddToMap), { ssr: false });

const timeOf = (iso: string | null) => (iso ? formatDateTime(iso) : "");
/** A production row in words, as a confirm names it. */
const whatOf = (e: LogEntry) => `${formatQty(e.qty)} × ${componentName(e.part) || "units"} at ${e.stage}`;
const isExtra = (e: LogEntry) => e.extra !== undefined;
/** What a row waits for: the reasons in a few words each. */
const whyOf = (e: LogEntry) => (e.review ?? []).map((w) => componentWords(whyWords(w))).join(". ");

/** What undoes a change just saved (Ctrl + Z): a fix fixed back, a void put back, a put-back voided again. */
function undoOf(c: Change): Change | null {
  if (c.kind === "fix") return { kind: "fixes", rows: [c.row], fixes: [{ id: c.row.id, fix: fixOf(c.row) }], undo: true };
  if (c.kind === "fixes") return { kind: "fixes", rows: c.rows, fixes: c.rows.map((r) => ({ id: r.id, fix: fixOf(r) })), undo: true };
  if (c.kind === "void") return { kind: "restore", ids: c.ids, what: c.what, undo: true };
  return { kind: "void", ids: c.ids, what: c.what, reason: "Undo of a put-back", undo: true };
}

export function RecordsView({ d, from, to, entries, att, extra, files, texts, counted, canFix, canRecord = false, canAccept = false, reviewed: reviewedIn, tabs, grid }: {
  d: PageDay;
  /** The day shown, or the period (from < to, #455). */
  from: string; to: string;
  entries: LogEntry[];
  /** the attendance rows: only for the papers that hold them; listed on Records › Attendance */
  att: AttEntry[];
  /** extra work (ADR 0090): lines on no plan, kept with their paper, in no figure */
  extra: LogEntry[];
  files: Record<number, RecordedFile[]>;
  /** the words each recording's rows were read from, when kept (#673) */
  texts: Record<number, string>;
  /** a report's figure opened here (?output=): its stage's pieces by row id */
  counted?: Record<number, number>;
  canFix: boolean; canRecord?: boolean; canAccept?: boolean;
  reviewed: Record<number, Reviewed>;
  tabs: LogTabCounts;
  grid: PaperGroup[];
}) {
  const router = useRouter();
  const [output, setOutput] = useSavedFilter("log.output");
  const pieceRows = output ? counted : undefined;
  const [lineRaw, setLine] = useSavedFilter("log.line");
  const line = lineParam(lineRaw) ?? "";
  const [stage, setStage] = useSavedFilter("log.stage");
  const [cell, setCell] = useSavedFilter("log.cell");
  const [why, setWhy] = useSavedFilter("log.why");
  const [onlyChanged, setOnlyChanged] = useSavedToggle("log.changed");
  const [onlyVoided, setOnlyVoided] = useSavedToggle("log.voided");
  const [onlyReview, setOnlyReview] = useSavedToggle("log.review");
  const [onlyUnreviewed, setOnlyUnreviewed] = useSavedToggle("log.unreviewed");
  const [q, setQ] = useSavedFilter("log.q");
  const [historyOf, setHistoryOf] = useState<{ id: number; title: string } | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [mapRow, setMapRow] = useState<LogEntry | null>(null);
  const [lastDone, setLastDone] = useState<Change | null>(null);
  const [said, setSaid] = useState("");
  // the review marks and the quantities said right as this screen last set them (the server's until then)
  const [marks, setMarks] = useState<Record<number, Reviewed | null>>({});
  const [right, setRight] = useState<ReadonlySet<string>>(new Set());
  const reviewed = useMemo(() => {
    const out: Record<number, Reviewed | undefined> = { ...reviewedIn };
    for (const [id, m] of Object.entries(marks)) out[Number(id)] = m ?? undefined;
    return out;
  }, [reviewedIn, marks]);

  // the production rows and the extra work in one table (#1003), newest day first, of the shift picked
  const allRows = useMemo(() => [...entries, ...extra].filter((e) => d.shift === "full" || e.shift.toLowerCase() === d.shift)
    .map((e) => (right.has(rightQtyMark(e.id, e.qty ?? 0)) ? { ...e, review: e.review?.filter((w) => reviewKindOf(w) !== "Unusual quantity") } : e))
    .sort((a, b) => b.day.localeCompare(a.day)), [entries, extra, d.shift, right]);
  // a paper a person marked reviewed is checked: its rows wait for nobody
  const needsLook = (e: LogEntry) => (e.review?.length ?? 0) > 0 && !(e.recording !== null && reviewed[e.recording]);
  const unreviewed = (e: LogEntry) => e.recording !== null && !reviewed[e.recording];
  const chosen = paperOfKey(cell);
  const ofCell = (e: LogEntry) => !chosen || (e.dept === chosen.dept && e.shift === chosen.shift);
  const looks = reviewCounts(allRows.filter(needsLook)), oneMap = oneMapOf(allRows.filter((e) => needsLook(e) && e.line === "TR"));
  const needle = q.trim().toLowerCase();
  // one search over every column the row holds (#1003)
  const words = (e: LogEntry) => [e.day, e.shift, e.stage, e.machine, e.fg, e.bom, e.part, componentName(e.part), e.partsNo, e.partsName ?? "", String(e.qty ?? ""), e.mo, e.placed, e.extra ?? "", countedOf(e).word, e.source, e.note, e.by ?? "", ...(e.review ?? [])];
  const inCell = allRows.filter(ofCell);
  const rows = inCell.filter((e) => (!pieceRows || pieceRows[e.id] !== undefined) && (!line || e.line === line) && filterMatch(stage, e.stage)
    && (!why || (needsLook(e) && lookKindOf(e) === why))
    && (!onlyChanged || e.changed) && (onlyVoided ? !!e.voided : !e.voided) && (!onlyReview || needsLook(e)) && (!onlyUnreviewed || unreviewed(e))
    && (!needle || words(e).some((x) => x.toLowerCase().includes(needle))));
  const narrowed = !!(line || stage || pieceRows || onlyChanged || onlyVoided || onlyReview || onlyUnreviewed || q || why);
  const reset = () => { setOutput(""); setLine(""); setStage(""); setOnlyChanged(false); setOnlyVoided(false); setOnlyReview(false); setOnlyUnreviewed(false); setQ(""); setWhy(""); };
  const stages = useMemo(() => [...new Set(allRows.filter((e) => !line || e.line === line).map((e) => e.stage).filter(Boolean))].sort(), [allRows, line]);

  // what the viewer opens for each paper of the rows shown: its files, words, who recorded it, when, how many rows
  const papers = useMemo(() => {
    const by: Record<number, PaperSet & { rows: number }> = {};
    for (const e of [...entries, ...att, ...extra]) {
      if (e.recording === null) continue;
      (by[e.recording] ??= { files: files[e.recording] ?? [], text: texts[e.recording], by: e.by, at: e.at, rows: 0 }).rows++;
    }
    return by;
  }, [entries, att, extra, files, texts]);
  // the papers in the order the rows show them (newest first), for ← → and "the next paper not reviewed"
  const paperOrder = useMemo(() => [...new Set([...entries, ...att, ...extra].map((e) => e.recording).filter((x): x is number => x !== null))], [entries, att, extra]);

  // Ctrl + Z undoes the last change once (an undo is not undone again), on the day or period it was made on
  const onDone = (c: Change) => { setLastDone("undo" in c && c.undo ? null : c); router.refresh(); };
  const mark = (recording: number, on: boolean) => {
    setMarks((m) => ({ ...m, [recording]: on ? { at: new Date().toISOString(), by: "you" } : null }));
    void markReviewed({ recording, on }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." })).then((r) => {
      setSaid(r.ok ? "" : r.error);
      if (!r.ok) setMarks((m) => ({ ...m, [recording]: reviewed[recording] ?? null }));
    });
  };
  // right at this quantity: the same row changed to another one is asked again
  const sayRight = (e: LogEntry) => {
    const key = rightQtyMark(e.id, e.qty ?? 0);
    setRight((s) => new Set(s).add(key));
    void quantityRight({ id: e.id }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." })).then((r) => {
      setSaid(r.ok ? "" : r.error);
      if (!r.ok) setRight((s) => { const n = new Set(s); n.delete(key); return n; });
    });
  };

  const isPeriod = from !== to;
  // rows typed here (#941): on one day; a paste of Excel rows anywhere outside a field adds them
  const [typed, setTyped] = useState<TypedRow[]>([]);
  const canType = canRecord && !isPeriod;
  // typed rows and the undo are of the day shown: another day starts with none
  const [shownOn, setShownOn] = useState(`${from}|${to}`);
  if (shownOn !== `${from}|${to}`) { setShownOn(`${from}|${to}`); setTyped([]); setLastDone(null); }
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
  const addRow = () => {
    const key = Math.max(0, ...typed.map((r) => r.key)) + 1;
    setTyped([...typed, blankTyped(key, from, typed.at(-1) ?? { shift: chosen?.shift ?? (d.shift === "full" ? "" : d.shift === "day" ? "Day" : "Night") })]);
    // the typed row draws once its code has loaded
    let tries = 0;
    const go = () => { const el = document.querySelector<HTMLElement>(`tr[data-typed="${key}"] [data-typed-first] button`); if (el) { el.scrollIntoView({ block: "center" }); el.focus(); } else if (tries++ < 40) window.setTimeout(go, 50); };
    go();
  };
  // "the day is reviewed" (#1003): every paper of the day's rows marked reviewed at once; a change on it then asks why
  const dayPapers = [...new Set(allRows.map((e) => e.recording).filter((x): x is number => x !== null))];
  const dayLeft = dayPapers.filter((id) => !reviewed[id]);
  // a change on a row of a reviewed paper needs its reason (kept in Change history)
  const byId = useMemo(() => new Map(allRows.map((e) => [e.id, e])), [allRows]);
  const changeIds = (c: Change) => (c.kind === "fix" ? [c.row.id] : c.kind === "fixes" ? c.rows.map((r) => r.id) : c.ids);
  const lockedBy = change ? changeIds(change).map((id) => byId.get(id)?.recording ?? null).find((r) => r !== null && reviewed[r]) : undefined;
  const locked = lockedBy !== undefined && lockedBy !== null ? reviewed[lockedBy] : undefined;

  const machines = [...new Set(inCell.map((e) => e.machine).filter(Boolean))];
  const title = chosen ? `${deptLabel(chosen.dept)} ${grid.some((g) => g.shop === "TR" && g.rows.some((r) => r.dept === chosen.dept)) ? "TR" : "LV/MB"}, ${chosen.shift.toLowerCase()}` : isPeriod ? "Every paper of the period" : "Every paper of the day";
  const live = inCell.filter((e) => !e.voided).length;
  const noPaper = chosen && inCell.length === 0;

  return (
    <div className="fl-page">
      <DayBar d={d} period={{ from, to }} />
      <div className="fl-section" style={{ gap: 14 }}>
        <div className="fl-bar">
          <h1>Records</h1>
          <LogTabs here="prod" day={to} counts={tabs} />
          <span className="fl-end">
            {canType && <Button icon={Plus} onClick={addRow}>Add a row</Button>}
            {canFix && !isPeriod && dayPapers.length > 0 && <Button icon={CheckCheck} disabled={!dayLeft.length} onClick={() => { for (const id of dayLeft) mark(id, true); }}
              title={dayLeft.length ? `Mark the ${dayLeft.length} paper${dayLeft.length === 1 ? "" : "s"} not reviewed yet reviewed: a change on them then asks why` : "Every paper of the day is reviewed"}>{dayLeft.length ? "Mark the day reviewed" : "The day is reviewed"}</Button>}
          </span>
        </div>
        {looks.rows > 0 && (
          <div className="fl-look" role="group" aria-label="Rows that need a look, by reason">
            <b>{formatQty(looks.rows)} row{looks.rows === 1 ? " needs" : "s need"} a look</b>
            {looks.kinds.map((k) => (
              <button key={k.kind} type="button" className="chip-toggle" aria-pressed={why === k.kind} onClick={() => setWhy(why === k.kind ? "" : k.kind)}><b>{formatQty(k.count)}</b> {k.kind}</button>
            ))}
          </div>
        )}
        {oneMap && <p className="fl-note">Fixing one parts map, {oneMap.bom}, clears {rowsWord(oneMap.rows)} at once. <Link className="fl-link" href={partsMapHref("TR", oneMap.bom)}>Open that map</Link></p>}
        {said && <p className="font-semibold text-bad-fg" role="alert">{said}</p>}
        {pieceRows && (
          <p role="status" className="fl-note flex flex-wrap items-center gap-x-3 gap-y-1">
            <b>{output}, {formatQty(rows.reduce((sum, e) => sum + (pieceRows[e.id] ?? 0), 0))} pieces</b>
            <span>The report&apos;s figure is these rows. Qty shows the paper&apos;s own.</span>
            <button type="button" className="fl-link" onClick={() => setOutput("")}>Show every row</button>
          </p>
        )}
      </div>
      <PaperPanel papers={papers} actions={(id) => <ReviewButtons id={id} reviewed={reviewed[id]} canFix={canFix} onMark={mark} order={paperOrder} all={reviewed} />}>
        <div className={grid.length ? "fl-records" : undefined}>
          {grid.length > 0 && <PickPaper grid={grid} d={d} cell={cell} setCell={setCell} rows={allRows} />}
          <section className="fl-section" style={{ gap: 10 }} aria-label={title}>
            <FlowHead small title={title} sub={noPaper ? undefined : `${chosen && machines.length > 0 && machines.length < 4 ? `${machines.join(", ")}, ` : ""}${rowsWord(live)}`} end={chosen && <button type="button" className="fl-link" onClick={() => setCell("")}>Show every paper</button>} />
            <div className="fl-bar no-print">
              <SearchBox value={q} onChange={setQ} placeholder="Search these rows" settle />
              <PhoneFold active={narrowed}>
                <LinePicker mode="filter" label="Line" value={line} word={false} onChange={(l) => { setLine(l); if (l) setStage(""); }} />
                <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={stages.map((s) => ({ value: s, label: s }))} />
                <FilterSelect label="Show" value={onlyReview ? "review" : onlyUnreviewed ? "unreviewed" : onlyChanged ? "fixed" : onlyVoided ? "voided" : ""} allLabel="Live rows"
                  onChange={(v) => { setOnlyReview(v === "review"); setOnlyUnreviewed(v === "unreviewed"); setOnlyChanged(v === "fixed"); setOnlyVoided(v === "voided"); }}
                  options={[
                    { value: "review", label: `Needs a look (${inCell.filter(needsLook).length})` },
                    { value: "unreviewed", label: `Paper not reviewed (${inCell.filter(unreviewed).length})` },
                    { value: "fixed", label: `Fixed (${inCell.filter((e) => e.changed && !e.voided).length})` },
                    { value: "voided", label: `Voided (${inCell.filter((e) => e.voided).length})` },
                  ]} />
              </PhoneFold>
              {narrowed && <ResetFilters onReset={reset} />}
              <span className="fl-end"><PageActions><TableExport rows={{ sheetName: "Records", rows: rows.map((e) => sheetRow(e, isPeriod)) }} /></PageActions></span>
            </div>
            {noPaper && !typed.length ? (
              <p className="fl-muted">No {chosen.shift.toLowerCase()} paper from {chosen.dept} yet. Record it through Claude, type its rows here, or, when it made nothing, <Link className="fl-link" href={`/records?${new URLSearchParams({ view: "attendance", day: from, rec: chosen.shift.toLowerCase() })}`}>tick No production</Link>.</p>
            ) : (
              <RecordsTable key={`${from}|${to}`} rows={rows} counted={pieceRows} dated={isPeriod} shiftShown={!chosen && d.shift === "full"} whole={!!chosen} fold={!narrowed} needsLook={needsLook} canFix={canFix} canAccept={canAccept} paperOrder={paperOrder} reviewed={reviewed} onMark={mark}
                typing={canType ? { day: from, rows: typed, set: setTyped, line, onSaved: () => { setTyped([]); router.refresh(); } } : undefined}
                onHistory={setHistoryOf} onChange={setChange} onRight={sayRight} onMap={setMapRow} onUndo={lastDone ? () => { const u = undoOf(lastDone); if (u) setChange(u); } : undefined}
                empty={allRows.length === 0 ? { title: isPeriod ? "Nothing recorded in this period" : "Nothing recorded on this day" } : { title: "No row matches the filters", filtered: true }} />
            )}
          </section>
        </div>
      </PaperPanel>
      {historyOf && <HistoryPanel title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
      {change && <ChangeModal change={change} reviewed={locked} onClose={() => setChange(null)} onDone={onDone} />}
      {mapRow && <AddToMap row={mapRow} onClose={() => setMapRow(null)} onSaved={() => { setMapRow(null); router.refresh(); }} />}
    </div>
  );
}

/** The rows in full for the Excel button: what a cell stacks on the screen has its own column there. */
const sheetRow = (e: LogEntry, dated: boolean): Record<string, unknown> => ({
  ...(dated ? { Day: e.day } : {}), Shift: e.shift, Department: e.dept ?? "", Stage: e.stage, Machine: e.machine, FG: e.fg, BoM: e.bom, Part: componentName(e.part), "Parts #": e.partsName || e.partsNo, Qty: e.qty,
  "Placed on": isExtra(e) ? `Extra · ${e.extra}` : e.placed, "Why it needs a look": whyOf(e), Note: e.note,
});

/** What the engine says after the MO it placed a row on ("×5 units", "unit not complete yet"): the cell's second line. */
const placedRest = (e: LogEntry) => (e.placedMo && e.placed.startsWith(e.placedMo) ? e.placed.slice(e.placedMo.length).replace(/^[\s·]+/, "") : "");

/** The papers' grid inside the paper panel: a cell opens its first paper beside its rows. */
function PickPaper({ grid, d, cell, setCell, rows }: { grid: PaperGroup[]; d: PageDay; cell: string; setCell: (key: string) => void; rows: readonly LogEntry[] }) {
  const { open, close } = usePaperPanel();
  return <PapersGrid groups={grid} shift={d.shift} picked={cell} onPick={(key) => {
    setCell(key);
    const p = paperOfKey(key), first = p && rows.find((e) => e.recording !== null && e.dept === p.dept && e.shift === p.shift);
    if (first) open(first.recording!, 0); else close();
  }} />;
}

/** The paper panel's own buttons: the review mark of the paper shown, the paper before it (Beda 17-12) and the next
 *  paper not reviewed. */
function ReviewButtons({ id, reviewed, canFix, onMark, order, all }: { id: number; reviewed?: Reviewed; canFix: boolean; onMark: (id: number, on: boolean) => void; order: number[]; all: Record<number, Reviewed | undefined> }) {
  const { open } = usePaperPanel();
  const next = nextToReview(order.map((x) => ({ id: x })), all, id);
  const back = order.length > 1 ? stepPaper(order, id, -1) : null;
  return (
    <span className="inline-flex items-center gap-1">
      {canFix && <Button size="sm" icon={CheckCheck} aria-pressed={!!reviewed} onClick={() => onMark(id, !reviewed)}
        title={reviewed ? `Reviewed by ${reviewed.by ?? "—"} ${timeOf(reviewed.at)}: press to take the mark off` : "Mark every row of this paper reviewed (R)"}>{reviewed ? "Reviewed" : "Mark reviewed"}</Button>}
      {back !== null && back !== id && <Button size="sm" variant="ghost" icon={SkipBack} onClick={() => open(back, 0)} title="The paper before (←)">Back</Button>}
      {next && <Button size="sm" variant="ghost" icon={SkipForward} onClick={() => open(next.id, 0)} title="The next paper not reviewed (N)">Next</Button>}
    </span>
  );
}

/** The heads' sort and filter of the rows (Beda 15-12: every table filters from its column heads). */
export const RECORD_COLS: SheetCols<LogEntry> = {
  day: (e) => e.day, part: (e) => componentName(e.part), bom: (e) => (isExtra(e) ? `Extra · ${e.extra}` : e.bom || e.fg), shift: (e) => e.shift, machine: (e) => e.machine || e.stage,
  qty: (e) => e.qty, placed: (e) => e.placed || e.placedMo, why: whyOf,
};

/** A figure or word a double click edits in place (#931): the quantity typed, a stage / machine / part picked from the
 *  fix's own lists; Enter (or the pick) opens the review of what it moves, a second Enter saves. */
type InlineField = "qty" | "stage" | "machine" | "part";
function Inline({ row, field, canEdit, picks, onFix, className = "fl-inline", children }: { row: LogEntry; field: InlineField; canEdit: boolean; picks: FixPicks | null; onFix: (row: LogEntry, fix: LogFix) => void; className?: string; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  // the quantity's box takes the typing at once (the list's search box focuses itself)
  useEffect(() => { if (editing && field === "qty") box.current?.querySelector("input")?.focus(); }, [editing, field]);
  const start = (e: ReactMouseEvent) => { if (!canEdit) return; e.stopPropagation(); window.getSelection()?.removeAllRanges(); setEditing(true); };
  const commit = (v: string) => {
    setEditing(false);
    const was = fixOf(row), fix = field === "qty" ? { ...was, qty: v === "" ? null : Number(v) } : { ...was, [field]: v };
    if (JSON.stringify(fix) !== JSON.stringify(was)) onFix(row, fix);
  };
  if (!editing) return <span className={className} onDoubleClick={start} title={canEdit ? "Double-click to change it here" : undefined}>{children}</span>;
  return (
    <span ref={box} className={className} data-own-click="" onBlur={field === "qty" ? () => setEditing(false) : undefined}>
      {field === "qty"
        ? <CellEditor col="qty" value={row.qty === null ? "" : String(row.qty)} onCommit={commit} ariaLabel={`Qty of ${whatOf(row)}`} min="1" step="1" inputMode="numeric" className="cell-inline" />
        : <HoverSelect hover={false} startOpen label={FIELD_NAME[field]} value={row[field]} options={fixOptions(picks ?? NO_PICKS, fixOf(row), row.line)[field]} onChange={commit} onClose={() => setEditing(false)} />}
    </span>
  );
}

function useFixPicks(on: boolean) {
  const [picks, setPicks] = useState<FixPicks | null>(null);
  useEffect(() => { if (on) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [on]);
  return picks;
}

/** The rows typed here (#941), held by the page, drawn and saved by the table (beside the paper open). */
interface Typing { day: string; rows: TypedRow[]; set: (rows: TypedRow[]) => void; line: ProductLine | ""; onSaved: () => void }

function RecordsTable({ rows: all, dated, shiftShown, whole, fold, needsLook, canFix, canAccept, empty, counted, paperOrder, reviewed, onMark, onHistory, onChange, onRight, onMap, onUndo, typing }: {
  rows: LogEntry[]; /** a period: each row says its day (#455) */ dated: boolean; shiftShown: boolean;
  /** a department's shift is picked: all its papers' rows stay, whichever photo is open */ whole: boolean;
  /** the rows that need no look wait behind one button */ fold: boolean; needsLook: (e: LogEntry) => boolean;
  canFix: boolean; canAccept: boolean; empty: { title: string; filtered?: boolean };
  counted?: Record<number, number>; paperOrder: number[]; reviewed: Record<number, Reviewed | undefined>; onMark: (id: number, on: boolean) => void;
  onHistory: (h: { id: number; title: string }) => void; onChange: (c: Change) => void; onRight: (e: LogEntry) => void; onMap: (e: LogEntry) => void; onUndo?: () => void; typing?: Typing;
}) {
  const [saving, setSaving] = useState(false);
  const [every, setEvery] = useState(false);
  const duplicate = (rs: LogEntry[]) => {
    if (!typing) return;
    const k = Math.max(0, ...typing.rows.map((r) => r.key)) + 1;
    typing.set([...typing.rows, ...rs.map((e, i) => typedFrom(e, k + i, typing.day))]);
  };
  const { shown: shownRec, open, close } = usePaperPanel();
  const paperOnly = usePaperOnly(all, (r) => r.recording);
  const own = whole ? all : paperOnly.rows;
  // those that need a look first
  const look = own.filter(needsLook), rest = own.filter((e) => !needsLook(e));
  const folded = fold && !every && look.length > 0 && rest.length > 0;
  const sheet = useSheet(folded ? look : [...look, ...rest], RECORD_COLS, "records.production");
  const rows = sheet.rows;
  const picks = useFixPicks(canFix || !!typing);
  const openPaper = (e: LogEntry) => { if (e.recording !== null) open(e.recording, 0, e.place ?? null); else close(); };
  const canEdit = (e: LogEntry) => canFix && !isExtra(e) && !e.voided;
  const edit = (e: LogEntry) => { if (canEdit(e)) onChange({ kind: "fix", row: e }); };
  const voidRows = (rs: LogEntry[]) => {
    const live = rs.filter((r) => !r.voided);
    if (canFix && live.length) onChange({ kind: "void", ids: live.map((r) => r.id), what: live.length === 1 ? whatOf(live[0]) : rowsWord(live.length) });
  };
  const restore = (rs: LogEntry[]) => { const back = rs.filter((r) => r.voided); if (canFix && back.length) onChange({ kind: "restore", ids: back.map((r) => r.id), what: back.length === 1 ? whatOf(back[0]) : rowsWord(back.length) }); };
  const titleOf = (e: LogEntry) => `${e.day} ${e.shift} · ${e.stage} · ${isExtra(e) ? `${componentName(e.part)} · Extra work` : e.fg}`;
  const paperRows = useMemo(() => (shownRec === null ? [] : rows.filter((r) => r.recording === shownRec).map((r) => r.id)), [rows, shownRec]);
  const pick = useRowPick(rows, {
    follow: { key: shownRec, ids: paperRows },
    onOpen: openPaper,
    onEdit: edit,
    onVoid: voidRows,
    onUndo,
    onDuplicate: typing ? duplicate : undefined,
    onPaper: (dir) => { const id = stepPaper(all.map((r) => r.recording).filter((x): x is number => x !== null), shownRec, dir); if (id !== null) open(id, 0); },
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
  const inline = (e: LogEntry, field: InlineField, children: ReactNode, className?: string) =>
    <Inline row={e} field={field} canEdit={canEdit(e)} picks={picks} onFix={(row, fix) => onChange({ kind: "fix", row, preset: fix })} className={className}>{children}</Inline>;
  /** The one thing that answers the row's first reason. */
  const answer = (e: LogEntry) => {
    if (!needsLook(e) || e.voided) return null;
    const kind = lookKindOf(e);
    if (kind === "Missing from a parts map") return e.line === "TR" && e.bom && e.review!.some((w) => missingPartOf(w) !== null)
      ? <Button size="sm" onClick={() => onMap(e)}>Add to the map</Button> : <Link className="fl-link" href={partsMapHref(e.line, e.bom)}>Open the map</Link>;
    if (kind === "Unusual quantity" && canAccept) return <Button size="sm" onClick={() => onRight(e)}>Quantity is right</Button>;
    return canEdit(e) ? <Button size="sm" onClick={() => edit(e)}>Fix the row</Button> : null;
  };
  // beside its open paper the table keeps what is checked against it; the machine and the MO are on the row's hover, and
  // come back as soon as a row is being typed
  const slim = shownRec !== null && !typing?.rows.length;
  const before = (dated ? 1 : 0) + (shiftShown ? 1 : 0) + (slim ? 2 : 3), after = slim ? 1 : 2, span = before + 1 + after;
  // the Total row over the rows shown and the sum of the rows picked (voided rows count in neither)
  const foot = (which: "total" | "picked") => {
    const rs = (which === "total" ? rows : pick.picked).filter((r) => !r.voided);
    const pcs = sumOf(rs.filter((r) => !isExtra(r)), (r) => (counted ? counted[r.id] : r.partsNo ? recordedPieces(r) : null));
    return (
      <>
        <td colSpan={before} className="text-start">{which === "picked" ? "Picked" : folded ? "Need a look" : paperOnly.only && !whole ? "This paper" : "Total"}, {rowsWord(rs.length)}{which === "total" && !whole && paperOnly.toggle}</td>
        <td className="tabnum">{formatQty(sumOf(rs, (r) => r.qty))}{pcs ? <small className="fl-sub">{formatQty(pcs)} pcs</small> : null}</td>
        <td colSpan={after} />
      </>
    );
  };
  return (
    <>
      <TableFrame density="own" sheet={sheet}>
        <table className="table-cards erp-table grid-lines w-full border-collapse log-table records-table">
          <thead>
            <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="part" name="Part" title="The part, and its Parts # with their names on the parts map" /><ColTh col="bom" name="BoM" title="The BoM and its FG; extra work (on no plan) says so here" />{shiftShown && <ColTh col="shift" name="Shift" />}{!slim && <ColTh col="machine" name="Machine" title="The machine and the stage" />}<ColTh col="qty" name="Qty" title="The paper's own quantity per part" />{!slim && <ColTh col="placed" name="Placed on" title="The MO the engine counted it on; a row it counts nowhere is greyed with a red edge, its hover says why" />}<ColTh col="why" name="Why it needs a look" /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={span}>{(!whole && paperOnly.none) || <TableEmpty {...empty} />}</EmptyRow>}
            {rows.map((e) => {
              const rp = pick.rowProps(e), extra = isExtra(e);
              const counts = countedOf(e), notCounted = counts.word === "Not counted" || counts.word === "Over plan";
              const cls = [rp.className, e.voided && "log-voided", e.changed && !e.voided && "log-edited", notCounted && "log-not-counted", shownRec !== null && e.recording === shownRec && "paper-shown"].filter(Boolean).join(" ") || undefined;
              const title = [slim && [e.machine, e.stage, e.placed && `on ${e.placed}`].filter(Boolean).join(" · "), notCounted && `${counts.word}: ${counts.why}`, e.review?.length && `Needs a look: ${e.review.join(" · ")}`, e.changed && !e.voided && "Fixed in the app: its History shows before and after", e.by && `Recorded by ${e.by} ${timeOf(e.at)}${e.source ? ` from ${e.source}` : ""}`].filter(Boolean).join("\n") || undefined;
              return (
                <tr key={e.id} {...rp} className={cls} title={title}>
                  {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                  <td className="log-wrap">{inline(e, "part", <b>{componentName(e.part) || "—"}</b>)}{(e.partsName || e.partsNo) && <small className="fl-sub">{e.partsName || e.partsNo}</small>}</td>
                  <td className="log-code">{extra ? <><span className="fl-muted">Extra work</span><small>{e.extra}</small></>
                    : <>{e.bom || e.fg ? <a href={traceHref({ bom: e.bom || e.fg, line: e.line })} title="Open its BoM">{e.bom || e.fg}</a> : "—"}{e.bom && e.fg && e.bom !== e.fg && <small>{e.fg}</small>}</>}</td>
                  {shiftShown && <td>{e.shift || "—"}</td>}
                  {!slim && <td>{inline(e, "machine", e.machine || "—")}{inline(e, "stage", e.stage, "fl-sub")}</td>}
                  <td className="tabnum">{inline(e, "qty", <b>{formatQty(e.qty)}</b>)}{!extra && (counted || e.partsNo) && <small className="fl-sub">{formatQty(counted ? counted[e.id] : recordedPieces(e))} pcs</small>}</td>
                  {!slim && <td className="log-code log-wrap">
                    {extra ? (e.mo ? <a href={traceHref({ mo: e.mo, line: e.line })} title="The MO the paper named for it">{e.mo}</a> : <span className="fl-muted">On no plan</span>)
                      : !e.placed ? <span className="fl-muted">{e.voided ? "Not counted" : "—"}</span>
                      : e.placedMo ? <a href={traceHref({ mo: e.placedMo, line: e.line })} className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? "The MO the engine counted it on" : "The engine flagged this row"}>{e.placed.startsWith(e.placedMo) ? e.placedMo : e.placed}</a>
                        : <span className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? undefined : "The engine flagged this row"}>{e.placed}</span>}
                    {!extra && placedRest(e) && <small>{placedRest(e)}</small>}
                    {e.offWeek && <small title="Its MO is not on the weekly plan in force on its day: work off the week's plan">Off the week plan</small>}
                    {e.voided && <div className="log-void-note">Voided by {e.voided.by ?? "—"} {timeOf(e.voided.at)}{e.voided.reason ? `: ${e.voided.reason}` : ""}</div>}
                  </td>}
                  <td className="fl-why">{needsLook(e) && <span className="fl-why-row"><span>{whyOf(e)}</span>{answer(e)}</span>}</td>
                </tr>
              );
            })}
            {typing && <TypedRows rows={typing.rows} set={typing.set} picks={picks} line={typing.line} dated={dated} day={typing.day} records={{ shift: shiftShown, span }} onReview={() => setSaving(true)} />}
          </tbody>
          <PickFoot shown={rows.length} picked={pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {fold && look.length > 0 && rest.length > 0 && <div><Button onClick={() => setEvery(!every)} aria-expanded={every}>{every ? "Show the rows that need a look only" : `Show the other ${rowsWord(rest.length)}, nothing to check`}</Button></div>}
      {pick.menu}
      {saving && typing && <TypedModal rows={typing.rows} into={shownRec} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); typing.onSaved(); }} />}
    </>
  );
}
