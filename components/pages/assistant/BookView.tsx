"use client";

import { useEffect, useState } from "react";
import { Dialog, Failed, Loading, Segmented } from "hadi-ui";
import type { SheetSeen } from "@/lib/domain/assistant/answer";
import { bookSeen } from "@/lib/excel/bookSeen";
import { SheetCells } from "./SheetCells";
import { TakeFile, type Taken } from "./TakeFile";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";

/** An Excel file opened in the chat, its sheets as they are, before it is downloaded or instead of it. */
export default function BookView({ title, get, drawn, onClose }: { title: string; /** The sheets whose charts the app can draw. */ drawn?: readonly SheetSeen[]; get: () => Promise<Taken | string>; onClose: () => void }) {
  const [sheets, setSheets] = useState<SheetSeen[] | string | null>(null), [at, setAt] = useState("0"), [tries, setTries] = useState(0);
  useEffect(() => {
    let on = true;
    void get().then(async (x) => (typeof x === "string" ? x : bookSeen(await x.file.arrayBuffer()))).catch(() => "It does not open here. Download it to open it in Excel.").then((x) => { if (on) setSheets(x); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when it opens, and again on Try again
  }, [tries]);
  const s = Array.isArray(sheets) ? sheets[Number(at)] : null, charts = s && drawn?.find((x) => x.name === s.name)?.drawn;
  return (
    <Dialog open wide onClose={onClose} title={title}>
      <div className="made-file">
        <TakeFile get={get} sample={["report.xlsx", XLSX_TYPE]} what={title} />
        {sheets === null ? <Loading rows={8} /> : typeof sheets === "string" ? <Failed title="The file did not open" onRetry={() => { setSheets(null); setTries((n) => n + 1); }}>{sheets}</Failed> : <>
          {sheets.length > 1 && <Segmented label="Sheet" value={at} onChange={setAt} options={sheets.map((x, i) => ({ value: String(i), label: x.name }))} />}
          {s && <SheetCells key={at} s={charts ? { ...s, drawn: charts } : s} whole />}
          {!drawn && <p className="made-file-note">Charts and drawings show in the file itself.</p>}
        </>}
      </div>
    </Dialog>
  );
}
