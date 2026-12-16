"use client";

import { filterMatch } from "@/lib/domain/filterAddress";
import Link from "next/link";
import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCheck, ExternalLink, ListChecks, Scale, Wrench } from "lucide-react";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { traceHref } from "@/lib/domain/links";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { PRODUCT_LINES, lineParam } from "@/lib/domain/lines";
import { Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ColTh, EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { formatDate, formatDateTime, formatFigure } from "@/lib/domain/format";
import type { SheetCols } from "@/lib/domain/sheet";
import type { DataQuality, DqIssue, Health, Severity } from "@/lib/tracking/dataQuality";

// Data quality (brief phase 4): Overview (each source's health), Issues (what to correct, where), Reconciliation (the
// engine's own consistency checks). Shows only: lib/tracking/dataQuality.ts judges.

type View = "overview" | "issues" | "reconcile";
const HEALTH_TONE: Record<Health, "success" | "warning" | "danger" | "info" | "neutral"> = {
  Healthy: "success", "Requires review": "warning", Critical: "danger", Stale: "warning", Missing: "danger", "Not applicable": "neutral", "Unable to evaluate": "info",
};
const SEVERITY: Record<Severity, { tone: "danger" | "warning" | "info"; word: string }> = {
  critical: { tone: "danger", word: "Critical" }, review: { tone: "warning", word: "Review" }, info: { tone: "info", word: "Info" },
};
export const COLS: SheetCols<DqIssue> = {
  severity: (r) => r.severity, source: (r) => r.source, line: (r) => r.line || null, mo: (r) => r.mo || null,
  model: (r) => r.model || null, what: (r) => r.what, qty: (r) => r.qty, day: (r) => r.day,
};

export const SOURCE_COLS: SheetCols<DataQuality["sources"][number]> = {
  source: (s) => s.source, health: (s) => s.health, issues: (s) => s.issues, total: (s) => s.total, day: (s) => s.effectiveDay, update: (s) => s.lastUpdate, note: (s) => s.note,
};
export const CHECK_COLS: SheetCols<DataQuality["reconciliation"][number]> = { name: (c) => c.name, ok: (c) => (c.ok ? "Holds" : "Differs"), what: (c) => c.what };

export function DataQualityView({ dq }: { dq: DataQuality }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const view = (["overview", "issues", "reconcile"] as const).find((v) => v === params.get("view")) ?? "overview";
  const setView = (v: View) => { const p = new URLSearchParams(params); if (v === "overview") p.delete("view"); else p.set("view", v); router.push(`${path}${p.size ? `?${p}` : ""}`); };
  const [q, setQ] = useSavedFilter("quality.q");
  const [source, setSource] = useSavedFilter("quality.source");
  const [severity, setSeverity] = useSavedFilter("quality.severity");
  const [line, setLine] = useSavedFilter("quality.line");
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => dq.issues.filter((i) => filterMatch(source, i.source) && filterMatch(severity, i.severity) && (!line || i.line === line)
    && (!needle || [i.what, i.mo, i.model, i.stage, i.line].some((x) => x.toLowerCase().includes(needle)))), [dq.issues, source, severity, line, needle]);
  const sheet = useSheet(shown, COLS, "quality.issues");
  const sources = useSheet(dq.sources, SOURCE_COLS, "quality.sources");
  const checks = useSheet(dq.reconciliation, CHECK_COLS, "quality.checks");
  const limit = useRowLimit(sheet.rows);
  // the issues picked as on Log › Recorded (#952): a double click opens where to correct it, the menu its MO too
  const picks = useMemo(() => sheet.rows.map((i, n) => ({ ...i, key: i.id, id: n })), [sheet.rows]);
  const pickOf = useMemo(() => new Map(picks.map((p) => [p.key, p])), [picks]);
  const pick = useRowPick(picks, {
    onEdit: (i) => router.push(i.href),
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? one.what : `${rs.length} issues picked` }];
      if (one) entries.push({ key: "fix", label: one.fix, icon: Wrench, hint: "Or double-click the row", onSelect: () => router.push(one.href) });
      if (one?.mo) entries.push({ key: "mo", label: `Open ${one.mo} on Trace`, icon: ExternalLink, onSelect: () => router.push(traceHref({ mo: one.mo, line: lineParam(one.line) ?? undefined })) });
      return entries;
    },
  });
  const reset = () => { setQ(""); setSource(""); setSeverity(""); setLine(""); };
  const failed = dq.reconciliation.filter((c) => !c.ok).length;
  const crit = dq.issues.filter((i) => i.severity === "critical").length;
  const lines = [...new Set(dq.issues.map((i) => i.line).filter(Boolean))].sort();

  return (
    <>
      <FilterBar count={sheet.rows.length} total={dq.issues.length} showCount={view === "issues"}
        onReset={reset} hasActive={view === "issues" && !!(q || source || severity || line)} showReset={view === "issues"}
        head={<>
          {view === "issues" && <SearchBox value={q} onChange={setQ} placeholder="Search MO, model, department…" settle />}
        </>}
      >
        {view === "issues" && <>
          <FilterSelect multi label="Source" value={source} onChange={setSource} options={[...new Set(dq.issues.map((i) => i.source))].map((s) => ({ value: s, label: s }))} />
          <FilterSelect multi label="Severity" value={severity} onChange={setSeverity} options={(Object.keys(SEVERITY) as Severity[]).map((s) => ({ value: s, label: SEVERITY[s].word }))} />
          {lines.length > 1 && <LinePicker mode="filter" label="Line" value={lineParam(line) ?? ""} onChange={setLine} lines={PRODUCT_LINES.filter((l) => lines.includes(l))} />}
        </>}
      </FilterBar>
      <Segmented tabs label="Show" value={view} onChange={setView} options={[
        { value: "overview", label: "Overview: each source's health", icon: <ListChecks size={15} aria-hidden />, word: "Overview" },
        { value: "issues", label: "Issues: what to correct, where", icon: <CheckCheck size={15} aria-hidden />, word: "Issues", count: dq.issues.length },
        { value: "reconcile", label: "Reconciliation: the engine's consistency checks", icon: <Scale size={15} aria-hidden />, word: "Reconciliation", count: failed || undefined },
      ]} />

      <KpiStrip label={`Data quality · ${formatDateTime(dq.asOf)}`}>
        <Kpi label="Critical issues" value={formatFigure(crit)} hint="Records the figures cannot count, or a check that fails" tone={crit ? "text-bad-fg" : ""} />
        <Kpi label="To review" value={formatFigure(dq.issues.filter((i) => i.severity === "review").length)} hint="Kept and counted, but a person should look" />
        <Kpi label="Sources healthy" value={`${dq.sources.filter((s) => s.health === "Healthy").length} of ${dq.sources.filter((s) => s.health !== "Not applicable").length}`} hint="Sources with nothing to correct" />
        <Kpi label="Reconciliation" value={failed ? `${failed} failed` : "All hold"} hint="The engine's checks that the same figure is the same wherever it shows" tone={failed ? "text-bad-fg" : ""} />
      </KpiStrip>

      {view === "overview" && (
        <TableFrame card sheet={sources}>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="sr-only">Each source&apos;s health</caption>
            <thead><tr>
              <ColTh col="source" name="Source" /><ColTh col="health" name="Health" /><ColTh col="issues" name="Issues" /><ColTh col="total" name="Records" className="max-sm:hidden" />
              <ColTh col="day" name="Covers day" className="max-sm:hidden" /><ColTh col="update" name="Last update" className="max-sm:hidden" /><ColTh col="note" name="What it checks" />
            </tr></thead>
            <tbody>
              {sources.rows.map((s) => (
                <tr key={s.source}>
                  <td className="font-bold">{s.issues ? <Link className="link" href={s.href ?? `/log/quality?view=issues&source=${encodeURIComponent(s.source)}`}>{s.source}</Link> : s.source}</td>
                  <td><Badge tone={HEALTH_TONE[s.health]}>{s.health}</Badge></td>
                  <td className="tabnum">{formatFigure(s.issues)}</td>
                  <td className="tabnum max-sm:hidden">{s.total === null ? "—" : formatFigure(s.total)}</td>
                  <td className="tabnum max-sm:hidden whitespace-nowrap">{s.effectiveDay ? formatDate(s.effectiveDay) : "—"}</td>
                  <td className="tabnum max-sm:hidden whitespace-nowrap">{s.lastUpdate ? formatDateTime(s.lastUpdate) : "—"}</td>
                  <td className="log-wrap text-muted">{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}

      {view === "issues" && <>
        <TableFrame card sheet={sheet}>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="sr-only">The issues to correct</caption>
            <thead><tr>
              <th scope="col">Severity<SheetButton col="severity" name="Severity" /></th>
              <th scope="col">Source<SheetButton col="source" name="Source" /></th>
              <th scope="col" className="max-sm:hidden">Line<SheetButton col="line" name="Line" /></th>
              <th scope="col" className="max-sm:hidden">MO<SheetButton col="mo" name="MO" /></th>
              <th scope="col" className="max-sm:hidden">Model<SheetButton col="model" name="Model" /></th>
              <th scope="col">What<SheetButton col="what" name="What" /></th>
              <th scope="col" className="max-sm:hidden">Qty<SheetButton col="qty" name="Qty" /></th>
              <th scope="col" className="max-sm:hidden">Day<SheetButton col="day" name="Day" /></th>
              <th scope="col">Correct it</th>
            </tr></thead>
            <tbody>
              {limit.shown.length === 0 && <EmptyRow span={9}><TableEmpty title="Nothing to correct" filtered={!!(q || source || severity || line)} onClear={reset} /></EmptyRow>}
              {limit.shown.map((i) => (
                <tr key={i.id} {...pick.rowProps(pickOf.get(i.id)!)}>
                  <td><Badge tone={SEVERITY[i.severity].tone}>{SEVERITY[i.severity].word}</Badge></td>
                  <td>{i.source}</td>
                  <td className="max-sm:hidden">{i.line || "—"}</td>
                  <td className="log-code max-sm:hidden">{i.mo || "—"}</td>
                  <td className="log-code max-sm:hidden">{i.model || "—"}</td>
                  <td className="log-wrap">{i.what}</td>
                  <td className="tabnum max-sm:hidden">{i.qty === null ? "—" : `${formatFigure(i.qty)} ${i.unit}`}</td>
                  <td className="tabnum max-sm:hidden whitespace-nowrap">{i.day ? formatDate(i.day) : "—"}</td>
                  <td className="log-wrap"><Link className="link" href={i.href}>{i.fix}</Link></td>
                </tr>
              ))}
            </tbody>
            <PickFoot shown={limit.shown.length} picked={pick.picked.length}>{(which) => {
              const rs = which === "total" ? picks : pick.picked, crit = rs.filter((r) => r.severity === "critical").length;
              return <td colSpan={9}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} issue{rs.length === 1 ? "" : "s"}{crit ? ` · ${formatFigure(crit)} critical` : ""}</td>;
            }}</PickFoot>
          </table>
        </TableFrame>
        {pick.menu}
        <MoreRows limit={limit} noun="issues" />
      </>}

      {view === "reconcile" && (
        <TableFrame card sheet={checks}>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="sr-only">The engine&apos;s consistency checks</caption>
            <thead><tr><ColTh col="name" name="Check" /><ColTh col="ok" name="Result" /><ColTh col="what" name="What was compared" /></tr></thead>
            <tbody>
              {dq.reconciliation.length === 0 && <EmptyRow span={3}><TableEmpty title="No checks ran" hint="The engine runs them on the newest recorded day." /></EmptyRow>}
              {checks.rows.map((c) => (
                <tr key={c.name}>
                  <td className="font-bold log-wrap">{c.name}</td>
                  <td><Badge tone={c.ok ? "success" : "danger"}>{c.ok ? "Holds" : "Differs"}</Badge></td>
                  <td className="log-wrap text-muted">{c.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </>
  );
}
