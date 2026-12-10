"use client";

import { useEffect, useRef, useState } from "react";
import { BrickWall, Check, Copy, Pencil } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { TableFrame } from "@/components/DataTable";
import { useMaterial } from "@/components/MoMaterialPopup";
import { rowMaterialTotals } from "@/lib/domain/moMaterial";
import { formatQty } from "@/lib/domain/format";
import { Badge } from "@/components/Badge";

// A Close-out row's material, for ITS quantity: what each material of the
// row's order takes × the row's units, ready to be typed on the ERP's MO —
// one click on a figure copies it. Read only: the figures themselves are
// changed from the row's menu (Edit material…), the 🧱's own window.

/** Puts the text on the clipboard — the async API where the page may use it
 *  (https, localhost), else the old copy command through a hidden field. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** The figure as the ERP takes it: plain digits, a dot for decimals, no separators. */
const erpText = (n: number) => String(Math.round(n * 1000) / 1000);

export function RowMaterialQty({ rows, label, onClose, onEdit }: {
  /** The rows read together: each one's order, part and units. */
  rows: readonly { mo: string; item: string; qty: number }[];
  label: string;
  onClose: () => void;
  /** Opens the 🧱's window to change the figures. */
  onEdit?: () => void;
}) {
  const mos = [...new Set(rows.map((r) => r.mo))];
  const items = [...new Set(rows.map((r) => r.item))];
  const { data, error } = useMaterial(mos, items);
  const units = rows.reduce((n, r) => n + r.qty, 0);
  const totals = data ? rowMaterialTotals(rows, data.view.items) : null;
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async (code: string, qty: number) => {
    const ok = await copyText(erpText(qty));
    setFailed(!ok);
    setCopied(ok ? code : null);
    if (timer.current) clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(null), 1500);
  };
  const anyUnset = totals?.lines.some((l) => l.qty === null);
  return (
    <Modal
      icon={BrickWall}
      tone="material"
      title={<>Material for <span className="ltr">{label}</span> × <span className="tabnum">{formatQty(units)}</span></>}
      sub={data?.view.bom ? <>BOM <span className="ltr">{data.view.bom}</span> · {items.join(", ")} · click a figure to copy it</> : "Click a figure to copy it"}
      onClose={onClose}
      width="max-w-xl"
      focusField={false}
    >
      {error ? (
        <p className="text-sm text-bad-fg" role="alert">{error}</p>
      ) : !totals ? (
        <p className="text-sm text-muted" aria-live="polite">Reading the material…</p>
      ) : totals.lines.length === 0 ? (
        <p className="text-sm text-muted">No material is set for this order&apos;s part, and it has no BOM — set it from Edit material.</p>
      ) : (
        <TableFrame>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="px-2 py-1 font-semibold">Code</th>
                <th className="px-2 py-1 font-semibold">Material</th>
                <th className="px-2 py-1 font-semibold text-right">Qty</th>
              </tr>
            </thead>
            <tbody>
              {totals.lines.map((l) => {
                const done = copied === l.code;
                const unsetWords = rows.length > 1 && l.unset < rows.length ? `Not set on ${l.unset} of ${rows.length}` : "Not set";
                return (
                  <tr key={l.code} className="border-t">
                    <td className="px-2 py-1.5 ltr font-semibold whitespace-nowrap">{l.code}</td>
                    <td className="px-2 py-1.5 text-xs">{l.name || <span className="text-muted">—</span>}</td>
                    <td className="px-1 py-1 text-right whitespace-nowrap">
                      {l.qty === null ? (
                        <Badge
                          tone="warning"
                          title={`No actual figure is set for ${l.code} on this order — set it from Edit material.${l.bomQty > 0 ? ` (The BOM would give ${erpText(l.bomQty)}${l.uom ? ` ${l.uom}` : ""}.)` : ""}`}
                        >{unsetWords}</Badge>
                      ) : (
                        <button
                          type="button"
                          onClick={() => copy(l.code, l.qty!)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 tabnum font-bold transition-colors ${done ? "border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]" : "hover:bg-surface-2"}`}
                          title="Click to copy"
                          aria-label={`Copy ${erpText(l.qty)}${l.uom ? ` ${l.uom}` : ""} of ${l.code}`}
                        >
                          <span className="ltr">{erpText(l.qty)}</span>
                          {done ? <Check size={13} aria-hidden /> : <Copy size={13} className="text-muted" aria-hidden />}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}
      <div className="min-h-5 text-xs" aria-live="polite">
        {copied ? <span className="text-[var(--ok-fg)]">Copied {copied}.</span> : failed ? <span className="text-bad-fg">Could not copy — select the figure and copy it by hand.</span> : null}
      </div>
      {totals && totals.missing.length > 0 && (
        <p className="text-xs text-warn-fg">Not found on the plan: <span className="ltr">{totals.missing.join(", ")}</span> — left out of the figures.</p>
      )}
      {anyUnset && <p className="text-xs text-muted">Not set: no actual figure on the order for that material yet — set it from Edit material. A figure set to 0 shows 0.</p>}
      <ModalActions>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
        {onEdit && <button type="button" className="btn btn-sm btn-primary" onClick={onEdit}><Pencil size={13} aria-hidden /> Edit material</button>}
      </ModalActions>
    </Modal>
  );
}
