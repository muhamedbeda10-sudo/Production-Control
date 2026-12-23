"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { CalendarPlus, ChevronDown, ChevronRight, History, ListTree, Puzzle, Search } from "lucide-react";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { ExportButton } from "@/components/ExportButton";
import { FilterSelect, PhoneFold, ResetFilters, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { HistoryPanel } from "@/components/HistoryPanel";
import { IconTag } from "@/components/Badge";
import { OrderPartsPanel } from "@/components/OrderParts";
import type { PartsOf } from "@/components/OrderPartsPanel";
import { Button, Checkbox, Segmented } from "@/components/primitives";
import { LineLinks } from "@/components/flow/LineLinks";
import { OrdersTabs } from "@/components/flow/OrdersTabs";
import { ViewTools, matchesFocus, quickStatuses, type FocusProps } from "@/components/ViewTools";
import { useClosedRows } from "@/components/useSetParam";
import { BarKey, FlowTable, LateDays, StageCell } from "@/components/flow/parts";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { gapsHref } from "@/lib/domain/gaps";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { GROUP_BY, HELD_LABEL, boardGroups, nothingMade, pastNotLate, segmentWord, sumCells, toDeliver, type BoardGroup, type BoardRow, type GroupBy, type OrderBoard } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { planWeekMatches, planWeekOptions } from "@/lib/domain/planWeek";
import { noteRowOf, type DelayRow } from "@/lib/tracking/delays";

const DelayNotePanel = dynamic(() => import("@/components/report/DelayNoteModal").then((m) => m.DelayNotePanel), { ssr: false });

const BY_WORD: Record<GroupBy, string> = { held: "Held at", bom: "BoM", week: "Week", due: "Due date" };
/** What the parts say of an active BoM (lib/server/bomMap.ts): the parts holding its next unit back, whether the weekly
 *  sheet in force asks for it. */
export interface BomFacts { missing: number; inWeek: boolean; openMos: number }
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
function sheetRows(rows: readonly BoardRow[], board: OrderBoard, delays: Record<string, DelayRow>): Record<string, unknown>[] {
  return rows.map((r) => ({
    MO: r.mo, BoM: r.bom, [board.line === "TR" ? "KVA" : "Product"]: r.kva, SOI: r.soi, "Plan months": r.months.join(", "), Week: r.planWeek ?? "", ...Object.fromEntries(r.facts.map((f) => [f.label, f.value])),
    Required: r.required, Made: r.made, Left: r.left, Status: r.status, Delivery: r.delivery, "Due day": r.due ?? "", "Days late": r.daysLate ?? "", "Held at": HELD_LABEL[r.held], "Held by": r.heldPart,
    "Why late": delays[r.mo.toUpperCase()]?.reason ?? "", "Recovery plan": delays[r.mo.toUpperCase()]?.action ?? "", Expected: delays[r.mo.toUpperCase()]?.expected ?? "",
    ...Object.fromEntries(board.columns.flatMap((c) => (r.cells[c.key]?.segments ?? []).map((s) => [`${c.label} ${segmentWord(s.stage)}`, s.done]))),
  }));
}

/** Why an order is late, in its row: the newest note, or the button that writes it. */
function WhyLate({ r, note, onWrite }: { r: BoardRow; note: DelayRow | undefined; onWrite?: () => void }) {
  const said = note && (note.reason || note.action);
  if (!said) return !r.late ? null : onWrite ? <Button size="sm" onClick={onWrite}>Write the reason</Button> : <span className="fl-muted">No reason yet</span>;
  const words = <><span className="fl-why-said">{note.reason || note.action}</span>{(note.expected || (note.reason && note.action)) && <span className="fl-sub fl-why-plan">{[note.expected && `Expected ${formatDayShort(note.expected)}`, note.reason && note.action].filter(Boolean).join(". ")}</span>}</>;
  const title = [note.reason, note.action, note.noted && `Noted ${formatDayShort(note.noted)}`].filter(Boolean).join("\n");
  return onWrite && r.late ? <button type="button" className="fl-why-edit" title={`${title}\nPress to write a new note`} onClick={onWrite}>{words}</button> : <span title={title}>{words}</span>;
}

export function OrderBoardView({ board, d, account, focus, closed, hasClosed, boms, delays, canNote, notes }: FocusProps & {
  board: OrderBoard; d: PageDay; account: number;
  /** The active BoMs, by code. */
  boms: Record<string, BomFacts>;
  /** Each MO's newest delay note up to the day, by its number in upper case. */
  delays: Record<string, DelayRow>; canNote: boolean;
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
  const [noWhy, setNoWhy] = useSavedToggle("board.noWhy");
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
  const noteOf = (r: BoardRow) => delays[r.mo.toUpperCase()];
  const unsaid = useMemo(() => new Set(listed.filter((r) => { const n = delays[r.mo.toUpperCase()]; return r.late && !(n?.reason || n?.action); })), [listed, delays]);
  const shown = useMemo(() => listed.filter((r) => (!late || r.late) && (!noMap || r.noMap) && (!noWhy || unsaid.has(r))), [listed, late, noMap, noWhy, unsaid]);
  const groups = useMemo(() => boardGroups(shown, by), [shown, by]);
  const reading = useReading(groups.map((g) => g.key).join("|"));
  const months = useMemo(() => [...new Set([...board.rows.flatMap((r) => r.months), ...(month && month !== "—" ? [month] : [])])].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a)), [board.rows, month]);
  const weeks = useMemo(() => (board.rows.some((r) => r.planWeek) ? planWeekOptions(board.rows.map((r) => r.planWeek)) : []), [board.rows]);
  const active = !!(q || late || status || month || week || noMap || noWhy);
  const reset = () => { setQ(""); setLate(false); setStatus(""); setMonth(""); setWeek(""); setNoMap(false); setNoWhy(false); };

  const menu = useContextMenu<BoardRow>();
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [partsOf, setPartsOf] = useState<PartsOf | null>(null);
  /** The row whose details stand beside the list. */
  const [writing, setWriting] = useState<BoardRow | null>(null);
  const write = (r: BoardRow) => (canNote && r.late && noteOf(r) ? () => { setHistoryOf(null); setPartsOf(null); setWriting(r); } : undefined);
  // grouped by BoM a BoM is one line, its orders added up; a press unfolds them, a search opens what it found
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const flip = (k: string) => setUnfolded((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const openMo = writing?.mo ?? historyOf ?? (partsOf && "mo" in partsOf ? partsOf.mo : null);
  const entries = (r: BoardRow): MenuEntry[] => [
    { heading: r.mo },
    { key: "open", icon: Search, label: "Open the order", href: dayHref(traceHref({ mo: r.mo, line }), d) },
    { key: "bom", icon: Search, label: `Open the BoM ${r.bom}`, hint: "Every MO of this BoM summed", href: dayHref(traceHref({ bom: r.bom, line }), d) },
    { key: "parts", icon: Puzzle, label: "Parts made / left…", onSelect: () => setPartsOf({ mo: r.mo }) },
    { key: "bomparts", icon: Puzzle, label: "Parts of this BoM…", hint: "Every MO of this BoM summed, all plan months", onSelect: () => setPartsOf({ bom: r.bom }) },
    { key: "map", icon: ListTree, label: "Parts map", href: partsMapHref(line, r.bom) },
    ...(write(r) ? [{ key: "why", icon: CalendarPlus, label: unsaid.has(r) ? "Write why it is late…" : "Write a new delay note…", onSelect: write(r)! }] : []),
    { key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(r.mo) },
  ];
  const what = status === "closed" ? "closed" : status === "all" ? "" : "open";

  const weekOnly = Object.entries(boms).filter(([, b]) => b.inWeek && !b.openMos).map(([k]) => k);
  // a line with nothing late has no reason to write: the column goes, its room to the parts
  const why = by === "bom" || listed.some((r) => r.late);
  const wide = (why ? 4 : 3) + board.columns.length;

  return <>
    <div className="fl-bar no-print">
      <h1>Orders</h1>
      <OrdersTabs here="orders" d={d} line={line} />
      <LineLinks line={line} path="/orders" hrefOf={(h) => dayHref(h, d)} />
      <span className="fl-end"><ViewTools account={account} line={line} /><ExportButton rows={sheetRows(groups.flatMap((g) => g.rows), board, delays)} filename={`Orders ${line} ${d.day}`} sheetName="Orders" label="Excel" /></span>
    </div>
    <div className="fl-bar fl-orders-tools no-print">
      <SearchBox value={q} onChange={setQ} placeholder="Filter these orders" />
      <Checkbox label="Late only" checked={late} onChange={(e) => setLate(e.target.checked)} />
      {(unsaid.size > 0 || noWhy) && <Button size="sm" aria-pressed={noWhy} title="The late orders nobody has written a reason for" onClick={() => setNoWhy(!noWhy)}><b className="fl-warn">{formatFigure(unsaid.size)}</b> late with no reason</Button>}
      <PhoneFold active={!!(status || month || week || by !== "held")}>
      <span className="fl-bar fl-by"><span className="fl-muted">Group by</span>
        <Segmented label="Group by" value={by} onChange={setBy} options={GROUP_BY.map((g) => ({ value: g, label: BY_WORD[g], word: BY_WORD[g] }))} /></span>
      <FilterSelect label="Status" value={status} onChange={setStatus} allLabel="Open" options={STATUSES} />
      {months.length > 1 && <FilterSelect label="Plan month" value={month} onChange={setMonth} options={[...months.map((m) => ({ value: m, label: m })), ...(board.rows.some((r) => !r.months.length) ? [{ value: "—", label: "No month" }] : [])]} />}
      {weeks.length > 0 && <FilterSelect label="Plan week" value={week} onChange={setWeek} options={weeks} />}
      </PhoneFold>
      {active && <ResetFilters onReset={reset} words="Clear" />}
    </div>
    <div className="fl-with-rail fl-orders">
      <nav className="fl-rail no-print" aria-label="Where the orders wait">
        <div className="fl-rail-title" aria-live="polite">{formatFigure(shown.length)} {what} order{shown.length === 1 ? "" : "s"}{by === "held" ? ", held at" : by === "bom" ? ` on ${formatFigure(groups.length)} BoM${groups.length === 1 ? "" : "s"}` : ""}</div>
        {/* the app's own link: a plain # link left Back from an order on the order's page */}
        {by !== "bom" && groups.map((g) => (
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
        {by === "bom" && weekOnly.length > 0 && <p className="fl-rail-note"><span>On this week&apos;s sheet with no open order: {weekOnly.map((b, i) => <span key={b}>{i > 0 && ", "}<Link className="fl-link" prefetch={false} href={dayHref(traceHref({ bom: b, line }), d)}>{b}</Link></span>)}</span></p>}
        {notes && <div className="fl-rail-note fl-small flex flex-col gap-2">{notes}</div>}
        <div className="fl-rail-note"><BarKey reads={board.reads} /></div>
      </nav>
      <div className="flex flex-col gap-3 min-w-0" aria-busy={loading}>
        {groups.length === 0 && <p className="fl-muted">{loading ? "Reading the closed orders…" : active ? "No order matches these filters." : "No open order on this line."}</p>}
        {groups.length > 0 && (
          <FlowTable label="Orders" pinned>
            <thead><tr><th scope="col">Order</th><th scope="col">Left</th><th scope="col">Due</th>{why && <th scope="col">Why late</th>}{board.columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
            {groups.map((g) => {
              const openGroup = by !== "bom" || unfolded.has(g.key) || !!needle;
              return (
                <tbody key={g.key} id={`g-${g.key}`} data-group>
                  {by === "bom" ? <BomRow why={why} g={g} board={board} facts={boms[g.key]} open={openGroup} flip={() => flip(g.key)} href={dayHref(traceHref({ bom: g.key, line }), d)} unsaid={g.rows.filter((r) => unsaid.has(r)).length} />
                    : <tr className="fl-group"><th scope="rowgroup" colSpan={wide}><h2>{g.label}</h2> <span className="fl-muted">{formatFigure(g.rows.length)} order{g.rows.length === 1 ? "" : "s"}{g.late ? `, ${g.late === g.rows.length && g.late > 1 ? "all" : formatFigure(g.late)} late` : ""}</span></th></tr>}
                  {openGroup && g.rows.map((r) => {
                    const href = dayHref(traceHref({ mo: r.mo, line }), d), none = nothingMade(r);
                    return (
                      <tr key={`${r.mo}|${r.months[0] ?? ""}`} data-press data-none={none || undefined} data-sub={by === "bom" || undefined} data-open={r.mo === openMo ? "" : undefined} onContextMenu={(e) => menu.open(e, r)} onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) router.push(href); }}>
                        <td>
                          <Link prefetch={false} className="fl-order" href={href}>{r.mo}</Link>
                          <span className="fl-sub whitespace-nowrap">{by !== "bom" && r.bom}{r.urgent && <IconTag kind="urgent" title="Urgent order" className="ms-1" />}{r.priority && <IconTag kind="priority" title="Priority order" className="ms-1" />}{r.noMap && <IconTag kind="notLinked" label="No parts map" title="No parts map: its papers' pieces do not add up to units" className="ms-1" />}{r.status !== "Open" && ` · ${r.status}`}</span>
                        </td>
                        <td className="whitespace-nowrap"><b>{formatFigure(r.left)}</b> of {formatFigure(r.required)}{toDeliver(r) !== null && <span className="fl-sub" title="Every unit is made; these have not been delivered on the MTR">{formatFigure(toDeliver(r)!)} to deliver</span>}</td>
                        <td className="whitespace-nowrap">{r.due ? formatDayShort(r.due) : "–"}{r.daysLate !== null && <span className="fl-sub"><LateDays days={r.daysLate} word=" late" /></span>}{pastNotLate(r, d.day) && <span className="fl-sub" title="What the weekly sheet dated for this order is made. What is left is on no weekly sheet, so it does not count as late.">off the weekly sheet</span>}</td>
                        {why && <td className="fl-why-cell"><WhyLate r={r} note={noteOf(r)} onWrite={write(r)} /></td>}
                        {none ? <td colSpan={board.columns.length} className="fl-muted">{notCutWords(r, board)}</td> : board.columns.map((c) => <td key={c.key}><StageCell cell={r.cells[c.key]} /></td>)}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </FlowTable>
        )}
      </div>
    </div>
    {menu.menu && <ContextMenu x={menu.menu.x} y={menu.menu.y} entries={entries(menu.menu.payload)} onClose={menu.close} />}
    {historyOf && <HistoryPanel title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
    {writing && noteOf(writing) && <DelayNotePanel key={writing.mo} day={d.day} onClose={() => setWriting(null)} onSaved={() => { setWriting(null); router.refresh(); }} row={noteRowOf(noteOf(writing)!)} />}
    {partsOf && <OrderPartsPanel line={line} of={partsOf} onClose={() => setPartsOf(null)} />}
  </>;
}

/** An order nothing is made of yet, in one line: what is bought outside is still said. */
function notCutWords(r: BoardRow, board: OrderBoard): string {
  const outside = board.columns.filter((c) => r.cells[c.key] && r.cells[c.key].need <= 0).map((c) => c.label.toLowerCase());
  return `Nothing cut yet${outside.length ? `, ${outside.join(" and ")} from outside` : ""}`;
}

/** A BoM on one line: its open orders added up. */
function BomRow({ why, g, board, facts, open, flip, href, unsaid }: { why: boolean; g: BoardGroup; board: OrderBoard; facts: BomFacts | undefined; open: boolean; flip: () => void; href: string; unsaid: number }) {
  const cells = sumCells(g.rows), left = g.rows.reduce((n, r) => n + r.left, 0), of = g.rows.reduce((n, r) => n + r.required, 0), Chevron = open ? ChevronDown : ChevronRight;
  const due = g.rows.map((r) => r.due).filter((x): x is string => !!x).sort()[0], late = Math.max(0, ...g.rows.map((r) => r.daysLate ?? 0));
  const says = [g.late > 0 && `${formatFigure(g.late)} late${unsaid ? `, ${formatFigure(unsaid)} with no reason` : ""}`, !!facts?.missing && `${formatFigure(facts.missing)} part${facts.missing === 1 ? "" : "s"} short for the next unit`].filter(Boolean).join(". ");
  return (
    <tr className="fl-bom" data-press onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) flip(); }}>
      <th scope="rowgroup">
        <Link prefetch={false} className="fl-order" href={href} title="Open the BoM: every order of it summed">{g.label}</Link>
        <button type="button" className="fl-sub fl-fold" aria-expanded={open} onClick={flip}><Chevron size={13} aria-hidden /> {formatFigure(g.rows.length)} order{g.rows.length === 1 ? "" : "s"}{facts?.inWeek && ", on this week's sheet"}</button>
      </th>
      <td className="whitespace-nowrap"><b>{formatFigure(left)}</b> of {formatFigure(of)}</td>
      <td className="whitespace-nowrap">{due ? formatDayShort(due) : "–"}{late > 0 && <span className="fl-sub"><LateDays days={late} word=" late" /></span>}</td>
      {why && <td className="fl-why-cell">{says}</td>}
      {board.columns.map((c) => <td key={c.key}><StageCell cell={cells[c.key]} /></td>)}
    </tr>
  );
}
