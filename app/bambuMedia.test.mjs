import test from "node:test";
import assert from "node:assert/strict";
import {mergeAuto} from "./auto.js";
import {mergeBambu,recoverHistory} from "./bambuHistory.js";
import {validate} from "./backup.js";

const start="2026-03-10T11:00:00.000Z",end="2026-03-10T12:00:00.000Z",at=Date.parse(end)+1000;
const job={id:"a".repeat(32),start,end,name:"Cube",plate:"1",grams:10,outcome:"success",material:"PLA",
  parts:[{slot:"A2",color:"#121212",g:10,material:"PLA"}]};
const base={settings:{},models:[],journal:[],prints:[],spools:[{id:"s",brand:"Exemple",material:"PLA",slot:"A2",
  color:"#121212",total:1000,remaining:100,assignedAt:"2026-03-09T12:00:00.000Z",history:[]}]};
const local=mergeAuto(base,[{id:"b".repeat(32),seq:1,name:job.name,plate:"1",state:"FINISH",partial:false,
  firstSeen:start,lastSeen:end,observedS:3600}]).journal[0];
const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const prior={hash:"f".repeat(64),type:"image/png",size:68,name:"manuel.png"};
const pack=(...jobs)=>({ok:true,jobs,ignored:0});
const merge=(row,...jobs)=>mergeBambu({...base,journal:[row]},pack(...jobs),Date.parse(start)-1,at);
const sync=(initial,options={})=>recoverHistory({
  initial,deep:true,at,allowed:()=>true,read:async()=>pack({...job,previewPng:png}),
  load:async()=>({db:initial,rev:1}),write:async(db,rev)=>{validate(db);return rev+1},...options
});
function browser(t,status=200){
  const old=globalThis.createImageBitmap;
  t.after(()=>{if(old)globalThis.createImageBitmap=old;else delete globalThis.createImageBitmap});
  const requests=[];
  globalThis.createImageBitmap=async()=>({close(){}});
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requests.push({url,...options});
    return new Response(null,{status});
  });
  return requests;
}

test("Aperçu Bambu rangé dans le coffre, aucun octet dans le JSON et aucun second débit à la reprise",async t=>{
  const requests=browser(t);
  const {db}=await sync(base);
  assert.equal(requests.length,1);
  const row=db.journal[0];
  assert.equal(row.bambuImageRef,job.id);
  assert.equal(db.bambuSync.previews,1);
  assert.equal(row.preview.type,"image/png");
  assert.equal(requests[0].url,"/api/blob?hash="+row.preview.hash);
  assert.equal(requests[0].method,"PUT");
  assert.equal(Buffer.from(await requests[0].body.arrayBuffer()).toString("base64"),png);
  assert.doesNotMatch(JSON.stringify(db),/previewPng|iVBOR/);
  assert.equal(db.spools[0].remaining,90);
  const repeat=await sync(db,{read:async(_since,known)=>{
    assert.deepEqual(known,[job.id]);return pack({...job,previewPng:png});
  }});
  assert.equal(requests.length,1);
  assert.deepEqual(repeat.db.journal,db.journal);
  assert.equal(repeat.db.spools,db.spools);
});

test("Anciennes réussites LAN corrigées, rapprochées ou imputées, avec et sans aperçu",async t=>{
  const requests=browser(t);
  for(const patch of [{edited:true,title:"Mon titre"},{manualStock:true},{reconciliation:"ancienne"},{stockStatus:"debited"}]){
    const row={...local,...patch};
    const saved=merge(row,job);
    assert.deepEqual(saved.journal,[{...row,bambuImageRef:job.id}]);
    assert.equal(saved.spools,base.spools);
    // Ligne importée par une ancienne version de l’extension et déjà connue du journal.
    const result=await sync({...saved,journal:[row]});
    assert.deepEqual(result.db.journal,[{...row,bambuImageRef:job.id,preview:result.db.journal[0].preview}]);
    assert.ok(result.db.journal[0].preview);
    assert.equal(result.db.spools,base.spools);
  }
  assert.equal(requests.length,4);
  const {db}=await sync({...base,journal:[{...local,edited:true,preview:prior}]});
  assert.equal(db.journal[0].preview,prior);
  assert.equal(db.journal[0].bambuImageRef,job.id);
  assert.equal(requests.length,4);
});

test("Aucun lien nouveau quand les horodatages, les plateaux, les résultats ou les références se contredisent",async t=>{
  const requests=browser(t),old={...local,edited:true};
  for(const change of [{plate:"2"},{status:"failed"},{bambuRef:"c".repeat(32)},{bambuImageRef:"d".repeat(32)},
    {lastSeen:"2026-03-10T11:35:00.000Z"},{firstSeen:"2026-03-10T11:35:00.000Z"}]){
    const row={...old,...change};
    const {db}=await sync({...base,journal:[row]});
    assert.equal(db.journal.find(r=>r.id===row.id),row);
  }
  // Un changement de plateau peut ajouter une tâche distincte.
  const count=requests.length;
  const two=[old,{...old,id:"bis",jobId:"e".repeat(32)}];
  const ambiguous=await sync({...base,journal:two});
  assert.deepEqual(ambiguous.db.journal,two);
  const conflict=await sync({...base,journal:[old]},{read:async()=>pack({...job,previewPng:png},{...job,id:"e".repeat(32)})});
  assert.deepEqual(conflict.db.journal,[old]);
  const removed=await sync({...merge(old,job),journal:[]});
  assert.deepEqual(removed.db.journal,[]);
  assert.equal(requests.length,count);
});

test("Un PNG refusé, incomplet, trop grand ou impossible à sauvegarder ne bloque ni la tâche ni la reprise",async t=>{
  const requests=browser(t,503);
  const huge=Buffer.from(png,"base64");huge.writeUInt32BE(321,16);
  for(const previewPng of ["???","AA==","A".repeat(341340),huge.toString("base64"),Buffer.alloc(64,3).toString("base64"),png]){
    const {db}=await sync(base,{read:async()=>pack({...job,previewPng})});
    assert.equal(db.journal[0].preview,undefined);
    assert.equal(db.journal[0].bambuImageRef,job.id);
    assert.equal(db.spools[0].remaining,90);
  }
  assert.equal(requests.length,1);
});

test("Un conflit d’écriture réemploie l’envoi réussi et respecte la nouvelle image manuelle",async t=>{
  const requests=browser(t),row={...local,edited:true};
  for(const preview of [null,prior]){
    let attempts=0;
    const {db}=await sync(base,{
      load:async()=>({db:{...base,journal:[attempts&&preview?{...row,preview}:row]},rev:attempts+1}),
      write:async current=>{validate(current);if(!attempts++)throw Error("conflict");return 3}
    });
    assert.equal(attempts,2);
    if(preview)assert.equal(db.journal[0].preview,prior);
    else assert.equal(db.journal[0].preview.name,"plateau.png");
  }
  assert.equal(requests.length,2);
});

test("La couverture du plateau remplace uniquement une miniature de timelapse et seulement après validation",async t=>{
  const requests=browser(t);
  const row={...local,edited:true,bambuImageRef:job.id,preview:prior,previewFromClip:true};
  const initial={...base,journal:[row]};
  const first=await sync(initial,{read:async(_since,known)=>{
    assert.deepEqual(known,[]);return pack({...job,previewPng:"invalide"});
  }});
  assert.equal(first.db.journal[0],row);
  assert.equal(requests.length,0);
  const second=await sync(first.db);
  assert.equal(requests.length,1);
  assert.equal(second.db.journal[0].preview.name,"plateau.png");
  assert.equal("previewFromClip" in second.db.journal[0],false);
  assert.equal(first.db.journal[0].previewFromClip,true);
});
