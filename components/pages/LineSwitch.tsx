"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LineFilter } from "@/components/pages/strip/Strip";
import { LINE_PARAM, type ProductLine } from "@/lib/domain/lines";

/** The line of a page whose line is its address (`?line=`); the day, the shift and the view go along. */
export function LineSwitch({ line }: { line: ProductLine }) {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  const pick = (l: string) => {
    const q = new URLSearchParams(sp.toString());
    q.set(LINE_PARAM, l);
    // a BoM, a size, a reason and a week are of the line that was open
    for (const own of ["boms", "kind", "why", "week"]) q.delete(own);
    router.push(`${path}?${q}`);
  };
  return <LineFilter value={line} all={false} onPick={pick} />;
}
