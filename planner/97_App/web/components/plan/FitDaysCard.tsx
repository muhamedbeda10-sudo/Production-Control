"use client";

import { useMemo } from "react";
import { Check, LayoutPanelTop, TriangleAlert } from "lucide-react";
import { api, ASSY, type Assy, type PlanFit, type PlanFitDay, type PlanFitLater } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { num } from "@/lib/format";
import { Badge } from "@/components/Badge";
import { DataGrid, ErrorState, type Col } from "@/components/DataTable";
import { Alert, FieldLabel, Kpi, KpiStrip, Ltr, SectionCard } from "@/components/primitives";

// ADR 0067 a plan of the method Fit the nesting, as the operator will meet it (Beda 12-12: the plan is made for his
// nesting): per day the sheets the rule counted, the units it cuts ahead of later days, the units over the day limit
// (on purpose), and what the rough nesting expects of that day: whole sheets, their use, the programs and the time to change them. A
// day that would nest badly is named here and again before Accept. Read from the server (core/runner.py plan_fit, the
// engine's own day check); nothing is computed or edited here. A plan of another method shows nothing.

const TITLE = "Days for the operator's nesting";
const FLAG: Record<PlanFitDay["flags"][number], string> = { low_use: "Low sheet use", over_limit: "Over the sheets a day" };

const aheadText = (a: Partial<Record<Assy, number>> | undefined) => ASSY.filter((k) => a?.[k]).map((k) => `${k} ${a![k]}`).join(" · ");
const aheadSum = (a: Partial<Record<Assy, number>> | undefined) => ASSY.reduce((s, k) => s + (a?.[k] ?? 0), 0);

/** The days of a Fit-the-nesting plan that would nest badly, in the engine's words ([] = none, or another method);
 *  read only while `on` (the Accept dialog is open). `loading` holds the Accept until they are read; `error` = the
 *  read failed (said in the dialog, the plan can still be accepted). */
export function useFitWarnings(path: string, on: boolean): { warnings: string[]; loading: boolean; error: string | null } {
  const f = useApi(on ? `fit:${path}` : null, () => api.planFit(path));
  return { warnings: f.data?.warnings ?? [], loading: f.loading, error: f.error };
}

/** The days that would nest badly, in the engine's words; `after` = what follows the count (the Accept dialog's). */
export function NestWarnings({ warnings, after }: { warnings: string[]; after?: string }) {
  if (!warnings.length) return null;
  return (
    <Alert tone="warn">
      <b>{warnings.length === 1 ? "One day would nest badly." : `${warnings.length} days would nest badly.`}</b>{after && ` ${after}`}
      <ul className="list-disc ps-5 mt-1">{warnings.map((w) => <li key={w}><Ltr>{w}</Ltr></li>)}</ul>
    </Alert>
  );
}

export function FitDaysCard({ path }: { path: string }) {
  const f = useApi(`fit:${path}`, () => api.planFit(path));
  if (f.error) return <SectionCard icon={LayoutPanelTop} title={TITLE}><ErrorState detail={f.error} onRetry={f.reload} /></SectionCard>;
  if (!f.data?.available) return null;
  return <FitBody fit={f.data} />;
}

function FitBody({ fit }: { fit: PlanFit }) {
  const days = fit.days ?? [], later = fit.later ?? [], warnings = fit.warnings ?? [];
  const nested = days.some((d) => d.expected);
  const dayCols = useMemo<Col<PlanFitDay>[]>(() => [
    { key: "day", label: "Day", className: "tabnum whitespace-nowrap", pin: true },
    { key: "sheets", label: "Sheets (net)", num: true, title: "The day's net sheets, as the rule counted them against the sheets a day", render: (d) => num(d.sheets, 1) },
    { key: "ahead", label: "Cut ahead", title: "Units this day cuts earlier than Batch by model had them", value: (d) => aheadSum(d.ahead) || null,
      render: (d) => (aheadSum(d.ahead) ? <Ltr className="tabnum">{aheadText(d.ahead)}</Ltr> : <span className="cell-dim">—</span>) },
    { key: "over", label: "Over the day limit", title: "Units over the day's units of an assembly, on purpose (this method only)", value: (d) => aheadSum(d.over) || null,
      render: (d) => (aheadSum(d.over) ? <Ltr className="tabnum">{aheadText(d.over)}</Ltr> : <span className="cell-dim">—</span>) },
    { key: "exp", label: "Expected sheets", num: true, title: "Whole sheets by the rough nesting", value: (d) => d.expected?.sheets ?? null },
    { key: "use", label: "Use %", num: true, value: (d) => d.expected?.use_pct ?? null, render: (d) => (d.expected?.use_pct == null ? "" : num(d.expected.use_pct, 1)) },
    { key: "programs", label: "Programs", num: true, value: (d) => d.expected?.programs ?? null },
    { key: "change", label: "Change time (h)", num: true, title: `Programs × ${fit.change_min} minutes`, value: (d) => d.expected?.change_h ?? null,
      render: (d) => (d.expected ? num(d.expected.change_h, 1) : "") },
    { key: "flags", label: "Check", value: (d) => (d.flags.length ? d.flags.map((x) => FLAG[x]).join(", ") : d.expected ? "OK" : ""),
      render: (d) => (d.flags.length
        ? <span className="inline-flex flex-wrap gap-1">{d.flags.map((x) => <Badge key={x} tone="warning" icon={<TriangleAlert size={12} />}>{FLAG[x]}</Badge>)}</span>
        : d.expected ? <Badge tone="success" icon={<Check size={12} />}>OK</Badge> : <span className="cell-dim" title="A day this build did not make">—</span>) },
  ], [fit.change_min]);
  const laterCols = useMemo<Col<PlanFitLater>[]>(() => [
    { key: "model", label: "Model", className: "code", pin: true },
    { key: "so", label: "SO", className: "code" },
    { key: "mo", label: "MO", className: "code" },
    { key: "assy", label: "Assemblies", className: "tabnum" },
    { key: "units", label: "Units", num: true },
    { key: "was", label: "Batch by model", className: "tabnum whitespace-nowrap" },
    { key: "now", label: "This plan", className: "tabnum whitespace-nowrap" },
  ], []);

  return (
    <SectionCard icon={LayoutPanelTop} title={TITLE}
      description={<>Plan method Fit the nesting: each day is held to <b className="tabnum">{fit.sheets_per_day}</b> net sheets and a light day cuts whole later BoMs ahead.</>}>
      <div className="space-y-3">
        <KpiStrip label="Fit the nesting" tight>
          <Kpi label="Sheets a day" value={fit.sheets_per_day ?? "—"} />
          <Kpi label="Plan days" hint="The days this plan takes; Batch by model's days beside it"
            value={<>{fit.days_after ?? days.length}{fit.days_before !== fit.days_after && <span className="text-sm font-normal text-muted"> was {fit.days_before}</span>}</>} />
          <Kpi label="Cut ahead" value={aheadSum(fit.ahead_units)} hint={`Units cut on an earlier day than Batch by model had them${aheadText(fit.ahead_units) ? `: ${aheadText(fit.ahead_units)}` : ""}`} />
          <Kpi label="Moved later" value={fit.later_sets ?? 0} tone={fit.later_sets ? "text-warn-fg" : ""} hint="Sets the sheets a day moved later than Batch by model had them" />
        </KpiStrip>
        <NestWarnings warnings={warnings} />
        {!nested && <Alert tone="info">The expected sheets, their use and the programs show once the plan&apos;s rough nesting is made.</Alert>}
        <DataGrid dense cards rows={days} columns={dayCols} rowKey={(d) => d.day} exportName="fit_days" maxHeight="420px" filters={false} search={false}
          label="Days for the operator's nesting" emptyTitle="No days" />
        {later.length > 0 && (
          <div className="space-y-1">
            <FieldLabel>Moved later by the sheets a day</FieldLabel>
            <DataGrid dense cards rows={later} columns={laterCols} rowKey={(r, i) => `${r.model}|${r.so}|${r.mo}|${r.assy}|${r.was}|${r.now}|${i}`} exportName="fit_later" maxHeight="260px"
              filters={false} search={false} label="Sets moved later by the sheets a day" />
          </div>
        )}
      </div>
    </SectionCard>
  );
}
