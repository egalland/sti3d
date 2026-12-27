import test from "node:test";
import assert from "node:assert/strict";
import "../extension/bambu.js";
const {collect,digest}=globalThis.StrateBambu;
const nonce="a".repeat(32),deviceId="FICTIVE00001", proof=await digest(nonce+"|"+deviceId);
const since=Date.parse("2025-12-01T00:00:00Z");
const base={deviceModel:"X2D",deviceId,id:1234,status:2,startTime:"2025-12-04T20:01:02Z",endTime:"2025-12-04T21:02:03Z",plateIndex:2,weight:53.22,title:"A",cover:"https://private.example",amsDetailMapping:[{filamentType:"PLA",uid:"private"}]};
test("Filtre X2D, anonymisation, arrêt et prévision exclue",async()=>{
 const r=await collect({nonce,proof,since},async()=>[base,{...base,id:2,status:3},{...base,id:3,deviceId:"FICTIVE00002"},{...base,status:1,endTime:null}]);
 assert.equal(r.jobs.length,2);
 assert.equal(r.jobs[0].grams,53.22);
 assert.equal(r.jobs[0].material,"PLA");
 assert.equal(r.jobs[1].outcome,"stopped");
 assert.equal(r.jobs[1].grams,null);
 assert.doesNotMatch(JSON.stringify(r),/private|FICTIVE/);
 const n="b".repeat(32);
 const r2=await collect({nonce:n,proof:await digest(n+"|"+deviceId),since},async()=>[base]);
 assert.equal(r.jobs[0].id,r2.jobs[0].id);
});
test("Pagination, recouvrement, mauvais compte et page répétée",async()=>{
 const list=Array.from({length:30},(_,id)=>({...base,id}));
 const r=await collect({nonce,proof,since},async o=>o?[list[0],base]:list);
 assert.equal(r.jobs.length,31);
 await assert.rejects(collect({nonce,proof,since},async()=>list),/pagination/);
 await assert.rejects(collect({nonce,proof,since},async()=>[{...base,deviceId:"FICTIVE00003"}]),/printer/);
 await assert.rejects(collect({nonce,proof,since},async o=>{if(o)throw Error("offline");return list}),/offline/);
});
test("Rejet des réponses HTML ou déconnectées, adresse fixe et aucune écriture",async t=>{
 let status=401;
 t.mock.method(globalThis,"fetch",async (url,options)=>{
   assert.equal(url,"https://makerworld.com/api/v1/user-service/my/tasks?limit=30&offset=0");
   assert.equal(options.credentials,"include");assert.ok(!options.body&&!options.method);
   return new Response("html",{status});
 });
 await assert.rejects(collect({nonce,proof,since}),/login/);
 status=200;
 await assert.rejects(collect({nonce,proof,since}),/login/);
});
