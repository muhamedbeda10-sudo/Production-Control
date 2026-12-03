"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, ChevronDown, FileSpreadsheet, FileUp, Loader2, MessageCircle, MessageCircleQuestion, RotateCcw, Send, Sparkles, TriangleAlert, User } from "lucide-react";
import { Modal } from "@/components/Modal";
import { AiReadingCard } from "@/components/AiReadingCard";
import { planFileSheets, runPlanImportAction } from "@/app/orders/importActions";
import type { PlanImportOutcome } from "@/lib/server/planImport";
import { PLAN_IMPORT_MAX_ANSWER, PLAN_IMPORT_MAX_BYTES, PLAN_IMPORT_MAX_TURNS, PLAN_KINDS, PLAN_KIND_LABEL, planParamsWords, type PlanImportParams, type PlanKind, type PlanTurn } from "@/lib/domain/planImport";
import { MonthlyImportReport, WeeklyImportReport } from "@/components/PlanImportReports";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";

// The plan import, on the Orders Registry: one place for every plan. The planner picks the
// Excel file, the AI says which plan it is and asks what it cannot tell, the
// planner answers in plain words, and once nothing is open the import's dry
// run is shown — saved only when Import is pressed (app/api/ai/plan-import,
// app/orders/importActions.ts).
// A file already imported (the same bytes — lib/domain/importGuard.ts) is said
// so before the AI reads it: who imported it and when, and it is read and
// imported again only when the planner chooses to.
// With the AI's read off (lib/server/aiImports.ts — the owner keeps imports
// manual), the planner picks the kind of plan, the sheet and the month or
// week by hand; the same dry run, the same Import.

interface ReadReply {
  reply: string;
  understood: string;
  questions: string[];
  params: PlanImportParams | null;
  outcome: PlanImportOutcome | null;
  denied?: string;
  /** The file was already imported: its imports, the newest first — nothing was read. */
  duplicate?: PriorImport[];
}

const PLAN_READ_STEPS = ["Opening the workbook", "Looking through the sheets", "Working out which plan this is", "Matching it against the orders"];

/** What the page shows of the conversation: the AI's reads (what it understood, what it asks) and the answers. */
type Shown = { role: "assistant"; understood: string; questions: string[] } | { role: "user"; text: string };

/** The import as the Orders Registry shows it: a fold over the orders, folded until it is opened — the orders
 *  stay at the top of the page. */
export function PlanImportBox({ weeklyPlans, ai }: { weeklyPlans: number[]; ai: boolean }) {
  return (
    <details className="fold bg-surface border rounded-xl p-4">
      <summary>
        <FileUp size={16} aria-hidden className="shrink-0 text-brand-ink" />
        <span className="font-bold">Import a plan</span>
        <span className="explain text-xs text-muted font-normal">(monthly — Transformers, LV panels, meter boxes — or the weekly schedule{ai ? "; the AI reads the Excel" : ""})</span>
        <ChevronDown size={16} aria-hidden className="fold-chevron ms-auto" />
      </summary>
      <div className="mt-3 space-y-3">
        <PlanImport ai={ai} />
        {weeklyPlans.length > 0 && <p className="text-xs text-muted">Weekly plans already in: {weeklyPlans.join(", ")}</p>}
      </div>
    </details>
  );
}

export function PlanImport({ ai = true }: { ai?: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  // the conversation as the server reads it back: the model's JSON and the answers
  const [turns, setTurns] = useState<PlanTurn[]>([]);
  const [shown, setShown] = useState<Shown[]>([]);
  const [answer, setAnswer] = useState("");
  const [reading, setReading] = useState(false);
  const [params, setParams] = useState<PlanImportParams | null>(null);
  const [preview, setPreview] = useState<PlanImportOutcome | null>(null);
  const [denied, setDenied] = useState("");
  const [done, setDone] = useState<PlanImportOutcome | null>(null);
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState("");
  // the file was imported before (its imports, the newest first), and the planner chose to import it again
  const [dup, setDup] = useState<PriorImport[] | null>(null);
  const [again, setAgain] = useState(false);
  const [pending, start] = useTransition();
  const busy = reading || pending;
  // by hand (the AI's read off): the file's sheets, and what the planner picks
  const [sheets, setSheets] = useState<string[] | null>(null);
  const [kind, setKind] = useState<PlanKind>("weekly_tr");
  const [sheet, setSheet] = useState("");
  const [month, setMonth] = useState("");
  const [planNo, setPlanNo] = useState("");
  const [startDate, setStartDate] = useState("");
  const open = shown.length > 0 && shown[shown.length - 1].role === "assistant" && !params;
  // the conversation's popup: opened by itself when the AI asks, by hand for a correction
  const [chatOpen, setChatOpen] = useState(false);
  // still in the asking part: the AI has not settled the plan (an answer may be on its way)
  const asking = shown.length > 0 && !params;
  const chatEnd = useRef<HTMLDivElement>(null);
  const lastAssistant = [...shown].reverse().find((m) => m.role === "assistant");
  const lastQuestions = lastAssistant && lastAssistant.role === "assistant" ? lastAssistant.questions.length : 0;

  // the newest turn (or the "thinking" line) kept in view in the popup
  useEffect(() => {
    if (chatOpen) chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [chatOpen, shown.length, reading, error]);

  /** Back to no conversation; `clearPicker` also empties the file picker (Start over — not a new file just picked). */
  function reset(clearPicker = true) {
    setFile(null); setTurns([]); setShown([]); setAnswer(""); setParams(null); setPreview(null); setDenied(""); setDone(null); setKeep(true); setError(""); setChatOpen(false); setDup(null); setAgain(false); setSheets(null);
    if (clearPicker && fileRef.current) fileRef.current.value = "";
  }

  /** One read: the file and the conversation so far (ending on the person's answer, or empty for the first). */
  async function read(f: File, history: PlanTurn[], anyway = again) {
    setReading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("turns", JSON.stringify(history));
      if (anyway) fd.set("again", "1");
      const res = await fetch("/api/ai/plan-import", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as Partial<ReadReply> & { error?: string };
      // already imported: said before the AI reads anything — read again only when the planner says so
      if (res.ok && body.duplicate?.length) {
        setDup(body.duplicate);
        return true;
      }
      if (!res.ok || !body.reply) {
        setError(body.error ?? "The AI couldn’t read this file. Give it another try.");
        return false;
      }
      setTurns([...history, { role: "assistant", text: body.reply }]);
      setShown((cur) => [...cur, { role: "assistant", understood: body.understood ?? "", questions: body.questions ?? [] }]);
      setParams(body.params ?? null);
      setPreview(body.outcome ?? null);
      // a question opens the popup; nothing left to ask closes it — the preview is on the page
      if (!body.params) setChatOpen(true);
      else setChatOpen(false);
      setDenied(body.denied ?? "");
      setKeep(true);
      return true;
    } catch {
      setError("Couldn’t reach the AI. Check your connection and try again.");
      return false;
    } finally {
      setReading(false);
    }
  }

  function pick(f: File | null) {
    reset(false);
    if (!f) return;
    if (f.size > PLAN_IMPORT_MAX_BYTES) { setError("That file is over 4 MB. Try a smaller copy (only the plan’s sheets)."); return; }
    setFile(f);
    if (ai) { void read(f, []); return; }
    const fd = new FormData();
    fd.set("file", f);
    start(async () => {
      const r = await planFileSheets(fd);
      if (!r.ok) { setError(r.error); return; }
      setSheets(r.sheets);
      setSheet(r.sheets[0] ?? "");
      if (r.prior.length > 0) setDup(r.prior);
    });
  }

  /** The planner's picks, as the import takes them. */
  function manualParams(): PlanImportParams {
    return kind === "weekly_tr" ? { kind, sheet, planNo: Number(planNo), startDate } : { kind, sheet, month };
  }
  /** A pick changed: the dry run shown no longer holds. */
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPreview(null); setParams(null); };

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const text = answer.trim();
    if (!file || !text || busy) return;
    if (turns.length + 2 > PLAN_IMPORT_MAX_TURNS) { setError("This chat has run long. Press Start over and pick the file again."); return; }
    const history: PlanTurn[] = [...turns, { role: "user", text }];
    setShown((cur) => [...cur, { role: "user", text }]);
    setAnswer("");
    setParams(null);
    setPreview(null);
    if (!(await read(file, history))) {
      // the answer was not taken: give it back to edit or send again
      setShown((cur) => cur.slice(0, -1));
      setAnswer(text);
    }
  }

  /** The import run through the action: a dry run again (a changed choice), or for real. */
  function run(real: boolean, keepMissing = keep, given: PlanImportParams | null = params) {
    if (!file || !given) return;
    const fd = new FormData();
    fd.set("file", file);
    fd.set("params", JSON.stringify(given));
    fd.set("missing", keepMissing ? "keep" : "takeOut");
    if (!real) fd.set("preview", "on");
    if (again) fd.set("again", "on");
    setError("");
    start(async () => {
      const r = await runPlanImportAction(fd);
      if (r.kind === "error") { setError(r.error); return; }
      if (given !== params) setParams(given);
      if (real) {
        if (r.result.ok) { setDone(r); router.refresh(); } else setError(r.result.error ?? "The import failed.");
      } else setPreview(r);
    });
  }

  const previewOk = preview !== null && preview.result.ok;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-bold text-sm"><FileSpreadsheet size={16} aria-hidden className="text-brand-ink" />Plan file (Excel)</span>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xlsm,.xls"
            disabled={busy}
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
            className="w-full sm:w-auto"
            aria-label="Plan file (Excel)"
          />
          {file && (
            <button type="button" className="btn btn-sm btn-ghost ms-auto" onClick={() => reset()} disabled={busy}>
              <RotateCcw size={14} aria-hidden />Start over
            </button>
          )}
        </label>
        {!ai && (
          <p className="explain text-xs text-muted">
            Pick the plan file, then say which plan it is — the kind, the sheet, and its month (a monthly plan) or its number and first oven day (the weekly schedule).
            Check shows what the import would do; nothing is saved until you press Import.
          </p>
        )}
        {ai && <p className="explain text-xs text-muted">
          Drop in any plan — the transformers&apos; or the LV panels&apos; / meter boxes&apos; monthly plan, or the transformers&apos; weekly delivery schedule.
          The AI reads it, tells you which plan it found, and asks only what it can&apos;t work out on its own — just answer in your own words.
          Nothing is saved until you&apos;ve checked the preview and pressed Import.
        </p>}
      </div>

      {dup && !again && file && !reading && (
        <div className="rounded-lg border border-warn-fg bg-warn-bg px-3 py-2 text-sm text-warn-fg space-y-2" role="alert">
          <p className="flex items-start gap-1.5 font-semibold">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span>This file was already imported — {priorWords(dup[0])}{dup.length > 1 ? ` (and ${dup.length - 1} time${dup.length === 2 ? "" : "s"} before)` : ""}.</span>
          </p>
          <p>Nothing was read. Importing it again puts the plan back as this file says — over what was changed in the app since. If the plan was revised, pick the revised file instead.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAgain(true); if (ai) void read(file, [], true); }} disabled={busy}>Import it again anyway</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => reset()} disabled={busy}><RotateCcw size={14} aria-hidden />Pick another file</button>
          </div>
        </div>
      )}

      {!ai && file && sheets && !done && (!dup || again) && (
        <form
          className="border rounded-lg p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end"
          onSubmit={(e) => { e.preventDefault(); run(false, keep, manualParams()); }}
        >
          <label className="block">
            <span className="field-label">Which plan</span>
            <select className="ctl w-full" value={kind} onChange={(e) => changed(setKind)(e.target.value as PlanKind)} disabled={busy}>
              {PLAN_KINDS.map((k) => <option key={k} value={k}>{PLAN_KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Sheet</span>
            <select className="ctl w-full" value={sheet} onChange={(e) => changed(setSheet)(e.target.value)} disabled={busy}>
              {sheets.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {kind === "weekly_tr" ? (
            <>
              <label className="block">
                <span className="field-label">Weekly plan number</span>
                <input className="ctl w-full" type="number" min={1} step={1} inputMode="numeric" value={planNo} onChange={(e) => changed(setPlanNo)(e.target.value)} disabled={busy} required />
              </label>
              <label className="block">
                <span className="field-label">First oven day</span>
                <input className="ctl w-full" type="date" value={startDate} onChange={(e) => changed(setStartDate)(e.target.value)} disabled={busy} required />
              </label>
            </>
          ) : (
            <label className="block">
              <span className="field-label">Month</span>
              <input className="ctl w-full" type="month" value={month} onChange={(e) => changed(setMonth)(e.target.value)} disabled={busy} required />
            </label>
          )}
          <div className="sm:col-span-2 lg:col-span-4">
            <button type="submit" className="btn btn-secondary" disabled={busy || !sheet}>
              {pending && !preview ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileSpreadsheet size={14} aria-hidden />}Check
            </button>
          </div>
        </form>
      )}

      {reading && shown.length === 0 && <AiReadingCard title="The AI is reading your plan" subject={file?.name} steps={PLAN_READ_STEPS} hint="Usually under a minute. If something isn’t clear, it will ask you." />}

      {/* the conversation lives in a popup; folded away, it leaves a line that opens it again */}
      {shown.length > 0 && !done && !chatOpen && (
        open ? (
          <div className="plan-ask-banner" role="status">
            <span className="tone-tile tone-tile-sm ai-tone-tile" aria-hidden><MessageCircleQuestion size={15} /></span>
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-bold">The AI has {lastQuestions === 1 ? "a quick question" : `${lastQuestions || "a few"} quick questions`} for you</span>
              <span className="text-muted"> — answer {lastQuestions === 1 ? "it" : "them"} and it will finish reading the plan.</span>
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setChatOpen(true)} disabled={busy}>
              <MessageCircle size={14} aria-hidden />Answer
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 text-muted"><Sparkles size={14} aria-hidden className="ai-tone-ink" />The AI has read the plan.</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setChatOpen(true)} disabled={busy}>
              <MessageCircle size={14} aria-hidden />{reading ? "Reading…" : "Something off? Tell the AI"}
            </button>
          </div>
        )
      )}

      {chatOpen && file && !done && (
        <Modal
          title={asking && lastQuestions > 0 ? (lastQuestions === 1 ? "A quick question about your plan" : "A few quick questions about your plan") : "Your chat with the AI"}
          sub={<span className="inline-flex items-center gap-1.5 min-w-0"><FileSpreadsheet size={13} aria-hidden className="shrink-0" /><span className="truncate" dir="auto">{file.name}</span></span>}
          icon={Bot}
          tone="ai"
          width="max-w-xl"
          onClose={() => setChatOpen(false)}
        >
          <div className="space-y-3" aria-live="polite">
            {shown.map((m, i) =>
              m.role === "assistant" ? (
                <div key={i} className="flex gap-2.5 items-start">
                  <span className="tone-tile tone-tile-sm ai-tone-tile" aria-hidden><Bot size={15} /></span>
                  <div className="min-w-0 flex-1 space-y-2" dir="auto">
                    {m.understood && <p className="plan-bubble">{m.understood}</p>}
                    {m.questions.length > 0 && (
                      <ol className="space-y-1.5" aria-label="The AI's questions">
                        {m.questions.map((q, j) => (
                          <li key={j} className="ai-note">
                            <span className="ai-note-num" aria-hidden>{m.questions.length > 1 ? j + 1 : "?"}</span>
                            <span className="min-w-0">{q}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    {!m.understood && m.questions.length === 0 && <p className="plan-bubble">Got it — all clear.</p>}
                  </div>
                </div>
              ) : (
                <div key={i} className="flex gap-2.5 items-start justify-end">
                  <p className="plan-bubble plan-bubble-me" dir="auto">{m.text}</p>
                  <span className="tone-tile tone-tile-sm" aria-hidden><User size={15} /></span>
                </div>
              ),
            )}
            {reading && (
              <div className="flex gap-2.5 items-center" role="status">
                <span className="tone-tile tone-tile-sm ai-tone-tile" aria-hidden><Bot size={15} /></span>
                <span className="ai-live mt-0"><span className="ai-dots" aria-hidden><span /><span /><span /></span><span className="ai-live-text">Thinking it over…</span></span>
              </div>
            )}
            {error && !chatOpen && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold" role="alert">{error}</div>}
            <div ref={chatEnd} />
          </div>
          {/* an answer to what it asked — or, once it has read it all, a correction */}
          <form onSubmit={send} className="plan-composer">
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
              maxLength={PLAN_IMPORT_MAX_ANSWER}
              rows={2}
              dir="auto"
              readOnly={busy}
              className="ctl w-full"
              placeholder={asking ? "Type your answer — Arabic or English, in your own words…" : "Anything the AI got wrong? Tell it here…"}
              aria-label={asking ? "Your answer to the AI" : "A correction for the AI"}
            />
            <div className="flex items-center gap-2">
              <span className="explain text-xs text-muted">Enter to send · Shift+Enter for a new line</span>
              <span className="ms-auto" />
              {!asking && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChatOpen(false)} disabled={busy}>Done</button>}
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !answer.trim()}>
                {reading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}{reading ? "Sending…" : "Send"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {error && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold" role="alert">{error}</div>}
      {denied && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold">{denied}</div>}

      {params && preview && !done && (
        <div className="border rounded-lg p-3 space-y-3">
          <div className="font-bold text-sm">{planParamsWords(params)}</div>
          {again && dup && <p className="flex items-start gap-1.5 text-xs font-semibold text-warn-fg"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden />Imported before ({priorWords(dup[0])}) — you chose to import it again.</p>}
          {preview.kind === "monthly" ? <MonthlyImportReport res={preview.result} /> : <WeeklyImportReport res={preview.result} />}
          {preview.kind === "monthly" && previewOk && (
            <label className="inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={!keep} disabled={busy} onChange={(e) => { setKeep(!e.target.checked); run(false, !e.target.checked); }} />
              Also take out this month&apos;s open orders the sheet does not list
              {!keep && <span className="text-xs text-bad-fg font-semibold">(deleted, or closed when work was recorded)</span>}
            </label>
          )}
          {previewOk && (
            <div>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(true)}>
                <FileUp size={14} aria-hidden />{pending ? "Importing…" : "Import"}
              </button>
            </div>
          )}
        </div>
      )}

      {done && (
        <div className="border rounded-lg p-3 space-y-3">
          <div className="font-bold text-sm">Imported — {params ? planParamsWords(params) : ""}</div>
          {done.kind === "monthly" ? <MonthlyImportReport res={done.result} /> : <WeeklyImportReport res={done.result} />}
          <button type="button" className="btn btn-secondary" onClick={() => reset()}><RotateCcw size={14} aria-hidden />Import another file</button>
        </div>
      )}
    </div>
  );
}
