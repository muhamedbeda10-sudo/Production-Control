import { mapLineIssues, norm, takePartNo, typedMapCells } from "./partsMap";
import { partNos, paperPieces } from "@/lib/domain/rules/partNumbers";
import type { Grid } from "./engine";

function cells(text:string) {
  return text.replace(/\r\n?/g,"\n").replace(/\n+$/,"").split("\n").map(line=>line.split("\t").map(v=>v.trim()));
}
export function mapPaste(text:string,bom:string,parts:readonly string[]) {
  const taken = new Map<string,Set<number>>();
  const rows:Grid = [];
  const input = cells(text);
  if (input.length>500) return {error:"Maximum 500 lines per map."} as const;
  for(const [i,fields] of input.entries()) {
    const [code,component,no,name,qty,key,bent]=fields;
    const fail = (message:string)=>({error:"Row "+(i+1)+" · "+message});
    if(fields.length!==7 || norm(code)!==norm(bom)) return fail("Paste seven columns for "+bom+" without headings.");
    if(![key,bent].every(s=>/^(yes|no)$/i.test(s))) return fail("Key and bent must each say Yes or No.");
    if(!/^\d+$/.test(no)||!/^\d+(\.\d+)?$/.test(qty)) return fail("Invalid part number or quantity.");
    const f={component,partNo:Number(no),name,pcs:Number(qty),key:norm(key)==="yes",bent:norm(bent)==="yes"};
    const result=mapLineIssues(f,parts,taken);
    if(result.issues.length) return fail(result.issues.join(", "));
    takePartNo(taken,{...f,component:result.component});
    rows.push(typedMapCells("TX",bom,f,result.component));
  }
  return {rows};
}

export function productionPaste(text:string,stages:readonly string[]) {
  const input=cells(text);
  if(input.length>200) return {error:"Paste up to 200 rows at once."};
  const rows=[];
  let pieces=0;
  for(const [i,fields] of input.entries()) {
    const [value,machine,fg,bom,part,n,partsNo,mo]=fields;
    const stage=stages.find(s=>norm(s)===norm(value));
    const numbers=partNos(partsNo);
    const qty=Number(n);
    if(fields.length!==8 || !stage || !part || !/^\d+$/.test(n) || !Number.isSafeInteger(qty) || qty<1 || !numbers)
      return {error:"Row "+(i+1)+" · Check the eight columns, stage, component, quantity and part numbers."};
    pieces+=paperPieces(qty,numbers);
    rows.push({stage,machine,fg,bom,part,qty,partsNo,mo});
  }
  return {rows,pieces};
}
