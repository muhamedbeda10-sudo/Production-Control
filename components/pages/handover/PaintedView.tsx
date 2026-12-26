"use client";

import { useMemo, useState } from "react";
import { Copy, Printer } from "lucide-react";
import { Sums, Badge, Button, DataTable, Empty, Link, Notice, PageBar, SearchInput, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress } from "@/components/pages/useAddress";
import { TellStory } from "@/components/pages/helpers";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { itemLabel } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { PAINTED_HOW, type PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { handoverStory } from "@/lib/tracking/pageStories";
import { HandoverViews, type ViewProps } from "./HandoverViews";

const NONE = "–";
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
const partsWords = (o: PaintedOrder) => o.parts.map((p) => `${itemLabel(p.item)} ${p.qty}`).join(", ");
const HEADS = ["Order", "BoM", "Painted, still in our area", "Pieces", "Late (days)"] as const;
const cells = (o: PaintedOrder) => [o.mo, o.bom, partsWords(o), o.pieces, o.daysLate ?? ""];

/** Handover, first view (ADR 0134): the transformer orders painted and not on the MTR, the latest first, copied as rows
 *  for a message or a sheet. */
export function PaintedView({ rows, mtrTo, d, counts, mtr }: ViewProps & { rows: PaintedOrder[] | null; mtrTo: string | null; d: PageDay }) {
  const [q, setQ] = useAddress("q"), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), needle = q.trim().toLowerCase(), { printing, print } = usePrinting();
  // an order of two plan months is two rows of one name
  const shown = (rows ?? []).map((o, i) => ({ ...o, key: `${o.mo}|${o.bom}|${i}` })).filter((o) => !needle || [o.mo, o.bom, partsWords(o)].some((x) => x.toLowerCase().includes(needle)));
  const copy = async (list: readonly PaintedOrder[]) => {
    try { await navigator.clipboard.writeText([HEADS.join("\t"), ...list.map((o) => cells(o).join("\t"))].join("\n")); setMsg({ ok: true, text: `${some(list.length, "order")} copied.` }); }
    catch { setMsg({ ok: false, text: "The browser refused the copy. Allow the clipboard for this site and try again." }); }
  };
  const story = useMemo(() => rows && handoverStory(rows, counts.tolog, (mo) => dayHref(traceHref({ mo, line: "TR" }), d), dayHref("/handover?step=tolog", d)), [rows, counts.tolog, d]);
  const columns: Column<(typeof shown)[number]>[] = [
    { id: "mo", header: "Order", value: (o) => o.mo, width: 190, pinned: true, cell: (o) => <span className="new-two"><Link href={dayHref(traceHref({ mo: o.mo, line: "TR" }), d)}><b>{o.mo}</b></Link><span className="hd-muted">{o.bom}</span></span> },
    { id: "late", header: "Late", value: (o) => o.daysLate, kind: "number", width: 110, cell: (o) => (o.daysLate === null ? NONE : <Status tone="danger">{some(o.daysLate, "day")}</Status>) },
    { id: "parts", header: "Painted, still in our area", value: partsWords, width: 420, cell: (o) => <span className="new-answers">{o.parts.map((p) => <Badge key={p.item}>{itemLabel(p.item)} {formatFigure(p.qty)}</Badge>)}</span> },
    { id: "pieces", header: "Pieces", value: (o) => o.pieces, kind: "number", width: 100, total: "sum", cell: (o) => <b>{formatFigure(o.pieces)}</b> },
  ];
  return (
    <DataPage
      title="Painted, not on the MTR"
      strip={<>
        {story && <TellStory page="handover" story={story} />}
        <div className="new-bar"><PageBar label="Handover: views and search" views={<HandoverViews here="give" counts={counts} mtr={mtr} />} on={needle ? 1 : 0}
          filters={<div className="new-picks"><SearchInput label="Search in these orders" placeholder="Filter these orders" value={q} onChange={setQ} /></div>}
          actions={shown.length > 0 && <><Button icon={<Printer size={16} aria-hidden />} onClick={print}>Print</Button><Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy(shown)}>Copy the list</Button></>} /></div>
        {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice></div>}
      </>}
      table={<div className="new-list"><DataTable fill={!printing} full phone="cards" name="handover-painted" label="Painted, not on the MTR" noun={{ one: "order", other: "orders" }} columns={columns} rows={shown} rowKey={(o) => o.key} rowTone={(o) => (o.daysLate === null ? undefined : "danger")}
        bulk={(picked) => <><Sums items={[{ label: "To give", amounts: picked.map((o) => ({ value: o.pieces, unit: "pieces" })) }]} /><Button icon={<Copy size={16} aria-hidden />} onClick={() => void copy(picked)}>Copy these</Button></>}
        onExport={(list) => void downloadXlsx(list.map((o) => Object.fromEntries(HEADS.map((h, i) => [h, cells(o)[i]]))), `Painted, not on the MTR ${d.day}`, "To give")}
        empty={rows === null ? <Empty title="No tracking data yet">The orders show once the plans and papers are in.</Empty> : rows.length ? <Empty title="No order matches" action={<Button onClick={() => setQ("")}>Clear the search</Button>} /> : <Empty title="Every painted transformer piece is on the MTR" />}
        note={<><span>Counted to {formatDayShort(d.day)} by the papers{mtrTo ? `, to ${formatDayShort(mtrTo)} by the MTR` : ""}.</span> <span className="new-wide-only">{PAINTED_HOW.rule}</span></>} /></div>}
    />
  );
}
