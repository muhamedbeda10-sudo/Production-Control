"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bookmark, Trash2 } from "lucide-react";
import { Drawer } from "./Modal";
import type { ProductLine } from "@/lib/domain/lines";
import { QUICK_STATUSES, isQuickStatus, matchesQuickStatus } from "@/lib/domain/trackerFocus";

export const quickStatuses = QUICK_STATUSES.map((s) => ({ ...s }));
export type FocusProps = { account?:number; focus?:Record<string,string[]> };
export const inFocus = isQuickStatus;
/** An order's row under the Status filter and the Departments picked (lib/domain/trackerFocus.ts). */
export function matchesFocus(row:{mo:string;bom:string;months:string[]},focus:FocusProps["focus"],status:string,depts:readonly string[]=[]) {
  return matchesQuickStatus(isQuickStatus(status) ? focus?.[JSON.stringify([row.mo,row.bom,row.months])] : [],status,depts);
}

type Saved = { name:string; search:string };
function read(key:string):Saved[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(value)) return value.filter(v=>typeof v?.name==="string" && typeof v.search==="string");
  } catch { /* storage may be disabled */ }
  return [];
}
export function ViewTools({account,line}:{account:number;line:ProductLine}) {
  const path = usePathname();
  const key = "production.views."+account+"."+line+path;
  const router = useRouter();
  const [views,setViews] = useState<Saved[] | null>(null);
  const [name,setName] = useState("");
  const [error,setError] = useState("");
  function save(next:Saved[]) {
    try { localStorage.setItem(key,JSON.stringify(next)); setViews(next); setName(""); setError(""); }
    catch { setError("Browser storage unavailable"); }
  }
  function address(search:string) {
    const old = new URLSearchParams(search);
    const params = new URLSearchParams({line});
    for (const k of ["q","status","month","week","stage","product","hideDone","nomap","closed","filter"])
      if (old.get(k)) params.set(k,old.get(k)!);
    if (path==="/tracker") params.set("view","monthly");
    return params.toString();
  }
  return <><button type="button" className="btn btn-sm btn-ghost" title="Saved filters and row density" aria-label="Saved filters and row density"
    onClick={()=>setViews(read(key))}><Bookmark size={15}/></button>
    {views && <Drawer label="Saved filters" onClose={()=>setViews(null)} panelClassName="kit-panel">
      <div className="p-5 grid gap-4 content-start overflow-auto">
        <div className="flex justify-between items-center"><strong>Saved filters · {line}</strong><button className="btn btn-sm" onClick={()=>setViews(null)}>Close</button></div>
        <p className="text-xs text-muted">Keep the current filters on this browser for your account.</p>
        <div className="flex gap-2"><input type="text" className="ctl min-w-0 flex-1" aria-label="Filter name" placeholder="Filter name" maxLength={50} value={name} onChange={e=>setName(e.target.value)}/>
          <button className="btn btn-primary" disabled={!name.trim() || views.some(v=>v.name===name.trim())}
            onClick={()=>save([...views,{name:name.trim(),search:address(window.location.search)}])}>Save</button></div>
        {error && <p role="alert">{error}</p>}
        {views.map(v=><div key={v.name} className="flex justify-between">
          <button className="kit-open" onClick={()=>{setViews(null);router.push(path+"?"+address(v.search));}}>{v.name}</button>
          <button aria-label={"Remove "+v.name} onClick={()=>save(views.filter(x=>x!==v))}><Trash2 size={15}/></button></div>)}
        <strong>Row density</strong><div className="flex gap-2">{["Compact","Comfortable"].map(d=>
          <button key={d} className="btn btn-sm" onClick={()=>{document.documentElement.dataset.rows=d;setViews(null);}}>{d}</button>)}</div>
      </div>
    </Drawer>}</>;
}
