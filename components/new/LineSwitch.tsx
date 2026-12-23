"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Segmented } from "hadi-next";
import { LINE_NAME } from "@/components/flow/LineLinks";
import { LINE_PARAM, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";

/** The line of a page whose line is its address (`?line=`); the day, the shift and the view go along. */
export function LineSwitch({ line }: { line: ProductLine }) {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  const pick = (l: string) => {
    const q = new URLSearchParams(sp.toString());
    q.set(LINE_PARAM, l);
    router.push(`${path}?${q}`);
  };
  return <Segmented label="Line" value={line} onChange={pick} options={PRODUCT_LINES.map((l) => ({ value: l, label: LINE_NAME[l] }))} />;
}
