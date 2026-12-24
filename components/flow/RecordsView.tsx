"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Ban, CheckCheck, Copy, FileImage, History, Pencil, Plus, SkipBack, SkipForward, Undo2 } from "lucide-react";
import { DayBar } from "@/components/flow/DayBar";
import { MissingPapers, PapersButton, PapersGrid, type PaperTally } from "@/components/flow/PapersGrid";
import type { MenuEntry } from "@/components/ContextMenu";
import { CellEditor, ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import { FilterSelect, PhoneFold, ResetFilters, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HoverSelect } from "@/components/HoverSelect";
import { PageActions } from "@/components/PageBar";
import { LineFilter } from "@/components/flow/LineLinks";
import { LogTabs, type LogTabCounts } from "@/components/LogTabs";
import { FIELD_NAME, fixOf, NO_PICKS, rowsWord, undoFixes, type Change } from "@/components/logChange";
import { PaperPanel, usePaperOnly, usePaperPanel, useShownPaper, type PaperSet } from "@/components/PaperPanel";
import { Button } from "@/components/primitives";
import { PickFoot, useRowPick } from "@/components/RowPick";
import { SidePanel } from "@/components/SidePanel";
import { TableExport } from "@/components/TableExport";
import { fixVocab, markReviewed, rowRight } from "@/app/records/actions";
import { componentName, componentWords } from "@/lib/domain/componentName";
import { filterMatch } from "@/lib/domain/filterAddress";
import { formatDate, formatDateTime, formatQty } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref, rowMapHref, traceHref } from "@/lib/domain/links";
import type { PageDay } from "@/lib/domain/pageDay";
import { stepPaper, sumOf } from "@/lib/domain/rowPick";
import type { SheetCols } from "@/lib/domain/sheet";
import type { RecordedFile } from "@/lib/server/tracking";
import { countedOf, lookKindOf, missingPartOf, nextToReview, oneMapOf, openReasons, reviewCounts, RIGHT_SAID, rightFor, rightMark, whyWords, type Reviewed } from "@/lib/tracking/logReview";
import { blankTyped, typedFrom, typedOfPaste, type TypedRow } from "@/lib/tracking/logTyping";
import { deptLabel, missingCells, paperKey, paperOfKey, type PaperGroup } from "@/lib/domain/paperCells";
import { fixOptions, recordedPieces, type AttEntry, type FixPicks, type LogEntry, type LogFix } from "@/lib/tracking/recordingLog";

// Records › Production (#1257, ADR 0130): the papers of the day by department and shift, the rows of the one picked (those
// that need a look first, the rest folded behind one button) and its photo beside them. Above them, what needs a look by
// reason; a press filters. The rows are worked as in Excel (#931, #941): a click opens the row's paper on its line, a
// double click edits a cell in place, a right click opens the menu over the rows picked, the keys ↑ ↓ ← → E Delete,
// Ctrl + Z / D, N, R; rows are typed at the foot or pasted. Never deleted: voided, each change reviewed first and kept in
// Change history. The day (or a period) and the shift are the page's own (DayBar).

const HistoryPanel = dynamic(() => import("@/components/HistoryPanel").then((m) => m.HistoryPanel), { ssr: false });
const ChangeModal = dynamic(() => import("@/components/LogChangeModal").then((m) => m.ChangeModal), { ssr: false });
const FixPanel = dynamic(() => import("@/components/LogChangeModal").then((m) => m.FixPanel), { ssr: false });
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

/** The row's fix asked: its row, and the cell already changed in place. */
type Fixing = Extract<Change, { kind: "fix" }>;

/** What undoes a change just saved (Ctrl + Z): a fix fixed back, a void put back, a put-back voided again. */
function undoOf(c: Change): Change | null {
  if (c.kind === "fix") return { kind: "fixes", rows: [c.row], fixes: undoFixes([c.row], c.saved), undo: true };
  if (c.kind === "fixes") return { kind: "fixes", rows: c.rows, fixes: undoFixes(c.rows, c.saved), undo: true };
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
  // one row's fix stands beside its paper (#1270); another row or paper asks it first when something is typed
  const [fixing, setFixing] = useState<Fixing | null>(null);
  const fixGuard = useRef<((go: () => void) => void) | null>(null);
  const leaveFix = (go: () => void) => { if (!fixGuard.current) go(); else fixGuard.current(() => { fixGuard.current = null; setFixing(null); go(); }); };
  const shownPaper = useShownPaper();
  // the papers of the day beside the rows: in sight on a wide screen, one line on a laptop, a phone and beside an open paper
  const [papersPick, setPapersPick] = useState<"" | "open" | "shut">("");
  const [every, setEvery] = useState(false);
  const [mapRow, setMapRow] = useState<LogEntry | null>(null);
  const [lastDone, setLastDone] = useState<Change | null>(null);
  const [said, setSaid] = useState("");
  // the review marks and the rows said right as this screen last set them (the server's until then)
  const [marks, setMarks] = useState<Record<number, Reviewed | null>>({});
  const [right, setRight] = useState<ReadonlySet<string>>(new Set());
  const reviewed = useMemo(() => {
    const out: Record<number, Reviewed | undefined> = { ...reviewedIn };
    for (const [id, m] of Object.entries(marks)) out[Number(id)] = m ?? undefined;
    return out;
  }, [reviewedIn, marks]);

  // the production rows and the extra work in one table (#1003), newest day first, of the shift picked
  const allRows = useMemo(() => [...entries, ...extra].filter((e) => d.shift === "full" || e.shift.toLowerCase() === d.shift)
    .map((e) => (right.size && e.review?.length ? { ...e, review: openReasons(e, right) } : e))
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
    const by: Record<number, PaperSet> = {}, n = new Map<number, { prod: number; att: number; voided: number }>();
    const add = (e: LogEntry | AttEntry, k: "prod" | "att") => {
      if (e.recording === null) return;
      by[e.recording] ??= { files: files[e.recording] ?? [], text: texts[e.recording], by: e.by, at: e.at };
      const c = n.get(e.recording) ?? { prod: 0, att: 0, voided: 0 };
      c[e.voided ? "voided" : k]++;
      n.set(e.recording, c);
    };
    for (const e of [...entries, ...extra]) add(e, "prod");
    for (const e of att) add(e, "att");
    // the panel counts what the tabs count, each by its name (#1270: 18 rows on the tab, 19 on the panel)
    for (const [id, c] of n) by[id].holds = [c.prod && `${formatQty(c.prod)} production row${c.prod === 1 ? "" : "s"}`, c.att && `${formatQty(c.att)} attendance row${c.att === 1 ? "" : "s"}`, c.voided && `${formatQty(c.voided)} voided`].filter(Boolean).join(", ");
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
  // the row is right as recorded: its quantity (another quantity asks again), its hard reading
  const sayRight = (e: LogEntry) => {
    const say = rightFor(lookKindOf(e));
    if (!say) return;
    const key = rightMark(say, e);
    setRight((s) => new Set(s).add(key));
    if (fixing?.row.id === e.id) setFixing(null);
    void rowRight({ id: e.id, say }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." })).then((r) => {
      setSaid(r.ok ? "" : r.error);
      if (!r.ok) setRight((s) => { const n = new Set(s); n.delete(key); return n; });
    });
  };
  const onChange = (c: Change) => { if (c.kind === "fix") setFixing(c); else setChange(c); };

  const isPeriod = from !== to;
  // rows typed here (#941): on one day; a paste of Excel rows anywhere outside a field adds them
  const [typed, setTyped] = useState<TypedRow[]>([]);
  const canType = canRecord && !isPeriod;
  // typed rows and the undo are of the day shown: another day starts with none
  const [shownOn, setShownOn] = useState(`${from}|${to}`);
  if (shownOn !== `${from}|${to}`) { setShownOn(`${from}|${to}`); setTyped([]); setLastDone(null); setFixing(null); setEvery(false); }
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
  const lockOf = (c: Change) => { const rec = changeIds(c).map((id) => byId.get(id)?.recording ?? null).find((r) => r !== null && reviewed[r]); return rec == null ? undefined : reviewed[rec]; };

  const machines = [...new Set(inCell.map((e) => e.machine).filter(Boolean))];
  const title = chosen ? `${deptLabel(chosen.dept)} ${grid.some((g) => g.shop === "TR" && g.rows.some((r) => r.dept === chosen.dept)) ? "TR" : "LV/MB"}, ${chosen.shift.toLowerCase()}` : isPeriod ? "All papers of the period" : "All papers";
  const liveRows = inCell.filter((e) => !e.voided), live = liveRows.length, toLook = inCell.filter(needsLook).length;
  const noPaper = chosen && inCell.length === 0;
  const onPaper = shownPaper === null || chosen ? null : liveRows.filter((e) => e.recording === shownPaper).length;
  // what each department's paper holds, of the same rows the table lists
  const tally = useMemo(() => {
    const by = new Map<string, PaperTally>();
    for (const e of allRows) {
      if (e.voided || !e.dept) continue;
      const k = paperKey(e.dept, e.shift === "Night" ? "Night" : "Day"), t = by.get(k) ?? { rows: 0, look: 0 };
      t.rows++;
      if ((e.review?.length ?? 0) > 0 && !(e.recording !== null && reviewed[e.recording])) t.look++;
      by.set(k, t);
    }
    return by;
  }, [allRows, reviewed]);
  const missing = missingCells(grid, d.shift);
  const papersShut = papersPick === "shut" || (papersPick === "" && shownPaper !== null);
  const wideNow = () => window.matchMedia("(min-width: 1400px)").matches;
  const folds = !narrowed && toLook > 0 && toLook < live && shownPaper === null;
  const fixPaper = fixing && fixing.row.recording !== null && papers[fixing.row.recording] ? fixing.row.recording : null;
  const fixForm = fixing && (
    <FixPanel key={`${fixing.row.id}|${JSON.stringify(fixing.kind === "fix" ? fixing.preset ?? null : null)}`} row={fixing.row} change={fixing} reviewed={lockOf(fixing)} guardRef={fixGuard} onClose={() => setFixing(null)} onDone={onDone}
      look={whyOf(byId.get(fixing.row.id) ?? fixing.row) ? (
        <div className="fix-look"><span>{whyOf(byId.get(fixing.row.id) ?? fixing.row)}</span>
          {canAccept && rightFor(lookKindOf(fixing.row)) && <Button size="sm" onClick={() => sayRight(fixing.row)}>{RIGHT_SAID[rightFor(lookKindOf(fixing.row))!].button}</Button>}</div>
      ) : undefined} />
  );

  return (
    <div className="fl-page fl-page-tight">
      <DayBar d={d} period={{ from, to }} />
      <div className="fl-section" style={{ gap: 10 }}>
        <div className="fl-bar fl-rec-bar">
          <h1>Records</h1>
          <LogTabs here="prod" day={to} counts={tabs} />
          {grid.length > 0 && <PapersButton groups={grid} missing={missing} shut={papersShut} auto={papersPick === "" && shownPaper === null} onToggle={() => setPapersPick(papersShut || (papersPick === "" && !wideNow()) ? "open" : "shut")} />}
          {missing.length > 0 && <MissingPapers missing={missing} picked={cell} onPick={setCell} />}
          {looks.rows > 0 && (
            <div className="fl-look" role="group" aria-label="Rows that need a look, by reason">
              <b>{formatQty(looks.rows)} row{looks.rows === 1 ? " needs" : "s need"} a look</b>
              {looks.kinds.map((k) => (
                <button key={k.kind} type="button" className="chip-toggle" aria-pressed={why === k.kind} onClick={() => setWhy(why === k.kind ? "" : k.kind)}><b>{formatQty(k.count)}</b> {k.kind}</button>
              ))}
              {oneMap && <Link className="fl-link" href={partsMapHref("TR", oneMap.bom)} title={`Fixing the parts map of ${oneMap.bom} clears ${rowsWord(oneMap.rows)} at once`}>Fix one map, {rowsWord(oneMap.rows)} clear</Link>}
            </div>
          )}
          <span className="fl-end">
            {canType && <Button icon={Plus} onClick={addRow}>Add a row</Button>}
            {canFix && !isPeriod && dayPapers.length > 0 && <Button icon={CheckCheck} disabled={!dayLeft.length} onClick={() => { for (const id of dayLeft) mark(id, true); }}
              title={dayLeft.length ? `Mark the ${formatQty(dayLeft.length)} sheet${dayLeft.length === 1 ? "" : "s"} not reviewed yet reviewed: a change on them then asks why. A sheet is one photo or message; one department's shift can hand in several, so there are more sheets than papers expected` : "Every sheet of the day is reviewed"}>{dayLeft.length ? "Mark the day reviewed" : "The day is reviewed"}</Button>}
          </span>
        </div>
        {said && <p className="font-semibold text-bad-fg" role="alert">{said}</p>}
        {pieceRows && (
          <p role="status" className="fl-note flex flex-wrap items-center gap-x-3 gap-y-1">
            <b>{output}, {formatQty(rows.reduce((sum, e) => sum + (pieceRows[e.id] ?? 0), 0))} pieces</b>
            <span>The report&apos;s figure is these rows. Qty shows the paper&apos;s own.</span>
            <button type="button" className="fl-link" onClick={() => setOutput("")}>Show every row</button>
          </p>
        )}
      </div>
      <PaperPanel papers={papers} leave={leaveFix} above={fixPaper !== null && fixPaper === shownPaper ? fixForm : undefined} actions={(id) => <ReviewButtons id={id} reviewed={reviewed[id]} canFix={canFix} onMark={mark} order={paperOrder} all={reviewed} />}>
        <div className={grid.length ? "fl-records" : undefined} data-papers={papersShut ? "shut" : papersPick || undefined}>
          {grid.length > 0 && <PickPaper grid={grid} d={d} cell={cell} tally={tally} setCell={(k) => { setCell(k); setPapersPick(""); }} rows={allRows} />}
          <section className="fl-section" style={{ gap: 8 }} aria-label={title}>
            <div className="fl-bar fl-rec-tools no-print">
              <span className="fl-rec-title"><h3>{title}</h3>{!noPaper && <span className="fl-muted">
                {chosen && machines.length > 0 && machines.length < 4 ? `${machines.join(", ")}, ` : ""}{onPaper !== null ? `${formatQty(onPaper)} of the day's ${rowsWord(live)}` : folds && !every ? `${formatQty(toLook)} of ${rowsWord(live)}` : rowsWord(live)}</span>}
                {folds && <button type="button" className="fl-link" aria-expanded={every} onClick={() => setEvery(!every)}>{every ? "Only those to check" : "Show all"}</button>}
                {chosen && <button type="button" className="fl-link" onClick={() => setCell("")}>Show every paper</button>}</span>
              <SearchBox value={q} onChange={setQ} placeholder="Search these rows" settle />
              <PhoneFold active={narrowed}>
                <LineFilter value={line} onChange={(l) => { setLine(l); if (l) setStage(""); }} />
                <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={stages.map((s) => ({ value: s, label: s }))} />
                <FilterSelect required label="Show" value={onlyReview ? "review" : onlyUnreviewed ? "unreviewed" : onlyChanged ? "fixed" : onlyVoided ? "voided" : "live"}
                  onChange={(v) => { setOnlyReview(v === "review"); setOnlyUnreviewed(v === "unreviewed"); setOnlyChanged(v === "fixed"); setOnlyVoided(v === "voided"); }}
                  options={[
                    { value: "live", label: "Live rows" },
                    { value: "review", label: `Needs a look (${toLook})` },
                    { value: "unreviewed", label: `Sheet not reviewed (${inCell.filter(unreviewed).length})` },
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
              <RecordsTable key={`${from}|${to}`} rows={rows} counted={pieceRows} dated={isPeriod} shiftShown={!chosen && d.shift === "full"} whole={!!chosen} fold={folds && !every} needsLook={needsLook} canFix={canFix} canAccept={canAccept} paperOrder={paperOrder} reviewed={reviewed} onMark={mark}
                typing={canType ? { day: from, rows: typed, set: setTyped, line, onSaved: () => { setTyped([]); router.refresh(); } } : undefined}
                fixing={fixing?.row.id ?? null} leave={leaveFix}
                onHistory={setHistoryOf} onChange={onChange} onRight={sayRight} onMap={setMapRow} onUndo={lastDone ? () => { const u = undoOf(lastDone); if (u) onChange(u); } : undefined}
                empty={allRows.length === 0 ? { title: isPeriod ? "Nothing recorded in this period" : "Nothing recorded on this day" } : { title: "No row matches the filters", filtered: true }} />
            )}
          </section>
        </div>
      </PaperPanel>
      {fixing && fixPaper === null && <SidePanel title="Fix the row" onClose={() => leaveFix(() => setFixing(null))}>{fixForm}</SidePanel>}
      {historyOf && <HistoryPanel title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
      {change && <ChangeModal change={change} reviewed={lockOf(change)} onClose={() => setChange(null)} onDone={onDone} />}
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
function PickPaper({ grid, d, cell, tally, setCell, rows }: { grid: PaperGroup[]; d: PageDay; cell: string; tally: ReadonlyMap<string, PaperTally>; setCell: (key: string) => void; rows: readonly LogEntry[] }) {
  const { open, close } = usePaperPanel();
  return <PapersGrid groups={grid} shift={d.shift} picked={cell} tally={tally} onPick={(key) => {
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

function RecordsTable({ rows: all, dated, shiftShown, whole, fold, needsLook, canFix, canAccept, empty, counted, paperOrder, reviewed, fixing, leave, onMark, onHistory, onChange, onRight, onMap, onUndo, typing }: {
  rows: LogEntry[]; /** a period: each row says its day (#455) */ dated: boolean; shiftShown: boolean;
  /** a department's shift is picked: all its papers' rows stay, whichever photo is open */ whole: boolean;
  /** only the rows that need a look; the page's title offers the others */ fold: boolean;
  /** the row whose fix is open beside its paper */ fixing: number | null; /** another row asks what is typed there first */ leave: (go: () => void) => void; needsLook: (e: LogEntry) => boolean;
  canFix: boolean; canAccept: boolean; empty: { title: string; filtered?: boolean };
  counted?: Record<number, number>; paperOrder: number[]; reviewed: Record<number, Reviewed | undefined>; onMark: (id: number, on: boolean) => void;
  onHistory: (h: { id: number; title: string }) => void; onChange: (c: Change) => void; onRight: (e: LogEntry) => void; onMap: (e: LogEntry) => void; onUndo?: () => void; typing?: Typing;
}) {
  const [saving, setSaving] = useState(false);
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
  const folded = fold && shownRec === null && look.length > 0;
  const sheet = useSheet(folded ? look : [...look, ...rest], RECORD_COLS, "records.production");
  const rows = sheet.rows;
  const picks = useFixPicks(canFix || !!typing);
  const toPaper = (e: LogEntry) => { if (e.recording !== null) open(e.recording, 0, e.place ?? null); else close(); };
  const openPaper = (e: LogEntry) => { if (fixing === null || fixing === e.id) toPaper(e); else leave(() => toPaper(e)); };
  const canEdit = (e: LogEntry) => canFix && !isExtra(e) && !e.voided;
  // the fix stands beside the row's paper, the paper on its line (#1270)
  const fixRow = (row: LogEntry, preset?: LogFix) => { if (fixing === row.id && !preset) return; leave(() => { toPaper(row); onChange({ kind: "fix", row, preset }); }); };
  const edit = (e: LogEntry) => { if (canEdit(e)) fixRow(e); };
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
    <Inline row={e} field={field} canEdit={canEdit(e)} picks={picks} onFix={fixRow} className={className}>{children}</Inline>;
  /** The one thing that answers the row's first reason. */
  const answer = (e: LogEntry) => {
    if (!needsLook(e) || e.voided) return null;
    const kind = lookKindOf(e);
    if (kind === "Missing from a parts map") return e.line === "TR" && e.bom && e.review!.some((w) => missingPartOf(w) !== null)
      ? <Button size="sm" onClick={() => onMap(e)}>Add to the map</Button> : <Link className="fl-link" href={rowMapHref({ ...e, mo: e.placedMo || e.mo })}>Open the map</Link>;
    const say = canAccept ? rightFor(kind) : null;
    return <>{say && <Button size="sm" onClick={() => onRight(e)}>{RIGHT_SAID[say].button}</Button>}{canEdit(e) && <Button size="sm" variant={say ? "ghost" : undefined} onClick={() => edit(e)}>{say ? "Fix" : "Fix the row"}</Button>}</>;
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
        <td className="tabnum">{formatQty(sumOf(rs, (r) => r.qty))}{pcs && pcs !== sumOf(rs, (r) => r.qty) ? <small className="fl-sub">{formatQty(pcs)} pcs</small> : null}</td>
        <td colSpan={after} className="fl-hint">{which === "total" && canFix && "Double-click a cell to change it"}</td>
      </>
    );
  };
  return (
    <>
      <TableFrame density="own" sheet={sheet}>
        <table className="table-cards erp-table grid-lines w-full border-collapse log-table records-table" data-paper-only={paperOnly.only && !whole ? "" : undefined}>
          <thead>
            <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="part" name="Part" title="The part, and its Parts # with their names on the parts map" /><ColTh col="bom" name="BoM" title="The BoM and its FG; extra work (on no plan) says so here" />{shiftShown && <ColTh col="shift" name="Shift" />}{!slim && <ColTh col="machine" name="Machine" title="The machine and the stage" />}<ColTh col="qty" name="Qty" title="The paper's own quantity per part" />{!slim && <ColTh col="placed" name="Placed on" title="The MO the engine counted it on; a row it counts nowhere is greyed with a red edge, its hover says why" />}<ColTh col="why" name="Why it needs a look" /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={span}>{(!whole && paperOnly.none) || <TableEmpty {...empty} />}</EmptyRow>}
            {rows.map((e, i) => {
              // one reason running over a BoM's rows is written on the first of them; each keeps its button
              const words = needsLook(e) ? whyOf(e) : "", again = !!words && i > 0 && needsLook(rows[i - 1]) && rows[i - 1].bom === e.bom && !!e.bom && whyOf(rows[i - 1]) === words;
              const rp = pick.rowProps(e), extra = isExtra(e);
              const counts = countedOf(e), notCounted = counts.word === "Not counted" || counts.word === "Over plan";
              const cls = [rp.className, e.voided && "log-voided", e.changed && !e.voided && "log-edited", notCounted && "log-not-counted", fixing === e.id && "log-fixing", shownRec !== null && e.recording === shownRec && "paper-shown"].filter(Boolean).join(" ") || undefined;
              const title = [slim && [e.machine, e.stage, e.placed && `on ${e.placed}`].filter(Boolean).join(" · "), notCounted && `${counts.word}: ${counts.why}`, e.review?.length && `Needs a look: ${e.review.join(" · ")}`, e.changed && !e.voided && "Fixed in the app: its History shows before and after", e.by && `Recorded by ${e.by} ${timeOf(e.at)}${e.source ? ` from ${e.source}` : ""}`].filter(Boolean).join("\n") || undefined;
              return (
                <tr key={e.id} {...rp} className={cls} title={title}>
                  {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                  <td className="log-wrap log-part">{inline(e, "part", <b>{componentName(e.part) || "—"}</b>)}{(e.partsName || e.partsNo) && <small className="fl-sub">{e.partsName || e.partsNo}</small>}</td>
                  <td className="log-code">{extra ? <><span className="fl-muted">Extra work</span><small>{e.extra}</small></>
                    : <>{e.bom || e.fg ? <a href={traceHref({ bom: e.bom || e.fg, line: e.line })} title="Open its BoM">{e.bom || e.fg}</a> : "—"}{e.bom && e.fg && e.bom !== e.fg && <small>{e.fg}</small>}</>}</td>
                  {shiftShown && <td>{e.shift || "—"}</td>}
                  {!slim && <td>{inline(e, "machine", e.machine || "—")}{inline(e, "stage", e.stage, "fl-sub")}</td>}
                  <td className="tabnum">{inline(e, "qty", <b>{formatQty(e.qty)}</b>)}{!extra && (counted || e.partsNo) && (counted ? counted[e.id] : recordedPieces(e)) !== e.qty && <small className="fl-sub">{formatQty(counted ? counted[e.id] : recordedPieces(e))} pcs</small>}</td>
                  {!slim && <td className="log-code log-wrap">
                    {extra ? (e.mo ? <a href={traceHref({ mo: e.mo, line: e.line })} title="The MO the paper named for it">{e.mo}</a> : <span className="fl-muted">On no plan</span>)
                      : !e.placed ? <span className="fl-muted">{e.voided ? "Not counted" : "—"}</span>
                      : e.placedMo ? <a href={traceHref({ mo: e.placedMo, line: e.line })} className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? "The MO the engine counted it on" : "The engine flagged this row"}>{e.placed.startsWith(e.placedMo) ? e.placedMo : e.placed}</a>
                        : <span className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? undefined : "The engine flagged this row"}>{e.placed}</span>}
                    {!extra && placedRest(e) && <small>{placedRest(e)}</small>}
                    {e.offWeek && <small title="Its MO is not on the weekly plan in force on its day: work off the week's plan">Off the week plan</small>}
                    {e.voided && <div className="log-void-note">Voided by {e.voided.by ?? "—"} {timeOf(e.voided.at)}{e.voided.reason ? `: ${e.voided.reason}` : ""}</div>}
                  </td>}
                  <td className="fl-why">{words && <span className="fl-why-row"><span className={again ? "sr-only" : undefined}>{words}</span><span className="fl-why-do">{answer(e)}</span></span>}</td>
                </tr>
              );
            })}
            {typing && <TypedRows rows={typing.rows} set={typing.set} picks={picks} line={typing.line} dated={dated} day={typing.day} records={{ shift: shiftShown, span }} onReview={() => setSaving(true)} />}
          </tbody>
          <PickFoot shown={rows.length} picked={pick.picked.length === rows.length ? 0 : pick.picked.length}>{foot}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
      {saving && typing && <TypedModal rows={typing.rows} into={shownRec} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); typing.onSaved(); }} />}
    </>
  );
}
