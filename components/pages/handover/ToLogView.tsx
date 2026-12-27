"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sums, Button, DataTable, Empty, Notice, useConfirm, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { addFromPlanTracker, undoLogged } from "@/app/handover/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDate, formatDateTime, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, lineParam, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { CLOSING_FROM, closingKey, TO_LOG_HOW, type ClosingWait } from "@/lib/tracking/closingFeed";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";

/** The last logging of this visit, so Undo stands also after another page was opened; the server takes off only what nobody worked on. */
const LAST = "handover-last-logged";
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
const keyOf = (w: ClosingWait) => closingKey(w.mo, w.item, w.month);
const sums = (ws: readonly ClosingWait[]) => `${some(ws.length, "row")}, ${some(new Set(ws.map((w) => w.mo)).size, "order")}, ${some(ws.reduce((n, w) => n + w.waiting, 0), "piece")}`;

/** Handover, To log: what is finished and not on the closing log yet, logged all together or the ticked rows, after its
 *  counts are read; taken back with Undo while nobody worked on it. */
export function ToLogView({ rows, d, can, counts, mtr }: ViewProps & { rows: ClosingWait[]; d: PageDay; /** the lines this person may log */ can: Record<ProductLine, boolean> }) {
  const router = useRouter(), [confirm, dialog] = useConfirm(), [pending, start] = useTransition();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, setQ] = useAddress("q"), needle = q.trim().toLowerCase();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [logged, setLogged] = useState<readonly number[]>([]), { printing } = usePrinting();
  useEffect(() => {
    try {
      const last = JSON.parse(sessionStorage.getItem(LAST) ?? "null") as { ids: number[]; at: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's own store, read once it is there
      if (last?.ids.length) { setLogged(last.ids); setMsg({ ok: true, text: `The last logging: ${some(last.ids.length, "row")}, ${formatDateTime(last.at)}.` }); }
    } catch { /* no store: Undo stands on this page only */ }
  }, []);
  const remember = (ids: readonly number[]) => { setLogged(ids); try { if (ids.length) sessionStorage.setItem(LAST, JSON.stringify({ ids, at: new Date().toISOString() })); else sessionStorage.removeItem(LAST); } catch { /* as above */ } };
  const shown = rows.filter((w) => (!line || w.line === line) && (!needle || [w.mo, w.bom, w.product, w.soi ?? "", w.month].some((x) => x.toLowerCase().includes(needle)))), able = shown.filter((w) => can[w.line]);

  const { onShown, shown: inView } = useShown(shown, keyOf), excel = (list: ClosingWait[]) => downloadXlsx(list.map((w) => ({ Order: w.mo, BoM: w.bom, Line: LINE_NAME[w.line], Component: w.product, "Plan month": w.month, "Finished since": w.since, "On the log": w.onLog, "To log": w.waiting })), "Finished, not logged", "To log");
  const send = (work: () => Promise<void>, failed: string) => start(async () => { try { await work(); } catch { setMsg({ ok: false, text: failed }); } });
  const log = async (list: readonly ClosingWait[], done?: () => void) => {
    const mine = list.filter((w) => can[w.line]), by = PRODUCT_LINES.map((l) => ({ l, ws: mine.filter((w) => w.line === l) })).filter((x) => x.ws.length);
    if (!mine.length || !(await confirm({ title: `Log ${some(mine.length, "row")}?`, confirm: `Log ${formatFigure(mine.length)}`, body: <><p><b>{sums(mine)}</b> go on the closing log.</p>{by.length > 1 && <ul>{by.map(({ l, ws }) => <li key={l}>{LINE_NAME[l]}: {sums(ws)}</li>)}</ul>}</> }))) return;
    send(async () => {
      const fd = new FormData();
      fd.set("keys", mine.map(keyOf).join(","));
      const r = await addFromPlanTracker(fd);
      setMsg(r.ok ? { ok: true, text: r.data.added.length ? `${some(r.data.added.length, "row")} logged. Type each one's ERP number once it is printed.` : "The log holds them already." } : { ok: false, text: r.error });
      if (r.ok) { remember(r.data.added); done?.(); router.refresh(); }
    }, "The answer did not come back: refresh the page to see whether they were logged.");
  };
  const undo = () => send(async () => {
    const fd = new FormData();
    fd.set("ids", logged.join(","));
    const r = await undoLogged(fd);
    setMsg(r.ok ? { ok: true, text: `${some(r.data.undone, "row")} taken off the log.${r.data.undone < logged.length ? " The others were worked on since, so they stay." : ""}` } : { ok: false, text: r.error });
    remember([]);
    router.refresh();
  }, "The answer did not come back: refresh the page to see whether they were taken off.");

  const columns: Column<ClosingWait>[] = [
    { id: "mo", header: "BoM", value: (w) => orderWords(w.bom, w.mo), width: 190, pinned: true, cell: (w) => <OrderName bom={w.bom} mo={w.mo} href={dayHref(traceHref({ mo: w.mo, line: w.line }), d)} /> },
    { id: "line", header: "Line", value: (w) => LINE_NAME[w.line], width: 130, hidden: line !== "" },
    { id: "part", header: "Component", value: (w) => w.product, width: 150 },
    { id: "month", header: "Plan month", value: (w) => w.month || null, width: 140 },
    { id: "since", header: `Finished since ${formatDate(CLOSING_FROM)}`, value: (w) => w.since, kind: "number", width: 170 },
    { id: "log", header: "On the log", value: (w) => w.onLog, kind: "number", width: 105 },
    { id: "qty", header: "To log", value: (w) => w.waiting, kind: "number", width: 95, total: "sum", cell: (w) => <b>{formatFigure(w.waiting)}</b> },
  ];
  const lanes: Lane[] = [...Map.groupBy(shown, (w) => w.product)].map(([product, ws]): Lane => ({ key: product, title: product, n: ws.reduce((n, w) => n + w.waiting, 0), cards: [...ws].sort((a, b) => b.waiting - a.waiting).map((w) => ({
    key: keyOf(w), bom: w.bom, mo: w.mo, line: w.line, href: dayHref(traceHref({ mo: w.mo, line: w.line }), d), n: w.waiting, word: "to log", part: w.since ? w.onLog / w.since : undefined, tone: "warn" as const, says: `${formatFigure(w.onLog)} of ${formatFigure(w.since)} logged` })) })).sort((a, b) => b.n! - a.n!);
  return (
    <>
      {dialog}
      <DataPage
        title="Finished, not logged"
        strip={<>
          <Strip label="Handover" views={<OrdersTabs here="handover" d={d} />} sub={<HandoverViews here="tolog" counts={counts} mtr={mtr} />} line={<LineFilter value={line} onPick={setLine} />}
            find={{ label: "Search in these rows", placeholder: "BoM or order", value: q, onChange: setQ }} on={(line ? 1 : 0) + (needle ? 1 : 0)} onClear={() => { setLine(""); setQ(""); }}
            actions={able.length > 0 && <Button variant="main" busy={pending} onClick={() => void log(able)}>Log all {formatFigure(able.length)}</Button>}
            excel={{ run: () => excel(inView()), off: !shown.length }} />
          {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}{msg.ok && logged.length > 0 && <> <Button disabled={pending} onClick={undo}>Undo</Button></>}</Notice></div>}
        </>}
        table={<DrawnFirst name="handover.tolog" plain={printing || !shown.length} question="What is finished and not on the closing log?" drawing={<Lanes label="Finished, by component" lanes={lanes} />} table={<div className="new-list"><DataTable onShown={onShown} fill={!printing} full phone="cards" name="handover-to-log" label="Finished, not logged" noun={{ one: "row", other: "rows" }} columns={columns} rows={shown} rowKey={keyOf}
          bulk={PRODUCT_LINES.some((l) => can[l]) ? (picked, clear) => <><Sums items={[{ label: "To log", amounts: picked.map((w) => ({ value: w.waiting, unit: "pieces" })) }]} /><Button variant="main" disabled={pending || !picked.some((w) => can[w.line])} onClick={() => void log(picked, clear)}>Log these</Button></> : undefined}
          empty={rows.length ? <Empty title="No row matches" action={<Button onClick={() => { setLine(""); setQ(""); }}>Clear the filters</Button>} /> : <Empty title="Everything finished is logged">A transformer component shows here once the MTR has it, a panel or a meter box once it is painted.</Empty>}
          note={TO_LOG_HOW.counts} /></div>} />}
      />
    </>
  );
}
