"use client";

import { Badge, Status, type Column } from "hadi-ui";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { itemLabel } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";

// The painted orders Area 2 has not taken, as the Orders page's group and the list opened from it both draw them.

/** An order of two plan months is two rows of one name. */
export type PaintedRow = PaintedOrder & { key: string };
export const paintedKey = (rows: readonly PaintedOrder[]): PaintedRow[] => rows.map((o, i) => ({ ...o, key: `${o.mo}|${o.bom}|${i}` }));

const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
export const partsWords = (o: PaintedOrder) => o.parts.map((p) => `${itemLabel(p.item)} ${p.qty}`).join(", ");
export const PAINTED_HEADS = ["Order", "BoM", "Painted, still in our area", "Pieces", "Late (days)"] as const;
export const paintedCells = (o: PaintedOrder) => [o.mo, o.bom, partsWords(o), o.pieces, o.daysLate ?? ""];

/** The list as rows for a message or a sheet; what to tell the person after. */
export async function copyPainted(list: readonly PaintedOrder[]): Promise<{ ok: boolean; text: string }> {
  try { await navigator.clipboard.writeText([PAINTED_HEADS.join("\t"), ...list.map((o) => paintedCells(o).join("\t"))].join("\n")); return { ok: true, text: `${some(list.length, "order")} copied.` }; }
  catch { return { ok: false, text: "The browser refused the copy. Allow the clipboard for this site and try again." }; }
}

export const paintedColumns = (d: PageDay): Column<PaintedRow>[] => [
  { id: "mo", header: "BoM", value: (o) => orderWords(o.bom, o.mo), width: 190, pinned: true, cell: (o) => <OrderName bom={o.bom} mo={o.mo} href={dayHref(traceHref({ mo: o.mo, line: "TR" }), d)} /> },
  { id: "late", header: "Late", value: (o) => o.daysLate, kind: "number", width: 110, cell: (o) => (o.daysLate === null ? "–" : <Status tone="danger">{some(o.daysLate, "day")}</Status>) },
  { id: "parts", header: "Painted, still in our area", value: partsWords, width: 420, cell: (o) => <span className="new-answers">{o.parts.map((p) => <Badge key={p.item}>{itemLabel(p.item)} {formatFigure(p.qty)}</Badge>)}</span> },
  { id: "pieces", header: "Pieces", value: (o) => o.pieces, kind: "number", width: 100, total: "sum", cell: (o) => <b>{formatFigure(o.pieces)}</b> },
];
