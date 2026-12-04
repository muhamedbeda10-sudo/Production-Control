"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { addOpeningOrder, editOpeningOrder, saveOpening, saveOpeningPart } from "@/app/handover/deskActions";
import { DESK_PRODUCTS, DESK_STAGES, OPENING_STAGES, STAGE_LABEL, stageApplies, type DeskProduct, type OpeningStage } from "@/lib/domain/productionDesk";
import type { OpeningRow } from "@/lib/server/productionDesk";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { Note } from "@/components/primitives";

// The opening balance (Daily log → Opening): every open order with the
// complete units it had at each stage on the day recording started, typed
// once; the desk's records count on top ("+3 → 15"). An order the app does
// not have yet is added on top; a stage's loose pieces go under Parts.

type Msg = Parameters<typeof Note>[0]["msg"];
const txt = (n: number | undefined) => (n ? String(n) : "");

export function OpeningBalance({ rows, todayISO }: { rows: OpeningRow[]; todayISO: string }) {
  const [asOf, setAsOf] = useState(todayISO);
  const [product, setProduct] = useState<DeskProduct | "">("");
  const [q, setQ] = useState("");
  const shown = rows.filter((r) => (!product || r.product === product) && (!q || `${r.mo} ${r.bom} ${r.soi ?? ""} ${r.name ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const field = "flex flex-col gap-1 text-xs font-semibold";

  return (
    <div className="space-y-4">
      <AddOrder />
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-surface-2 p-3">
        <label className={field}>
          Balance as of
          <input type="date" className="ctl" value={asOf} max={todayISO} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
        </label>
        <label className={field}>
          Product
          <select className="ctl" value={product} onChange={(e) => setProduct(e.target.value as DeskProduct | "")}>
            <option value="">All</option>
            {DESK_PRODUCTS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className={`${field} grow`}>
          Find
          <input className="ctl" value={q} placeholder="MO, BOM, SO…" onChange={(e) => setQ(e.target.value)} />
        </label>
        <span className="text-xs text-muted">{shown.length} of {rows.length} open orders</span>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead className="bg-brand-fill text-xs text-white">
            <tr>
              <th className="p-2 text-left">Order</th>
              <th className="p-2 text-right">Plan</th>
              {OPENING_STAGES.map((s) => <th key={s} className="p-2 text-center">{STAGE_LABEL[s]}</th>)}
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => <OrderRow key={r.mo} r={r} asOf={asOf} />)}
            {shown.length === 0 && <tr><td colSpan={OPENING_STAGES.length + 3} className="p-3 text-muted">No open order here — add one above.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Each figure is the complete units that finished the stage by the day above. Under it, what was recorded since and the total now.</p>
    </div>
  );
}

function OrderRow({ r, asOf }: { r: OpeningRow; asOf: string }) {
  const router = useRouter();
  const init = () => Object.fromEntries(OPENING_STAGES.map((s) => [s, txt(r.opening[s])])) as Record<OpeningStage, string>;
  const [draft, setDraft] = useState(init);
  const [base, setBase] = useState(r);
  if (base !== r) { setBase(r); setDraft(init()); }
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, start] = useTransition();
  const [partsOpen, setPartsOpen] = useState(false);
  const changed = OPENING_STAGES.some((s) => draft[s] !== txt(r.opening[s]));
  const [closing, setClosing] = useState(false);

  function editOrder(what: { due?: string; close?: string }) {
    const fd = new FormData();
    fd.set("mo", r.mo);
    for (const [k, v] of Object.entries(what)) fd.set(k, v ?? "");
    setClosing(false);
    start(async () => {
      const res = await editOpeningOrder(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
      setMsg(res.ok ? { ok: true, text: what.close ? "Closed" : "Due date saved" } : { ok: false, text: res.error });
      if (res.ok) router.refresh();
    });
  }

  function save() {
    const fd = new FormData();
    fd.set("mo", r.mo);
    fd.set("date", asOf);
    for (const s of OPENING_STAGES) if (draft[s] !== txt(r.opening[s])) fd.set(s, draft[s]);
    start(async () => {
      const res = await saveOpening(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
      setMsg(res.ok ? { ok: true, text: "Saved" } : { ok: false, text: res.error });
      if (res.ok) router.refresh();
    });
  }

  return (
    <>
      <tr className="border-t align-top">
        <td className="p-2">
          <span className="font-semibold">{r.mo}</span> <span className="text-xs text-muted">{r.product}{r.onHold ? " · on hold" : ""}</span>
          <span className="block text-xs">{r.bom}{r.soi ? ` · ${r.soi}` : ""}</span>
          {r.name && <span className="block text-xs text-muted">{r.name}</span>}
          <label className="mt-1 flex items-center gap-1 text-xs text-muted">
            Due
            <input type="date" className="ctl py-0.5 text-xs" defaultValue={r.dueISO ?? ""} disabled={saving} aria-label={`${r.mo} due date`}
              onBlur={(e) => e.target.value !== (r.dueISO ?? "") && editOrder({ due: e.target.value })} />
          </label>
        </td>
        <td className="p-2 text-right font-semibold tabnum">{r.planQty}</td>
        {OPENING_STAGES.map((s) => {
          const ok = stageApplies(s, r.product);
          const rec = r.recorded[s] ?? 0;
          const now = (Number(draft[s]) || 0) + rec;
          return (
            <td key={s} className="p-1.5 text-center">
              {ok ? (
                <>
                  <input type="number" min={0} max={r.planQty} step={1} inputMode="numeric" className="ctl w-16 text-center tabnum" value={draft[s]}
                    aria-label={`${r.mo} ${STAGE_LABEL[s]}`} onChange={(e) => { setMsg(null); setDraft((d) => ({ ...d, [s]: e.target.value })); }} />
                  {rec !== 0 && <span className="block text-[11px] text-muted tabnum">+{rec} → {now}</span>}
                </>
              ) : <span className="text-muted">—</span>}
            </td>
          );
        })}
        <td className="p-2 text-right">
          <div className="flex flex-col items-end gap-1">
            <button type="button" className="btn btn-primary btn-sm" disabled={!changed || saving} onClick={save}>
              {saving && <Loader2 size={12} className="animate-spin" aria-hidden />} Save
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPartsOpen((o) => !o)}>Parts{r.parts.length ? ` (${r.parts.length})` : ""}</button>
            <button type="button" className={`btn btn-sm ${closing ? "btn-danger" : "btn-ghost"}`} disabled={saving} title="It is not open on the floor any more: it leaves the desk and this list"
              onClick={() => (closing ? editOrder({ close: "1" }) : setClosing(true))}>{closing ? "Close it?" : "Close order"}</button>
            <Note msg={msg} />
          </div>
        </td>
      </tr>
      {partsOpen && (
        <tr className="bg-surface-2/50">
          <td colSpan={OPENING_STAGES.length + 3} className="p-2">
            <Parts r={r} asOf={asOf} />
          </td>
        </tr>
      )}
    </>
  );
}

function Parts({ r, asOf }: { r: OpeningRow; asOf: string }) {
  const router = useRouter();
  const [stage, setStage] = useState<string>("Cut");
  const [part, setPart] = useState("");
  const [qty, setQty] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, start] = useTransition();
  function send(p: { stage: string; part: string; qty: string }) {
    const fd = new FormData();
    fd.set("mo", r.mo);
    fd.set("date", asOf);
    fd.set("stage", p.stage);
    fd.set("part", p.part);
    fd.set("qty", p.qty);
    start(async () => {
      const res = await saveOpeningPart(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
      setMsg(res.ok ? { ok: true, text: "Saved" } : { ok: false, text: res.error });
      if (res.ok) { setPart(""); setQty(""); router.refresh(); }
    });
  }
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-muted">Pieces of a part done by the day above, beyond the complete units — e.g. 8 tank side walls cut.</p>
      {r.parts.length > 0 && (
        <ul className="space-y-1">
          {r.parts.map((p) => (
            <li key={`${p.stage}|${p.part}`} className="flex items-center gap-2">
              <span className="w-24 font-semibold">{STAGE_LABEL[p.stage as OpeningStage] ?? p.stage}</span>
              <span className="grow">{p.part}</span>
              <span className="tabnum">{p.qty} pcs</span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={() => send({ stage: p.stage, part: p.part, qty: "0" })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send({ stage, part, qty }); }}>
        <select className="ctl" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
          {DESK_STAGES.filter((s) => stageApplies(s, r.product)).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        <input className="ctl grow" required value={part} placeholder="Part (code or name)" onChange={(e) => setPart(e.target.value)} aria-label="Part" />
        <input className="ctl w-20 tabnum" required type="number" min={1} step={1} inputMode="numeric" value={qty} placeholder="pcs" onChange={(e) => setQty(e.target.value)} aria-label="Pieces" />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>Add</button>
        <Note msg={msg} />
      </form>
    </div>
  );
}

function AddOrder() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, start] = useTransition();
  const field = "flex flex-col gap-1 text-xs font-semibold";
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    start(async () => {
      const res = await addOpeningOrder(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
      setMsg(res.ok ? { ok: true, text: `${fd.get("mo")} added — type its balance below.` } : { ok: false, text: res.error });
      if (res.ok) {
        // the product and the BOM stay: a BOM's orders often come together
        for (const k of ["soi", "mo", "name", "planQty", "due"]) {
          const el = form.elements.namedItem(k);
          if (el instanceof HTMLInputElement) el.value = "";
        }
        router.refresh();
      }
    });
  }
  if (!open) return <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}><Plus size={14} aria-hidden /> Add an open order</button>;
  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg border p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        <label className={field}>Product
          <select name="product" className="ctl" defaultValue="TX">{DESK_PRODUCTS.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        </label>
        <label className={field}>SO / SOI<input name="soi" className="ctl" /></label>
        <label className={field}>MO<input name="mo" className="ctl" required /></label>
        <label className={field}>BOM (FG code)<input name="bom" className="ctl" required /></label>
        <label className={field}>Product name<input name="name" className="ctl" placeholder="Transformer 1000 kVA" /></label>
        <label className={field}>Plan qty<input name="planQty" className="ctl tabnum" type="number" min={1} step={1} inputMode="numeric" required /></label>
        <label className={field}>Due date<input name="due" className="ctl" type="date" /></label>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Note msg={msg} className="text-sm" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Close</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>{saving && <Loader2 size={12} className="animate-spin" aria-hidden />} Add order</button>
      </div>
    </form>
  );
}
