"use client";

// Closing's "Finished, not on Closing yet" panel (owner 10-12; was "Waiting to close", renamed 12-12, #457): what the Plan Tracker shows finished since the app became the
// system — a transformer component delivered (MTR), an LV order's units done (painted) — against what the Closing log
// holds for it. "Add to Closing" puts the rest on the log as rows whose ERP MO the office types.

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListPlus } from "lucide-react";
import { Note } from "@/components/primitives";
import { orderHref } from "@/lib/domain/links";
import { closingKey, type ClosingWait } from "@/lib/tracking/closingFeed";
import { addFromPlanTracker } from "@/app/closeout/actions";
import { formatDate, formatQty } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { TableFrame } from "@/components/DataTable";
import { Badge } from "@/components/Badge";

const FINISHED: Record<ClosingWait["line"], string> = { TR: "Delivered (MTR)", LV: "Done (painted)", MB: "Done (painted)" };

export function ClosingWaits({ waits, from, canAdd }: { waits: ClosingWait[]; from: string; canAdd: Record<ProductLine, boolean> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = waits.filter((w) => w.waiting > 0);
  /** The day the app became the system, as every screen writes a day ("Wed 9 Dec"). */
  const fromDay = formatDate(from);
  const addable = waiting.filter((w) => canAdd[w.line]);
  const add = (rows: ClosingWait[]) => start(async () => {
    const fd = new FormData();
    fd.set("keys", rows.map((w) => closingKey(w.mo, w.item, w.month)).join(","));
    try {
      const r = await addFromPlanTracker(fd);
      setMsg(r.ok ? { ok: true, text: r.data.added ? `${r.data.added} row(s) added to Closing — type each one's ERP MO.` : "The log holds them already." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: "Not saved — check the connection and try again." });
    }
  });

  return (
    <details className="bg-surface border rounded-xl" open={waiting.length > 0}>
      <summary className="p-2 text-sm font-extrabold cursor-pointer">
        Finished, not on Closing yet{" "}
        <span className="text-xs font-semibold text-muted">
          · {waiting.length ? `${waiting.length} order part${waiting.length === 1 ? "" : "s"} to add to the Closing log` : "nothing finished waits"} · since {fromDay}
        </span>
      </summary>
      <div className="px-2 pb-2 space-y-2">
        {/* the panel in plain words (Beda 12-12, #457: "I don't understand what this is") */}
        <p className="text-xs text-muted">
          The first step of closing an order on the ERP (Odoo). A transformer part counts as finished once the MTR shows it delivered, an LV panel or meter box once it is painted.
          Every part the Plan Tracker shows finished since {fromDay} that is not on the Closing log yet is listed here. <b>Add to Closing</b> puts it on the log below, where the office types its ERP MO and ticks it Done once it is closed.
        </p>
        <Note msg={msg} />
        {addable.length > 1 && (
          <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={() => add(addable)}>
            <ListPlus size={14} /> Add all {addable.length} to Closing
          </button>
        )}
        {waits.length > 0 && (
          <TableFrame enlarge={false}>
            <table className="w-full text-sm border-collapse whitespace-nowrap">
              <thead>
                <tr className="text-xs text-muted">
                  <th className="p-2 text-center">Line</th>
                  <th className="p-2 text-center">MO</th>
                  <th className="p-2 text-center">BOM</th>
                  <th className="p-2 text-center">Product</th>
                  <th className="p-2 text-center" title={`Finished on the Plan Tracker since ${fromDay}`}>Finished</th>
                  <th className="p-2 text-center" title="Already on the Closing log">On the log</th>
                  <th className="p-2 text-center" title="Ticked Done on the Closing log: closed on the ERP">Closed</th>
                  <th className="p-2 text-center" title="Finished and not on the Closing log yet">To add</th>
                  <th className="p-2 text-center"><span className="sr-only">Add</span></th>
                </tr>
              </thead>
              <tbody>
                {waits.map((w) => (
                  <tr key={closingKey(w.mo, w.item, w.month)} className="border-t">
                    <td className="p-2 text-center"><Badge>{w.line}</Badge></td>
                    <td className="p-2 text-center font-bold text-xs whitespace-nowrap">
                      <Link href={orderHref({ mo: w.mo, line: w.line })} className="text-brand-ink hover:underline">{w.mo}</Link>
                    </td>
                    <td className="p-2 text-center text-xs">{w.bom}</td>
                    <td className="p-2 text-center text-xs">{w.product}</td>
                    <td className="p-2 text-center tabnum" title={`${FINISHED[w.line]} on the Plan Tracker since ${fromDay}`}>{formatQty(w.since)} <span className="text-xs text-muted">{FINISHED[w.line]}</span></td>
                    <td className="p-2 text-center tabnum">{formatQty(w.onLog)}</td>
                    <td className="p-2 text-center tabnum">{formatQty(w.closed)}</td>
                    <td className={`p-2 text-center tabnum font-bold ${w.waiting > 0 ? "text-warn-fg" : "text-ok-fg"}`}>{formatQty(w.waiting)}</td>
                    <td className="p-2 text-center">
                      {w.waiting > 0 && canAdd[w.line] && (
                        <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => add([w])} aria-label={`Add ${w.mo} ${w.product} to Closing`}>
                          Add to Closing
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </div>
    </details>
  );
}
