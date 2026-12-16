"use client";

import { filterMatch } from "@/lib/domain/filterAddress";
import { useEffect, useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Ban, ChevronDown, ClipboardList, History, MessageSquareText, Pencil, Undo2, Factory, LayoutList, PackagePlus } from "lucide-react";
import { FilterBar, FilterSelect, IconToggle, MoreFilters, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HistoryModal } from "@/components/HistoryModal";
import { PaperDock, PaperIcon, PaperViewer, usePaperDockRoom } from "@/components/PaperViewer";
import { MovedMos } from "@/components/MovedMos";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Button, DateInput, IconButton, Select, Checkbox } from "@/components/primitives";
import { ViewTabs } from "@/components/ViewTabs";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { useLeaveGuard } from "@/components/useUnsaved";
import { IconTag } from "@/components/Badge";
import { LinePicker } from "@/components/LinePicker";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { PERIOD_PRESETS, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useHrefWith } from "@/components/useSetParam";
import { formatDate, formatDateTime, formatQty } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { SHIFT_NAMES, type IntakeVocab } from "@/lib/tracking/intake";
import { recordedPieces, type AttEntry, type LogEntry, type LogFix } from "@/lib/tracking/recordingLog";
import type { LogChange, RecordedFile } from "@/lib/server/tracking";
import { fixVocab, reviewLog, saveLog } from "@/app/log/actions";
import { lineParam } from "@/lib/domain/lines";

// The Log (H4, Beda 10-12 04:16-04:52): everything recorded on a day — the production rows and the extra work — with
// the paper each came from, who recorded it and when; fix / void, never delete, each reviewed first (the MOs whose
// figures move) and kept in Change history. The attendance is Log › Attendance (the Shifts page) and the pieces per
// machine Machine output: no second list or summary of them here (Beda 15-12, #836).

type Kind = "prod" | "extra";
type Change =
  | { kind: "fix"; row: LogEntry }
  | { kind: "void"; ids: number[]; what: string }
  | { kind: "restore"; ids: number[]; what: string };

/** The shift as a switch (#842): both, or one of them. */
const SHIFT_OPTIONS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const timeOf = (iso: string | null) => (iso ? formatDateTime(iso) : "");

/** Open a recording's papers in the viewer, on one of its files (an index) or its words (-1). */
type OnView = (recording: number, start: number) => void;

/** A kept paper opens in the app's own viewer (Beda 14-12: never another tab); one not kept shows its name only. */
function FileLink({ f, onOpen }: { f: RecordedFile; onOpen: () => void }) {
  return f.url
    ? <button type="button" className="log-file" onClick={onOpen} title={`Show ${f.name}`}><PaperIcon name={f.name} /><span>{f.name}</span></button>
    : <span className="log-file log-file-off" title="Not kept"><PaperIcon name={f.name} /><span>{f.name}</span></span>;
}

/** A production row in words, as a confirm names it. */
const whatOf = (e: LogEntry) => `${formatQty(e.qty)} × ${e.part || "units"} at ${e.stage}`;

/** The paper(s) a row came from: a link to each kept file, else its name. */
function Source({ e, files, texts, onView }: { e: { origin: string; source: string; recording: number | null; note: string }; files: Record<number, RecordedFile[]>; texts: Record<number, string>; onView: OnView }) {
  // a sheet-era row names its paper in its note
  if (e.origin !== "app") return <span className="text-muted" title="Taken from the planning sheet at the cutover (09-12)">Sheet{e.note && <small className="log-note" title={e.note}>{e.note}</small>}</span>;
  const kept = e.recording !== null ? files[e.recording] ?? [] : [];
  const words = e.recording !== null ? texts[e.recording] : undefined;
  if (words && !kept.length) return <button type="button" className="log-file" onClick={() => onView(e.recording!, 0)} title={words}><MessageSquareText size={14} aria-hidden /><span>{e.source || "Message"}</span></button>;
  if (!kept.length) return <span className="text-muted" title="Recorded before the papers were kept: only the name">{e.source || "—"}</span>;
  return (
    <span className="inline-flex flex-wrap justify-center gap-x-2 gap-y-0.5">
      {kept.map((f, i) => <FileLink key={f.name} f={f} onOpen={() => onView(e.recording!, i)} />)}
    </span>
  );
}

export function RecordingLog({ from, to, today, days, entries, att, extra, files, texts, live, counted, canFix }: {
  /** The day shown, or the period (from < to, #455). */
  from: string;
  to: string;
  /** The factory's today: the date filter's quick picks count from it. */
  today: string;
  days: string[];
  entries: LogEntry[];
  /** the attendance rows: only for the papers that hold them (their rows, void all); listed on Log › Attendance */
  att: AttEntry[];
  /** extra work (ADR 0090): lines on no plan, kept with their paper, in no figure */
  extra: LogEntry[];
  files: Record<number, RecordedFile[]>;
  /** the words each recording's rows were read from, when kept (#673) */
  texts: Record<number, string>;
  /** each paper's rows still counted, on every day it holds */
  live: Record<number, number[]>;
  /** The selected dashboard stage's pieces by log row ID. */
  counted?: Record<number, number>;
  canFix: boolean;
}) {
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
  const [q, setQ] = useSavedFilter("log.q");
  const [pickedRec, setRec] = useState<number | null>(null); // one paper's rows only
  // a paper picked on another day holds nothing here
  const rec = pickedRec !== null && [...entries, ...att, ...extra].some((e) => e.recording === pickedRec) ? pickedRec : null;
  const [historyOf, setHistoryOf] = useState<{ id: number; title: string } | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [viewing, setViewing] = useState<{ recording: number; start: number } | null>(null);
  const onView: OnView = (recording, start) => setViewing({ recording, start });
  const docked = usePaperDockRoom(); // a wide screen reads the paper beside the rows (#895), a phone over them
  // the open paper's rows come into the table's view by themselves when they are not in it (#902)
  const shownRec = viewing?.recording ?? null;
  useEffect(() => {
    if (shownRec === null) return;
    const row = document.querySelector<HTMLElement>("table.log-table tr.log-paper-shown");
    const frame = row?.closest<HTMLElement>(".dt");
    if (!row || !frame) return;
    const r = row.getBoundingClientRect(), f = frame.getBoundingClientRect(), head = row.closest("table")?.tHead?.getBoundingClientRect().height ?? 0;
    if (r.top < f.top + head || r.bottom > f.bottom) row.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [shownRec, kind]);

  const stages = useMemo(() => [...new Set((kind === "extra" ? extra : entries).filter((e) => !line || e.line === line).map((e) => e.stage).filter(Boolean))].sort(), [kind, extra, entries, line]);
  const needle = q.trim().toLowerCase();
  const hit = (...xs: string[]) => !needle || xs.some((x) => x.toLowerCase().includes(needle));
  const prod = entries.filter((e) => (!pieceRows || pieceRows[e.id] !== undefined) && (rec === null || e.recording === rec) && (!line || e.line === line) && (!shift || e.shift.toLowerCase() === shift.toLowerCase()) && filterMatch(stage, e.stage)
    && (!onlyChanged || e.changed) && (!onlyVoided || e.voided) && hit(e.mo, e.fg, e.bom, e.machine, e.part, e.partsNo, e.placed, e.source, e.note, e.by ?? ""));
  const xtra = extra.filter((e) => (rec === null || e.recording === rec) && (!line || e.line === line) && (!shift || e.shift.toLowerCase() === shift.toLowerCase()) && filterMatch(stage, e.stage)
    && (!onlyVoided || e.voided) && hit(e.machine, e.part, e.stage, e.mo, e.extra ?? "", e.source, e.note, e.by ?? ""));
  const shown = kind === "prod" ? prod.length : xtra.length, total = kind === "prod" ? entries.length : extra.length;
  const hasActive = !!(line || shift || stage || (kind === "prod" && (onlyChanged || pieceRows)) || onlyVoided || q || rec !== null);
  const reset = () => { setOutput(""); setLine(""); setShift(""); setStage(""); setOnlyChanged(false); setOnlyVoided(false); setQ(""); setRec(null); };

  // the papers of the day: one chip a recording (one Confirm), newest first
  const recordings = useMemo(() => {
    const by = new Map<number, { id: number; by: string | null; at: string | null; source: string; rows: number; live: number[]; files: RecordedFile[]; what: Set<string> }>();
    for (const e of [...entries, ...att, ...extra]) {
      if (e.recording === null) continue;
      let r = by.get(e.recording);
      if (!r) by.set(e.recording, (r = { id: e.recording, by: e.by, at: e.at, source: e.source, rows: 0, live: [], files: files[e.recording] ?? [], what: new Set() }));
      r.rows++;
      if (!e.voided) r.live.push(e.id);
      // what the paper holds: its shifts, and its lines' stages or departments
      r.what.add(e.shift);
      r.what.add("dept" in e ? e.dept : `${e.line} ${e.stage}${e.extra ? " (extra)" : ""}`);
    }
    return [...by.values()].map((r) => ({ ...r, all: live[r.id] ?? r.live })).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  }, [entries, att, extra, files, live]);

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

  return (
    <>
      <FilterBar head={head} count={shown} total={total} onReset={reset} hasActive={hasActive} exportHere={false}>
        <LinePicker mode="filter" label="Line" value={line} word={false} onChange={(l) => { setLine(l); if (l) setStage(""); }} />
        <SearchBox value={q} onChange={setQ} placeholder={kind === "prod" ? "Search production…" : "Search item, machine, MO…"} settle />
        <FilterSelect label="Shift" value={shift} onChange={setShift} allLabel="Day + Night" options={SHIFT_OPTIONS} />
        <MoreFilters active={[stage, kind === "prod" && onlyChanged, onlyVoided].filter(Boolean).length}>
          <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={stages.map((s) => ({ value: s, label: s }))} />
          {kind === "prod" && <IconToggle label="Changed rows only" short="Changed" icon={Pencil} pressed={onlyChanged} onClick={() => setOnlyChanged(!onlyChanged)} count={entries.filter((e) => e.changed).length} />}
          <IconToggle label="Voided rows only" short="Voided" icon={Ban} pressed={onlyVoided} onClick={() => setOnlyVoided(!onlyVoided)} count={(kind === "prod" ? entries : extra).filter((e) => e.voided).length} />
        </MoreFilters>
      </FilterBar>
      {/* one row of tabs: Production / Extra work stand in the Log's place beside Machine output (Beda 15-12) */}
      <ViewTabs faces={ENTRY_FACES.log} label="Log" here={{ value: kind, onChange: (v) => {
        if (v === kind) return;
        setTab(v); setOutput(""); setStage(""); setOnlyChanged(false); setQ(""); setRec(null);
      }, options: [
        { value: "prod", label: "Production rows", icon: <Factory size={15} aria-hidden />, word: "Production", count: entries.length },
        { value: "extra", label: "Extra work: lines on no plan", icon: <PackagePlus size={15} aria-hidden />, word: "Extra work", count: extra.length },
      ] }} />

      {pieceRows && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-brand-light text-brand-ink rounded-card px-3 py-2 text-body">
          <b>{output} · {formatQty(prod.reduce((sum, e) => sum + pieceRows[e.id], 0))} pieces</b>
          <span>Dashboard contributions for the visible rows. Qty shows the original paper.</span>
          <Button className="ms-auto" size="sm" variant="ghost" onClick={() => setOutput("")}>Clear output filter</Button>
        </div>
      )}
      <div className={viewing && docked ? "paper-split" : undefined}>
        <div className={viewing && docked ? "paper-split-main space-y-3" : "space-y-3"}>
        {recordings.length > 0 && <Papers key={`${from}|${to}`} recordings={recordings} texts={texts} rec={rec} canFix={canFix} onPick={(id) => setRec((v) => (v === id ? null : id))} onView={onView} onVoid={(r) => setChange({ kind: "void", ids: r.all, what: `all ${r.all.length} rows of this paper${r.all.length > r.live.length ? " (on every day it holds)" : ""}` })} />}

        {kind === "extra" ? (
          <ExtraTable rows={xtra} dated={isPeriod} files={files} texts={texts} onView={onView} shownRec={shownRec} canFix={canFix} onHistory={setHistoryOf} onChange={setChange} empty={extra.length === 0 ? { title: isPeriod ? "No extra work recorded in this period" : "No extra work recorded on this day" } : NO_MATCH} />
        ) : (
          <ProductionTable counted={pieceRows} rows={prod} dated={isPeriod} files={files} texts={texts} onView={onView} shownRec={shownRec} canFix={canFix} onHistory={setHistoryOf} onChange={setChange} empty={entries.length === 0 ? { title: isPeriod ? "Nothing recorded in this period" : "Nothing recorded on this day" } : NO_MATCH} />
        )}
        </div>
        {viewing && docked && <ViewRecording docked key={`${viewing.recording}:${viewing.start}`} recording={recordings.find((r) => r.id === viewing.recording)} files={files[viewing.recording] ?? []} text={texts[viewing.recording]} start={viewing.start} onClose={() => setViewing(null)} />}
      </div>

      {historyOf && <HistoryModal title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
      {change && <ChangeModal change={change} onClose={() => setChange(null)} />}
      {viewing && !docked && <ViewRecording recording={recordings.find((r) => r.id === viewing.recording)} files={files[viewing.recording] ?? []} text={texts[viewing.recording]} start={viewing.start} onClose={() => setViewing(null)} />}
    </>
  );
}

/** One recording (one Confirm) of the rows shown: its papers, who and when, its rows and what they hold. */
type Recording = { id: number; by: string | null; at: string | null; source: string; rows: number; live: number[]; all: number[]; files: RecordedFile[]; what: Set<string> };

/** What a recording came from when no file was kept: the words sent, else how its rows were typed. */
const typedAs = (r: Recording) => (r.source === "the API" ? "Typed through the API" : r.source || "Typed");

/** The papers of the rows shown, folded into one line when there are many (Beda 14-12: a strip of chips wrapped into
 *  rows above the table): a small table, a recording a row, with its papers opening in the viewer, Its rows and Void all. */
function Papers({ recordings, texts, rec, canFix, onPick, onView, onVoid }: { recordings: Recording[]; texts: Record<number, string>; rec: number | null; canFix: boolean; onPick: (id: number) => void; onView: OnView; onVoid: (r: Recording) => void }) {
  const [open, setOpen] = useState(recordings.length <= 3);
  const rows = recordings.reduce((t, r) => t + r.rows, 0), voided = recordings.reduce((t, r) => t + r.rows - r.live.length, 0);
  const picked = recordings.find((r) => r.id === rec);
  return (
    <details className="fold log-papers" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <ClipboardList size={15} aria-hidden className="shrink-0 text-brand-ink" />
        <b>Papers</b><span className="tabnum text-muted">{recordings.length} · {formatQty(rows)} rows{voided ? ` · ${formatQty(voided)} voided` : ""}</span>
        {picked && <span className="log-papers-on">Showing one paper&apos;s rows · {picked.by ?? "—"} {timeOf(picked.at)}</span>}
        <ChevronDown size={16} aria-hidden className="fold-chevron ms-auto" />
      </summary>
      <TableFrame card className="mt-2 log-papers-frame">
        <table className="table-cards erp-table grid-lines w-full border-collapse log-papers-table">
          <thead><tr><th>Paper</th><th>Recorded</th><th>Rows</th><th>Holds</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {recordings.map((r) => {
              const words = texts[r.id];
              const holds = [...r.what].filter(Boolean).join(" · ");
              return (
                <tr key={r.id} className={rec === r.id ? "on" : ""}>
                  <td><span className="log-paper-files">
                    {r.files.map((f, i) => <FileLink key={f.name} f={f} onOpen={() => onView(r.id, i)} />)}
                    {words && <button type="button" className="log-file" onClick={() => onView(r.id, r.files.length)} title={words}><MessageSquareText size={14} aria-hidden /><span>{r.files.length ? "Words" : "Message"}</span></button>}
                    {!r.files.length && !words && <span className="log-file log-file-off"><ClipboardList size={14} aria-hidden /><span>{typedAs(r)}</span></span>}
                  </span></td>
                  <td className="whitespace-nowrap"><b>{r.by ?? "—"}</b> <span className="text-muted tabnum">{timeOf(r.at)}</span></td>
                  <td className="tabnum whitespace-nowrap">{r.rows}{r.live.length < r.rows && <small className="text-bad-fg"> · {r.rows - r.live.length} voided</small>}</td>
                  <td className="log-paper-what" title={holds}>{holds}</td>
                  <td className="whitespace-nowrap">
                    <Button variant="ghost" size="sm" icon={LayoutList} aria-pressed={rec === r.id} onClick={() => onPick(r.id)} title="Show only this paper's rows">{rec === r.id ? "All rows" : "Its rows"}</Button>
                    {canFix && r.all.length > 0 && <IconButton icon={Ban} danger label="Void every row of this paper" title="Void all (kept, struck through, left out of the figures)" onClick={() => onVoid(r)} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
    </details>
  );
}

/** A recording's papers and words in the viewer, named by who recorded them and when. */
function ViewRecording({ recording, files, text, start, docked = false, onClose }: { recording?: Recording; files: RecordedFile[]; text?: string; start: number; docked?: boolean; onClose: () => void }) {
  const sub = recording ? `${recording.by ?? "—"} · ${timeOf(recording.at)} · ${recording.rows} row${recording.rows === 1 ? "" : "s"}` : undefined;
  return docked ? <PaperDock files={files} text={text} start={start} sub={sub} onClose={onClose} /> : <PaperViewer files={files} text={text} start={start} sub={sub} onClose={onClose} />;
}

const NO_MATCH = { title: "No row matches the filters", filtered: true };
type RowProps<T> = { rows: T[]; /** a period: each row says its day (#455) */ dated: boolean; files: Record<number, RecordedFile[]>; texts: Record<number, string>; onView: OnView; /** the recording whose paper is open: its rows are marked */ shownRec: number | null; canFix: boolean; empty: { title: string; filtered?: boolean }; onHistory: (h: { id: number; title: string }) => void; onChange: (c: Change) => void };

function VoidNote({ v }: { v: NonNullable<LogEntry["voided"]> }) {
  return <div className="log-void-note">Voided by {v.by ?? "—"} · {timeOf(v.at)}{v.reason ? ` — ${v.reason}` : ""}</div>;
}

function RowActions({ id, title, voided, canFix, fix, what, onHistory, onChange }: { id: number; title: string; voided: boolean; canFix: boolean; fix?: () => void; what: string; onHistory: RowProps<unknown>["onHistory"]; onChange: RowProps<unknown>["onChange"] }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <IconButton icon={History} title="History" label={`History of ${what}`} onClick={() => onHistory({ id, title })} />
      {canFix && !voided && fix && <IconButton icon={Pencil} title="Fix" label={`Fix ${what}`} onClick={fix} />}
      {canFix && (voided
        ? <IconButton icon={Undo2} title="Put back" label={`Put back ${what}`} onClick={() => onChange({ kind: "restore", ids: [id], what })} />
        : <IconButton icon={Ban} danger title="Void (kept, struck through, left out of the figures)" label={`Void ${what}`} onClick={() => onChange({ kind: "void", ids: [id], what })} />)}
    </span>
  );
}

/** The heads' sort and filter of the Log's tables (Beda 15-12: every table filters from its column heads). */
export const PROD_COLS: SheetCols<LogEntry> = {
  day: (e) => e.day, shift: (e) => e.shift, stage: (e) => e.stage, machine: (e) => e.machine, fg: (e) => e.fg, part: (e) => e.part,
  partsNo: (e) => e.partsNo, qty: (e) => e.qty, placed: (e) => e.placed, source: (e) => e.source,
};
export const EXTRA_COLS: SheetCols<LogEntry> = {
  day: (e) => e.day, shift: (e) => e.shift, line: (e) => e.line, stage: (e) => e.stage, machine: (e) => e.machine, part: (e) => e.part,
  kind: (e) => e.extra ?? "", qty: (e) => e.qty, mo: (e) => e.mo, source: (e) => e.source,
};

function ProductionTable({ rows: all, dated, files, texts, onView, shownRec, canFix, empty, onHistory, onChange, counted }: RowProps<LogEntry> & { counted?: Record<number, number> }) {
  const sheet = useSheet(all, PROD_COLS, "log.production");
  const rows = sheet.rows;
  return (
    <TableFrame card density="own" sheet={sheet}>
      <table className="table-cards erp-table grid-lines w-full border-collapse log-table">
        <thead>
          <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="shift" name="Shift" /><ColTh col="stage" name="Stage" /><ColTh col="machine" name="Machine" /><ColTh col="fg" name="FG · BOM" /><ColTh col="part" name="Part" /><ColTh col="partsNo" name="Parts #" title="The Parts # the paper wrote (the parts map's part numbers)" /><ColTh col="qty" name="Qty" title="Original paper quantity per part" /><ColTh col="placed" name="Placed on" /><ColTh col="source" name="Recorded from" /><th><span className="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow span={dated ? 11 : 10}><TableEmpty {...empty} /></EmptyRow>}
          {rows.map((e) => {
            const what = whatOf(e);
            return (
              <tr key={e.id} className={[e.voided && "log-voided", shownRec !== null && e.recording === shownRec && "log-paper-shown"].filter(Boolean).join(" ") || undefined}>
                {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                <td>{e.shift || "—"}</td>
                <td>{e.stage}</td>
                <td>{e.machine || "—"}</td>
                <td className="log-code"><span>{e.fg || "—"}</span>{e.bom && e.bom !== e.fg && <small>{e.bom}</small>}</td>
                <td className="log-wrap">{e.part || "—"}</td>
                <td className="tabnum log-wrap">{e.partsNo || "—"}</td>
                <td className="tabnum font-bold">{formatQty(e.qty)}{(counted || e.partsNo) && <small className="block text-brand-ink">{formatQty(counted ? counted[e.id] : recordedPieces(e))} pcs</small>}{e.changed && <IconTag kind="edited" className="ml-1" title="Fixed in the app: its history shows before and after" />}</td>
                <td className="log-code log-wrap">
                  {!e.placed ? <span className="text-muted">{e.voided ? "not counted" : "—"}</span>
                    : e.placedMo ? <a href={traceHref({ mo: e.placedMo, line: e.line })} className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? "The MO the engine counted it on" : "The engine flagged this row"}>{e.placed}</a>
                      : <span className={e.placedOk ? "" : "text-warn-fg"} title={e.placedOk ? undefined : "The engine flagged this row"}>{e.placed}</span>}
                  {e.voided && <VoidNote v={e.voided} />}
                </td>
                <td className="log-src"><Source e={e} files={files} texts={texts} onView={onView} />{e.by && <small>{e.by} · {timeOf(e.at)}</small>}</td>
                <td><RowActions id={e.id} title={`${e.day} ${e.shift} · ${e.stage} · ${e.fg}`} voided={!!e.voided} canFix={canFix} what={what} fix={() => onChange({ kind: "fix", row: e })} onHistory={onHistory} onChange={onChange} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableFrame>
  );
}

/** Extra work (ADR 0090): a paper's lines on no plan, kept with the paper; void / put back only (a wrong line is voided
 *  and sent again), in no figure. */
function ExtraTable({ rows: all, dated, files, texts, onView, shownRec, canFix, empty, onHistory, onChange }: RowProps<LogEntry>) {
  const sheet = useSheet(all, EXTRA_COLS, "log.extra");
  const rows = sheet.rows;
  return (
    <TableFrame card density="own" sheet={sheet}>
      <table className="table-cards erp-table grid-lines w-full border-collapse log-table">
        <caption className="sr-only">Extra work: lines on no plan, kept with their paper, counted in no plan figure</caption>
        <thead>
          <tr>{dated && <ColTh col="day" name="Day" />}<ColTh col="shift" name="Shift" /><ColTh col="line" name="Line" /><ColTh col="stage" name="Stage" /><ColTh col="machine" name="Machine" /><ColTh col="part" name="Item" /><ColTh col="kind" name="Kind" /><ColTh col="qty" name="Qty" /><ColTh col="mo" name="For MO" /><ColTh col="source" name="Recorded from" /><th><span className="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow span={dated ? 11 : 10}><TableEmpty {...empty} /></EmptyRow>}
          {rows.map((e) => {
            const what = `the extra work ${e.qty ?? ""} × ${e.part}`.trim();
            return (
              <tr key={e.id} className={[e.voided && "log-voided", shownRec !== null && e.recording === shownRec && "log-paper-shown"].filter(Boolean).join(" ") || undefined}>
                {dated && <td className="tabnum whitespace-nowrap">{formatDate(e.day)}</td>}
                <td>{e.shift || "—"}</td>
                <td>{e.line}</td>
                <td>{e.stage}</td>
                <td>{e.machine || "—"}</td>
                <td className="log-wrap">{e.part}{e.voided && <VoidNote v={e.voided} />}</td>
                <td>{e.extra}</td>
                <td className="tabnum font-bold">{formatQty(e.qty)}</td>
                <td className="log-code">{e.mo ? <a href={traceHref({ mo: e.mo, line: e.line })}>{e.mo}</a> : "—"}</td>
                <td className="log-src"><Source e={e} files={files} texts={texts} onView={onView} />{e.by && <small>{e.by} · {timeOf(e.at)}</small>}</td>
                <td><RowActions id={e.id} title={`${e.day} ${e.shift} · ${e.part} · Extra work`} voided={!!e.voided} canFix={canFix} what={what} onHistory={onHistory} onChange={onChange} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableFrame>
  );
}

const fixOf = (e: LogEntry): LogFix => ({ day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, qty: e.qty, mo: e.mo, bom: e.bom });
/** The lists a fix suggests from, as Record papers does (a datalist each). */
const SUGGESTED = ["machines", "fgs", "parts", "mos", "boms"] as const;

/** A change's review as the server answered it. */
type LogReviewed = Extract<Awaited<ReturnType<typeof reviewLog>>, { ok: true }>["data"];

/** Fix / void / put back: the form (a fix's fields, a void's reason), then the review (the MOs whose figures move), then
 *  Confirm. Nothing is written before Confirm; a review taken before someone else recorded is asked again. */
function ChangeModal({ change, onClose }: { change: Change; onClose: () => void }) {
  const router = useRouter();
  const [fix, setFix] = useState<LogFix | null>(change.kind === "fix" ? fixOf(change.row) : null);
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<LogReviewed | null>(null);
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // a fix or a reason typed and not saved: the popup's ways out ask first (#265)
  const typed = (change.kind === "fix" && JSON.stringify(fix) !== JSON.stringify(fixOf(change.row))) || reason.trim() !== "";
  const { guard, dialog: leaveDialog } = useLeaveGuard(typed && (change.kind === "fix" ? "The fix typed here" : "The reason typed here"));
  const [vocab, setVocab] = useState<IntakeVocab | null>(null);
  const formId = useId(), listId = (k: string) => `${formId}-${k}`;
  // the lists a fix picks from, fetched when the fix opens (Record papers' stages, machines, FGs, parts, MOs, BOMs)
  useEffect(() => { if (change.kind === "fix") void fixVocab().then((r) => setVocab(r.ok ? r.data : null)).catch(() => setVocab(null)); }, [change.kind]);
  const input: LogChange | null = change.kind === "fix" ? (fix && { kind: "fix", id: change.row.id, fix, anyway: [...anyway] }) : change.kind === "void" ? { kind: "void", ids: change.ids, reason } : { kind: "restore", ids: change.ids, anyway: [...anyway] };
  // a flagged row (already recorded, a possible re-read, its paper recorded again) needs its own tick (REC-3)
  const undecided = review?.flags.filter((f) => !anyway.has(f.id)).length ?? 0;
  const tick = (id: number, on: boolean) => setAnyway((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const title = change.kind === "fix" ? "Fix a production row" : change.kind === "void" ? `Void ${change.what}` : `Put back ${change.what}`;
  // an empty quantity is no quantity (never 0): the server says so, as for a row of Record papers (REC-4)
  const set = (k: keyof LogFix, v: string) => { setReview(null); setFix((f) => (f ? { ...f, [k]: k === "qty" ? (v === "" ? null : Number(v)) : v } : f)); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (!review) doReview(); else if (!undecided) doSave(); };

  const doReview = () => start(async () => {
    setError("");
    if (!input) return;
    const r = await reviewLog({ change: input }).catch(() => ({ ok: false as const, error: "The review could not be made: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  const doSave = () => review && input && start(async () => {
    setError("");
    const r = await saveLog({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) { onClose(); router.refresh(); return; }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });

  return (
    <Modal title={title} icon={change.kind === "void" ? Ban : change.kind === "fix" ? Pencil : Undo2} tone={change.kind === "void" ? "danger" : "brand"} busy={pending} onClose={() => guard(onClose)} width="max-w-2xl">
      {leaveDialog}
      <form id={formId} onSubmit={submit}>
      {fix && (
        <ModalSection title="The row">
          <div className="fix-grid">
            <label>Day<DateInput compact required value={fix.day} onChange={(e) => set("day", e.target.value)} /></label>
            <label>Shift<Select compact required value={fix.shift} onChange={(e) => set("shift", e.target.value)}>{SHIFT_NAMES.map((s) => <option key={s} value={s}>{s}</option>)}</Select></label>
            <label>Stage<Select compact required value={fix.stage} onChange={(e) => set("stage", e.target.value)}>
              <option value="">-</option>
              {(vocab?.stages ?? []).map((x) => <option key={x}>{x}</option>)}
              {fix.stage && !vocab?.stages.includes(fix.stage) && <option>{fix.stage}</option>}
            </Select></label>
            <label>Machine<input className="ctl" type="text" list={listId("machines")} required={fix.stage === "Cutting"} value={fix.machine} onChange={(e) => set("machine", e.target.value)} /></label>
            <label>FG<input className="ctl" type="text" list={listId("fgs")} value={fix.fg} onChange={(e) => set("fg", e.target.value)} /></label>
            <label>Part<input className="ctl" type="text" list={listId("parts")} required value={fix.part} onChange={(e) => set("part", e.target.value)} /></label>
            <label>Qty<input className="ctl tabnum" type="number" inputMode="numeric" min={1} step={1} required value={fix.qty ?? ""} onChange={(e) => set("qty", e.target.value)} /></label>
            <label>MO<input className="ctl" type="text" list={listId("mos")} value={fix.mo} onChange={(e) => set("mo", e.target.value)} placeholder="the engine picks" /></label>
            <label>BOM<input className="ctl" type="text" list={listId("boms")} value={fix.bom} onChange={(e) => set("bom", e.target.value)} /></label>
          </div>
          {vocab && SUGGESTED.map((l) => <datalist key={l} id={listId(l)}>{(vocab[l] ?? []).map((x) => <option key={x} value={x} />)}</datalist>)}
        </ModalSection>
      )}
      {change.kind !== "restore" && (
        <label className="fix-reason">{change.kind === "void" ? "Why is it voided?" : "Why (optional)"}
          <input className="ctl w-full" type="text" value={reason} onChange={(e) => { setReason(e.target.value); if (change.kind === "void") setReview(null); }} placeholder={change.kind === "void" ? "A paper read twice, a wrong day…" : "What was wrong"} maxLength={300} />
        </label>
      )}
      </form>
      {review && review.flags.length > 0 && (
        <ModalSection title={change.kind === "fix" ? "Already recorded" : "Recorded again since"} hint={change.kind === "fix" ? "The fixed row meets another row still counted. Tick it only if it should count twice." : "Each of these meets a row recorded while it was voided. Tick a row only if it should count twice."}>
          <ul className="grid gap-2 text-sm">
            {review.flags.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-center gap-2">
                <b>{f.what}</b>
                <span className="font-semibold text-warn-fg">{f.why.join(" · ")}</span>
                <Checkbox warn label={change.kind === "fix" ? "Save anyway" : "Put back anyway"} checked={anyway.has(f.id)} onChange={(e) => tick(f.id, e.target.checked)} />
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
