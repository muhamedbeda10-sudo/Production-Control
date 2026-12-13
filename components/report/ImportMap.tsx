"use client";

import { useState, useTransition } from "react";
import { pasteBomMap } from "@/app/tracker/partsMapActions";
import type { MovedMo } from "@/lib/tracking/recordingLog";

export function ImportMap({bom,saved}:{bom:string;saved:(message:string)=>void}) {
  const [data,setData]=useState("");
  const [error,setError]=useState("");
  const [busy,start]=useTransition();
  const [preview,setPreview]=useState<{sig:string;at:number;count:number;moved:MovedMo[]}|null>(null);
  function run() {
    start(async()=>{
      const r=await pasteBomMap({bom,data,confirm:preview && {sig:preview.sig,at:preview.at}});
      if(!r.ok) { setError(r.error); setPreview(null); return; }
      setError("");
      if("review" in r.data) setPreview(r.data.review);
      else saved(bom+" · "+r.data.lines+" lines imported");
    });
  }
  return <details className="p-3 border-t text-sm">
    <summary className="cursor-pointer font-semibold text-brand-ink">Import complete map from Excel</summary>
    <p className="my-2">Paste the approved rows for {bom} without headings. Use Yes or No for both flags. If no key is marked, all parts of that component are required.</p>
    <label>BOM · Component · Part # · Name · Pcs per unit · Key · Bent
      <textarea rows={5} className="ctl w-full font-mono" disabled={busy} value={data} onChange={e=>{setData(e.target.value);setPreview(null);setError("");}}/>
    </label>
    {error && <p role="alert" className="text-bad-fg">{error}</p>}
    {preview && <div role="status" className="my-2">
      <strong>{preview.count} lines · {preview.moved.length} orders affected</strong>
      {preview.moved.map((m,i)=><p key={i}>{m.mo} · {m.was.done} {m.was.status} → {m.now.done} {m.now.status}</p>)}
    </div>}
    <button type="button" className="btn btn-primary btn-sm" disabled={busy||!data.trim()} onClick={run}>
      {busy?"Checking…":preview?"Confirm complete map for "+bom:"Preview impact"}</button>
  </details>;
}
