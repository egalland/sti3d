import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {profile,readings,autoAssign,assignTray,confirmReadings,matches,requestProfile,setExternal,swapSpool,uniqueReserve} from "./ams.js";
import {syncAms,authorizeProfile,eligibleProfiles} from "./api/atelier/ams-sync.js";
import {pcAction} from "./api/atelier/core.js";
import {publishRevision} from "./api/revisions.js";
import {relayInfo} from "./live-x2d.js";
import {settleAutoStock} from "./autoStock.js";
import {validate,exportBackup,importBackup} from "./backup.js";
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

const ref1="a1".repeat(16),ref2="2b".repeat(16);
const tagged=(id,slot="",tagRef=null)=>({...spool(id,blue,slot),brand:"Bambu Lab",material:"PLA Basic",tagRef});
const signal=(slot="A3",tagRef=ref1,ms=0)=>({...tray(blue,slot,ms),tagRef,profileId:"GFA00"});
const stock=(...spools)=>({...sample(),spools});
test("RFID · gamme et teinte exactes distinguent une référence neuve, sans écrire sur la machine",()=>{
  const db=stock(spool("old",red,"A3"),tagged("basic"),{...tagged("other"),brand:"Autre"},
    {...tagged("matte"),material:"PLA Matte"},{...tagged("near"),color:"#1742BE"});
  const next=auto(db,signal());
  assert.ok(validate(next));
  assert.equal(next.spools[1].slot,"A3");
  assert.equal(next.spools[1].tagRef,ref1);
  assert.equal(next.spools[1].profileRequest,null);
  assert.equal(next.spools[0].slot,"");
  assert.deepEqual(next.spools.map(s=>s.remaining),db.spools.map(s=>s.remaining));
  assert.equal(auto(next,signal()),next);
  assert.equal(db.spools[1].tagRef,null);
  const noExact=stock(...db.spools.filter(s=>s.id!=="basic"));
  assert.equal(auto(noExact,signal()),noExact);
  const existing=stock(tagged("on","A3"));
  const bound=auto(existing,signal()).spools[0];
  assert.equal(bound.tagRef,ref1);
  assert.deepEqual(bound.history,[]);
  assert.equal(bound.assignedAt,undefined);
  const manualTwin={...signal("A4"),tagRef:null,writable:true};
  assert.equal(auto(existing,signal(),manualTwin).spools[0].tagRef,ref1);
  const twin=stock(tagged("first"),tagged("second"));
  assert.equal(auto(twin,signal()),twin);
  assert.equal(auto(twin,{...signal(),profileId:null}),twin);
  const explicit=assignTray(twin,{trays:[signal()]},"A3","second",profile(signal()),time);
  assert.equal(explicit.spools[1].tagRef,ref1);
  assert.throws(()=>assignTray(db,{trays:[signal()]},"A3","other",profile(signal()),time));
  assert.throws(()=>assignTray(explicit,{trays:[signal("A1")]},"A1","first",profile(signal()),time));
});

test("RFID · une puce connue distingue deux bobines identiques et survit au retour en réserve",()=>{
  const db=stock(tagged("first","A3",ref1),tagged("second","",ref2),tagged("spare"));
  assert.equal(matches(db.spools[0],signal("A3",ref2)),false);
  const second=signal("A3",ref2),current=readings({trays:[second]},time);
  assert.equal(uniqueReserve(db.spools,second,current).id,"second");
  const replaced=auto(db,second);
  assert.deepEqual(replaced.spools.map(s=>s.slot),["","A3",""]);
  assert.deepEqual(replaced.spools.map(s=>s.tagRef),[ref1,ref2,null]);
  const restored=auto(replaced,signal());
  assert.deepEqual(restored.spools.map(s=>s.slot),["A3","",""]);
  const assigned=stock(tagged("a","A1",ref1),tagged("b","A3",ref2));
  assert.equal(auto(assigned,signal()),assigned);
  assert.deepEqual(auto(assigned,signal(),signal("A1",ref2)).spools.map(s=>s.slot),["A3","A1"]);
  assert.equal(auto(assigned,signal(),signal("A1")),assigned);
  assert.equal(auto(assigned,{...signal(),color:"#1742BE"}),assigned);
  const inExt=stock(tagged("mounted","Ext",ref1),tagged("same"));
  assert.equal(auto(inExt,signal()),inExt);
  const disabled={...db,settings:{autoAms:false}};
  assert.equal(auto(disabled,second),disabled);
  const locked=stock({...tagged("manual","A3",ref1),pendingSignal:true,assignedAt:iso(-500)},tagged("real","",ref2));
  assert.equal(auto(locked,second),locked);
  assert.equal(auto(locked,signal()).spools[0].pendingSignal,false);
});

test("RFID · les changements de puce ou de gamme relancent les deux lectures et les conflits sont isolés",()=>{
  const first=confirmReadings({},{trays:[signal()]},time);
  const changed=signal("A3",ref2,5000);
  const second=confirmReadings(first.state,{trays:[changed]},time+5000);
  assert.equal(second.stable.size,0);
  assert.equal(confirmReadings(second.state,{trays:[signal("A3",ref2,10000)]},time+10000).stable.size,1);
  assert.equal(confirmReadings(second.state,{trays:[{...signal("A3",ref2,10000),profileId:"GFA01"}]},time+10000).stable.size,0);
  const single=stock(tagged("once"));
  assert.equal(auto(single,signal(),signal("A2",ref2)),single);
  assert.equal(auto(single,signal(),signal("A3",ref2)),single);
  assert.equal(auto(single,signal(),signal("A2")),single);
  for(const s of [{brand:"Tierce"},{archived:true},{remaining:0},{incoming:true},{assignedAt:iso(2000)}]){
    const invalid=stock({...tagged("bad","",ref1),...s},tagged("near"));
    assert.equal(auto(invalid,signal()),invalid);
  }
  assert.throws(()=>validate(stock(tagged("a","",ref1),tagged("b","",ref1))));
  assert.throws(()=>validate(stock(tagged("a","","bad"))));
});

const writable=(slot="Externe 2",ms=0)=>({...tray(green,slot,ms),profileId:"Pab123cd",writable:true});
const live=(t=writable(),phase="IDLE")=>({phase,trays:[t]});
const manual=()=>({...stock(spool("old",green,"Ext"),spool("reserve",blue)),
  settings:{autoAms:false,autoExt:false,externalSource:"Externe 2",pushProfiles:true}});
const replace=(db=manual(),report=live())=>swapSpool(db,"Ext","reserve","old",report,"",time);
test("Profil · demande pour le seul support choisi, renvoi sans mouvement, clôture après concordance",async()=>{
  const db=manual(),next=replace(db),s=next.spools[1],r=s.profileRequest;
  assert.ok(validate(next));
  assert.deepEqual(r,{id:r.id,source:"Externe 2",at:iso(0),beforeProfileId:"Pab123cd",
    before:profile(writable()),after:profile(s)});
  assert.equal(s.pendingSignal,true);
  assert.equal(next.spools[0].profileRequest,null);
  assert.equal(setExternal(next,"Externe 1",true).spools[1].profileRequest,null);
  const resend=requestProfile(next,"Ext",live(writable("Externe 2",1000),"FINISH"),time+1000);
  assert.notEqual(resend.spools[1].profileRequest.id,r.id);
  assert.deepEqual(resend.spools.map(s=>s.history),next.spools.map(s=>s.history));
  const report=t=>readings(live({...writable("Externe 2",t),color:blue}),time+1000,true);
  assert.equal(autoAssign(resend,report(0),report(0),time+1000),resend);
  const confirmed=autoAssign(resend,report(1000),report(1000),time+1000);
  assert.equal(confirmed.spools[1].profileRequest,null);
  assert.equal(confirmed.spools[1].pendingSignal,false);
  const moved=swapSpool(next,"Ext","old","reserve",null,"",time+1000);
  assert.ok(moved.spools.every(s=>!s.profileRequest));
  const restored=await importBackup(await exportBackup(next,{}),{});
  assert.equal(restored.spools[1].profileRequest,null);
});

test("Profil · aucune demande implicite sur canal ambigu, verrouillé, occupé, hors ligne ou incomplet",()=>{
  const db=manual(),next=replace();
  for(const report of [null,live(writable(),"RUNNING"),live(writable(),"PAUSE"),live(writable("Externe 1")),
      live({...writable(),tagRef:ref1}),live({...writable(),writable:1}),live(writable("Externe 2",-180000)),
      live({...writable(),color:blue}),{phase:"IDLE",trays:[writable(),writable()]}]){
    assert.equal(replace(db,report).spools[1].profileRequest,null);
    assert.throws(()=>requestProfile(next,"Ext",report,time));
  }
  assert.equal(replace({...db,settings:{...db.settings,pushProfiles:false}}).spools[1].profileRequest,null);
  const ams=stock({...tagged("first","A1"),material:"PLA Matte"},spool("other",blue));
  ams.settings.pushProfiles=true;
  const report=live({...signal("AMS 1 · 1",null),writable:true});
  const result=requestProfile(ams,"A1",report,time);
  assert.equal(result.spools[0].profileRequest.beforeProfileId,"GFA00");
  assert.equal(result.spools[0].profileRequest.source,"A1");
  assert.equal(result.spools[0].pendingSignal,true);
  assert.throws(()=>requestProfile(ams,"A1",live({...signal("AMS 1 · 1"),writable:true}),time));
  assert.throws(()=>requestProfile(ams,"A1",live({...report.trays[0],profileId:"GFA01"}),time));
});

test("Retour Studio · seul le choix explicite récent est remis et confirmé sur deux relevés",async()=>{
  const env=localServer(),db=sample();
  db.settings={autoExt:true,externalSource:"Externe 2",pushProfiles:true};
  const source="Externe 2";
  const report=(n,color=blue)=>({phase:"FINISH",at:iso(n),partial:false,
    trays:[{...tray(color,source,n),writable:true,profileId:color===blue?"GFA00":"GFA01"}]});
  const initial=requestProfile(db,"Ext",report(0),time);
  const target=initial.spools.find(s=>s.slot==="Ext");
  const {id}=target.profileRequest;
  await publishRevision(env,initial,0,time);
  async function send(ms,color=blue,accept=true){
    const req={op:"status",telemetry:"listening",live:report(ms,color)};
    await pcAction(env.DB,req,time+ms);
    return syncAms(env,relayInfo(req,time+ms).live,time+ms,accept);
  }
  assert.equal(await send(5),undefined);
  assert.equal(await send(5100,blue,false),undefined);
  const job=await send(11000);
  assert.equal(job.id,id);
  assert.deepEqual(await authorizeProfile(env,id,time+11200),job);
  assert.equal(await authorizeProfile(env,crypto.randomUUID(),time+11200),null);
  assert.equal(await send(16000),undefined);
  assert.equal(env.objects.size,1);
  assert.equal(await send(21000,green),undefined);
  assert.equal(await authorizeProfile(env,id,time+21500),null);
  assert.equal(env.objects.size,1);
  await send(28000,green);
  const final=env.latest().spools.find(s=>s.slot==="Ext");
  assert.equal(final.profileRequest,null);
  assert.equal(final.pendingSignal,false);
  assert.equal(final.remaining,target.remaining);
  assert.deepEqual(final.history,target.history);
  assert.equal(env.objects.size,2);
});
test("Aucun retour sur puce, profil changé, demande expirée ou rapport incomplet",()=>{
  const db=sample(),source="Externe 2";
  db.settings={pushProfiles:true,externalSource:source};
  const t={...tray(blue,source),writable:true,profileId:"GFA00"};
  const live={phase:"IDLE",partial:false,trays:[t]};
  const next=requestProfile(db,"Ext",live,time);
  const list=(d=next,data=live,item=t,when=time)=>eligibleProfiles(d,new Map([[source,item]]),data,when);
  assert.equal(list().length,1);
  for(const delta of [{phase:"PAUSE"},{phase:"RUNNING"},{partial:true},{error:"12345678"}])
    assert.equal(list(next,{...live,...delta}).length,0);
  for(const delta of [{tagRef:"1".repeat(32)},{writable:false},{profileId:"GFA01"},{color:red}])
    assert.equal(list(next,live,{...t,...delta}).length,0);
  assert.equal(list(next,live,{...t,at:iso(91000)},time+91000).length,0);
  assert.equal(list({...next,settings:{...db.settings,pushProfiles:false}}).length,0);
  assert.equal(list(setExternal(next,"Externe 1",true)).length,0);
});
