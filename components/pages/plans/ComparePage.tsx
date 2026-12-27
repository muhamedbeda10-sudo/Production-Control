"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Button, DataTable, Empty, Field, PageBar, Segmented, Select, Status, Textarea, useToast, type Column } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { downloadXlsx } from "@/components/downloadXlsx";
import { QuietHead } from "@/components/pages/QuietHead";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { againstOf, compareList, diffText, monthsOf, planIndex, readList, type Against, type DiffKind, type DiffRow, type PlanOrderRow } from "@/lib/domain/planCompare";

const NONE = "–", OPEN = "open";
const KIND: Record<DiffKind, string> = { missing: "In their list, not in our plans", cancelled: "In their list, cancelled here", line: "In their list, on another line here", qty: "Different quantity", ours: "In our plan, not in their list", same: "The same" };
/** The list as it was left: an order opened from it and Back does not ask for the paste again. */
let kept: { text: string; picked: Against | null; qty: number | undefined } = { text: "", picked: null, qty: undefined };
const remember = (list: typeof kept) => { kept = list; };
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

/** Plans, Compare with a list (#1325): a list somebody sent, pasted, beside the plan in the app: what is only there, only
 *  here, and what differs. It changes nothing; a plan is changed by its file. */
export function ComparePage({ orders, lines, d }: { orders: PlanOrderRow[]; lines: readonly ProductLine[]; d: PageDay }) {
  const [{ text, picked, qty }, keep] = useState(kept), toast = useToast();
  const set = (change: Partial<typeof kept>) => { const next = { text, picked, qty, ...change }; remember(next); keep(next); }, pick = (to: Against) => set({ picked: to });
  // a long list is read after the keys are on screen
  const said = useDeferredValue(text), { index, list } = useMemo(() => { const x = planIndex(orders); return { index: x, list: readList(said, x, qty) }; }, [orders, said, qty]);
  const fits = useMemo(() => againstOf(list.rows, index), [list, index]);
  const against = picked ?? fits ?? { line: lines[0], month: "" }, months = [...monthsOf(orders, against.line)].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a));
  const rows = useMemo(() => (list.rows.length ? compareList(list.rows, index, { line: against.line, month: against.month }) : []), [list, index, against.line, against.month]);
  const boms = useMemo(() => new Map(orders.map((o) => [`${o.line}|${o.mo}`, o.bom ?? ""])), [orders]);
  const differ = rows.filter((r) => r.kind !== "same"), same = rows.length - differ.length;
  const copy = () => void navigator.clipboard.writeText(diffText(rows)).then(() => toast(`${some(differ.length, "difference")} copied`), () => toast("Not copied: the browser refused the clipboard"));
  return (
    <Page>
      <QuietHead>Compare a list you were sent with our plans</QuietHead>
      <PageBar label="Plans: views" views={<PlansTabs here="compare" d={d} week={lines.includes("TR")} />}
        actions={<>
          <Button icon={<Copy size={16} aria-hidden />} disabled={!differ.length} onClick={copy}>Copy the differences</Button>
          <Button className="new-wide-only" icon={<Download size={16} aria-hidden />} disabled={!rows.length} onClick={() => void downloadXlsx(rows.map((r) => ({ Order: r.mo, State: KIND[r.kind], "Their list": r.theirs ?? "", "In the app": r.ours ?? "", Difference: r.words })), `Plan against a list ${d.day}`, "Compared")}>Excel</Button>
        </>} />
      <div className="new-today">
        <Field label="Their list" hint="It is only read: nothing in the plans changes. Copy the cells from Excel or the message, the heads too. It needs the order numbers; with a quantity column the quantities are compared as well."><Textarea dir="auto" rows={7} value={text} onChange={(e) => set({ text: e.target.value, qty: undefined, ...(e.target.value.trim() ? {} : { picked: null }) })} /></Field>
        {list.rows.length > 0 && <>
          <div className="new-picks">
            <span>Read {some(list.rows.length, "order")}{list.unread > 0 && `; ${some(list.unread, "line")} with no order number left out`}{list.columns.length ? "; the quantity from" : "; no quantity in it"}</span>
            {list.columns.length > 0 && <Select aria-label="The quantity's column" value={String(list.qtyAt ?? -1)} onChange={(e) => set({ qty: Number(e.target.value) })} options={[...list.columns.map((c) => ({ value: String(c.at), label: c.name })), { value: "-1", label: "No column" }]} />}
            <span>Against</span>
            {lines.length > 1 && <Segmented label="Line" value={against.line} onChange={(v) => { const line = lines.find((l) => l === v)!; pick(fits?.line === line ? fits : { line, month: "" }); }} options={lines.map((l) => ({ value: l, label: LINE_NAME[l] }))} />}
            <Select aria-label="Plan" value={against.month || OPEN} onChange={(e) => pick({ line: against.line, month: e.target.value === OPEN ? "" : e.target.value })} options={[...months.map((m) => ({ value: m, label: `Plan of ${m}` })), { value: OPEN, label: "Every open order" }]} />
          </div>
          <DataTable label="Their list and our plan" zoom={false} phone="cards" noun={{ one: "order", other: "orders" }} columns={columns(d, boms)} rows={rows} rowKey={(r) => `${r.kind}|${r.key}`}
            groupBy={{ key: (r) => r.kind, closed: (k) => k === "same", head: (k) => <b>{KIND[k as DiffKind]}: {formatFigure(rows.filter((r) => r.kind === k).length)}</b> }}
            note={differ.length ? `${some(differ.length, "order")} differ${differ.length === 1 ? "s" : ""}, ${formatFigure(same)} the same.` : `All ${formatFigure(same)} are the same.`} />
        </>}
        {said.trim() && !list.rows.length && <Empty title="No order number was found in it">An order number reads like 48311 or PF01/MO/48311-002.</Empty>}
      </div>
    </Page>
  );
}

function columns(d: PageDay, boms: ReadonlyMap<string, string>): Column<DiffRow>[] {
  return [
    { id: "mo", header: "BoM", value: (r) => orderWords(boms.get(`${r.line}|${r.mo}`) ?? "", r.mo), width: 215, pinned: true, cell: (r) => <OrderName bom={boms.get(`${r.line}|${r.mo}`) ?? ""} mo={r.mo} line={r.line ?? undefined} href={r.line ? dayHref(traceHref({ mo: r.mo, line: r.line }), d) : undefined} /> },
    { id: "theirs", header: "Their list", value: (r) => r.theirs, kind: "number", width: 110, cell: (r) => (r.theirs === null ? NONE : formatFigure(r.theirs)) },
    { id: "ours", header: "In the app", value: (r) => r.ours, kind: "number", width: 110, cell: (r) => (r.ours === null ? NONE : formatFigure(r.ours)) },
    { id: "words", header: "What differs", value: (r) => r.words, width: 380, cell: (r) => (r.kind === "same" ? r.words : <Status tone={r.kind === "ours" ? "neutral" : "warning"}><span className="plan-words">{r.words}</span></Status>) },
  ];
}
