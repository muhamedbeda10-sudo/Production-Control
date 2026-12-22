"use client";

import { filterMatch } from "@/lib/domain/filterAddress";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCheck, ChevronDown, ChevronRight, ExternalLink, Scale, Undo2, Wrench } from "lucide-react";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { traceHref } from "@/lib/domain/links";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { PRODUCT_LINES, lineParam } from "@/lib/domain/lines";
import { Segmented } from "@/components/primitives";
import { ColTh, EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { formatDate, formatFigure } from "@/lib/domain/format";
import type { SheetCols } from "@/lib/domain/sheet";
import { alikeGroups, type AcceptedIssue, type DataQuality, type DqIssue, type Severity } from "@/lib/tracking/dataQuality";
import { AcceptFindingsModal } from "@/components/AcceptFindingsModal";

// Data quality (brief phase 4): Issues (what to correct, where) and Reconciliation (the engine's own consistency checks),
// rows only (Beda 16-12, #977: the sources' overview and the figures above them left the Log). Shows only: lib/tracking/dataQuality.ts judges.

// Findings alike are one row with their count, the findings under it on a click; one that will not be fixed is accepted
// with its reason (the menu) and leaves the list until more of the same are found (#1254, Beda 22-12).

/** A row on screen: a lone finding, a group's head (its findings) or a finding under its open head. */
interface Line { id: number; head: boolean; under: boolean; key: string; issues: (DqIssue & Partial<AcceptedIssue>)[] }
type View = "issues" | "reconcile";
const SEVERITY: Record<Severity, { tone: "danger" | "warning" | "info"; word: string }> = {
  critical: { tone: "danger", word: "Critical" }, review: { tone: "warning", word: "Review" }, info: { tone: "info", word: "Info" },
};
export const COLS: SheetCols<DqIssue> = {
  severity: (r) => r.severity, source: (r) => r.source, line: (r) => r.line || null, mo: (r) => r.mo || null,
  model: (r) => r.model || null, what: (r) => r.what, qty: (r) => r.qty, day: (r) => r.day,
};

export const CHECK_COLS: SheetCols<DataQuality["reconciliation"][number]> = { name: (c) => c.name, ok: (c) => (c.ok ? "Holds" : "Differs"), what: (c) => c.what };

export function DataQualityView({ dq, canAccept = false }: { dq: DataQuality; canAccept?: boolean }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  // rows only (Beda 16-12, #977): the issues, and the engine's checks; no overview of the sources or figures above them
  const view = (["issues", "reconcile"] as const).find((v) => v === params.get("view")) ?? "issues";
  const setView = (v: View) => { const p = new URLSearchParams(params); if (v === "issues") p.delete("view"); else p.set("view", v); router.push(`${path}${p.size ? `?${p}` : ""}`); };
  const [q, setQ] = useSavedFilter("quality.q");
  const [source, setSource] = useSavedFilter("quality.source");
  const [severity, setSeverity] = useSavedFilter("quality.severity");
  const [line, setLine] = useSavedFilter("quality.line");
  const [show, setShow] = useSavedFilter("quality.show");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [accepting, setAccepting] = useState<{ issues: DqIssue[]; back: boolean } | null>(null);
  const all: (DqIssue & Partial<AcceptedIssue>)[] = show === "accepted" ? dq.accepted : dq.issues;
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => all.filter((i) => filterMatch(source, i.source) && filterMatch(severity, i.severity) && (!line || i.line === line)
    && (!needle || [i.what, i.mo, i.model, i.stage, i.line].some((x) => x.toLowerCase().includes(needle)))), [all, source, severity, line, needle]);
  const sheet = useSheet(shown, COLS, "quality.issues");
  const checks = useSheet(dq.reconciliation, CHECK_COLS, "quality.checks");
  const groups = useMemo(() => alikeGroups(sheet.rows), [sheet.rows]);
  const limit = useRowLimit(groups);
  const toggle = (key: string) => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  // a row's pick id is its finding's place in the whole list (a head's: its group's), so a fold or a sort never moves a pick
  const places = useMemo(() => ({ findings: new Map(all.map((i, n) => [i.id, n])), heads: new Map(alikeGroups(all).map((g, n) => [g.key, n])) }), [all]);
  // the rows on screen, picked as on Log › Recorded (#952): a double click opens where to correct it, the menu its MO too
  const shownLines = useMemo(() => limit.shown.flatMap(({ key, issues }): Omit<Line, "id">[] => (issues.length === 1
    ? [{ head: false, under: false, key, issues }]
    : [{ head: true, under: false, key, issues }, ...(open.has(key) ? issues.map((i) => ({ head: false, under: true, key, issues: [i] })) : [])]))
    .map((l): Line => ({ ...l, id: l.head ? -1 - places.heads.get(l.key)! : places.findings.get(l.issues[0].id)! })), [limit.shown, open, places]);
  const found = (ls: readonly Line[]) => [...new Set(ls.flatMap((l) => l.issues))];
  const pick = useRowPick(shownLines, {
    onEdit: (l) => { if (l.head) toggle(l.key); else router.push(l.issues[0].href); },
    menu: (ls) => {
      const issues = found(ls), one = issues.length === 1 ? issues[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? one.what : ls.length === 1 ? `${ls[0].issues[0].alike} · ${issues.length}` : `${issues.length} findings picked` }];
      if (one) entries.push({ key: "fix", label: one.fix, icon: Wrench, hint: "Or double-click the row", onSelect: () => router.push(one.href) });
      if (one?.mo) entries.push({ key: "mo", label: `Open ${one.mo} on Trace`, icon: ExternalLink, onSelect: () => router.push(traceHref({ mo: one.mo, line: lineParam(one.line) ?? undefined })) });
      if (canAccept && show === "accepted") entries.push({ sep: true }, { key: "back", label: "Put back on the list", icon: Undo2, onSelect: () => setAccepting({ issues, back: true }) });
      else if (canAccept && !issues.some((i) => i.severity === "critical")) entries.push({ sep: true }, { key: "accept", label: one ? "Accept it as it is" : `Accept these ${issues.length} as they are`, icon: CheckCheck, hint: "Old records that will not be fixed", onSelect: () => setAccepting({ issues, back: false }) });
      return entries;
    },
  });
  const pickShow = (v: string) => { pick.clear(); setShow(v); };
  const reset = () => { setQ(""); setSource(""); setSeverity(""); setLine(""); pickShow(""); };
  const failed = dq.reconciliation.filter((c) => !c.ok).length;
  const lines = [...new Set(all.map((i) => i.line).filter(Boolean))].sort();

  return (
    <>
      <FilterBar count={sheet.rows.length} total={all.length} showCount={view === "issues"}
        onReset={reset} hasActive={view === "issues" && !!(show || q || source || severity || line)} showReset={view === "issues"}
        head={<>
          {view === "issues" && <SearchBox value={q} onChange={setQ} placeholder="Search MO, model, department…" settle />}
        </>}
      >
        {view === "issues" && <>
          <FilterSelect label="Show" value={show} onChange={pickShow} allLabel="To correct" options={[{ value: "accepted", label: `Accepted (${dq.accepted.length})` }]} />
          <FilterSelect multi label="Source" value={source} onChange={setSource} options={[...new Set(all.map((i) => i.source))].map((s) => ({ value: s, label: s }))} />
          <FilterSelect multi label="Severity" value={severity} onChange={setSeverity} options={(Object.keys(SEVERITY) as Severity[]).map((s) => ({ value: s, label: SEVERITY[s].word }))} />
          {lines.length > 1 && <LinePicker mode="filter" label="Line" value={lineParam(line) ?? ""} onChange={setLine} lines={PRODUCT_LINES.filter((l) => lines.includes(l))} />}
        </>}
      </FilterBar>
      <Segmented tabs label="Show" value={view} onChange={setView} options={[
        { value: "issues", label: "Issues: what to correct, where", icon: <CheckCheck size={15} aria-hidden />, word: "Issues", count: dq.issues.length },
        { value: "reconcile", label: "Reconciliation: the engine's consistency checks", icon: <Scale size={15} aria-hidden />, word: "Reconciliation", count: failed || undefined },
      ]} />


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
              {limit.shown.length === 0 && <EmptyRow span={9}><TableEmpty title={show === "accepted" ? "Nothing accepted" : "Nothing to correct"} filtered={!!(show || q || source || severity || line)} onClear={reset} /></EmptyRow>}
              {shownLines.map((l) => {
                const i = l.issues[0], n = l.issues.length, unfolded = open.has(l.key), same = <T,>(get: (x: DqIssue) => T): T | null => (l.issues.every((x) => get(x) === get(i)) ? get(i) : null);
                const mos = new Set(l.issues.map((x) => x.mo).filter(Boolean)).size, qty = l.head ? null : i.qty, day = l.issues.reduce<string | null>((d, x) => (x.day && (!d || x.day > d) ? x.day : d), null);
                const Chevron = unfolded ? ChevronDown : ChevronRight, rp = pick.rowProps(l);
                return (
                  <tr key={l.head ? `g|${l.key}` : i.id} {...rp} className={[rp.className, l.under && "text-muted"].filter(Boolean).join(" ") || undefined}>
                    <td><Badge tone={SEVERITY[i.severity].tone}>{SEVERITY[i.severity].word}</Badge></td>
                    <td>{i.source}</td>
                    <td className="max-sm:hidden">{same((x) => x.line) || "—"}</td>
                    <td className="log-code max-sm:hidden">{l.head ? same((x) => x.mo) || (mos ? `${formatFigure(mos)} MOs` : "—") : i.mo || "—"}</td>
                    <td className="log-code max-sm:hidden">{same((x) => x.model) || "—"}</td>
                    <td className="log-wrap">{l.head
                      ? <button type="button" className="inline-flex items-center gap-1 text-start hover:underline" aria-expanded={unfolded} title={unfolded ? "Hide its findings" : "Show its findings"} onClick={(e) => { e.stopPropagation(); toggle(l.key); }}><Chevron size={14} aria-hidden className="shrink-0" />{i.alike}<b className="tabnum whitespace-nowrap">· {formatFigure(n)}</b></button>
                      : <>{l.under && <span aria-hidden>↳ </span>}{i.what}</>}{i.reason && <small className="block text-muted">Accepted{i.acceptedBy ? ` by ${i.acceptedBy}` : ""}: {i.reason}</small>}</td>
                    <td className="tabnum max-sm:hidden">{qty === null ? "—" : `${formatFigure(qty)} ${i.unit}`}</td>
                    <td className="tabnum max-sm:hidden whitespace-nowrap" title={l.head ? "The newest" : undefined}>{day ? formatDate(day) : "—"}</td>
                    <td className="log-wrap">{l.head && same((x) => x.href) === null ? <span className="text-muted">{i.fix}</span> : <Link className="link" href={i.href}>{i.fix}</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
            <PickFoot shown={shownLines.length} picked={pick.picked.length}>{(which) => {
              const rs = which === "total" ? sheet.rows : found(pick.picked), crit = rs.filter((r) => r.severity === "critical").length;
              return <td colSpan={9}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} issue{rs.length === 1 ? "" : "s"}{crit ? ` · ${formatFigure(crit)} critical` : ""}</td>;
            }}</PickFoot>
          </table>
        </TableFrame>
        {pick.menu}
        <MoreRows limit={limit} noun="kinds of finding" />
        {accepting && <AcceptFindingsModal {...accepting} onClose={() => setAccepting(null)} onSaved={() => { setAccepting(null); pick.clear(); router.refresh(); }} />}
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
