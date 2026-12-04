"use client";

import { Fragment, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, CheckCircle2, FileSpreadsheet, Loader2, Sparkles, Table2, Trash2, TriangleAlert } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { AiReadingCard } from "@/components/AiReadingCard";
import { ImportGuardNote } from "@/components/ImportGuardNote";
import { DailyCards } from "@/components/DailyLines";
import { SheetPreview, type SheetFocus } from "@/components/SheetPreview";
import { ITEMS, ITEM_NAME, stageItemError, type Item } from "@/lib/domain/constants";
import { LV_ITEM, LV_PRESS, LV_STAGE_LABEL } from "@/lib/domain/lv";
import { isPressItem } from "@/lib/domain/meterBox";
import { usdText } from "@/lib/domain/ai";
import type { PhotoOrder } from "@/lib/domain/photoOutput";
import type { ShiftHours } from "@/lib/domain/shifts";
import {
  DAILY_LV_STEPS, DAILY_TR_DEPTS, attendanceDeptLabel, attendanceHours, attendanceIssue, attendanceWarning, dailyLvIssue, dailyLvItem, dailyLvScope, dailyMoIssue, dailyTrDeptLabel,
  dailyTrIssue, dailyTrScope, lvItemChoiceLabel, matchDailyOrder,
  type DailyAttendance, type DailyLvOrder, type DailyLvRow, type DailyLvStep, type DailyRead, type DailyTrDept, type DailyTrRow,
} from "@/lib/domain/dailySheet";
import { placeDaily, retypeLine, setOff, stuckGids, type DailyGroup, type DailyGroupRow, type LineMark, type Placed } from "@/lib/domain/dailyGroups";
import { recordedOn, topUpLines, topUpWords, type DayRecordedRow, type PriorImport, type TopUp, type TopUpLine } from "@/lib/domain/importGuard";
import { saveDailySheet, type SheetSaveResult } from "@/app/tracker/sheetActions";
import { getDayRecorded } from "@/app/tracker/importGuardActions";
import { ShiftPicker, useShift } from "@/components/ShiftPicker";
import { recordShift } from "@/lib/domain/recordingSlot";


const DAILY_APP_STEPS = ["Opening the workbook", "Reading the lines"];
const DAILY_AI_STEPS = ["Opening the workbook", "Reading every sheet", "Matching the MOs and stages", "Checking what looks off"];
// The Plan Tracker's "Daily sheet" — the transformers' and the LV panels'
// alike: the plant's daily production report (Excel) uploaded, read into its
// lines — each MO's pieces per component (or part) and stage, and each
// department's attendance — checked here, and saved only on Save
// (app/tracker/sheetActions.ts), on the report's day, each line behind its
// own key and through the Floor's own rules. The lines read as cards, one per
// order (components/DailyLines.tsx); the "Excel sheet" tab draws the uploaded
// workbook itself, to check a line against (components/SheetPreview.tsx) — a
// card's "Row" opens it on that row. The app reads the report's own
// layout; "Check with AI" hands the workbook to the AI (Opus), which reads a
// layout the app does not know, says what looks wrong, and answers a
// question typed beside it (app/api/daily-sheet).
// A report is not counted twice (lib/domain/importGuard.ts): the popup says
// when this very file was saved from before, and a line only adds what its
// day does not already hold — "Add on top" is the one choice that does.

interface ReadAnswer {
  read: DailyRead;
  by: "app" | "ai";
  orders: { tr: PhotoOrder[]; lv: DailyLvOrder[] };
  rights: { tr: string[]; lv: string[]; attendance: string[] };
  todayISO: string;
  shiftHours: ShiftHours;
  aiOpen: boolean;
  costUsd: number;
  isAdmin?: boolean;
  /** The file by its bytes' hash, and the saves already made from it. */
  file?: { sha256: string; name: string; size: number; prior: PriorImport[] };
  /** What the Daily log holds on the day the popup opens on. */
  recorded?: { dayISO: string; rows: DayRecordedRow[] };
}

type Mark = LineMark;
type TrEdit = DailyTrRow & Mark & Placed;
type LvEdit = DailyLvRow & Mark & Placed;
type AttEdit = DailyAttendance & Mark;
type Tab = "TR" | "LV" | "ATT" | "NOTES" | "SHEET";

/** The line a row's band is read from: one still to be saved, else its first. */
const leadOf = <L extends Mark>(lines: readonly L[]): L => lines.find((l) => !l.saved) ?? lines[0];
/** The stages' short names, as the Plan Tracker heads them — for a phone's narrow columns. */
const TR_SHORT: Record<string, string> = { Cut: "Fab", Welding: "Weld", ShotBlast: "SHB", Painting: "Paint" };
const LV_SHORT: Record<string, string> = { Punching: "Punch", [LV_PRESS]: "Press", Bending: "Bend", Painting: "Paint" };
const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** `iconOnly`: the sheet icon alone, its name in the tooltip (the Plan Tracker's bar). */
export function DailySheetImport({ line = "TR", iconOnly = false }: { line?: "TR" | "LV"; iconOnly?: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const trList = useId();
  const lvList = useId();
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<"" | "app" | "ai">("");
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ReadAnswer | null>(null);
  const [tr, setTr] = useState<TrEdit[]>([]);
  const [lv, setLv] = useState<LvEdit[]>([]);
  const [att, setAtt] = useState<AttEdit[]>([]);
  const [day, setDay] = useState("");
  const [tab, setTab] = useState<Tab>(line === "LV" ? "LV" : "TR");
  // the orders shown under "Needs fixing" — as the report was read, and after each save
  const [fixIds, setFixIds] = useState<{ tr: Set<string>; lv: Set<string> }>({ tr: new Set(), lv: new Set() });
  // the uploaded sheet: opened on the first look, then kept; `focus` is the row a card asked for
  const [peek, setPeek] = useState(false);
  const [focus, setFocus] = useState<SheetFocus | null>(null);
  const [question, setQuestion] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  // what the Daily log already holds on the day shown; "add on top" of it; the row this popup's save made of the file
  const [recorded, setRecorded] = useState<{ dayISO: string; rows: DayRecordedRow[] } | null>(null);
  // the shift the lines go on: what the day holds is read on it alone (a night report is not the day shift's)
  const shift = useShift();
  const pickedShift = shift ? recordShift(shift) : undefined;
  const [onTop, setOnTop] = useState(false);
  const [importId, setImportId] = useState<number | null>(null);

  const orders = answer?.orders ?? { tr: [], lv: [] };
  const rights = answer?.rights ?? { tr: [], lv: [], attendance: [] };
  const hrs = answer?.shiftHours;
  const open = !!answer || !!reading || !!error;

  /** What the Daily log holds on a day — read again when the day changes and after a save. */
  async function loadRecorded(dayISO: string) {
    if (!dayISO) return;
    try {
      const rows = await getDayRecorded([dayISO]);
      setRecorded({ dayISO, rows });
    } catch {
      // the popup shows no figure; Save counts the day's pieces itself
    }
  }

  async function read(f: File, ai: boolean) {
    setError(null);
    setMsg(null);
    setReading(ai ? "ai" : "app");
    try {
      const fd = new FormData();
      fd.set("file", f);
      if (ai) {
        fd.set("ai", "1");
        if (question.trim()) fd.set("question", question.trim());
      }
      const res = await fetch("/api/daily-sheet", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as Partial<ReadAnswer> & { error?: string };
      if (!res.ok || !body.read) throw new Error(body.error || (res.status === 504 ? "The read took too long — try again." : `The sheet could not be read (error ${res.status}).`));
      const a = body as ReadAnswer;
      setAnswer(a);
      const trNew = placeDaily(a.read.tr, (r) => r.item, (r) => r.dept);
      const lvNew = placeDaily(a.read.lv.map((r) => {
        const o = matchDailyOrder(r.mo, a.orders.lv);
        // the AI's own part when it fits the order, else the app's match by name
        const item = r.item && o && (r.item === LV_ITEM ? o.parts.length === 0 : o.parts.includes(r.item)) ? r.item : dailyLvItem(r.part, o);
        return { ...r, item };
      }), (r) => r.part, (r) => r.step);
      setTr(trNew);
      setLv(lvNew);
      setFixIds({ tr: stuckGids(trNew, (r) => dailyTrIssue(r, a.orders.tr, a.rights.tr)), lv: stuckGids(lvNew, (r) => dailyLvIssue(r, a.orders.lv, a.rights.lv)) });
      // a file already saved from: its attendance would replace what the day holds now — left out until kept
      setAtt(a.file?.prior.length ? a.read.attendance.map((x) => ({ ...x, off: true })) : a.read.attendance);
      const openOn = ai && day ? day : a.read.sheetDate ?? a.todayISO;
      setDay(openOn);
      if (a.recorded?.dayISO === openOn) setRecorded(a.recorded);
      else void loadRecorded(openOn);
      // open on what has something to check: the line asked for, else the other, else attendance
      setTab((t) => (ai ? (a.read.notes.length ? "NOTES" : t) : line === "LV" ? (a.read.lv.length ? "LV" : a.read.tr.length ? "TR" : "ATT") : a.read.tr.length ? "TR" : a.read.lv.length ? "LV" : "ATT"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading("");
    }
  }

  function pick(files: FileList | null) {
    const f = files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!f) return;
    setFile(f);
    setAnswer(null);
    setPeek(false);
    setFocus(null);
    setQuestion("");
    setDay("");
    setRecorded(null);
    setOnTop(false);
    setImportId(null);
    void read(f, false);
  }

  function close() {
    if (saving || reading) return;
    setAnswer(null);
    setFile(null);
    setError(null);
    setMsg(null);
    setTr([]); setLv([]); setAtt([]);
    setDay("");
    setRecorded(null);
    setOnTop(false);
    setImportId(null);
    setPeek(false);
    setFocus(null);
  }

  /** The uploaded sheet, on the row a line was read from. */
  function jump(sheet: string, rowNum: number) {
    setPeek(true);
    setTab("SHEET");
    setFocus((f) => ({ sheet, row: rowNum, n: (f?.n ?? 0) + 1 }));
  }

  const trIssue = (r: TrEdit) => dailyTrIssue(r, orders.tr, rights.tr);
  const lvIssue = (r: LvEdit) => dailyLvIssue(r, orders.lv, rights.lv);
  const attIssue = (a: AttEdit) => attendanceIssue(a, rights.attendance);
  const live = <T extends Mark>(r: T) => !r.saved && !r.off;
  // a line refused on Save waits for an edit before it is sent again
  const fresh = <T extends Mark>(r: T) => live(r) && !r.error;
  const trReady = tr.filter((r) => fresh(r) && !trIssue(r));
  const lvReady = lv.filter((r) => fresh(r) && !lvIssue(r));
  const attReady = att.filter((a) => fresh(a) && !attIssue(a));
  const ready = trReady.length + lvReady.length + attReady.length;
  const blocked = [...tr, ...lv, ...att].filter((r) => live(r)).length - ready;

  // what each line adds once the day's own pieces are counted — the same rule Save holds (lib/domain/importGuard.ts)
  const dayRows = recorded && recorded.dayISO === day ? recorded.rows : null;
  const onDay = onTop ? "add" : "missing";
  const upLines: TopUpLine[] = !dayRows ? [] : [
    ...trReady.map((r) => ({ key: `tr:${r.key}`, scope: dailyTrScope(r, orders.tr, day)!, qty: r.qty })),
    ...lvReady.map((r) => ({ key: `lv:${r.key}`, scope: dailyLvScope(r, orders.lv, day)!, qty: r.qty })),
  ];
  const savedLines = [
    ...tr.filter((r) => r.saved).map((r) => ({ scope: dailyTrScope(r, orders.tr, day), qty: r.qty })),
    ...lv.filter((r) => r.saved).map((r) => ({ scope: dailyLvScope(r, orders.lv, day), qty: r.qty })),
  ].filter((d): d is Pick<TopUpLine, "scope" | "qty"> => d.scope !== null);
  const ups = dayRows ? topUpLines(upLines, savedLines, (sc) => recordedOn(dayRows, sc, pickedShift), onDay) : new Map<string, TopUp>();
  const heldN = upLines.filter((l) => (ups.get(l.key)?.held ?? 0) > 0).length;
  const fullN = upLines.filter((l) => (ups.get(l.key)?.held ?? 0) > 0 && ups.get(l.key)?.add === 0).length;
  const upWords = (key: string, qty: number) => topUpWords(qty, ups.get(key), onDay);
  // the lines Save adds something of — the ones the day already holds in full go with them, and add nothing
  const toSave = ready - fullN;
  const readyWords = fullN ? (toSave ? `${toSave} to save · ${fullN} already on the day` : "Nothing to add — every line is already on the Daily log for this day") : `${ready} ready`;

  // ---- the cards' edits: an order's MO and a row's band reach all their unsaved lines; a cell is one line
  const trMo = (g: DailyGroup<TrEdit>, mo: string) => setTr((rs) => rs.map((r) => (r.gid === g.id && !r.saved ? { ...r, mo, error: undefined } : r)));
  const lvMo = (g: DailyGroup<LvEdit>, mo: string) => setLv((rs) => rs.map((r) => (r.gid === g.id && !r.saved ? { ...r, mo, item: dailyLvItem(r.part, matchDailyOrder(mo, orders.lv)), error: undefined } : r)));
  const trBand = (row: DailyGroupRow<TrEdit>, item: Item) => setTr((rs) => rs.map((r) => (r.rid === row.id && !r.saved ? { ...r, item, error: undefined } : r)));
  const lvBand = (row: DailyGroupRow<LvEdit>, item: string) => setLv((rs) => rs.map((r) => (r.rid === row.id && !r.saved ? { ...r, item, error: undefined } : r)));
  function trQty(g: DailyGroup<TrEdit>, row: DailyGroupRow<TrEdit>, col: string, at: TrEdit | undefined, qty: number) {
    if (at) return setTr((rs) => rs.map((r) => (r.key === at.key ? retypeLine(r, qty) : r)));
    if (!(qty > 0)) return;
    // pieces typed where the report had none: a line of its own, on the card's order and the row's component
    const band = leadOf(row.lines);
    const add: TrEdit = { key: `add:${row.id}:${col}`, gid: g.id, rid: row.id, sheet: band.sheet, rowNum: band.rowNum, mo: leadOf(g.lines).mo, bom: band.bom, item: band.item, dept: col as DailyTrDept, qty: Math.trunc(qty) };
    setTr((rs) => (rs.some((r) => r.key === add.key) ? rs : [...rs, add]));
  }
  function lvQty(g: DailyGroup<LvEdit>, row: DailyGroupRow<LvEdit>, col: string, at: LvEdit | undefined, qty: number) {
    if (at) return setLv((rs) => rs.map((r) => (r.key === at.key ? retypeLine(r, qty) : r)));
    if (!(qty > 0)) return;
    const band = leadOf(row.lines);
    const add: LvEdit = { key: `add:${row.id}:${col}`, gid: g.id, rid: row.id, sheet: band.sheet, rowNum: band.rowNum, mo: leadOf(g.lines).mo, bom: band.bom, part: band.part, item: band.item, step: col as DailyLvStep, qty: Math.trunc(qty) };
    setLv((rs) => (rs.some((r) => r.key === add.key) ? rs : [...rs, add]));
  }
  const trOff = (ls: readonly TrEdit[], off: boolean) => { const keys = new Set(ls.map((l) => l.key)); setTr((rs) => rs.map((r) => (keys.has(r.key) ? setOff(r, off) : r))); };
  const lvOff = (ls: readonly LvEdit[], off: boolean) => { const keys = new Set(ls.map((l) => l.key)); setLv((rs) => rs.map((r) => (keys.has(r.key) ? setOff(r, off) : r))); };
  const editAtt = (key: string, p: Partial<AttEdit>) => setAtt((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, error: undefined } : r)));

  function save() {
    setMsg(null);
    startSave(async () => {
      const res = await saveDailySheet({
        dayISO: day,
        tr: trReady.map((r) => ({ key: r.key, mo: r.mo, item: r.item, dept: r.dept, qty: r.qty })),
        lv: lvReady.map((r) => ({ key: r.key, mo: r.mo, item: r.item, step: r.step, qty: r.qty })),
        attendance: attReady.map((a) => ({ key: a.key, dept: a.dept, roster: a.roster, present: a.present, absent: a.absent, overtime: a.overtime })),
        file: answer?.file ? { sha256: answer.file.sha256, name: answer.file.name, size: answer.file.size, importId } : undefined,
        onDay,
        shift: shift ?? undefined,
        // the lines already saved from this popup: part of the report's totals, already in the day's figures
        done: {
          tr: tr.filter((r) => r.saved).map((r) => ({ mo: r.mo, item: r.item, dept: r.dept, qty: r.qty })),
          lv: lv.filter((r) => r.saved).map((r) => ({ mo: r.mo, item: r.item, step: r.step, qty: r.qty })),
        },
      });
      if (res.error && res.results.length === 0) { setMsg({ ok: false, text: res.error }); return; }
      const byKey = new Map<string, SheetSaveResult>(res.results.map((x) => [x.key, x]));
      const apply = <T extends Mark & { key: string }>(rs: T[]) => rs.map((r) => {
        const x = byKey.get(r.key);
        return !x ? r : x.ok ? { ...r, saved: true, error: undefined } : { ...r, error: x.error };
      });
      const trNext = apply(tr), lvNext = apply(lv);
      setTr(trNext); setLv(lvNext); setAtt(apply);
      // what was refused moves up to "Needs fixing"; what was fixed and saved leaves it
      setFixIds({ tr: stuckGids(trNext, trIssue), lv: stuckGids(lvNext, lvIssue) });
      if (res.importId) setImportId(res.importId);
      // a line the day already held in full is on the log — nothing was added for it
      const inN = res.results.filter((x) => x.ok && x.added === 0).length;
      const okN = res.results.filter((x) => x.ok).length - inN;
      const badN = res.results.length - okN - inN;
      const already = inN ? ` ${inN} ${inN === 1 ? "was" : "were"} already on the day — nothing added.` : "";
      setMsg({ ok: badN === 0, text: (badN === 0 ? `${okN} line${okN === 1 ? "" : "s"} saved.` : `${okN} saved, ${badN} not — each says why.`) + already });
      void loadRecorded(day);
      if (okN > 0) router.refresh();
    });
  }

  const count = (rs: Mark[]) => rs.filter((r) => !r.off).length;
  const toFix = <T extends Mark>(rs: T[], issue: (r: T) => string | null) => rs.filter((r) => live(r) && (r.error ?? issue(r))).length;
  const tabs: { id: Tab; label: string; n?: number; fix?: number }[] = [
    { id: "TR", label: "Transformers", n: count(tr), fix: toFix(tr, trIssue) },
    { id: "LV", label: "LV panels & meter boxes", n: count(lv), fix: toFix(lv, lvIssue) },
    { id: "ATT", label: "Attendance", n: count(att), fix: toFix(att, attIssue) },
    { id: "NOTES", label: answer?.by === "ai" ? "AI notes" : "Notes", n: answer?.read.notes.length ?? 0 },
    ...(file ? [{ id: "SHEET" as const, label: "Excel sheet" }] : []),
  ];
  const dis = (r: Mark) => !!r.saved || saving;

  /** The line's status cell: saved, its remove / keep toggle. */
  const endCell = (r: Mark & { key: string }, toggle: () => void) => (
    <td className="p-1.5 text-center">
      {r.saved
        ? <CheckCircle2 size={16} className="inline text-ok-fg" aria-label="Saved" />
        : <button type="button" className="icon-btn" disabled={saving} onClick={toggle} aria-label={r.off ? "Keep the line" : "Leave the line out"} title={r.off ? "Keep the line" : "Leave the line out"}><Trash2 size={14} aria-hidden /></button>}
    </td>
  );
  const issueRow = (cols: number, r: Mark, issue: string | null, warn?: string | null) => (issue || warn) && !r.saved && !r.off ? (
    <tr className="dm-why-row"><td colSpan={cols} className="cell-panel px-2 pb-2 pt-0 text-xs">
      {issue && <span className="dm-why"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> <span>{issue}</span></span>}
      {warn && <span className="dm-why dm-why-soft"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> <span>{warn}</span></span>}
    </td></tr>
  ) : null;

  return (
    <>
      <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" className="hidden" onChange={(e) => pick(e.target.files)} aria-hidden tabIndex={-1} />
      <button
        type="button"
        className={`btn btn-secondary btn-sm whitespace-nowrap ${iconOnly ? "!px-2" : ""}`}
        onClick={() => fileRef.current?.click()}
        disabled={!!reading}
        title="Upload the daily production report (Excel) — production of both lines and attendance; you check the lines, then save"
      >
        {reading && !answer ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileSpreadsheet size={14} aria-hidden />}
        <span className={iconOnly ? "sr-only" : "max-sm:sr-only"}>Daily sheet</span>
      </button>

      {open && (
        <Modal title={`Daily report${file ? ` — ${file.name}` : ""}`} icon={FileSpreadsheet} tone="ai" width="max-w-[min(1300px,96vw)]" busy={saving || !!reading} focusField={false} onClose={close}>
          {reading && !answer && (
            <AiReadingCard
              title={reading === "ai" ? "The AI is reading your daily report" : "Reading your daily report"}
              subject={file?.name}
              steps={reading === "ai" ? DAILY_AI_STEPS : DAILY_APP_STEPS}
              stepSeconds={reading === "ai" ? 6 : 2}
              hint={reading === "ai" ? "Usually under a minute. It will point out anything that looks off." : "Just a few seconds."}
            />
          )}
          {error && <p role="alert" className="mb-2 text-sm font-semibold text-bad-fg">{error}</p>}
          {reading === "ai" && answer && <div className="mb-3"><AiReadingCard compact title="The AI is going over the whole report" subject={question.trim() ? `and your question` : undefined} steps={DAILY_AI_STEPS} stepSeconds={6} /></div>}
          {answer && hrs && (
            <div className="flex flex-col gap-3 lg:h-[68dvh]">
              {/* the day and how the report is read */}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="flex items-center gap-1.5 font-semibold">Day
                  <input type="date" className={`ctl ${day ? "" : "border-bad-fg"}`} value={day} max={answer.todayISO} onChange={(e) => { setDay(e.target.value); void loadRecorded(e.target.value); }} disabled={saving} />
                </label>
                <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${answer.by === "ai" ? "bg-brand-light text-brand-ink" : "bg-surface-2 text-muted"}`}>
                  {answer.by === "ai" ? <Bot size={12} aria-hidden /> : <FileSpreadsheet size={12} aria-hidden />}
                  {answer.by === "ai" ? `Read by the AI · ${usdText(answer.costUsd)}` : "Read by the app"}
                </span>
                {answer.aiOpen && file && (
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 max-sm:basis-full sm:justify-end">
                    <input className="ctl min-w-0 flex-1 sm:max-w-xs" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask the AI anything about this report (optional)…" disabled={!!reading || saving} aria-label="Question for the AI" maxLength={1000} />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void read(file, true)} disabled={!!reading || saving} title="The AI (Opus) reads the whole workbook, says what looks wrong and answers your question — its read replaces the lines below">
                      {reading === "ai" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Sparkles size={14} aria-hidden />} {reading === "ai" ? "Reading…" : "Check with AI"}
                    </button>
                    {answer.by === "ai" && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void read(file, false)} disabled={!!reading || saving}>App&apos;s read</button>}
                  </div>
                )}
              </div>

              <ImportGuardNote files={answer.file ? [{ prior: answer.file.prior }] : []} what="report" held={heldN} full={fullN} onTop={onTop} setOnTop={setOnTop} isAdmin={!!answer.isAdmin} busy={saving}>
                {!!answer.file?.prior.length && att.length > 0 && <p>Its attendance lines are left out — keep one (on the Attendance tab) to replace that department&apos;s day.</p>}
              </ImportGuardNote>

              <div className="flex gap-1 border-b max-sm:overflow-x-auto sm:flex-wrap" role="tablist">
                {tabs.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { if (t.id === "SHEET") setPeek(true); setTab(t.id); }} className={`-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-1.5 text-sm font-semibold ${tab === t.id ? "border-brand text-brand-ink" : "border-transparent text-muted hover:text-foreground"} ${t.id === "SHEET" ? "sm:ms-auto" : ""}`}>
                    {t.id === "SHEET" && <Table2 size={14} aria-hidden />}
                    {t.label}
                    {t.n !== undefined && <span className="tabnum text-xs font-normal">({t.n})</span>}
                    {!!t.fix && <span className="dm-tab-fix tabnum" title={`${t.fix} line${t.fix === 1 ? "" : "s"} to fix`}><TriangleAlert size={10} aria-hidden /> {t.fix}<span className="sr-only"> to fix</span></span>}
                  </button>
                ))}
              </div>

              {/* the uploaded workbook itself — opened on the first look, then kept while the popup is open */}
              {peek && file && (
                <div className={tab === "SHEET" ? "flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border max-lg:h-[62dvh]" : "hidden"}>
                  <SheetPreview file={file} focus={focus} shown={tab === "SHEET"} />
                </div>
              )}

              <div className={tab === "SHEET" ? "hidden" : "min-h-0 flex-1 overflow-auto rounded-lg border"}>
                <datalist id={lvList}>{orders.lv.map((o) => <option key={o.mo} value={o.mo} label={o.bom} />)}</datalist>
                <datalist id={trList}>{orders.tr.map((o) => <option key={o.mo} value={o.mo} label={o.bom} />)}</datalist>
                {tab === "TR" && (
                  <DailyCards<TrEdit>
                    lines={tr} fixIds={fixIds.tr} noun="transformer" empty="No transformer lines in this report." orders={orders.tr} listId={trList}
                    bandHead="Component" cols={DAILY_TR_DEPTS} colLabel={dailyTrDeptLabel} colShort={(c) => TR_SHORT[c] ?? "Dlvd"} colOf={(r) => r.dept} records={(c) => rights.tr.includes(c)}
                    moIssue={(mo) => dailyMoIssue(mo, orders.tr, "transformer")} lineIssue={trIssue}
                    blocked={(row, col) => stageItemError(col, leadOf(row.lines).item) ?? (rights.tr.includes(col) ? null : `You do not record ${dailyTrDeptLabel(col)}.`)}
                    rowName={(row) => { const it = leadOf(row.lines).item; return `${it} ${ITEM_NAME[it]}`; }}
                    rowHead={(row, off) => (
                      <select className="ctl dm-band-pick" value={leadOf(row.lines).item} disabled={off} aria-label="Component" onChange={(e) => trBand(row, e.target.value as Item)}>
                        {ITEMS.map((it) => <option key={it} value={it}>{it} · {ITEM_NAME[it]}</option>)}
                      </select>
                    )}
                    lineNote={(l) => upWords(`tr:${l.key}`, l.qty)}
                    saving={saving} onMo={trMo} onQty={trQty} onOff={trOff} onJump={file ? jump : undefined}
                  />
                )}

                {tab === "LV" && (
                  <DailyCards<LvEdit>
                    lines={lv} fixIds={fixIds.lv} noun="LV" empty="No LV lines in this report." orders={orders.lv} listId={lvList}
                    bandHead="Part" cols={DAILY_LV_STEPS} colLabel={(c) => LV_STAGE_LABEL[c as DailyLvStep]} colShort={(c) => LV_SHORT[c] ?? c} colOf={(r) => r.step} records={(c) => rights.lv.includes(c)}
                    moIssue={(mo) => dailyMoIssue(mo, orders.lv, "LV")} lineIssue={lvIssue}
                    blocked={(row, col) => {
                      const item = leadOf(row.lines).item;
                      if (col === LV_PRESS && item && !isPressItem(item)) return "Only a meter box's Box assy and Bottom cover assy are pressed.";
                      return rights.lv.includes(col) ? null : `You do not record ${LV_STAGE_LABEL[col as DailyLvStep]}.`;
                    }}
                    orderNote={(o) => ((o as DailyLvOrder).parts.length ? " · by parts" : "")}
                    rowName={(row) => { const l = leadOf(row.lines); return l.part && !sameText(l.part, l.mo) ? l.part : l.item ? lvItemChoiceLabel(l.item) : "Part"; }}
                    rowHead={(row, off) => {
                      const l = leadOf(row.lines);
                      const o = matchDailyOrder(l.mo, orders.lv);
                      const choices = o ? (o.parts.length ? o.parts : [LV_ITEM]) : [];
                      // the part as the report names it; the MO repeated there is the panel as a whole
                      const name = l.part && !(o && sameText(l.part, l.mo)) ? l.part : "";
                      const pick = choices.length > 1 || (choices.length === 1 && l.item !== choices[0]);
                      return (
                        <div className="dm-part">
                          {name && <span className="dm-part-name" dir="auto" title={name}>{name}</span>}
                          {pick ? (
                            <select className={`ctl dm-band-pick ${l.item ? "" : "dm-ctl-warn"}`} value={l.item} disabled={off} aria-label="Part" onChange={(e) => lvBand(row, e.target.value)}>
                              <option value="">— pick the part —</option>
                              {choices.map((it) => <option key={it} value={it}>{lvItemChoiceLabel(it)}</option>)}
                            </select>
                          ) : !name ? <span className="dm-part-name">{choices.length ? lvItemChoiceLabel(choices[0]) : "—"}</span> : null}
                        </div>
                      );
                    }}
                    lineNote={(l) => upWords(`lv:${l.key}`, l.qty)}
                    saving={saving} onMo={lvMo} onQty={lvQty} onOff={lvOff} onJump={file ? jump : undefined}
                  />
                )}

                {tab === "ATT" && (
                  <div className="flex flex-col">
                    <div className="flex flex-wrap items-center gap-2 border-b bg-surface-2/60 p-2 text-xs">
                      <span className="text-muted">Man-hours = present × {hrs.short} h + overtime people × {hrs.overtime} h (Settings). Saved as the department&apos;s day on Shifts — a day typed there before is replaced.</span>
                    </div>
                    {att.length === 0 ? <p className="p-4 text-sm text-muted">No attendance in this report.</p> : (
                      <table className="w-full border-collapse text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                          <tr><th className="p-2 !text-left">On the sheet</th><th className="p-2 !text-left">Department</th><th className="p-2 text-right">Roster</th><th className="p-2 text-right">Present</th><th className="p-2 text-right">Absent</th><th className="p-2 text-right">Overtime</th><th className="p-2 text-right">Man-hours</th><th className="w-10 p-2"><span className="sr-only">Leave out</span></th></tr>
                        </thead>
                        <tbody>
                          {att.map((a) => {
                            const issue = a.error ?? attIssue(a);
                            const mh = attendanceHours(a, hrs.short, hrs.overtime).hours;
                            const num = (k: "roster" | "present" | "absent" | "overtime", nullable: boolean) => (
                              <td className="p-1.5 text-right"><input type="number" min={0} step={1} inputMode="numeric" className="ctl w-16 text-right tabnum" value={a[k] ?? ""} disabled={dis(a) || a.off} aria-label={k}
                                onChange={(e) => editAtt(a.key, { [k]: e.target.value === "" ? (nullable ? null : 0) : Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} /></td>
                            );
                            return (
                              <Fragment key={a.key}>
                                <tr className={`border-t align-top ${a.saved ? "bg-ok-bg/40" : a.off ? "opacity-40" : ""}`}>
                                  <td className="p-1.5 !text-left">
                                    <span className="font-semibold">{a.label}</span> <span className="text-xs text-muted">{a.line}</span>
                                    {file && a.rowNum > 0 && <button type="button" className="dm-jump tabnum ms-2 align-middle" onClick={() => jump(a.sheet, a.rowNum)} title={`Open the sheet${a.sheet ? ` "${a.sheet}"` : ""} on this row`}><Table2 size={12} aria-hidden /> Row {a.rowNum}</button>}
                                  </td>
                                  <td className="p-1.5">
                                    <select className={`ctl ${a.dept ? "" : "dm-ctl-warn"}`} value={a.dept} disabled={dis(a) || a.off} aria-label="Department" onChange={(e) => editAtt(a.key, { dept: e.target.value as AttEdit["dept"] })}>
                                      <option value="">— none —</option>
                                      {(a.line === "LV" ? ["Punching", "Bending", "PaintingLV"] : ["Cut", "Welding", "ShotBlast", "Painting"]).map((d) => <option key={d} value={d}>{attendanceDeptLabel(d)}</option>)}
                                    </select>
                                  </td>
                                  {num("roster", true)}{num("present", false)}{num("absent", true)}{num("overtime", false)}
                                  <td className="p-1.5 text-right font-semibold tabnum">{mh}</td>
                                  {endCell(a, () => editAtt(a.key, { off: !a.off }))}
                                </tr>
                                {issueRow(8, a, issue, attendanceWarning(a))}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {tab === "NOTES" && (
                  answer.read.notes.length === 0
                    ? <p className="flex items-center gap-2 p-4 text-sm text-muted">{answer.by === "ai" ? <><CheckCircle2 size={16} aria-hidden className="text-ok-fg" />All good — the AI found nothing to point out.</> : "Everything on the sheet was read. Want a second pair of eyes? Press Check with AI — you can ask it a question too."}</p>
                    : (
                      <div className="flex gap-2.5 items-start p-4">
                        <span className="tone-tile tone-tile-sm ai-tone-tile" aria-hidden>{answer.by === "ai" ? <Bot size={15} /> : <FileSpreadsheet size={15} />}</span>
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="text-sm font-semibold">{answer.by === "ai" ? `The AI spotted ${answer.read.notes.length === 1 ? "one thing" : `${answer.read.notes.length} things`} worth a look:` : "A few things to check:"}</p>
                          <ol className="space-y-1.5">
                            {answer.read.notes.map((n, i) => (
                              <li key={i} className="ai-note" dir="auto"><span className="ai-note-num" aria-hidden>{i + 1}</span><span className="min-w-0">{n}</span></li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    )
                )}
              </div>
            </div>
          )}

          <ModalActions start={answer ? <span className={`text-xs ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`} role="status">{msg ? msg.text : `${readyWords}${blocked ? ` · ${blocked} to fix` : ""}`}</span> : undefined}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={close} disabled={saving || !!reading}>{[...tr, ...lv, ...att].some((r) => r.saved) ? "Done" : "Cancel"}</button>
            {answer && <ShiftPicker />}
            {answer && (
              <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || !!reading || toSave === 0 || !day}>
                {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Save {toSave || ""} line{toSave === 1 ? "" : "s"}
              </button>
            )}
          </ModalActions>
        </Modal>
      )}
    </>
  );
}
