"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, CountFilter, DataTable, Empty, Link, Loading, Notice, SidePanel, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { fixOf, type Change } from "@/components/logChange";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, lineParam } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { outsideGroups, type OutsideGroup, type OutsideRow } from "@/lib/tracking/outsideGroups";
import { OUTSIDE, OUTSIDE_LABEL } from "@/lib/tracking/rowPlaces";
import { DayTabs } from "./DayTabs";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { Choice } from "@/components/pages/strip/Choice";
import { useShown } from "@/components/pages/strip/useShown";
import type { TabCounts } from "@/components/pages/records/RecordsViews";
import { undoOf } from "@/components/pages/records/useRecords";

const LooseList = dynamic(() => import("./LooseList").then((m) => m.LooseList), { ssr: false, loading: () => <Loading rows={6} /> });
const ChangeDialog = dynamic(() => import("@/components/pages/records/ChangeForm").then((m) => m.ChangeDialog), { ssr: false });

export const OUTSIDE_SPANS = { day: "Day", week: "7 days", month: "Month" } as const;
export type OutsideSpan = keyof typeof OUTSIDE_SPANS;
const NONE = "–";
const amount = (g: { n: number; sheets: boolean }) => `${formatFigure(g.n)}${g.sheets ? " sheets" : ""}`;
const list = (xs: readonly string[], n = 2) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${formatFigure(xs.length - n)} more` : xs.join(", ")) || NONE;

/** Outside the orders (#1326, R012, ADR 0090): what the floor made over its orders, again, or for no order, over the day,
 *  seven days or the month, gathered by what was made. */
export function OutsidePage({ d, rows: all, from, span, floor, counts, canFix }: { /** Whether this person changes recorded rows. */ canFix: boolean; d: PageDay; rows: OutsideRow[]; from: string; span: OutsideSpan; floor: boolean; counts: TabCounts }) {
  const go = useGo(), [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [kind, setKind] = useAddress("kind"), [open, setOpen] = useAddress("open"), router = useRouter(), [put, setPut] = useState<Change | null>(null), [back, setBack] = useState<Change | null>(null);
  const own = all.filter((r) => (!line || r.line === line) && (d.shift === "full" || r.shift.toLowerCase() === d.shift)), groups = outsideGroups(own.filter((r) => !kind || r.kind === kind)), group = groups.find((g) => g.key === open);
  const columns: Column<OutsideGroup>[] = [
    { id: "what", header: "What was made", value: (g) => g.what, width: 210, pinned: true, cell: (g) => <span className="new-two"><b>{g.what}</b><span className="hd-muted">{list(g.units)}</span></span> },
    { id: "kind", header: "Kind", value: (g) => OUTSIDE_LABEL[g.kind], width: 145 },
    { id: "n", header: "Quantity", value: (g) => g.n, kind: "number", width: 115, cell: (g) => <b>{amount(g)}</b> },
    { id: "where", header: "Where", value: (g) => list(g.machines), width: 200, cell: (g) => <span className="new-two"><span className="new-wrap">{list(g.machines)}</span><span className="hd-muted">{list(g.stages)}</span></span> },
    { id: "line", header: "Line", value: (g) => LINE_NAME[g.line], width: 130 },
    { id: "orders", header: "Orders it is over", value: (g) => g.mos.length || null, kind: "number", width: 135, cell: (g) => (g.mos.length ? formatFigure(g.mos.length) : NONE) },
    { id: "fits", header: "Could go to", value: (g) => g.rows.find((r) => r.fits?.length)?.fits![0].bom ?? null, width: 190, cell: (g) => { const to = [...new Set(g.rows.flatMap((r) => r.fits?.slice(0, 1).map((f) => f.bom) ?? []))]; return to.length ? <b>{list(to)}</b> : g.kind === "beyond" ? <span className="hd-muted">No open order takes it</span> : NONE; } },
    { id: "days", header: "Days", value: (g) => g.days.length, kind: "number", width: 75, hidden: span === "day" },
    { id: "last", header: "Last on", value: (g) => g.days.at(-1)!, kind: "date", width: 100, hidden: span === "day", cell: (g) => formatDayShort(g.days.at(-1)!) },
    { id: "rows", header: "Rows", value: (g) => g.rows.length, kind: "number", width: 80 },
  ];
  const panel = group && (
    <SidePanel panelKey={group.key} title={group.what} sub={`${OUTSIDE_LABEL[group.kind]}, ${LINE_NAME[group.line]}: ${amount(group)}`} onClose={() => setOpen("")} steps={{ keys: groups.map((g) => g.key), now: open, onGo: setOpen }}>
      {group.kind === "beyond" ? <LooseList rows={group.rows} d={d} onPut={canFix ? (r, f) => setPut({ kind: "fix", row: r.entry!, preset: { ...fixOf(r.entry!), mo: "", ...(r.line === "TR" ? { bom: f.bom } : { bom: "", fg: f.bom }) } }) : undefined} /> : <DataTable label={`Rows of ${group.what}`} zoom={false} pageSize={50} noun={{ one: "row", other: "rows" }} rows={group.rows} rowKey={(r) => String(r.id)} columns={[
        { id: "day", header: "Day", value: (r) => r.day, kind: "date", width: 82, cell: (r) => <span className="new-two"><Link href={`/records?view=rows&day=${r.day}${r.recording === null ? "" : `&paper=${r.recording}`}&row=${r.id}`}>{formatDayShort(r.day)}</Link><span className="hd-muted">{r.shift}</span></span> },
        { id: "n", header: "Quantity", value: (r) => r.n, kind: "number", width: 88, cell: (r) => <b>{amount(r)}</b> },
        { id: "machine", header: "Where, and for what", value: (r) => r.machine || r.stage, width: 215, cell: (r) => <span className="new-two"><span>{r.machine ? `${r.machine}, ${r.stage}` : <>{r.stage} <Status tone="warning">No machine written</Status></>}</span>{r.mo && <span>Over <Link href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)}>{r.mo}</Link></span>}{r.note && <span className="hd-muted new-wrap">{r.note}</span>}</span> },
      ]} />}
    </SidePanel>
  );
  const { onShown, shown } = useShown(groups, (g) => g.key), excel = (list: OutsideGroup[]) => downloadXlsx(list.flatMap((g) => g.rows).map((r) => ({ Day: r.day, Shift: r.shift, "What was made": r.what, BoM: r.unit, Quantity: r.n, Unit: r.sheets ? "Sheets" : "Pieces", Kind: OUTSIDE_LABEL[r.kind], Stage: r.stage, Machine: r.machine, Line: LINE_NAME[r.line], Order: r.mo, Note: r.note })), `Outside the orders ${from} to ${d.day}`, "Outside the orders");
  return (
    <>
    {put && <ChangeDialog change={put} onClose={() => setPut(null)} onDone={(c) => { setBack(put === back ? null : undoOf(c)); setPut(null); router.refresh(); }} />}
    <DataPage title="Outside the orders" strip={<Strip label="Outside the orders" views={<DayTabs here="machines" records floor={floor} counts={counts} />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
          filters={<Choice label="Over" all={OUTSIDE_SPANS.day} value={span === "day" ? "" : span} onChange={(v) => go({ span: v })} options={Object.entries(OUTSIDE_SPANS).filter(([value]) => value !== "day").map(([value, label]) => ({ value, label }))} />}
          on={[line, kind, span !== "day"].filter(Boolean).length} onClear={() => { setLine(""); setKind(""); }} drops={["span"]} excel={{ run: () => excel(shown()), off: !groups.length }} />}
      table={<div className="new-list">
          {back && <Notice tone="success">The row is on its new BoM. <Button variant="quiet" onClick={() => setPut(back)}>Undo</Button></Notice>}
          <DataTable fill full phone="cards" toolbar={<CountFilter label="Kind" value={kind ? [kind] : []} onChange={(v) => setKind(v.find((x) => x !== kind) ?? "")} options={OUTSIDE.map((k) => ({ value: k, label: OUTSIDE_LABEL[k], count: own.filter((r) => r.kind === k).length }))} />} onShown={onShown} name="today-outside" label="Work outside the orders" noun={{ one: "part", other: "parts" }} columns={columns} rows={groups} rowKey={(g) => g.key} openKey={open || null} onOpen={(g) => setOpen(open === g.key ? "" : g.key)}
            empty={<Empty title="Nothing outside the orders" action={kind || line ? <Button onClick={() => { setKind(""); setLine(""); }}>Clear the filters</Button> : undefined}>{kind || line ? "Another choice has some." : "Every piece is on an order."}</Empty>}
            note={`${from === d.day ? formatDayShort(d.day) : `${formatDayShort(from)} to ${formatDayShort(d.day)}`}. Each kind counts in its own unit, so they are not added up.`} />
      </div>}
      panel={panel || undefined} />
    </>
  );
}
