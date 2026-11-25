"use client";

import type { ReactNode } from "react";
import { CheckCircle2, Lock, Table2, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import type { PhotoOrder } from "@/lib/domain/photoOutput";
import { matchDailyOrder } from "@/lib/domain/dailySheet";
import { dailyGroups, isLeftOut, issueSummary, liveLines, type DailyGroup, type DailyGroupRow, type LineMark, type Placed } from "@/lib/domain/dailyGroups";

// The daily report's lines in its popup (components/DailySheetImport.tsx), the
// transformers' and the LV panels' alike: one card per order — the MO written
// once, with its BOM and plan quantity — over a small table of its components
// (or parts) against the stages, the pieces typed in the cells. What stops an
// order (no such open MO, on hold) is said once on its card, where the right
// order is picked for all its lines at once; the orders that need it sit
// first, under "Needs fixing". An emptied cell leaves that line out; a card's
// bin leaves the whole order out. Layout only: the lines are saved one by one
// as before (app/tracker/sheetActions.ts).

/** A line of either product line, as a card needs it. */
export interface CardLine extends LineMark, Placed { key: string; sheet: string; rowNum: number; mo: string; bom: string; qty: number }

interface CardsProps<L extends CardLine> {
  lines: readonly L[];
  /** The cards shown under "Needs fixing" — set when the report is read and after a save, so a card stays put while it is fixed. */
  fixIds: ReadonlySet<string>;
  /** "transformer" / "LV" — as the messages name the orders. */
  noun: string;
  empty: string;
  orders: readonly PhotoOrder[];
  /** The datalist of the open orders, for the MO field's search. */
  listId: string;
  /** The first column's heading: "Component" / "Part". */
  bandHead: string;
  cols: readonly string[];
  colLabel: (col: string) => string;
  /** The stage's short name, for a phone's narrow columns ("Fab", "SHB"). */
  colShort?: (col: string) => string;
  colOf: (l: L) => string;
  /** Whether this person records the stage. */
  records: (col: string) => boolean;
  moIssue: (mo: string) => string | null;
  /** Why the line cannot be saved (the MO's own reason included) — null when it can. */
  lineIssue: (l: L) => string | null;
  /** What a line that can be saved says of the pieces its day already holds (lib/domain/importGuard.ts) — null when it holds none. */
  lineNote?: (l: L) => string | null;
  /** Why nothing is typed in an empty cell — null when pieces can be. */
  blocked: (row: DailyGroupRow<L>, col: string) => string | null;
  rowHead: (row: DailyGroupRow<L>, disabled: boolean) => ReactNode;
  rowName: (row: DailyGroupRow<L>) => string;
  /** What follows the order's BOM and quantity ("by parts"). */
  orderNote?: (o: PhotoOrder) => string;
  saving: boolean;
  onMo: (g: DailyGroup<L>, mo: string) => void;
  onQty: (g: DailyGroup<L>, row: DailyGroupRow<L>, col: string, line: L | undefined, qty: number) => void;
  onOff: (lines: readonly L[], off: boolean) => void;
  /** Opens the sheet on the line's row. */
  onJump?: (sheet: string, rowNum: number) => void;
}

export function DailyCards<L extends CardLine>(p: CardsProps<L>) {
  if (p.lines.length === 0) return <p className="p-4 text-sm text-muted">{p.empty}</p>;
  const groups = dailyGroups(p.lines);
  const stuck = (g: DailyGroup<L>) => liveLines(g.lines).some((l) => l.error ?? p.lineIssue(l));
  const fix = groups.filter((g) => p.fixIds.has(g.id));
  const rest = groups.filter((g) => !p.fixIds.has(g.id));
  const left = fix.filter(stuck).length;
  const card = (g: DailyGroup<L>) => <Card key={g.id} {...p} g={g} fixed={p.fixIds.has(g.id) && !stuck(g) && !isLeftOut(g.lines)} />;
  return (
    <div className="dm">
      {fix.length > 0 && (
        <section className="dm-section" aria-label="Needs fixing">
          <header className="dm-section-head">
            <h3 className={`dm-section-title ${left ? "dm-section-warn" : "dm-section-done"}`}>
              {left ? <TriangleAlert size={14} aria-hidden /> : <CheckCircle2 size={14} aria-hidden />}
              {left ? `Needs fixing — ${left} order${left === 1 ? "" : "s"}` : "All fixed"}
            </h3>
            <p className="dm-section-hint">{left ? `Pick the right ${p.noun} order on a card and all its lines follow — or leave the order out with its bin.` : "Nothing is left to fix here."}</p>
          </header>
          <div className="dm-grid">{fix.map(card)}</div>
        </section>
      )}
      {rest.length > 0 && (
        <section className="dm-section" aria-label="Ready to save">
          {fix.length > 0 && (
            <header className="dm-section-head">
              <h3 className="dm-section-title">Ready — {rest.length} order{rest.length === 1 ? "" : "s"}</h3>
              <p className="dm-section-hint">Type over a cell to change its pieces; empty it to leave that line out.</p>
            </header>
          )}
          <div className="dm-grid">{rest.map(card)}</div>
        </section>
      )}
    </div>
  );
}

function Card<L extends CardLine>({ g, fixed, ...p }: CardsProps<L> & { g: DailyGroup<L>; fixed: boolean }) {
  // the MO as it stands on the lines still to be saved
  const lead = g.lines.find((l) => !l.saved) ?? g.lines[0];
  const order = matchDailyOrder(lead.mo, p.orders);
  const live = liveLines(g.lines);
  const savedN = g.lines.filter((l) => l.saved).length;
  const allSaved = savedN > 0 && live.length === 0 && !g.lines.some((l) => !l.saved && l.qty > 0 && l.off);
  const off = isLeftOut(g.lines);
  const moWhy = live.length > 0 || off ? p.moIssue(lead.mo) : null;
  // what is said per cell: a line's own reason, not the order's
  const cellWhy = (l: L) => (l.saved || l.off ? null : l.error ?? (moWhy ? null : p.lineIssue(l)));
  const reasons = issueSummary(live, cellWhy);
  // the day's own pieces, said under the card with the cell they are about — a line that cannot be saved says its reason instead
  const noteOf = (l: L) => (l.saved || l.off || moWhy || cellWhy(l) ? null : p.lineNote?.(l) ?? null);
  const held = g.rows.flatMap((row) => row.lines.map((l) => ({ l, row, note: noteOf(l) }))).filter((x): x is { l: L; row: DailyGroupRow<L>; note: string } => !!x.note);
  const warn = !off && (!!moWhy || reasons.length > 0);
  const locked = p.saving || allSaved;
  const rowNums = [...new Set(g.lines.map((l) => l.rowNum).filter((n) => n > 0))].sort((a, b) => a - b);
  const state = off ? "dm-off" : warn ? "dm-warn" : allSaved ? "dm-saved" : "";

  return (
    <article className={`dm-card ${state}`} aria-label={`Order ${lead.mo || "without an MO"}`}>
      <header className="dm-head">
        <div className="dm-mo">
          <input
            type="text" list={p.listId} className={`ctl dm-mo-input tabnum ${moWhy && !off ? "dm-ctl-warn" : ""}`} value={lead.mo} disabled={locked || off || savedN > 0}
            aria-label="MO" aria-invalid={!!moWhy && !off} placeholder="Search the open orders…" onChange={(e) => p.onMo(g, e.target.value)}
            title={savedN > 0 && !allSaved ? "Some of this order's lines are saved — its MO stays" : undefined}
          />
          {order && !moWhy && <CheckCircle2 size={15} className="shrink-0 text-ok-fg" aria-label="An open order" />}
        </div>
        <div className="dm-meta">
          {order
            ? <span className="tabnum" dir="auto">{order.bom} · {order.required} pcs{p.orderNote?.(order) ?? ""}{order.onHold ? " · on hold" : ""}</span>
            : lead.bom ? <span dir="auto" title="As the report writes it">{lead.bom}</span> : null}
        </div>
        <div className="dm-tools">
          {fixed && <span className="dm-tag dm-tag-ok"><CheckCircle2 size={12} aria-hidden /> Fixed</span>}
          {allSaved && <span className="dm-tag dm-tag-ok"><CheckCircle2 size={12} aria-hidden /> Saved</span>}
          {off && <span className="dm-tag">Left out</span>}
          {p.onJump && rowNums.length > 0 && (
            <button type="button" className="dm-jump tabnum" onClick={() => p.onJump!(lead.sheet, rowNums[0])} title={`Open the sheet${lead.sheet ? ` "${lead.sheet}"` : ""} on this row`}>
              <Table2 size={12} aria-hidden /> Row {rowNums[0]}{rowNums.length > 1 ? `–${rowNums[rowNums.length - 1]}` : ""}
            </button>
          )}
          {!allSaved && (
            <button type="button" className="icon-btn" disabled={p.saving} onClick={() => p.onOff(g.lines, !off)} aria-label={off ? "Keep the order" : "Leave the order out"} title={off ? "Keep the order" : "Leave the whole order out"}>
              {off ? <Undo2 size={14} aria-hidden /> : <Trash2 size={14} aria-hidden />}
            </button>
          )}
        </div>
      </header>

      {moWhy && !off && <p className="dm-why" role="status"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> <span>{moWhy}{live.length > 1 ? ` (${live.length} lines)` : ""}</span></p>}

      <div className="dm-scroll">
        <table className="dm-table">
          <thead>
            <tr>
              <th scope="col" className="dm-band-head">{p.bandHead}</th>
              {p.cols.map((c) => (
                <th key={c} scope="col" title={p.records(c) ? undefined : `You do not record ${p.colLabel(c)}`}>
                  <span className="inline-flex items-center gap-1">
                    {p.colShort ? <><span className="max-sm:hidden">{p.colLabel(c)}</span><abbr className="no-underline sm:hidden" title={p.colLabel(c)}>{p.colShort(c)}</abbr></> : p.colLabel(c)}
                    {!p.records(c) && <Lock size={10} className="opacity-70" aria-label="not yours to record" />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="dm-band">{p.rowHead(row, locked || off || row.lines.every((l) => l.saved))}</th>
                {p.cols.map((col) => {
                  const line = row.lines.find((l) => p.colOf(l) === col);
                  const label = `${p.rowName(row)} — ${p.colLabel(col)}`;
                  if (!line) {
                    const why = p.blocked(row, col);
                    return (
                      <td key={col}>
                        {why || locked || off
                          ? <><span className="dm-na" title={why ?? undefined} aria-hidden>·</span>{why && <span className="sr-only">{why}</span>}</>
                          : <input type="number" min={0} step={1} inputMode="numeric" className="ctl dm-qty tabnum" value="" placeholder=" " aria-label={label} onChange={(e) => p.onQty(g, row, col, undefined, Number(e.target.value) || 0)} />}
                      </td>
                    );
                  }
                  const why = cellWhy(line);
                  const note = noteOf(line);
                  return (
                    <td key={col}>
                      <input
                        type="number" min={0} step={1} inputMode="numeric"
                        className={`ctl dm-qty tabnum ${line.saved ? "dm-qty-saved" : line.off && line.qty > 0 ? "dm-qty-off" : why ? "dm-ctl-warn" : ""}`}
                        value={line.qty || ""} placeholder=" " disabled={p.saving || !!line.saved || (!!line.off && line.qty > 0)}
                        aria-label={label} aria-invalid={!!why} title={line.saved ? "Saved" : why ?? note ?? undefined}
                        onChange={(e) => p.onQty(g, row, col, line, Number(e.target.value) || 0)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!off && reasons.length > 0 && (
        <ul className="dm-reasons">
          {reasons.map((x) => <li key={x.text} className="dm-why"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> <span>{x.text}{x.n > 1 ? ` (${x.n} lines)` : ""}</span></li>)}
        </ul>
      )}
      {!off && held.length > 0 && (
        <ul className="dm-reasons">
          {held.map((x) => <li key={x.l.key} className="dm-why dm-why-soft"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> <span><b>{p.rowName(x.row)} — {p.colLabel(p.colOf(x.l))}:</b> {x.note}</span></li>)}
        </ul>
      )}
    </article>
  );
}
