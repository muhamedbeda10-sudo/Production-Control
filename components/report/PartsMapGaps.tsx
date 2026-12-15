"use client";

import { TableFrame } from "@/components/DataTable";
import { useEffect, useState, useTransition } from "react";
import { listPartsMapGaps } from "@/app/tracker/partsMapActions";

// Admin › Planning library › Parts maps (#268, ADR 0043): the transformer BoMs with no Parts Map lines — their "Parts #"
// papers never become units (ADR 0015). A map is started by hand (Add a line) or pasted whole; the cutting library it
// was once seeded from left the app (#848).

type Gaps = Extract<Awaited<ReturnType<typeof listPartsMapGaps>>, { ok: true }>["data"];
export const yesNo = (v: boolean) => (v ? "Yes" : "No");
/** A map line's confidence as a badge: the old library seed's High / Medium / Low, or Typed (a person said so). */
export const CONFIDENCE_TONE: Record<string, "success" | "warning" | "neutral" | "info"> = { High: "success", Medium: "neutral", Low: "warning", Typed: "info" };

/** `onPick`: open a BoM's (empty) map above, to add its lines. */
export function PartsMapGaps({ onPick }: { onPick: (bom: string) => void }) {
  const [gaps, setGaps] = useState<Gaps | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    let live = true;
    start(async () => {
      const r = await listPartsMapGaps({ extra: [] });
      if (!live) return;
      if (r.ok) setGaps(r.data);
      else setError(r.error);
    });
    return () => { live = false; };
  }, []);

  return (
    <section className="overflow-hidden rounded-lg border" aria-label="BOMs with no parts map">
      <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">
        BOMs with no parts map{gaps && ` (${gaps.boms.length})`}
        <span className="ms-2 text-xs font-normal text-muted">their Parts # papers are counted as pieces, never as units, until the BOM has a map</span>
      </h3>
      {error && <p role="alert" className="border-t bg-bad-bg px-3 py-2 text-sm font-semibold text-bad-fg">{error}</p>}
      {gaps && (gaps.boms.length ? (
        <TableFrame><table className="w-full min-w-[360px] border-collapse text-center text-sm">
          <thead className="bg-brand-fill text-xs text-white"><tr><th scope="col" className="p-2">BOM</th><th scope="col" className="p-2">Orders</th><th scope="col" className="p-2">Parts map</th></tr></thead>
          <tbody>{gaps.boms.map((b) => (
            <tr key={b.bom} className="border-t">
              <td className="p-2 font-semibold">{b.bom}</td>
              <td className="p-2 tabnum">{b.orders || "new"}</td>
              <td className="p-2"><button type="button" className="btn btn-ghost btn-sm" onClick={() => onPick(b.bom)} disabled={busy}>Start its map</button></td>
            </tr>))}</tbody>
        </table></TableFrame>
      ) : <p className="border-t px-3 py-2 text-sm text-ok-fg">Every BOM of the plan has a parts map.</p>)}
      {!gaps && !error && <p className="border-t px-3 py-2 text-sm text-muted" role="status">Checking the parts maps…</p>}
    </section>
  );
}
