"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, ChevronDown, FileSpreadsheet, FileUp, RotateCcw, Send, User } from "lucide-react";
import { runPlanImportAction } from "@/app/orders/importActions";
import type { PlanImportOutcome } from "@/lib/server/planImport";
import { PLAN_IMPORT_MAX_ANSWER, PLAN_IMPORT_MAX_BYTES, PLAN_IMPORT_MAX_TURNS, planParamsWords, type PlanImportParams, type PlanTurn } from "@/lib/domain/planImport";
import { MonthlyImportReport, WeeklyImportReport } from "@/components/PlanImportReports";

// The plan import, on the Orders Registry: one place for every plan. The planner picks the
// Excel file, the AI says which plan it is and asks what it cannot tell, the
// planner answers in plain words, and once nothing is open the import's dry
// run is shown — saved only when Import is pressed (app/api/ai/plan-import,
// app/orders/importActions.ts).

interface ReadReply {
  reply: string;
  understood: string;
  questions: string[];
  params: PlanImportParams | null;
  outcome: PlanImportOutcome | null;
  denied?: string;
}

/** What the page shows of the conversation: the AI's reads (what it understood, what it asks) and the answers. */
type Shown = { role: "assistant"; understood: string; questions: string[] } | { role: "user"; text: string };

/** The import as the Orders Registry shows it: a fold over the orders, folded until it is opened — the orders
 *  stay at the top of the page. */
export function PlanImportBox({ weeklyPlans }: { weeklyPlans: number[] }) {
  return (
    <details className="fold bg-surface border rounded-xl p-4">
      <summary>
        <FileUp size={16} aria-hidden className="shrink-0 text-brand-ink" />
        <span className="font-bold">Import a plan</span>
        <span className="explain text-xs text-muted font-normal">(monthly — Transformers, LV panels, meter boxes — or the weekly schedule; the AI reads the Excel)</span>
        <ChevronDown size={16} aria-hidden className="fold-chevron ms-auto" />
      </summary>
      <div className="mt-3 space-y-3">
        <PlanImport />
        {weeklyPlans.length > 0 && <p className="text-xs text-muted">Weekly plans already in: {weeklyPlans.join(", ")}</p>}
      </div>
    </details>
  );
}

export function PlanImport() {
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
  const [pending, start] = useTransition();
  const busy = reading || pending;
  const open = shown.length > 0 && shown[shown.length - 1].role === "assistant" && !params;

  /** Back to no conversation; `clearPicker` also empties the file picker (Start over — not a new file just picked). */
  function reset(clearPicker = true) {
    setFile(null); setTurns([]); setShown([]); setAnswer(""); setParams(null); setPreview(null); setDenied(""); setDone(null); setKeep(true); setError("");
    if (clearPicker && fileRef.current) fileRef.current.value = "";
  }

  /** One read: the file and the conversation so far (ending on the person's answer, or empty for the first). */
  async function read(f: File, history: PlanTurn[]) {
    setReading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("turns", JSON.stringify(history));
      const res = await fetch("/api/ai/plan-import", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as Partial<ReadReply> & { error?: string };
      if (!res.ok || !body.reply) {
        setError(body.error ?? "The AI could not read the file — try again.");
        return false;
      }
      setTurns([...history, { role: "assistant", text: body.reply }]);
      setShown((cur) => [...cur, { role: "assistant", understood: body.understood ?? "", questions: body.questions ?? [] }]);
      setParams(body.params ?? null);
      setPreview(body.outcome ?? null);
      setDenied(body.denied ?? "");
      setKeep(true);
      return true;
    } catch {
      setError("The AI could not be reached — check the connection and try again.");
      return false;
    } finally {
      setReading(false);
    }
  }

  function pick(f: File | null) {
    reset(false);
    if (!f) return;
    if (f.size > PLAN_IMPORT_MAX_BYTES) { setError("The file is larger than 4 MB."); return; }
    setFile(f);
    void read(f, []);
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const text = answer.trim();
    if (!file || !text || busy) return;
    if (turns.length + 2 > PLAN_IMPORT_MAX_TURNS) { setError("The conversation is long — start again with the file."); return; }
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
  function run(real: boolean, keepMissing = keep) {
    if (!file || !params) return;
    const fd = new FormData();
    fd.set("file", file);
    fd.set("params", JSON.stringify(params));
    fd.set("missing", keepMissing ? "keep" : "takeOut");
    if (!real) fd.set("preview", "on");
    setError("");
    start(async () => {
      const r = await runPlanImportAction(fd);
      if (r.kind === "error") { setError(r.error); return; }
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
        <p className="explain text-xs text-muted">
          Any plan: the transformers&apos; or the LV panels&apos; / meter boxes&apos; monthly plan, or the transformers&apos; weekly delivery schedule.
          The AI reads the file, says which plan it is and asks what it cannot tell — answer it in your own words.
          Nothing is saved until you check the preview and press Import.
        </p>
      </div>

      {shown.length > 0 && (
        <div className="border rounded-lg p-3 space-y-3" aria-live="polite">
          {shown.map((m, i) =>
            m.role === "assistant" ? (
              <div key={i} className="flex gap-2 items-start">
                <span className="tone-tile shrink-0" aria-hidden><Bot size={16} /></span>
                <div className="min-w-0 space-y-1 text-sm" dir="auto">
                  {m.understood && <p>{m.understood}</p>}
                  {m.questions.length > 0 && (
                    <ul className="list-disc ps-5 font-semibold text-brand-ink">
                      {m.questions.map((q, j) => <li key={j}>{q}</li>)}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <div key={i} className="flex gap-2 items-start justify-end">
                <p className="text-sm bg-brand-light rounded-lg px-3 py-1.5 max-w-[85%] whitespace-pre-wrap" dir="auto">{m.text}</p>
                <span className="tone-tile shrink-0" aria-hidden><User size={16} /></span>
              </div>
            ),
          )}
          {reading && <p className="text-sm text-muted">Reading…</p>}
          {/* an answer to what it asked — or, once it has read it all, a correction */}
          {!done && file && !reading && (
            <form onSubmit={send} className="flex gap-2 items-end">
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                maxLength={PLAN_IMPORT_MAX_ANSWER}
                rows={open ? 2 : 1}
                dir="auto"
                className="ctl w-full"
                placeholder={open ? "Your answer…" : "Something to correct? Write it here…"}
                aria-label={open ? "Your answer to the AI" : "A correction for the AI"}
                disabled={busy}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !answer.trim()}>
                <Send size={14} aria-hidden />Send
              </button>
            </form>
          )}
        </div>
      )}
      {reading && shown.length === 0 && <p className="text-sm text-muted">The AI is reading the file…</p>}

      {error && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold" role="alert">{error}</div>}
      {denied && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold">{denied}</div>}

      {params && preview && !done && (
        <div className="border rounded-lg p-3 space-y-3">
          <div className="font-bold text-sm">{planParamsWords(params)}</div>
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
