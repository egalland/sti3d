import test from "node:test";
import assert from "node:assert/strict";
import {entry,figure,journalEditEntry,mergeRows,plannedGrams,platePNG,summary} from "./journal.js";
import {amendJobStock} from "./journalStock.js";

const draft = {title:"Cube",date:"2025-01-03",status:"printing",origin:"manual",
  studioParts:[[" PLA ","1,15","A1"],["PETG","0.05","ext"]]};

test("manual multicolour forecast never measures or debits a running job",()=>{
  const row=journalEditEntry({...draft,estimatedG:"1,20"});
  assert.deepEqual(row.studioParts,[["PLA",1.15,"A1"],["PETG",.05,"Ext"]]);
  assert.equal(row.material,"PLA + PETG");
  assert.equal(row.estimatedG,1.2);
  assert.equal(row.forecastOnly,true);
  assert.equal(row.g,null);
  assert.equal(row.stockStatus,undefined);
  const db={spools:[{remaining:100,history:[]}],journal:[]};
  const changed=amendJobStock(mergeRows(db,[row]).db,null,{});
  assert.equal(changed.spools,db.spools);
  assert.equal(summary(changed.journal).jobs.length,0);
  assert.equal(figure(row,{kg:10}).filamentCost,null);
});

test("empty total uses the exact parts sum, including repeated materials",()=>{
  const parts=[["PLA",".1","A2"],["PLA","0,2","A4"],["PLA","0.000001","A3"]];
  assert.equal(plannedGrams(parts),.300001);
  const row=journalEditEntry({...draft,studioParts:parts,estimatedG:""});
  assert.equal(row.estimatedG,.300001);
  assert.equal(row.material,"PLA");
  assert.equal(plannedGrams([]),null);
  assert.throws(()=>journalEditEntry({...row,estimatedG:.3},row),/somme/);
});

test("rejects incomplete or conflicting manual forecasts",()=>{
  for(const item of [["","1","A2"],["PLA","0","A2"],["PLA","-2","A2"],["PLA","","A2"],
    ["PLA","x","A2"],["PLA","0.0000001","A2"],["PLA","1","A5"],["PLA","1",""]])
    assert.throws(()=>journalEditEntry({...draft,studioParts:[item]}));
  assert.throws(()=>journalEditEntry({...draft,studioParts:[...draft.studioParts,["PLA",1,"Ext"]]}),/même emplacement/);
  assert.throws(()=>journalEditEntry({...draft,estimatedG:"1,21"}),/somme/);
});

test("manual corrections keep measured weights separate, planned mass excluded after cancellation",()=>{
  const cancelled=journalEditEntry({...draft,status:"cancelled"});
  assert.equal(cancelled.forecastOnly,true);
  assert.equal(summary([cancelled]).estimates.count,0);
  assert.equal(figure(cancelled,{kg:10}).filamentCost,null);
  const success=journalEditEntry({...draft,status:"success",g:"1,1"});
  assert.equal(success.g,1.1);
  assert.equal(success.estimatedG,1.2);
  assert.equal(figure(success).projectedMaterial,false);
});

test("unrelated edits retain legacy Studio slots, labels, measurements and preview",()=>{
  const old=entry({...draft,origin:"studio",status:"success",material:"PLA noir et blanc",
    studioParts:[["PLA",2,"ext"],["PLA",0,"ext"]],estimatedG:2,g:1.9,confidence:"high",
    preview:{type:"image/webp",name:"plateau.webp",seed:true,hash:"a".repeat(64),size:10}});
  const edited=journalEditEntry({...structuredClone(old),title:"Test"},old);
  assert.deepEqual(edited,{...old,title:"Test"});
  const removed=journalEditEntry({...old,studioParts:null},old);
  assert.equal(removed.studioParts,undefined);
  assert.equal(removed.estimatedG,2);
  assert.deepEqual(removed.preview,old.preview);
});

test("a local PNG is bounded and decoded before saving",async()=>{
  const header=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1]);
  await assert.rejects(platePNG(new Blob(["text"])),/PNG valide/);
  await assert.rejects(platePNG({size:4*1024*1024+1}),/4 Mio/);
  await assert.rejects(platePNG(new Blob([header.with(16,1)])),/pixels/);
  const original=globalThis.createImageBitmap;
  try {
    let closed=false;
    globalThis.createImageBitmap=async()=>{throw Error("bad image")};
    await assert.rejects(platePNG(new Blob([header])),/décoder/);
    globalThis.createImageBitmap=async()=>({close(){closed=true}});
    const png=await platePNG(new Blob([header]));
    assert.equal(png.type,"image/png");
    assert.ok(closed);
  } finally {
    if(original) globalThis.createImageBitmap=original;
    else delete globalThis.createImageBitmap;
  }
});
