"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, DataTable, Empty, Field, Link, MultiSelect, PageBar, SearchInput, Section, SidePanel, Status, TextInput, useToast, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { acceptQuality, putBackQuality } from "@/app/records/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { orderWords } from "@/components/pages/OrderName";
import { ViewTabs } from "@/components/pages/ViewTabs";
import { useAddress } from "@/components/pages/useAddress";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, isProductLine, lineParam } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { alikeGroups, type AcceptedIssue, type DataQuality, type DqIssue, type Severity } from "@/lib/tracking/dataQuality";

type Issue = DqIssue & Partial<AcceptedIssue>;
/** Findings alike, one row on the screen (#1254). */
interface Kind { key: string; issues: Issue[] }
const NONE = "–", FEW = 8;
const SEVERITY: Record<Severity, { tone: "danger" | "warning" | "info"; word: string }> = { critical: { tone: "danger", word: "Critical" }, review: { tone: "warning", word: "Look at it" }, info: { tone: "info", word: "To know" } };
const many = (n: number) => `${formatFigure(n)} ${n === 1 ? "finding" : "findings"}`;
const same = (k: Kind, get: (i: Issue) => string) => (k.issues.every((i) => get(i) === get(k.issues[0])) ? get(k.issues[0]) : null);
const newest = (k: Kind) => k.issues.reduce<string | null>((d, i) => (i.day && (!d || i.day > d) ? i.day : d), null);
const lineWord = (l: string) => (isProductLine(l) ? LINE_NAME[l] : l);
const mosOf = (k: Kind) => same(k, (i) => i.mo) ?? `${formatFigure(new Set(k.issues.map((i) => i.mo).filter(Boolean)).size)} orders`;

/** Data checks: what needs correcting in the records of all days, a row a kind of finding with its findings under it, and
 *  the engine's own consistency checks. Shows only: lib/tracking/dataQuality.ts judges. */
export function ChecksView({ dq, canAccept, d }: { dq: DataQuality; canAccept: boolean; d: PageDay }) {
  const router = useRouter(), { printing } = usePrinting();
  const [view, setView] = useAddress("view"), [q, setQ] = useAddress("q"), [source, setSource] = useAddress("source"), [severity, setSeverity] = useAddress("severity"), [line, setLine] = useAddress("line");
  const [deciding, setDeciding] = useState<Issue[] | null>(null);
  const accepted = view === "accepted", holds = view === "reconcile", all: Issue[] = accepted ? dq.accepted : dq.issues, needle = q.trim().toLowerCase();
  const kinds = useMemo(() => {
    const has = (words: string, v: string) => !words || words.split(",").includes(v);
    return alikeGroups(all.filter((i) => has(source, i.source) && has(severity, i.severity) && has(line, i.line) && (!needle || [i.what, i.mo, i.model, i.stage, i.line].some((x) => x.toLowerCase().includes(needle)))));
  }, [all, source, severity, line, needle]);
  const failed = dq.reconciliation.filter((c) => !c.ok).length, found = kinds.flatMap((k) => k.issues);
  const pick = (get: (i: Issue) => string, word: (v: string) => string = (v) => v) => { const n = new Map<string, number>(); for (const i of all) if (get(i)) n.set(get(i), (n.get(get(i)) ?? 0) + 1); return [...n].sort().map(([value, count]) => ({ value, label: word(value), count })); };
  const order = (i: Issue) => (i.mo ? <Link href={dayHref(traceHref({ mo: i.mo, line: lineParam(i.line) ?? undefined }), d)}>{i.mo}</Link> : NONE);
  const go = (i: Issue) => <Link href={i.href}>{i.fix}</Link>;
  const why = (i: Issue) => i.reason && <span className="hd-muted">Accepted{i.acceptedBy ? ` by ${i.acceptedBy}` : ""}: {i.reason}</span>;
  const decide = (issues: Issue[]) => (accepted || !issues.some((i) => i.severity === "critical")
    ? <Button variant="main" onClick={() => setDeciding(issues)}>{accepted ? `Put ${many(issues.length)} back` : `Accept ${many(issues.length)} as they are`}</Button>
    : <span>A critical finding is corrected, never accepted.</span>);
  const columns: Column<Kind>[] = [
    { id: "severity", header: "How bad", value: (k) => SEVERITY[k.issues[0].severity].word, width: 120, pinned: true, cell: (k) => { const s = SEVERITY[k.issues[0].severity]; return <Status tone={s.tone}>{s.word}</Status>; } },
    { id: "what", header: "What", value: (k) => (k.issues.length > 1 ? k.issues[0].alike : k.issues[0].what), width: 295, cell: (k) => <span className="new-two">{k.issues.length > 1 ? <b>{k.issues[0].alike}</b> : k.issues[0].what}{k.issues.length === 1 && why(k.issues[0])}</span> },
    { id: "count", header: "Findings", value: (k) => k.issues.length, kind: "number", width: 95, total: "sum" },
    { id: "source", header: "Where from", value: (k) => k.issues[0].source, width: 105 },
    { id: "line", header: "Line", value: (k) => lineWord(same(k, (i) => i.line) ?? "") || null, width: 105 },
    { id: "mo", header: "BoM", value: (k) => orderWords(same(k, (i) => i.model) ?? "", mosOf(k)), width: 165, cell: (k) => <span className="new-two">{same(k, (i) => i.model) && <b className="order-bom">{same(k, (i) => i.model)}</b>}{same(k, (i) => i.mo) === null ? mosOf(k) : order(k.issues[0])}</span> },
    { id: "day", header: "Newest", value: newest, kind: "date", width: 95, cell: (k) => { const day = newest(k); return day ? formatDayShort(day) : NONE; } },
    { id: "fix", header: "Correct it", value: (k) => k.issues[0].fix, width: 175, cell: (k) => (same(k, (i) => i.href) === null ? <span className="hd-muted">{k.issues[0].fix}</span> : go(k.issues[0])) },
  ];
  const rowsOf = (k: Kind) => (
    <DataTable label={k.issues[0].alike} zoom={false} {...(k.issues.length > 50 ? { pageSize: 50 } : {})} rows={k.issues} rowKey={(i) => i.id} noun={{ one: "finding", other: "findings" }}
      {...(canAccept ? { bulk: (rs: Issue[]) => decide(rs) } : {})} columns={[
        { id: "what", header: "What", value: (i) => i.what, width: 420, cell: (i) => <span className="new-two">{i.what}{why(i)}</span> },
        { id: "model", header: "BoM", value: (i) => i.model || null, width: 160, cell: (i) => (i.model ? <b className="order-bom">{i.model}</b> : NONE) },
        { id: "mo", header: "Order", value: (i) => i.mo || null, width: 165, cell: order },
        { id: "qty", header: "Quantity", value: (i) => i.qty, kind: "number", width: 110, cell: (i) => (i.qty === null ? NONE : `${formatFigure(i.qty)} ${i.unit}`) },
        { id: "day", header: "Day", value: (i) => i.day, kind: "date", width: 105, cell: (i) => (i.day ? formatDayShort(i.day) : NONE) },
        { id: "fix", header: "Correct it", value: (i) => i.fix, width: 220, cell: go },
      ]} />);
  const clear = () => { setQ(""); setSource(""); setSeverity(""); setLine(""); }, on = [needle, source, severity, line].filter(Boolean).length;
  const lists = (v: string) => (v ? v.split(",") : []);
  const list = <DataTable key={view} fill={!printing} full phone="cards" name="report-checks" label={accepted ? "Findings accepted as they are" : "What needs correcting"} noun={{ one: "kind", other: "kinds" }} columns={columns} rows={kinds} rowKey={(k) => k.key} expand={rowsOf}
    {...(canAccept ? { bulk: (ks: Kind[]) => decide(ks.flatMap((k) => k.issues)) } : {})} rowTone={(k) => (k.issues[0].severity === "critical" ? "danger" : undefined)}
    onExport={() => void downloadXlsx(found.map((i) => ({ "How bad": SEVERITY[i.severity].word, "Where from": i.source, Line: lineWord(i.line), Order: i.mo, BoM: i.model, What: i.what, Quantity: i.qty ?? "", Unit: i.unit, Day: i.day ? formatDate(i.day) : "", "Correct it": i.fix, Accepted: i.reason ?? "" })), "Data checks", "Checks")}
    note={`${many(found.length)}, of all days.`}
    empty={on ? <Empty title="No finding matches" action={<Button onClick={clear}>Clear the filters</Button>} /> : <Empty title={accepted ? "Nothing accepted" : "Nothing to correct"} />} />;
  return (
    <DataPage title="Data checks"
      strip={<div className="new-bar"><PageBar label="Data checks: views and filters" on={on}
        views={<><b className="new-name">Data checks</b><ViewTabs label="Views of the data checks" value={holds ? "reconcile" : accepted ? "accepted" : "issues"} onChange={(v) => setView(v === "issues" ? "" : v)} tabs={[{ value: "issues", label: "To correct", count: dq.issues.length }, { value: "accepted", label: "Accepted", count: dq.accepted.length }, { value: "reconcile", label: "Do the totals agree", ...(failed ? { count: failed } : {}) }]} /></>}
        filters={holds ? undefined : <div className="new-picks">
          <SearchInput label="Search in the findings" placeholder="Filter these rows" value={q} onChange={setQ} />
          <MultiSelect label="Where from" options={pick((i) => i.source)} value={lists(source)} onChange={(v) => setSource(v.join(","))} />
          <MultiSelect label="How bad" options={pick((i) => i.severity, (v) => SEVERITY[v as Severity].word)} value={lists(severity)} onChange={(v) => setSeverity(v.join(","))} />
          <MultiSelect label="Line" options={pick((i) => i.line, lineWord)} value={lists(line)} onChange={(v) => setLine(v.join(","))} />
        </div>}
        actions={<Link href={dayHref("/reports", d)}>Back to the report</Link>} /></div>}
      table={<div className="new-list">{holds ? (
        <DataTable label="Do the totals agree" name="report-reconcile" fill={!printing} full phone="cards" noun={{ one: "check", other: "checks" }} rows={dq.reconciliation} rowKey={(c) => c.name} columns={[
          { id: "ok", header: "Result", value: (c) => (c.ok ? "Holds" : "Differs"), width: 110, pinned: true, cell: (c) => <Status tone={c.ok ? "success" : "danger"}>{c.ok ? "Holds" : "Differs"}</Status> },
          { id: "name", header: "Check", value: (c) => c.name, width: 340 },
          { id: "what", header: "What was compared", value: (c) => c.what, width: 560, cell: (c) => <span className="new-two">{c.what}</span> },
        ]} empty={<Empty title="No checks ran">They run on the newest recorded day.</Empty>} />) : list}</div>}
      panel={deciding ? <Decide key={deciding[0].id} issues={deciding} back={accepted} onClose={() => setDeciding(null)} done={() => { setDeciding(null); router.refresh(); }} /> : undefined}
    />
  );
}

/** Findings accepted as they are, with one short reason, or put back on the list (#1254). */
function Decide({ issues, back, onClose, done }: { issues: readonly Issue[]; back: boolean; onClose: () => void; done: () => void }) {
  const [reason, setReason] = useState(""), [error, setError] = useState(""), [saving, start] = useTransition(), toast = useToast();
  const leave = useLinksAsk(!!reason.trim() && !saving && "The reason typed here"), marks = [...new Set(issues.map((i) => i.mark))], n = many(issues.length);
  const save = () => {
    if (!back && !reason.trim()) { setError("Say why in a few words."); return; }
    start(async () => {
      setError("");
      const r = await (back ? putBackQuality({ marks }) : acceptQuality({ marks, reason })).catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh the page and look before saving again." }));
      if (!r.ok) { setError(r.error); return; }
      toast(back ? `${n} back on the list` : `${n} accepted`);
      done();
    });
  };
  return (
    <SidePanel panelKey="decide" title={back ? `Put ${n} back` : `Accept ${n}`} sub={issues[0].alike} onClose={onClose}>
      {leave}
      <form className="new-reason" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p className="hd-muted">{back ? "They return to the list, to be corrected." : "They leave the list. The records stay as they are, and more of the same found later bring them back."}</p>
        {back ? error && <Status tone="danger">{error}</Status> : <Field label="Why they stay" error={error || undefined} hint="Kept in the change history with your name"><TextInput dir="auto" maxLength={300} value={reason} disabled={saving} onChange={(e) => { setReason(e.target.value); setError(""); }} /></Field>}
        <div><Button type="submit" variant="main" busy={saving}>{back ? "Put them back" : "Accept them"}</Button></div>
      </form>
      <Section title="Which" level={3}><ul className="new-few">{issues.slice(0, FEW).map((i) => <li key={i.id}>{i.what}</li>)}{issues.length > FEW && <li>and {formatFigure(issues.length - FEW)} more</li>}</ul></Section>
    </SidePanel>
  );
}
