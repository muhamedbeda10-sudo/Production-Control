"use client";

import { useEffect, useState, useTransition } from "react";
import { PencilLine } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { useConfirm } from "@/components/DataTable";
import { editOrder, getOrderForEdit } from "@/app/orders/actions";
import type { OrderEditRow } from "@/lib/domain/registryView";

// "Edit order" from the Plan Tracker's right-click: every field of one order
// at once — the MO itself included. The order is read fresh when the popup
// opens (the tracker's rows do not carry every field), and the save is
// guarded by the moment it was read: someone else's save in between wins,
// and this one is told. A new MO renames the order and moves every record
// filed under it (lib/server/orderRename.ts) — asked first.

type Field = { key: keyof OrderEditRow; label: string; wide?: boolean; long?: boolean; num?: boolean; hint?: string };

const COMMON: Field[] = [
  { key: "bom", label: "BOM" },
  { key: "soi", label: "SOI" },
  { key: "customer", label: "Customer", wide: true },
  { key: "fgCode", label: "FG code" },
  { key: "planQty", label: "Plan qty", num: true },
];
const TR_FIELDS: Field[] = [
  { key: "kva", label: "kVA" },
  { key: "rating", label: "Rating" },
  { key: "colorRal", label: "Colour (RAL)" },
  { key: "fins", label: "Fins" },
  { key: "crcSize", label: "CRC size" },
  { key: "sfm", label: "SFM" },
];
const LV_FIELDS: Field[] = [
  { key: "product", label: "Product" },
  { key: "secItem", label: "SEC item" },
  { key: "ospEncloser", label: "OSP encloser", num: true },
];
const NOTES: Field[] = [
  { key: "remarks", label: "Remarks", wide: true, long: true },
];
const LV_NOTES: Field[] = [
  { key: "materialsRemarks", label: "Materials remarks", wide: true, long: true },
];

export function OrderEditModal({ mo, onClose, onSaved }: { mo: string; onClose: () => void; onSaved?: (mo: string) => void }) {
  const [order, setOrder] = useState<OrderEditRow | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [urgent, setUrgent] = useState(false);
  const [err, setErr] = useState("");
  const [pending, startTransition] = useTransition();
  const [confirmIt, confirmDialog] = useConfirm();

  useEffect(() => {
    let live = true;
    getOrderForEdit(mo).then((res) => {
      if (!live) return;
      if (!res.ok) { setErr(res.error); return; }
      const o = res.order;
      setOrder(o);
      setUrgent(o.urgent);
      const v: Record<string, string> = { newMo: o.mo };
      for (const f of [...COMMON, ...TR_FIELDS, ...LV_FIELDS, ...NOTES, ...LV_NOTES]) v[f.key] = o[f.key] === null || o[f.key] === undefined ? "" : String(o[f.key]);
      setValues(v);
    }).catch(() => live && setErr("Could not read the order — check the connection and try again."));
    return () => { live = false; };
  }, [mo]);

  const lv = order?.line === "LV";
  const set = (k: string, v: string) => { setValues((s) => ({ ...s, [k]: v })); setErr(""); };

  async function save() {
    if (!order) return;
    const newMo = (values.newMo ?? "").trim();
    if (newMo && newMo !== order.mo) {
      const ok = await confirmIt({
        title: `Rename ${order.mo} to ${newMo}?`,
        body: <>Everything filed under {order.mo} moves to {newMo}: its Daily log records, weekly plans, worklists, material and Closed log rows. A monthly sheet re-imported with the old MO would add it back as a new order.</>,
        confirmLabel: "Rename",
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mo", order.mo);
    fd.set("updatedAt", order.updatedAt);
    fd.set("urgent", String(urgent));
    for (const [k, v] of Object.entries(values)) fd.set(k, v);
    // the other line's fields go back as they were
    for (const f of lv ? TR_FIELDS : [...LV_FIELDS, ...LV_NOTES]) fd.set(f.key, order[f.key] === null ? "" : String(order[f.key]));
    startTransition(async () => {
      const res = await editOrder(fd);
      if (res.ok) { onSaved?.(res.mo ?? order.mo); onClose(); }
      else setErr(res.error ?? "Failed");
    });
  }

  const input = (f: Field) => (
    <label key={f.key} className={`flex flex-col gap-1 ${f.wide ? "sm:col-span-2" : ""}`}>
      <span className="field-label !mb-0">{f.label}</span>
      {f.long ? (
        <textarea value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} rows={2} disabled={pending} className="border rounded-md px-2 py-1 bg-surface text-sm" />
      ) : (
        <input
          type={f.num ? "number" : "text"} min={f.num ? 0 : undefined} step={f.num ? 1 : undefined}
          value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} disabled={pending}
          className={`ctl border rounded-md bg-surface ${f.num ? "tabnum" : ""}`}
        />
      )}
    </label>
  );

  return (
    <Modal icon={PencilLine} tone="brand" title={`Edit order ${mo}`} sub={order ? `${lv ? "LV panels" : "Transformers"} · ${order.bom}` : "Reading the order…"} onClose={onClose} busy={pending}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="text-sm">
        {!order && !err && <p className="text-muted p-2">Reading the order…</p>}
        {order && (
          <>
            <ModalSection title="Order" hint="A new MO renames the order everywhere its records are filed.">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="field-label !mb-0">MO</span>
                  <input type="text" value={values.newMo ?? ""} onChange={(e) => set("newMo", e.target.value)} disabled={pending} className="ctl border rounded-md bg-surface font-semibold" />
                </label>
                {COMMON.map(input)}
                <label className="inline-flex items-center gap-2 font-semibold sm:col-span-2">
                  <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} disabled={pending} />
                  Urgent
                </label>
              </div>
            </ModalSection>
            <ModalSection title={lv ? "Panel" : "Transformer"}>
              <div className="grid gap-3 sm:grid-cols-3">{(lv ? LV_FIELDS : TR_FIELDS).map(input)}</div>
            </ModalSection>
            <ModalSection title="Notes">
              <div className="grid gap-3 sm:grid-cols-2">{[...NOTES, ...(lv ? LV_NOTES : [])].map(input)}</div>
            </ModalSection>
          </>
        )}
        {/* the refusal sits in the bar that stays at the foot, in view however far the form scrolled */}
        <ModalActions start={err ? <p role="alert" className="text-xs text-bad-fg font-semibold leading-snug">{err}</p> : undefined}>
          <button type="button" onClick={onClose} disabled={pending} className="btn btn-sm btn-ghost">Cancel</button>
          <button type="submit" disabled={pending || !order} className="btn btn-sm btn-primary">{pending ? "Saving…" : "Save"}</button>
        </ModalActions>
      </form>
      {confirmDialog}
    </Modal>
  );
}
