import test from 'node:test';
import assert from 'node:assert/strict';
import {entry,figure} from './journal.js';
import {mergeAuto} from './auto.js';
import {mergeBambu,recoverHistory,historySince} from './bambuHistory.js';
import {validate} from './backup.js';
const db={settings:{kg:20,kwh:.2,watts:110},spools:[],prints:[],models:[],journal:[]};
const start="2026-03-10T11:00:00.000Z", end="2026-03-10T12:00:00.000Z", now=Date.parse(end)+1000;
const job={id:"a".repeat(32),start,end,name:"Masque",plate:"1",grams:50,outcome:"success",material:"PLA"};
const pack=(...jobs)=>({ok:true,jobs,ignored:0});
const merge=(d,...jobs)=>mergeBambu(d,pack(...jobs),historySince(d,now),now);
const lan={id:"f".repeat(32),seq:1,name:job.name,plate:"1",state:"RUNNING",partial:true,observedS:1500,firstSeen:"2026-03-10T11:30:00Z",lastSeen:"2026-03-10T11:55:00Z"};
test("PC éteint de bout en bout, durée Bambu et poids prévu, aucune déduction",()=>{
 const d=merge({...db,bambuRequest:"2026-03-10T10:00:00.000Z"},job);
 assert.equal(d.journal.length,1);assert.equal(d.bambuRequest,null);
 const r=d.journal[0], f=figure(r,db.settings);
 assert.equal(r.time,"12:00");assert.equal(r.status,"success");assert.equal(r.g,null);
 assert.equal(r.estimatedG,50);assert.equal(f.elapsed,3600);assert.equal(f.durationKind,"displayed");
 assert.equal(r.stockStatus,"review");assert.equal(d.spools,db.spools);assert.ok(validate(d));
 const retry=merge(d,job);
 assert.deepEqual(retry.journal,d.journal);assert.equal(retry.bambuSync.known,1);
 assert.deepEqual(merge({...d,journal:[]},job).journal,[]);
 assert.equal(mergeAuto(d,[lan]),d);
});
test("Reprise d’une tâche LAN en cours et conservation de sa référence",()=>{
 const p=mergeAuto(db,[lan]);
 const d=merge(p,job);
 assert.equal(d.journal.length,1);assert.equal(d.journal[0].jobId,lan.id);
 assert.equal(d.bambuSync.completed,1);assert.equal(d.journal[0].status,"success");
 assert.equal(figure(d.journal[0],db.settings).elapsed,3600);
 assert.ok(validate(d));assert.equal(mergeAuto(d,[{...lan,state:"FINISH",seq:2,lastSeen:end}]),d);
});
test("Conserve les corrections, les suppressions, les débits et les doublons potentiels",()=>{
 const old=entry({title:"Autre libellé",date:"2026-03-10",time:"12:00",origin:"studio",status:"printing",plate:"1"});
 const d=merge({...db,journal:[old]},job);
 assert.equal(d.journal[0].id,old.id);assert.equal(d.journal[0].title,old.title);assert.ok(validate(d));
 const edit={...old,edited:true};
 assert.equal(merge({...db,journal:[edit]},job).journal[0],edit);
 const charged={...d.journal[0],stockStatus:"debited",id:old.id,jobId:lan.id};
 assert.equal(merge({...db,journal:[charged]},job).journal[0],charged);
 const amb=merge({...db,journal:[old,{...old,id:"bis"}]},job);
 assert.equal(amb.journal.length,2);assert.equal(amb.bambuSync.review,1);assert.ok(validate(amb));
});
test("Les arrêts gardent une cause inconnue et ne consomment aucun filament prévu",()=>{
 const stop={...job,outcome:"stopped",grams:null};
 const r=merge(db,stop).journal[0];
 assert.equal(r.status,"unknown");assert.equal(r.estimatedG,null);assert.ok(!r.stockStatus);
 assert.equal(figure(r,db.settings).elapsed,null);
});
test("Deux réimpressions distinctes, même minute, pas de fusion par titre",()=>{
 const result=merge(db,{...job,end:"2026-03-10T11:00:14.000Z"},{...job,id:"e".repeat(32),start:"2026-03-10T11:00:18.000Z"});
 assert.equal(result.journal.length,2);assert.ok(validate(result));
});
test("Lecture interrompue, conflit d'écriture ou session expirée, aucune validation prématurée",async()=>{
 let count=0;
 const options={initial:db,at:now,load:async()=>({db,rev:4}),write:async()=>{count++;if(count===1)throw Error("conflict");return 5},read:async()=>pack(job),allowed:()=>true};
 await assert.rejects(recoverHistory({...options,read:async()=>({ok:false,error:"login"})}),/login/);
 await assert.rejects(recoverHistory({...options,allowed:()=>false}),/busy/);
 assert.equal(count,0);
 const d=await recoverHistory(options);assert.equal(count,2);assert.equal(d.rev,5);assert.ok(validate(d.db));
 await assert.rejects(recoverHistory({...options,write:async()=>4}),/save/);
});
test("Fenêtre depuis la dernière journée et recouvrement, données corrompues rejetées",()=>{
 const first=historySince({...db,journal:[{date:"2026-03-09"}]},now);
 assert.ok(first<=Date.parse("2026-03-08T23:00:00Z"));
 const d=merge(db,job);
 assert.equal(historySince(d,now+7*86400000),now-2*86400000);
 for(const patch of [{id:"bad"},{grams:-1},{end:start},{outcome:"other"},{name:"https://url"}])assert.throws(()=>merge(db,{...job,...patch}),/format/);
});
