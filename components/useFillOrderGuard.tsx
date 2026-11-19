"use client";

import type { ReactNode } from "react";
import { useConfirm } from "@/components/DataTable";
import { aheadWords, type Ahead } from "@/lib/domain/groupSpread";

type Recorded = { ok: boolean; error?: string; outOfOrder?: Ahead[] };

/** Records through `action`; when the server stops it because MOs of the
 *  same BOM come first in the fill order (`outOfOrder`), asks the person and,
 *  on yes, sends it again with `outOfOrder=1` — the row then notes it in the
 *  Daily log. A "no" hands back the server's refusal untouched. Render the
 *  returned dialog once in the component. */
export function useFillOrderGuard(): [<R extends Recorded>(action: (fd: FormData) => Promise<R>, fd: FormData) => Promise<R>, ReactNode] {
  const [confirmIt, dialog] = useConfirm();
  async function record<R extends Recorded>(action: (fd: FormData) => Promise<R>, fd: FormData): Promise<R> {
    const res = await action(fd);
    const ahead = res.outOfOrder;
    if (res.ok || !ahead?.length) return res;
    const mo = String(fd.get("mo") ?? "");
    const bom = String(fd.get("bom") ?? "");
    const ok = await confirmIt({
      title: `${ahead.length === 1 ? ahead[0].mo : `${ahead.length} MOs`} of ${bom} come${ahead.length === 1 ? "s" : ""} before ${mo}`,
      body: <>The fill order (the weekly plan&apos;s first, then the monthly sheet&apos;s rows) puts {ahead.length === 1 ? "it" : "them"} ahead with room left. Recording on {mo} anyway notes it in the Daily log; to fill them in order, record on the BOM&apos;s merged row instead.</>,
      items: ahead.map(aheadWords),
      confirmLabel: `Record on ${mo} anyway`,
    });
    if (!ok) return { ...res, error: `Not recorded — ${ahead.length === 1 ? ahead[0].mo : `${ahead.length} MOs`} of ${bom} come${ahead.length === 1 ? "s" : ""} first.` };
    fd.set("outOfOrder", "1");
    return action(fd);
  }
  return [record, dialog];
}
