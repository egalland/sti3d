import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {profile,readings,autoAssign,assignTray,confirmReadings} from "./ams.js";
import {syncAms} from "./api/atelier/ams-sync.js";
import {pcAction} from "./api/atelier/core.js";
import {publishRevision} from "./api/revisions.js";
import {relayInfo} from "./live-x2d.js";
import {settleAutoStock} from "./autoStock.js";
import {validate} from "./backup.js";
import {displayStock,percent,volume,windingRadius} from "./workshop/layout.js";

const time=Date.parse("2026-03-16T12:00:00Z");
const iso=n=>new Date(time+n).toISOString();
const spool=(id,color,slot="",total=1000)=>({id,color,slot,total,remaining:total,brand:"Test",material:"PLA Matte",history:[]});
const blue="#1742BD",red="#BE2629",green="#028142";
const sample=()=>({settings:{autoAms:true},journal:[],prints:[],models:[],spools:[
  spool("old","#111111","A4"),spool("small","#BC2726","",250),{...spool("large","#D10000"),remaining:750.25},
  spool("blue",blue),spool("external",green,"Ext"),spool("green",green,"A2"),
  {...spool("order",blue),unweighed:true,incoming:true,remaining:null},{...spool("archive",blue),archived:true}
]});
const tray=(color,slot="A4",n=0)=>({slot,color,material:"PLA",at:iso(n)});
function auto(db,...trays){
  const obs=readings({trays},time);
  return autoAssign(db,obs,obs,time);
}
test("AMS · deux rouges proches restent à confirmer, échange atomique sans débit ni duplication",()=>{
  const db=sample(),before=structuredClone(db),signal=tray(red);
  assert.equal(auto(db,signal),db);
  const updated=assignTray(db,{trays:[signal]},"A4","large",profile(signal),time);
  assert.ok(validate(updated));
  assert.deepEqual(db,before);
  assert.equal(updated.spools[0].slot,"");
  assert.equal(updated.spools[2].slot,"A4");
  assert.equal(updated.spools[2].history[0].delta,0);
  assert.deepEqual(updated.spools.map(s=>s.remaining),db.spools.map(s=>s.remaining));
  assert.equal(displayStock(updated.spools,{trays:[signal]}).mismatches.length,0);
  assert.equal(auto(updated,signal),updated);
  assert.throws(()=>assignTray(updated,{trays:[signal]},"A4","small",profile(tray(blue)),time));
  assert.throws(()=>assignTray(updated,{trays:[signal]},"A4","small",profile(signal),time+200000));
  assert.throws(()=>assignTray(updated,{trays:[signal]},"A4","order",profile(signal),time));
  const later=auto(updated,tray(blue,"A4",3000));
  assert.equal(later.spools[2].amsLink,null);
  assert.equal(later.spools[3].slot,"A4");
});
test("AMS · pas de déduction rétroactive, le profil confirmé reste attaché à ce montage",()=>{
  const signal=tray(red),db=assignTray(sample(),{trays:[signal]},"A4","large",profile(signal),time);
  const job={state:"FINISH",spoolParts:[{slot:"A4",color:red,material:"PLA",g:2.4}],estimatedG:2.4};
  const row={origin:"lan",observedS:35,status:"success",estimatedG:2.4,firstSeen:iso(1000),lastSeen:iso(36000),date:"2026-03-16"};
  assert.equal(settleAutoStock(db.spools,{...row,firstSeen:iso(-5000)},job,false).row.stockStatus,"review");
  assert.equal(settleAutoStock(db.spools,row,job,false).spools[2].remaining,747.85);
});
test("AMS · une référence unique, échanges entre deux canaux, pas de signal externe ou incomplet extrapolé",()=>{
  const db=sample();
  assert.equal(auto(db,tray(blue,"Externe"),tray(green),tray(null,"A2")),db);
  assert.equal(auto(db,tray(blue,"A2"),tray(blue,"A3")),db);
  assert.equal(auto(db,tray(blue),tray(blue)),db);
  assert.equal(auto(db,tray(blue,"A4",-181000)),db);
  assert.equal(auto(db,{...tray(blue),material:"PETG"}),db);
  assert.equal(auto({...db,settings:{}},tray(blue)).spools,db.spools);
  const next=auto(db,tray(blue));
  assert.equal(next.spools[3].slot,"A4");
  assert.equal(next.spools[4].slot,"Ext");
  assert.equal(next.spools[5].slot,"A2");
  assert.equal(auto(next,tray(blue)),next);
  const swapped=auto(next,tray(blue,"A2"),tray(green));
  assert.equal(swapped.spools[3].slot,"A2");
  assert.equal(swapped.spools[5].slot,"A4");
});
test("AMS · des requêtes identiques ne comptent que comme une observation",()=>{
  const live={trays:[tray(blue)]};
  const first=confirmReadings({},live,time);
  assert.equal(first.stable.size,0);
  assert.equal(confirmReadings(first.state,live,time+11000).stable.size,0);
  assert.equal(confirmReadings(first.state,{trays:[tray(red,"A4",9000)]},time+9000).stable.size,0);
  assert.equal(confirmReadings(first.state,{trays:[tray(blue,"A4",9000)]},time+9000).stable.size,1);
});
test("Atelier · volume utile du support de 1 kg, proportion du lot et moyeu indépendant",()=>{
  const s=spool("mini",red,"",250),r=windingRadius;
  assert.equal(percent(s),100);
  assert.equal(volume(s),25);
  assert.equal(volume({...s,remaining:125}),12.5);
  assert.equal(volume({...s,remaining:0}),0);
  assert.equal(volume({...s,remaining:null}),null);
  assert.equal(displayStock([s]).reserve[0].volume,25);
  assert.equal(displayStock([{...s,slot:"A1"}],{trays:[{...tray(red,"A1"),remainingPct:100}]}).channels[0].volume,25);
  assert.equal(volume({...s,remaining:null},40),10);
  assert.ok(Math.abs((r(25)**2-r(0)**2)/(r(100)**2-r(0)**2)-.25)<1e-10);
});

function localServer(){
  const sql=new DatabaseSync(":memory:"),objects=new Map(),stats={reads:0};
  for(const name of ["0000_fluffy_leo","0001_flashy_stingray"])
    sql.exec(readFileSync(new URL("../drizzle/"+name+".sql",import.meta.url),"utf8"));
  const DB={prepare(text){
    const query=sql.prepare(text);
    return {args:[],bind(...args){this.args=args;return this},first(){return query.get(...this.args)},
      all(){return {results:query.all(...this.args)}},run(){return {meta:query.run(...this.args)}}};
  },batch(q){return q.map(s=>s.all())}};
  const BUCKET={put:(k,value)=>objects.set(k,value),delete:k=>objects.delete(k),get:k=>{stats.reads++;return {json:()=>JSON.parse(objects.get(k))}}};
  const latest=()=>JSON.parse(objects.get(sql.prepare("SELECT object FROM snapshots ORDER BY rev DESC LIMIT 1").get().object));
  return {DB,BUCKET,latest,objects,stats};
}
test("Relais PC → coffre · deux relevés, une seule nouvelle révision, aucune réécriture en boucle",async()=>{
  const env=localServer();
  await publishRevision(env,sample(),0,time-1000);
  async function send(ms,signalTime=ms){
    const req={op:"status",telemetry:"listening",live:{at:iso(ms),phase:"IDLE",partial:true,trays:[tray(blue,"AMS 1 · 4",signalTime)]}};
    await pcAction(env.DB,req,time+ms);
    await syncAms(env,relayInfo(req,time+ms).live,time+ms);
  }
  await send(0);
  await send(7000,0);
  assert.equal(env.objects.size,1);
  await send(12000);
  assert.equal(env.objects.size,2);
  assert.equal(env.latest().spools[3].slot,"A4");
  assert.equal(env.latest().spools[0].slot,"");
  await send(18000);
  assert.equal(env.stats.reads,1);
  assert.equal(env.objects.size,2);
  assert.equal(await publishRevision(env,sample(),1,time+19000),null);
  assert.equal(await publishRevision(env,sample(),2,time+20000,time+12000),null);
  assert.equal(env.objects.size,2);
});

test("Relais EXT · le choix du support persiste, même onglet fermé, et ne crée qu’un échange",async()=>{
  const env=localServer(),db=sample();
  db.settings={autoExt:true,externalSource:"Externe 2",autoAms:false};
  await publishRevision(env,db,0,time-1000);
  async function send(ms,observed=ms){
    const live={at:iso(ms),phase:"IDLE",trays:[tray(red,"Externe 1",observed),tray(blue,"Externe 2",observed)]};
    const req={op:"status",telemetry:"listening",live};
    await pcAction(env.DB,req,time+ms);
    await syncAms(env,relayInfo(req,time+ms).live,time+ms);
  }
  await send(0);
  await send(7000,0);
  assert.equal(env.objects.size,1);
  await send(12000);
  await send(20000);
  assert.equal(env.objects.size,2);
  const updated=env.latest();
  assert.deepEqual(updated.spools.map(s=>s.remaining),db.spools.map(s=>s.remaining));
  assert.deepEqual(updated.spools.filter(s=>s.slot==="Ext").map(s=>s.id),["blue"]);
  assert.equal(updated.spools.find(s=>s.id==="external").slot,"");
  assert.equal(updated.spools.flatMap(s=>s.history).length,2);
});
