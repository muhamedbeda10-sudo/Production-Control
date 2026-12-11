"use client";

import { TableFrame } from "@/components/DataTable";
import { useEffect, useState, useTransition } from "react";
import { Unlink } from "lucide-react";
import { Badge } from "@/components/Badge";
import { listPartsMapGaps, reviewBomPartsMap, saveBomPartsMap } from "@/app/tracker/partsMapActions";
import type { PartsMapReview } from "@/lib/server/partsMap";

// Plan orders › Parts maps (#268): the transformer BoMs with no Parts Map lines — their "Parts #" papers never become
// units (ADR 0015) — and, for one of them, the map seeded from the planner's cutting library: reviewed here, then saved.

type Gaps = Extract<Awaited<ReturnType<typeof listPartsMapGaps>>, { ok: true }>["data"];
export const yesNo = (v: boolean) => (v ? "Yes" : "No");
/** A map line's confidence as a badge: the library's High / Medium / Low, or Typed (a person said so). */
export const CONFIDENCE_TONE: Record<string, "success" | "warning" | "neutral" | "info"> = { High: "success", Medium: "neutral", Low: "warning", Typed: "info" };

/** `extra`: BoMs of new orders under review, checked with the plan's. `compact`: inside a review, the list only when
 *  it has a BoM. `onSaved`: after a map is saved (the map shown beside it reads again). */
export function PartsMapGaps({ extra = [], compact = false, onSaved }: { extra?: readonly string[]; compact?: boolean; onSaved?: () => void }) {
  const [gaps, setGaps] = useState<Gaps | null>(null);
  const [review, setReview] = useState<PartsMapReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const extraKey = extra.join("|");

  useEffect(() => {
    let live = true;
    start(async () => {
      const r = await listPartsMapGaps({ extra: extraKey ? extraKey.split("|") : [] });
      if (!live) return;
      if (r.ok) setGaps(r.data);
      else setError(r.error);
    });
    return () => { live = false; };
  }, [extraKey]);

  function seed(bom: string) {
    setError(null); setDone(null);
    start(async () => {
      const r = await reviewBomPartsMap({ bom });
      if (r.ok) setReview(r.data);
      else setError(r.error);
    });
  }
  function save() {
    if (!review) return;
    setError(null);
    start(async () => {
      const r = await saveBomPartsMap({ bom: review.bom, at: review.at, sig: review.sig });
      if (!r.ok) {
        setError(r.error);
        if (r.code === "stale") { const again = await reviewBomPartsMap({ bom: review.bom }); setReview(again.ok ? again.data : null); }
        return;
      }
      setReview(null);
      setDone(`${review.bom}: ${r.data} parts map line${r.data === 1 ? "" : "s"} saved — its Parts # papers count as units now.`);
      setGaps((g) => (g ? { ...g, boms: g.boms.filter((b) => b.bom !== review.bom) } : g));
      onSaved?.();
    });
  }

  if (compact && !review && !done && !error && !gaps?.boms.length) return null;
  return (
    <section className="overflow-hidden rounded-lg border" aria-label="BOMs with no parts map">
      <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">
        BOMs with no parts map{gaps && ` (${gaps.boms.length})`}
        <span className="ms-2 text-xs font-normal text-muted">their Parts # papers are counted as pieces, never as units, until the BOM has a map</span>
      </h3>
      {error && <p role="alert" className="border-t bg-bad-bg px-3 py-2 text-sm font-semibold text-bad-fg">{error}</p>}
      {done && <p role="status" className="border-t bg-ok-bg px-3 py-2 text-sm font-semibold text-ok-fg">{done}</p>}
      {gaps && !gaps.library && <p className="border-t px-3 py-2 text-xs text-warn-fg">Planning is not reachable: the cutting library cannot be read now.</p>}
      {!review && gaps && (gaps.boms.length ? (
        <TableFrame><table className="w-full min-w-[480px] border-collapse text-center text-sm">
          <thead className="bg-brand-fill text-xs text-white"><tr><th scope="col" className="p-2">BOM</th><th scope="col" className="p-2">Orders</th><th scope="col" className="p-2">Cut parts in the library</th><th scope="col" className="p-2">Parts map</th></tr></thead>
          <tbody>{gaps.boms.map((b) => (
            <tr key={b.bom} className="border-t">
              <td className="p-2 font-semibold">{b.bom}</td>
              <td className="p-2 tabnum">{b.orders || "new"}</td>
              <td className="p-2 tabnum">{b.libraryParts ?? "—"}</td>
              <td className="p-2">{b.libraryParts
                ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => seed(b.bom)} disabled={busy}>Seed from the library</button>
                : <Badge tone="warning" icon={<Unlink size={10} />} title="Add the BOM to the cutting library (Planning) first">{b.libraryParts === 0 ? "not in the library" : "library not read"}</Badge>}</td>
            </tr>))}</tbody>
        </table></TableFrame>
      ) : <p className="border-t px-3 py-2 text-sm text-ok-fg">Every BOM of the plan has a parts map.</p>)}
      {!gaps && !error && <p className="border-t px-3 py-2 text-sm text-muted" role="status">Checking the parts maps…</p>}
      {review && (
        <div className="border-t">
          <p className="px-3 py-2 text-sm">
            <b>{review.bom}</b>: {review.lines.length} map line{review.lines.length === 1 ? "" : "s"} from {review.libraryParts} cut parts of the library, each on the transformers&apos; parts form line its name has on the other BOMs. Nothing is saved before Save.
          </p>
          <TableFrame><table className="w-full min-w-[720px] border-collapse text-center text-sm">
            <thead className="bg-brand-fill text-xs text-white"><tr>
              <th scope="col" className="p-2">Component</th><th scope="col" className="p-2">Part #</th><th scope="col" className="p-2">Name</th><th scope="col" className="p-2">Pcs per unit</th>
              <th scope="col" className="p-2">Key part</th><th scope="col" className="p-2">Bent</th><th scope="col" className="p-2">Confidence</th><th scope="col" className="p-2">Library parts</th>
            </tr></thead>
            <tbody>{review.lines.map((l) => (
              <tr key={`${l.component}|${l.partNo}`} className="border-t">
                <td className="p-2">{l.component}</td><td className="p-2 tabnum">{l.partNo}</td><td className="p-2">{l.name}</td><td className="p-2 tabnum">{l.pcs}</td>
                <td className="p-2">{yesNo(l.key)}</td><td className="p-2">{yesNo(l.bent)}</td>
                <td className="p-2"><Badge tone={CONFIDENCE_TONE[l.confidence] ?? "neutral"}>{l.confidence}</Badge></td>
                <td className="p-2 text-xs">{l.libNames.join(" / ")}</td>
              </tr>))}</tbody>
          </table></TableFrame>
          {review.unplaced.length > 0 && (
            <p className="border-t px-3 py-2 text-xs text-muted">
              Not placed ({review.unplaced.length}: no other BOM&apos;s map names them; counted nowhere): {review.unplaced.map((u) => `${u.name} ×${u.qty}`).join(" · ")}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2 border-t px-3 py-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReview(null); setError(null); }} disabled={busy}>Back</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={busy}>{busy ? "Saving…" : `Save ${review.lines.length} line${review.lines.length === 1 ? "" : "s"}`}</button>
          </div>
        </div>
      )}
    </section>
  );
}
