"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { Sums, Button, DataTable, Empty, Notice } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDayShort } from "@/lib/domain/format";
import { itemLabel } from "@/lib/domain/orderBoard";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { PAINTED_HOW, type PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { copyPainted, PAINTED_HEADS, paintedCells, paintedColumns, paintedKey, partsWords } from "./painted";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";

/** Handover, first view (ADR 0134): the transformer orders painted and not on the MTR, the latest first, copied as rows
 *  for a message or a sheet. */
export function PaintedView({ rows, mtrTo, d, counts, mtr }: ViewProps & { rows: PaintedOrder[] | null; mtrTo: string | null; d: PageDay }) {
  const [q, setQ] = useAddress("q"), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), needle = q.trim().toLowerCase(), { printing, print } = usePrinting();
  const shown = paintedKey(rows ?? []).filter((o) => !needle || [o.mo, o.bom, partsWords(o)].some((x) => x.toLowerCase().includes(needle)));
  const { onShown, shown: inView } = useShown(shown, (o) => o.key), excel = (list: PaintedOrder[]) => downloadXlsx(list.map((o) => Object.fromEntries(PAINTED_HEADS.map((h, i) => [h, paintedCells(o)[i]]))), `Painted, not on the MTR ${d.day}`, "To give");
  const copy = async (list: readonly PaintedOrder[]) => setMsg(await copyPainted(list));
  const items = [...new Set(shown.flatMap((o) => o.parts.map((p) => p.item)))];
  const lanes: Lane[] = items.map((item): Lane => { const at = shown.flatMap((o) => o.parts.filter((p) => p.item === item).map((p) => ({ o, qty: p.qty }))); return { key: item, title: itemLabel(item), n: at.reduce((n, x) => n + x.qty, 0), cards: at.map(({ o, qty }) => ({
    key: o.key, bom: o.bom, mo: o.mo, line: "TR", href: dayHref(traceHref({ mo: o.mo, line: "TR" }), d), n: qty, word: qty === 1 ? "piece" : "pieces", tone: o.daysLate ? "bad" as const : "warn" as const, says: o.daysLate ? `${o.daysLate} ${o.daysLate === 1 ? "day" : "days"} late` : undefined })) }; }).sort((a, b) => b.n! - a.n!);
  return (
    <DataPage
      title="Painted, not on the MTR"
      strip={<>
        <Strip label="Handover" views={<OrdersTabs here="handover" d={d} />} sub={<HandoverViews here="give" counts={counts} mtr={mtr} />}
          find={{ label: "Search in these orders", placeholder: "BoM or order", value: q, onChange: setQ }} on={needle ? 1 : 0} onClear={() => setQ("")}
          actions={shown.length > 0 && <Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy(shown)}>Copy the list</Button>}
          print={{ run: print, off: !shown.length }} excel={{ run: () => excel(inView()), off: !shown.length }} />
        {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice></div>}
      </>}
      table={<DrawnFirst name="handover.give" plain={printing || !shown.length} question="What is painted and waits for Area 2?" drawing={<Lanes label="Painted, by component" lanes={lanes} />} table={<div className="new-list"><DataTable onShown={onShown} fill={!printing} full phone="cards" name="handover-painted" label="Painted, not on the MTR" noun={{ one: "order", other: "orders" }} columns={paintedColumns(d)} rows={shown} rowKey={(o) => o.key} rowTone={(o) => (o.daysLate === null ? undefined : "danger")}
        bulk={(picked) => <><Sums items={[{ label: "To give", amounts: picked.map((o) => ({ value: o.pieces, unit: "pieces" })) }]} /><Button icon={<Copy size={16} aria-hidden />} onClick={() => void copy(picked)}>Copy these</Button></>}
        empty={rows === null ? <Empty title="No tracking data yet">The orders show once the plans and papers are in.</Empty> : rows.length ? <Empty title="No order matches" action={<Button onClick={() => setQ("")}>Clear the search</Button>} /> : <Empty title="Every painted transformer piece is on the MTR" />}
        note={<><span>Counted to {formatDayShort(d.day)} by the papers{mtrTo ? `, to ${formatDayShort(mtrTo)} by the MTR` : ""}.</span> <span className="new-wide-only">{PAINTED_HOW.rule}</span></>} /></div>} />}
    />
  );
}
