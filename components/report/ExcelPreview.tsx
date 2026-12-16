"use client";

import { useEffect, useState } from "react";
import { Segmented } from "@/components/primitives";
import { TableEmpty } from "@/components/DataTable";
import { SheetGrid } from "@/components/SheetGrid";
import type { SheetPreview } from "@/lib/domain/sheetPreview";

/** A report's kept Excel file, sheet by sheet (#953): the tab row is the file's sheets, each read from the server when
 *  it is opened (app/api/reports/file/[file]/sheet/[n]). */
export function ExcelPreview({ file, sheets }: { file: string; sheets: readonly string[] }) {
  const [at, setAt] = useState(0);
  const [got, setGot] = useState<Record<number, SheetPreview | { error: string }>>({});
  useEffect(() => {
    if (got[at]) return;
    let live = true;
    fetch(`/api/reports/file/${file}/sheet/${at}`).then((r) => r.json() as Promise<SheetPreview | { error: string }>)
      .catch(() => ({ error: "The sheet could not be loaded: download the file to open it." }))
      .then((d) => { if (live) setGot((g) => ({ ...g, [at]: d })); });
    return () => { live = false; };
  }, [file, at, got]);
  const s = got[at];
  return (
    <>
      {sheets.length > 1 && <Segmented tabs label="The file's sheets" value={String(at)} onChange={(v) => setAt(Number(v))} options={sheets.map((n, i) => ({ value: String(i), label: n }))} />}
      {!s ? <p className="text-muted text-center py-8">Reading {sheets[at]}…</p>
        : "error" in s ? <TableEmpty framed title="The sheet is not shown here" hint={s.error} />
        : <SheetGrid sheet={s} />}
    </>
  );
}
