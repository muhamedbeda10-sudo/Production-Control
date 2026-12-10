"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CloudDownload, Trash2, Wrench } from "lucide-react";
import { Modal, ModalSection } from "@/components/Modal";
import { PageHead } from "@/components/ui";
import { EmptyState, Kpi, KpiStrip, Note } from "@/components/primitives";
import { FilterBar, FilterSelect, SearchBox } from "@/components/FilterControls";
import { useConfirm } from "@/components/DataTable";
import { useAddressFilter } from "@/components/useAddressFilter";
import { orderHref } from "@/lib/domain/links";
import { donePcs, lineStateOf, sheetLabel, type LineState } from "@/lib/domain/cutPlan";
import type { MachinePlanData, MachinePlanLine } from "@/lib/server/cutPlan";
import type { PlannerPlanRow } from "@/lib/server/cutPlan";
import { bringInPlan, listPlannerPlans, matchMachines, removePlan } from "./actions";
import { formatFigure } from "@/lib/domain/format";

// The Machine plan: a day's lines machine by machine — order, part, sheet,
// the pieces asked and cut — each ticked by the cutting papers (Read papers on
// the Plan Tracker; nothing is typed here). Above, the plan's choice and its
// actions (bring in from Planning); below, each order's item: the units
// complete and the Plan Tracker's Fab.

type Msg = { ok: boolean; text: string } | null;
const STATE_LABEL: Record<LineState, string> = { open: "Not cut", part: "Part cut", done: "Done" };
const STATE_PILL: Record<LineState, string> = { open: "pill-muted", part: "pill-warn", done: "pill-ok" };

function fd(o: Record<string, string | number>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, String(v));
  return f;
}

export function MachinePlan({ data, canImport }: { data: MachinePlanData; canImport: boolean }) {
  const router = useRouter();
  const { go: planGo, ready: planReady } = useAddressFilter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const plan = data.plan;
  const days = data.days;
  const [day, setDay] = useState<string>(() => (days.some((d) => d.day === data.today) ? data.today : days[0]?.day ?? ""));
  const [machine, setMachine] = useState<string>("");
  const [state, setState] = useState<LineState | "">("");
  const [q, setQ] = useState("");
  const [importing, setImporting] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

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
      (!state || lineStateOf(l) === state) &&
      (!needle || [l.mo, l.model, l.part, l.item, l.material].some((x) => x.toLowerCase().includes(needle))));
  }, [dayLines, machine, state, q]);
  const groups = useMemo(() => {
    const g = new Map<string, MachinePlanLine[]>();
    for (const l of shown) g.set(l.planMachine, [...(g.get(l.planMachine) ?? []), l]);
    return [...g.entries()];
  }, [shown]);

  const kpi = useMemo(() => {
    const st = dayLines.map((l) => lineStateOf(l));
    return {
      lines: dayLines.length,
      done: st.filter((s) => s === "done").length,
      part: st.filter((s) => s === "part").length,
      open: st.filter((s) => s === "open").length,
      planned: dayLines.reduce((s, l) => s + l.qtyPcs, 0),
      cut: dayLines.reduce((s, l) => s + Math.min(donePcs(l), l.qtyPcs), 0),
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

  const planOptions = data.plans.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.firstDay} → ${p.lastDay}${p.active ? "" : p.replacedBy ? " · replaced" : " · closed"}` }));
  const planHref = (id: string) => `/cutplan?plan=${id}`;
  // a plan is always picked: no "All", no ✕
  const planPicker = data.plans.length > 0 && (
    <FilterSelect label="Plan" value={String(plan?.id ?? planOptions[0].value)} required
      options={planOptions} onChange={(v) => planGo(planHref(v))} onOpen={() => planReady(planOptions.slice(0, 4).map((o) => planHref(o.value)))} />
  );

  const actions = canImport && (
    <>
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setImporting(true)} disabled={pending}>
        <CloudDownload size={14} /> From Planning
      </button>
      {plan && editable && unmatched > 0 && (
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => run(() => matchMachines(fd({ planId: plan.id })))} title="Put lines whose plan code now has a machine on it">
          <Wrench size={14} /> Match machines
        </button>
      )}
      {plan && !anyCut && (
        <button type="button" className="btn btn-sm btn-danger" disabled={pending} title="Take this plan off the machines — only while nothing is cut on it"
          onClick={async () => {
            const ok = await confirm({
              title: `Remove ${plan.name}?`,
              body: <>It comes off the machines with its {data.lines.length} line(s){plan.active ? "; the plans it replaced open again" : ""}. Bring it in again from Planning if needed.</>,
              confirmLabel: "Remove", danger: true,
            });
            if (ok) run(() => removePlan(fd({ planId: plan.id })));
          }}>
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
      {/* the three lines (ADR 0026): Planning cuts the transformers only so far */}
      <p className="text-xs text-muted">Transformers only — no LV panel or meter box data here yet: Planning does not cut them.</p>
      <Note msg={msg} />

      {!plan ? (
        <EmptyState
          icon={CloudDownload}
          title="No plan on the machines yet"
          hint="A plan accepted in Planning comes onto the machines from here — each day, each machine, what it cuts."
          action={canImport ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setImporting(true)}>From Planning</button> : undefined}
        />
      ) : (
        <>
          {!plan.active && (
            <p className="text-xs font-semibold text-muted">
              {plan.replacedBy
                ? <>Replaced by {plan.replacedBy}{plan.replacedAt ? ` on ${plan.replacedAt.slice(0, 10)}` : ""} — read-only. What it left open is in that plan; the papers tick that one now.</>
                : <>Closed — its cuts were sent to Planning{plan.actualsSentAt ? ` on ${plan.actualsSentAt.slice(0, 10)}` : ""}{plan.actualsSentBy ? ` by ${plan.actualsSentBy}` : ""}. The rest went to the next plan.</>}
            </p>
          )}
          <KpiStrip label="The day's lines" tight>
            <Kpi label="Lines" value={kpi.lines} />
            <Kpi label="Done" value={kpi.done} tone={kpi.done ? "text-ok-fg" : ""} />
            <Kpi label="Part cut" value={kpi.part} tone={kpi.part ? "text-warn-fg" : ""} />
            <Kpi label="Not cut" value={kpi.open} />
            <Kpi label="Pieces cut" value={`${formatFigure(kpi.cut)} / ${formatFigure(kpi.planned)}`} sub="pieces cut of the pieces the day's lines ask" />
            {unmatched > 0 && <Kpi label="No machine" value={unmatched} tone="text-bad-fg" sub="lines whose plan code no machine has on Plant setup" />}
          </KpiStrip>
          <p className="text-xs text-muted">
            {data.papers.read
              ? <>Cut = the cutting papers (Read papers on the Plan Tracker) from the plan&apos;s first day, by the machine, MO and part they name.{data.papers.unmatched > 0 && <> {formatFigure(data.papers.unmatched)} piece(s) of these models cut in that time fit no line (another MO, more than a line asks, or a part the parts map does not name).</>}</>
              : <>No papers read yet — the lines tick once the cutting papers are recorded.</>}
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Day">
              <button type="button" className={`chip ${day === "" ? "chip-on" : ""}`} onClick={() => setDay("")}>All days</button>
              {days.map((d) => (
                <button key={d.day} type="button" className={`chip ${day === d.day ? "chip-on" : ""}`} onClick={() => { setDay(d.day); setMachine(""); }}>
                  {d.label}{d.day === data.today ? " · today" : ""}
                </button>
              ))}
            </div>
          </div>

          <FilterBar head={planPicker} actions={actions || undefined} count={shown.length} total={dayLines.length} hasActive={!!(machine || state || q)} onReset={() => { setMachine(""); setState(""); setQ(""); }}>
            <FilterSelect label="Machine" value={machine} onChange={setMachine} allLabel="Every machine" options={machinesOfDay.map((m) => ({ value: m, label: m }))} />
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
                    {machineName(ls[0])} <span className="text-xs font-semibold text-muted">· {ls.filter((l) => lineStateOf(l) === "done").length}/{ls.length} done</span>
                  </h2>
                  <ul className="divide-y">
                    {ls.map((l) => <LineCard key={l.id} l={l} showDay={!day} />)}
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
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([code, ls]) => (
                    <MachineGroup key={code} title={machineName(ls[0])} lines={ls} showDay={!day} />
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}

          <OrdersPanel data={data} />
        </>
      )}

      {confirmDialog}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={(text) => { setMsg({ ok: true, text }); setImporting(false); router.refresh(); }} />}
    </div>
  );
}

function MachineGroup({ title, lines, showDay }: { title: string; lines: MachinePlanLine[]; showDay: boolean }) {
  const cols = 9 + (showDay ? 1 : 0);
  const done = lines.filter((l) => lineStateOf(l) === "done").length;
  return (
    <>
      <tr className="bg-surface-2 border-t">
        <th colSpan={cols} scope="colgroup" className="p-2 !text-left text-sm font-extrabold">
          {title} <span className="text-xs font-semibold text-muted">· {done}/{lines.length} lines done</span>
        </th>
      </tr>
      {lines.map((l) => <LineRow key={l.id} l={l} showDay={showDay} />)}
    </>
  );
}

type RowProps = { l: MachinePlanLine; showDay: boolean };

const sheetText = (l: MachinePlanLine) => `${sheetLabel(l) || (l.kind === "profile" ? "Profile" : l.kind === "fin" ? "Fin panel" : "—")}${l.sheets !== null ? ` · ${l.sheets} sh` : ""}`;

function LineCard({ l, showDay }: RowProps) {
  const st = lineStateOf(l);
  return (
    <li className="p-2 space-y-1">
      <div className="flex items-start gap-2">
        <p className="text-sm min-w-0 flex-1"><span className="font-bold">{l.part}</span>{l.partSize && <span className="text-muted"> · {l.partSize}</span>}</p>
        <span className={`pill ${STATE_PILL[st]}`}>{STATE_LABEL[st]}</span>
      </div>
      <p className="text-xs text-muted">{showDay ? `${l.dayLabel} · ` : ""}<b className="text-foreground">{l.mo || "—"}</b> · {l.model} · {l.item} · {sheetText(l)}</p>
      {l.note && <p className="text-xs text-muted">{l.note}</p>}
      <p className="text-sm tabnum">Cut <b>{formatFigure(donePcs(l))}</b> / {formatFigure(l.qtyPcs)}{l.carriedPcs > 0 && <span className="text-xs text-muted"> · {formatFigure(l.carriedPcs)} from the plan it replaced</span>}</p>
    </li>
  );
}

function LineRow({ l, showDay }: RowProps) {
  const st = lineStateOf(l);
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
      <td className="p-2 text-center tabnum">{formatFigure(l.units)}</td>
      <td className="p-2 text-center tabnum font-bold">{formatFigure(l.qtyPcs)}</td>
      <td className="p-2 text-center tabnum font-bold" title={l.carriedPcs > 0 ? `${l.carriedPcs} cut on the plan it replaced` : undefined}>
        {formatFigure(donePcs(l))}
        {l.carriedPcs > 0 && <span className="block text-xs font-normal text-muted">{formatFigure(l.carriedPcs)} carried</span>}
      </td>
      <td className="p-2 text-center"><span className={`pill ${STATE_PILL[st]}`}>{STATE_LABEL[st]}</span></td>
    </tr>
  );
}

function OrdersPanel({ data }: { data: MachinePlanData }) {
  if (data.orders.length === 0) return null;
  return (
    <details className="bg-surface border rounded-xl" open>
      <summary className="p-2 text-sm font-extrabold cursor-pointer">
        Orders — complete units <span className="text-xs font-semibold text-muted">· from the pieces cut on every part of the item in this plan; the Plan Tracker&apos;s Fab counts every paper of the order</span>
      </summary>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="p-2">MO</th>
              <th className="p-2">Model</th>
              <th className="p-2 text-center">Item</th>
              <th className="p-2 text-center">Planned</th>
              <th className="p-2 text-center">Complete</th>
              <th className="p-2 text-center">Plan Tracker Fab</th>
            </tr>
          </thead>
          <tbody>
            {data.orders.map((o) => (
              <tr key={o.key} className="border-t">
                <td className="p-2 font-bold text-xs whitespace-nowrap">{o.mo || "—"}</td>
                <td className="p-2 text-xs">{o.model}</td>
                <td className="p-2 text-center"><span className="pill pill-muted">{o.item}</span></td>
                <td className="p-2 text-center tabnum">{formatFigure(o.planned)}</td>
                <td className={`p-2 text-center tabnum font-bold ${o.complete >= o.planned && o.planned > 0 ? "text-ok-fg" : ""}`}>{formatFigure(o.complete)}</td>
                <td className="p-2 text-center tabnum" title="The Plan Tracker's Fab of this item to date: every cutting paper of the order, not only this plan's days">
                  {o.tracker === null ? "—" : <Link href={orderHref({ mo: o.mo, line: "TR" })} className="text-brand-ink font-semibold hover:underline">{formatFigure(o.tracker)}</Link>}
                </td>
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
      <ModalSection title="Plans built in Planning" hint="Newest first. Only an accepted plan can come in; one already here comes in again while it is open (the papers tick its new lines).">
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
