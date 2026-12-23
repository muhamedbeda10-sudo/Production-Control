"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { addFromPlanTracker, undoLogged } from "@/app/handover/actions";
import { ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import { useConfirm } from "@/components/dialogs";
import { FlowHead, LateDays } from "@/components/flow/parts";
import { Button, Note } from "@/components/primitives";
import { formatDate, formatFigure, formatQty } from "@/lib/domain/format";
import { LINE_WORD, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { itemLabel } from "@/lib/domain/orderBoard";
import type { SheetCols } from "@/lib/domain/sheet";
import { CLOSING_FROM, closingKey, type ClosingWait } from "@/lib/tracking/closingFeed";
import type { PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";

// Handover's two lists (#1257): what is painted and not on the MTR, to chase; what is finished and not on the Closing log,
// to log. The counts are the feed's (lib/server/handover.ts).

/** The rows a phone shows before "Show the other"; a wider screen's table scrolls down to them all. */
const FIRST = 6;
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
const partsWords = (o: PaintedOrder) => o.parts.map((p) => `${itemLabel(p.item)} ${p.qty}`).join(", ");
const piecesOf = (rows: readonly PaintedOrder[]) => rows.reduce((n, r) => n + r.pieces, 0);

export const PAINTED_COLS: SheetCols<PaintedOrder> = { mo: (o) => o.mo, parts: partsWords, pieces: (o) => o.pieces, late: (o) => o.daysLate };

/** Painted, not on the MTR: an order a row, its components as chips; copied as rows for a message or a sheet. */
export function PaintedList({ rows, mtrHref }: { rows: PaintedOrder[]; mtrHref: string }) {
  const [every, setEvery] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const sheet = useSheet(rows, PAINTED_COLS, "handover.painted");
  const shown = sheet.rows, rest = piecesOf(shown.slice(FIRST));
  const copy = async () => {
    const text = ["Order\tBoM\tPainted, still in our area\tPieces\tLate (days)", ...sheet.rows.map((o) => [o.mo, o.bom, partsWords(o), o.pieces, o.daysLate ?? ""].join("\t"))].join("\n");
    try { await navigator.clipboard.writeText(text); setMsg({ ok: true, text: `${some(sheet.rows.length, "order")} copied.` }); }
    catch { setMsg({ ok: false, text: "The browser refused the copy. Allow the clipboard for this site and try again." }); }
  };
  return (
    <section className="fl-section" id="painted">
      <FlowHead title="Painted, not on the MTR" sub={rows.length ? `${some(piecesOf(shown), "piece")} on ${some(shown.length, "order")}` : undefined}
        end={<span className="fl-bar"><Link className="fl-link" href={mtrHref}>The MTR&apos;s own rows</Link>{rows.length > 0 && <Button onClick={copy}>Copy the list</Button>}</span>} />
      <Note msg={msg} />
      <TableFrame density="own" sheet={sheet}>
        <table className="table-cards erp-table w-full border-collapse flow-list">
          <thead><tr><ColTh col="mo" name="Order" /><ColTh col="parts" name="Painted, still in our area" /><ColTh col="pieces" name="Pieces" /><ColTh col="late" name="Late" title="Days past the order's due day" /></tr></thead>
          <tbody>
            {shown.length === 0 && <EmptyRow span={4}><TableEmpty title="Every painted transformer piece is on the MTR" filtered={rows.length > 0} onClear={sheet.clear} /></EmptyRow>}
            {shown.map((o, i) => (
              <tr key={`${o.mo}|${o.bom}|${i}`} className={i >= FIRST && !every ? "max-lg:hidden!" : undefined}>
                <td><span className="fl-order-line"><Link className="fl-order" href={traceHref({ mo: o.mo, line: "TR" })}>{o.mo}</Link><span className="fl-sub">{o.bom}</span></span></td>
                <td><span className="fl-chips">{o.parts.map((p) => <span key={p.item} className="fl-chip">{itemLabel(p.item)} <b>{formatQty(p.qty)}</b></span>)}</span></td>
                <td className="tabnum font-bold">{formatQty(o.pieces)}</td>
                <td>{o.daysLate === null ? <span className="fl-muted">–</span> : <LateDays days={o.daysLate} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {rest > 0 && <div className="fl-foot fl-foot-phone"><button type="button" className="fl-link" onClick={() => setEvery(!every)}>{every ? "Show the biggest only" : `Show the other ${some(rest, "piece")}`}</button></div>}
    </section>
  );
}

const keyOf = (w: ClosingWait) => closingKey(w.mo, w.item, w.month);
export const TO_LOG_COLS: SheetCols<ClosingWait> = { mo: (w) => w.mo, part: (w) => w.product, qty: (w) => w.waiting };

/** Finished (a transformer part: on the MTR; a panel or a box: painted) and not on the Closing log: every row ticked,
 *  logged together after a summary, and taken back with Undo. */
export function ToLogList({ rows, canAdd }: { rows: ClosingWait[]; canAdd: Record<ProductLine, boolean> }) {
  const router = useRouter();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()), [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [logged, setLogged] = useState<readonly number[]>([]);
  const [confirm, dialog] = useConfirm(), all = useRef<HTMLInputElement>(null);
  const sheet = useSheet(rows, TO_LOG_COLS, "handover.toLog");
  const able = sheet.rows.filter((w) => canAdd[w.line]), picked = able.filter((w) => !off.has(keyOf(w)));
  const flip = (k: string) => setOff((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const some1 = picked.length > 0 && picked.length < able.length;
  useEffect(() => { if (all.current) all.current.indeterminate = some1; }, [some1]);
  const flipAll = () => setOff(picked.length === able.length ? new Set(able.map(keyOf)) : new Set());
  const sums = (ws: readonly ClosingWait[]) => `${some(ws.length, "row")}, ${some(new Set(ws.map((w) => w.mo)).size, "order")}, ${some(ws.reduce((n, w) => n + w.waiting, 0), "piece")}`;
  const ask = async () => {
    const lines = PRODUCT_LINES.map((l) => ({ l, ws: picked.filter((w) => w.line === l) })).filter((x) => x.ws.length);
    const body = <><p><b>{sums(picked)}</b> go on the Closing log.</p>{lines.length > 1 && <ul className="mt-2">{lines.map(({ l, ws }) => <li key={l}>{LINE_WORD[l]}: {sums(ws)}</li>)}</ul>}</>;
    if (await confirm({ title: `Log ${some(picked.length, "row")}?`, body, confirmLabel: `Log ${picked.length}` })) log();
  };
  const undo = () => start(async () => {
    const fd = new FormData();
    fd.set("ids", logged.join(","));
    try {
      const r = await undoLogged(fd);
      setMsg(r.ok ? { ok: true, text: `${some(r.data.undone, "row")} taken off the log.${r.data.undone < logged.length ? " The others were worked on since, so they stay." : ""}` } : { ok: false, text: r.error });
      setLogged([]);
      router.refresh();
    } catch { setMsg({ ok: false, text: "Not undone. Check the connection and try again." }); }
  });
  const log = () => start(async () => {
    const fd = new FormData();
    fd.set("keys", picked.map(keyOf).join(","));
    try {
      const r = await addFromPlanTracker(fd);
      setMsg(r.ok ? { ok: true, text: r.data.added.length ? `${some(r.data.added.length, "row")} logged. Type each one's ERP number once it is printed.` : "The log holds them already." } : { ok: false, text: r.error });
      if (r.ok) { setLogged(r.data.added); router.refresh(); }
    } catch { setMsg({ ok: false, text: "Not saved. Check the connection and try again." }); }
  });
  const pieces = rows.reduce((n, w) => n + w.waiting, 0);
  return (
    <section className="fl-section" id="to-log">
      {dialog}
      <FlowHead title="Finished, not logged" sub={rows.length ? <span title="A transformer part once the MTR has it; a panel or a meter box, which has no MTR, once it is painted">{some(pieces, "piece")}</span> : undefined}
        end={able.length > 0 && <Button variant="primary" busy={pending} busyLabel="Logging…" disabled={!picked.length} onClick={() => void ask()}>{picked.length === able.length ? `Log all ${picked.length}` : `Log ${picked.length}`}</Button>} />
      {msg && <div className="fl-bar mb-2"><Note msg={msg} />{msg.ok && logged.length > 0 && <Button size="sm" disabled={pending} onClick={undo}>Undo</Button>}</div>}
      <TableFrame density="own" sheet={sheet} enlarge={false}>
        <table className="erp-table w-full border-collapse flow-list">
          <thead><tr><th scope="col" className="w-9">{able.length > 0 && <input ref={all} type="checkbox" className="fl-tick" checked={picked.length === able.length} disabled={pending} onChange={flipAll} aria-label={picked.length === able.length ? "Untick every row" : "Tick every row"} title={picked.length === able.length ? "Untick every row" : "Tick every row"} />}</th><ColTh col="mo" name="Order" /><ColTh col="part" name="Component" /><ColTh col="qty" name="Qty" title={`Finished since ${formatDate(CLOSING_FROM)} and not on the log yet`} /></tr></thead>
          <tbody>
            {sheet.rows.length === 0 && <EmptyRow span={4}><TableEmpty title="Everything finished is logged" hint="A transformer part shows here once the MTR has it, a panel or a meter box once it is painted." filtered={rows.length > 0} onClear={sheet.clear} /></EmptyRow>}
            {sheet.rows.map((w) => {
              const k = keyOf(w);
              return (
                <tr key={k} title={`Finished ${formatQty(w.since)} since ${formatDate(CLOSING_FROM)}, ${formatQty(w.onLog)} on the log`}>
                  <td>{canAdd[w.line] && <input type="checkbox" className="fl-tick" checked={!off.has(k)} disabled={pending} onChange={() => flip(k)} aria-label={`Log ${w.mo} ${w.product}`} />}</td>
                  <td><span className="fl-order-line"><Link className="fl-order" href={traceHref({ mo: w.mo, line: w.line })}>{w.mo}</Link><span className="fl-sub">{w.bom}</span></span></td>
                  <td title={w.line === "TR" ? "On the MTR" : "Painted: it has no MTR"}>{w.product}</td>
                  <td className="tabnum font-bold">{formatQty(w.waiting)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}

