"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Expand, FileText, FileUp, Image as ImageIcon, Trash2, Plus, X } from "lucide-react";
import { PhotoViewer } from "@/components/PhotoViewer";
import { Modal, ModalActions } from "@/components/Modal";
import { DateInput, Select, Checkbox, Segmented } from "@/components/primitives";
import { TableFrame } from "@/components/DataTable";
import { useLeaveGuard } from "@/components/useUnsaved";
import { AiReadingCard } from "@/components/AiReadingCard";
import { usdText } from "@/lib/domain/ai";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";
import { fileSha256 } from "@/lib/fileHash";
import { PAPER_PHOTO_QUALITY, PAPER_PHOTO_SIDE, shrinkPhoto } from "@/lib/photoShrink";
import { expectedPapersOf, recordIntake } from "@/app/report/intakeActions";
import type { IntakeStageChecks, PaperChip } from "@/lib/tracking/paperChecks";
import { AHEAD_MAX, ATT_NUMS, SHIFT_START, aheadStops, attIssues, factoryNow, flagStops, logIssues, shiftDay, type AttDraft, type FactoryNow, type IntakeVocab, type LogDraft, type PaperFlags, type RowFlag, type ShiftName } from "@/lib/tracking/intake";
import { partNos, paperPieces } from "@/lib/domain/rules/partNumbers";
import { Badge, badgeClass } from "@/components/Badge";

function PartTotal({ row }: { row: LogDraft }) {
  const numbers = partNos(row.partsNo);
  if (!numbers?.length || !row.qty) return null;
  return <small className="text-brand-ink font-semibold tabnum">{numbers.length} × {row.qty} = {paperPieces(row.qty, numbers)} pcs</small>;
}

// The production report's "Read papers" (Beda 09-12): photos, Excel files or PDFs go to the AI, which reads the
// production and the attendance on them; every row comes back here for review: fix, remove or add rows, then
// Confirm records them (app/report/intakeActions.ts) and the report is recomputed. Nothing is recorded before Confirm.
// The day and shift are picked inside this popup (Beda 09-12: the shift picker lives only in the popup).

interface FileRead { name: string; kind: string; rows: number; note: string; error: string | null; sha256: string; seal: string; size: number; prior: PriorImport[] }
interface Answer { files: FileRead[]; log: LogDraft[]; att: AttDraft[]; flags: PaperFlags; vocab: IntakeVocab; todayISO: string; costUsd: number }
type Row<T> = T & { key: number };

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf,.xlsx,.xlsm,.xls,.csv";
const MAX_FILES = 20; // as app/api/report/read takes
const fits = (f: File) => /^image\/(jpeg|png|webp)$/.test(f.type) || /\.(pdf|xlsx|xlsm|xls|csv)$/i.test(f.name);
let seq = 0;

function base64Of(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function payloadOf(f: File) {
  const isPhoto = f.type.startsWith("image/");
  const [sha256, data] = await Promise.all([fileSha256(f), isPhoto ? shrinkPhoto(f, PAPER_PHOTO_SIDE, PAPER_PHOTO_QUALITY).then((x) => x.data) : f.arrayBuffer().then(base64Of)]);
  return { name: f.name, type: isPhoto ? "image/jpeg" : f.type, data, sha256, size: f.size };
}

const blankLog = (date: string, shift: ShiftName | ""): LogDraft => ({ date, shift, stage: "", machine: "", fg: "", part: "", qty: null, partsNo: "", mo: "", bom: "", note: "", sure: true, file: -1 });
const blankAtt = (date: string, shift: ShiftName | ""): AttDraft => ({ date, shift, dept: "", present: null, absent: null, vacation: null, rental: null, overtime: null, leadman: null, note: "", sure: true, file: -1 });
/** A reviewed row as the server takes it (without the popup's own key). */
const draftOf = <T extends object>(r: Row<T>): T => { const rest: Partial<Row<T>> = { ...r }; delete rest.key; return rest as T; };
/** The flags the server answered, by the rows' keys (the answer's rows are in the order they were sent). */
const flagsByKey = (keys: number[], flags: (RowFlag | null)[] | undefined) => new Map(keys.map((k, i) => [k, flags?.[i] ?? null]));
/** A code box (machine, FG, BOM, part, MO, parts #): a phone keyboard neither capitalises nor corrects it (UI2-10). */
const CODE = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;
const numIn = (v: string): number | null => (v.trim() === "" ? null : Number(v));
/** What the live checks read of a row: everything but its note, its "sure", its "record anyway" tick, the reason it is
 *  ahead of the stage before and its key. */
const checkFields = <T extends { key: number; note: string; sure: boolean; anyway?: boolean; ahead?: string }>(r: T) => { const rest: Partial<T> = { ...r }; delete rest.key; delete rest.note; delete rest.sure; delete rest.anyway; delete rest.ahead; return rest; };
/** A row's stage checks (IntakeStageChecks, one row) and the row as they checked it (`sig`): a check of a row edited since
 *  no longer counts, so a stale "ahead" never holds Confirm shut (a check that did not answer leaves the old one). */
type StageCheck = { ahead: string[]; warn: string[]; sig: string };
const NO_STAGE: StageCheck = { ahead: [], warn: [], sig: "" };
const sigOf = (r: Row<LogDraft>) => JSON.stringify(checkFields(r));
const stagesOf = (rows: Row<LogDraft>[], s: IntakeStageChecks) => new Map(rows.map((r, i): [number, StageCheck] => [r.key, { ahead: s.ahead[i] ?? [], warn: s.warn[i] ?? [], sig: sigOf(r) }]));

/** A row's checks: what blocks it, what needs a look, and, for a row flagged as already recorded (or read again), its own
 *  "record anyway" tick (audit LOG-1: one row at a time, never the whole batch; attendance: "replace"). */
function Check({ id, block, warn, flag, anyway, setAnyway, note, from, why }: { id: string; block: string[]; warn: string[]; flag: RowFlag | null; anyway: boolean; setAnyway: (v: boolean) => void; note: string; from: string; why?: { value: string; set: (v: string) => void } }) {
  return (
    <div id={id} className="flex flex-col gap-0.5 text-xs">
      {block.length ? <span className="font-semibold text-bad-fg">{block.join(" · ")}</span>
        : warn.length ? <span className="font-semibold text-warn-fg">{warn.join(" · ")}</span>
        : !flag ? <span className="font-semibold text-ok-fg">OK</span> : null}
      {flag && <span className={`font-semibold ${flag.hard ? "text-bad-fg" : "text-warn-fg"}`}>{flag.why.join(" · ")}</span>}
      {flag && !flag.hard && (
        <Checkbox warn label={flag.replaces ? "Replace it" : "Record anyway"} checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
      )}
      {why && (
        <input type="text" className={`ctl w-full ${why.value.trim() ? "" : "border-bad-fg"}`} maxLength={AHEAD_MAX} value={why.value} placeholder="Say why"
          onChange={(e) => why.set(e.target.value)} aria-label="Why it is ahead of the stage before" aria-invalid={!why.value.trim() || undefined} />
      )}
      {note && <span className="line-clamp-2 text-label text-muted" title={note}>{note}</span>}
      {from && <span className="text-label text-muted">{from}</span>}
    </div>
  );
}

/** A row's day and shift, one above the other. A missing or unreadable day and a missing shift are marked and tied to
 *  the row's check, which says why (UI-9, REC-1). */
/** The rows' frame: it fills the column; on a narrow screen it keeps to 60vh (`!`: the kit's popup rule, no cap, is unlayered CSS, which beats a layered utility). */
const RI_FRAME = { card: true, className: "min-h-0 flex-1 overflow-y-auto max-lg:max-h-[60vh]!", density: "own", enlarge: false } as const;

function When({ date, shift, max, set, checkId }: { date: string; shift: ShiftName | ""; max: string; set: (p: { date?: string; shift?: ShiftName | "" }) => void; checkId: string }) {
  return (
    <div className="flex flex-col gap-1">
      <DateInput compact className="w-[8.5rem]" value={date} max={max} onChange={(e) => set({ date: e.target.value })} aria-label="Date" aria-invalid={!date || undefined} aria-describedby={date ? undefined : checkId} />
      <Select compact className="w-[8.5rem]" value={shift} onChange={(e) => set({ shift: e.target.value as ShiftName | "" })} aria-label="Shift" aria-invalid={!shift || undefined} aria-describedby={shift ? undefined : checkId}><option value="">Shift?</option><option>Day</option><option>Night</option></Select>
    </div>
  );
}

/** What the AI said about one file, and whether the same file was recorded before. */
function FileNote({ f }: { f: FileRead }) {
  return (
    <p className="!text-left text-xs text-muted">
      <b className="text-foreground">{f.name}</b>: {f.error ? <span className="font-semibold text-bad-fg">{f.error}</span> : <>{f.rows} row{f.rows === 1 ? "" : "s"}{f.note ? ` · ${f.note}` : ""}</>}
      {f.prior.length > 0 && <span className="font-semibold text-warn-fg"> · this same file was recorded before ({priorWords(f.prior[0])})</span>}
    </p>
  );
}

/** Every paper the picked day expects (department x Day / Night): green once recorded, red while not (Beda 09-12 15:26). */
function PaperStrip({ papers }: { papers: PaperChip[] | null }) {
  if (!papers) return null;
  if (!papers.length) return <p className="text-xs text-muted">No papers are expected on this day.</p>;
  const lines = new Map<string, number>();
  for (const p of papers) lines.set(p.dept, (lines.get(p.dept) ?? 0) + 1);
  const chips = papers.flatMap((p) => (["day", "night"] as const).filter((s) => p[s] !== "none").map((s) => ({ p, s, ok: p[s] === "ok" })));
  const got = chips.filter((c) => c.ok).length;
  return (
    <details className="fold rounded-lg border bg-surface px-3 py-2">
      <summary className="text-xs font-semibold">
        <span className={got === chips.length ? "text-ok-fg" : "text-muted"}>Papers of this day: {got} of {chips.length} recorded</span>
        <ChevronDown size={14} aria-hidden className="fold-chevron ms-auto" />
      </summary>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Papers of this day">
        {chips.map(({ p, s, ok }) => (
          <li key={`${p.dept}|${p.line}|${s}`} className={badgeClass(ok ? "success" : "danger")}>
            <span aria-hidden>{ok ? "✓" : "✗"}</span> {p.dept}{(lines.get(p.dept) ?? 0) > 1 ? ` · ${p.line}` : ""} · {s === "day" ? "Day" : "Night"}
            <span className="sr-only">{ok ? " recorded" : " not recorded yet"}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ReportIntake({ enabled, offReason, todayISO }: { enabled: boolean; offReason: string; todayISO: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [whyOff, setWhyOff] = useState(false); // the reason it is off, shown on a tap
  const [day, setDay] = useState(todayISO);
  const [shift, setShift] = useState<ShiftName | "">("");
  const [picked, setPicked] = useState<File[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [log, setLog] = useState<Row<LogDraft>[]>([]);
  const [att, setAtt] = useState<Row<AttDraft>[]>([]);
  const [tab, setTab] = useState<"log" | "att">("log");
  const [flags, setFlags] = useState<Map<number, RowFlag | null>>(new Map());
  const [dayNote, setDayNote] = useState<string | null>(null);
  // the factory's clock, for the shifts that have not begun yet; moved on every minute while the popup is open
  const [now, setNow] = useState<FactoryNow>(() => ({ today: todayISO, hhmm: "00:00" }));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();
  const [papers, setPapers] = useState<PaperChip[] | null>(null);
  const [papersTick, setPapersTick] = useState(0);
  const [stageWarn, setStageWarn] = useState<Map<number, StageCheck>>(new Map());
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // files dropped, pasted or picked join the ones already there (the same file once), photos / PDFs / Excel only
  const addFiles = useCallback((list: FileList | File[] | null | undefined) => {
    const got = Array.from(list ?? []).filter(fits);
    if (!got.length) return;
    setPicked((xs) => [...xs, ...got.filter((f) => !xs.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified))].slice(0, MAX_FILES));
  }, []);
  const [viewing, setViewing] = useState<number | null>(null);
  // the picked photos, shown beside their rows (one URL per file; none for a PDF or an Excel file)
  const previews = useMemo(() => picked.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : "")), [picked]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  // Ctrl+V of photos or files anywhere while the popup waits for files
  useEffect(() => {
    if (!open || answer || reading) return;
    const onPaste = (e: ClipboardEvent) => { if (e.clipboardData?.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, answer, reading, addFiles]);

  // the picked day's papers, again after each Confirm
  useEffect(() => {
    if (!open || !day) return;
    let live = true;
    expectedPapersOf({ day }).then((r) => { if (live) setPapers(r.ok ? r.data : null); }).catch(() => { if (live) setPapers(null); });
    return () => { live = false; };
  }, [open, day, papersTick]);

  useEffect(() => {
    if (!open) return;
    const tick = () => setNow(factoryNow(new Date()));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [open]);

  // the rows checked again a moment after an edit of what the checks read (not a note, a tick, "record anyway"): the
  // flags (already recorded, a possible re-read, twice, their paper recorded) and the stage warnings (a whole-day run),
  // one request, cancelled when a newer edit or Confirm comes (PERF-2: Confirm never waits behind it)
  const checkKey = useMemo(() => JSON.stringify([log.map(checkFields), att.map(checkFields)]), [log, att]);
  useEffect(() => {
    if (!answer || saving || (!log.length && !att.length)) return;
    const lk = log.map((r) => r.key), ak = att.map((r) => r.key), ctl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/report/checks", { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({
        log: log.map(draftOf), att: att.map(draftOf), files: answer.files.map((f) => ({ sha256: f.sha256, seal: f.seal, name: f.name, size: f.size })),
      }) }).then((r) => (r.ok ? r.json() : null)).then((j: { flags: PaperFlags | null; stages: IntakeStageChecks | null } | null) => {
        if (!j || ctl.signal.aborted) return;
        if (j.flags) setFlags(new Map([...flagsByKey(lk, j.flags.log), ...flagsByKey(ak, j.flags.att)]));
        if (j.stages) setStageWarn(stagesOf(log, j.stages));
      }).catch(() => undefined); // cancelled, or no answer: the last flags stay, and Confirm checks everything again
    }, 700);
    return () => { clearTimeout(t); ctl.abort(); };
    // the rows are read through checkKey: an edit the checks do not read starts none
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer, checkKey, saving]);

  const vocab = answer?.vocab;
  const checks = useMemo(() => (vocab ? {
    log: log.map((r) => logIssues(r, vocab, now)),
    att: att.map((r) => attIssues(r, vocab, now)),
  } : { log: [], att: [] }), [log, att, vocab, now]);
  // a reviewed read (a minute or two, and paid) is never dropped by a stray Escape, a click beside the popup, Cancel or
  // "Read other files": they ask first; closing the tab asks too (audit UI2-2)
  const { guard, dialog: leaveDialog } = useLeaveGuard(answer && log.length + att.length > 0 && `The ${log.length + att.length} reviewed row${log.length + att.length === 1 ? "" : "s"} of this read`);
  // a row ahead of the stage before it (welding ahead of cutting) needs the reason typed on it (#401)
  // (a row's stage check counts while the row is as it was checked: once per edit of the rows, not per keystroke of a reason)
  const stageL = useMemo(() => log.map((r) => { const s = stageWarn.get(r.key); return s && s.sig === sigOf(r) ? s : NO_STAGE; }), [log, stageWarn]);
  const whyL = log.map((r, i) => aheadStops(stageL[i].ahead, r.ahead));
  const blockL = log.map((r, i) => !!checks.log[i]?.block.length || whyL[i]);
  // a row to fix: blocked, no reason for going ahead, or flagged and not ticked; counted per tab, the first one a click away (UI2-10)
  const fixL = log.map((r, i) => blockL[i] || flagStops(flags.get(r.key), r.anyway));
  const fixA = att.map((r, i) => !!checks.att[i]?.block.length || flagStops(flags.get(r.key), r.anyway));
  const toFix = { log: fixL.filter(Boolean).length, att: fixA.filter(Boolean).length };
  const blocked = blockL.filter(Boolean).length + checks.att.filter((c) => c.block.length).length;
  const aheadWhy = stageL.filter((s, i) => s.ahead.length && !whyL[i]).length;
  const undecided = [...log, ...att].filter((r) => flagStops(flags.get(r.key), r.anyway)).length;
  const ticked = [...log, ...att].filter((r) => r.anyway && flags.get(r.key)).length;
  const total = log.length + att.length;

  /** The day a paper without one is taken on: a shift that has not begun yet today is the one before (LOG-4). */
  function pick(d: string, s: ShiftName | "") {
    const at = s ? shiftDay(d, s, now) : d;
    setDay(at); setShift(s);
    setDayNote(at !== d && s ? `The ${s} shift of ${d} starts at ${SHIFT_START[s]}: it has not begun, so the papers are taken as ${at}'s.` : null);
  }

  /** Opens the tab of the first row to fix and brings that row into view, its first box focused. */
  function firstToFix() {
    const l = fixL.indexOf(true), a = fixA.indexOf(true);
    const [t, id] = l >= 0 ? ["log" as const, `ri-chk-l${log[l].key}`] : a >= 0 ? ["att" as const, `ri-chk-a${att[a].key}`] : [null, ""];
    if (!t) return;
    setTab(t);
    requestAnimationFrame(() => {
      const row = document.getElementById(id)?.closest("tr");
      row?.scrollIntoView({ block: "center" });
      row?.querySelector<HTMLElement>("input, select")?.focus({ preventScroll: true });
    });
  }

  function reset() {
    setPicked([]); setAnswer(null); setLog([]); setAtt([]); setFlags(new Map()); setError(null); setMsg(null); setTab("log"); setActive(0); setViewing(null);
  }
  function close() {
    if (reading || saving) return;
    setOpen(false);
    reset();
  }

  async function read() {
    if (!picked.length) return;
    setReading(true); setError(null); setMsg(null);
    try {
      const files = await Promise.all(picked.map(payloadOf));
      const r = await fetch("/api/report/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ files, day, shift }) });
      const j = (await r.json().catch(() => ({ error: "The answer could not be read." }))) as Answer & { error?: string };
      if (!r.ok || j.error) throw new Error(j.error ?? `The read failed (${r.status}).`);
      setAnswer(j);
      const l = j.log.map((x) => ({ ...x, key: ++seq })), a = j.att.map((x) => ({ ...x, key: ++seq }));
      setLog(l); setAtt(a);
      setFlags(new Map([...flagsByKey(l.map((r) => r.key), j.flags?.log), ...flagsByKey(a.map((r) => r.key), j.flags?.att)]));
      setTab(j.log.length || !j.att.length ? "log" : "att");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  }

  function save() {
    if (!answer) return;
    setMsg(null);
    const lk = log.map((r) => r.key), ak = att.map((r) => r.key);
    start(async () => {
      // a Confirm that fails keeps every reviewed row here (DATA-4): pressing it again records them once
      const res = await recordIntake({
        log: log.map(draftOf), att: att.map(draftOf),
        files: answer.files.map((f) => ({ sha256: f.sha256, seal: f.seal, name: f.name, size: f.size })),
      }).catch(() => ({ ok: false as const, error: "The Confirm did not reach the server (connection or time-out). Nothing you reviewed is lost: press Confirm again." }));
      if (!res.ok) {
        // a Confirm refused for its flagged rows, or rows ahead of the stage before with no reason, says which (ADR 0035's
        // detail): the review marks them
        if ("detail" in res) {
          const d = res.detail;
          if ("ahead" in d) setStageWarn(stagesOf(log, d));
          else setFlags(new Map([...flagsByKey(lk, d.log), ...flagsByKey(ak, d.att)]));
        }
        setMsg({ ok: false, text: res.error });
        return;
      }
      setMsg({ ok: true, text: `Recorded ${res.data.log} production and ${res.data.att} attendance row${res.data.att === 1 ? "" : "s"}${res.data.replaced ? ` (${res.data.replaced} earlier attendance row${res.data.replaced === 1 ? "" : "s"} replaced, kept voided on the Log)` : ""}. The report is updated.` });
      setAnswer(null); setLog([]); setAtt([]); setPicked([]); setPapersTick((n) => n + 1);
      router.refresh();
    });
  }

  // an edited row is checked again, and its "record anyway" taken off (the tick was for the row as it was)
  const setL = (k: number, p: Partial<LogDraft>) => setLog((xs) => xs.map((r) => (r.key === k ? { ...r, ...p, sure: true, anyway: false } : r)));
  const setA = (k: number, p: Partial<AttDraft>) => setAtt((xs) => xs.map((r) => (r.key === k ? { ...r, ...p, sure: true, anyway: false } : r)));
  // a tick or a reason is not an edit of what the row says: nothing else is reset
  const patchL = (k: number, p: Partial<LogDraft>) => setLog((xs) => xs.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const tickL = (k: number, v: boolean) => patchL(k, { anyway: v });
  const tickA = (k: number, v: boolean) => setAtt((xs) => xs.map((r) => (r.key === k ? { ...r, anyway: v } : r)));
  // a day picked by hand is the row's day: no longer moved, and no longer the unreadable date the paper had (REC-1)
  const when = (p: { date?: string; shift?: ShiftName | "" }) => ({ ...p, moved: false, ...(p.date !== undefined ? { unreadDate: undefined } : {}) });
  const fileName = (i: number) => (i < 0 ? "added by hand" : answer && answer.files.length > 1 ? answer.files[i]?.name ?? "" : "");

  return (
    <>
      {/* switched off, the button still takes a tap: it says why, where a tooltip never shows (UI-22) */}
      <button type="button" className={`btn btn-primary btn-sm ${enabled ? "" : "opacity-50 cursor-not-allowed"}`} onClick={() => (enabled ? setOpen(true) : setWhyOff((v) => !v))} aria-disabled={!enabled || undefined} aria-expanded={enabled ? undefined : whyOff} title={enabled ? "Read production and attendance from photos, Excel files or PDFs" : offReason}>
        <FileUp size={15} aria-hidden /> Read papers
      </button>
      {!enabled && whyOff && <span role="status" className="text-xs text-muted max-w-[22rem]">{offReason}</span>}
      {open && (
        <Modal title="Read papers with AI" sub="Photos, Excel files or PDFs: production and attendance, checked by you before anything is recorded." icon={FileUp} tone="ai" width="max-w-[min(1500px,96vw)]" busy={reading || saving} focusField={false} onClose={() => guard(close)}>
          <div className="flex flex-col gap-3">
            <PaperStrip papers={papers} />
            {!answer && (
              <div className="flex flex-col gap-3">
              <div
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${dragging ? "border-brand bg-brand-light/30" : "border-border-strong bg-surface-2"}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
              >
                <FileUp size={26} aria-hidden className="text-brand-ink" />
                <p className="text-sm font-semibold">Drop every paper of the day here: photos, PDFs, Excel files</p>
                <p className="text-xs text-muted">or paste them (Ctrl+V), or <button type="button" className="font-semibold text-brand-ink underline" onClick={() => fileRef.current?.click()} disabled={reading}>pick files</button> · up to {MAX_FILES} at once; the rows come back sorted by day, shift and stage</p>
                <input ref={fileRef} type="file" className="hidden" accept={ACCEPT} multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} disabled={reading} aria-label="Files" />
                {picked.length > 0 && (
                  <ul className="flex flex-wrap justify-center gap-1.5" aria-label="Files picked">
                    {picked.map((f, i) => (
                      <li key={`${f.name}|${f.size}|${i}`} className="inline-flex items-center gap-1 rounded-md border bg-surface px-2 py-0.5 text-xs font-semibold">
                        {f.type.startsWith("image/") ? <ImageIcon size={12} aria-hidden /> : <FileText size={12} aria-hidden />}
                        <span className="max-w-[14rem] truncate" title={f.name}>{f.name}</span>
                        <button type="button" className="text-muted hover:text-bad-fg" onClick={() => setPicked((xs) => xs.filter((_, j) => j !== i))} disabled={reading} aria-label={`Remove ${f.name}`}><X size={12} aria-hidden /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex flex-wrap items-end justify-center gap-3">
                <label className="flex flex-col gap-1 text-xs text-muted">Day (when the paper shows none)
                  <DateInput compact className={dayNote ? "border-warn-fg bg-warn-bg" : undefined} value={day} max={todayISO} onChange={(e) => pick(e.target.value, shift)} disabled={reading} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">Shift
                  <Select compact value={shift} onChange={(e) => pick(day, e.target.value as ShiftName | "")} disabled={reading}>
                    <option value="">As on the paper</option>
                    <option value="Day">Day</option>
                    <option value="Night">Night</option>
                  </Select>
                </label>
                <button type="button" className="btn btn-primary" onClick={read} disabled={!picked.length || reading}>Read {picked.length > 1 ? `${picked.length} files` : "the file"}</button>
              </div>
              {dayNote && <p role="status" className="text-center text-xs font-semibold text-warn-fg">{dayNote}</p>}
              </div>
            )}
            {reading && (
              <AiReadingCard
                title={picked.length > 1 ? `The AI is reading your ${picked.length} files` : "The AI is reading your file"}
                steps={["Looking at the paper", "Reading the production lines", "Reading the attendance", "Matching MOs, machines and parts"]}
                stepSeconds={8}
                hint="Usually one to two minutes. Rows it is not sure about come up for you to check."
              />
            )}
            {error && <p role="alert" className="text-sm font-semibold text-bad-fg">{error}</p>}
            {msg && <p role="status" className={`text-sm font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>}

            {answer && vocab && (
              // the old photo reader's way: the paper on the left, its rows on the right
              <div className="grid grid-cols-1 gap-4 lg:h-[62dvh] lg:grid-cols-[minmax(170px,17%)_minmax(0,1fr)]">
                <aside className="flex min-h-0 min-w-0 flex-col gap-2">
                  {previews[active] ? (
                    <button type="button" onClick={() => setViewing(active)} className="relative min-h-0 overflow-hidden rounded-lg border bg-surface-2 max-lg:h-40 lg:flex-1" title="Open the paper — turn and zoom it">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={previews[active]} alt={answer.files[active]?.name ?? "The paper"} className="h-full w-full object-contain" />
                      <span className="absolute bottom-2 end-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white"><Expand size={12} aria-hidden /> Open</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border bg-surface-2 p-3 text-sm font-semibold"><FileText size={18} aria-hidden className="shrink-0 text-muted" /><span className="truncate">{answer.files[active]?.name}</span></div>
                  )}
                  {answer.files.length > 1 && (
                    <div className="flex flex-wrap gap-1.5" aria-label="Files">
                      {answer.files.map((f, i) => (
                        <button key={f.sha256} type="button" aria-pressed={i === active} onClick={() => setActive(i)} className="chip-toggle" title={f.name}>{i + 1}</button>
                      ))}
                    </div>
                  )}
                  {answer.files[active] && <FileNote f={answer.files[active]} />}
                </aside>

                <section className="flex min-h-0 min-w-0 flex-col gap-2">
                  <datalist id="ri-machines">{vocab.machines.map((x) => <option key={x} value={x} />)}</datalist>
                  <datalist id="ri-fgs">{vocab.fgs.map((x) => <option key={x} value={x} />)}</datalist>
                  <datalist id="ri-parts">{vocab.parts.map((x) => <option key={x} value={x} />)}</datalist>
                  <datalist id="ri-mos">{vocab.mos.map((x) => <option key={x} value={x} />)}</datalist>
                  <datalist id="ri-boms">{vocab.boms.map((x) => <option key={x} value={x} />)}</datalist>

                  <div className="flex flex-wrap items-center gap-2">
                    <Segmented label="Rows" value={tab} onChange={setTab} options={[
                      { value: "log", label: `Production (${log.length})`, extra: toFix.log > 0 && <Badge tone="danger" className="ms-1.5">{toFix.log} to fix</Badge> },
                      { value: "att", label: `Attendance (${att.length})`, extra: toFix.att > 0 && <Badge tone="danger" className="ms-1.5">{toFix.att} to fix</Badge> },
                    ]} />
                    <button type="button" className="btn btn-ghost btn-sm ms-auto" disabled={saving} onClick={() => (tab === "log" ? setLog((xs) => [...xs, { ...blankLog(day, shift), key: ++seq }]) : setAtt((xs) => [...xs, { ...blankAtt(day, shift), key: ++seq }]))}>
                      <Plus size={14} aria-hidden /> Row
                    </button>
                  </div>

                  {tab === "log" ? (
                    <TableFrame {...RI_FRAME}>
                      <table className="ri-table w-full border-collapse text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                          <tr><th>Check</th><th>Day</th><th>Stage</th><th>Machine</th><th>FG / BOM</th><th>Part</th><th>Qty / Parts #</th><th>MO</th><th><span className="sr-only">Remove</span></th></tr>
                        </thead>
                        <tbody>
                          {log.map((r, i) => {
                            const c = checks.log[i], sw = stageL[i], f = flags.get(r.key) ?? null, why = whyL[i];
                            return (
                              <tr key={r.key} className={`border-t ${c?.block.length || why || flagStops(f, r.anyway) ? "bg-bad-bg/40" : f || !r.sure || sw.ahead.length || sw.warn.length || r.moved ? "bg-warn-bg/40" : ""}`}>
                                <td className="min-w-[8.5rem] max-w-[12rem]">{c && <Check id={`ri-chk-l${r.key}`} block={why ? [...c.block, ...sw.ahead, "say why, or fix the row"] : c.block} warn={[...sw.ahead, ...sw.warn, ...c.warn]} flag={f} anyway={!!r.anyway} setAnyway={(v) => tickL(r.key, v)} note={r.note} from={fileName(r.file)}
                                  why={sw.ahead.length ? { value: r.ahead ?? "", set: (v) => patchL(r.key, { ahead: v }) } : undefined} />}</td>
                                <td><When date={r.date} shift={r.shift} max={answer.todayISO} set={(p) => setL(r.key, when(p))} checkId={`ri-chk-l${r.key}`} /></td>
                                <td><Select compact className="w-28" value={r.stage} onChange={(e) => setL(r.key, { stage: e.target.value })} aria-label="Stage"><option value="">-</option>{vocab.stages.map((x) => <option key={x}>{x}</option>)}{r.stage && !vocab.stages.includes(r.stage) && <option>{r.stage}</option>}</Select></td>
                                <td><input type="text" className={`ctl w-32 ${r.stage === "Cutting" && !r.machine ? "border-bad-fg" : ""}`} {...CODE} list="ri-machines" value={r.machine} onChange={(e) => setL(r.key, { machine: e.target.value })} aria-label="Machine" aria-invalid={(r.stage === "Cutting" && !r.machine) || undefined} aria-describedby={r.stage === "Cutting" && !r.machine ? `ri-chk-l${r.key}` : undefined} /></td>
                                <td><div className="flex flex-col gap-1"><input type="text" className="ctl w-28" {...CODE} list="ri-fgs" value={r.fg} placeholder="FG" onChange={(e) => setL(r.key, { fg: e.target.value })} aria-label="FG" /><input type="text" className="ctl w-28" {...CODE} list="ri-boms" value={r.bom} placeholder="BOM" onChange={(e) => setL(r.key, { bom: e.target.value })} aria-label="BOM" /></div></td>
                                <td><input type="text" className="ctl w-32" {...CODE} list="ri-parts" value={r.part} onChange={(e) => setL(r.key, { part: e.target.value })} aria-label="Part" /></td>
                                <td><div className="flex flex-col gap-1"><input type="number" min={1} step={1} inputMode="numeric" className="ctl w-20 tabnum" value={r.qty ?? ""} placeholder="Qty" onChange={(e) => setL(r.key, { qty: numIn(e.target.value) })} aria-label="Quantity" /><input type="text" className="ctl w-20" {...CODE} value={r.partsNo} placeholder="Parts #" onChange={(e) => setL(r.key, { partsNo: e.target.value })} aria-label="Parts #" title="Quantity applies to each part number, e.g. 1-6" /><PartTotal row={r} /></div></td>
                                <td><input type="text" className="ctl w-36" {...CODE} list="ri-mos" value={r.mo} onChange={(e) => setL(r.key, { mo: e.target.value })} aria-label="MO" /></td>
                                <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLog((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove production row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                              </tr>
                            );
                          })}
                          {log.length === 0 && <tr><td colSpan={9} className="p-3 text-xs text-muted">No production was read. Add rows with “Row”, or try a sharper photo.</td></tr>}
                        </tbody>
                      </table>
                    </TableFrame>
                  ) : (
                    <TableFrame {...RI_FRAME}>
                      <table className="ri-table w-full border-collapse text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                          <tr><th>Check</th><th>Day</th><th>Department</th><th>Present</th><th>Absent</th><th>Vacation</th><th>Rental</th><th>Overtime</th><th>Leadman</th><th><span className="sr-only">Remove</span></th></tr>
                        </thead>
                        <tbody>
                          {att.map((r, i) => {
                            const c = checks.att[i], f = flags.get(r.key) ?? null;
                            return (
                              <tr key={r.key} className={`border-t ${c?.block.length || flagStops(f, r.anyway) ? "bg-bad-bg/40" : f || !r.sure || r.moved ? "bg-warn-bg/40" : ""}`}>
                                <td className="min-w-[9rem] max-w-[13rem]">{c && <Check id={`ri-chk-a${r.key}`} block={c.block} warn={c.warn} flag={f} anyway={!!r.anyway} setAnyway={(v) => tickA(r.key, v)} note={r.note} from={fileName(r.file)} />}</td>
                                <td><When date={r.date} shift={r.shift} max={answer.todayISO} set={(p) => setA(r.key, when(p))} checkId={`ri-chk-a${r.key}`} /></td>
                                <td><Select compact className="w-44" value={r.dept} onChange={(e) => setA(r.key, { dept: e.target.value })} aria-label="Department"><option value="">-</option>{vocab.depts.map((x) => <option key={x}>{x}</option>)}{r.dept && !vocab.depts.includes(r.dept) && <option>{r.dept}</option>}</Select></td>
                                {ATT_NUMS.map((k) => (
                                  <td key={k}><input type="number" min={0} step={1} inputMode="numeric" className="ctl w-16 tabnum" value={r[k] ?? ""} onChange={(e) => setA(r.key, { [k]: numIn(e.target.value) } as Partial<AttDraft>)} aria-label={k} /></td>
                                ))}
                                <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAtt((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove attendance row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                              </tr>
                            );
                          })}
                          {att.length === 0 && <tr><td colSpan={10} className="p-3 text-xs text-muted">No attendance was read.</td></tr>}
                        </tbody>
                      </table>
                    </TableFrame>
                  )}
                  {(undecided > 0 || ticked > 0) && (
                    <p role="status" className="text-center text-xs font-semibold text-warn-fg">
                      {undecided > 0 && <>{undecided} row{undecided === 1 ? " is" : "s are"} already recorded or look read again: remove {undecided === 1 ? "it" : "them"}, or tick &ldquo;Record anyway&rdquo; on each row you mean to count again. </>}
                      {ticked > 0 && <>{ticked} ticked: counted again (attendance: replaces the figures recorded).</>}
                    </p>
                  )}
                </section>
              </div>
            )}
          </div>
          <ModalActions start={answer ? <span className="text-xs text-muted">{total} row{total === 1 ? "" : "s"}{blocked ? ` · ${blocked} to fix` : ""}{undecided ? ` · ${undecided} to decide` : ""}{blocked + undecided > 0 && <> · <button type="button" className="font-semibold text-brand-ink underline" onClick={firstToFix}>Go to the first</button></>}{aheadWhy ? ` · ${aheadWhy} ahead of the stage before, with a reason` : ""} · read for {usdText(answer.costUsd)}</span> : undefined}>
            <button type="button" className="btn btn-ghost" onClick={() => guard(close)} disabled={reading || saving}>{answer ? "Cancel" : "Close"}</button>
            {answer && <button type="button" className="btn btn-ghost" onClick={() => guard(reset)} disabled={saving}>Read other files</button>}
            {answer && (
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving || total === 0 || blocked > 0 || undecided > 0}>
                {saving ? "Recording..." : `Confirm and record ${total} row${total === 1 ? "" : "s"}`}
              </button>
            )}
          </ModalActions>
        </Modal>
      )}
      {leaveDialog}
      {viewing !== null && previews[viewing] && <PhotoViewer urls={[previews[viewing]]} onClose={() => setViewing(null)} />}
    </>
  );
}
