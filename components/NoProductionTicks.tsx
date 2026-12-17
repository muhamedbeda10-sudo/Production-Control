"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { tickNoProduction } from "@/app/shifts/noProductionActions";
import type { NoProductionRow, NoProductionState } from "@/lib/tracking/zeroPapers";
import { TableFrame } from "@/components/DataTable";

// "No production" per department shift (#269, FLOW-6): a department that made nothing hands in no paper; ticked here,
// Paper gaps counts its paper as a zero paper instead of missing it for ever. Unticking voids the mark (kept in the Log
// history). Beside the attendance typed for the same shift; a department with production rows on the shift cannot be
// ticked (it made something).

type Props = {
  dayISO: string;
  shift: "Day" | "Night";
  rows: NoProductionRow[];
  /** the departments this person records (the right typing their attendance needs) */
  editable: string[];
};

const STATE: Record<NoProductionState, { text: string; cls: string }> = {
  received: { text: "Paper received", cls: "text-ok-fg" },
  zero: { text: "No production", cls: "text-ok-fg" },
  missing: { text: "Not received", cls: "font-semibold text-bad-fg" },
  dayOff: { text: "Day off", cls: "text-muted" },
  notExpected: { text: "Not expected", cls: "text-muted" },
};

export function NoProductionTicks({ dayISO, shift, rows, editable }: Props) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  if (!rows.length) return null;

  function tick(dept: string, on: boolean) {
    setMsg(null);
    setBusy(dept);
    start(async () => {
      const res = await tickNoProduction({ date: dayISO, shift, dept, on })
        .catch(() => ({ ok: false as const, error: "The mark did not reach the server: check the connection, then tick again." }));
      setBusy(null);
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setMsg({ ok: true, text: !res.data ? `${dept}: already as asked.` : on ? `${dept}: no production on the ${shift.toLowerCase()} shift — Paper gaps counts it now.` : `${dept}: the no-production mark is voided.` });
    });
  }

  return (
    <section className="rounded-card border border-frame" aria-labelledby="no-production-title">
      <TableFrame enlarge={false}>
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <caption id="no-production-title" className="bg-surface-2 px-3 py-2 text-left font-bold">
          No production · {shift} shift
        </caption>
        <thead className="bg-brand-fill text-xs text-white">
          <tr>
            <th scope="col" className="p-2 text-center">Department</th>
            <th scope="col" className="p-2 text-center">Line</th>
            <th scope="col" className="p-2 text-center">Paper</th>
            <th scope="col" className="p-2 text-center">No production</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const st = STATE[r.state], mine = editable.includes(r.dept), loading = busy === r.dept;
            const can = mine && busy === null && (r.ticked || r.rows === 0);
            const why = !mine ? "You do not record this department" : r.rows > 0 && !r.ticked ? "Production is recorded on this shift" : undefined;
            return (
              <tr key={r.dept} className="border-t">
                <th scope="row" className="p-2 text-center font-semibold">{r.dept}</th>
                <td className="p-2 text-center">{r.lines.join(" · ")}</td>
                <td className={`p-2 text-center text-xs ${st.cls}`}>{st.text}{r.rows > 0 ? ` · ${r.rows} row${r.rows === 1 ? "" : "s"}` : ""}</td>
                <td className="p-2 text-center">
                  {/* the label pads the box to a 24 px target; why it is off is read out, not only hovered (WCAG 2.5.8, 4.1.2) */}
                  <label className="inline-flex items-center gap-1.5 p-1.5" title={why}>
                    <input type="checkbox" className="h-4 w-4" checked={r.ticked} disabled={!can}
                      aria-label={`${r.dept}: no production on the ${shift.toLowerCase()} shift of ${dayISO}`}
                      aria-describedby={why ? `np-why-${i}` : undefined} aria-busy={loading || undefined}
                      onChange={(e) => tick(r.dept, e.target.checked)} />
                    {loading && <Loader2 size={14} className="animate-spin" aria-hidden />}
                    {why && <span id={`np-why-${i}`} className="sr-only">{why}</span>}
                  </label>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </TableFrame>
      <p role="status" className={`px-3 py-2 text-center text-xs ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`}>
        {msg ? msg.text : "Tick a department that made nothing on this shift: its paper is not missing any more. One mark covers all its lines; unticking voids it, never deletes it."}
      </p>
    </section>
  );
}
