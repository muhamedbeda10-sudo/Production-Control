"use client";

import { useState } from "react";
import { Copy, Printer } from "lucide-react";
import { Sums, Button, DataTable, Empty, Notice, PageBar, SearchInput } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDayShort } from "@/lib/domain/format";
import type { PageDay } from "@/lib/domain/pageDay";
import { PAINTED_HOW, type PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { copyPainted, PAINTED_HEADS, paintedCells, paintedColumns, paintedKey, partsWords } from "./painted";

/** Handover, first view (ADR 0134): the transformer orders painted and not on the MTR, the latest first, copied as rows
 *  for a message or a sheet. */
export function PaintedView({ rows, mtrTo, d, counts, mtr }: ViewProps & { rows: PaintedOrder[] | null; mtrTo: string | null; d: PageDay }) {
  const [q, setQ] = useAddress("q"), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), needle = q.trim().toLowerCase(), { printing, print } = usePrinting();
  const shown = paintedKey(rows ?? []).filter((o) => !needle || [o.mo, o.bom, partsWords(o)].some((x) => x.toLowerCase().includes(needle)));
  const copy = async (list: readonly PaintedOrder[]) => setMsg(await copyPainted(list));
  return (
    <DataPage
      title="Painted, not on the MTR"
      strip={<>
        <div className="new-bar"><PageBar label="Handover: views and search" views={<HandoverViews here="give" counts={counts} mtr={mtr} />} on={needle ? 1 : 0}
          filters={<div className="new-picks"><SearchInput label="Search in these orders" placeholder="Filter these orders" value={q} onChange={setQ} /></div>}
          actions={shown.length > 0 && <><Button icon={<Printer size={16} aria-hidden />} onClick={print}>Print</Button><Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy(shown)}>Copy the list</Button></>} /></div>
        {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice></div>}
      </>}
      table={<div className="new-list"><DataTable fill={!printing} full phone="cards" name="handover-painted" label="Painted, not on the MTR" noun={{ one: "order", other: "orders" }} columns={paintedColumns(d)} rows={shown} rowKey={(o) => o.key} rowTone={(o) => (o.daysLate === null ? undefined : "danger")}
        bulk={(picked) => <><Sums items={[{ label: "To give", amounts: picked.map((o) => ({ value: o.pieces, unit: "pieces" })) }]} /><Button icon={<Copy size={16} aria-hidden />} onClick={() => void copy(picked)}>Copy these</Button></>}
        onExport={(list) => void downloadXlsx(list.map((o) => Object.fromEntries(PAINTED_HEADS.map((h, i) => [h, paintedCells(o)[i]]))), `Painted, not on the MTR ${d.day}`, "To give")}
        empty={rows === null ? <Empty title="No tracking data yet">The orders show once the plans and papers are in.</Empty> : rows.length ? <Empty title="No order matches" action={<Button onClick={() => setQ("")}>Clear the search</Button>} /> : <Empty title="Every painted transformer piece is on the MTR" />}
        note={<><span>Counted to {formatDayShort(d.day)} by the papers{mtrTo ? `, to ${formatDayShort(mtrTo)} by the MTR` : ""}.</span> <span className="new-wide-only">{PAINTED_HOW.rule}</span></>} /></div>}
    />
  );
}
