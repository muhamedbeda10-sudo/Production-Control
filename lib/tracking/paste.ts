import { mapLineIssues, norm, takePartNo, typedMapCells } from "./partsMap";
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
