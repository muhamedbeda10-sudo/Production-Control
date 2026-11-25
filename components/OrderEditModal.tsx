"use client";

import { useEffect, useState, useTransition } from "react";
import { History, PencilLine, TriangleAlert } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { useConfirm } from "@/components/DataTable";
import { HistoryModal } from "@/components/HistoryModal";
import { editOrder, getOrderForEdit } from "@/app/orders/actions";
import { deptLabel } from "@/lib/domain/constants";
import { lowerQtyWarning, type OrderEditData, type OrderEditRow } from "@/lib/domain/registryView";

// "Edit order" — the ONE place an order's own data is changed, on both lines:
// the registry's fields, the Required quantity, the tracker's specs, the
// components a transformer needs, the MO itself and its Closed (Odoo)
// quantities. The Plan Tracker's rows, the LV sheet and the Orders Registry
// all open it; none of them edits a field in place any more.
//
// The order is read fresh when the popup opens (the screens' rows do not carry
// every field), with what this account may change: a part of the form that is
// not theirs reads, greyed. The save is guarded by the moment the order was
// read — someone else's save in between wins, and this one is told. A new MO
// renames the order and moves every record filed under it; a Required
// quantity below what is recorded is asked about first. Every change is kept
// by the database's audit log — History, at the foot.

type Part = "all" | "qty" | "specs";
type Field = { key: keyof OrderEditRow; label: string; wide?: boolean; long?: boolean; num?: boolean; part: Part };

const COMMON: Field[] = [
  { key: "bom", label: "BOM", part: "all" },
  { key: "soi", label: "SOI", part: "all" },
  { key: "customer", label: "Customer", wide: true, part: "all" },
  { key: "fgCode", label: "FG code", part: "all" },
  { key: "planQty", label: "Required qty", num: true, part: "qty" },
];
const TR_FIELDS: Field[] = [
  { key: "kva", label: "kVA", part: "all" },
  { key: "rating", label: "Rating", part: "all" },
  { key: "colorRal", label: "Colour (RAL)", part: "specs" },
  { key: "fins", label: "Fins", part: "specs" },
  { key: "crcSize", label: "CRC size", part: "specs" },
  { key: "sfm", label: "SFM", part: "specs" },
];
const LV_FIELDS: Field[] = [
  { key: "product", label: "Product", part: "all" },
  { key: "secItem", label: "SEC item", part: "all" },
  { key: "ospEncloser", label: "OSP encloser", num: true, part: "all" },
  { key: "colorRal", label: "Colour (RAL)", part: "all" },
];
const NOTES: Field[] = [
  { key: "remarks", label: "Remarks", wide: true, long: true, part: "all" },
];
const LV_NOTES: Field[] = [
  { key: "materialsRemarks", label: "Materials remarks", wide: true, long: true, part: "all" },
];

const NOT_YOURS = "Your account does not change this field — ask the admin";

export function OrderEditModal({ mo, onClose, onSaved }: { mo: string; onClose: () => void; onSaved?: (mo: string) => void }) {
  const [data, setData] = useState<OrderEditData | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [urgent, setUrgent] = useState(false);
  // a transformer's components, ticked as needed
  const [needed, setNeeded] = useState<Set<string>>(new Set());
  // the Closed (Odoo) totals as typed, by component
  const [odoo, setOdoo] = useState<Record<string, string>>({});
  // the transformer's description on every MO of its BOM
  const [specAll, setSpecAll] = useState(false);
  const [err, setErr] = useState("");
  const [history, setHistory] = useState(false);
  const [pending, startTransition] = useTransition();
  const [confirmIt, confirmDialog] = useConfirm();

  useEffect(() => {
    let live = true;
    getOrderForEdit(mo).then((res) => {
      if (!live) return;
      if (!res.ok) { setErr(res.error); return; }
      const o = res.order;
      setData(res);
      setUrgent(o.urgent);
      const v: Record<string, string> = { newMo: o.mo };
      for (const f of [...COMMON, ...TR_FIELDS, ...LV_FIELDS, ...NOTES, ...LV_NOTES]) v[f.key] = o[f.key] === null || o[f.key] === undefined ? "" : String(o[f.key]);
      setValues(v);
      setNeeded(new Set((res.components ?? []).filter((c) => c.needed).map((c) => c.item)));
      setOdoo(Object.fromEntries(res.odoo.map((l) => [l.item, String(l.closed)])));
    }).catch(() => live && setErr("Could not read the order — check the connection and try again."));
    return () => { live = false; };
  }, [mo]);

  const order = data?.order ?? null;
  const rights = data?.rights ?? null;
  const lv = order?.line === "LV";
  const may = (part: Part) => !!rights && (rights.all || (part !== "all" && rights[part]));
  const set = (k: string, v: string) => { setValues((s) => ({ ...s, [k]: v })); setErr(""); };

  // the Required quantity as typed, against the most recorded on the order
  const typedQty = Number(values.planQty);
  const qtyChanged = !!order && values.planQty !== String(order.planQty);
  const qtyWarning = data && qtyChanged && Number.isFinite(typedQty) ? lowerQtyWarning(typedQty, data.recorded, deptLabel) : null;
  // the components whose Closed total was changed
  const odooChanged = (data?.odoo ?? []).filter((l) => (odoo[l.item] ?? "").trim() !== "" && Number(odoo[l.item]) !== l.closed);

  async function save() {
    if (!order || !rights || !data) return;
    const newMo = (values.newMo ?? "").trim();
    if (rights.all && newMo && newMo !== order.mo) {
      const ok = await confirmIt({
        title: `Rename ${order.mo} to ${newMo}?`,
        body: <>Everything filed under {order.mo} moves to {newMo}: its Daily log records, weekly plans, worklists, material and Closing rows. A monthly sheet re-imported with the old MO would add it back as a new order.</>,
        confirmLabel: "Rename",
      });
      if (!ok) return;
    }
    if (qtyWarning) {
      const ok = await confirmIt({
        title: `Lower the Required quantity to ${typedQty}?`,
        body: <>{qtyWarning} Nothing recorded is deleted.</>,
        confirmLabel: "Lower it",
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("mo", order.mo);
    fd.set("updatedAt", order.updatedAt);
    if (qtyWarning) fd.set("confirmLower", "true");
    // only this line's fields, and only the parts this account changes — the server keeps the rest as it is
    const shown = [...COMMON, ...(lv ? LV_FIELDS : TR_FIELDS), ...NOTES, ...(lv ? LV_NOTES : [])];
    for (const f of shown) if (may(f.part)) fd.set(f.key, values[f.key] ?? "");
    if (rights.all) {
      fd.set("newMo", values.newMo ?? "");
      fd.set("urgent", String(urgent));
    }
    if (rights.components && data.components) fd.set("components", [...needed].join(","));
    if (rights.specs && specAll) fd.set("specAll", "true");
    if (rights.odoo) {
      for (const l of odooChanged) {
        fd.set(`odoo_${l.item}`, odoo[l.item].trim());
        fd.set(`odooBase_${l.item}`, String(l.closed));
      }
    }
    startTransition(async () => {
      const res = await editOrder(fd);
      if (res.ok) { onSaved?.(res.mo ?? order.mo); onClose(); }
      else setErr(res.error ?? "Failed");
    });
  }

  const input = (f: Field) => {
    const off = pending || !may(f.part);
    return (
      <label key={f.key} className={`flex flex-col gap-1 ${f.wide ? "sm:col-span-2" : ""}`} title={may(f.part) ? undefined : NOT_YOURS}>
        <span className="field-label !mb-0">{f.label}</span>
        {f.long ? (
          <textarea value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} rows={2} disabled={off} className="border rounded-md px-2 py-1 bg-surface text-sm disabled:opacity-60" />
        ) : (
          <input
            type={f.num ? "number" : "text"} min={f.num ? 0 : undefined} step={f.num ? 1 : undefined} inputMode={f.num ? "numeric" : undefined}
            value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} disabled={off}
            className={`ctl border rounded-md bg-surface disabled:opacity-60 ${f.num ? "tabnum" : ""}`}
          />
        )}
        {f.key === "planQty" && qtyWarning && (
          <span role="status" className="flex items-start gap-1 text-xs font-semibold text-warn-fg leading-snug"><TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden />{qtyWarning}</span>
        )}
      </label>
    );
  };

  return (
    <Modal icon={PencilLine} tone="brand" title={`Edit order ${mo}`} sub={order ? `${lv ? "LV panels" : "Transformers"} · ${order.bom}` : "Reading the order…"} onClose={onClose} busy={pending}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="text-sm">
        {!order && !err && <p className="text-muted p-2">Reading the order…</p>}
        {order && rights && data && (
          <>
            <ModalSection title="Order" hint={rights.all ? "A new MO renames the order everywhere its records are filed." : undefined}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 sm:col-span-2" title={rights.all ? undefined : NOT_YOURS}>
                  <span className="field-label !mb-0">MO</span>
                  <input type="text" value={values.newMo ?? ""} onChange={(e) => set("newMo", e.target.value)} disabled={pending || !rights.all} className="ctl border rounded-md bg-surface font-semibold disabled:opacity-60" />
                </label>
                {COMMON.map(input)}
                <label className="inline-flex items-center gap-2 font-semibold sm:col-span-2" title={rights.all ? undefined : NOT_YOURS}>
                  <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} disabled={pending || !rights.all} />
                  Urgent
                </label>
              </div>
            </ModalSection>
            <ModalSection title={lv ? "Panel" : "Transformer"}>
              <div className="grid gap-3 sm:grid-cols-3">{(lv ? LV_FIELDS : TR_FIELDS).map(input)}</div>
              {!lv && rights.specs && data.bomMates > 0 && (
                <label className="inline-flex items-start gap-2 text-xs">
                  <input type="checkbox" className="mt-0.5" checked={specAll} onChange={(e) => setSpecAll(e.target.checked)} disabled={pending} />
                  <span>Set this Colour, CRC size and SFM on the other {data.bomMates} MO{data.bomMates === 1 ? "" : "s"} of BOM {order.bom} too <span className="text-muted">— they describe the transformer; Fins stays each MO&apos;s own count</span></span>
                </label>
              )}
            </ModalSection>
            {data.components && (
              <ModalSection title="Components" hint="Which components this order needs. One not needed leaves the worklists and stops gating completion.">
                <div className="flex flex-wrap gap-x-4 gap-y-2" title={rights.components ? undefined : NOT_YOURS}>
                  {data.components.map((c) => (
                    <label key={c.item} className="inline-flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox" checked={needed.has(c.item)} disabled={pending || !rights.components}
                        onChange={(e) => { setNeeded((s) => { const n = new Set(s); if (e.target.checked) n.add(c.item); else n.delete(c.item); return n; }); setErr(""); }}
                      />
                      {c.item} <span className="text-xs font-normal text-muted">{c.label}{c.byRule ? "" : " · off by the KVA / rating rule"}</span>
                    </label>
                  ))}
                </div>
              </ModalSection>
            )}
            {data.odoo.length > 0 && (
              <ModalSection title="Closed on Odoo" hint="The quantities closed on the ERP — the Plan Tracker's Closed column. A new total is written on the Closing page and shows on the Daily log, like a closing ticked Done there.">
                <div className="grid gap-3 sm:grid-cols-3" title={rights.odoo ? undefined : NOT_YOURS}>
                  {data.odoo.map((l) => {
                    const typed = (odoo[l.item] ?? "").trim();
                    const diff = typed !== "" && Number.isFinite(Number(typed)) ? Number(typed) - l.closed : 0;
                    return (
                      <label key={l.item} className="flex flex-col gap-1">
                        <span className="field-label !mb-0">{lv ? l.label : `${l.item} · ${l.label}`}</span>
                        <span className="flex items-center gap-1.5">
                          <input
                            type="number" min={0} step={lv ? 1 : "any"} inputMode="decimal" value={odoo[l.item] ?? ""} disabled={pending || !rights.odoo}
                            onChange={(e) => { setOdoo((s) => ({ ...s, [l.item]: e.target.value })); setErr(""); }}
                            className="ctl border rounded-md bg-surface tabnum w-full min-w-0 disabled:opacity-60" aria-label={`${l.label} closed on Odoo`}
                          />
                          <span className="text-xs text-muted whitespace-nowrap tabnum">of {l.required}</span>
                        </span>
                        {diff !== 0 && <span className={`text-xs font-semibold tabnum ${diff > 0 ? "text-ok-fg" : "text-warn-fg"}`}>{diff > 0 ? `+${diff}` : diff} — was {l.closed}</span>}
                      </label>
                    );
                  })}
                </div>
              </ModalSection>
            )}
            <ModalSection title="Notes">
              <div className="grid gap-3 sm:grid-cols-2">{[...NOTES, ...(lv ? LV_NOTES : [])].map(input)}</div>
            </ModalSection>
          </>
        )}
        {/* the refusal sits in the bar that stays at the foot, in view however far the form scrolled */}
        <ModalActions start={
          <>
            {order && <button type="button" onClick={() => setHistory(true)} disabled={pending} className="btn btn-sm btn-ghost" title="Who changed this order and its records, and when — each field before and after"><History size={14} aria-hidden />History</button>}
            {err && <p role="alert" className="text-xs text-bad-fg font-semibold leading-snug">{err}</p>}
          </>
        }>
          <button type="button" onClick={onClose} disabled={pending} className="btn btn-sm btn-ghost">Cancel</button>
          <button type="submit" disabled={pending || !order} className="btn btn-sm btn-primary">{pending ? "Saving…" : "Save"}</button>
        </ModalActions>
      </form>
      {confirmDialog}
      {history && order && <HistoryModal title={order.mo} query={`mo=${encodeURIComponent(order.mo)}`} onClose={() => setHistory(false)} />}
    </Modal>
  );
}
