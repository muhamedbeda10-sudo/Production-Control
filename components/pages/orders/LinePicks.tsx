"use client";

import { useMemo } from "react";
import { Choices, useBoms, useChoices } from "@/components/pages/strip/Choice";
import { LineFilter } from "@/components/pages/strip/Strip";
import { useAddress } from "@/components/pages/useAddress";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { callTypes, type CallRow } from "@/lib/domain/orderCalls";

/** The line, the BoMs and the types that narrow a list of Orders, kept in the address: what is picked (`type` = the BoMs
 *  and the types in one word), the rows left, and the
 *  filters themselves for the strip. */
export function useLinePicks<T extends Pick<CallRow, "line" | "type" | "bom">>(all: readonly T[], lines: readonly ProductLine[]) {
  const [lineRaw, setLine] = useAddress("line"), named = lineParam(lineRaw), line = named && lines.includes(named) ? named : null, shown = useMemo(() => (line ? [line] : lines), [line, lines]);
  // a type of another line, or one no order has any more, is no filter
  const options = callTypes(all, shown), [types, setTypes] = useChoices("type", options.map((t) => t.value));
  const bom = useBoms(useMemo(() => all.filter((r) => shown.includes(r.line)), [all, shown])), key = [...types, ...bom.boms].join(",");
  const rows = useMemo(() => all.filter((r) => shown.includes(r.line) && (!types.length || types.includes(`${r.line}|${r.type}`)) && bom.holds(r)), [all, shown, key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` is the two lists, which are new at each drawing
  return {
    line, shown, type: key, rows, on: (line ? 1 : 0) + (types.length ? 1 : 0) + (bom.boms.length ? 1 : 0), clear: () => { setLine(""); setTypes([]); bom.clear(); },
    pickLine: <LineFilter value={line ?? ""} lines={lines} onPick={(l) => { setLine(l); setTypes([]); bom.clear(); }} />,
    pickType: <>{bom.pick}<Choices label="Type" value={types} options={options} onChange={setTypes} /></>,
  };
}
