"use client";

import { Segmented } from "hadi-ui";
import { useGo } from "@/components/pages/useAddress";

/** All rows, as rows or by BoM: the same papers, read two ways. */
export function RowsOrTree({ tree }: { tree: boolean }) {
  const go = useGo();
  return <Segmented label="Read the rows" value={tree ? "bom" : "rows"} onChange={(v) => go({ view: "rows", as: v === "bom" ? "bom" : "", bom: "" })} options={[{ value: "rows", label: "Rows" }, { value: "bom", label: "By BoM" }]} />;
}
