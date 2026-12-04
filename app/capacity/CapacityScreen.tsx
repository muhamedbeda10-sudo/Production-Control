"use client";

import { useState, useTransition } from "react";
import { Gauge, ListOrdered, Settings2, TriangleAlert } from "lucide-react";
import { PageHead } from "@/components/ui";
import { EmptyState, Field, Kpi, KpiStrip, Note, SectionCard, Tabs } from "@/components/primitives";
import { loadTone, type CapItemIn, type CapLabourIn, type CapMachineIn, type LabourBasis, type MixLine } from "@/lib/domain/capacity";
import type { DailyView } from "@/lib/server/capacity";
import { readDaily } from "./actions";
import { SimulationPanel, type ScenarioRow } from "./SimulationPanel";
import { SetupPanel } from "./SetupPanel";
import { ResourceRow, TONE_TEXT, fmt, lineName, pct } from "./parts";

// Capacity: three views of one model. Daily — each machine group's and labour
// pool's day against the day's mix (each item's daily target), the
// bottleneck, and what each item can make. Load orders — open and what-if
// orders on the plant before they are promised. Setup — every figure the
// others use, with its confidence and source.

export interface CapacityData {
  today: string;
  daily: DailyView;
  centers: { id: number; name: string }[];
  machines: (CapMachineIn & { center: string; hoursPerDay: number })[];
  labour: (CapLabourIn & { hours: number; basis: LabourBasis })[];
  items: CapItemIn[];
  scenarios: ScenarioRow[];
}

type Msg = { ok: boolean; text: string } | null;
type View = "daily" | "sim" | "setup";

export function CapacityScreen({ data, canManage }: { data: CapacityData; canManage: boolean }) {
  const [view, setView] = useState<View>("daily");
  const tabs = [
    { id: "daily", label: "Daily", icon: Gauge },
    { id: "sim", label: "Load orders", icon: ListOrdered },
    { id: "setup", label: "Setup", icon: Settings2, count: data.daily.gaps.length },
  ];
  return (
    <div className="space-y-3">
      <PageHead title="Capacity" sub="What each stage can make a day, the bottleneck, and orders loaded before promising" />
      <Tabs items={tabs} value={view} onChange={(v) => setView(v as View)} label="Capacity views" />
      {view === "daily" && <DailyPanel data={data} />}
      {view === "sim" && <SimulationPanel today={data.today} items={data.items} scenarios={data.scenarios} canManage={canManage} />}
      {view === "setup" && <SetupPanel data={data} canManage={canManage} />}
    </div>
  );
}

function DailyPanel({ data }: { data: CapacityData }) {
  const [view, setView] = useState<DailyView>(data.daily);
  const [mix, setMix] = useState<MixLine[]>(data.daily.mix);
  // the figures as typed, so a decimal ("0.") or a cleared field can be entered; read on Work it out
  const [typed, setTyped] = useState<string[]>(() => data.daily.mix.map((m) => String(m.qty)));
  const [kva, setKva] = useState<string>(String(data.daily.trKva ?? ""));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const r = view.result;
  const lines = [...new Set(mix.map((m) => m.line))];

  function recalc() {
    start(async () => {
      const k = Number(kva);
      const next = mix.map((m, i) => ({ ...m, qty: Math.max(0, Number(typed[i].replace(",", ".")) || 0), kva: m.line === "TR" && k > 0 ? k : m.kva }));
      const res = await readDaily(next, k > 0 ? k : null);
      if (res.ok) { setView(res.view); setMix(next); setTyped(next.map((m) => String(m.qty))); setMsg(null); } else setMsg({ ok: false, text: res.error });
    });
  }

  return (
    <div className="space-y-3">
      <KpiStrip label="The day" tight>
        {r.complete.map((c) => {
          const target = Math.min(...mix.filter((m) => m.line === c.line && m.qty > 0).map((m) => m.qty));
          const short = c.maxPerDay !== null && Number.isFinite(target) && c.maxPerDay < target;
          return <Kpi key={c.line} label={`${lineName(c.line)} complete a day`} value={fmt(c.maxPerDay)} tone={short ? "text-bad-fg" : "text-ok-fg"} sub={c.limitedBy ? `one of each of its items a day, at most — held by ${c.limitedBy}` : "no load"} />;
        })}
        <Kpi label="Bottleneck" value={r.bottleneck ? pct(r.bottleneck.util) : "—"} tone={r.bottleneck ? TONE_TEXT[loadTone(r.bottleneck.util)] : ""} sub={r.bottleneck?.label ?? "nothing loaded"} />
        <Kpi label="Gaps in the setup" value={view.gaps.length} tone={view.gaps.length ? "text-warn-fg" : ""} sub="figures missing or of Low confidence — Setup lists them" />
      </KpiStrip>
      {r.bottleneck && <p className="text-sm"><b>Bottleneck:</b> {r.bottleneck.label} — {pct(r.bottleneck.util)} of its day with this mix.</p>}

      <SectionCard icon={ListOrdered} title="The day's mix" description="Each item's daily target (Beda 4 Dec 2026: 30 of every transformer assembly, 10 USS, 300 meter boxes). Change a figure and press Work it out.">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Transformers' kVA" hint="The kVA the transformers' times are taken at — by default the kVA most open orders are">
            <input className="w-24 px-2 py-1 text-sm" inputMode="decimal" value={kva} onChange={(e) => setKva(e.target.value)} aria-label="Transformers' kVA" />
          </Field>
          {lines.map((l) => (
            <fieldset key={l} className="flex flex-wrap items-end gap-2 min-w-0">
              <legend className="text-[11px] font-bold text-muted uppercase tracking-wide">{lineName(l)}</legend>
              {mix.map((m, i) => m.line !== l ? null : (
                <Field key={`${m.line}-${m.code}`} label={m.code}>
                  <input className="w-16 px-2 py-1 text-sm" inputMode="decimal" value={typed[i]} aria-label={`${m.code} a day`}
                    onChange={(e) => setTyped(typed.map((x, j) => (j === i ? e.target.value : x)))} />
                </Field>
              ))}
            </fieldset>
          ))}
          <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={recalc}>{pending ? "Working…" : "Work it out"}</button>
        </div>
        <Note msg={msg} className="mt-2" />
      </SectionCard>

      <SectionCard icon={Gauge} title="Each stage's day" description="Machine hours (shifts × hours × availability) and man-hours of each labour pool, against the load of the mix. Red over 100 %, amber from 85 %.">
        {r.resources.length === 0 ? <EmptyState compact icon={Gauge} title="Nothing loaded" hint="Give the mix a quantity." /> : (
          <ul className="divide-y">
            {r.resources.map((x) => <ResourceRow key={x.key} r={x} capHours={x.hoursPerDay} bottleneck={x.key === r.bottleneck?.key} />)}
          </ul>
        )}
        {r.noCapacity.length > 0 && <p className="mt-2 text-sm text-bad-fg"><TriangleAlert size={14} className="inline" aria-hidden /> No capacity known for: {r.noCapacity.join(", ")} — set it on Setup.</p>}
      </SectionCard>

      <SectionCard icon={ListOrdered} title="What each item makes" description="Expected a day: its target held back by its busiest stage in this mix. Most alone: the most a day if the plant made only it.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-muted text-xs">
                <th className="p-1.5">Item</th><th className="p-1.5 text-right">Target</th><th className="p-1.5 text-right">Expected</th><th className="p-1.5 text-right">Most alone</th><th className="p-1.5">Held by</th>
              </tr>
            </thead>
            <tbody>
              {r.items.map((i) => (
                <tr key={`${i.line}-${i.code}`} className="border-t">
                  <td className="p-1.5"><b>{i.code}</b> <span className="text-xs text-muted">{lineName(i.line)} · {i.name}</span></td>
                  <td className="p-1.5 text-right">{fmt(i.target)}</td>
                  <td className={`p-1.5 text-right font-semibold ${i.expected !== null && i.expected < i.target ? "text-bad-fg" : ""}`}>{i.expected === null ? <span className="text-xs text-warn-fg font-normal">not costed</span> : fmt(i.expected)}</td>
                  <td className="p-1.5 text-right">{fmt(i.maxAlone)}</td>
                  <td className="p-1.5 text-xs text-muted">{i.limitedBy ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
      {(r.warnings.length > 0 || r.gaps.length > 0) && (
        <SectionCard icon={TriangleAlert} title="Notes" description="What the figures above stand on">
          <ul className="text-sm list-disc ps-5 space-y-0.5">
            {r.warnings.map((w) => <li key={w}>{w}</li>)}
            {r.gaps.map((g, i) => <li key={i}>{g.item}: {g.why}</li>)}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
