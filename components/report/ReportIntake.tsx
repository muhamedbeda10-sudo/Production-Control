"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Trash2, Plus } from "lucide-react";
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

interface FileRead { name: string; kind: string; rows: number; note: string; error: string | null; sha256: string; size: number; prior: PriorImport[] }
interface Answer { files: FileRead[]; log: LogDraft[]; att: AttDraft[]; dupLog: boolean[]; dupAtt: boolean[]; vocab: IntakeVocab; todayISO: string; costUsd: number }
type Row<T> = T & { key: number; dup: boolean };

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.pdf,.xlsx,.xlsm,.xls,.csv";
const MAX_SIDE = 2400;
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

function Check({ block, warn, dup }: { block: string[]; warn: string[]; dup: boolean }) {
  if (block.length) return <span className="text-xs font-semibold text-bad-fg">{block.join(" · ")}</span>;
  const w = dup ? ["already recorded", ...warn] : warn;
  if (w.length) return <span className="text-xs font-semibold text-warn-fg">{w.join(" · ")}</span>;
  return <span className="text-xs font-semibold text-ok-fg">OK</span>;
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
    <div className="flex flex-col gap-1">
      <p className="text-xs font-semibold text-muted">Papers of this day: {got} of {chips.length} recorded</p>
      <ul className="flex flex-wrap gap-1.5" aria-label="Papers of this day">
        {chips.map(({ p, s, ok }) => (
          <li key={`${p.dept}|${p.line}|${s}`} className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${ok ? "border-ok-fg/30 bg-ok-bg text-ok-fg" : "border-bad-fg/30 bg-bad-bg text-bad-fg"}`}>
            <span aria-hidden>{ok ? "✓" : "✗"}</span> {p.dept}{(lines.get(p.dept) ?? 0) > 1 ? ` · ${p.line}` : ""} · {s === "day" ? "Day" : "Night"}
            <span className="sr-only">{ok ? " recorded" : " not recorded yet"}</span>
          </li>
        ))}
      </ul>
    </div>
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
    setPicked([]); setAnswer(null); setLog([]); setAtt([]); setError(null); setMsg(null); setRecordDup(false); setTab("log");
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
        files: answer.files.map((f) => ({ sha256: f.sha256, name: f.name, size: f.size })),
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
              <div className="flex flex-wrap items-end gap-3">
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
                <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-xs text-muted">Files (up to 8)
                  <input type="file" className="ctl" accept={ACCEPT} multiple onChange={(e) => setPicked(Array.from(e.target.files ?? []).slice(0, 8))} disabled={reading} />
                </label>
                <button type="button" className="btn btn-primary" onClick={read} disabled={!picked.length || reading}>Read {picked.length > 1 ? `${picked.length} files` : "the file"}</button>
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
              <>
                <ul className="flex flex-col gap-1 text-xs">
                  {answer.files.map((f) => (
                    <li key={f.sha256} className="!text-left">
                      <b>{f.name}</b>: {f.error ? <span className="font-semibold text-bad-fg">{f.error}</span> : <>{f.rows} row{f.rows === 1 ? "" : "s"}{f.note ? ` · ${f.note}` : ""}</>}
                      {f.prior.length > 0 && <span className="font-semibold text-warn-fg"> · this same file was recorded before ({priorWords(f.prior[0])})</span>}
                    </li>
                  ))}
                </ul>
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

                <div className="max-h-[55vh] overflow-auto rounded-lg border">
                  {tab === "log" ? (
                    <table className="ri-table w-full border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                        <tr><th>Check</th><th>Date</th><th>Shift</th><th>Stage</th><th>Machine</th><th>FG</th><th>Part</th><th>Qty</th><th>Parts #</th><th>MO</th><th>BOM</th><th>Note</th><th><span className="sr-only">Remove</span></th></tr>
                      </thead>
                      <tbody>
                        {log.map((r, i) => {
                          const c = checks.log[i], sw = stageWarn.get(r.key) ?? [];
                          return (
                            <tr key={r.key} className={`border-t ${c?.block.length ? "bg-bad-bg/40" : r.dup || !r.sure || sw.length ? "bg-warn-bg/40" : ""}`}>
                              <td className="min-w-[9rem] max-w-[13rem]">{c && <Check block={c.block} warn={[...sw, ...c.warn]} dup={r.dup} />}</td>
                              <td><input type="date" className="ctl" value={r.date} max={answer.todayISO} onChange={(e) => setL(r.key, { date: e.target.value })} aria-label="Date" /></td>
                              <td><select className="ctl" value={r.shift} onChange={(e) => setL(r.key, { shift: e.target.value as ShiftName | "" })} aria-label="Shift"><option value="">-</option><option>Day</option><option>Night</option></select></td>
                              <td><select className="ctl" value={r.stage} onChange={(e) => setL(r.key, { stage: e.target.value })} aria-label="Stage"><option value="">-</option>{vocab.stages.map((s) => <option key={s}>{s}</option>)}{r.stage && !vocab.stages.includes(r.stage) && <option>{r.stage}</option>}</select></td>
                              <td><input type="text" className="ctl w-32" list="ri-machines" value={r.machine} onChange={(e) => setL(r.key, { machine: e.target.value })} aria-label="Machine" /></td>
                              <td><input type="text" className="ctl w-32" list="ri-fgs" value={r.fg} onChange={(e) => setL(r.key, { fg: e.target.value })} aria-label="FG" /></td>
                              <td><input type="text" className="ctl w-32" list="ri-parts" value={r.part} onChange={(e) => setL(r.key, { part: e.target.value })} aria-label="Part" /></td>
                              <td><input type="number" min={1} step={1} className="ctl w-20 tabnum" value={r.qty ?? ""} onChange={(e) => setL(r.key, { qty: numIn(e.target.value) })} aria-label="Quantity" /></td>
                              <td><input type="text" className="ctl w-20" value={r.partsNo} onChange={(e) => setL(r.key, { partsNo: e.target.value })} aria-label="Parts #" /></td>
                              <td><input type="text" className="ctl w-44" list="ri-mos" value={r.mo} onChange={(e) => setL(r.key, { mo: e.target.value })} aria-label="MO" /></td>
                              <td><input type="text" className="ctl w-32" list="ri-boms" value={r.bom} onChange={(e) => setL(r.key, { bom: e.target.value })} aria-label="BOM" /></td>
                              <td><input type="text" className="ctl w-48" value={r.note} title={r.note} onChange={(e) => setL(r.key, { note: e.target.value })} aria-label="Note" />{fileName(r.file) && <div className="text-[11px] text-muted">{fileName(r.file)}</div>}</td>
                              <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLog((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove production row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                            </tr>
                          );
                        })}
                        {log.length === 0 && <tr><td colSpan={13} className="p-3 text-xs text-muted">No production was read. Add rows with “Row”, or try a sharper photo.</td></tr>}
                      </tbody>
                    </table>
                  ) : (
                    <table className="ri-table w-full border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                        <tr><th>Check</th><th>Date</th><th>Shift</th><th>Department</th><th>Present</th><th>Absent</th><th>Vacation</th><th>Rental</th><th>Overtime</th><th>Leadman</th><th>Note</th><th><span className="sr-only">Remove</span></th></tr>
                      </thead>
                      <tbody>
                        {att.map((r, i) => {
                          const c = checks.att[i];
                          return (
                            <tr key={r.key} className={`border-t ${c?.block.length ? "bg-bad-bg/40" : r.dup || !r.sure ? "bg-warn-bg/40" : ""}`}>
                              <td className="min-w-[9rem] max-w-[13rem]">{c && <Check block={c.block} warn={c.warn} dup={r.dup} />}</td>
                              <td><input type="date" className="ctl" value={r.date} max={answer.todayISO} onChange={(e) => setA(r.key, { date: e.target.value })} aria-label="Date" /></td>
                              <td><select className="ctl" value={r.shift} onChange={(e) => setA(r.key, { shift: e.target.value as ShiftName | "" })} aria-label="Shift"><option value="">-</option><option>Day</option><option>Night</option></select></td>
                              <td><select className="ctl" value={r.dept} onChange={(e) => setA(r.key, { dept: e.target.value })} aria-label="Department"><option value="">-</option>{vocab.depts.map((s) => <option key={s}>{s}</option>)}{r.dept && !vocab.depts.includes(r.dept) && <option>{r.dept}</option>}</select></td>
                              {ATT_NUMS.map((k) => (
                                <td key={k}><input type="number" min={0} step={1} className="ctl w-20 tabnum" value={r[k] ?? ""} onChange={(e) => setA(r.key, { [k]: numIn(e.target.value) } as Partial<AttDraft>)} aria-label={k} /></td>
                              ))}
                              <td><input type="text" className="ctl w-48" value={r.note} title={r.note} onChange={(e) => setA(r.key, { note: e.target.value })} aria-label="Note" />{fileName(r.file) && <div className="text-[11px] text-muted">{fileName(r.file)}</div>}</td>
                              <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAtt((xs) => xs.filter((x) => x.key !== r.key))} aria-label={`Remove attendance row ${i + 1}`}><Trash2 size={14} aria-hidden /></button></td>
                            </tr>
                          );
                        })}
                        {att.length === 0 && <tr><td colSpan={12} className="p-3 text-xs text-muted">No attendance was read.</td></tr>}
                      </tbody>
                    </table>
                  )}
                </div>
                {dups > 0 && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-warn-fg">
                    <input type="checkbox" checked={recordDup} onChange={(e) => setRecordDup(e.target.checked)} /> {dups} row{dups === 1 ? " is" : "s are"} already recorded: record them anyway (counted twice)
                  </label>
                )}
              </>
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
    </>
  );
}
