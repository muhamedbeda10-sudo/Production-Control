"use client";

import type { ImportResult } from "@/lib/server/import";
import { trackerHref } from "@/lib/domain/links";
import { Eye } from "lucide-react";
import { weekReviewWords } from "@/lib/tracking/weeklyPlanWords";

// What the weekly plan's import did — or, as a dry run, would do: its rows and
// the parser's warnings. The plan import shows it for the dry run it is about
// to apply and for the import once it is done.

/** The weekly plan's report. */
export function WeeklyImportReport({ res }: { res: ImportResult }) {
  if (!res.ok) return <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 font-semibold text-sm">{res.error}</div>;
  return (
    <div className="space-y-3">
      {res.preview && (
        <div className="flex items-center gap-2 bg-warn-bg text-warn-fg rounded-md px-3 py-2 text-sm font-bold">
          <Eye size={15} aria-hidden className="shrink-0" />
          <span>PREVIEW ONLY — nothing was saved yet. Check it, then press Import.</span>
        </div>
      )}
      <div className="bg-ok-bg text-ok-fg rounded-md px-3 py-2 font-semibold text-sm">
        {res.preview ? "Will import" : "Imported"} plan {res.planNo}{res.sheetName ? ` from sheet “${res.sheetName}”` : ""}: {res.orderCount} order rows, {res.scheduleCount} schedule rows.
        {res.preview && (res.replacedOrders ?? 0) > 0 && <> Plan {res.planNo} is already in — its {res.replacedOrders} order rows will be replaced.</>}
        {!res.preview && <> Its {res.engineRows} rows are in the weekly plan that Delayed, the weekly Plan Tracker, Capacity and the planner read.</>}
      </div>
      {res.preview && res.review && (
        <dl className="rounded-md border border-border p-3 text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {weekReviewWords(res.review, 20).map((w) => (
            <div key={w.label} className="contents">
              <dt className={`font-semibold ${w.bad ? "text-bad-fg" : ""}`}>{w.label}</dt>
              <dd className="text-muted">{w.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {res.warnings && res.warnings.length > 0 && (
        <div className="bg-warn-bg text-warn-fg rounded-md p-3">
          <div className="font-bold mb-1">Warnings ({res.warnings.length}):</div>
          <ul className="text-xs list-disc ml-5 space-y-0.5">
            {res.warnings.slice(0, 40).map((w, i) => (
              <li key={i}>Row {w.row}{w.mo ? ` — ${w.mo}` : ""}: {w.message}</li>
            ))}
          </ul>
        </div>
      )}
      {!res.preview && res.planNo && <a href={trackerHref(res.planNo, undefined, "TR")} className="text-brand-ink font-semibold text-sm">→ View tracker for plan {res.planNo}</a>}
    </div>
  );
}
