"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Download, RefreshCw, ZoomIn, ZoomOut } from "lucide-react";
import { PageHead } from "@/components/ui";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Button, Field, FormError, IconButton, Input, Kpi, KpiStrip, Note, Segmented, Tabs } from "@/components/primitives";
import { SearchBox } from "@/components/FilterControls";
import { ErrorState, TableEmpty, TableFrame, TableSkeleton } from "@/components/DataTable";
import { prepareReportAction } from "@/app/dashboard/reports/actions";
import { RANGE_LABEL, REPORT_KINDS, REPORT_RANGES, REPORT_TITLE, type CopyView, type ReadinessItem, type ReadinessStatus, type ReportKind, type ReportRange } from "@/lib/domain/reportCopy";
import { formatDate, formatDateTime, formatFigure } from "@/lib/domain/format";
import type { PreviewGrid } from "@/lib/tracking/xlsxPreview";

// The report's preview (#784, ADR 0102): this account's copy of the report's file, its review (Ready / Needs review /
// Blocked, each finding with the screen that corrects it), the file's sheets drawn from the copy's own bytes, then
// Export of those same bytes. Nothing here computes a figure: the server made the file and read its sheets.

const STATUS_TONE: Record<ReadinessStatus, BadgeTone> = { Ready: "success", "Needs review": "warning", Blocked: "danger" };
const ZOOMS = [0.6, 0.75, 0.9, 1, 1.15, 1.3] as const;
const PAGE = 500;

export function ReportPreview({ kind, day, shift, range, back }: { kind: ReportKind; day: string; shift: string; range: ReportRange; back: string }) {
  const [view, setView] = useState<CopyView | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [round, setRound] = useState(0); // Refresh preview: ask for the copy again (a new one when the data moved)

  useEffect(() => {
    let live = true;
    start(async () => {
      setError("");
      const r = await prepareReportAction({ kind, day, shift, range }).catch(() => ({ ok: false as const, error: "The report could not be prepared: check your connection and try again." }));
      if (!live) return;
      if (r.ok) setView(r.data); else { setView(null); setError(r.error); }
    });
    return () => { live = false; };
  }, [kind, day, shift, range, round]);

  const addr = (k: ReportKind, rg: ReportRange = range) => `/dashboard/reports?${new URLSearchParams({ kind: k, day, shift, range: rg, back })}`;
  const refresh = () => setRound((n) => n + 1);
  const shown = view && view.kind === kind && (kind !== "daily" || view.range === range) ? view : null;

  return (
    <div className="space-y-4">
      <PageHead title="Reports" sub="Preview the report, review its data, then export the Excel file" actions={
        <Link href={back} className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden /> Dashboard</Link>
      }>
        <Segmented label="Report" value={kind} options={REPORT_KINDS.map((k) => ({ value: k, label: REPORT_TITLE[k], href: addr(k) }))} scroll={false} />
        {kind === "daily" && <Segmented label="In the file" value={range} options={REPORT_RANGES.map((rg) => ({ value: rg, label: RANGE_LABEL[rg], href: addr(kind, rg) }))} scroll={false} />}
      </PageHead>
      {pending && !shown && <Preparing kind={kind} range={range} />}
      {error && <ErrorState title="The report could not be prepared" detail={error} onRetry={refresh} />}
      {shown && <CopyPanel v={shown} refreshing={pending} onRefresh={refresh} back={back} />}
    </div>
  );
}

function Preparing({ kind, range }: { kind: ReportKind; range: ReportRange }) {
  return (
    <div className="space-y-2" role="status">
      <p className="text-sm text-muted">Preparing the {REPORT_TITLE[kind]}: making its file and reviewing its data{kind === "daily" && range === "month" ? " (the month's file can take a minute)" : ""}…</p>
      <TableSkeleton rows={6} cols={6} />
    </div>
  );
}

function CopyPanel({ v, refreshing, onRefresh, back }: { v: CopyView; refreshing: boolean; onRefresh: () => void; back: string }) {
  const visible = v.sheets.filter((s) => !s.hidden);
  const [sheet, setSheet] = useState(visible[0]?.name ?? "");
  if (v.id && !v.sheets.some((s) => s.name === sheet) && visible[0]) setSheet(visible[0].name);
  return (
    <>
      <KpiStrip tight label="What the report covers">
        <Kpi label="Report" value={v.title} sub={v.fileName ?? "No file made"} />
        <Kpi label="Day (factory time)" value={v.day ? formatDate(v.day) : "—"} sub={v.covers.shifts} />
        <Kpi label="Lines" value={v.covers.lines} sub="every line on every sheet" />
        <Kpi label="Last paper" value={v.lastPaperDay ? formatDate(v.lastPaperDay) : "—"} sub="newest day with recorded papers" />
        <Kpi label="Last MTR" value={v.mtr.day ? formatDate(v.mtr.day) : "—"} sub={v.mtr.readAt ? `read ${formatDateTime(v.mtr.readAt)}` : "no sync read"} />
        <Kpi label="Copy made" value={v.id ? formatDateTime(v.madeAt) : "—"} sub={v.id ? `kept until ${formatDateTime(v.expiresAt)}` : "nothing to export"} />
      </KpiStrip>
      <Review v={v} refreshing={refreshing} onRefresh={onRefresh} />
      {v.id && <>
        <ExportBar key={v.id} v={v} onRefresh={onRefresh} back={back} />
        <FileSheets v={v} onPick={setSheet} />
        <SheetView key={`${v.id}|${sheet}`} copy={v.id} sheets={visible.map((s) => s.name)} sheet={sheet} onPick={setSheet} daily={v.kind === "daily"} />
      </>}
    </>
  );
}

/** The review: the verdict, then each finding with how many, why, and the screen that corrects it. */
function Review({ v, refreshing, onRefresh }: { v: CopyView; refreshing: boolean; onRefresh: () => void }) {
  const r = v.readiness;
  return (
    <section className="space-y-2" aria-labelledby="rep-review">
      <h2 id="rep-review" className="flex flex-wrap items-center gap-2 text-sm font-bold">
        Review <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
        <span className="text-xs font-normal text-muted">
          {r.status === "Ready" ? "Nothing to correct before export" : r.status === "Blocked" ? "The file cannot be exported until these are corrected" : `${r.items.length} finding${r.items.length === 1 ? "" : "s"} to check: the export is allowed and keeps them on record`}
        </span>
        <Button variant="ghost" size="sm" className="ms-auto" icon={RefreshCw} busy={refreshing} busyLabel="Refreshing…" onClick={onRefresh}
          title="Make the copy again from the data in force (after a correction)">Refresh preview</Button>
      </h2>
      {r.items.length > 0 && (
        <TableFrame card enlarge={false}>
          <table className="erp-table grid-lines w-full border-collapse">
            <caption className="sr-only">What the review found before export</caption>
            <thead><tr><th scope="col">Level</th><th scope="col">Source</th><th scope="col">Count</th><th scope="col">Why</th><th scope="col">Rows</th></tr></thead>
            <tbody>
              {r.items.map((i, k) => <ReviewRow key={k} i={i} />)}
            </tbody>
          </table>
        </TableFrame>
      )}
      <p className="text-xs text-muted">Correct a finding on its own screen (with its own rights), then come back and press Refresh preview. Figures are never typed into the report.</p>
    </section>
  );
}

function ReviewRow({ i }: { i: ReadinessItem }) {
  return (
    <tr>
      <td><Badge tone={i.level === "blocked" ? "danger" : "warning"}>{i.level === "blocked" ? "Blocked" : "Needs review"}</Badge></td>
      <td className="text-xs whitespace-nowrap">{i.source}</td>
      <td className="tabnum">{formatFigure(i.count)}</td>
      <td className="text-xs text-start" dir="auto">{i.what}</td>
      <td className="text-xs whitespace-nowrap">{i.href ? <Link prefetch={false} className="text-brand-ink hover:underline" href={i.href}>Open the rows</Link> : <span className="text-muted">—</span>}</td>
    </tr>
  );
}

/** Export: the copy's own file, with the review note kept beside the export record. */
function ExportBar({ v, onRefresh, back }: { v: CopyView; onRefresh: () => void; back: string }) {
  const [note, setNote] = useState(v.note);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const blocked = v.readiness.status === "Blocked", warnings = v.readiness.items.length;

  async function exportFile() {
    setBusy(true); setMsg(null); setChanged(false);
    try {
      const r = await fetch(`/api/reports/${encodeURIComponent(v.id!)}/file`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note }) });
      if (!r.ok) {
        const body = await r.json().catch(() => ({})) as { error?: string; changed?: boolean };
        setChanged(!!body.changed || r.status === 410);
        throw new Error(body.error || `The file could not be exported (${r.status}): try again.`);
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url; a.download = v.fileName ?? "report.xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMsg({ ok: true, text: `Exported ${v.fileName}: the export is kept in Change history with the review and your note.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "The file could not be exported." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-wrap items-end gap-3 rounded-card border bg-surface p-3" aria-label="Export">
      <Field label="Review note" layout="stack" className="min-w-0 flex-1" hint="Kept with the export record: not written into the file, not a production record">
        <Input value={note} maxLength={500} dir="auto" onChange={(e) => setNote(e.target.value)} placeholder="Optional: what you checked, what is still open" />
      </Field>
      <Button variant="primary" icon={Download} busy={busy} busyLabel="Exporting…" disabled={blocked} onClick={exportFile}
        title={blocked ? "Blocked: correct what the review names, then refresh the preview" : "Download this copy's Excel file, exactly as previewed"}>
        {blocked ? "Export blocked" : warnings ? `Export with ${warnings} finding${warnings === 1 ? "" : "s"}` : "Export Excel"}
      </Button>
      {changed && <Button variant="secondary" icon={RefreshCw} onClick={onRefresh}>Refresh preview</Button>}
      <Link href={back} className="btn btn-ghost">Back to the Dashboard</Link>
      <div className="basis-full empty:hidden">
        {msg && (msg.ok ? <Note msg={msg} /> : <FormError error={msg.text} />)}
      </div>
    </section>
  );
}

/** What goes into the file: every sheet, its rows, and the hidden ones the file keeps for its pickers. */
function FileSheets({ v, onPick }: { v: CopyView; onPick: (s: string) => void }) {
  const kb = v.size ? `${formatFigure(Math.round(v.size / 1024))} KB` : "";
  return (
    <section className="space-y-2" aria-labelledby="rep-sheets">
      <h2 id="rep-sheets" className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
        In the file<span className="text-xs font-normal text-muted">{v.sheets.length} sheets{kb && ` · ${kb}`} · every sheet goes into the file as listed</span>
      </h2>
      {v.kind === "daily" && <p className="text-xs text-muted">{v.range === "day"
        ? `The file holds ${formatDate(v.day)} only, with its day, night and whole-day figures (the shift picker works in Excel; the Dashboard has no month pick). The KPIs sheet keeps the week and month to that day. The preview shows the sheets as they open.`
        : `The file holds every recorded day and shift of the month (other days and shifts than the one on screen): its day, shift and month pickers work in Excel. It opens on ${formatDate(v.day)}; the preview shows the sheets as they open.`}</p>}
      <TableFrame card enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse">
          <caption className="sr-only">The file&apos;s sheets</caption>
          <thead><tr><th scope="col">Sheet</th><th scope="col">Rows</th><th scope="col">Columns</th><th scope="col">In the file</th></tr></thead>
          <tbody>
            {v.sheets.map((s) => (
              <tr key={s.name}>
                <td>{s.hidden ? s.name : <button type="button" className="text-brand-ink hover:underline" onClick={() => onPick(s.name)}>{s.name}</button>}</td>
                <td className="tabnum">{formatFigure(s.rows)}</td>
                <td className="tabnum">{formatFigure(s.cols)}</td>
                <td className="text-xs">{s.hidden ? "Hidden: the data the file's pickers read" : "Shown"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}

type Pages = { grid: PreviewGrid | null; error: string; loading: boolean };

/** A page of a sheet of the copy, as the server reads it off the file; or why not. */
async function sheetPage(copy: string, sheet: string, from: number): Promise<{ grid: PreviewGrid | null; error: string }> {
  try {
    const r = await fetch(`/api/reports/${encodeURIComponent(copy)}/sheet?${new URLSearchParams({ name: sheet, from: String(from) })}`);
    const body = await r.json() as PreviewGrid & { error?: string };
    return r.ok ? { grid: body, error: "" } : { grid: null, error: body.error || `The sheet could not be read (${r.status}).` };
  } catch {
    return { grid: null, error: "The sheet could not be read: check your connection and retry." };
  }
}

/** One sheet of the copy at a time, fetched when opened (a page of rows, more on demand): find, zoom, heads in view. */
function SheetView({ copy, sheets, sheet, onPick, daily }: { copy: string; sheets: string[]; sheet: string; onPick: (s: string) => void; daily: boolean }) {
  const [state, setState] = useState<Pages>({ grid: null, error: "", loading: true });
  const [find, setFind] = useState("");
  const [zoom, setZoom] = useState(3);

  // a sheet opened is a new view (keyed by copy and sheet): its first page, fetched once
  useEffect(() => {
    let live = true;
    void sheetPage(copy, sheet, 0).then((r) => { if (live) setState({ grid: r.grid, error: r.error, loading: false }); });
    return () => { live = false; };
  }, [copy, sheet]);

  const g = state.grid;
  /** The next page of rows (or the same page again after a failure). */
  const more = (from: number) => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    void sheetPage(copy, sheet, from).then((r) => setState({ grid: r.grid && g ? { ...r.grid, cells: [...g.cells, ...r.grid.cells], from: g.from } : r.grid ?? g, error: r.error, loading: false }));
  };
  const q = find.trim().toLowerCase();
  const body = useMemo(() => {
    if (!g) return [];
    const rows = g.cells.slice(g.frozenRows).map((r, i) => ({ r, i }));
    return q ? rows.filter(({ r }) => r.some((c) => c?.v.toLowerCase().includes(q))) : rows;
  }, [g, q]);
  const left = g ? g.total - g.cells.length : 0;

  return (
    <section className="space-y-2" aria-labelledby="rep-preview">
      <h2 id="rep-preview" className="text-sm font-bold">Preview<span className="ms-2 text-xs font-normal text-muted">drawn from the file itself{daily ? " · the day the file opens on" : ""}</span></h2>
      <Tabs label="Sheets" items={sheets.map((s) => ({ id: s, label: s }))} value={sheet} onChange={onPick} end={<>
        <IconButton icon={ZoomOut} label="Zoom out" disabled={zoom === 0} onClick={() => setZoom((z) => Math.max(0, z - 1))} />
        <span className="text-xs tabnum text-muted w-10 text-center" aria-live="polite">{Math.round(ZOOMS[zoom] * 100)}%</span>
        <IconButton icon={ZoomIn} label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} />
      </>} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={find} onChange={setFind} placeholder="Find in this sheet…" />
        <span className="text-xs text-muted">{q ? `${formatFigure(body.length)} row${body.length === 1 ? "" : "s"} match · ` : ""}Find only looks through the preview: it does not change the file.</span>
      </div>
      {state.error && <ErrorState title="This sheet could not be read" detail={state.error} onRetry={() => more(g ? g.from + g.cells.length : 0)} />}
      {!g && state.loading && <TableSkeleton rows={8} cols={8} />}
      {g && (
        <TableFrame card className="max-h-[75vh]">
          <table className="erp-table grid-lines border-collapse" style={{ fontSize: `${ZOOMS[zoom]}em` }}>
            <caption className="sr-only">{sheet}: the sheet as the file holds it</caption>
            <colgroup>{g.widths.map((w, j) => <col key={j} style={w ? { minWidth: `${Math.round(w * 0.6)}em` } : undefined} />)}</colgroup>
            {g.frozenRows > 0 && <thead className="sticky top-0 z-10">
              {g.cells.slice(0, g.frozenRows).map((r, i) => <Row key={i} r={r} head />)}
            </thead>}
            <tbody>
              {body.map(({ r, i }) => <Row key={i} r={r} flat={!!q} />)}
            </tbody>
          </table>
          {q && body.length === 0 && <TableEmpty title={`No row of this sheet holds "${find.trim()}"`} filtered onClear={() => setFind("")} />}
        </TableFrame>
      )}
      {g && left > 0 && (
        <div className="more-rows">
          <span className="text-muted tabnum">{formatFigure(g.cells.length)} of {formatFigure(g.total)} rows shown</span>
          <Button size="sm" busy={state.loading} onClick={() => more(g.from + g.cells.length)}>Show {formatFigure(Math.min(left, PAGE))} more</Button>
        </div>
      )}
    </section>
  );
}

/** One row of the sheet. `flat` (a find is on, rows are left out): no cell spans rows, a cell a merge from above covers is drawn. */
function Row({ r, head = false, flat = false }: { r: PreviewGrid["cells"][number]; head?: boolean; flat?: boolean }) {
  const Cell = head ? "th" : "td";
  return (
    <tr>
      {r.map((c, j) => c && (flat || !c.up) && (
        <Cell key={j} colSpan={c.cs} rowSpan={flat ? undefined : c.rs} dir="auto" scope={head ? "col" : undefined} className={c.num ? "tabnum whitespace-nowrap" : "whitespace-pre-line"}>{c.v}</Cell>
      ))}
    </tr>
  );
}
