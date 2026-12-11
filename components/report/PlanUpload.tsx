"use client";

import { Select, Checkbox, Segmented } from "@/components/primitives";
import { TableFrame } from "@/components/DataTable";
import { useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { CalendarPlus, Sparkles } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { confirmOrder, confirmPlanUpload, findPlanColumns, orderForm, reviewOrder, reviewPlanUpload, type AnyTypedOrder, type PlanIssues, type PlanKind } from "@/app/tracker/planUploadActions";
import type { TypedOrder } from "@/lib/tracking/planUpload";
import type { TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";
import type { PlanReview } from "@/lib/server/tracking";
import { usdText } from "@/lib/domain/ai";
import { moShort } from "@/lib/domain/mo";
import { screenLineOf } from "@/lib/domain/lines";

// the parts maps load when they are shown (#386): a plan review's "no parts map" list, the Parts maps tab; the Plan
// Tracker's first load stays within its budget
const PartsMapGaps = dynamic(() => import("./PartsMapGaps").then((m) => m.PartsMapGaps));
const PartsMaps = dynamic(() => import("./PartsMaps").then((m) => m.PartsMaps), { loading: () => <p className="text-sm text-muted" role="status">Reading the parts maps…</p> });

// "Plan orders" on the Plan Tracker (Beda 09-12 18:01, D219 + D220; LV / MB #243): a monthly plan file (MM-YYYY
// sheet) — the transformers', the LV panels' (Sub-Station) or the meter boxes' — or one order added / changed by hand,
// compared with its plan list; the review lists the new orders, the changed quantities and the orders whose figures
// move, and nothing is written before Confirm.

/** Each plan's name, and its file as the planning department names it. */
const PLAN_LABEL: Record<PlanKind, string> = { TX: "Transformers", LV: "LV panels (USS / PSS)", MB: "Meter boxes" };
/** The plan's name inside a sentence. */
const PLAN_NOUN: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel (USS / PSS)", MB: "meter box" };
const FILE_HINT: Record<PlanKind, string> = {
  TX: "the Transformers Production Plan: sheet MM-YYYY, orders from row 3",
  LV: "the Sub-Station Production Plan: sheet MM-YYYY, orders from row 3",
  MB: "the Meter Box Production Plan: sheet MM-YYYY, orders from row 3",
};

type Cell = string | number | boolean | null;
const txt = (v: Cell) => (v === null || v === "" ? "—" : String(v));
const diffText = (list: { field: string; was: Cell; now: Cell }[]) => list.map((s) => `${s.field}: ${txt(s.was)} → ${txt(s.now)}`).join(" · ");
/** New orders plus orders whose quantity / remark Confirm changes. */
const changesOf = (r: PlanReview) => r.added.length + r.changed.filter((c) => c.set.length).length;

function Section({ title, count, note, children }: { title: string; count: number; note?: string; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section className="rounded-card border">
      <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">{title} ({count}){note && <span className="ms-2 text-xs font-normal text-muted">{note}</span>}</h3>
      <TableFrame density="own" enlarge={false}><table className="w-full min-w-[560px] border-collapse text-center text-sm">{children}</table></TableFrame>
    </section>
  );
}

type ColumnsFound = Extract<Awaited<ReturnType<typeof findPlanColumns>>, { ok: true }>["data"];
/** A refusal, read for the issues (and the layout flag) it may carry as its detail (ADR 0035). */
type MayCarry = { detail?: PlanIssues };
/** A blank cell: a dash on screen, "none" to a screen reader. */
const None = () => <><span aria-hidden>—</span><span className="sr-only">none</span></>;
/** The columns the AI found in a file whose layout changed (#248): checked by the server, shown before they are used. */
function ColumnsView({ found }: { found: ColumnsFound }) {
  return (
    <section className="rounded-card border" aria-label="The columns the AI found">
      <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">
        The columns the AI found<span className="ms-2 text-xs font-normal text-muted">orders from row {found.answer.firstRow} · {usdText(found.costUsd)} · the app reads every figure itself</span>
      </h3>
      <TableFrame enlarge={false}>
      <table className="w-full min-w-[420px] border-collapse text-center text-sm">
        <thead><tr className="text-xs text-muted"><th scope="col" className="px-2 py-1">Field</th><th scope="col" className="px-2 py-1">Column</th><th scope="col" className="px-2 py-1">Its header in the file</th></tr></thead>
        <tbody>
          {found.view.map((v) => (
            <tr key={v.field} className="border-t"><td className="px-2 py-1">{v.field}</td><td className="px-2 py-1 font-mono font-semibold">{v.column ?? <None />}</td><td className="px-2 py-1">{v.header || <None />}</td></tr>
          ))}
        </tbody>
      </table>
      </TableFrame>
      {found.answer.note && <p className="border-t px-3 py-2 text-xs text-muted">{found.answer.note}</p>}
    </section>
  );
}

/** What a changed order's row says beside its change (#400): it is cancelled, its model corrected, and the production
 *  already recorded on it (those pieces move: the list of orders whose figures move says where). */
function ChangeNote({ c }: { c: PlanReview["changed"][number] }) {
  const said = [c.cancel && "Cancels the order", c.model && "Corrects the model"].filter(Boolean).join(" · ");
  if (!said && !c.recorded) return null;
  return (
    <span className="mt-1 block text-xs">
      {said && <span className="font-semibold">{said}</span>}
      {c.recorded > 0 && (c.cancel || c.model) && <span className="block font-semibold text-warn-fg">{c.recorded} production row{c.recorded === 1 ? "" : "s"} recorded on this MO: their pieces move (below)</span>}
    </span>
  );
}

/** The review of a file or of one order: what Confirm would change. `fix`: a file's model differences the person
 *  ticks to apply (#400), with the MOs ticked. */
function ReviewView({ review, fix }: { review: PlanReview; fix?: { ticked: ReadonlySet<string>; toggle: (mo: string) => void; busy: boolean } }) {
  const changes = changesOf(review), tx = review.line === "TX";
  const set = review.changed.filter((c) => c.set.length), kept = review.changed.filter((c) => c.kept.length);
  return (
    <>
      <p className="text-sm">
        <b>{review.month}</b>: {review.units.mos[0]} orders / {review.units.qty[0]} units now → <b>{review.units.mos[1]} orders / {review.units.qty[1]} units</b> after Confirm.
        {changes === 0 && <span className="ms-2 font-semibold text-ok-fg">The list already has this: nothing to change.</span>}
      </p>
      <Section title="New orders" count={review.added.length} note={tx ? "'-' on the items the model does not have" : "OSP: bought outside, not counted on the floor"}>
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">{tx ? "BOM" : "Design / FG"}</th><th className="p-2">Qty</th><th className="p-2">Not needed</th><th className="p-2">{tx ? "Remarks" : "Product"}</th></tr></thead>
        <tbody>{review.added.map((a) => (
          <tr key={a.mo} className="border-t">
            <td className="p-2 font-semibold">{moShort(a.mo)}</td><td className="p-2">{a.bom}</td><td className="p-2 tabnum">{a.qty}</td>
            <td className="p-2 text-xs">{a.unknownBom ? <span className="font-semibold text-warn-fg">BOM not known: every component counted</span> : a.marked.join(", ") || "—"}</td>
            <td className="p-2 text-xs">{a.remark || "—"}</td>
          </tr>))}</tbody>
      </Section>
      <Section title="Changed orders" count={set.length}>
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Change</th></tr></thead>
        <tbody>{set.map((c) => (
          <tr key={c.mo} className="border-t"><td className="p-2 font-semibold">{moShort(c.mo)}</td><td className="p-2">{diffText(c.set)}<ChangeNote c={c} /></td></tr>))}</tbody>
      </Section>
      <Section title="Orders whose figures move" count={review.moved.length} note="production goes to the oldest open order of the BOM">
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Month</th><th className="p-2">Done now</th><th className="p-2">Done after</th><th className="p-2">Status after</th></tr></thead>
        <tbody>{review.moved.map((m) => (
          <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{moShort(m.mo)}</td><td className="p-2">{m.month}</td><td className="p-2 tabnum">{m.was ? `${m.was.done} (${m.was.status})` : "new"}</td><td className="p-2 tabnum font-semibold">{m.now.done}</td><td className="p-2">{m.now.status}</td></tr>))}</tbody>
      </Section>
      <Section title="Model differences not applied" count={kept.length} note={fix ? "they change the order's model: tick the ones the file has right, to correct the list" : "they change the order's model"}>
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">List → file</th>{fix && <th className="p-2">Correct the list</th>}</tr></thead>
        <tbody>{kept.map((c) => (
          <tr key={c.mo} className="border-t">
            <td className="p-2 font-semibold">{moShort(c.mo)}</td><td className="p-2">{diffText(c.kept)}{c.recorded > 0 && <span className="mt-1 block text-xs font-semibold text-warn-fg">{c.recorded} production row{c.recorded === 1 ? "" : "s"} recorded on this MO</span>}</td>
            {fix && <td className="p-2"><Checkbox label={<span className="sr-only">Correct {moShort(c.mo)} as the file has it</span>} checked={false} disabled={fix.busy} onChange={() => fix.toggle(c.mo)} /></td>}
          </tr>))}</tbody>
      </Section>
      {fix && fix.ticked.size > 0 && (
        <p className="text-xs text-muted" role="status">
          {fix.ticked.size} order{fix.ticked.size === 1 ? "" : "s"} corrected as the file has {fix.ticked.size === 1 ? "it" : "them"} (under Changed orders) ·{" "}
          <button type="button" className="font-semibold text-brand-ink underline" disabled={fix.busy} onClick={() => [...fix.ticked].forEach(fix.toggle)}>Undo</button>
        </p>
      )}
      <Section title="In the list, not in the file" count={review.notInFile.length} note="left as they are">
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Qty</th></tr></thead>
        <tbody>{review.notInFile.map((m) => <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{moShort(m.mo)}</td><td className="p-2 tabnum">{txt(m.qty)}</td></tr>)}</tbody>
      </Section>
      <Section title="Not tracked: left out" count={review.skipped.length} note="products this line does not follow in the app">
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Product</th><th className="p-2">Qty</th></tr></thead>
        <tbody>{review.skipped.map((m) => <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{moShort(m.mo)}</td><td className="p-2">{m.product}</td><td className="p-2 tabnum">{txt(m.qty)}</td></tr>)}</tbody>
      </Section>
      <Section title="Kept under another month" count={review.otherMonth.length} note="the list has them once, under their month">
        <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Month in the list</th></tr></thead>
        <tbody>{review.otherMonth.map((m) => <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{moShort(m.mo)}</td><td className="p-2">{m.month}</td></tr>)}</tbody>
      </Section>
      {/* the transformers' parts maps (#268): the LV panels' and meter boxes' papers use their line's form legend */}
      {tx && <PartsMapGaps compact extra={review.added.map((a) => a.bom)} />}
    </>
  );
}

type Mode = "file" | "order" | "maps";
const BLANK: TypedOrder = { month: "", mo: "", bom: "", qty: 0, fg: "", soi: "", kva: null, kv: "", type: "", remark: "", coreOsp: false, tankOsp: false };
const BOX_BLANK: TypedBoxOrder = { month: "", mo: "", product: "", fg: "", soi: "", design: "", sec: "", qty: 0, osp: false };

/** One LV panel or meter box order: find it by MO (its quantity comes in to edit) or type a new one. */
/** The order's plan month: picked for a new order; an order of the list keeps its month, unless it sits in two or more
 *  (REC-7): then the month to change is picked among them, and its row is fetched. */
function MonthPick({ month, months, found, split, busy, set, onMonth }: { month: string; months: string[]; found: boolean | null; split: string[]; busy: boolean; set: (m: string) => void; onMonth: (m: string) => void }) {
  const choose = !!found && split.length > 1;
  return (
    <Select compact value={month} disabled={busy || (!!found && !choose)} onChange={(e) => (choose ? onMonth(e.target.value) : set(e.target.value))} aria-describedby={choose ? "plan-month-split" : undefined}>
      {!choose && <option value="">Pick…</option>}
      {(choose ? split : months).map((m) => <option key={m}>{m}</option>)}
    </Select>
  );
}

/** An order of the list is cancelled by taking its quantity to 0 (the engine then counts nothing on it); Review shows
 *  what moves, Confirm asks why (#400). */
function CancelOrder({ qty, busy, onCancel }: { qty: number; busy: boolean; onCancel: () => void }) {
  if (qty === 0) return <span className="text-xs font-semibold text-warn-fg">Quantity 0: Confirm cancels the order</span>;
  return <button type="button" className="btn btn-ghost btn-sm ms-auto" onClick={onCancel} disabled={busy} title="Sets the quantity to 0: Review shows what moves, and Confirm asks why">Cancel the order</button>;
}

function BoxOrderForm({ plan, order, setOrder, months, found, split, onMonth, onFind, busy }: { plan: "LV" | "MB"; order: TypedBoxOrder; setOrder: (o: TypedBoxOrder) => void; months: string[]; found: boolean | null; split: string[]; onMonth: (m: string) => void; onFind: () => void; busy: boolean }) {
  const set = <K extends keyof TypedBoxOrder>(k: K, v: TypedBoxOrder[K]) => setOrder({ ...order, [k]: v });
  const locked = busy || !!found; // an order of the list keeps its SOI, SEC item and OSP: its quantity and model change (#400)
  const field = (label: string, el: React.ReactNode) => <label className="flex flex-col gap-1 text-xs font-semibold">{label}{el}</label>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        {field("MO", <input type="text" className="ctl w-56" value={order.mo} disabled={busy} placeholder="SF01/MO/16637" onChange={(e) => set("mo", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") onFind(); }} />)}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFind} disabled={busy || !order.mo.trim()}>Find</button>
        {found !== null && <span className={`text-xs font-semibold ${found ? "text-ok-fg" : "text-muted"}`}>{found ? "In the list: change its quantity, or correct its product, FG or BOM" : "Not in the list: a new order"}</span>}
        {found && split.length > 1 && <span id="plan-month-split" className="text-xs font-semibold text-warn-fg">In {split.length} plan months: pick the month to change</span>}
        {found && <CancelOrder qty={order.qty} busy={busy} onCancel={() => set("qty", 0)} />}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field("Plan month", <MonthPick month={order.month} months={months} found={found} split={split} busy={busy} set={(m) => set("month", m)} onMonth={onMonth} />)}
        {field("Product", plan === "LV"
          ? <Select compact value={order.product} disabled={busy} onChange={(e) => set("product", e.target.value)}><option value="">Pick…</option><option>USS</option><option>PSS</option></Select>
          : <input type="text" className="ctl" value={order.product} disabled={busy} placeholder="DMB GI V2.3" onChange={(e) => set("product", e.target.value)} />)}
        {field("Quantity", <input className="ctl text-center tabnum" type="number" min={0} step={1} inputMode="numeric" value={String(order.qty)} disabled={busy} onChange={(e) => set("qty", Number(e.target.value))} />)}
        {field("FG", <input type="text" className="ctl" value={order.fg} disabled={busy} onChange={(e) => set("fg", e.target.value)} />)}
        {field("SOI", <input type="text" className="ctl" value={order.soi ?? ""} disabled={locked} onChange={(e) => set("soi", e.target.value)} />)}
        {plan === "LV" && field("BOM", <input type="text" className="ctl" value={order.design ?? ""} disabled={busy} onChange={(e) => set("design", e.target.value)} />)}
        {field("SEC item", <input type="text" className="ctl" value={order.sec ?? ""} disabled={locked} onChange={(e) => set("sec", e.target.value)} />)}
      </div>
      <Checkbox label={plan === "LV" ? "Enclosure outsourced (OSP)" : "Bought outside whole (OSP)"} checked={!!order.osp} disabled={locked} onChange={(e) => set("osp", e.target.checked)} />
    </div>
  );
}

/** One order: find it by MO (its figures come in to edit) or type a new one. */
function OrderForm({ order, setOrder, months, found, split, onMonth, onFind, busy }: { order: TypedOrder; setOrder: (o: TypedOrder) => void; months: string[]; found: boolean | null; split: string[]; onMonth: (m: string) => void; onFind: () => void; busy: boolean }) {
  const set = <K extends keyof TypedOrder>(k: K, v: TypedOrder[K]) => setOrder({ ...order, [k]: v });
  const locked = busy || !!found; // an order of the list keeps its rating and OSP: its quantity, remark, BoM and FG change (#400)
  const field = (label: string, el: React.ReactNode) => <label className="flex flex-col gap-1 text-xs font-semibold">{label}{el}</label>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        {field("MO", <input type="text" className="ctl w-56" value={order.mo} disabled={busy} placeholder="PF01/MO/45280" onChange={(e) => set("mo", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") onFind(); }} />)}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFind} disabled={busy || !order.mo.trim()}>Find</button>
        {found !== null && <span className={`text-xs font-semibold ${found ? "text-ok-fg" : "text-muted"}`}>{found ? "In the list: change its quantity or remark, or correct its BoM or FG" : "Not in the list: a new order"}</span>}
        {found && split.length > 1 && <span id="plan-month-split" className="text-xs font-semibold text-warn-fg">In {split.length} plan months: pick the month to change</span>}
        {found && <CancelOrder qty={order.qty} busy={busy} onCancel={() => set("qty", 0)} />}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field("Plan month", <MonthPick month={order.month} months={months} found={found} split={split} busy={busy} set={(m) => set("month", m)} onMonth={onMonth} />)}
        {field("BOM", <input type="text" className="ctl" value={order.bom} disabled={busy} onChange={(e) => set("bom", e.target.value)} />)}
        {field("Quantity", <input className="ctl text-center tabnum" type="number" min={0} step={1} inputMode="numeric" value={String(order.qty)} disabled={busy} onChange={(e) => set("qty", Number(e.target.value))} />)}
        {field("FG", <input type="text" className="ctl" value={order.fg ?? ""} disabled={busy} onChange={(e) => set("fg", e.target.value)} />)}
        {field("SOI", <input type="text" className="ctl" value={order.soi ?? ""} disabled={locked} onChange={(e) => set("soi", e.target.value)} />)}
        {field("KVA", <input className="ctl text-center tabnum" type="number" min={0} value={order.kva ?? ""} disabled={locked} onChange={(e) => set("kva", e.target.value === "" ? null : Number(e.target.value))} />)}
        {field("KV", <input type="text" className="ctl" value={order.kv ?? ""} disabled={locked} onChange={(e) => set("kv", e.target.value)} />)}
        {field("Type", <input type="text" className="ctl" value={order.type ?? ""} disabled={locked} placeholder="- or Dry" onChange={(e) => set("type", e.target.value)} />)}
      </div>
      {field("Remarks", <input type="text" className="ctl" value={order.remark ?? ""} disabled={busy} onChange={(e) => set("remark", e.target.value)} />)}
      <div className="flex flex-wrap gap-4 text-sm">
        <Checkbox label="Core outsourced (OSP)" checked={!!order.coreOsp} disabled={locked} onChange={(e) => set("coreOsp", e.target.checked)} />
        <Checkbox label="Tank outsourced (OSP)" checked={!!order.tankOsp} disabled={locked} onChange={(e) => set("tankOsp", e.target.checked)} />
      </div>
    </div>
  );
}

/** `plans`: the plans this person may change on this line's Plan Tracker (the transformers'; the panels' and / or the
 *  meter boxes'). */
export function PlanUpload({ plans }: { plans: readonly PlanKind[] }) {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<PlanKind>(plans[0]);
  const [mode, setMode] = useState<Mode>("file");
  const [file, setFile] = useState<File | null>(null);
  const [order, setOrder] = useState<TypedOrder>(BLANK);
  const [box, setBox] = useState<TypedBoxOrder>(BOX_BLANK);
  const [monthsOf, setMonthsOf] = useState<Partial<Record<PlanKind, string[]>>>({});
  const months = monthsOf[plan] ?? [];
  const setMonths = (m: string[], p: PlanKind = plan) => setMonthsOf((was) => ({ ...was, [p]: m }));
  const [found, setFound] = useState<boolean | null>(null);
  /** The plan months the MO found sits in: two or more, the person picks which month's row to change (REC-7). */
  const [split, setSplit] = useState<string[]>([]);
  const [review, setReview] = useState<PlanReview | null>(null);
  const [error, setError] = useState<{ text: string; issues?: string[]; layout?: true } | null>(null);
  /** The AI's column map of a file refused for its layout: shown, then sent with Review and Confirm. */
  const [aiCols, setAiCols] = useState<ColumnsFound | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** A file's model differences ticked to apply (#400), by MO. */
  const [fix, setFix] = useState<ReadonlySet<string>>(new Set());
  /** Why a typed order is cancelled or its model corrected (#400): asked once the review shows it does. */
  const [reason, setReason] = useState("");
  const [busy, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);

  const reset = () => { setFile(null); setOrder(BLANK); setBox(BOX_BLANK); setFound(null); setSplit([]); setReview(null); setError(null); setDone(null); setAiCols(null); setFix(new Set()); setReason(""); if (pick.current) pick.current.value = ""; };
  const close = () => { if (!busy) { setOpen(false); reset(); } };
  const typed = (): AnyTypedOrder => (plan === "TX" ? { plan, order } : { plan, order: box });
  const mo = plan === "TX" ? order.mo : box.mo;
  const form = (extra: Record<string, string> = {}, ticked: ReadonlySet<string> = fix) => {
    const fd = new FormData();
    fd.set("plan", plan);
    if (file) fd.set("file", file);
    if (aiCols) fd.set("columns", JSON.stringify(aiCols.answer));
    for (const mo of ticked) fd.append("fix", mo);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };
  const toMode = (picked: Mode, p: PlanKind = plan) => {
    reset();
    setMode(picked);
    setPlan(p);
    if (picked === "order" && !monthsOf[p]) start(async () => { const f = await orderForm({ plan: p }); if (f.ok) setMonths(f.data.months, p); });
  };

  function find(month?: string) {
    setError(null);
    start(async () => {
      const r = await orderForm({ plan, mo, month });
      if (!r.ok) { setError({ text: r.error }); return; }
      const f = r.data;
      setMonths(f.months);
      setFound(!!f.order);
      setSplit(f.orderMonths);
      if (f.order) { if (plan === "TX") setOrder(f.order as TypedOrder); else setBox(f.order as TypedBoxOrder); }
    });
  }
  const check = (ticked: ReadonlySet<string> = fix) => (mode === "file" ? reviewPlanUpload(form({}, ticked)) : reviewOrder(typed()));
  /** A file's model difference ticked (or the tick taken back): the file is reviewed again with it. */
  function toggleFix(mo: string) {
    const next = new Set(fix);
    if (!next.delete(mo)) next.add(mo);
    setFix(next);
    setError(null);
    start(async () => {
      const r = await check(next);
      if (r.ok) setReview(r.data);
      else setError({ text: r.error, ...(r as MayCarry).detail });
    });
  }
  function read() {
    setError(null);
    start(async () => {
      const r = await check();
      if (r.ok) setReview(r.data);
      else setError({ text: r.error, ...(r as MayCarry).detail });
    });
  }
  /** The file was refused for its layout: the AI is asked which column holds each field. */
  function askAi() {
    start(async () => {
      const r = await findPlanColumns(form());
      if (r.ok) { setAiCols(r.data); setError(null); }
      else setError({ text: r.error, issues: (r as MayCarry).detail?.issues, layout: true }); // the file is still refused: the AI may be asked again
    });
  }
  function confirm() {
    if (!review) return;
    setError(null);
    start(async () => {
      const r = mode === "file" ? await confirmPlanUpload(form({ at: String(review.at) })) : await confirmOrder({ typed: { ...typed(), reason: reason.trim() || undefined }, at: review.at });
      if (!r.ok) {
        setError({ text: r.error, ...(r as MayCarry).detail });
        // the list moved under the review: show it against the list as it is now
        if (r.code === "stale") { const again = await check(); setReview(again.ok ? again.data : null); }
        return;
      }
      setReview(null);
      setMonthsOf((was) => ({ ...was, [plan]: undefined })); // a new month may be in the list now
      setDone(`${review.month}: ${r.data.added} new order${r.data.added === 1 ? "" : "s"}, ${r.data.changed} order${r.data.changed === 1 ? "" : "s"} changed — the Plan Tracker and the Dashboard count them now.`);
    });
  }

  const changes = review ? changesOf(review) : 0;
  const editing = !review && !done;
  // a typed order that cancels or corrects an order says why (#400)
  const why = mode === "order" && review ? review.changed.find((c) => c.cancel) ? "cancelled" : review.changed.some((c) => c.model) ? "model" : null : null;
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} title={`The ${plans.map((p) => PLAN_NOUN[p]).join(" and ")} plan: upload the monthly file, or add / change one order — reviewed before Confirm`}>
        <CalendarPlus size={15} aria-hidden /> Plan orders
      </button>
      {open && (
        <Modal title={`Plan orders — ${PLAN_LABEL[plan]}`} sub="Upload the monthly plan file, add / change one order, or change a parts map. Nothing changes before Confirm." icon={CalendarPlus} width="max-w-[min(1100px,96vw)]" busy={busy} focusField={false} onClose={close}>
          <div className="flex flex-col gap-3">
            {editing && plans.length > 1 && (
              <Segmented className="self-start" label="Which plan" value={plan} onChange={(p) => toMode(mode, p)} disabled={busy} options={plans.map((p) => ({ value: p, label: PLAN_LABEL[p] }))} />
            )}
            {editing && (
              <Segmented className="self-start" label="What to change" value={mode} onChange={toMode} disabled={busy} options={[
                { value: "file", label: "Monthly file" },
                { value: "order", label: "One order" },
                { value: "maps", label: "Parts maps" },
              ]} />
            )}
            {editing && mode === "file" && (
              <div className="flex flex-wrap items-center gap-3">
                <input ref={pick} type="file" accept=".xlsx,.xlsm,.xls" className="text-sm" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); setAiCols(null); }} aria-label="The plan file" />
                <span className="text-xs text-muted">{FILE_HINT[plan]}</span>
              </div>
            )}
            {editing && mode === "maps" && <PartsMaps key={plan} line={screenLineOf(plan)!} />}
            {editing && mode === "order" && (plan === "TX"
              ? <OrderForm order={order} setOrder={(o) => { if (o.mo !== order.mo) { setFound(null); setSplit([]); } setOrder(o); setError(null); }} months={months} found={found} split={split} onMonth={find} onFind={() => find()} busy={busy} />
              : <BoxOrderForm plan={plan} order={box} setOrder={(o) => { if (o.mo !== box.mo) { setFound(null); setSplit([]); } setBox(o); setError(null); }} months={months} found={found} split={split} onMonth={find} onFind={() => find()} busy={busy} />)}
            {error && (
              <div role="alert" className="rounded-lg border border-bad-fg/40 bg-bad-bg p-3 text-sm text-bad-fg">
                <p className="font-semibold">{error.text}</p>
                {error.issues && <ul className="mt-1 list-disc ps-5">{error.issues.slice(0, 12).map((i) => <li key={i}>{i}</li>)}</ul>}
              </div>
            )}
            {error?.layout && (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn btn-ghost btn-sm" onClick={askAi} disabled={busy}><Sparkles size={15} aria-hidden /> {busy ? "Asking the AI…" : "Let the AI find the columns"}</button>
                <span className="text-xs text-muted">The AI only says which column is which; the app reads the numbers, and you review them before Confirm.</span>
              </div>
            )}
            {aiCols && editing && <ColumnsView found={aiCols} />}
            {aiCols && review && <p role="status" className="text-xs text-muted">Read with the columns the AI found.</p>}
            {done && <p role="status" className="rounded-lg border bg-ok-bg p-3 text-sm font-semibold text-ok-fg">{done}</p>}
            {review && <ReviewView review={review} fix={mode === "file" ? { ticked: fix, toggle: toggleFix, busy } : undefined} />}
            {why && (
              <label className="flex flex-col gap-1 text-xs font-semibold">
                {why === "cancelled" ? "Why is the order cancelled?" : "Why is the order’s model corrected?"} <span className="font-normal text-muted">Kept in the order’s Change history</span>
                <input type="text" className="ctl" value={reason} maxLength={300} disabled={busy} required onChange={(e) => setReason(e.target.value)} placeholder={why === "cancelled" ? "Customer cancelled the SO" : "The planning file had the wrong BoM"} />
              </label>
            )}
          </div>
          <ModalActions>
            <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>{review ? "Cancel" : "Close"}</button>
            {(review || done) && <button type="button" className="btn btn-ghost" onClick={() => toMode(mode)} disabled={busy}>{mode === "file" ? "Another file" : "Another order"}</button>}
            {editing && mode !== "maps" && aiCols && <button type="button" className="btn btn-primary" onClick={() => read()} disabled={busy}>{busy ? "Checking…" : "Use these columns"}</button>}
            {editing && mode !== "maps" && !aiCols && <button type="button" className="btn btn-primary" onClick={() => read()} disabled={busy || (mode === "file" ? !file : !mo.trim())}>{busy ? "Checking…" : "Review"}</button>}
            {review && changes > 0 && <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy || (!!why && !reason.trim())}>{busy ? "Saving…" : `Confirm ${changes} change${changes === 1 ? "" : "s"}`}</button>}
          </ModalActions>
        </Modal>
      )}
    </>
  );
}
