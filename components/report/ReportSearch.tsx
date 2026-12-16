"use client";

import { useSearchParams } from "next/navigation";
import { SearchBox, setAddressParam } from "@/components/FilterControls";

/** A report's one search (#900): its words in the address, which every table of the report with search fields reads. */
export function ReportSearch({ param, title }: { param: string; title?: string }) {
  const sp = useSearchParams();
  return <SearchBox value={sp.get(param) ?? ""} onChange={(v) => setAddressParam(param, v)} placeholder={title ?? "Search an MO, SOI, FG, BoM, part or machine…"} wide settle />;
}
