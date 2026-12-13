"use client";

import { useState } from "react";
import { Cog, Pencil, Plus, Route, Trash2, TriangleAlert, Users } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { Button, Field, IconButton, Input, Note, SectionCard, Select, Checkbox } from "@/components/primitives";
import { TableFrame, useConfirm } from "@/components/DataTable";
import { SHOP_LINES } from "@/lib/domain/lines";
import { CAP_POOLS, CONFIDENCES, MEASURED_DAYS, isFinRateStep, poolLabel, type CapItemIn, type CapStepIn } from "@/lib/domain/capacity";
import { deleteStep, saveItem, saveLabour, saveMachineCapacity, saveStep } from "./actions";
import type { Result } from "@/lib/domain/result";
import type { CapacityData } from "./CapacityScreen";
import { BASIS_LABEL, fmt, lineName, useCapWrite, type Msg } from "./parts";
import { Badge, type BadgeTone } from "@/components/Badge";

// Setup: every figure Daily and Load orders stand on — each machine's shifts,
// hours, overtime and availability; each labour pool's man-hours; each item's
// daily target and its route, step by step, with its confidence and source;
// and the gaps (figures missing or of Low confidence). Editing needs
// capacity.manage; everyone who sees the tab reads it.

const CONF_TONE: Record<string, BadgeTone> = { High: "success", Medium: "info", Low: "warning" };

export function SetupPanel({ data, canManage }: { data: CapacityData; canManage: boolean }) {
  const [msg, setMsg] = useState<Msg>(null);
  const { pending, run } = useCapWrite(setMsg);
  const [confirm, confirmDialog] = useConfirm();
  const removeStep = async (item: CapItemIn, s: CapStepIn) => {
    if (await confirm({ title: "Delete this step?", body: `${item.line} ${item.code} step ${s.seq} goes out of the route for good (Change history keeps it).`, confirmLabel: "Delete", danger: true }))
      run(() => deleteStep({ id: s.id }), "Deleted.");
  };
  const [editing, setEditing] = useState<{ item: CapItemIn; step: CapStepIn | null } | null>(null);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = (...fields: string[]) => fields.some(f => f.toLowerCase().includes(term));
  const gaps = data.daily.gaps.filter(g => matches(g.where, g.why));
  const submit = (fn: (fd: FormData) => Promise<Result<void>>) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(() => fn(fd));
  };
  const machines = data.machines.filter((m) => m.workCenterId !== null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input compact type="search" className="w-72 max-w-full" aria-label="Search capacity setup" placeholder="Machine, pool or item…" value={query} onChange={e => setQuery(e.target.value)} />
        {query && <Button variant="ghost" size="sm" onClick={() => setQuery("")}>Clear</Button>}
      </div>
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
            <li key={m.id} hidden={!matches(m.name, m.code, m.center)} className="py-2">
              <form className="flex flex-wrap items-end gap-2" onSubmit={submit(saveMachineCapacity)}>
                <input type="hidden" name="id" value={m.id} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <div className="font-semibold text-sm break-words">{m.name} <span className="text-xs text-muted">{m.code}{m.active ? "" : " · stopped"}</span></div>
                  <div className="text-xs text-muted">{m.center} · <b>{fmt(m.hoursPerDay)} h a day</b></div>
                </div>
                <Field label="Machines"><Input compact name="units" className="w-14" inputMode="numeric" defaultValue={m.units} disabled={!canManage} /></Field>
                <Field label="Shifts"><Input compact name="shiftsPerDay" className="w-12" inputMode="numeric" defaultValue={m.shiftsPerDay} disabled={!canManage} /></Field>
                <Field label="Hours"><Input compact name="shiftHours" className="w-14" inputMode="decimal" defaultValue={m.shiftHours} disabled={!canManage} /></Field>
                <Field label="OT h"><Input compact name="otHours" className="w-14" inputMode="decimal" defaultValue={m.otHours} disabled={!canManage} /></Field>
                <Field label="Avail %"><Input compact name="availPct" className="w-14" inputMode="decimal" defaultValue={m.availPct} disabled={!canManage} /></Field>
                {canManage && <Button type="submit" variant="secondary" size="sm" disabled={pending}>Save</Button>}
              </form>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard icon={Users} title="Labour" description={`Man-hours a day of each pool: the figure set here, else the attendance's average of its last ${MEASURED_DAYS} recorded days (the papers read and the days typed on Shifts), else its active workers × the day shift's hours. Blank = measured.`}>
        <ul className="divide-y">
          {data.labour.map((l) => (
            <li key={l.pool} hidden={!matches(l.pool, poolLabel(l.pool))} className="py-2">
              <form className="flex flex-wrap items-end gap-2" onSubmit={submit(saveLabour)}>
                <input type="hidden" name="pool" value={l.pool} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <div className="font-semibold text-sm">{poolLabel(l.pool)}</div>
                  <div className="text-xs text-muted">
                    <b>{fmt(l.hours)} man-h a day</b> · {BASIS_LABEL[l.basis]} · attendance {fmt(l.measured)} · {l.headcount} workers
                  </div>
                </div>
                <Field label="Set man-h"><Input compact name="mhPerDay" className="w-20" inputMode="decimal" defaultValue={l.mhPerDay ?? ""} disabled={!canManage} placeholder="measured" /></Field>
                {canManage && <Button type="submit" variant="secondary" size="sm" disabled={pending}>Save</Button>}
              </form>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard icon={Route} title="Items and their routes" description="Each item's daily target and the steps it goes through. Steps of one number are variants: the order's FG, else its kVA band, else the general one.">
        <div className="space-y-4">
          {data.items.map((item) => <div key={item.id} hidden={!matches(item.name, item.code, item.line)}><ItemBlock item={item} data={data} canManage={canManage} pending={pending} onSubmit={submit(saveItem)} onEdit={(step) => setEditing({ item, step })} onDelete={(s) => removeStep(item, s)} /></div>)}
        </div>
        {canManage && (
          <form className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3" onSubmit={submit(saveItem)}>
            <span className="text-sm font-semibold w-full">New item</span>
            <Field label="Line">
              <Select compact name="line" defaultValue="LV">
                {SHOP_LINES.map((l) => <option key={l} value={l}>{lineName(l)}</option>)}
              </Select>
            </Field>
            <Field label="Code"><Input compact name="code" className="w-24" placeholder="BSS" /></Field>
            <Field label="Name"><Input compact name="name" className="w-48 max-w-full" /></Field>
            <Field label="Target a day"><Input compact name="targetPerDay" className="w-16" inputMode="decimal" defaultValue="0" /></Field>
            <Button type="submit" variant="secondary" size="sm" disabled={pending} icon={Plus}>Add</Button>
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

function stepTime(s: CapStepIn, data: CapacityData): string {
  if (isFinRateStep(data.finMachines, data.machines, s)) return "Fin rates by kVA (Planning library)";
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
    <div className="border rounded-card p-2">
      <form className="flex flex-wrap items-end gap-2" onSubmit={onSubmit}>
        <input type="hidden" name="id" value={item.id} />
        <div className="min-w-0 flex-[1_1_10rem]">
          <div className="font-extrabold text-sm">{item.code} <span className="font-semibold text-muted">{lineName(item.line)}</span></div>
          <div className="text-xs text-muted">{item.steps.length} step rows · {seqs.length} steps</div>
        </div>
        <Field label="Name"><Input compact name="name" className="w-48 max-w-full" defaultValue={item.name} disabled={!canManage} /></Field>
        <Field label="Target a day"><Input compact name="targetPerDay" className="w-16" inputMode="decimal" defaultValue={item.targetPerDay} disabled={!canManage} /></Field>
        <Checkbox label="In use" name="active" value="true" defaultChecked={item.active} disabled={!canManage} />
        <input type="hidden" name="active" value="false" />
        {canManage && <Button type="submit" variant="secondary" size="sm" disabled={pending}>Save</Button>}
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide route" : "Route"}</Button>
      </form>
      {open && (
        <div className="mt-2">
          <TableFrame enlarge={false}>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr><th className="p-1">#</th><th className="p-1">For</th><th className="p-1">Where</th><th className="p-1">Labour</th><th className="p-1 text-right">Setup</th><th className="p-1 text-right">Time</th><th className="p-1 text-right">Man-min</th><th className="p-1">Crew</th><th className="p-1">Confidence</th>{canManage && <th className="p-1"><span className="sr-only">Actions</span></th>}</tr>
              </thead>
              <tbody>
                {item.steps.map((s) => (
                  <tr key={s.id} className={`border-t ${s.active ? "" : "opacity-50"}`} title={`${s.source}${s.note ? ` — ${s.note}` : ""}`}>
                    <td className="p-1">{s.seq}</td>
                    <td className="p-1 whitespace-nowrap">{s.fgCode ?? (s.kvaFrom !== null ? `${fmt(s.kvaFrom, 0)} kVA` : "all")}</td>
                    <td className="p-1">{s.workCenterId ? `${center.get(s.workCenterId) ?? "?"}${s.machineCodes ? ` (${s.machineCodes})` : ""}` : "hand work"}</td>
                    <td className="p-1">{s.labourPool}</td>
                    <td className="p-1 text-right">{fmt(s.setupMin)}</td>
                    <td className="p-1 text-right whitespace-nowrap">{stepTime(s, data)}</td>
                    <td className="p-1 text-right">{fmt(s.manMin, 2)}</td>
                    <td className="p-1">{s.operators}+{s.helpers}</td>
                    <td className="p-1"><Badge tone={CONF_TONE[s.confidence] ?? "neutral"}>{s.confidence}</Badge></td>
                    {canManage && (
                      <td className="p-1 whitespace-nowrap">
                        <IconButton icon={Pencil} label="Edit the step" onClick={() => onEdit(s)} />
                        <IconButton icon={Trash2} label="Delete the step" danger disabled={pending} onClick={() => onDelete(s)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
          {canManage && <Button variant="ghost" size="sm" className="mt-1" icon={Plus} onClick={() => onEdit(null)}>Add a step</Button>}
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
        <Field label="Step #" layout="stack"><Input compact name="seq" inputMode="numeric" defaultValue={s?.seq ?? (Math.max(0, ...item.steps.map((x) => x.seq)) + 1)} /></Field>
        <Field label="Work centre" layout="stack">
          <Select compact name="workCenterId" defaultValue={s?.workCenterId ?? ""}>
            <option value="">Hand work (no machine)</option>
            {data.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Only machines" hint="Machine codes of the centre, comma between; blank = any" layout="stack"><Input compact name="machineCodes" defaultValue={s?.machineCodes ?? ""} placeholder="B4-10,B4-09" /></Field>
        <Field label="Labour" layout="stack">
          <Select compact name="labourPool" defaultValue={s?.labourPool ?? "Cut"}>
            {CAP_POOLS.map((p) => <option key={p} value={p}>{poolLabel(p)}</option>)}
          </Select>
        </Field>
        <Field label="kVA" hint="The kVA this variant is timed at: an order takes the smallest at or above its own (the largest above them all) — blank for every kVA" layout="stack"><Input compact name="kvaFrom" inputMode="decimal" defaultValue={v(s?.kvaFrom)} /></Field>
        <Field label="FG" hint="This variant is for one FG only" layout="stack"><Input compact name="fgCode" defaultValue={s?.fgCode ?? ""} /></Field>
        <Field label="Setup min / order" layout="stack"><Input compact name="setupMin" inputMode="decimal" defaultValue={v(s?.setupMin ?? 10)} /></Field>
        <Field label="Load min / unit" layout="stack"><Input compact name="loadMin" inputMode="decimal" defaultValue={v(s?.loadMin)} /></Field>
        <Field label="Run min / unit" layout="stack"><Input compact name="runMin" inputMode="decimal" defaultValue={v(s?.runMin)} /></Field>
        <Field label="Finish min / unit" layout="stack"><Input compact name="finishMin" inputMode="decimal" defaultValue={v(s?.finishMin)} /></Field>
        <Field label="Or units / machine-day" hint={s && isFinRateStep(data.finMachines, data.machines, s) ? "On the fin machine the Planning library's fin rates by kVA count instead" : "Instead of the minutes: how many one machine makes in its day"} layout="stack"><Input compact name="ratePerDay" inputMode="decimal" defaultValue={v(s?.ratePerDay)} /></Field>
        <Field label="Man-min / unit" hint="Blank = the time × the crew" layout="stack"><Input compact name="manMin" inputMode="decimal" defaultValue={v(s?.manMin)} /></Field>
        <Field label="Operators" layout="stack"><Input compact name="operators" inputMode="numeric" defaultValue={s?.operators ?? 1} /></Field>
        <Field label="Helpers" layout="stack"><Input compact name="helpers" inputMode="numeric" defaultValue={s?.helpers ?? 0} /></Field>
        <Field label="Confidence" layout="stack">
          <Select compact name="confidence" defaultValue={s?.confidence ?? "Low"}>
            {CONFIDENCES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Source" layout="stack" className="col-span-2 sm:col-span-3"><Input compact name="source" defaultValue={s?.source ?? ""} placeholder="Where the figure comes from" /></Field>
        <Field label="Note" layout="stack" className="col-span-2 sm:col-span-3"><Input compact name="note" defaultValue={s?.note ?? ""} /></Field>
        {/* ticked, the form sends "true" first; unticked, only the hidden "false" (the action reads the first) */}
        <Checkbox label="In use" name="active" value="true" defaultChecked={s?.active ?? true} className="col-span-2" />
        <input type="hidden" name="active" value="false" />
      </form>
      <ModalActions>
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="cap-step" variant="primary" size="sm" disabled={pending}>Save</Button>
      </ModalActions>
    </Modal>
  );
}
