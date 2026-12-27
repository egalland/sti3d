import {test} from "node:test";
import assert from "node:assert/strict";
import {mergeAuto,syncQueue} from "./auto.js";
import {validate} from "./backup.js";
import {entry} from "./journal.js";

const start="2026-03-10T11:00:00Z";
const run={id:"e".repeat(32),seq:1,name:"Exemple",plate:"1",state:"RUNNING",partial:false,
  observedS:0,firstSeen:start,lastSeen:start};
const finish={...run,seq:4,state:"FINISH",observedS:3600,lastSeen:"2026-03-10T12:00:00Z",
  estimatedG:12.45,material:"PLA + PETG",spoolParts:[
    {slot:"A1",material:"PLA",color:"#121212",g:12.2},
    {slot:"Ext",material:"PETG",color:"#46A8F9",g:.25}
  ]};
function fixture(){
  const spool=(slot,material,color,remaining)=>({
    id:"spool:"+slot,slot,material,color,remaining,brand:"Test",total:1000,archived:false,history:[]
  });
  return {settings:{kg:20,kwh:.2,watts:110},prints:[],models:[],journal:[],spools:[
    spool("A1","PLA Basic","#121212",20.3),spool("Ext","PETG","#49aafa",.25),
    spool("A4","PLA","#121212",500)
  ]};
}

function review(db,job=finish) {
  const original=structuredClone(db);
  const result=mergeAuto(db,[job]);
  assert.deepEqual(db,original);
  assert.equal(result.spools,db.spools);
  assert.equal(result.journal[0].status,"success");
  assert.equal(result.journal[0].stockStatus,"review");
  assert.equal(mergeAuto(result,[{...finish,seq:99}]),result);
  return result.journal[0];
}

test("Débit simultané de l’AMS et du support externe, traçable et sans mutation",()=>{
  const db=fixture(), before=structuredClone(db);
  const opened=mergeAuto(db,[run]);
  assert.equal(opened.spools,db.spools);
  assert.equal(opened.journal[0].stockStatus,undefined);
  const job=structuredClone(finish);
  job.spoolParts[0].ignored="confidentiel";
  const next=mergeAuto(opened,[job]);
  assert.deepEqual(db,before);
  assert.ok(validate(next));
  assert.ok(!JSON.stringify(next).includes("confidentiel"));
  const [row]=next.journal;
  assert.equal(row.stockStatus,"debited");
  assert.deepEqual(row.studioParts,[["PLA",12.2,"A1"],["PETG",.25,"Ext"]]);
  assert.deepEqual(next.spools.map(s=>s.remaining),[8.1,0,500]);
  assert.equal(next.spools[2],db.spools[2]);
  for(const [i,delta] of [-12.2,-.25].entries()) {
    const [event]=next.spools[i].history;
    assert.deepEqual([event.kind,event.jobId,event.journalId,event.delta],["journal",finish.id,row.id,delta]);
  }
  assert.equal(mergeAuto(next,[run,finish,{...finish,seq:8}]),next);
  assert.deepEqual(mergeAuto(db,[run,finish,finish]),next);
});

test("Le débit conserve la précision du tranchage jusqu’au microgramme",()=>{
  const db=fixture();
  const job={...finish,estimatedG:.100001,material:"PLA",
    spoolParts:[{...finish.spoolParts[0],g:.100001,color:"#171717"}]};
  const next=mergeAuto(db,[job]);
  assert.equal(next.spools[0].remaining,20.199999);
  assert.deepEqual(next.journal[0].studioParts,[["PLA",.100001,"A1"]]);
});

test("Une seule attribution incertaine suspend le plateau entier, sans changement de bobine",()=>{
  for(const patch of [
    {archived:true},{incoming:true},{unweighed:true,remaining:null},{remaining:.249999},
    {slot:""},{slot:"A2"},{material:"PLA"},{material:"PETG-CF"},{color:"#4ca8f9"},
    {date:"2026-03-11"},{observedAt:"2026-03-10T12:01:00Z"},
    {assignedAt:"2026-03-10T12:00:01+01:00"},{assignedAt:"incorrect"},
    {history:[{kind:"adjust",at:"2026-03-10T12:15:00Z"}]}
  ]) {
    const db=fixture();
    Object.assign(db.spools[1],patch);
    assert.equal(review(db).studioParts.length,2);
  }
  const db=fixture();
  db.spools[0].assignedAt="2026-03-10T11:59:59+01:00";
  db.spools[0].history.push({kind:"price",at:"2026-03-10T12:01:00Z",delta:0});
  db.spools.push({...db.spools[0],id:"doublon"});
  review(db);
  db.spools.at(-1).archived=true;
  assert.equal(mergeAuto(db,[finish]).journal[0].stockStatus,"debited");
});

test("Une ventilation absente, incohérente ou invalide ne produit aucun mouvement",()=>{
  for(const patch of [
    {spoolParts:undefined},{spoolParts:[]},{spoolParts:[null]},{estimatedG:12.450001},
    {estimatedG:NaN},{material:"PETG"},{spoolParts:[finish.spoolParts[0]]},
    ...[{g:-.25},{g:0},{g:Infinity},{g:".25"},{g:.2500001},{slot:"A1"},{slot:"A9"},
      {color:"bleu"},{material:""}].map(change=>({
        spoolParts:[finish.spoolParts[0],{...finish.spoolParts[1],...change}]
      }))
  ]) {
    const row=review(fixture(),{...finish,...patch});
    assert.equal(row.studioParts,undefined);
  }
});

test("Les arrêts, les pauses et la perte d’observation ne débitent jamais les bobines",()=>{
  const db=fixture();
  for(const state of ["PREPARE","RUNNING","PAUSE","FAILED","CANCELLED","UNKNOWN"]){
    const next=mergeAuto(db,[{...finish,state}]);
    assert.equal(next.spools,db.spools);
    assert.equal(next.journal[0].stockStatus,undefined);
    if (["FAILED","CANCELLED","UNKNOWN"].includes(state))
      assert.equal(mergeAuto(next,[{...finish,seq:5}]),next);
  }
  review(db,{...finish,partial:true});
  review(db,{...finish,observedS:0});
  review(mergeAuto(db,[{...run,partial:true}]));
});

test("Une reprise différée ne double ni une ancienne tâche ni un débit conservé après suppression",()=>{
  const db=fixture();
  const prior=entry({date:"2026-03-10",time:"12:00",title:"Exemple",origin:"studio",status:"success",plate:"1"});
  const imported={...db,journal:[prior]};
  assert.equal(mergeAuto(imported,[run,finish]),imported);
  const ambiguous={...db,journal:[{...prior,title:"Autre titre"}]};
  review(ambiguous);
  review({...db,stockOpening:{through:"2026-03-11"}});
  const done=mergeAuto(db,[finish]);
  const deleted={...done,journal:[]};
  assert.equal(mergeAuto(deleted,[finish]),deleted);
  const withPrint={...db,prints:[{jobId:finish.id}]};
  assert.equal(mergeAuto(withPrint,[finish]),withPrint);
  const edited=mergeAuto(db,[run]);
  edited.journal[0].edited=true;
  assert.equal(mergeAuto(edited,[finish]),edited);
});

test("Deux réimpressions distinctes partagent le solde courant dans un même lot",()=>{
  const db=fixture();
  const a={...finish,estimatedG:12.2,material:"PLA",spoolParts:[finish.spoolParts[0]]};
  const b={...a,id:"a".repeat(32),seq:8,firstSeen:"2026-03-10T12:10:00Z",lastSeen:"2026-03-10T13:10:00Z"};
  const next=mergeAuto(db,[a,b]);
  assert.deepEqual(next.journal.map(r=>r.stockStatus),["review","debited"]);
  assert.equal(next.spools[0].remaining,8.1);
  db.spools[0].remaining=30;
  const enough=mergeAuto(db,[a,b]);
  assert.equal(enough.spools[0].remaining,5.6);
  assert.deepEqual(enough.spools[0].history.map(e=>e.jobId),[a.id,b.id]);
  assert.equal(mergeAuto(enough,[a,b]),enough);
});

test("Conflit de révision puis accusé perdu, un seul enregistrement du journal et du stock",async()=>{
  let latest={db:fixture(),rev:7}, writes=0, acks=0, conflict=true;
  const sync=()=>syncQueue({
    local:async path=>{
      if(path==="/v1/queue") return {schema:"strate.queue.v1",jobs:[finish],pending:1};
      if(++acks===1) throw Error("accusé perdu");
    },
    load:async()=>structuredClone(latest),
    write:async(db,rev)=>{
      if(conflict) throw Error("conflit");
      assert.equal(rev,latest.rev);
      assert.equal(db.journal[0].stockStatus,"debited");
      assert.equal(db.spools[0].history.length,1);
      latest={db,rev:rev+1};
      writes++;
      return latest.rev;
    }
  });
  await assert.rejects(sync,/conflit/);
  assert.deepEqual([acks,latest.db.spools[0].remaining],[0,20.3]);
  conflict=false;
  await assert.rejects(sync,/accusé perdu/);
  await sync();
  assert.deepEqual([writes,acks,latest.db.spools[0].remaining],[1,2,8.1]);
});
