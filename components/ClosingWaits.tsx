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
import { ColTh, TableFrame, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { Badge } from "@/components/Badge";

const FINISHED: Record<ClosingWait["line"], string> = { TR: "Delivered (MTR)", LV: "Done (painted)", MB: "Done (painted)" };

export const COLS: SheetCols<ClosingWait> = {
  line: (w) => w.line, mo: (w) => w.mo, bom: (w) => w.bom, product: (w) => w.product, since: (w) => w.since, onLog: (w) => w.onLog, closed: (w) => w.closed, waiting: (w) => w.waiting,
};

export function ClosingWaits({ waits, from, canAdd }: { waits: ClosingWait[]; from: string; canAdd: Record<ProductLine, boolean> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = waits.filter((w) => w.waiting > 0);
  const sheet = useSheet(waits, COLS, "closing.waiting");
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
    <details className="bg-surface border border-frame rounded-xl" open={waiting.length > 0}>
      {/* the panel in plain words on its hover (Beda 12-12, #457), the Add all on the same line: no block of text (Beda 15-12) */}
      <summary className="flex flex-wrap items-center gap-x-2 gap-y-1 p-2 text-sm font-extrabold cursor-pointer"
        title={`The first step of closing an order on the ERP (Odoo). A transformer part counts as finished once the MTR shows it delivered, an LV panel or meter box once it is painted. Every part the Plan Tracker shows finished since ${fromDay} that is not on the Closing log yet is listed here. Add to Closing puts it on the log below, where the office types its ERP MO and ticks it Done once it is closed.`}>
        Finished, not on Closing yet
        <span className="text-xs font-semibold text-muted">
          · {waiting.length ? `${waiting.length} order part${waiting.length === 1 ? "" : "s"} to add to the Closing log` : "nothing finished waits"} · since {fromDay}
        </span>
        {addable.length > 1 && (
          <button type="button" className="btn btn-sm btn-primary ms-auto" disabled={pending} onClick={(e) => { e.preventDefault(); add(addable); }}>
            <ListPlus size={14} /> Add all {addable.length} to Closing
          </button>
        )}
      </summary>
      <div className="px-2 pb-2 space-y-2">
        <Note msg={msg} />
        {waits.length > 0 && (
          <TableFrame enlarge={false} sheet={sheet}>
            <table className="erp-table grid-lines w-full border-collapse log-table">
              <thead>
                <tr>
                  <ColTh col="line" name="Line" />
                  <ColTh col="mo" name="MO" />
                  <ColTh col="bom" name="BOM" />
                  <ColTh col="product" name="Product" />
                  <ColTh col="since" name="Finished" title={`Finished on the Plan Tracker since ${fromDay}`} />
                  <ColTh col="onLog" name="On the log" title="Already on the Closing log" />
                  <ColTh col="closed" name="Closed" title="Ticked Done on the Closing log: closed on the ERP" />
                  <ColTh col="waiting" name="To add" title="Finished and not on the Closing log yet" calc={{ op: "left", of: ["since", "onLog"] }} />
                  <th scope="col"><span className="sr-only">Add</span></th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((w) => (
                  <tr key={closingKey(w.mo, w.item, w.month)}>
                    <td><Badge>{w.line}</Badge></td>
                    <td className="log-code font-bold">
                      <Link href={orderHref({ mo: w.mo, line: w.line })} className="text-brand-ink hover:underline">{w.mo}</Link>
                    </td>
                    <td className="log-code">{w.bom}</td>
                    <td>{w.product}</td>
                    <td className="tabnum" title={`${FINISHED[w.line]} on the Plan Tracker since ${fromDay}`}>{formatQty(w.since)} <span className="text-xs text-muted" data-export-skip>{FINISHED[w.line]}</span></td>
                    <td className="tabnum">{formatQty(w.onLog)}</td>
                    <td className="tabnum">{formatQty(w.closed)}</td>
                    <td className={`tabnum font-bold ${w.waiting > 0 ? "text-warn-fg" : "text-ok-fg"}`}>{formatQty(w.waiting)}</td>
                    <td>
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
