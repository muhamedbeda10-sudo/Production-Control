"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decidePlanQty } from "@/app/orders/actions";
import type { MonthlyImportResult, QtyProposal } from "@/lib/server/importMonthly";
import type { ImportResult } from "@/lib/server/import";
import { trackerHref } from "@/lib/domain/links";
import { IconTag } from "@/components/Badge";
import { AlertTriangle, Check, Eye } from "lucide-react";

// What an import did — or, as a dry run, would do: the monthly plan's report
// (new, revised and held orders, what was taken out) and the weekly plan's
// (its rows and the parser's warnings). The plan import page shows them for
// the dry run it is about to apply and for the import once it is done.

/** The monthly plan's report. */
export function MonthlyImportReport({ res }: { res: MonthlyImportResult }) {
  if (!res.ok) return <div className="bg-bad-bg text-bad-fg rounded-md px-3 py-2 text-sm font-semibold">{res.error}</div>;
  return (
      <div className="space-y-2">
        {res.preview && (
          <div className="flex items-center gap-2 bg-warn-bg text-warn-fg rounded-md px-3 py-2 text-sm font-bold">
            <Eye size={15} aria-hidden className="shrink-0" />
            <span>PREVIEW ONLY — nothing was saved yet. Check it, then press Import.</span>
          </div>
        )}
        <div className="bg-ok-bg text-ok-fg rounded-md px-3 py-2 text-sm font-semibold">
          New MOs {res.preview ? "to add" : "added"}: <b>{res.added}</b> · {res.preview ? "to update" : "updated"}: <b>{res.updatedMos ?? 0}</b> · quantity changes held: <b>{res.qtyProposals?.length ?? 0}</b> · {res.preview ? "to remove" : "removed"}: <b>{res.removed?.length ?? 0}</b> · unchanged: <b>{(res.existing ?? 0) - (res.updatedMos ?? 0)}</b> · registry total: <b>{res.totalOrders}</b>
        </div>
        {res.keepMissing !== false && (res.notInSheet ?? 0) > 0 && (
          <div className="bg-info-bg text-info-fg rounded-md px-3 py-2 text-xs font-semibold">
            {res.notInSheet} open MO{res.notInSheet === 1 ? "" : "s"} of this month {res.notInSheet === 1 ? "is" : "are"} not in the sheet — kept exactly as {res.notInSheet === 1 ? "it is" : "they are"}: not deleted, not closed, not taken off the month.
          </div>
        )}

        {/* the revision diff — every field that changed, old → new */}
        {res.changes && res.changes.length > 0 && (
          <div className="border rounded-lg p-3">
            <div className="text-sm font-bold mb-1">
              Revision changes ({res.changes.length})
              {!res.preview && <IconTag kind="applied" className="ml-2" />}
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-brand-fill text-white text-left sticky top-0">
                    <th className="p-1.5">MO</th>
                    <th className="p-1.5">Field</th>
                    <th className="p-1.5">Old</th>
                    <th className="p-1.5">New</th>
                  </tr>
                </thead>
                <tbody>
                  {res.changes.map((c, i) => (
                    <tr key={i}>
                      <td className="p-1.5 whitespace-nowrap font-semibold">{c.mo}</td>
                      <td className="p-1.5 whitespace-nowrap font-bold">{c.field}</td>
                      <td className="p-1.5 text-muted line-through decoration-[var(--bad-fg)]/60">{c.from}</td>
                      <td className="p-1.5 font-bold text-ok-fg">{c.to}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* a different qty on an order already in the registry — held, never
            applied by the import; the planner decides here or on the tracker */}
        {res.qtyProposals && res.qtyProposals.length > 0 && (
          <QtyDecisions proposals={res.qtyProposals} preview={!!res.preview} />
        )}

        {/* MOs that vanished from the revision — taken off the registry,
            only when "Keep orders not in the sheet" was unticked */}
        {res.removed && res.removed.length > 0 && (
          <div className="bg-warn-bg text-warn-fg rounded-md px-3 py-2 text-xs space-y-1">
            <b><AlertTriangle size={13} aria-hidden className="inline -mt-0.5 me-1" />Taken off this month’s plan ({res.removed.length}) — in the registry but missing from the sheet{res.preview ? " (will be applied)" : ""}:</b>
            <div>
              {res.removed.map((r) => (
                <span key={r.mo} className="inline-block me-2">
                  <b>{r.mo}</b> <span className="opacity-80">{r.action === "deleted" ? "deleted" : "closed (has recorded work)"}</span>
                </span>
              ))}
            </div>
            <div className="opacity-80">An order nothing was ever recorded on is deleted; one the daily log names is closed and keeps its history.</div>
          </div>
        )}
        {res.addedMos && res.addedMos.length > 0 && (
          <details className="text-xs text-muted">
            <summary>New MOs ({res.added})</summary>
            <ul className="list-disc ml-5 mt-1">{res.addedMos.map((m) => <li key={m}>{m}</li>)}</ul>
          </details>
        )}
        {res.issues && res.issues.length > 0 && (
          <div className="bg-warn-bg text-warn-fg rounded-md px-3 py-2 text-xs">
            <b>Notes:</b>
            <ul className="list-disc ml-5 mt-0.5">{res.issues.slice(0, 10).map((m, i) => <li key={i}>{m}</li>)}</ul>
          </div>
        )}

      </div>
  );
}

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
      </div>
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

/** The quantities the import held back: registry vs sheet, per MO, with a
 *  choice each — use the sheet's figure or keep the one the registry has.
 *  Undecided ones stay flagged on the tracker. */
function QtyDecisions({ proposals, preview }: { proposals: QtyProposal[]; preview: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState<Record<string, "use" | "keep">>({});
  const [err, setErr] = useState("");
  const open = proposals.filter((p) => !done[p.mo]);
  const decide = (mos: string[], decision: "use" | "keep") => {
    const fd = new FormData();
    fd.set("mos", mos.join(","));
    fd.set("decision", decision);
    setErr("");
    start(async () => {
      const r = await decidePlanQty(fd);
      if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
      setDone((cur) => ({ ...cur, ...Object.fromEntries(mos.map((m) => [m, decision])) }));
      router.refresh();
    });
  };
  return (
    <div className="border-2 border-warn-fg/50 rounded-lg p-3">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <div className="text-sm font-bold text-warn-fg">
          <AlertTriangle size={14} aria-hidden className="inline -mt-0.5 me-1" />Quantity differs from the registry ({proposals.length}) — {preview ? "will be held for your decision" : "not changed, your call"}
        </div>
        {!preview && open.length > 1 && (
          <div className="ms-auto flex gap-2">
            <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={() => decide(open.map((p) => p.mo), "use")}>Use all new ({open.length})</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => decide(open.map((p) => p.mo), "keep")}>Keep all old</button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-muted border-b">
              <th className="p-1.5">MO</th>
              <th className="p-1.5">BOM</th>
              <th className="p-1.5 text-center">Old qty (registry)</th>
              <th className="p-1.5 text-center">New qty (sheet)</th>
              <th className="p-1.5 text-center">Already produced</th>
              <th className="p-1.5">{preview ? "" : "Decision"}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {proposals.map((p) => {
              const d = done[p.mo];
              return (
                <tr key={p.mo} className={d ? "opacity-60" : ""}>
                  <td className="p-1.5 font-semibold whitespace-nowrap">
                    {p.mo}
                    {p.carried && <IconTag kind="carried" className="ms-1" title="In an earlier month's plan too — carried over" />}
                  </td>
                  <td className="p-1.5 whitespace-nowrap">{p.bom}</td>
                  <td className="p-1.5 text-center tabnum font-bold">{p.from}</td>
                  <td className="p-1.5 text-center tabnum font-bold text-warn-fg">
                    {p.to} <span className="text-muted font-normal">({p.to > p.from ? "+" : ""}{Math.round((p.to - p.from) * 1000) / 1000})</span>
                  </td>
                  <td className="p-1.5 text-center tabnum" style={{ color: p.produced > p.to ? "var(--bad-fg)" : "inherit" }}>
                    {p.produced}{p.produced > p.to ? " — above the new qty!" : ""}
                  </td>
                  <td className="p-1.5 whitespace-nowrap">
                    {preview ? null : d ? (
                      <span className="inline-flex items-center gap-1 font-bold"><Check size={13} aria-hidden />{d === "use" ? `now ${p.to}` : `kept ${p.from}`}</span>
                    ) : (
                      <span className="inline-flex gap-1.5">
                        <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={() => decide([p.mo], "use")}>Use {p.to}</button>
                        <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => decide([p.mo], "keep")}>Keep {p.from}</button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {err && <p className="text-xs font-semibold text-bad-fg mt-1">{err}</p>}
      <div className="explain text-[11px] text-muted mt-1">
        The import never changes a quantity on its own. Until you choose, the order keeps its old quantity and is flagged on the Plan Tracker, where you can decide too.
      </div>
    </div>
  );
}
