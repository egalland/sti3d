import test from "node:test";
import assert from "node:assert/strict";
import {mergeAuto} from "./auto.js";
import {mergeBambu} from "./bambuHistory.js";
import {validate} from "./backup.js";

const start="2026-03-10T11:00:00.000Z",end="2026-03-10T12:00:00.000Z";
const db={settings:{kg:20,kwh:.2,watts:110},prints:[],models:[],journal:[],spools:[
  {id:"test",brand:"Test",material:"PLA",slot:"A2",color:"#121212",total:1000,remaining:100,
    assignedAt:"2026-03-09T12:00:00.000Z",history:[]}
]};
const task={id:"a".repeat(32),start,end,name:"Exemple",plate:"1",grams:12.25,outcome:"success",material:"PLA"};
const full={...task,parts:[{g:task.grams,slot:"A2",material:"PLA",color:"#121212"}]};
const lan={id:"b".repeat(32),seq:2,name:task.name,plate:"1",state:"FINISH",partial:false,
  firstSeen:start,lastSeen:end,observedS:3600};
const local=mergeAuto(db,[lan]);
const sync=(d,...jobs)=>mergeBambu(d,{ok:true,jobs,ignored:0},Date.parse(start)-1,Date.parse(end)+1000);
const counts=d=>[d.bambuSync.added,d.bambuSync.completed,d.bambuSync.known];

test("Un poids seul ou une ventilation complète enrichit une réussite LAN une seule fois",()=>{
  for(const job of [task,full]){
    const saved=sync(local,job);
    assert.deepEqual(counts(saved),[0,1,0]);
    assert.equal(saved.journal[0].jobId,lan.id);
    assert.equal(saved.journal[0].estimatedG,task.grams);
    assert.equal(saved.journal[0].g,null);
    assert.equal(saved.spools[0].remaining,job.parts?87.75:100);
    assert.ok(validate(saved));
    const again=sync(saved,job);
    assert.deepEqual(counts(again),[0,0,1]);
    assert.deepEqual(again.journal,saved.journal);
    assert.equal(again.spools,saved.spools);
  }
});

test("Poids puis détails publiés en retard, sans doublon ni second débit LAN ou Bambu",()=>{
  for(const before of [db,local]){
    const empty=sync(before,{...task,grams:null});
    const weighted=sync(empty,task);
    assert.deepEqual(counts(weighted),[0,1,0]);
    assert.equal(weighted.journal[0].estimatedG,12.25);
    assert.equal(weighted.spools,before.spools);
    const saved=sync(weighted,full);
    assert.deepEqual(counts(saved),[0,1,0]);
    assert.deepEqual(saved.journal[0].studioParts,[["PLA",12.25,"A2"]]);
    assert.equal(saved.spools[0].remaining,87.75);
    assert.equal(saved.spools[0].history.length,1);
    assert.ok(validate(saved));
    assert.equal(sync(saved,full).spools,saved.spools);
    assert.deepEqual(sync({...weighted,journal:[]},full).journal,[]);
  }
});

test("Aucune réattribution après correction, débit, arrêt, discordance ou ambiguïté",()=>{
  const pending=sync(local,{...task,grams:null});
  const [old]=pending.journal;
  for(const change of [{edited:true},{g:11},{estimatedG:11},{stockStatus:"debited"},{manualStock:true},
    {status:"cancelled"},{status:"failed"},{status:"unknown"},{title:"Autre"},{plate:"2"},
    {lastSeen:"2026-03-10T11:55:00.000Z"},{studioParts:[["PLA",12.25,"Ext"]]}]){
    const row={...old,...change};
    const after=sync({...pending,journal:[row]},full);
    assert.equal(after.journal[0],row);
    assert.equal(after.spools,pending.spools);
  }
  const duplicate={...old,id:"autre",jobId:"c".repeat(32)};
  const ambiguous=sync({...pending,journal:[old,duplicate]},full);
  assert.deepEqual(ambiguous.journal,[old,duplicate]);
  assert.equal(ambiguous.spools,pending.spools);
  assert.equal(sync(pending,full,{...full,id:"d".repeat(32)}).journal[0],old);
  assert.equal(sync(pending,{...full,outcome:"stopped"}).journal[0],old);
  const stopped=sync(db,{...task,outcome:"stopped",grams:null});
  assert.equal(sync(stopped,full).journal[0],stopped.journal[0]);
});

test("Une ventilation tardive conserve les protections du stock",()=>{
  const weighted=sync(local,task);
  for(const patch of [{assignedAt:end},{history:[{kind:"adjust",at:end}]},
    {history:[{jobId:lan.id}]},{history:[{jobId:task.id}]}]){
    const spools=[{...db.spools[0],...patch}];
    const after=sync({...weighted,spools},full);
    assert.equal(after.spools,spools);
    assert.equal(after.journal[0].stockStatus,"review");
    assert.deepEqual(counts(sync(after,full)),[0,0,1]);
  }
  const invalid=sync(weighted,{...full,parts:[{...full.parts[0],g:2}]});
  assert.deepEqual(counts(invalid),[0,0,1]);
  assert.equal(invalid.spools,weighted.spools);
});

test("Le premier relevé complet peut porter un titre Studio différent du titre local",()=>{
  const saved=sync(local,{...full,name:"Titre Studio"});
  assert.deepEqual(counts(saved),[0,1,0]);
  assert.equal(saved.journal[0].title,lan.name);
  assert.equal(saved.journal[0].estimatedG,full.grams);
  const delayed=sync(local,{...task,name:"Titre Studio",grams:null});
  const enriched=sync(delayed,{...full,name:"Titre Studio"});
  assert.equal(enriched.journal[0].estimatedG,full.grams);
  assert.equal(enriched.spools[0].history.length,1);
  assert.equal(sync(delayed,{...full,id:"e".repeat(32),name:"Titre Studio"}).spools,delayed.spools);
});
