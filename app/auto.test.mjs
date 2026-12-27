import {test} from "node:test";
import assert from "node:assert/strict";
import {mergeAuto,syncQueue,resolveReview} from "./auto.js";
import {entry,summary,figure} from "./journal.js";
import {validate} from "./backup.js";

const db={settings:{kg:20,kwh:.2,watts:110},spools:[],prints:[],models:[],journal:[]};
const run={id:"e".repeat(32),seq:1,name:"Exemple",plate:"1",state:"RUNNING",partial:false,observedS:0,
  firstSeen:"2026-03-10T11:00:00+00:00",lastSeen:"2026-03-10T11:00:00+00:00"};
const end={...run,seq:4,state:"FINISH",observedS:3600,lastSeen:"2026-03-10T12:00:00+00:00",material:"PLA",
  estimatedG:50,estimatedS:3550};

test("La reprise, les réimpressions et les délais de livraison ne modifient jamais le stock",()=>{
  const started=mergeAuto(db,[run]);
  assert.equal(summary(started.journal,db.settings).elapsed.total,null);
  const closed=mergeAuto(started,[end]);
  const again=mergeAuto(closed,[run,end]);
  assert.equal(again,closed);
  assert.equal(again.journal.length,1);
  assert.equal(again.journal[0].s,null);
  assert.equal(again.journal[0].time,"12:00");
  assert.equal(figure(again.journal[0],db.settings).cost,1.022);
  const next=mergeAuto(again,[{...end,id:"a".repeat(32),seq:6}]);
  assert.equal(next.journal.length,2);
  assert.equal(next.spools,db.spools);
  assert.equal(next.models,db.models);
  assert.equal(next.prints,db.prints);
  assert.equal(next.settings,db.settings);
  assert.ok(validate(next));
});

test("Association en cours, ne pas compter la prévision ni inventer d'heure de début",()=>{
  const historical=entry({origin:"studio",status:"printing",date:"2026-03-10",time:"11:42",title:"Exemple",
    plannedDisplay:"1.3h",forecast:"1:15:12",estimatedG:16.05,machine:"A",plate:"1"});
  const source={...db,journal:[historical]};
  const partial={...end,initial:true,partial:true};
  const merged=mergeAuto(source,[partial]);
  assert.equal(merged.journal.length,1);
  const row=merged.journal[0];
  assert.equal(row.time,"11:42");
  assert.equal(row.machine,"A");
  assert.equal(row.estimatedG,16.05);
  assert.equal(figure(row,db.settings).subtotal,null);
  assert.equal(row.status,"success");
  const distinct={...partial,name:"plate_1.gcode"};
  const awaiting=mergeAuto(source,[distinct]);
  assert.deepEqual(awaiting.journal,source.journal);
  assert.equal(awaiting.x2dReview.length,1);
  assert.ok(validate(awaiting));
  assert.throws(()=>validate({...awaiting,x2dReview:[{...awaiting.x2dReview[0],possible:false}]}));
  assert.equal(mergeAuto(awaiting,[distinct]),awaiting);
  assert.deepEqual(resolveReview(awaiting,partial.id,historical.id).journal,merged.journal);
  assert.equal(resolveReview(awaiting,partial.id,null).journal.length,2);
});

test("Corrections, annulation tardive, mesures inconnues",()=>{
  const first=mergeAuto(db,[run]);
  const corrected={...db,journal:[{...first.journal[0],edited:true,status:"cancelled",s:123}]};
  assert.equal(mergeAuto(corrected,[end]),corrected);
  const failed=mergeAuto(db,[{...end,state:"FAILED"}]);
  const cancel=mergeAuto(failed,[{...end,state:"CANCELLED",seq:5}]);
  const r=figure(cancel.journal[0],db.settings);
  assert.equal(r.status,"cancelled");
  assert.equal(r.energyCost,.022000000000000002);
  assert.equal(r.cost,null);
  assert.equal(r.estimatedG,null);
  assert.equal(mergeAuto(cancel,[{...end,seq:7}]),cancel);
  assert.throws(()=>mergeAuto(db,[{...run,observedS:99}]));
});

test("Aucun accusé avant une sauvegarde conditionnelle, reprise idempotente après coupure",async()=>{
  let latest={db,rev:1},acks=0,fail=true,writes=0,online=false;
  const local=async(path,pairs)=>{
    if(path==="/v1/queue")return {schema:"strate.queue.v1",jobs:[end],pending:1};
    assert.deepEqual(pairs,[[end.id,end.seq]]);
    if(!online)throw Error("coupure");
    acks++;
  };
  const write=async(next,rev)=>{
    if(fail)throw Error("409");
    assert.equal(latest.rev,rev);
    latest={db:next,rev:rev+1};writes++;
    return latest.rev;
  };
  const runSync=()=>syncQueue({local,load:async()=>latest,write});
  await assert.rejects(runSync,/409/);
  assert.equal(acks,0);
  fail=false;
  await assert.rejects(runSync,/coupure/);
  assert.equal(acks,0);
  online=true;
  const result=await runSync();
  assert.equal(result.pending,0);
  assert.equal(writes,1);
  assert.equal(acks,1);
  assert.equal(latest.db.journal.length,1);
});

test("Les métadonnées hors schéma ne sont jamais restituées au site",()=>{
  const result=mergeAuto(db,[{...end,code:"private",serial:"private",folder:"private",extra:"private"}]);
  assert.ok(!JSON.stringify(result).includes("private"));
  assert.equal(mergeAuto({...db,prints:[{jobId:end.id}]},[end]).journal.length,0);
});
