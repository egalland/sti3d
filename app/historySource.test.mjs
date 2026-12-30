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

const cover="https://or-cloud-model-prod.s3.us-west-2.amazonaws.com/plate.png?signature=fictive";
const second="https://makerworld.bblmw.com/plate.png";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2do0AAAAASUVORK5CYII=","base64");
function canvas(t){
  const calls=[];
  const originals={createImageBitmap:globalThis.createImageBitmap,OffscreenCanvas:globalThis.OffscreenCanvas};
  t.after(()=>{for(const [k,v] of Object.entries(originals))if(v===undefined)delete globalThis[k];else globalThis[k]=v});
  globalThis.createImageBitmap=async()=>({width:800,height:400,close:()=>calls.push("close")});
  globalThis.OffscreenCanvas=class{
    constructor(w,h){this.width=w;this.height=h}
    getContext(){return {drawImage:(_image,x,y,w,h)=>calls.push([x,y,w,h])}}
    async convertToBlob({type}){calls.push(type);return new Blob([png],{type})}
  };
  return calls;
}
test("Aperçus des tâches validées uniquement, réencodés sans adresse ni session et ignorés à la reprise",async t=>{
  const calls=canvas(t),requests=[];
  const jobs=async()=>[{...base,cover},{...base,id:42,cover:second,status:3},
    {...base,id:34,cover:second+"/other",deviceId:"FICTIVE00002"},
    {...base,id:20,cover:second+"/old",startTime:"2025-11-25T18:00:00Z",endTime:"2025-11-25T20:00:00Z"}];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requests.push({url,options});
    return new Response(png,{headers:{"Content-Type":"image/png"}});
  });
  await collect({nonce,proof,since},jobs);
  assert.equal(requests.length,0);
  const result=await collect({nonce,proof,since,previewed:[]},jobs);
  assert.deepEqual(requests.map(r=>r.url),[cover,second]);
  for(const {options} of requests){
    assert.equal(options.credentials,"omit");assert.equal(options.referrerPolicy,"no-referrer");
    assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
    assert.ok(!options.headers&&!options.body&&!options.method);
  }
  assert.deepEqual(calls.filter(Array.isArray),[[0,0,320,160],[0,0,320,160]]);
  assert.equal(calls.filter(c=>c==="close").length,2);
  assert.equal(calls.filter(c=>c==="image/png").length,2);
  assert.equal(result.jobs.length,2);
  assert.ok(result.jobs.every(job=>job.previewPng===png.toString("base64")));
  assert.doesNotMatch(JSON.stringify(result),/signature|amazonaws|bblmw|FICTIVE|https:/i);
  const again=await collect({nonce,proof,since,previewed:result.jobs.map(j=>j.id)},jobs);
  assert.equal(requests.length,2);assert.ok(again.jobs.every(j=>!j.previewPng));
});
test("L’adresse, le format, la taille et la disponibilité des aperçus ne bloquent jamais les impressions",async t=>{
  const calls=canvas(t),requests=[];
  t.mock.method(globalThis,"fetch",async url=>{
    requests.push(url);
    if(url.endsWith("1"))throw Error("hors ligne "+url);
    if(url.endsWith("2"))return new Response(png,{headers:{"Content-Type":"text/html"}});
    if(url.endsWith("3"))return new Response(png,{headers:{"Content-Type":"image/png","Content-Length":"5000000"}});
    if(url.endsWith("4"))return new Response(new Uint8Array(4200000),{headers:{"Content-Type":"image/png"}});
    return new Response("<svg/>",{headers:{"Content-Type":"application/octet-stream"}});
  });
  const covers=[null,base.cover,"javascript:void(0)",second.replace("https:","http:"),second.replace("//","//user:pass@"),
    second.replace(".com",".com.example"),second.replace(".com",".com:8000"),cover.replace("prod","private"),
    ...[1,2,3,4,5].map(n=>second+n)];
  const r=await collect({nonce,proof,since,previewed:[]},async()=>covers.map((cover,id)=>({...base,cover,id})));
  assert.deepEqual(requests,[1,2,3,4,5].map(n=>second+n));
  assert.deepEqual(calls,[]);
  assert.equal(r.jobs.length,covers.length);assert.equal(r.ignored,0);
  assert.doesNotMatch(JSON.stringify(r),/previewPng|amazonaws|bblmw|hors ligne/);
});
test("La reprise privilégie les travaux récents et partage une couverture commune pendant chaque passage",async t=>{
  canvas(t);
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(png,{headers:{"Content-Type":"binary/octet-stream"}}));
  const list=async()=>Array.from({length:25},(_,id)=>({...base,id,cover,endTime:new Date(Date.parse(base.endTime)+id*1000).toISOString()}));
  const first=await collect({nonce,proof,since,previewed:[]},list);
  assert.equal(first.jobs.length,25);
  const previewed=first.jobs.filter(j=>j.previewPng).map(j=>j.id);
  assert.equal(previewed.length,20);
  assert.ok(first.jobs.slice(5).every(j=>j.previewPng));
  const next=await collect({nonce,proof,since,previewed},list);
  assert.equal(next.jobs.filter(j=>j.previewPng).length,5);
  assert.equal(fetch.mock.callCount(),2);
});
