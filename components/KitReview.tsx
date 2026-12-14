"use client";

import { useState } from "react";
import Link from "next/link";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "./FilterControls";
import { LinePicker } from "./LinePicker";
import { TableFrame, TableEmpty } from "./DataTable";
import { Drawer } from "./Modal";
import { Badge } from "./Badge";
import { Meter } from "./Meter";
import { partsMapHref, traceHref, trackerFindHref } from "@/lib/domain/links";
import { formatDate, formatFigure as fmt } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { KitOrder, paperReview } from "@/lib/tracking/readiness";
import { ViewTools } from "./ViewTools";

type Stage = KitOrder["stages"][number];
const nameOf = (s:Stage) => s.component + " · " + s.stage;
const limits = (s:Stage) => s.shortages.filter(p=>p.next>0).map(p=>p.part).join(", ");
const match = (text:string,q:string) => text.toLowerCase().includes(q.trim().toLowerCase());
const choices = (items:string[]) => Array.from(new Set(items)).map(value=>({value,label:value}));

export function KitReview({ orders, papers, line, quality, canEdit, trace, countedTo, account }: {
  orders: KitOrder[]; papers: ReturnType<typeof paperReview>; line:ProductLine; quality:boolean;
  canEdit:boolean; trace:boolean; countedTo:string|null; account:number;
}) {
  const [q,setQ] = useSavedFilter("kits.q");
  const [filter,setFilter] = useSavedFilter("kits.filter");
  const [month,setMonth] = useSavedFilter("kits.month");
  const [stage,setStage] = useSavedFilter("kits.stage");
  const [picked,setPicked] = useState<KitOrder|null>(null);
  const search = orders.filter(o=>(!month || o.months.includes(month)) && match([o.mo,o.bom,...o.stages.map(nameOf)].join(" "),q));
  const gaps = search.filter(o=>o.open && !o.hasMap);
  const issueTypes = choices([...orders.flatMap(o=>o.issues),...papers.map(p=>p.reason)]);
  const list = search.filter(o=>!filter || (quality ? o.issues : o.filters).includes(filter))
    .filter(o=>!stage || o.stages.some(s=>s.stage===stage))
    .sort((a,b)=>Number(b.status==="Delayed")-Number(a.status==="Delayed") || (a.due??"9").localeCompare(b.due??"9"));
  const records = papers.filter(p=>(!filter || p.reason===filter) && match([p.mo,p.bom,p.detail,p.day].join(" "),q));
  const buttons: [string,string,number][] = quality ? [
    ["No parts map","Open MOs without map",gaps.length],
    ...["Invalid map","Stage ahead","Closed below plan"].map((v):[string,string,number]=>[v,v,search.filter(o=>o.issues.includes(v)).length])
  ] : [["delayed","Delayed"],["missing","Missing parts"],["started","In progress"],["idle","Not started"],["ready","Ready to close"]]
    .map(([v,label])=>[v,label,search.filter(o=>(!stage || o.stages.some(s=>s.stage===stage)) && o.filters.includes(v)).length]);
  const clear = () => { setMonth(""); setQ(""); setStage(""); setFilter(""); };
  const count = list.length + records.length;
  const mapLink = (o:KitOrder) => canEdit && (!o.hasMap || o.issues.includes("Invalid map"))
    ? <Link prefetch={false} className="btn btn-ghost btn-sm" href={partsMapHref(line,o.bom)}>Review map</Link> : null;
  return <div className="kit-view grid min-w-0 gap-3">
    <FilterBar count={count} total={orders.length+papers.length} hasActive={!!(month||q||filter||stage)} onReset={clear}
      head={<><LinePicker mode="route"/><SearchBox settle value={q} onChange={setQ} placeholder="MO, BOM or component…"/></>}>
      {quality ? <FilterSelect label="Issue" value={filter} onChange={setFilter} options={issueTypes}/> :
        <FilterSelect label="Stage" value={stage} onChange={setStage} options={choices(orders.flatMap(o=>o.stages.map(s=>s.stage)))}/>}
      {!quality && <FilterSelect label="Plan" value={month} onChange={setMonth} options={choices(orders.flatMap(o=>o.months))}/>}
      <ViewTools account={account} line={line}/>
    </FilterBar>
    <div className="kit-stats">
      {buttons.map(([v,label,n])=><button type="button" key={v} aria-pressed={filter===v} onClick={()=>setFilter(filter===v?"":v)}>
        {label}<strong>{fmt(n)}</strong></button>)}
    </div>
    <div className="text-muted text-xs">
      {quality ? <>{new Set(gaps.map(o=>o.bom)).size} open BOMs without maps · {fmt(gaps.reduce((n,o)=>n+o.qty,0))} planned units · {fmt(gaps.reduce((n,o)=>n+Math.max(0,o.qty-o.complete),0))} remaining. Weekly-only and closed orders excluded from map gaps. Check flags before correcting a paper.</> :
        <>One open order per row. Ready and waiting refer to the component and stage shown. Select an order for all stages and piece shortages.</>}
      {countedTo && <> · Through {formatDate(countedTo)}</>}
    </div>
    {!count && <TableEmpty framed title={quality?"No matching issues":"No matching orders"} hint="Check the selected line and filters."/>}
    {!!list.length && <TableFrame card className="kit-frame">
      <table className="kit-table kit-orders"><thead><tr><th>Order / BOM</th><th>Due</th><th>Complete</th>
        {quality ? <><th>Review</th><th>Action</th></> : <><th>Limiting component</th><th>Ready</th><th>Waiting</th><th>Next unit</th></>}</tr></thead>
        <tbody>{list.map((o,i)=>{
          const s = o.stages.filter(s=>stage ? s.stage===stage : s.stage!=="Delivery").sort((a,b)=>b.waiting-a.waiting || Number(b.missing)-Number(a.missing))[0];
          return <tr key={i}><td><button className="kit-open" onClick={()=>setPicked(o)}>{o.mo || o.bom}</button><small>{o.bom}</small>
              <small className="sm:hidden">{o.due && formatDate(o.due)}</small></td>
            <td className={o.status==="Delayed" ? "text-bad-fg":""}>{o.due?formatDate(o.due):"—"}</td>
            <td>{fmt(o.complete)} / {fmt(o.qty)}<Meter value={o.complete/o.qty}/></td>
            {quality ? <><td>{o.issues.map(v=><Badge key={v} tone="warning">{v}</Badge>)}</td><td>{mapLink(o) || <button className="kit-open" onClick={()=>setPicked(o)}>Inspect</button>}</td></> :
              <><td>{s ? nameOf(s):"No production detail"}</td><td>{s?fmt(s.ready):"—"}</td><td>{s?fmt(s.waiting):"—"}</td>
                <td>{!o.hasMap ? <Badge tone="warning">No map</Badge> : s && limits(s) ? limits(s) : "—"}</td></>}
          </tr>;
        })}</tbody>
      </table></TableFrame>}
    {!!records.length && <TableFrame card className="kit-frame">
      <table className="kit-table"><thead><tr><th>Paper</th><th>Order / BOM</th><th>Check</th><th>Pieces</th><th>Details</th></tr></thead>
        <tbody>{records.map((p,i)=><tr key={i}><td><Link className="kit-open" prefetch={false} href={"/log?"+new URLSearchParams({day:p.day,q:p.mo||p.bom})}>{p.day||"Log"}</Link></td>
          <td>{p.mo || p.bom || "—"}</td><td>{p.reason}</td><td>{p.pieces??"—"}</td><td>{p.detail}</td></tr>)}</tbody></table>
    </TableFrame>}
    {picked && <Drawer label={picked.mo} onClose={()=>setPicked(null)} panelClassName="kit-panel">
      <div className="overflow-auto p-5">
        <div className="flex items-center justify-between"><strong>{picked.mo}</strong><button className="btn btn-ghost" onClick={()=>setPicked(null)}>Close</button></div>
        <p>{picked.bom} · {fmt(picked.complete)} / {fmt(picked.qty)} complete</p>
        <div className="flex flex-wrap gap-2 my-3"><Link className="btn btn-sm" href={trackerFindHref(line,picked.mo,!picked.open)}>Plan Tracker</Link>
          {trace && <Link className="btn btn-sm" href={traceHref({line,mo:picked.mo})}>Trace</Link>}{mapLink(picked)}</div>
        {!picked.hasMap && <p className="text-warn-fg">Numbered pieces cannot form units without a map. Whole components can still count.</p>}
        {picked.stages.map((s,i)=><section key={i} className="py-3 border-b border-border">
          <strong>{nameOf(s)}</strong> · {s.month}
          <p>{fmt(s.ready)} ready · {fmt(s.waiting)} waiting</p>
          {s.shortages.map((p,j)=><div key={j} className="kit-short"><span>{p.part} {p.name!==p.part&&p.name} × {p.perUnit}</span>
            <span>{p.next>0 && <b className="text-warn-fg">{fmt(p.next)} for next · </b>}{fmt(p.left)} short</span></div>)}
        </section>)}
      </div>
    </Drawer>}
  </div>;
}
