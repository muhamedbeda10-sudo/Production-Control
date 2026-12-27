"use client";

import { DrawnAsk } from "@/components/pages/DrawnFirst";
import { useGo } from "@/components/pages/useAddress";
import { ROWS_VIEW_COOKIE } from "@/lib/domain/opened";
import { formatDayShort } from "@/lib/domain/format";

/** All rows, drawn by BoM or as the table: the same papers, read two ways. The server draws one or the other, so the
 *  choice is kept where it reads it: the day opens on the one chosen last. */
export function RowsOrTree({ tree, day }: { tree: boolean; day: string }) {
  const go = useGo();
  return <DrawnAsk question={`What was recorded on ${formatDayShort(day)}, and for which BoM?`} view={tree ? "drawing" : "table"}
    onView={(v) => { document.cookie = `${ROWS_VIEW_COOKIE}=${v}; path=/; Max-Age=31536000; SameSite=Lax`; go({ view: "rows", as: v === "drawing" ? "bom" : "rows", bom: "" }); }} />;
}
