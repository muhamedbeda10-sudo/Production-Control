"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { History, ListTree, Puzzle, Search } from "lucide-react";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { ExportButton } from "@/components/ExportButton";
import { FilterSelect, PhoneFold, ResetFilters, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HistoryPanel } from "@/components/HistoryPanel";
import { IconTag } from "@/components/Badge";
import { OrderPartsPanel } from "@/components/OrderParts";
import type { PartsOf } from "@/components/OrderPartsPanel";
import { Checkbox, Segmented } from "@/components/primitives";
import { LineLinks } from "@/components/flow/LineLinks";
import { OrdersTabs } from "@/components/flow/OrdersTabs";
import { ViewTools, matchesFocus, quickStatuses, type FocusProps } from "@/components/ViewTools";
import { useClosedRows } from "@/components/useSetParam";
import { BarKey, FlowTable, LateDays, StageCell } from "@/components/flow/parts";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { gapsHref } from "@/lib/domain/gaps";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { GROUP_BY, HELD_LABEL, boardGroups, segmentWord, type BoardRow, type GroupBy, type OrderBoard } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { planWeekMatches, planWeekOptions } from "@/lib/domain/planWeek";

const BY_WORD: Record<GroupBy, string> = { held: "Held at", week: "Week", due: "Due date" };
const STATUSES = [{ value: "hold", label: "On hold" }, { value: "closed", label: "Closed" }, { value: "all", label: "Open and closed" }, ...quickStatuses.filter((q) => q.value !== "delayed")];

/** The group being read, lit in the rail as the reader scrolls: the topmost one on screen. */
function useReading(keys: string): string | undefined {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const io = new IntersectionObserver((es) => setSeen((s) => {
      const n = new Set(s);
      for (const e of es) { const k = e.target.id.slice(2); if (e.isIntersecting) n.add(k); else n.delete(k); }
      return n;
    }), { rootMargin: "-130px 0px -15% 0px" });
    for (const el of document.querySelectorAll("[data-group]")) io.observe(el);
    return () => io.disconnect();
  }, [keys]);
  return keys.split("|").find((k) => seen.has(k));
}

/** The orders as a sheet: every component's stages as columns, so the file holds what the bars draw. */
function sheetRows(rows: readonly BoardRow[], board: OrderBoard): Record<string, unknown>[] {
  return rows.map((r) => ({
    MO: r.mo, BoM: r.bom, [board.line === "TR" ? "KVA" : "Product"]: r.kva, SOI: r.soi, "Plan months": r.months.join(", "), Week: r.planWeek ?? "", ...Object.fromEntries(r.facts.map((f) => [f.label, f.value])),
    Required: r.required, Made: r.made, Left: r.left, Status: r.status, Delivery: r.delivery, "Due day": r.due ?? "", "Days late": r.daysLate ?? "", "Held at": HELD_LABEL[r.held], "Held by": r.heldPart,
    ...Object.fromEntries(board.columns.flatMap((c) => (r.cells[c.key]?.segments ?? []).map((s) => [`${c.label} ${segmentWord(s.stage)}`, s.done]))),
  }));
}

export function OrderBoardView({ board, d, account, focus, closed, hasClosed, notes }: FocusProps & {
  board: OrderBoard; d: PageDay; account: number;
  /** How many closed orders the line has, and whether `board` carries them. */
  closed: number; hasClosed: boolean;
  /** What the figures count to (the MTR's last day, shot blasting on no order). */
  notes?: ReactNode;
}) {
  const { line } = board, router = useRouter();
  const [q, setQ] = useSavedFilter("board.q");
  const [byRaw, setBy] = useSavedFilter("board.by", "held");
  const [late, setLate] = useSavedToggle("board.late");
  const [status, setStatus] = useSavedFilter("board.status");
  const [month, setMonth] = useSavedFilter("board.month");
  const [week, setWeek] = useSavedFilter("board.week");
  const [noMap, setNoMap] = useSavedToggle("board.noMap");
  const by = GROUP_BY.find((g) => g === byRaw) ?? "held";
  const loading = useClosedRows(status, hasClosed);
  const needle = useDeferredValue(q).trim().toUpperCase();

  const listed = useMemo(() => board.rows.filter((r) => {
    if (status === "hold" ? r.status !== "On hold" : status === "closed" ? r.held !== "closed" : status === "all" ? false : r.held === "closed") return false;
    if (!matchesFocus({ mo: r.mo, bom: r.bom, months: r.months }, focus, status)) return false;
    if (month && !(month === "—" ? r.months.length === 0 : r.months.includes(month))) return false;
    if (week && !planWeekMatches(r.planWeek, week)) return false;
    return !needle || `${r.mo} ${r.bom} ${r.soi} ${r.kva} ${r.facts.map((f) => f.value).join(" ")}`.toUpperCase().includes(needle);
  }), [board.rows, focus, status, month, week, needle]);
  const noMapN = useMemo(() => listed.filter((r) => r.noMap).length, [listed]);
  const shown = useMemo(() => listed.filter((r) => (!late || r.late) && (!noMap || r.noMap)), [listed, late, noMap]);
  const groups = useMemo(() => boardGroups(shown, by), [shown, by]);
  const reading = useReading(groups.map((g) => g.key).join("|"));
  const months = useMemo(() => [...new Set([...board.rows.flatMap((r) => r.months), ...(month && month !== "—" ? [month] : [])])].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a)), [board.rows, month]);
  const weeks = useMemo(() => (board.rows.some((r) => r.planWeek) ? planWeekOptions(board.rows.map((r) => r.planWeek)) : []), [board.rows]);
  const active = !!(q || late || status || month || week || noMap);
  const reset = () => { setQ(""); setLate(false); setStatus(""); setMonth(""); setWeek(""); setNoMap(false); };

  const menu = useContextMenu<BoardRow>();
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [partsOf, setPartsOf] = useState<PartsOf | null>(null);
  /** The row whose details stand beside the list. */
  const openMo = historyOf ?? (partsOf && "mo" in partsOf ? partsOf.mo : null);
  const entries = (r: BoardRow): MenuEntry[] => [
    { heading: r.mo },
    { key: "open", icon: Search, label: "Open the order", href: dayHref(traceHref({ mo: r.mo, line }), d) },
    { key: "bom", icon: Search, label: `Open the BoM ${r.bom}`, hint: "Every MO of this BoM summed", href: dayHref(traceHref({ bom: r.bom, line }), d) },
    { key: "parts", icon: Puzzle, label: "Parts made / left…", onSelect: () => setPartsOf({ mo: r.mo }) },
    { key: "bomparts", icon: Puzzle, label: "Parts of this BoM…", hint: "Every MO of this BoM summed, all plan months", onSelect: () => setPartsOf({ bom: r.bom }) },
    { key: "map", icon: ListTree, label: "Parts map", href: partsMapHref(line, r.bom) },
    { key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) },
  ];
  const what = status === "closed" ? "closed" : status === "all" ? "" : "open";

  return <>
    <div className="fl-bar no-print">
      <h1>Orders</h1>
      <OrdersTabs here="orders" d={d} line={line} />
    </div>
    <div className="fl-bar no-print">
      <LineLinks line={line} path="/orders" hrefOf={(h) => dayHref(h, d)} />
      <SearchBox value={q} onChange={setQ} placeholder="Find an MO, BoM or SOI" />
      <Checkbox label="Late only" checked={late} onChange={(e) => setLate(e.target.checked)} />
      <PhoneFold active={!!(status || month || week || by !== "held")}>
      <span className="fl-bar"><span className="fl-muted">Group by</span>
        <Segmented label="Group by" value={by} onChange={setBy} options={GROUP_BY.map((g) => ({ value: g, label: BY_WORD[g], word: BY_WORD[g] }))} /></span>
      <FilterSelect label="Status" value={status} onChange={setStatus} allLabel="Open" options={STATUSES} />
      {months.length > 1 && <FilterSelect label="Plan month" value={month} onChange={setMonth} options={[...months.map((m) => ({ value: m, label: m })), ...(board.rows.some((r) => !r.months.length) ? [{ value: "—", label: "No month" }] : [])]} />}
      {weeks.length > 0 && <FilterSelect label="Plan week" value={week} onChange={setWeek} options={weeks} />}
      </PhoneFold>
      {active && <ResetFilters onReset={reset} words="Clear" />}
      <span className="fl-end"><ViewTools account={account} line={line} /><ExportButton rows={sheetRows(groups.flatMap((g) => g.rows), board)} filename={`Orders ${line} ${d.day}`} sheetName="Orders" label="Excel" /></span>
    </div>
    <div className="fl-with-rail">
      <nav className="fl-rail no-print" aria-label="Where the orders wait">
        <div className="fl-rail-title" aria-live="polite">{formatFigure(shown.length)} {what} order{shown.length === 1 ? "" : "s"}{by === "held" ? ", held at" : ""}</div>
        {/* the app's own link: a plain # link left Back from an order on the order's page */}
        {groups.map((g) => (
          <Link key={g.key} replace prefetch={false} className="fl-rail-row" href={`#g-${g.key}`} data-on={g.key === reading || undefined}>
            <span>{g.label}</span><b>{formatFigure(g.rows.length)}</b><span className="fl-small fl-strong fl-late">{g.late ? `${formatFigure(g.late)} late` : ""}</span>
          </Link>
        ))}
        {(noMapN > 0 || noMap) && (
          <p className="fl-rail-note">
            {formatFigure(noMapN)} of these orders {noMapN === 1 ? "has" : "have"} no parts map, so {noMapN === 1 ? "its" : "their"} cut pieces do not add up to units.{" "}
            <button type="button" className="fl-link" aria-pressed={noMap} onClick={() => setNoMap(!noMap)}>{noMap ? "Show all orders" : "Show them"}</button>{" "}
            <Link className="fl-link" href={gapsHref("maps", line)}>Open the gaps</Link>
          </p>
        )}
        {closed > 0 && !hasClosed && <p className="fl-rail-note">{formatFigure(closed)} closed. <button type="button" className="fl-link" onClick={() => setStatus("closed")}>Show them</button></p>}
        {notes && <div className="fl-rail-note fl-small flex flex-col gap-2">{notes}</div>}
      </nav>
      <div className="flex flex-col gap-3 min-w-0" aria-busy={loading}>
        <BarKey reads={board.reads} />
        {groups.length === 0 && <p className="fl-muted">{loading ? "Reading the closed orders…" : active ? "No order matches these filters." : "No open order on this line."}</p>}
        {groups.length > 0 && (
          <FlowTable label="Orders" pinned>
            <thead><tr><th scope="col">Order</th><th scope="col">Left</th><th scope="col">Due</th>{board.columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
            {groups.map((g) => (
              <tbody key={g.key} id={`g-${g.key}`} data-group>
                <tr className="fl-group"><th scope="rowgroup" colSpan={3 + board.columns.length}><h2>{g.label}</h2> <span className="fl-muted">{formatFigure(g.rows.length)} order{g.rows.length === 1 ? "" : "s"}{g.late ? `, ${g.late === g.rows.length && g.late > 1 ? "all" : formatFigure(g.late)} late` : ""}</span></th></tr>
                {g.rows.map((r) => {
                  const href = dayHref(traceHref({ mo: r.mo, line }), d);
                  return (
                    <tr key={`${r.mo}|${r.months[0] ?? ""}`} data-press data-open={r.mo === openMo ? "" : undefined} onContextMenu={(e) => menu.open(e, r)} onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) router.push(href); }}>
                      <td>
                        <Link prefetch={false} className="fl-order" href={href}>{r.mo}</Link>
                        <span className="fl-sub whitespace-nowrap">{r.bom}{r.urgent && <IconTag kind="urgent" title="Urgent order" className="ms-1" />}{r.priority && <IconTag kind="priority" title="Priority order" className="ms-1" />}{r.noMap && <IconTag kind="notLinked" label="No parts map" title="No parts map: its papers' pieces do not add up to units" className="ms-1" />}{r.status !== "Open" && ` · ${r.status}`}</span>
                      </td>
                      <td className="whitespace-nowrap"><b>{formatFigure(r.left)}</b> of {formatFigure(r.required)}</td>
                      <td className="whitespace-nowrap">{r.due ? formatDayShort(r.due) : "–"}{r.daysLate !== null && <span className="fl-sub"><LateDays days={r.daysLate} word=" late" /></span>}</td>
                      {board.columns.map((c) => <td key={c.key}><StageCell cell={r.cells[c.key]} /></td>)}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </FlowTable>
        )}
      </div>
    </div>
    {menu.menu && <ContextMenu x={menu.menu.x} y={menu.menu.y} entries={entries(menu.menu.payload)} onClose={menu.close} />}
    {historyOf && <HistoryPanel title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
    {partsOf && <OrderPartsPanel line={line} of={partsOf} onClose={() => setPartsOf(null)} />}
  </>;
}
