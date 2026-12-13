"use client";

import { useState, useTransition } from "react";
import { CalendarClock, ListOrdered, Plus, Save, Trash2, TriangleAlert } from "lucide-react";
import { Button, DateInput, EmptyState, Field, FieldLabel, IconButton, Input, Kpi, KpiStrip, Note, SectionCard, Select, Checkbox } from "@/components/primitives";
import { TableFrame, useConfirm } from "@/components/DataTable";
import type { CapItemIn, OrderState, SimInput, WhatIfOrder } from "@/lib/domain/capacity";
import type { SimView } from "@/lib/server/capacity";
import { deleteScenario, readScenario, readSimulation, saveScenario } from "./actions";
import { ResourceRow, fmt, lineName, pct, useCapWrite, type Msg } from "./parts";
import { LINE_LABEL } from "@/lib/domain/lines";
import { Badge, type BadgeTone } from "@/components/Badge";

// Load orders: the open orders (and what-if orders) on the plant from a day
// for N working days, before they are promised — each one's finish day
// against its first oven day, what overflows the horizon, the bottleneck.
// Saving keeps the simulation by name; it changes no order and no plan.

export interface ScenarioRow {
  id: number;
  name: string;
  createdBy: string | null;
  createdAt: string;
  input: unknown;
  /** What the list shows of its result. */
  summary: { orders: number; late: number; overflow: number; bottleneck: string | null };
}

const STATE_BADGE: Record<OrderState, [BadgeTone, string]> = {
  uncosted: ["warning", "Not costed"], noCapacity: ["danger", "No capacity"], late: ["danger", "Late"], pastHorizon: ["warning", "Past horizon"], onTime: ["success", "On time"],
};


interface Form {
  tr: boolean;
  lv: boolean;
  mb: boolean;
  planWeek: string;
  urgentOnly: boolean;
  mos: string;
  startISO: string;
  days: string;
  whatIfFirst: boolean;
  whatIf: { line: string; code: string; qty: string; kva: string; fg: string }[];
}

function toInput(f: Form) {
  return {
    lines: [...(f.tr ? ["TR"] : []), ...(f.lv ? ["LV"] : []), ...(f.mb ? ["MB"] : [])],
    planWeek: f.planWeek,
    urgentOnly: f.urgentOnly,
    mos: f.mos.split(/[\s,;]+/).filter(Boolean),
    startISO: f.startISO,
    days: Number(f.days),
    whatIfFirst: f.whatIfFirst,
    whatIf: f.whatIf.map((w) => ({ line: w.line, code: w.code, qty: w.qty, kva: w.kva || null, fg: w.fg || null })),
  };
}

/** A saved simulation's inputs to run again: a start already past moves to today. */
const reopened = (i: Partial<SimInput>, today: string): Partial<SimInput> => ({ ...i, startISO: i.startISO && i.startISO > today ? i.startISO : today });

function fromInput(i: Partial<SimInput>, today: string): Form {
  return {
    tr: i.lines?.includes("TR") ?? true,
    lv: i.lines?.includes("LV") ?? true,
    mb: i.lines?.includes("MB") ?? true,
    planWeek: (i.planWeek ?? "").replace(/^WEEK /, ""),
    urgentOnly: !!i.urgentOnly,
    mos: (i.mos ?? []).join(" "),
    startISO: i.startISO ?? today,
    days: String(i.days ?? 6),
    whatIfFirst: !!i.whatIfFirst,
    whatIf: (i.whatIf ?? []).map((w: WhatIfOrder) => ({ line: w.line, code: w.code, qty: String(w.qty), kva: w.kva ? String(w.kva) : "", fg: w.fg ?? "" })),
  };
}

export function SimulationPanel({ today, items, scenarios, canManage }: { today: string; items: CapItemIn[]; scenarios: ScenarioRow[]; canManage: boolean }) {
  const [form, setForm] = useState<Form>(() => fromInput({}, today));
  const [sim, setSim] = useState<SimView | null>(null);
  /** The saved simulation on screen, as it was saved — null for a run of today's figures. */
  const [saved, setSaved] = useState<ScenarioRow | null>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [reading, start] = useTransition();
  const write = useCapWrite(setMsg);
  const pending = reading || write.pending;
  const [confirm, confirmDialog] = useConfirm();
  const set = (p: Partial<Form>) => {
    setForm((f) => ({ ...f, ...p }));
    setSim(null);
    setSaved(null);
    setMsg(null);
  };
  const codes = (line: string) => [...(line === "TR" ? ["TX"] : []), ...items.filter((i) => i.active && i.line === line).map((i) => i.code)];

  function run() {
    start(async () => {
      try {
        const r = await readSimulation(toInput(form));
        if (r.ok) { setSim(r.data); setSaved(null); setMsg(null); } else setMsg({ ok: false, text: r.error });
      } catch {
        setMsg({ ok: false, text: "Could not reach the server — try again." });
      }
    });
  }
  function open(s: ScenarioRow) {
    start(async () => {
      try {
        const r = await readScenario(s); // the row names it by its id
        if (r.ok) { setForm(fromInput(r.data.input, today)); setSim(r.data); setSaved(s); setMsg(null); } else setMsg({ ok: false, text: r.error });
      } catch {
        setMsg({ ok: false, text: "Could not reach the server — try again." });
      }
    });
  }
  function save() {
    // Store the inputs used for this calculation.
    if (sim) write.run(() => saveScenario({ name, sim: sim.input }), `Saved "${name.trim()}".`, () => setName(""));
  }
  async function remove(s: ScenarioRow) {
    if (await confirm({ title: "Delete this simulation?", body: `"${s.name}" goes for good. No order or plan changes.`, confirmLabel: "Delete", danger: true }))
      write.run(() => deleteScenario(s), null);
  }

  return (
    <div className="space-y-3">
      <SectionCard icon={ListOrdered} title="What to load" description="The Plan Tracker's open orders of the lines picked, the urgent first, then the plan's order — each stage loads what the Plan Tracker shows still to do — and what-if orders to test a promise. Nothing is changed.">
        <fieldset disabled={pending} className="min-w-0">
        <div className="flex flex-wrap items-end gap-3">
          <fieldset className="flex items-center gap-3">
            <legend className="sr-only">Lines</legend>
            <Checkbox label={LINE_LABEL.TR} checked={form.tr} onChange={(e) => set({ tr: e.target.checked })} />
            <Checkbox label={LINE_LABEL.LV} checked={form.lv} onChange={(e) => set({ lv: e.target.checked })} />
            <Checkbox label={LINE_LABEL.MB} checked={form.mb} onChange={(e) => set({ mb: e.target.checked })} />
          </fieldset>
          <Field label="Start"><DateInput compact value={form.startISO} onChange={(e) => set({ startISO: e.target.value })} /></Field>
          <Field label="Working days" hint="Fridays are off"><Input compact className="w-16" inputMode="numeric" value={form.days} onChange={(e) => set({ days: e.target.value })} /></Field>
          <Field label="Weekly plan" hint="Only the orders of this weekly plan (its week number, as on the Plan Tracker's Weekly view) — blank for all"><Input compact className="w-24" inputMode="numeric" value={form.planWeek} onChange={(e) => set({ planWeek: e.target.value })} placeholder="49" /></Field>
          <Checkbox label="Urgent only" checked={form.urgentOnly} onChange={(e) => set({ urgentOnly: e.target.checked })} />
          <Field label="Only these MOs" hint="Blank for every open order" className="min-w-0 flex-[1_1_14rem]">
            <Input compact className="w-full" value={form.mos} onChange={(e) => set({ mos: e.target.value })} placeholder="SF01/MO/16637 …" />
          </Field>
        </div>

        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <FieldLabel>What-if orders</FieldLabel>
            <Button variant="ghost" size="sm" icon={Plus} onClick={() => set({ whatIf: [...form.whatIf, { line: "TR", code: "TX", qty: "10", kva: "", fg: "" }] })}>Add</Button>
            {form.whatIf.length > 0 && <Checkbox label="Before the open orders (a rush)" checked={form.whatIfFirst} onChange={(e) => set({ whatIfFirst: e.target.checked })} />}
          </div>
          {form.whatIf.map((w, i) => {
            const put = (p: Partial<Form["whatIf"][number]>) => set({ whatIf: form.whatIf.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Field label="Line">
                  <Select compact value={w.line} onChange={(e) => put({ line: e.target.value, code: codes(e.target.value)[0] ?? "", kva: "", fg: "" })}>
                    <option value="TR">{lineName("TR")}</option><option value="LV">{lineName("LV")}</option>
                  </Select>
                </Field>
                <Field label="Item" hint="TX = a whole transformer (its four assemblies and its set)">
                  <Select compact value={w.code} onChange={(e) => put({ code: e.target.value })}>
                    {codes(w.line).map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </Field>
                <Field label="Qty"><Input compact className="w-16" inputMode="decimal" value={w.qty} onChange={(e) => put({ qty: e.target.value })} /></Field>
                {w.line === "TR" ? <Field label="kVA"><Input compact className="w-20" inputMode="decimal" value={w.kva} onChange={(e) => put({ kva: e.target.value })} /></Field>
                  : <Field label="FG"><Input compact className="w-40" value={w.fg} onChange={(e) => put({ fg: e.target.value })} placeholder="FG-SUSA-…" /></Field>}
                <IconButton icon={Trash2} label="Remove the what-if order" danger onClick={() => set({ whatIf: form.whatIf.filter((_, j) => j !== i) })} />
              </div>
            );
          })}
        </div>
        </fieldset>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Button variant="primary" size="sm" disabled={pending} onClick={run}>{pending ? "Working…" : "Run simulation"}</Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => set(fromInput({}, today))}>Reset</Button>
          {canManage && sim && !saved && (
            <>
              <Input compact className="min-w-0 flex-[0_1_16rem]" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name to save it under" aria-label="Simulation name" />
              <Button variant="secondary" size="sm" disabled={pending || !name.trim()} onClick={save} icon={Save}>Save</Button>
            </>
          )}
        </div>
        <Note msg={msg} className="mt-2" />
        {confirmDialog}
      </SectionCard>

      {saved && <p className="text-sm rounded-card border bg-surface-2 px-3 py-2"><b>{saved.name}</b> as saved on {saved.createdAt.slice(0, 10)}: its orders and figures of that day. Use loads its inputs to run them on today&apos;s.</p>}
      {sim && <SimResultView sim={sim} />}

      <SectionCard icon={CalendarClock} title="Saved simulations" description="Open one to see it as it was saved; Use loads its inputs again, from today if its start has passed, to run on today's orders and figures — and compare.">
        {scenarios.length === 0 ? <EmptyState compact icon={CalendarClock} title="None saved yet" /> : (
          <ul className="divide-y">
            {scenarios.map((s) => {
              const r = s.summary;
              return (
                <li key={s.id} className="py-2 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm min-w-0 break-words">{s.name}</span>
                  <span className="text-xs text-muted">{s.createdAt.slice(0, 10)}{s.createdBy ? ` · ${s.createdBy}` : ""} · {r.orders} orders · {r.late} late · {r.overflow} past the horizon{r.bottleneck ? ` · bottleneck ${r.bottleneck}` : ""}</span>
                  <span className="ms-auto flex gap-1">
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => open(s)}>Open</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setForm(fromInput(reopened((s.input ?? {}) as Partial<SimInput>, today), today)); setSim(null); setSaved(null); }}>Use</Button>
                    {canManage && <IconButton icon={Trash2} label={`Delete ${s.name}`} danger disabled={pending} onClick={() => remove(s)} />}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function SimResultView({ sim }: { sim: SimView }) {
  const n = Math.max(1, sim.days.length);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const term = query.trim().toLowerCase();
  const rows = sim.orders.filter(o => (!status || (status === "late" ? o.late : o.state === status)) &&
    [o.ref, ...o.items].some(x => x.toLowerCase().includes(term)));
  return (
    <>
      <KpiStrip label="The simulation" tight>
        <Kpi label="Orders" value={sim.orders.length} />
        <Kpi label="Done in the horizon" value={sim.orders.filter((o) => o.fits).length} tone="text-ok-fg" sub={`by ${sim.days.at(-1) ?? "—"}`} />
        <Kpi label="Past the horizon" value={sim.overflow.length} tone={sim.overflow.length ? "text-bad-fg" : ""} />
        <Kpi label="Late" value={sim.late.length} tone={sim.late.length ? "text-bad-fg" : ""} sub="done after their first oven day in the weekly plans" />
        <Kpi label="Bottleneck" value={sim.bottleneck ? pct(sim.bottleneck.util) : "—"} sub={sim.bottleneck?.label ?? "nothing loaded"} tone={sim.bottleneck && (sim.bottleneck.util ?? 0) > 1 ? "text-bad-fg" : ""} />
      </KpiStrip>
      <SectionCard icon={ListOrdered} title={`Each stage over ${sim.days.length} working days`} description={`${sim.days[0] ?? ""} → ${sim.days.at(-1) ?? ""} (Fridays off)`}>
        {sim.resources.length === 0 ? <EmptyState compact icon={ListOrdered} title="Nothing to load" hint="No open order passed the filters." /> : (
          <ul className="divide-y">
            {sim.resources.map((r) => (
              <ResourceRow key={r.key} r={r} capHours={r.hoursPerDay * n} bottleneck={r.key === sim.bottleneck?.key}
                extra={<span>{r.daysNeeded === null ? "no capacity" : `${fmt(r.daysNeeded)} working days of work`}</span>} />
            ))}
          </ul>
        )}
      </SectionCard>
      <SectionCard icon={CalendarClock} title="When each order is done" description="The day its last stage reaches it, each stage working the orders in the order above. Late = after its first oven day.">
        <div className="flex flex-wrap gap-2 items-center mb-2">
          <Input compact type="search" aria-label="Search simulated orders" placeholder="Order or item…" value={query} onChange={e => setQuery(e.target.value)} />
          <Select compact aria-label="Simulation state" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All states</option>
            {Object.entries(STATE_BADGE).map(([key, [,label]]) => <option key={key} value={key}>{label}</option>)}
          </Select>
          <span className="text-xs text-muted">{rows.length} / {sim.orders.length} orders</span>
          {(query || status) && <Button variant="ghost" size="sm" onClick={() => { setQuery(""); setStatus(""); }}>Clear</Button>}
        </div>
        <TableFrame>
          <table className="plan-register w-full text-sm border-collapse">
            <thead>
              <tr><th className="p-1.5">Order</th><th className="p-1.5">Items</th><th className="p-1.5">Done</th><th className="p-1.5">Oven</th><th className="p-1.5 text-right">Bottleneck h</th><th className="p-1.5">State</th></tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="p-3 text-muted">No orders match.</td></tr>}
              {rows.map((o) => (
                <tr key={o.ref} className="border-t">
                  <td className="p-1.5 font-semibold whitespace-nowrap">{o.ref}</td>
                  <td className="p-1.5 text-xs">{o.items.join(" ")}</td>
                  <td className="p-1.5 whitespace-nowrap">{o.finishISO ?? "—"}{o.finishDay ? <span className="text-xs text-muted"> · day {o.finishDay}</span> : null}</td>
                  <td className="p-1.5 whitespace-nowrap">{o.dueISO ?? "—"}</td>
                  <td className="p-1.5 text-right">{fmt(o.bottleneckHours)}</td>
                  <td className="p-1.5">
                    <Badge tone={STATE_BADGE[o.state][0]}>{STATE_BADGE[o.state][1]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </SectionCard>
      {(sim.warnings.length > 0 || sim.gaps.length > 0 || sim.skipped.length > 0 || sim.noCapacity.length > 0 || sim.uncosted.length > 0) && (
        <SectionCard icon={TriangleAlert} title="Notes" description="What the figures above stand on">
          <ul className="text-sm list-disc ps-5 space-y-0.5">
            {sim.noCapacity.length > 0 && <li className="text-bad-fg">No capacity known for: {sim.noCapacity.join(", ")} — set it on Setup.</li>}
            {sim.uncosted.length > 0 && <li className="text-warn-fg">Not costed, none of their items has a route on Setup — no date can be promised: {sim.uncosted.join(", ")}</li>}
            {sim.skipped.length > 0 && <li>Left out, no capacity item for their product: {sim.skipped.join(", ")}</li>}
            {sim.warnings.map((w) => <li key={w}>{w}</li>)}
            {sim.gaps.map((g, i) => <li key={i}>{g.ref} {g.item}: {g.why}</li>)}
          </ul>
        </SectionCard>
      )}
    </>
  );
}
