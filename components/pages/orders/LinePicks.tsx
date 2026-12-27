"use client";

import { useMemo } from "react";
import { Segmented, Select, useMedia } from "hadi-ui";
import { useAddress } from "@/components/pages/useAddress";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, lineParam, type ProductLine } from "@/lib/domain/lines";
import { callTypes, type CallRow } from "@/lib/domain/orderCalls";

/** The line and the type that narrow a list of Orders, kept in the address: what is picked, the rows left, and the picks
 *  themselves for the bar. */
export function useLinePicks<T extends Pick<CallRow, "line" | "type">>(all: readonly T[], lines: readonly ProductLine[]) {
  const [lineRaw, setLine] = useAddress("line"), [typeRaw, setType] = useAddress("type"), short = useMedia("(max-width: 1599px)");
  const named = lineParam(lineRaw), line = named && lines.includes(named) ? named : null, shown = line ? [line] : lines, types = callTypes(all, shown);
  // a type of another line, or one no order has any more, is no filter
  const type = types.some((t) => t.value === typeRaw) ? typeRaw : "";
  const rows = useMemo(() => all.filter((r) => (line ? r.line === line : lines.includes(r.line)) && (!type || `${r.line}|${r.type}` === type)), [all, lines, line, type]);
  const picks = <>
    {lines.length > 1 && <Segmented label="Line" value={line ?? "all"} onChange={(v) => { setLine(v === "all" ? "" : v); setType(""); }} options={[{ value: "all", label: "All lines" }, ...lines.map((l) => ({ value: l, label: short ? l : LINE_NAME[l] }))]} />}
    <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} placeholder="Every type" options={types.map((t) => ({ value: t.value, label: `${t.label} (${formatFigure(t.count)})` }))} />
  </>;
  return { line, shown, type, rows, picks };
}
