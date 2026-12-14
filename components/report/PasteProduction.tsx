"use client";

import { useState, type KeyboardEvent } from "react";
import { productionPaste } from "@/lib/tracking/paste";
import type { LogDraft } from "@/lib/tracking/intake";

export function nextField(e:KeyboardEvent<HTMLTableElement>) {
  if (e.key!=="Enter" || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing) return;
  const fields=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("input:not(:disabled):not([type=hidden]),select:not(:disabled)"));
  const next=fields[fields.indexOf(e.target)+(e.shiftKey?-1:1)];
  if (next) { e.preventDefault(); next.focus(); }
}

export function PasteProduction({stages,add,disabled}:{stages:string[];add:(rows:Partial<LogDraft>[])=>void;disabled:boolean}) {
  const [text,setText]=useState("");
  const p=text && productionPaste(text,stages);
  return <details className="text-xs">
    <summary className="cursor-pointer text-brand-ink font-semibold">Paste from Excel</summary>
    <label>Stage · Machine · FG · BOM · Component · Qty · Parts # · MO
      <textarea className="ctl w-full" rows={3} value={text} onChange={e=>setText(e.target.value)} disabled={disabled} placeholder="Paste eight columns without headings. Leave unused cells blank."/>
    </label>
    {p && (p.rows ? <button type="button" className="btn btn-sm" disabled={disabled} onClick={()=>{add(p.rows);setText("");}}>
      Add {p.rows.length} rows to review · {p.pieces} pieces on selected paper</button> : <p role="alert" className="text-bad-fg">{p.error}</p>)}
  </details>;
}
