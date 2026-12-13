"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileSpreadsheet, FileUp, Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { DateInput, Select } from "@/components/primitives";
import { planFileSheets, runPlanImportAction } from "@/app/orders/importActions";
import type { PlanImportOutcome } from "@/lib/server/planImport";
import { PLAN_IMPORT_MAX_BYTES, planParamsWords, type PlanImportParams } from "@/lib/domain/planImport";
import { WeeklyImportReport } from "@/components/PlanImportReports";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";

// The weekly plan's import, on the Orders Registry's Weekly view (the planner's demand and due dates; the monthly
// plans come in on the Plan Tracker). The planner picks the Excel file, its sheet, the plan number and its first oven
// day; Check shows the import's dry run, saved only when Import is pressed (app/orders/importActions.ts). No AI reads
// the file (Beda 13-12, #591). A file already imported (the same bytes, lib/domain/importGuard.ts) is said so first:
// who imported it and when, and it is imported again only when the planner chooses to.

/** The import as the Orders Registry shows it: a fold over the orders, folded until it is opened — the orders
 *  stay at the top of the page. */
export function PlanImportBox({ weeklyPlans }: { weeklyPlans: number[] }) {
  return (
    <details className="fold bg-surface border rounded-xl p-4">
      <summary>
        <FileUp size={16} aria-hidden className="shrink-0 text-brand-ink" />
        <span className="font-bold">Import the weekly plan</span>
        <span className="explain text-xs text-muted font-normal">(the transformers&apos; weekly delivery schedule)</span>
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
  const [params, setParams] = useState<PlanImportParams | null>(null);
  const [preview, setPreview] = useState<PlanImportOutcome | null>(null);
  const [done, setDone] = useState<PlanImportOutcome | null>(null);
  const [error, setError] = useState("");
  // the file was imported before (its imports, the newest first), and the planner chose to import it again
  const [dup, setDup] = useState<PriorImport[] | null>(null);
  const [again, setAgain] = useState(false);
  const [pending, start] = useTransition();
  // the file's sheets, and what the planner picks
  const [sheets, setSheets] = useState<string[] | null>(null);
  const [sheet, setSheet] = useState("");
  const [planNo, setPlanNo] = useState("");
  const [startDate, setStartDate] = useState("");

  /** Back to no file; `clearPicker` also empties the file picker (Start over — not a new file just picked). */
  function reset(clearPicker = true) {
    setFile(null); setParams(null); setPreview(null); setDone(null); setError(""); setDup(null); setAgain(false); setSheets(null);
    if (clearPicker && fileRef.current) fileRef.current.value = "";
  }

  function pick(f: File | null) {
    reset(false);
    if (!f) return;
    if (f.size > PLAN_IMPORT_MAX_BYTES) { setError("That file is over 4 MB. Try a smaller copy (only the plan’s sheets)."); return; }
    setFile(f);
    const fd = new FormData();
    fd.set("file", f);
    start(async () => {
      const r = await planFileSheets(fd);
      if (!r.ok) { setError(r.error); return; }
      setSheets(r.data.sheets);
      setSheet(r.data.sheets[0] ?? "");
      if (r.data.prior.length > 0) setDup(r.data.prior);
    });
  }

  /** The planner's picks, as the import takes them. */
  function manualParams(): PlanImportParams {
    return { kind: "weekly_tr", sheet, planNo: Number(planNo), startDate };
  }
  /** A pick changed: the dry run shown no longer holds. */
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPreview(null); setParams(null); };

  /** The import run through the action: a dry run (Check), or for real. */
  function run(real: boolean, given: PlanImportParams | null = params) {
    if (!file || !given) return;
    const fd = new FormData();
    fd.set("file", file);
    fd.set("params", JSON.stringify(given));
    if (!real) fd.set("preview", "on");
    if (again) fd.set("again", "on");
    setError("");
    start(async () => {
      const r = await runPlanImportAction(fd);
      if (!r.ok) { setError(r.error); return; }
      if (given !== params) setParams(given);
      if (real) { setDone(r.data); router.refresh(); } else setPreview(r.data);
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
            disabled={pending}
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
            className="w-full sm:w-auto"
            aria-label="Plan file (Excel)"
          />
          {file && (
            <button type="button" className="btn btn-sm btn-ghost ms-auto" onClick={() => reset()} disabled={pending}>
              <RotateCcw size={14} aria-hidden />Start over
            </button>
          )}
        </label>
        <p className="explain text-xs text-muted">
          Pick the weekly plan file, then say its sheet, its plan number and its first oven day.
          Check shows what the import would do; nothing is saved until you press Import.
        </p>
      </div>

      {dup && !again && file && (
        <div className="rounded-lg border border-warn-fg bg-warn-bg px-3 py-2 text-sm text-warn-fg space-y-2" role="alert">
          <p className="flex items-start gap-1.5 font-semibold">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span>This file was already imported — {priorWords(dup[0])}{dup.length > 1 ? ` (and ${dup.length - 1} time${dup.length === 2 ? "" : "s"} before)` : ""}.</span>
          </p>
          <p>Importing it again puts the plan back as this file says — over what was changed in the app since. If the plan was revised, pick the revised file instead.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAgain(true)} disabled={pending}>Import it again anyway</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => reset()} disabled={pending}><RotateCcw size={14} aria-hidden />Pick another file</button>
          </div>
        </div>
      )}

      {file && sheets && !done && (!dup || again) && (
        <form
          className="border rounded-lg p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end"
          onSubmit={(e) => { e.preventDefault(); run(false, manualParams()); }}
        >
          <label className="block">
            <span className="field-label">Sheet</span>
            <Select compact className="w-full" value={sheet} onChange={(e) => changed(setSheet)(e.target.value)} disabled={pending}>
              {sheets.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          <label className="block">
            <span className="field-label">Weekly plan number</span>
            <input className="ctl w-full" type="number" min={1} step={1} inputMode="numeric" value={planNo} onChange={(e) => changed(setPlanNo)(e.target.value)} disabled={pending} required />
          </label>
          <label className="block">
            <span className="field-label">First oven day</span>
            <DateInput compact className="w-full" value={startDate} onChange={(e) => changed(setStartDate)(e.target.value)} disabled={pending} required />
          </label>
          <div className="sm:col-span-2 lg:col-span-3">
            <button type="submit" className="btn btn-secondary" disabled={pending || !sheet}>
              {pending && !preview ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileSpreadsheet size={14} aria-hidden />}Check
            </button>
          </div>
        </form>
      )}

      {error && <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold" role="alert">{error}</div>}

      {params && preview && !done && (
        <div className="border rounded-lg p-3 space-y-3">
          <div className="font-bold text-sm">{planParamsWords(params)}</div>
          {again && dup && <p className="flex items-start gap-1.5 text-xs font-semibold text-warn-fg"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden />Imported before ({priorWords(dup[0])}) — you chose to import it again.</p>}
          <WeeklyImportReport res={preview.result} />
          {previewOk && (
            <div>
              <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(true)}>
                <FileUp size={14} aria-hidden />{pending ? "Importing…" : "Import"}
              </button>
            </div>
          )}
        </div>
      )}

      {done && (
        <div className="border rounded-lg p-3 space-y-3">
          <div className="font-bold text-sm">Imported — {params ? planParamsWords(params) : ""}</div>
          <WeeklyImportReport res={done.result} />
          <button type="button" className="btn btn-secondary" onClick={() => reset()}><RotateCcw size={14} aria-hidden />Import another file</button>
        </div>
      )}
    </div>
  );
}
