"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CloudDownload, Send, Trash2, Wrench } from "lucide-react";
import { Modal, ModalSection } from "@/components/Modal";
import { PageHead } from "@/components/ui";
import { EmptyState, Kpi, KpiStrip, Note } from "@/components/primitives";
import { FilterBar, SearchBox } from "@/components/FilterControls";
import { lineState, sheetLabel, type LineState } from "@/lib/domain/cutPlan";
import type { MachinePlanData, MachinePlanLine } from "@/lib/server/cutPlan";
import type { PlannerPlanRow } from "@/lib/server/cutPlan";
import { bringInPlan, closePlan, listPlannerPlans, matchMachines, previewActuals, recordCut, removePlan, bringUnitsToDailyLog } from "./actions";

// The Machine plan: a day's lines machine by machine — order, part, sheet,
// the pieces asked and cut — each ticked as it is cut (Fabrication's key).
// Above, the plan's choice and its actions (bring in from Planning, send
// the cuts back); below, each order's item: the units complete and the
// Daily log's figure.

type Msg = { ok: boolean; text: string } | null;
const STATE_LABEL: Record<LineState, string> = { open: "Not cut", part: "Part cut", done: "Done" };
const STATE_PILL: Record<LineState, string> = { open: "pill-muted", part: "pill-warn", done: "pill-ok" };
const num = (n: number) => n.toLocaleString("en-US");

function fd(o: Record<string, string | number>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, String(v));
  return f;
}

export function MachinePlan({ data, canRecord, canImport }: { data: MachinePlanData; canRecord: boolean; canImport: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const plan = data.plan;
  const days = data.days;
  const [day, setDay] = useState<string>(() => (days.some((d) => d.day === data.today) ? data.today : days[0]?.day ?? ""));
  const [machine, setMachine] = useState<string>("");
  const [state, setState] = useState<LineState | "">("");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<"import" | "send" | null>(null);

  const machineName = useMemo(() => {
    const byId = new Map(data.machines.map((m) => [m.id, m]));
    return (l: MachinePlanLine) => {
      const m = l.machineId ? byId.get(l.machineId) : null;
      return m ? `${m.name} (${l.planMachine})` : `${l.planMachine} — no machine set up`;
    };
  }, [data.machines]);

  const dayLines = useMemo(() => data.lines.filter((l) => !day || l.day === day), [data.lines, day]);
  const machinesOfDay = useMemo(() => [...new Set(dayLines.map((l) => l.planMachine))].sort(), [dayLines]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return dayLines.filter((l) =>
      (!machine || l.planMachine === machine) &&
      (!state || lineState(l.qtyPcs, l.cutPcs) === state) &&
      (!needle || [l.mo, l.model, l.part, l.item, l.material].some((x) => x.toLowerCase().includes(needle))));
  }, [dayLines, machine, state, q]);
  const groups = useMemo(() => {
    const g = new Map<string, MachinePlanLine[]>();
    for (const l of shown) g.set(l.planMachine, [...(g.get(l.planMachine) ?? []), l]);
    return [...g.entries()];
  }, [shown]);

  const kpi = useMemo(() => {
    const st = dayLines.map((l) => lineState(l.qtyPcs, l.cutPcs));
    return {
      lines: dayLines.length,
      done: st.filter((s) => s === "done").length,
      part: st.filter((s) => s === "part").length,
      open: st.filter((s) => s === "open").length,
      planned: dayLines.reduce((s, l) => s + l.qtyPcs, 0),
      cut: dayLines.reduce((s, l) => s + Math.min(l.cutPcs, l.qtyPcs), 0),
    };
  }, [dayLines]);
  const unmatched = data.lines.filter((l) => l.machineId === null).length;
  const anyCut = data.lines.some((l) => l.cutPcs > 0);
  const editable = !!plan?.active;

  function run<T extends { ok: boolean; error?: string; message?: string }>(fn: () => Promise<T>, after?: (r: T) => void) {
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." });
      if (r.ok) {
        after?.(r);
        router.refresh();
      }
    });
  }

  const planPicker = data.plans.length > 0 && (
    <label className="flex items-center gap-2 text-sm min-w-0 max-w-full">
      <span className="text-muted font-semibold">Plan</span>
      <select
        className="px-2 py-1 text-sm font-semibold min-w-0 w-full max-w-[30rem]"
        value={plan?.id ?? ""}
        onChange={(e) => router.push(`/cutplan?plan=${e.target.value}`)}
        aria-label="Plan"
      >
        {data.plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.firstDay} → {p.lastDay}{p.active ? "" : " · closed"}
          </option>
        ))}
      </select>
    </label>
  );

  const actions = canImport && (
    <>
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setModal("import")} disabled={pending}>
        <CloudDownload size={14} /> From Planning
      </button>
      {plan && editable && unmatched > 0 && (
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => run(() => matchMachines(fd({ planId: plan.id })))} title="Put lines whose plan code now has a machine on it">
          <Wrench size={14} /> Match machines
        </button>
      )}
      {plan && editable && (
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal("send")} disabled={pending}>
          <Send size={14} /> Send cuts to Planning
        </button>
      )}
      {plan && !anyCut && (
        <button type="button" className="btn btn-sm btn-danger" disabled={pending} onClick={() => run(() => removePlan(fd({ planId: plan.id })))} title="Take this plan off the machines — only while nothing is cut on it">
          <Trash2 size={14} /> Remove
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-3">
      {/* one bar a page: with a plan open its picker and actions lead and end the filter bar below */}
      <PageHead title="Machine plan" sub={plan ? `${plan.name} · ${plan.firstDay} → ${plan.lastDay}` : undefined} actions={plan ? undefined : actions || undefined}>
        {plan ? null : planPicker}
      </PageHead>
      <Note msg={msg} />

      {!plan ? (
        <EmptyState
          icon={CloudDownload}
          title="No plan on the machines yet"
          hint="A plan accepted in Planning comes onto the machines from here — each day, each machine, what it cuts."
          action={canImport ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal("import")}>From Planning</button> : undefined}
        />
      ) : (
        <>
          {!plan.active && (
            <p className="text-xs font-semibold text-muted">
              Closed — its cuts were sent to Planning{plan.actualsSentAt ? ` on ${plan.actualsSentAt.slice(0, 10)}` : ""}{plan.actualsSentBy ? ` by ${plan.actualsSentBy}` : ""}. The rest is backlog for the next plan.
            </p>
          )}
          <KpiStrip label="The day's lines" tight>
            <Kpi label="Lines" value={kpi.lines} />
            <Kpi label="Done" value={kpi.done} tone={kpi.done ? "text-ok-fg" : ""} />
            <Kpi label="Part cut" value={kpi.part} tone={kpi.part ? "text-warn-fg" : ""} />
            <Kpi label="Not cut" value={kpi.open} />
            <Kpi label="Pieces cut" value={`${num(kpi.cut)} / ${num(kpi.planned)}`} sub="pieces cut of the pieces the day's lines ask" />
            {unmatched > 0 && <Kpi label="No machine" value={unmatched} tone="text-bad-fg" sub="lines whose plan code no machine has on Plant setup" />}
          </KpiStrip>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Day">
            <button type="button" className={`chip ${day === "" ? "chip-on" : ""}`} onClick={() => setDay("")}>All days</button>
            {days.map((d) => (
              <button key={d.day} type="button" className={`chip ${day === d.day ? "chip-on" : ""}`} onClick={() => { setDay(d.day); setMachine(""); }}>
                {d.label}{d.day === data.today ? " · today" : ""}
              </button>
            ))}
          </div>

          <FilterBar head={planPicker} actions={actions || undefined} count={shown.length} total={dayLines.length} hasActive={!!(machine || state || q)} onReset={() => { setMachine(""); setState(""); setQ(""); }}>
            <select className="px-2 py-1 text-sm font-semibold" value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine">
              <option value="">Every machine</option>
              {machinesOfDay.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <div className="seg" role="group" aria-label="State">
              {(["", "open", "part", "done"] as const).map((s) => (
                <button key={s || "all"} type="button" className={state === s ? "on" : ""} onClick={() => setState(s)}>{s ? STATE_LABEL[s] : "All"}</button>
              ))}
            </div>
            <SearchBox value={q} onChange={setQ} placeholder="Search MO / model / part…" />
          </FilterBar>

          {groups.length === 0 ? (
            <EmptyState compact icon={Check} title={dayLines.length ? "No line matches the filters" : "Nothing planned on this day"} />
          ) : (
            <>
            <div className="sm:hidden space-y-3">
              {groups.map(([code, ls]) => (
                <section key={code} className="bg-surface border rounded-xl" aria-label={machineName(ls[0])}>
                  <h2 className="p-2 text-sm font-extrabold border-b">
                    {machineName(ls[0])} <span className="text-xs font-semibold text-muted">· {ls.filter((l) => lineState(l.qtyPcs, l.cutPcs) === "done").length}/{ls.length} done</span>
                  </h2>
                  <ul className="divide-y">
                    {ls.map((l) => <LineCard key={l.id} l={l} showDay={!day} canRecord={canRecord && editable} pending={pending} run={run} />)}
                  </ul>
                </section>
              ))}
            </div>
            <div className="hidden sm:block bg-surface border rounded-xl overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-brand-fill text-white text-left">
                    {!day && <th className="p-2">Day</th>}
                    <th className="p-2">MO</th>
                    <th className="p-2">Model</th>
                    <th className="p-2 text-center">Item</th>
                    <th className="p-2">Part</th>
                    <th className="p-2">Sheet</th>
                    <th className="p-2 text-center">Units</th>
                    <th className="p-2 text-center">Pieces</th>
                    <th className="p-2 text-center">Cut</th>
                    <th className="p-2 text-center">State</th>
                    {canRecord && editable && <th className="p-2 text-center">Record</th>}
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([code, ls]) => (
                    <MachineGroup key={code} title={machineName(ls[0])} lines={ls} showDay={!day} canRecord={canRecord && editable} pending={pending} run={run} />
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}

          <OrdersPanel data={data} onSync={canRecord && editable && plan ? () => run(() => bringUnitsToDailyLog(fd({ planId: String(plan.id) }))) : undefined} pending={pending} />
        </>
      )}

      {modal === "import" && <ImportModal onClose={() => setModal(null)} onDone={(text) => { setMsg({ ok: true, text }); setModal(null); router.refresh(); }} />}
      {modal === "send" && plan && <SendModal planId={plan.id} onClose={() => setModal(null)} onDone={(text) => { setMsg({ ok: true, text }); setModal(null); router.refresh(); }} />}
    </div>
  );
}

function MachineGroup({ title, lines, showDay, canRecord, pending, run }: {
  title: string;
  lines: MachinePlanLine[];
  showDay: boolean;
  canRecord: boolean;
  pending: boolean;
  run: (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => void;
}) {
  const cols = 9 + (showDay ? 1 : 0) + (canRecord ? 1 : 0);
  const done = lines.filter((l) => lineState(l.qtyPcs, l.cutPcs) === "done").length;
  return (
    <>
      <tr className="bg-surface-2 border-t">
        <th colSpan={cols} scope="colgroup" className="p-2 !text-left text-sm font-extrabold">
          {title} <span className="text-xs font-semibold text-muted">· {done}/{lines.length} lines done</span>
        </th>
      </tr>
      {lines.map((l) => <LineRow key={l.id} l={l} showDay={showDay} canRecord={canRecord} pending={pending} run={run} />)}
    </>
  );
}

type RowProps = {
  l: MachinePlanLine;
  showDay: boolean;
  canRecord: boolean;
  pending: boolean;
  run: (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => void;
};

/** A line's record: the pieces just cut (a minus corrects), or the rest at once. */
function Recorder({ l, pending, run }: Pick<RowProps, "l" | "pending" | "run">) {
  const [qty, setQty] = useState("");
  const left = Math.max(0, l.qtyPcs - l.cutPcs);
  const record = (n: number) => run(async () => {
    const r = await recordCut(fd({ lineId: l.id, qty: n, base: l.cutPcs }));
    if (r.ok) setQty("");
    return r;
  });
  return (
    <form
      className="flex items-center gap-1 justify-center"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(qty);
        if (Number.isInteger(n) && n !== 0) record(n);
      }}
    >
      <input
        type="number"
        inputMode="numeric"
        step={1}
        className="w-16 px-1.5 py-1 text-sm text-center"
        placeholder="pcs"
        aria-label={`Pieces cut — ${l.mo} ${l.part}`}
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        disabled={pending}
      />
      <button type="submit" className="btn btn-sm btn-secondary" disabled={pending || !qty} title="Record these pieces (a minus corrects)" aria-label="Record these pieces">+</button>
      {left > 0 && (
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => record(left)} title={`Record the ${left} pieces left — the line is done`} aria-label={`Record the ${left} pieces left`}>
          <Check size={14} /> {left}
        </button>
      )}
    </form>
  );
}

const sheetText = (l: MachinePlanLine) => `${sheetLabel(l) || (l.kind === "profile" ? "Profile" : l.kind === "fin" ? "Fin panel" : "—")}${l.sheets !== null ? ` · ${l.sheets} sh` : ""}`;

function LineCard({ l, showDay, canRecord, pending, run }: RowProps) {
  const st = lineState(l.qtyPcs, l.cutPcs);
  return (
    <li className="p-2 space-y-1">
      <div className="flex items-start gap-2">
        <p className="text-sm min-w-0 flex-1"><span className="font-bold">{l.part}</span>{l.partSize && <span className="text-muted"> · {l.partSize}</span>}</p>
        <span className={`pill ${STATE_PILL[st]}`}>{STATE_LABEL[st]}</span>
      </div>
      <p className="text-xs text-muted">{showDay ? `${l.dayLabel} · ` : ""}<b className="text-foreground">{l.mo || "—"}</b> · {l.model} · {l.item} · {sheetText(l)}</p>
      {l.note && <p className="text-xs text-muted">{l.note}</p>}
      <div className="flex items-center gap-2">
        <span className="text-sm tabnum">Cut <b>{num(l.cutPcs)}</b> / {num(l.qtyPcs)}</span>
        {canRecord && <span className="ms-auto"><Recorder l={l} pending={pending} run={run} /></span>}
      </div>
    </li>
  );
}

function LineRow({ l, showDay, canRecord, pending, run }: RowProps) {
  const st = lineState(l.qtyPcs, l.cutPcs);
  return (
    <tr className="border-t">
      {showDay && <td className="p-2 text-xs whitespace-nowrap">{l.dayLabel}</td>}
      <td className="p-2 font-bold whitespace-nowrap text-xs">{l.mo || "—"}</td>
      <td className="p-2 text-xs whitespace-nowrap">{l.model}</td>
      <td className="p-2 text-center"><span className="pill pill-muted">{l.item}</span></td>
      <td className="p-2 text-xs">
        <span className="font-semibold">{l.part}</span>
        {l.partSize && <span className="text-muted"> · {l.partSize}</span>}
        {l.note && <span className="block text-muted">{l.note}</span>}
      </td>
      <td className="p-2 text-xs whitespace-nowrap">{sheetText(l)}</td>
      <td className="p-2 text-center tabnum">{num(l.units)}</td>
      <td className="p-2 text-center tabnum font-bold">{num(l.qtyPcs)}</td>
      <td className="p-2 text-center tabnum font-bold">{num(l.cutPcs)}</td>
      <td className="p-2 text-center"><span className={`pill ${STATE_PILL[st]}`}>{STATE_LABEL[st]}</span></td>
      {canRecord && (
        <td className="p-2">
          <Recorder l={l} pending={pending} run={run} />
        </td>
      )}
    </tr>
  );
}

function OrdersPanel({ data, onSync, pending }: { data: MachinePlanData; onSync?: () => void; pending: boolean }) {
  if (data.orders.length === 0) return null;
  // an order's item with complete units the Daily log is to take and does
  // not hold yet (they waited: an order on hold since released, a chain check)
  const behind = data.orders.filter((o) => o.waiting > 0).length;
  return (
    <details className="bg-surface border rounded-xl" open>
      <summary className="p-2 text-sm font-extrabold cursor-pointer">
        Orders — complete units <span className="text-xs font-semibold text-muted">· from the pieces cut on every part of the item; what is complete goes to the Daily log (Fabrication)</span>
      </summary>
      {onSync && behind > 0 && (
        <div className="px-2 pb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">{behind} order item(s) have complete units the Daily log does not hold yet (an order released from hold, or refused by the chain check at the time).</span>
          <button type="button" className="btn btn-sm" disabled={pending} onClick={onSync}>Bring complete units to the Daily log</button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="p-2">MO</th>
              <th className="p-2">Model</th>
              <th className="p-2 text-center">Item</th>
              <th className="p-2 text-center">Planned</th>
              <th className="p-2 text-center">Complete</th>
              <th className="p-2 text-center">Daily log</th>
            </tr>
          </thead>
          <tbody>
            {data.orders.map((o) => (
              <tr key={o.key} className="border-t">
                <td className="p-2 font-bold text-xs whitespace-nowrap">{o.mo || "—"}</td>
                <td className="p-2 text-xs">{o.model}</td>
                <td className="p-2 text-center"><span className="pill pill-muted">{o.item}</span></td>
                <td className="p-2 text-center tabnum">{num(o.planned)}</td>
                <td className={`p-2 text-center tabnum font-bold ${o.complete >= o.planned && o.planned > 0 ? "text-ok-fg" : ""}`}>{num(o.complete)}</td>
                <td className="p-2 text-center tabnum" title="Fabrication on the Daily log since the plan's first day — from any source">{o.mo ? num(o.recorded) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (text: string) => void }) {
  const [rows, setRows] = useState<PlannerPlanRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await listPlannerPlans();
      if (r.ok) setRows(r.plans ?? []);
      else setErr(r.error ?? "Failed.");
    });
  }, []);
  const bring = (path: string) => start(async () => {
    const r = await bringInPlan(fd({ path }));
    if (r.ok) onDone(r.message ?? "Brought in.");
    else setErr(r.error ?? "Failed.");
  });
  return (
    <Modal title="From Planning" sub="A plan accepted in Planning comes onto the machines" icon={CloudDownload} onClose={onClose} busy={pending}>
      <ModalSection title="Plans built in Planning" hint="Newest first. Only an accepted plan can come in; one already here comes in again only while nothing is cut on it.">
        {err && <Note msg={{ ok: false, text: err }} />}
        {!rows ? (
          <p className="text-sm text-muted">{pending ? "Reading Planning…" : ""}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted">No plan built in Planning yet.</p>
        ) : (
          <ul className="divide-y">
            {rows.map((p) => (
              <li key={p.path} className="py-2 flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold truncate">{p.name}</p>
                  <p className="text-xs text-muted">
                    {new Date(p.mtime * 1000).toISOString().slice(0, 16).replace("T", " ")}
                    {p.verdict ? ` · ${p.verdict}` : ""}
                    {p.imported ? ` · on the machines${p.imported.active ? "" : " (closed)"}${p.imported.records ? ` · ${p.imported.records} cut(s)` : ""}` : ""}
                  </p>
                </div>
                {p.accepted ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={pending || (!!p.imported && (p.imported.records > 0 || !p.imported.active))}
                    onClick={() => bring(p.path)}
                  >
                    {p.imported ? "Bring in again" : "Bring in"}
                  </button>
                ) : (
                  <span className="pill pill-muted">Not accepted</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </ModalSection>
    </Modal>
  );
}

function SendModal({ planId, onClose, onDone }: { planId: number; onClose: () => void; onDone: (text: string) => void }) {
  const [cuts, setCuts] = useState<{ model: string; mo: string; assy: string; cut: number; planned: number }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await previewActuals(fd({ planId }));
      if (r.ok) setCuts(r.cuts ?? []);
      else setErr(r.error ?? "Failed.");
    });
  }, [planId]);
  const send = () => start(async () => {
    const r = await closePlan(fd({ planId }));
    if (r.ok) onDone(r.message ?? "Sent.");
    else setErr(r.error ?? "Failed.");
  });
  const left = cuts?.reduce((s, c) => s + (c.planned - c.cut), 0) ?? 0;
  return (
    <Modal title="Send cuts to Planning" sub="The plan closes here; what is not cut stays backlog for the next plan" icon={Send} onClose={onClose} busy={pending}>
      <ModalSection title="Actual cuts" hint="Units per order's item — Fabrication on the Daily log since the plan's first day (from any source), never more than planned.">
        {err && <Note msg={{ ok: false, text: err }} />}
        {!cuts ? (
          <p className="text-sm text-muted">{pending ? "Reading…" : ""}</p>
        ) : (
          <>
            <div className="max-h-[50vh] overflow-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="p-1.5">MO</th><th className="p-1.5">Model</th><th className="p-1.5 text-center">Item</th>
                    <th className="p-1.5 text-center">Planned</th><th className="p-1.5 text-center">Cut</th><th className="p-1.5 text-center">Backlog</th>
                  </tr>
                </thead>
                <tbody>
                  {cuts.map((c) => (
                    <tr key={`${c.model}|${c.mo}|${c.assy}`} className="border-t">
                      <td className="p-1.5 text-xs font-bold">{c.mo || "—"}</td>
                      <td className="p-1.5 text-xs">{c.model}</td>
                      <td className="p-1.5 text-center"><span className="pill pill-muted">{c.assy}</span></td>
                      <td className="p-1.5 text-center tabnum">{c.planned}</td>
                      <td className="p-1.5 text-center tabnum font-bold">{c.cut}</td>
                      <td className={`p-1.5 text-center tabnum ${c.planned - c.cut > 0 ? "text-warn-fg font-bold" : "text-muted"}`}>{c.planned - c.cut}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <span className="text-xs text-muted">{left > 0 ? `${left} unit(s) go to the backlog.` : "Everything planned is cut."}</span>
              <button type="button" className="btn btn-sm btn-primary ms-auto" disabled={pending || cuts.length === 0} onClick={send}>
                <Send size={14} /> Send and close the plan
              </button>
            </div>
          </>
        )}
      </ModalSection>
    </Modal>
  );
}
