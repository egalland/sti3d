import test from "node:test";
import assert from "node:assert/strict";
import {autoAssign,confirmReadings,externalView,setExternal,swapSpool} from "./ams.js";
import {relayInfo} from "./live-x2d.js";
import {validate} from "./backup.js";

const now=Date.parse("2026-03-16T12:00:00Z");
const red="#BE2020",blue="#1842BD",green="#148644",source="Externe 2";
const spool=(id,color,slot="")=>({id,color,slot,brand:"Test",material:"PLA Matte",
  total:500,remaining:201.125,estimatedStock:true,history:[]});
const sample=()=>({models:[],prints:[],journal:[],settings:{autoAms:true},spools:[
  spool("old",red,"Ext"),spool("new",blue),spool("other",green),spool("ams","#111111","A1")
]});
const weights=db=>db.spools.map(s=>[s.id,s.remaining,s.estimatedStock]);
function relay(rows,time){
  const at=new Date(time).toISOString();
  const trays=rows.map(([slot,color])=>({slot,color,material:"PLA",at,remainingPct:1}));
  return relayInfo({telemetry:"listening",live:{at,phase:"IDLE",trays}},time).live;
}
function sync(db,rows,time=now){
  const first=confirmReadings({},relay(rows,time),time);
  assert.equal(first.stable.size,0);
  const {stable,current}=confirmReadings(first.state,relay(rows,time+5000),time+5000);
  return autoAssign(db,stable,current,time+5000);
}

test("EXT · seul le support choisi parmi les deux profils du relais est utilisé",()=>{
  const db=setExternal(sample(),source,true), rows=[["Externe 1",green],[source,blue]];
  const view=externalView(relay(rows,now),source);
  assert.deepEqual(view.trays.map(t=>[t.slot,t.color]),[["Ext",blue]]);
  assert.equal(sync(db,rows.slice(0,1)),db);
  const next=sync(db,rows);
  assert.ok(validate(next));
  assert.deepEqual(next.spools.map(s=>s.slot),["","Ext","","A1"]);
  assert.deepEqual(weights(next),weights(db));
  assert.equal(sync(next,rows,now+10000),next);
});

test("EXT · doublons de signal, de stock, teintes proches et conflit AMS bloquent le remplacement",()=>{
  const db=setExternal(sample(),source,true), pair=[[source,blue],[source,blue]];
  assert.deepEqual(externalView(relay(pair,now),source).trays,[]);
  assert.equal(sync(db,pair),db);
  assert.equal(sync(db,[[source,blue],["AMS 1 · 1",blue]]),db);
  assert.equal(sync(db,[[source,"#1842BC"]]),db);
  for(const other of [spool("copy",blue),spool("near","#1842BC"),spool("extra",red,"Ext")]){
    const ambiguous={...db,spools:[...db.spools,other]};
    assert.equal(sync(ambiguous,[[source,blue]]),ambiguous);
  }
});

test("AMS seul · aucune activation implicite de l’automatisme externe",()=>{
  const db=sample(), rows=[[source,blue],["AMS 1 · 1",green]];
  for(const base of [db,setExternal(db,source,false)]){
    const next=sync(base,rows);
    assert.deepEqual(next.spools.map(s=>s.slot),["Ext","","A1",""]);
    assert.deepEqual(weights(next),weights(base));
  }
  assert.throws(()=>setExternal(db,"",true));
});

test("EXT · changement hors ligne, concordance puis reprise automatique sans toucher aux grammes",()=>{
  const db=setExternal(sample(),source,true), original=structuredClone(db);
  const manual=swapSpool(db,"Ext","new","old",null,null,now);
  assert.deepEqual(db,original);
  assert.deepEqual(manual.spools.map(s=>s.slot),["","Ext","","A1"]);
  assert.equal(manual.spools[1].pendingSignal,true);
  assert.equal(manual.spools[1].amsLink,null);
  assert.throws(()=>swapSpool(manual,"Ext","other","old",null,null,now));
  assert.equal(sync(manual,[[source,red]],now+10000),manual);
  assert.equal(sync(manual,[[source,blue]],now-10000),manual);
  const ready=sync(manual,[[source,blue]],now+20000);
  assert.equal(ready.spools[1].pendingSignal,false);
  const next=sync(ready,[[source,green]],now+30000);
  assert.deepEqual(next.spools.map(s=>s.slot),["","","Ext","A1"]);
  assert.deepEqual(weights(next),weights(original));
  const moves=next.spools.flatMap(s=>s.history);
  assert.equal(moves.length,4);
  assert.ok(moves.every(h=>h.kind==="slot"&&h.delta===0));
});
