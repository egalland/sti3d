import test from "node:test";
import assert from "node:assert/strict";
import {historyDue} from "./bambuSchedule.js";
import {mergeAuto,syncQueue} from "./auto.js";
import {recoverHistory} from "./bambuHistory.js";

const start="2026-03-10T11:00:00.000Z",end="2026-03-10T12:00:00.000Z";
const t=Date.parse(end),minute=60000,boot="session";
const db={journal:[],spools:[],prints:[],models:[]};
const job={id:"a".repeat(32),seq:4,name:"Cube",plate:"1",state:"FINISH",partial:false,
  firstSeen:start,lastSeen:end,observedS:3600};
const session={at:t-minute,boot};
const due=(params={})=>historyDue({db,session,boot,now:t,...params});

test("Ouverture, retour et réveil regroupés entre onglets, avec contrôle de fond",()=>{
  assert.equal(due({session:{}}),true);
  assert.equal(due({boot:"nouvelle session"}),true);
  assert.equal(due({resume:true}),true);
  assert.equal(due({resume:true,now:t-1}),false);
  assert.equal(due(),false);
  assert.equal(due({now:t+29*minute}),true);
  assert.equal(due({session:{boot,at:t},resume:true,now:t+1000}),false);
});

test("Les échéances de fin survivent à l’acquittement, à un changement d’onglet et à une lecture précoce",async()=>{
  let saved,ack;
  await syncQueue({
    local:async (path,body)=>path==="/v1/queue"?{schema:"strate.queue.v1",jobs:[job],pending:1}:ack=body,
    load:async()=>({db,rev:1}),write:async data=>{saved=structuredClone(data);return 2}
  });
  assert.deepEqual(ack,[[job.id,job.seq]]);
  const check=(seconds,last)=>due({db:saved,now:t+seconds*1000,session:{boot,at:t+last*1000}});
  assert.equal(check(14,1),false);
  assert.equal(check(15,1),true);
  assert.equal(check(20,15),false);
  assert.equal(check(90,20),true);
  assert.equal(check(299,90),false);
  assert.equal(check(300,90),true);
  assert.equal(check(301,300),false);
  saved.journal[0].studioParts=[["PLA",12,"Ext"]];
  assert.equal(check(90,20),false);
});

test("Les arrêts déclenchent un contrôle, une impression en cours ne le déclenche pas",()=>{
  for(const state of ["FINISH","CANCELLED","FAILED","UNKNOWN","RUNNING","PAUSE","PREPARE"]){
    const current=mergeAuto(db,[{...job,state}]);
    assert.equal(due({db:current,now:t+20000}),!["RUNNING","PAUSE","PREPARE"].includes(state));
  }
});

test("Une fiche Bambu seule ou une fiche rapprochée bénéficie aussi des reprises",()=>{
  const row={...mergeAuto(db,[job]).journal[0],origin:"studio"};
  for(const id of ["bambu:"+job.id,"saisie"]){
    const current={journal:[{...row,id}]};
    assert.equal(due({db:current,now:t+90000,session:{boot,at:t+20000}}),true);
  }
});

test("Une erreur temporise les autres onglets, une limitation Bambu est toujours respectée",()=>{
  const retry={...session,retry:t+30000,code:"busy"};
  assert.equal(due({session:retry,resume:true}),false);
  assert.equal(due({session:retry,now:retry.retry}),true);
  assert.equal(due({session:{...retry,code:"limit"},force:true}),false);
  assert.equal(due({session:retry,manual:"clic"}),false);
  assert.equal(due({session:retry,manual:"clic",now:retry.retry}),true);
  assert.equal(due({session:{boot,at:t},manual:"clic"}),true);
  assert.equal(due({session:retry,force:true}),true);
  assert.equal(due({db:{...db,bambuRequest:end}}),true);
  assert.equal(due({db:{...db,bambuRequest:end},session:{request:end,at:t,boot}}),false);
});

test("Le bouton et les demandes distantes couvrent 30 jours, le suivi automatique est identifié",async()=>{
  for(const mode of ["auto","button","remote"]){
    const initial={...db,bambuRequest:mode==="remote"?end:null,
      bambuSync:{at:new Date(t-minute).toISOString(),from:t-10*86400000}};
    let since;
    const result=await recoverHistory({initial,at:t,deep:mode==="button",allowed:()=>true,
      load:async()=>({db:initial,rev:3}),write:async()=>4,
      read:async from=>{since=from;return {ok:true,jobs:[],ignored:0}}});
    assert.equal(since,mode==="auto"?t-minute-2*86400000:t-30*86400000);
    assert.equal(result.db.bambuSync.mode,mode==="auto"?"auto":"manual");
    assert.equal(result.db.bambuRequest,null);
  }
});
