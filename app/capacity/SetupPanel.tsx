"use client";

import { useState } from "react";
import { Cog, Pencil, Plus, Route, Trash2, TriangleAlert, Users } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { Field, Note, SectionCard } from "@/components/primitives";
import { useConfirm } from "@/components/DataTable";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { CAP_POOLS, CONFIDENCES, MEASURED_DAYS, poolLabel, type CapItemIn, type CapStepIn } from "@/lib/domain/capacity";
import { deleteStep, saveItem, saveLabour, saveMachineCapacity, saveStep, type CapActionResult } from "./actions";
import type { CapacityData } from "./CapacityScreen";
import { BASIS_LABEL, fmt, lineName, useCapWrite, type Msg } from "./parts";

// Setup: every figure Daily and Load orders stand on — each machine's shifts,
// hours, overtime and availability; each labour pool's man-hours; each item's
// daily target and its route, step by step, with its confidence and source;
// and the gaps (figures missing or of Low confidence). Editing needs
// capacity.manage; everyone who sees the tab reads it.

const CONF_PILL: Record<string, string> = { High: "pill-ok", Medium: "pill-info", Low: "pill-warn" };

export function SetupPanel({ data, canManage }: { data: CapacityData; canManage: boolean }) {
  const [msg, setMsg] = useState<Msg>(null);
  const { pending, run } = useCapWrite(setMsg);
  const [confirm, confirmDialog] = useConfirm();
  const removeStep = async (item: CapItemIn, s: CapStepIn) => {
    if (await confirm({ title: "Delete this step?", body: `${item.line} ${item.code} step ${s.seq} goes out of the route for good (Change history keeps it).`, confirmLabel: "Delete", danger: true }))
      run(() => deleteStep(s.id), "Deleted.");
  };
  const [editing, setEditing] = useState<{ item: CapItemIn; step: CapStepIn | null } | null>(null);
  const gaps = data.daily.gaps;
  const submit = (fn: (fd: FormData) => Promise<CapActionResult>) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(() => fn(fd));
  };
  const machines = data.machines.filter((m) => m.workCenterId !== null);

  return (
    <div className="space-y-3">
      <Note msg={msg} />
      {confirmDialog}
      {gaps.length > 0 && (
        <SectionCard icon={TriangleAlert} title={`Gaps (${gaps.length})`} description="Figures missing or of Low confidence — the results stand on guesses there until they are given">
          <ul className="text-sm list-disc ps-5 space-y-0.5">
            {gaps.map((g, i) => <li key={i}><b>{g.where}</b>: {g.why}</li>)}
          </ul>
        </SectionCard>
      )}

      <SectionCard icon={Cog} title="Machines" description="Hours a day = machines on the row × shifts × (hours + overtime) × availability. The machines themselves are Plant setup's.">
        <ul className="divide-y">
          {machines.map((m) => (
            <li key={m.id} className="py-2">
              <form className="flex flex-wrap items-end gap-2" onSubmit={submit(saveMachineCapacity)}>
                <input type="hidden" name="id" value={m.id} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <div className="font-semibold text-sm break-words">{m.name} <span className="text-xs text-muted">{m.code}{m.active ? "" : " · stopped"}</span></div>
                  <div className="text-xs text-muted">{m.center} · <b>{fmt(m.hoursPerDay)} h a day</b></div>
                </div>
                <Field label="Machines"><input type="text" name="units" className="w-14 px-2 py-1 text-sm" inputMode="numeric" defaultValue={m.units} disabled={!canManage} /></Field>
                <Field label="Shifts"><input type="text" name="shiftsPerDay" className="w-12 px-2 py-1 text-sm" inputMode="numeric" defaultValue={m.shiftsPerDay} disabled={!canManage} /></Field>
                <Field label="Hours"><input type="text" name="shiftHours" className="w-14 px-2 py-1 text-sm" inputMode="decimal" defaultValue={m.shiftHours} disabled={!canManage} /></Field>
                <Field label="OT h"><input type="text" name="otHours" className="w-14 px-2 py-1 text-sm" inputMode="decimal" defaultValue={m.otHours} disabled={!canManage} /></Field>
                <Field label="Avail %"><input type="text" name="availPct" className="w-14 px-2 py-1 text-sm" inputMode="decimal" defaultValue={m.availPct} disabled={!canManage} /></Field>
                {canManage && <button type="submit" className="btn btn-sm btn-secondary" disabled={pending}>Save</button>}
              </form>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard icon={Users} title="Labour" description={`Man-hours a day of each pool: the figure set here, else the attendance's average of its last ${MEASURED_DAYS} recorded days (the papers read and the days typed on Shifts), else its active workers × the day shift's hours. Blank = measured.`}>
        <ul className="divide-y">
          {data.labour.map((l) => (
            <li key={l.pool} className="py-2">
              <form className="flex flex-wrap items-end gap-2" onSubmit={submit(saveLabour)}>
                <input type="hidden" name="pool" value={l.pool} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <div className="font-semibold text-sm">{poolLabel(l.pool)}</div>
                  <div className="text-xs text-muted">
                    <b>{fmt(l.hours)} man-h a day</b> · {BASIS_LABEL[l.basis]} · attendance {fmt(l.measured)} · {l.headcount} workers
                  </div>
                </div>
                <Field label="Set man-h"><input type="text" name="mhPerDay" className="w-20 px-2 py-1 text-sm" inputMode="decimal" defaultValue={l.mhPerDay ?? ""} disabled={!canManage} placeholder="measured" /></Field>
                {canManage && <button type="submit" className="btn btn-sm btn-secondary" disabled={pending}>Save</button>}
              </form>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard icon={Route} title="Items and their routes" description="Each item's daily target and the steps it goes through. Steps of one number are variants: the order's FG, else its kVA band, else the general one.">
        <div className="space-y-4">
          {data.items.map((item) => <ItemBlock key={item.id} item={item} data={data} canManage={canManage} pending={pending} onSubmit={submit(saveItem)} onEdit={(step) => setEditing({ item, step })} onDelete={(s) => removeStep(item, s)} />)}
        </div>
        {canManage && (
          <form className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3" onSubmit={submit(saveItem)}>
            <span className="text-sm font-semibold w-full">New item</span>
            <Field label="Line">
              <select name="line" className="px-2 py-1 text-sm" defaultValue="LV">
                {PRODUCT_LINES.map((l) => <option key={l} value={l}>{lineName(l)}</option>)}
              </select>
            </Field>
            <Field label="Code"><input type="text" name="code" className="w-24 px-2 py-1 text-sm" placeholder="BSS" /></Field>
            <Field label="Name"><input type="text" name="name" className="w-48 max-w-full px-2 py-1 text-sm" /></Field>
            <Field label="Target a day"><input type="text" name="targetPerDay" className="w-16 px-2 py-1 text-sm" inputMode="decimal" defaultValue="0" /></Field>
            <button type="submit" className="btn btn-sm btn-secondary" disabled={pending}><Plus size={14} /> Add</button>
          </form>
        )}
      </SectionCard>

      {editing && (
        <StepModal item={editing.item} step={editing.step} data={data} pending={pending}
          onClose={() => setEditing(null)}
          onSave={(fd) => run(() => saveStep(fd), "Saved.", () => setEditing(null))} />
      )}
    </div>
  );
}

function stepTime(s: CapStepIn): string {
  if (s.ratePerDay !== null && s.ratePerDay > 0) return `${fmt(s.ratePerDay)} a machine-day`;
  const t = [s.loadMin, s.runMin, s.finishMin].reduce<number>((a, v) => a + (v ?? 0), 0);
  return s.loadMin === null && s.runMin === null && s.finishMin === null ? "—" : `${fmt(t, 2)} min`;
}

function ItemBlock({ item, data, canManage, pending, onSubmit, onEdit, onDelete }: {
  item: CapItemIn; data: CapacityData; canManage: boolean; pending: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void; onEdit: (s: CapStepIn | null) => void; onDelete: (s: CapStepIn) => void;
}) {
  const [open, setOpen] = useState(false);
  const center = new Map(data.centers.map((c) => [c.id, c.name]));
  const seqs = [...new Set(item.steps.map((s) => s.seq))].sort((a, b) => a - b);
  return (
    <div className="border rounded-lg p-2">
      <form className="flex flex-wrap items-end gap-2" onSubmit={onSubmit}>
        <input type="hidden" name="id" value={item.id} />
        <div className="min-w-0 flex-[1_1_10rem]">
          <div className="font-extrabold text-sm">{item.code} <span className="font-semibold text-muted">{lineName(item.line)}</span></div>
          <div className="text-xs text-muted">{item.steps.length} step rows · {seqs.length} steps</div>
        </div>
        <Field label="Name"><input type="text" name="name" className="w-48 max-w-full px-2 py-1 text-sm" defaultValue={item.name} disabled={!canManage} /></Field>
        <Field label="Target a day"><input type="text" name="targetPerDay" className="w-16 px-2 py-1 text-sm" inputMode="decimal" defaultValue={item.targetPerDay} disabled={!canManage} /></Field>
        <label className="inline-flex items-center gap-1 text-sm"><input type="checkbox" name="active" value="true" defaultChecked={item.active} disabled={!canManage} /> In use</label>
        <input type="hidden" name="active" value="false" />
        {canManage && <button type="submit" className="btn btn-sm btn-secondary" disabled={pending}>Save</button>}
        <button type="button" className="btn btn-sm btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide route" : "Route"}</button>
      </form>
      {open && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-muted"><th className="p-1">#</th><th className="p-1">For</th><th className="p-1">Where</th><th className="p-1">Labour</th><th className="p-1 text-right">Setup</th><th className="p-1 text-right">Time</th><th className="p-1 text-right">Man-min</th><th className="p-1">Crew</th><th className="p-1">Confidence</th>{canManage && <th className="p-1" />}</tr>
            </thead>
            <tbody>
              {item.steps.map((s) => (
                <tr key={s.id} className={`border-t ${s.active ? "" : "opacity-50"}`} title={`${s.source}${s.note ? ` — ${s.note}` : ""}`}>
                  <td className="p-1">{s.seq}</td>
                  <td className="p-1 whitespace-nowrap">{s.fgCode ?? (s.kvaFrom !== null ? `${fmt(s.kvaFrom, 0)} kVA` : "all")}</td>
                  <td className="p-1">{s.workCenterId ? `${center.get(s.workCenterId) ?? "?"}${s.machineCodes ? ` (${s.machineCodes})` : ""}` : "hand work"}</td>
                  <td className="p-1">{s.labourPool}</td>
                  <td className="p-1 text-right">{fmt(s.setupMin)}</td>
                  <td className="p-1 text-right whitespace-nowrap">{stepTime(s)}</td>
                  <td className="p-1 text-right">{fmt(s.manMin, 2)}</td>
                  <td className="p-1">{s.operators}+{s.helpers}</td>
                  <td className="p-1"><span className={`pill ${CONF_PILL[s.confidence] ?? "pill-muted"}`}>{s.confidence}</span></td>
                  {canManage && (
                    <td className="p-1 whitespace-nowrap">
                      <button type="button" className="btn btn-sm btn-ghost" aria-label="Edit the step" onClick={() => onEdit(s)}><Pencil size={12} /></button>
                      <button type="button" className="btn btn-sm btn-ghost" aria-label="Delete the step" disabled={pending} onClick={() => onDelete(s)}><Trash2 size={12} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {canManage && <button type="button" className="btn btn-sm btn-ghost mt-1" onClick={() => onEdit(null)}><Plus size={14} /> Add a step</button>}
        </div>
      )}
    </div>
  );
}

function StepModal({ item, step, data, pending, onClose, onSave }: {
  item: CapItemIn; step: CapStepIn | null; data: CapacityData; pending: boolean; onClose: () => void; onSave: (fd: FormData) => void;
}) {
  const s = step;
  const v = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  return (
    <Modal title={s ? `${item.code} — step ${s.seq}` : `${item.code} — a new step`} sub={lineName(item.line)} onClose={onClose} busy={pending}>
      <form id="cap-step" className="grid grid-cols-2 sm:grid-cols-3 gap-3" onSubmit={(e) => { e.preventDefault(); onSave(new FormData(e.currentTarget)); }}>
        {s && <input type="hidden" name="id" value={s.id} />}
        <input type="hidden" name="itemId" value={item.id} />
        <Field label="Step #" stack><input type="text" name="seq" className="px-2 py-1 text-sm" inputMode="numeric" defaultValue={s?.seq ?? (Math.max(0, ...item.steps.map((x) => x.seq)) + 1)} /></Field>
        <Field label="Work centre" stack>
          <select name="workCenterId" className="px-2 py-1 text-sm" defaultValue={s?.workCenterId ?? ""}>
            <option value="">Hand work (no machine)</option>
            {data.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Only machines" hint="Machine codes of the centre, comma between; blank = any" stack><input type="text" name="machineCodes" className="px-2 py-1 text-sm" defaultValue={s?.machineCodes ?? ""} placeholder="B4-10,B4-09" /></Field>
        <Field label="Labour" stack>
          <select name="labourPool" className="px-2 py-1 text-sm" defaultValue={s?.labourPool ?? "Cut"}>
            {CAP_POOLS.map((p) => <option key={p} value={p}>{poolLabel(p)}</option>)}
          </select>
        </Field>
        <Field label="kVA" hint="The kVA this variant is timed at: an order takes the smallest at or above its own (the largest above them all) — blank for every kVA" stack><input type="text" name="kvaFrom" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.kvaFrom)} /></Field>
        <Field label="FG" hint="This variant is for one FG only" stack><input type="text" name="fgCode" className="px-2 py-1 text-sm" defaultValue={s?.fgCode ?? ""} /></Field>
        <Field label="Setup min / order" stack><input type="text" name="setupMin" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.setupMin ?? 10)} /></Field>
        <Field label="Load min / unit" stack><input type="text" name="loadMin" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.loadMin)} /></Field>
        <Field label="Run min / unit" stack><input type="text" name="runMin" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.runMin)} /></Field>
        <Field label="Finish min / unit" stack><input type="text" name="finishMin" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.finishMin)} /></Field>
        <Field label="Or units / machine-day" hint="Instead of the minutes: how many one machine makes in its day" stack><input type="text" name="ratePerDay" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.ratePerDay)} /></Field>
        <Field label="Man-min / unit" hint="Blank = the time × the crew" stack><input type="text" name="manMin" className="px-2 py-1 text-sm" inputMode="decimal" defaultValue={v(s?.manMin)} /></Field>
        <Field label="Operators" stack><input type="text" name="operators" className="px-2 py-1 text-sm" inputMode="numeric" defaultValue={s?.operators ?? 1} /></Field>
        <Field label="Helpers" stack><input type="text" name="helpers" className="px-2 py-1 text-sm" inputMode="numeric" defaultValue={s?.helpers ?? 0} /></Field>
        <Field label="Confidence" stack>
          <select name="confidence" className="px-2 py-1 text-sm" defaultValue={s?.confidence ?? "Low"}>
            {CONFIDENCES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Source" stack className="col-span-2 sm:col-span-3"><input type="text" name="source" className="px-2 py-1 text-sm" defaultValue={s?.source ?? ""} placeholder="Where the figure comes from" /></Field>
        <Field label="Note" stack className="col-span-2 sm:col-span-3"><input type="text" name="note" className="px-2 py-1 text-sm" defaultValue={s?.note ?? ""} /></Field>
        {/* ticked, the form sends "true" first; unticked, only the hidden "false" (the action reads the first) */}
        <label className="inline-flex items-center gap-1 text-sm col-span-2"><input type="checkbox" name="active" value="true" defaultChecked={s?.active ?? true} /> In use</label>
        <input type="hidden" name="active" value="false" />
      </form>
      <ModalActions>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Cancel</button>
        <button type="submit" form="cap-step" className="btn btn-sm btn-primary" disabled={pending}>Save</button>
      </ModalActions>
    </Modal>
  );
}
