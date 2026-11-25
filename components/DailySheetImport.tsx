"use client";

import { Fragment, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, CheckCircle2, FileSpreadsheet, Loader2, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { AiReadingCard } from "@/components/AiReadingCard";
import { ImportGuardNote } from "@/components/ImportGuardNote";
import { ITEMS, ITEM_NAME, type Item } from "@/lib/domain/constants";
import { LV_ITEM, LV_STAGE_LABEL } from "@/lib/domain/lv";
import { usdText } from "@/lib/domain/ai";
import type { PhotoOrder } from "@/lib/domain/photoOutput";
import type { ShiftHours } from "@/lib/domain/shifts";
import {
  DAILY_LV_STEPS, DAILY_TR_DEPTS, attendanceDeptLabel, attendanceHours, attendanceIssue, attendanceWarning, dailyLvIssue, dailyLvItem, dailyLvScope, dailyTrDeptLabel,
  dailyTrIssue, dailyTrScope, lvItemChoiceLabel, matchDailyOrder,
  type DailyAttendance, type DailyLvOrder, type DailyLvRow, type DailyRead, type DailyTrRow,
} from "@/lib/domain/dailySheet";
import { recordedOn, topUpLines, topUpWords, type DayRecordedRow, type PriorImport, type TopUp, type TopUpLine } from "@/lib/domain/importGuard";
import { saveDailySheet, type SheetSaveResult } from "@/app/tracker/sheetActions";
import { getDayRecorded } from "@/app/tracker/importGuardActions";


const DAILY_APP_STEPS = ["Opening the workbook", "Reading the lines"];
const DAILY_AI_STEPS = ["Opening the workbook", "Reading every sheet", "Matching the MOs and stages", "Checking what looks off"];
// The Plan Tracker's "Daily sheet" — the transformers' and the LV panels'
// alike: the plant's daily production report (Excel) uploaded, read into its
// lines — each MO's pieces per component (or part) and stage, and each
// department's attendance — checked here, and saved only on Save
// (app/tracker/sheetActions.ts), on the report's day, each line behind its
// own key and through the Floor's own rules. The app reads the report's own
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

type Mark = { saved?: boolean; error?: string; off?: boolean };
type TrEdit = DailyTrRow & Mark;
type LvEdit = DailyLvRow & Mark;
type AttEdit = DailyAttendance & Mark;
type Tab = "TR" | "LV" | "ATT" | "NOTES";

const MATCH = { ok: "border-ok-fg bg-ok-bg text-ok-fg", none: "border-bad-fg bg-bad-bg text-bad-fg" };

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
  const [question, setQuestion] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  // what the Daily log already holds on the day shown; "add on top" of it; the row this popup's save made of the file
  const [recorded, setRecorded] = useState<{ dayISO: string; rows: DayRecordedRow[] } | null>(null);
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
      setTr(a.read.tr);
      setLv(a.read.lv.map((r) => {
        const o = matchDailyOrder(r.mo, a.orders.lv);
        // the AI's own part when it fits the order, else the app's match by name
        const item = r.item && o && (r.item === LV_ITEM ? o.parts.length === 0 : o.parts.includes(r.item)) ? r.item : dailyLvItem(r.part, o);
        return { ...r, item };
      }));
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
  const ups = dayRows ? topUpLines(upLines, savedLines, (sc) => recordedOn(dayRows, sc), onDay) : new Map<string, TopUp>();
  const heldN = upLines.filter((l) => (ups.get(l.key)?.held ?? 0) > 0).length;
  const fullN = upLines.filter((l) => (ups.get(l.key)?.held ?? 0) > 0 && ups.get(l.key)?.add === 0).length;
  const upWords = (key: string, qty: number) => topUpWords(qty, ups.get(key), onDay);
  // the lines Save adds something of — the ones the day already holds in full go with them, and add nothing
  const toSave = ready - fullN;
  const readyWords = fullN ? (toSave ? `${toSave} to save · ${fullN} already on the day` : "Nothing to add — every line is already on the Daily log for this day") : `${ready} ready`;

  const editTr = (key: string, p: Partial<TrEdit>) => setTr((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, error: undefined } : r)));
  const editLv = (key: string, p: Partial<LvEdit>) => setLv((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, error: undefined } : r)));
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
      setTr(apply); setLv(apply); setAtt(apply);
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
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "TR", label: "Transformers", n: count(tr) },
    { id: "LV", label: "LV panels & meter boxes", n: count(lv) },
    { id: "ATT", label: "Attendance", n: count(att) },
    { id: "NOTES", label: answer?.by === "ai" ? "AI notes" : "Notes", n: answer?.read.notes.length ?? 0 },
  ];
  const lvOrderOf = useMemo(() => new Map(orders.lv.map((o) => [o.mo, o])), [orders.lv]);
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
    <tr><td colSpan={cols} className="px-2 pb-2 pt-0 !text-left text-xs">
      {issue && <span className="flex items-start gap-1 font-semibold text-bad-fg"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> {issue}</span>}
      {warn && <span className="flex items-start gap-1 text-warn-fg"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> {warn}</span>}
    </td></tr>
  ) : null;
  const where = (r: { sheet: string; rowNum: number }) => <span className="text-xs text-muted tabnum" title={r.sheet}>{r.rowNum ? `#${r.rowNum}` : "—"}</span>;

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
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:justify-end">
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

              <div className="flex flex-wrap gap-1 border-b" role="tablist">
                {tabs.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`-mb-px border-b-2 px-3 py-1.5 text-sm font-semibold ${tab === t.id ? "border-brand text-brand-ink" : "border-transparent text-muted hover:text-foreground"}`}>
                    {t.label} <span className="tabnum text-xs font-normal">({t.n})</span>
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
                <datalist id={lvList}>{orders.lv.map((o) => <option key={o.mo} value={o.mo} label={o.bom} />)}</datalist>
                <datalist id={trList}>{orders.tr.map((o) => <option key={o.mo} value={o.mo} label={o.bom} />)}</datalist>
                {tab === "TR" && (
                  tr.length === 0 ? <p className="p-4 text-sm text-muted">No transformer lines in this report.</p> : (
                    <table className="w-full border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                        <tr><th className="p-2">Row</th><th className="p-2 !text-left">MO</th><th className="p-2 !text-left">Component</th><th className="p-2 !text-left">Stage</th><th className="p-2 text-right">Pieces</th><th className="w-10 p-2"><span className="sr-only">Leave out</span></th></tr>
                      </thead>
                      <tbody>
                        {tr.map((r) => {
                          const o = matchDailyOrder(r.mo, orders.tr);
                          const issue = r.error ?? trIssue(r);
                          return (
                            <Fragment key={r.key}>
                              <tr className={`border-t align-top ${r.saved ? "bg-ok-bg/40" : r.off ? "opacity-40" : ""}`}>
                                <td className="p-1.5 text-center">{where(r)}</td>
                                <td className="p-1.5 !text-left">
                                  <input list={trList} className={`ctl w-full min-w-[10rem] font-semibold tabnum ${r.saved ? "" : o ? MATCH.ok : MATCH.none}`} value={r.mo} disabled={dis(r) || r.off} aria-label="MO" onChange={(e) => editTr(r.key, { mo: e.target.value })} />
                                  {o && <div className="mt-0.5 text-xs text-muted">{o.bom} · {o.required} pcs{o.onHold ? " · on hold" : ""}</div>}
                                </td>
                                <td className="p-1.5">
                                  <select className="ctl" value={r.item} disabled={dis(r) || r.off} aria-label="Component" onChange={(e) => editTr(r.key, { item: e.target.value as Item })}>
                                    {ITEMS.map((it) => <option key={it} value={it}>{it} · {ITEM_NAME[it]}</option>)}
                                  </select>
                                </td>
                                <td className="p-1.5">
                                  <select className="ctl" value={r.dept} disabled={dis(r) || r.off} aria-label="Stage" onChange={(e) => editTr(r.key, { dept: e.target.value as DailyTrRow["dept"] })}>
                                    {DAILY_TR_DEPTS.map((d) => <option key={d} value={d}>{dailyTrDeptLabel(d)}</option>)}
                                  </select>
                                </td>
                                <td className="p-1.5 text-right"><input type="number" min={1} step={1} inputMode="numeric" className="ctl w-20 text-right tabnum" value={r.qty || ""} disabled={dis(r) || r.off} aria-label="Pieces" onChange={(e) => editTr(r.key, { qty: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} /></td>
                                {endCell(r, () => editTr(r.key, { off: !r.off }))}
                              </tr>
                              {issueRow(6, r, issue, upWords(`tr:${r.key}`, r.qty))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  )
                )}

                {tab === "LV" && (
                  lv.length === 0 ? <p className="p-4 text-sm text-muted">No LV lines in this report.</p> : (
                    <table className="w-full border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                        <tr><th className="p-2">Row</th><th className="p-2 !text-left">MO</th><th className="p-2 !text-left max-md:hidden">On the sheet</th><th className="p-2 !text-left">Part</th><th className="p-2 !text-left">Stage</th><th className="p-2 text-right">Pieces</th><th className="w-10 p-2"><span className="sr-only">Leave out</span></th></tr>
                      </thead>
                      <tbody>
                        {lv.map((r) => {
                          const o = matchDailyOrder(r.mo, orders.lv);
                          const own = o ? lvOrderOf.get(o.mo) : null;
                          const choices = own ? (own.parts.length ? own.parts : [LV_ITEM]) : [];
                          const issue = r.error ?? lvIssue(r);
                          return (
                            <Fragment key={r.key}>
                              <tr className={`border-t align-top ${r.saved ? "bg-ok-bg/40" : r.off ? "opacity-40" : ""}`}>
                                <td className="p-1.5 text-center">{where(r)}</td>
                                <td className="p-1.5 !text-left">
                                  <input list={lvList} className={`ctl w-full min-w-[10rem] font-semibold tabnum ${r.saved ? "" : o ? MATCH.ok : MATCH.none}`} value={r.mo} disabled={dis(r) || r.off} aria-label="MO"
                                    onChange={(e) => { const mo = e.target.value; editLv(r.key, { mo, item: dailyLvItem(r.part, matchDailyOrder(mo, orders.lv)) }); }} />
                                  {o && <div className="mt-0.5 text-xs text-muted">{o.bom} · {o.required} pcs{own?.parts.length ? " · by parts" : ""}{o.onHold ? " · on hold" : ""}</div>}
                                </td>
                                <td className="p-1.5 !text-left text-xs text-muted max-md:hidden">{r.part || "—"}</td>
                                <td className="p-1.5">
                                  <select className={`ctl ${r.item ? "" : "border-bad-fg"}`} value={r.item} disabled={dis(r) || r.off || !choices.length} aria-label="Part" onChange={(e) => editLv(r.key, { item: e.target.value })}>
                                    <option value="">— pick —</option>
                                    {choices.map((it) => <option key={it} value={it}>{lvItemChoiceLabel(it)}</option>)}
                                  </select>
                                </td>
                                <td className="p-1.5">
                                  <select className="ctl" value={r.step} disabled={dis(r) || r.off} aria-label="Stage" onChange={(e) => editLv(r.key, { step: e.target.value as DailyLvRow["step"] })}>
                                    {DAILY_LV_STEPS.map((s) => <option key={s} value={s}>{LV_STAGE_LABEL[s]}</option>)}
                                  </select>
                                </td>
                                <td className="p-1.5 text-right"><input type="number" min={1} step={1} inputMode="numeric" className="ctl w-20 text-right tabnum" value={r.qty || ""} disabled={dis(r) || r.off} aria-label="Pieces" onChange={(e) => editLv(r.key, { qty: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} /></td>
                                {endCell(r, () => editLv(r.key, { off: !r.off }))}
                              </tr>
                              {issueRow(7, r, issue, upWords(`lv:${r.key}`, r.qty))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  )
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
                                  <td className="p-1.5 !text-left"><span className="font-semibold">{a.label}</span> <span className="text-xs text-muted">{a.line}</span></td>
                                  <td className="p-1.5">
                                    <select className={`ctl ${a.dept ? "" : "border-bad-fg"}`} value={a.dept} disabled={dis(a) || a.off} aria-label="Department" onChange={(e) => editAtt(a.key, { dept: e.target.value as AttEdit["dept"] })}>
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
