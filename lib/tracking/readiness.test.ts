import {describe,expect,it} from "vitest";
import {mapPaste,productionPaste} from "./paste";
import {stageKits} from "./readiness";
import {paperFlags} from "./recordingLog";
import {orderBlocks} from "./bomMap";
import {invalidComponents} from "@/lib/domain/rules/mapIntegrity";
import {mapFor,numsOf} from "./engine/stages";
import type { OrderParts, OrderPartsStage } from "./engine";

function stage(counts:number[]): OrderPartsStage {
  return {stage:"Cutting",plan:100,done:100,left:0,nextUnit:null,parts:counts.map((done,i)=>({
    no:i+1,name:"",perUnit:1,needed:100,done,left:100-done,next:null,key:true,missing:false
  }))};
}
describe("assembly",()=>{
  it("uses the limiting part and separates next-unit and plan shortages",()=>{
    const kit=stageKits(stage([100,100,80,95,100,100]));
    expect(kit).toMatchObject({ready:80,waiting:20,shortages:[{part:"#3",left:20,next:1},{part:"#4",left:5,next:0}]});
  });
  it("respects pcs per unit, non-key parts and the engine allocation",()=>{
    const s=stage([9,0]);
    s.parts[0].perUnit=2;
    s.parts[0].needed=200;
    s.parts[1].key=false;
    expect(stageKits(s).ready).toBe(4);
    s.done=2;
    expect(stageKits(s).ready).toBe(2);
    s.parts[0].perUnit=0;
    expect(stageKits(s).ready).toBe(0);
  });
  it("isolates a revision and plan month even when the MO repeats",()=>{
    const b:OrderParts={key:"1",mo:"MO/12",line:"TX",month:"Dec-2026",fgBom:"",bom:"A",soi:"",plannedQty:1,status:"",components:[]};
    const pick=orderBlocks([b,{...b,bom:"B"},{...b,month:"Nov-2026"}]);
    expect(pick({mo:b.mo,bom:b.bom,months:["December 2026"],open:true,qty:1,complete:0,status:"",due:null})).toEqual([b]);
  });
  it("refuses a duplicate, empty quantity or invalid part without falling through to a generic map",()=>{
    const r={model:"A",component:"Tank",partNo:1,pcs:1};
    expect([...invalidComponents([r,r,{...r,component:"Core",pcs:""},{...r,component:"Box",partNo:0}])]).toEqual(["a|tank","a|core","a|box"]);
    const m={1:{key:true,pcs:1,name:"a",bent:true},2:{key:true,pcs:2,name:"b",bent:false}};
    expect(mapFor({"a|tank":{},"tx|tank":m},"A","","TX","Tank")).toBeNull();
    expect(numsOf({map:m,stage:"Bending"})).toEqual([1]);
    expect(numsOf({map:m,stage:"Bending",mirror:true})).toEqual([1,2]);
  });
  it("validates the entire map before upload",()=>{
    const row="A\tTank\t1\tSide\t2\tYes\tNo";
    expect(mapPaste(row,"A",["Tank"])).toMatchObject({rows:[expect.arrayContaining(["TX","A","Tank",1,"Side",2])]});
    for(const data of [row+"\n"+row,row.replace("Yes",""),row.replace("A","B"),row.replace("Side",""),row.replace("2","0")])
      expect(mapPaste(data,"A",["Tank"])).toHaveProperty("error");
  });
  it("parses Excel, counts each unique part once and never skips an invalid row",()=>{
    const row="Cutting\tM\tFG\tA\tTank\t3\t١-٦،٣\tMO";
    expect(productionPaste(row,["Cutting"])).toMatchObject({pieces:18});
    expect(productionPaste(row+"\n"+row.replace("١-٦","٦-١"),["Cutting"])).toHaveProperty("error");
  });
  it("flags equivalent papers for review and leaves the original figures intact",()=>{
    const row=[46000,"Day","Cutting","M","FG","Core",3,"","1,2","MO","B"];
    const c={line:"TX",check:"✓",placements:[],placed:"MO",byUnits:true};
    expect(paperFlags([row,[...row.slice(0,8),"2 1","MO","B"]],[c,c])).toMatchObject([{reason:"Possible duplicate",line:"TR",row:1,pieces:6}]);
    expect(paperFlags([[...row.slice(0,8),"1x","MO","B"]],[c])).toMatchObject([{reason:"Unreadable Parts #"}]);
    expect(paperFlags([[...row.slice(0,8),"1x","MO","B"]],[{...c,check:"no such MO"}])).toEqual([]);
  });
});
