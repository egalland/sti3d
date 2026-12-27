import test from "node:test";
import assert from "node:assert/strict";
import {groupReserves} from "./reserves.js";
import {reconcile} from "./reconcile.js";
import {mergeBambu, historySince} from "./bambuHistory.js";
import {mergeAuto} from "./auto.js";
import {debits,amendJobStock} from "./journalStock.js";
import {entry} from "./journal.js";
import {validate} from "./backup.js";
import "../extension/bambu.js";

const mock=(id,name,remaining,slot="")=>({id,brand:"F",colorName:name,color:"#111111",material:"PLA Basic",remaining,total:1000,slot,history:[]});
const a=mock("s1","Noir · 1/2",880.25),b=mock("s2","Noir · 2/2",1000);
const tray={...mock("s3","Noir",502,"A2"),assignedAt:"2026-03-08T00:00:00.000Z"};
const db={spools:[a,b,tray],journal:[],settings:{kg:20,kwh:.2,watts:110},prints:[],models:[]};
const title="Démonstration",date="2026-03-10",time="12:00",plate="1";
const line={title,date,time,plate,status:"success",note:"Relevé de contrôle",key:"e".repeat(32),
  grams:7.8,minutes:60,parts:[["a",7.25,"Ext"],["tray",.55,"A2"]]};
const file={schema:"strate.releve.v1",spools:{a,b,tray},jobs:[line]};
const start="2026-03-10T11:00:00.000Z",end="2026-03-10T12:00:00.000Z",now=Date.parse(end)+1000;
const part={g:7.8,material:"PLA",slot:"A2",color:"#111111"};
const job={id:"4".repeat(32),start,end,name:"Nom automatique",plate,grams:7.8,outcome:"success",material:"PLA",parts:[part]};
const sync=(d,j=job)=>mergeBambu(d,{ok:true,jobs:[j],ignored:0},Date.parse(start)-1,now);
test("Total précis en réserve, sans mélanger les variantes ni les bobines montées",()=>{
 const groups=groupReserves([tray,a,b,{...b,id:"m",material:"PLA Matte"},{...b,id:"m2",slot:"Ext"},{...a,id:"i",incoming:true},{...b,id:"ar",archived:true}]);
 assert.equal(groups.length,6);
 assert.equal(groups[1].grams,1880.25);assert.deepEqual(groups[1].items,[a,b]);
 const mixed=groupReserves([a,{...b,unweighed:true,remaining:null}])[0];
 assert.equal(mixed.grams,880.25);assert.equal(mixed.unknown,1);
});
test("Relevé confirmé, mouvements individuels et corrections rejouables",()=>{
 const saved=reconcile(db,file).db;
 assert.ok(validate(saved));assert.deepEqual(debits(saved,saved.journal[0]),{s1:7.25,s3:.55});
 assert.deepEqual(saved.spools.map(s=>s.remaining),[873.00,1000,501.45]);
 assert.equal(reconcile(saved,file).skipped,1);assert.deepEqual(sync(saved).journal,saved.journal);
 const replay=mergeAuto(saved,[{id:"f".repeat(32),seq:2,firstSeen:start,lastSeen:end,state:"FINISH",name:"Autre nom",plate,observedS:3600,partial:false}]);
 assert.deepEqual(replay.journal,saved.journal);
 const changed=amendJobStock(saved,saved.journal[0],{s2:7.8});
 assert.deepEqual(changed.spools.map(s=>s.remaining),[880.25,992.2,502]);
 assert.ok(validate(changed));
});
test("Seule la fiche en cours est clôturée. Les estimations restent des estimations",()=>{
 const old=entry({title:"Ancien",date,time,plate,status:"printing",origin:"studio",estimatedG:7.8,note:"Repère"});
 const f={...file,jobs:[{...line,previousTitle:old.title}]};
 const result=reconcile({...db,journal:[old]},f).db;
 assert.equal(result.journal.length,1);assert.equal(result.journal[0].id,old.id);
 assert.equal(result.journal[0].forecastOnly,false);assert.equal(result.journal[0].g,null);
 assert.match(result.journal[0].note,/Repère/);assert.ok(validate(result));
 assert.throws(()=>reconcile({...db,journal:[{...old,status:"cancelled"}]},f));
 assert.throws(()=>reconcile(db,{...file,jobs:[{...line,status:"cancelled"}]}));
 assert.throws(()=>reconcile(db,{...file,jobs:[{...line,grams:1}]}));
 assert.throws(()=>reconcile({...db,spools:[{...a,remaining:1},b,tray]},f));
});
test("Réattribution d’un ancien ajustement non lié, total constant et opération unique",()=>{
 const old=entry({title,date,time,plate,status:"success",estimatedG:7.8,note:"Déjà déduit sur A",studioParts:[["PLA",1,"Ext"]]});
 const f={...file,jobs:[{...line,transfer:{from:"a",to:"b",g:1,evidence:old.note}}]};
 const d=reconcile({...db,journal:[old]},f).db;
 assert.deepEqual(d.spools.map(s=>s.remaining),[881.25,999,502]);assert.ok(validate(d));
 assert.deepEqual(reconcile(d,f).db,d);
 assert.throws(()=>reconcile({...db,journal:[{...old,note:"Autre"}]},f));
});
test("Rattrapage approfondi et déduction unique d’un chargement AMS connu",()=>{
 assert.equal(historySince({...db,bambuRequest:start},now),now-30*86400000);
 const d=sync(db);
 assert.equal(d.journal[0].stockStatus,"debited");assert.equal(d.spools[2].remaining,494.2);
 assert.deepEqual(sync(d).spools,d.spools);assert.ok(validate(d));
});
test("Historique externe, attribution postérieure, poids incohérent ou arrêt, aucun débit",()=>{
 for(const patch of [{slot:"Ext"},{assignedAt:end},{assignedAt:null},{history:[{kind:"adjust",at:end}]},{color:"#EEEEEE"}]){
   const changed={...db,spools:[{...tray,...patch}]};
   const d=sync(changed,{...job,parts:[{...part,slot:changed.spools[0].slot}]});
   assert.equal(d.journal[0].stockStatus,"review");assert.deepEqual(d.spools,changed.spools);
 }
 for(const change of [{parts:[{...part,g:3}]},{outcome:"stopped",grams:null}])assert.deepEqual(sync(db,{...job,...change}).spools,db.spools);
});
test("Seuls les grammes associés au profil cible de la X2D sont transmis",async()=>{
 const {collect,digest}=globalThis.StrateBambu;
 const deviceId="FICTIVE00001",nonce="1".repeat(32),proof=await digest(nonce+"|"+deviceId);
 const read=async f=>(await collect({nonce,proof,since:Date.parse(start)-1},async()=>[{
   deviceModel:"X2D",deviceId,id:7,status:2,startTime:start,endTime:end,title,weight:7.8,
   amsDetailMapping:[{ams:1,targetColor:"111111FF",sourceColor:"888888FF",weight:7.8,filamentType:"PLA",...f}]
 }])).jobs[0].parts;
 assert.deepEqual(await read({}),[part]);assert.equal((await read({ams:254}))[0].slot,"Ext");
 assert.equal(await read({weight:2}),undefined);assert.equal(await read({targetColor:""}),undefined);
});
