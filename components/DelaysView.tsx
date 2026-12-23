"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, ChevronDown, ChevronRight, ExternalLink, History } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { HistoryPanel } from "@/components/HistoryPanel";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Button } from "@/components/primitives";
import { DelayNotePanel } from "@/components/report/DelayNoteModal";
import type { SheetCols } from "@/lib/domain/sheet";
import { filterMatch } from "@/lib/domain/filterAddress";
import { formatDate, formatFigure } from "@/lib/domain/format";
import { LINE_LABEL, PRODUCT_LINES } from "@/lib/domain/lines";
import { DELAY_REASONS } from "@/lib/domain/delayNotes";
import { traceHref } from "@/lib/domain/links";
import { DELAY_STATES, noteRowOf, type DelayRow, type DelayState } from "@/lib/tracking/delays";

// The delays as a record (#1006, Beda 16-12): a row per MO with its latest note, its earlier notes under it on a click
// (#1254, Beda 22-12; on Trace every note is a row), with the
// MO as it stands now (Open, Recovered, Closed), its due day, the day it finished and how late it ran. A right click
// types a new note for an MO still delayed (the report's Delayed MOs write, one source) or opens the note's history.
// Shows only: lib/tracking/delays.ts makes the rows.

export const COLS: SheetCols<DelayRow> = {
  noted: { get: (r) => r.noted ?? "", text: (v) => (v ? formatDate(String(v)) : "No note yet") },
  line: (r) => (r.line ? LINE_LABEL[r.line] : ""),
  mo: (r) => r.mo,
  fg: (r) => r.fg || r.product,
  reason: (r) => r.reason,
  expected: { get: (r) => r.expected ?? "", text: (v) => (v ? formatDate(String(v)) : "") },
  revision: (r) => r.revision,
  state: (r) => r.state,
  due: { get: (r) => r.due ?? "", text: (v) => (v ? formatDate(String(v)) : "") },
  finished: { get: (r) => r.finished ?? "", text: (v) => (v ? formatDate(String(v)) : "") },
  lateDue: (r) => r.lateDue,
  lateExpected: (r) => r.lateExpected,
};

const STATE_TONE: Record<DelayState, BadgeTone> = { Open: "danger", Recovered: "warning", Closed: "success", "Not on the plans": "neutral" };
const days = (n: number | null) => (n === null ? "–" : n > 0 ? <b className="fl-late">{formatFigure(n)} day{n === 1 ? "" : "s"}</b> : n === 0 ? "On the day" : `${formatFigure(-n)} early`);

/** The columns that say something: one that is empty on every row, or the same on every row, gives its room to the reason
 *  (#1270). What is the same everywhere is said once over the table. */
const OPTIONAL = { noted: "Noted", line: "Line", expected: "Expected", revision: "Note", state: "State", finished: "Finished", lateExpected: "Late vs expected" } as const;
type Optional = keyof typeof OPTIONAL;
const shownText = (r: DelayRow, k: Optional): string => {
  if (k === "line") return r.line ? LINE_LABEL[r.line] : "";
  if (k === "revision") return r.revision ? String(r.revision) : "";
  if (k === "expected") return r.expected ?? r.expectedNow ?? "";
  return String(r[k] ?? "");
};

/** The delay rows: the Log's page (filters, search) or an MO's history on Trace (`compact`: its rows only). */
export function DelaysView({ rows, day, canNote, compact = false }: { rows: DelayRow[]; day: string | null; canNote: boolean; compact?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useSavedFilter("delays.q");
  const [state, setState] = useSavedFilter("delays.state", compact ? "" : "Open");
  const [line, setLine] = useSavedFilter("delays.line");
  const [reason, setReason] = useSavedFilter("delays.reason");
  const [noting, setNoting] = useState<DelayRow | null>(null);
  const [history, setHistory] = useState<DelayRow | null>(null);
  const needle = q.trim().toLowerCase();
  // an MO's row is its latest note, picked by the filters; the search looks in its earlier notes too
  const shown = useMemo(() => {
    if (compact) return rows;
    const hit = needle ? new Set(rows.filter((r) => [r.mo, r.soi, r.so, r.fg, r.product, r.reason, r.action].some((x) => x.toLowerCase().includes(needle))).map((r) => r.moKey)) : null;
    // the latest first; a click on a head sorts another way
    return [...rows].sort((a, b) => (b.lateDue ?? -Infinity) - (a.lateDue ?? -Infinity)).filter((r) => r.latest && filterMatch(state, r.state) && filterMatch(line, r.line ?? "") && filterMatch(reason, r.reason) && (!hit || hit.has(r.moKey)));
  }, [rows, compact, state, line, reason, needle]);
  const earlier = useMemo(() => {
    const by = new Map<string, DelayRow[]>();
    if (!compact) for (const r of rows) if (!r.latest) by.set(r.moKey, [...(by.get(r.moKey) ?? []), r]);
    for (const l of by.values()) l.sort((a, b) => b.revision - a.revision);
    return by;
  }, [rows, compact]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const sheet = useSheet(shown, COLS, "delays");
  const limit = useRowLimit(sheet.rows);
  const seen = useMemo(() => {
    const all = new Set(Object.keys(OPTIONAL) as Optional[]), said: string[] = [];
    if (compact || shown.length < 2) return { cols: all, said };
    for (const k of all) {
      const v = new Set(shown.map((r) => shownText(r, k)));
      if (v.size > 1) continue;
      all.delete(k);
      const [one] = v;
      if (one && (k === "state" || k === "line")) said.push(one);
    }
    return { cols: all, said };
  }, [shown, compact]);
  const has = (k: Optional) => seen.cols.has(k), width = 5 + seen.cols.size - (compact ? 3 : 0);
  const drawn = useMemo(() => limit.shown.flatMap((r) => (open.has(r.moKey) ? [r, ...(earlier.get(r.moKey) ?? [])] : [r])), [limit.shown, open, earlier]);
  const writable = (r: DelayRow) => canNote && !!day && r.state === "Open" && r.latest;
  const pick = useRowPick(drawn, {
    onEdit: (r) => { if (writable(r)) setNoting(r); },
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `${one.mo || one.moKey}${one.revision ? ` · note ${one.revision}` : " · no note yet"}` : `${rs.length} delay rows picked` }];
      if (one && canNote && day && one.state === "Open") entries.push({ key: "note", label: one.revision ? "New note (revise)" : "Write the delay note", icon: CalendarPlus, onSelect: () => setNoting(one) });
      if (one?.mo && !compact) entries.push({ key: "trace", label: `Open ${one.mo}`, icon: ExternalLink, onSelect: () => { window.location.href = traceHref({ mo: one.mo, ...(one.line ? { line: one.line } : {}) }); } });
      if (one?.noteId) entries.push({ sep: true }, { key: "history", label: "History", icon: History, onSelect: () => setHistory(one) });
      return entries;
    },
  });
  const foot = (which: "total" | "picked") => {
    const rs = which === "total" ? sheet.rows : pick.picked;
    const open = new Set(rs.filter((r) => r.state === "Open").map((r) => r.moKey)).size, mos = new Set(rs.map((r) => r.moKey)).size;
    return <td colSpan={width}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} row{rs.length === 1 ? "" : "s"} · {formatFigure(mos)} MO{mos === 1 ? "" : "s"} · {formatFigure(open)} still late</td>;
  };
  const filtered = !compact && !!(q || line || reason || state !== "Open");
  const reset = () => { setQ(""); setState("Open"); setLine(""); setReason(""); };

  return (
    <>
      {!compact && (
        <FilterBar count={sheet.rows.length} total={rows.filter((r) => r.latest).length} onReset={reset} hasActive={filtered}
          head={<SearchBox value={q} onChange={setQ} placeholder="Search MO, SOI, FG, reason, plan…" settle />}
          actions={day ? <span className="text-xs text-muted whitespace-nowrap" title="Each MO's state is the engine's on the newest recorded day; a new note is typed on that day">{seen.said.length > 0 && `All ${seen.said.join(", ")}. `}As of {formatDate(day)}</span> : undefined}>
          <FilterSelect label="State" multi value={state} onChange={setState} options={DELAY_STATES.map((s) => ({ value: s, label: s }))} />
          <FilterSelect label="Line" multi value={line} onChange={setLine} options={PRODUCT_LINES.map((l) => ({ value: l, label: LINE_LABEL[l] }))} />
          <FilterSelect label="Reason" multi value={reason} onChange={setReason} options={DELAY_REASONS.map((x) => ({ value: x, label: x }))} />
        </FilterBar>
      )}
      <TableFrame sheet={sheet}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="sr-only">{compact ? "Delay notes" : "Each MO's latest delay note"}</caption>
          <thead>
            <tr>
              {!compact && <th scope="col">MO<SheetButton col="mo" name="MO" /></th>}
              {!compact && has("line") && <th scope="col" className="max-sm:hidden">Line<SheetButton col="line" name="Line" /></th>}
              {!compact && <th scope="col" className="max-sm:hidden">FG<SheetButton col="fg" name="FG" /></th>}
              <th scope="col" title="Days from the due day to the finish, or to the day the page is read on">Late<SheetButton col="lateDue" name="Late" /></th>
              <th scope="col">Due<SheetButton col="due" name="Due" /></th>
              <th scope="col" className="fl-col-wide">Why, and the plan<SheetButton col="reason" name="Reason" /></th>
              {has("noted") && <th scope="col">Noted<SheetButton col="noted" name="Noted" /></th>}
              {has("expected") && <th scope="col">Expected<SheetButton col="expected" name="Expected" /></th>}
              {has("revision") && <th scope="col" className="max-sm:hidden" title="The MO's notes in order: 1 = the first">Note<SheetButton col="revision" name="Note" /></th>}
              {has("state") && <th scope="col">State<SheetButton col="state" name="State" /></th>}
              {has("finished") && <th scope="col">Finished<SheetButton col="finished" name="Finished" /></th>}
              {has("lateExpected") && <th scope="col" className="max-sm:hidden" title="Days from the note's expected day to the finish, or to the day the page is read on">Late vs expected<SheetButton col="lateExpected" name="Late vs expected" /></th>}
            </tr>
          </thead>
          <tbody>
            {limit.shown.length === 0 && <EmptyRow span={width}><TableEmpty title={compact ? "No delay noted for this MO" : "No delay"} filtered={filtered} onClear={reset} /></EmptyRow>}
            {drawn.map((r) => { const rp = pick.rowProps(r), before = !compact && r.latest ? earlier.get(r.moKey)?.length ?? 0 : 0, unfolded = open.has(r.moKey), Chevron = unfolded ? ChevronDown : ChevronRight; return (
              <tr key={r.id} {...rp} className={[rp.className, !r.latest && "text-muted"].filter(Boolean).join(" ") || undefined}>
                {!compact && <td className="log-code whitespace-nowrap">{r.mo ? <a href={traceHref({ mo: r.mo, ...(r.line ? { line: r.line } : {}) })} title="Open the order">{r.mo}</a> : r.moKey}{r.soi && <small className="block text-muted">{r.soi}</small>}</td>}
                {!compact && has("line") && <td className="max-sm:hidden whitespace-nowrap">{r.line ? LINE_LABEL[r.line] : "–"}</td>}
                {!compact && <td className="log-code log-wrap max-sm:hidden">{r.fg || "–"}{r.product && <small className="block text-muted">{r.product}</small>}</td>}
                <td className="tabnum whitespace-nowrap">{days(r.lateDue)}</td>
                <td className="tabnum whitespace-nowrap">{r.due ? formatDate(r.due) : "–"}</td>
                <td className="log-wrap fl-col-wide">{r.reason || r.action || (writable(r) ? <Button size="sm" onClick={(e) => { e.stopPropagation(); setNoting(r); }}>Write the reason</Button> : <span className="fl-muted">No note</span>)}{r.reason && r.action && <small className="block text-muted">{r.action}</small>}
                  {before > 0 && <button type="button" className="inline-flex items-center gap-1 text-xs text-muted hover:underline" aria-expanded={unfolded} onClick={(e) => { e.stopPropagation(); toggle(r.moKey); }}><Chevron size={13} aria-hidden />{formatFigure(before)} earlier note{before === 1 ? "" : "s"}</button>}</td>
                {has("noted") && <td className="tabnum whitespace-nowrap" title={r.by ? `By ${r.by}` : undefined}>{r.noted ? formatDate(r.noted) : "–"}</td>}
                {has("expected") && <td className="tabnum whitespace-nowrap" title={r.before && r.before !== r.expected ? `Was ${formatDate(r.before)} on the note before` : r.expectedNow && !r.expected ? "Not typed: the computed day" : undefined}>
                  {r.expected ? formatDate(r.expected) : r.expectedNow && r.latest ? <span className="text-muted">{formatDate(r.expectedNow)}</span> : "–"}
                  {r.before && r.before !== r.expected && <small className="block text-muted">was {formatDate(r.before)}</small>}
                </td>}
                {has("revision") && <td className="tabnum text-center max-sm:hidden">{r.revision || "–"}</td>}
                {has("state") && <td className="text-center"><Badge tone={STATE_TONE[r.state]} title={r.status ? `The MO now: ${r.status}` : undefined}>{r.state}</Badge></td>}
                {has("finished") && <td className="tabnum whitespace-nowrap">{r.finished ? formatDate(r.finished) : "–"}</td>}
                {has("lateExpected") && <td className="tabnum max-sm:hidden">{days(r.lateExpected)}</td>}
              </tr>
            ); })}
          </tbody>
          {!compact && <PickFoot shown={drawn.length} picked={pick.picked.length}>{foot}</PickFoot>}
        </table>
      </TableFrame>
      {pick.menu}
      <MoreRows limit={limit} noun="delay rows" />
      {noting && day && <DelayNotePanel day={day} onClose={() => setNoting(null)} onSaved={() => { setNoting(null); router.refresh(); }}
        row={noteRowOf(noting)} />}
      {history?.noteId && <HistoryPanel title={`Delay note · ${history.mo || history.moKey}`} query={`table=TrackRow&id=${history.noteId}`} onClose={() => setHistory(null)} />}
    </>
  );
}
