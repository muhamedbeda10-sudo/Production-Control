"use client";

import { useState, useTransition } from "react";
import { useConfirm } from "@/components/DataTable";
import { Note } from "@/components/primitives";
import { deptLabel } from "@/lib/domain/constants";
import { spreadLooseBomOutput } from "@/app/handover/actions";
import type { LooseBom } from "@/lib/domain/looseOutput";
import { AlertTriangle } from "lucide-react";

const partWords = (b: LooseBom) => b.parts.map((p) => `${deptLabel(p.dept)} ${p.item} ${p.qty}`).join(" · ");

/** The BOMs whose Daily log rows carry no MO — pieces that count on no
 *  order, so the tracker misses them. On the Daily log
 *  (`canSpread`) each BOM has the button that puts them on its MOs in the
 *  fill order; the Plan Tracker only shows them and points there. */
export function LooseOutputBanner({ boms, canSpread = false, where = "tracker" }: { boms: LooseBom[]; canSpread?: boolean; where?: "tracker" | "log" }) {
  const [confirmIt, confirmDialog] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (boms.length === 0) return null;

  async function spread(b: LooseBom) {
    const ok = await confirmIt({
      title: `Spread ${b.rows} row${b.rows === 1 ? "" : "s"} of ${b.bom} onto its MOs?`,
      body: <>Each piece goes on the BOM&apos;s open MOs in the fill order (the weekly plan&apos;s first, then the monthly sheet&apos;s rows), each MO taking only the room its chain leaves it. What fits nowhere stays on the BOM; every row moved says so in its Daily log note.</>,
      items: b.parts.map((p) => `${deptLabel(p.dept)} · ${p.item} — ${p.qty} pcs`),
      confirmLabel: "Spread in the fill order",
    });
    if (!ok) return;
    const fd = new FormData();
    fd.set("bom", b.bom);
    startTransition(async () => {
      const res = await spreadLooseBomOutput(fd);
      setMsg(res.ok ? { ok: true, text: `${b.bom}: ${res.message}` } : { ok: false, text: res.error ?? "Failed" });
    });
  }

  return (
    <div className="no-print mb-2 rounded-lg border border-warn-fg/40 bg-warn-bg px-3 py-2 text-sm text-warn-fg">
      {confirmDialog}
      <b><AlertTriangle size={13} className="inline -mt-0.5 me-1" aria-hidden />{boms.length} BOM{boms.length === 1 ? "" : "s"}</b> carry Daily log rows with no MO — they count on no order{where === "tracker" ? " — spread them onto their MOs from the Daily log" : ""}:
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {boms.map((b) => (
          <li key={b.bom} className="inline-flex flex-wrap items-center gap-2">
            <span className="font-semibold ltr">{b.bom}</span>
            <span className="tabnum">{partWords(b)}</span>
            {canSpread && (
              <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => spread(b)} title={`Put the ${b.rows} row(s) of ${b.bom} without an MO on its open MOs in the fill order`}>
                Spread over its MOs
              </button>
            )}
          </li>
        ))}
      </ul>
      <Note msg={msg} className="mt-1" />
    </div>
  );
}
