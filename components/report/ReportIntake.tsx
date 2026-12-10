"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Expand, FileText, FileUp, Image as ImageIcon, Trash2, Plus, X } from "lucide-react";
import { PhotoViewer } from "@/components/PhotoViewer";
import { Modal, ModalActions } from "@/components/Modal";
import { AiReadingCard } from "@/components/AiReadingCard";
import { usdText } from "@/lib/domain/ai";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";
import { fileSha256 } from "@/lib/fileHash";
import { shrinkPhoto } from "@/lib/photoShrink";
import { expectedPapersOf, recordIntake, stageChecks } from "@/app/report/intakeActions";
import type { PaperChip } from "@/lib/tracking/paperChecks";
import { ATT_NUMS, attIssues, logIssues, type AttDraft, type IntakeVocab, type LogDraft, type ShiftName } from "@/lib/tracking/intake";

// The production report's "Read papers" (Beda 09-12): photos, Excel files or PDFs go to the AI, which reads the
// production and the attendance on them; every row comes back here for review: fix, remove or add rows, then
// Confirm records them (app/report/intakeActions.ts) and the report is recomputed. Nothing is recorded before Confirm.
// The day and shift are picked inside this popup (Beda 09-12: the shift picker lives only in the popup).

interface FileRead { name: string; kind: string; rows: number; note: string; error: string | null; sha256: string; seal: string; size: number; prior: PriorImport[] }
interface Answer { files: FileRead[]; log: LogDraft[]; att: AttDraft[]; dupLog: boolean[]; dupAtt: boolean[]; vocab: IntakeVocab; todayISO: string; costUsd: number }
type Row<T> = T & { key: number; dup: boolean };

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf,.xlsx,.xlsm,.xls,.csv";
const MAX_SIDE = 2400;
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
  const [sha256, data] = await Promise.all([fileSha256(f), isPhoto ? shrinkPhoto(f, MAX_SIDE, 0.85).then((x) => x.data) : f.arrayBuffer().then(base64Of)]);
  return { name: f.name, type: isPhoto ? "image/jpeg" : f.type, data, sha256, size: f.size };
}

const blankLog = (date: string, shift: ShiftName | ""): LogDraft => ({ date, shift, stage: "", machine: "", fg: "", part: "", qty: null, partsNo: "", mo: "", bom: "", note: "", sure: true, file: -1 });
const blankAtt = (date: string, shift: ShiftName | ""): AttDraft => ({ date, shift, dept: "", present: null, absent: null, vacation: null, rental: null, overtime: null, leadman: null, note: "", sure: true, file: -1 });
/** A reviewed row as the server takes it (without the popup's own key and duplicate mark). */
const draftOf = <T extends object>(r: Row<T>): T => { const rest: Partial<Row<T>> = { ...r }; delete rest.key; delete rest.dup; return rest as T; };
const numIn = (v: string): number | null => (v.trim() === "" ? null : Number(v));

function Check({ block, warn, dup, note, from }: { block: string[]; warn: string[]; dup: boolean; note: string; from: string }) {
  const w = dup ? ["already recorded", ...warn] : warn;
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      {block.length ? <span className="font-semibold text-bad-fg">{block.join(" · ")}</span>
        : w.length ? <span className="font-semibold text-warn-fg">{w.join(" · ")}</span>
        : <span className="font-semibold text-ok-fg">OK</span>}
      {note && <span className="line-clamp-2 text-[11px] text-muted" title={note}>{note}</span>}
      {from && <span className="text-[11px] text-muted">{from}</span>}
    </div>
  );
}

/** A row's day and shift, one above the other. */
function When({ date, shift, max, set }: { date: string; shift: ShiftName | ""; max: string; set: (p: { date?: string; shift?: ShiftName | "" }) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <input type="date" className="ctl w-[8.5rem]" value={date} max={max} onChange={(e) => set({ date: e.target.value })} aria-label="Date" />
      <select className={`ctl w-[8.5rem] ${shift ? "" : "border-bad-fg"}`} value={shift} onChange={(e) => set({ shift: e.target.value as ShiftName | "" })} aria-label="Shift"><option value="">Shift?</option><option>Day</option><option>Night</option></select>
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
          <li key={`${p.dept}|${p.line}|${s}`} className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${ok ? "border-ok-fg/30 bg-ok-bg text-ok-fg" : "border-bad-fg/30 bg-bad-bg text-bad-fg"}`}>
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
  const [day, setDay] = useState(todayISO);
  const [shift, setShift] = useState<ShiftName | "">("");
  const [picked, setPicked] = useState<File[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [log, setLog] = useState<Row<LogDraft>[]>([]);
  const [att, setAtt] = useState<Row<AttDraft>[]>([]);
  const [tab, setTab] = useState<"log" | "att">("log");
  const [recordDup, setRecordDup] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();
  const [papers, setPapers] = useState<PaperChip[] | null>(null);
  const [papersTick, setPapersTick] = useState(0);
  const [stageWarn, setStageWarn] = useState<Map<number, string[]>>(new Map());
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
    expectedPapersOf(day).then((p) => { if (live) setPapers(p); }).catch(() => { if (live) setPapers(null); });
    return () => { live = false; };
  }, [open, day, papersTick]);

  // the stage warnings of the rows, checked again a moment after each edit (a whole-day run on the server)
  useEffect(() => {
    if (!answer || !log.length) return; // keys are never reused: a stale entry matches no row
    let live = true;
    const keys = log.map((r) => r.key);
    const t = setTimeout(() => {
      stageChecks(log.map(draftOf)).then((w) => {
        if (live && w) setStageWarn(new Map(keys.map((k, i) => [k, w[i] ?? []])));
      }).catch(() => undefined);
    }, 700);
    return () => { live = false; clearTimeout(t); };
  }, [answer, log]);

  const vocab = answer?.vocab;
  const checks = useMemo(() => (vocab ? {
    log: log.map((r) => logIssues(r, vocab, answer!.todayISO)),
    att: att.map((r) => attIssues(r, vocab, answer!.todayISO)),
  } : { log: [], att: [] }), [log, att, vocab, answer]);
  const blocked = checks.log.filter((c) => c.block.length).length + checks.att.filter((c) => c.block.length).length;
  const behind = log.filter((r) => stageWarn.get(r.key)?.length).length;
  const dups = log.filter((r) => r.dup).length + att.filter((r) => r.dup).length;
  const total = log.length + att.length;

  function reset() {
    setPicked([]); setAnswer(null); setLog([]); setAtt([]); setError(null); setMsg(null); setRecordDup(false); setTab("log"); setActive(0); setViewing(null);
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
      setLog(j.log.map((x, i) => ({ ...x, key: ++seq, dup: !!j.dupLog[i] })));
      setAtt(j.att.map((x, i) => ({ ...x, key: ++seq, dup: !!j.dupAtt[i] })));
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
    start(async () => {
      const res = await recordIntake({
        log: log.map(draftOf), att: att.map(draftOf),
        files: answer.files.map((f) => ({ sha256: f.sha256, seal: f.seal, name: f.name, size: f.size })),
        recordDuplicates: recordDup,
      });
      if (!res.ok) {
        if (res.dupLog) setLog((xs) => xs.map((r, i) => ({ ...r, dup: res.dupLog!.includes(i) })));
        if (res.dupAtt) setAtt((xs) => xs.map((r, i) => ({ ...r, dup: res.dupAtt!.includes(i) })));
        setMsg({ ok: false, text: res.error });
        return;
      }
      setMsg({ ok: true, text: `Recorded ${res.log} production and ${res.att} attendance row${res.att === 1 ? "" : "s"}. The report is updated.` });
      setAnswer(null); setLog([]); setAtt([]); setPicked([]); setPapersTick((n) => n + 1);
      router.refresh();
    });
  }

  const setL = (k: number, p: Partial<LogDraft>) => setLog((xs) => xs.map((r) => (r.key === k ? { ...r, ...p, sure: true, dup: false } : r)));
  const setA = (k: number, p: Partial<AttDraft>) => setAtt((xs) => xs.map((r) => (r.key === k ? { ...r, ...p, sure: true, dup: false } : r)));
  const fileName = (i: number) => (i < 0 ? "added by hand" : answer && answer.files.length > 1 ? answer.files[i]?.name ?? "" : "");

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)} disabled={!enabled} title={enabled ? "Read production and attendance from photos, Excel files or PDFs" : offReason}>
        <FileUp size={15} aria-hidden /> Read papers
      </button>
      {open && (
        <Modal title="Read papers with AI" sub="Photos, Excel files or PDFs: production and attendance, checked by you before anything is recorded." icon={FileUp} tone="ai" width="max-w-[min(1500px,96vw)]" busy={reading || saving} focusField={false} onClose={close}>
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
                  <input type="date" className="ctl" value={day} max={todayISO} onChange={(e) => setDay(e.target.value)} disabled={reading} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">Shift
                  <select className="ctl" value={shift} onChange={(e) => setShift(e.target.value as ShiftName | "")} disabled={reading}>
                    <option value="">As on the paper</option>
                    <option value="Day">Day</option>
                    <option value="Night">Night</option>
                  </select>
                </label>
                <button type="button" className="btn btn-primary" onClick={read} disabled={!picked.length || reading}>Read {picked.length > 1 ? `${picked.length} files` : "the file"}</button>
              </div>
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
              // the old reader's way (components/PhotoOutputReader.tsx): the paper on the left, its rows on the right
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
                        <button key={f.sha256} type="button" aria-pressed={i === active} onClick={() => setActive(i)} className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${i === active ? "border-brand bg-brand-light/40" : ""}`} title={f.name}>{i + 1}</button>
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
                    <nav className="seg" aria-label="Rows">
                      <button type="button" className={tab === "log" ? "on" : ""} onClick={() => setTab("log")}>Production ({log.length})</button>
                      <button type="button" className={tab === "att" ? "on" : ""} onClick={() => setTab("att")}>Attendance ({att.length})</button>
                    </nav>
                    <button type="button" className="btn btn-ghost btn-sm ms-auto" disabled={saving} onClick={() => (tab === "log" ? setLog((xs) => [...xs, { ...blankLog(day, shift), key: ++seq, dup: false }]) : setAtt((xs) => [...xs, { ...blankAtt(day, shift), key: ++seq, dup: false }]))}>
                      <Plus size={14} aria-hidden /> Row
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-auto rounded-lg border max-lg:max-h-[60vh]">
                    {tab === "log" ? (
                      <table className="ri-table w-full border-collapse text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                          <tr><th>Check</th><th>Day</th><th>Stage</th><th>Machine</th><th>FG / BOM</th><th>Part</th><th>Qty / Parts #</th><th>MO</th><th><span className="sr-only">Remove</span></th></tr>
                        </thead>
                        <tbody>
                          {log.map((r, i) => {
                            const c = checks.log[i], sw = stageWarn.get(r.key) ?? [];
                            return (
                              <tr key={r.key} className={`border-t ${c?.block.length ? "bg-bad-bg/40" : r.dup || !r.sure || sw.length ? "bg-warn-bg/40" : ""}`}>
                                <td className="min-w-[7.5rem] max-w-[10rem]">{c && <Check block={c.block} warn={[...sw, ...c.warn]} dup={r.dup} note={r.note} from={fileName(r.file)} />}</td>
                                <td><When date={r.date} shift={r.shift} max={answer.todayISO} set={(p) => setL(r.key, p)} /></td>
                                <td><select className="ctl w-28" value={r.stage} onChange={(e) => setL(r.key, { stage: e.target.value })} aria-label="Stage"><option value="">-</option>{vocab.stages.map((x) => <option key={x}>{x}</option>)}{r.stage && !vocab.stages.includes(r.stage) && <option>{r.stage}</option>}</select></td>
                                <td><input type="text" className={`ctl w-32 ${r.stage === "Cutting" && !r.machine ? "border-bad-fg" : ""}`} list="ri-machines" value={r.machine} onChange={(e) => setL(r.key, { machine: e.target.value })} aria-label="Machine" /></td>
                                <td><div className="flex flex-col gap-1"><input type="text" className="ctl w-28" list="ri-fgs" value={r.fg} placeholder="FG" onChange={(e) => setL(r.key, { fg: e.target.value })} aria-label="FG" /><input type="text" className="ctl w-28" list="ri-boms" value={r.bom} placeholder="BOM" onChange={(e) => setL(r.key, { bom: e.target.value })} aria-label="BOM" /></div></td>
                                <td><input type="text" className="ctl w-32" list="ri-parts" value={r.part} onChange={(e) => setL(r.key, { part: e.target.value })} aria-label="Part" /></td>
                                <td><div className="flex flex-col gap-1"><input type="number" min={1} step={1} className="ctl w-20 tabnum" value={r.qty ?? ""} placeholder="Qty" onChange={(e) => setL(r.key, { qty: numIn(e.target.value) })} aria-label="Quantity" /><input type="text" className="ctl w-20" value={r.partsNo} placeholder="Parts #" onChange={(e) => setL(r.key, { partsNo: e.target.value })} aria-label="Parts #" /></div></td>
                                <td><input type="text" className="ctl w-36" list="ri-mos" value={r.mo} onChange={(e) => setL(r.key, { mo: e.target.value })} aria-label="MO" /></td>
                                <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLog((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove production row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                              </tr>
                            );
                          })}
                          {log.length === 0 && <tr><td colSpan={9} className="p-3 text-xs text-muted">No production was read. Add rows with “Row”, or try a sharper photo.</td></tr>}
                        </tbody>
                      </table>
                    ) : (
                      <table className="ri-table w-full border-collapse text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                          <tr><th>Check</th><th>Day</th><th>Department</th><th>Present</th><th>Absent</th><th>Vacation</th><th>Rental</th><th>Overtime</th><th>Leadman</th><th><span className="sr-only">Remove</span></th></tr>
                        </thead>
                        <tbody>
                          {att.map((r, i) => {
                            const c = checks.att[i];
                            return (
                              <tr key={r.key} className={`border-t ${c?.block.length ? "bg-bad-bg/40" : r.dup || !r.sure ? "bg-warn-bg/40" : ""}`}>
                                <td className="min-w-[8rem] max-w-[12rem]">{c && <Check block={c.block} warn={c.warn} dup={r.dup} note={r.note} from={fileName(r.file)} />}</td>
                                <td><When date={r.date} shift={r.shift} max={answer.todayISO} set={(p) => setA(r.key, p)} /></td>
                                <td><select className="ctl w-44" value={r.dept} onChange={(e) => setA(r.key, { dept: e.target.value })} aria-label="Department"><option value="">-</option>{vocab.depts.map((x) => <option key={x}>{x}</option>)}{r.dept && !vocab.depts.includes(r.dept) && <option>{r.dept}</option>}</select></td>
                                {ATT_NUMS.map((k) => (
                                  <td key={k}><input type="number" min={0} step={1} className="ctl w-16 tabnum" value={r[k] ?? ""} onChange={(e) => setA(r.key, { [k]: numIn(e.target.value) } as Partial<AttDraft>)} aria-label={k} /></td>
                                ))}
                                <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAtt((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove attendance row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                              </tr>
                            );
                          })}
                          {att.length === 0 && <tr><td colSpan={10} className="p-3 text-xs text-muted">No attendance was read.</td></tr>}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {dups > 0 && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-warn-fg">
                      <input type="checkbox" checked={recordDup} onChange={(e) => setRecordDup(e.target.checked)} /> {dups} row{dups === 1 ? " is" : "s are"} already recorded: record them anyway (counted twice)
                    </label>
                  )}
                </section>
              </div>
            )}
          </div>
          <ModalActions start={answer ? <span className="text-xs text-muted">{total} row{total === 1 ? "" : "s"}{blocked ? ` · ${blocked} to fix` : ""}{behind ? ` · ${behind} ahead of the stage before` : ""} · read for {usdText(answer.costUsd)}</span> : undefined}>
            <button type="button" className="btn btn-ghost" onClick={close} disabled={reading || saving}>{answer ? "Cancel" : "Close"}</button>
            {answer && <button type="button" className="btn btn-ghost" onClick={reset} disabled={saving}>Read other files</button>}
            {answer && (
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving || total === 0 || blocked > 0}>
                {saving ? "Recording..." : `Confirm and record ${total} row${total === 1 ? "" : "s"}`}
              </button>
            )}
          </ModalActions>
        </Modal>
      )}
      {viewing !== null && previews[viewing] && <PhotoViewer urls={[previews[viewing]]} onClose={() => setViewing(null)} />}
    </>
  );
}
