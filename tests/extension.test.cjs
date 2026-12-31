const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const js=name=>fs.readFileSync(path.join(__dirname,"..","extension",name),"utf8");
const id="a".repeat(32),url="chrome-extension://"+id+"/popup.html",from={id,url};
function harness(opt={}){
  const events={},calls=[],timers=[],storage={mwQueueV1:{pending:[],auto:true,...opt.state}};
  const event=k=>({addListener:f=>(events[k]??=[]).push(f)});
  const listeners={};
  let granted=!!opt.grant;
  const chrome={
    permissions:{contains:async()=>granted,request:async()=>{calls.push("grant");return granted=opt.allow!==false}},
    runtime:{id,getURL:p=>"chrome-extension://"+id+"/"+p,getManifest:()=>({version:opt.version||"1.4.0"}),
       onMessage:event("message"),onInstalled:event("installed"),onStartup:event("startup"),
       sendNativeMessage:async(host,p)=>{
         assert.equal(host,"fr.strate3d.maj_"+id);
         assert.deepEqual(Object.keys(p),["action"]);calls.push(p.action);
         if(opt.fail)throw Error("unavailable");
         return opt.native?await opt.native(p.action):{ok:true,version:p.action==="check"?"1.4.0":"1.5.0",latest:"1.5.0",online:true}
       },
       reload:()=>calls.push("reload")},
    action:{setBadgeText:async p=>calls.push("badge:"+p.text),setBadgeBackgroundColor:async()=>{}},
    storage:{local:{get:async k=>({[k]:storage[k]}),set:async p=>Object.assign(storage,p),remove:async k=>delete storage[k]},onChanged:event("storage")},
    tabs:{onActivated:event("tabActive"),onRemoved:event("tabClose"),query:async()=>opt.tabs||[],
          sendMessage:async tid=>opt.tabs?.find(t=>t.id===tid&&t.safe)?.url,reload:async tid=>calls.push("tab:"+tid)}
  };
  const ctx=vm.createContext({chrome,console,URL,TextEncoder,AbortSignal,setTimeout:f=>timers.push(f),clearTimeout:()=>{}});
  ctx.importScripts=(...args)=>args.forEach(name=>vm.runInContext(js(name),ctx,{filename:name}));
  ctx.importScripts("worker.js");
  function send(msg,who=from){return new Promise(resolve=>{if(!events.message[0](msg,who,resolve))resolve(null)})}
  chrome.runtime.sendMessage=send;
  const el={};
  ctx.document={getElementById:k=>el[k]??=( {textContent:"",toggleAttribute(){},addEventListener:(key,cb)=>listeners[key]=cb} )};
  return {send,calls,events,timers,storage,el,show(){ctx.importScripts("maj-popup.js")},click:()=>listeners.click()};
}
const apply={op:"strate:apply"},check={op:"strate:check"};
const turn=()=>new Promise(r=>setImmediate(r));
test("Le premier clic dans le panneau demande l’autorisation puis installe et recharge une seule fois",async()=>{
 const h=harness();h.show();await turn();assert.deepEqual(h.calls,[]);assert.match(h.el["upgrade-status"].textContent,/premier clic/);
 await h.click();await h.click();
 assert.deepEqual(h.calls,["grant","apply","badge:!"]);assert.equal(h.timers.length,1);h.timers[0]();
 assert.equal(h.calls.at(-1),"reload");assert.equal(h.storage.mwQueueV1.auto,true);assert.equal(h.storage.strateUpgradeV1.version,"1.5.0");
});
test("Les pages, les scripts de contenu et les paramètres supplémentaires sont refusés",async()=>{
 const h=harness({grant:true});
 for(const who of [{id,url:"https://makerworld.com/"},{...from,tab:{id:5}},{id:"b",url}])
   assert.equal(await h.send(apply,who),null);
 assert.equal(await h.send({...apply,path:"x"}),null);
 assert.deepEqual(h.calls,[]);
});
test("Refus de permission ou assistant hors ligne, aucune modification",async()=>{
 for(const option of [{allow:false},{fail:true}]){
   const h=harness(option);h.show();await turn();await h.click();assert.equal(h.timers.length,0);
   assert.match(h.el["upgrade-status"].textContent,/refusée|introuvable/);
   assert.equal(h.el.upgrade.disabled,false);
 }
});
test("Pas de coupure pendant l’import ou le transfert",async()=>{
 for(const state of [{run:{phase:"reading"}},{lease:{expires:Date.now()+2000}},{run:{phase:"waiting"}}]){
   const h=harness({state,grant:true});assert.equal((await h.send(apply)).ok,false);
   assert.equal(h.calls.length,0);assert.equal(h.timers.length,0);
 }
});
test("Une simple lecture signale la version sans lancer la mise à jour",async()=>{
 const h=harness({grant:true});h.show();await turn();assert.deepEqual(h.calls,["check","badge:!"]);
 assert.equal(h.el.bang.hidden,false);assert.match(h.el["upgrade-label"].textContent,/1\.5\.0/);
 assert.equal(h.timers.length,0);
});
test("Pas de redémarrage si déjà à jour, pas de régression",async()=>{
 const h=harness({grant:true,native:()=>({ok:true,version:"1.4.0",latest:"1.4.0",online:true})});
 assert.equal((await h.send(apply)).available,false);assert.equal(h.timers.length,0);
});
test("Depuis la 1.4.2, le nouvel assistant applique la mise à jour sur copie et conserve le stockage",
 {skip:!process.env.STRATE_TEST_DIR},async()=>{
   const folder=process.env.STRATE_TEST_DIR,latest=JSON.parse(js("manifest.json")).version;
   const native=action=>{
     const x=Buffer.from(JSON.stringify({action})),header=Buffer.alloc(4);
     header.writeUInt32LE(x.length);
     const b=require("node:child_process").execFileSync(path.resolve("tests/tmp/EssaiClic.exe"),
       [folder,"chrome-extension://"+id+"/"],{input:Buffer.concat([header,x]),windowsHide:true});
     assert.equal(b.readUInt32LE(),b.length-4);return JSON.parse(b.subarray(4));
   };
   const manifest=()=>JSON.parse(fs.readFileSync(path.join(folder,"copie","manifest.json"),"utf8"));
   const h=harness({version:"1.4.2",grant:true,native,state:{pending:[{key:"en attente"}],auto:true}});
   h.show();await turn();assert.equal(h.el["upgrade-label"].textContent,"Installer la "+latest);
   assert.equal(manifest().version,"1.4.2");assert.deepEqual(manifest().permissions,["storage"]);
   assert.equal(h.timers.length,0);
   await h.click();
   assert.equal(h.timers.length,1);h.timers[0]();assert.equal(h.calls.at(-1),"reload");
   assert.equal(manifest().version,latest);assert.deepEqual(manifest().permissions,["storage","alarms"]);
   assert.equal(fs.readdirSync(path.join(folder,"test","Sauvegardes")).length,1);
   assert.equal(h.storage.mwQueueV1.pending.length,1);assert.equal(h.storage.mwQueueV1.auto,true);
   const v=harness({grant:true,native,version:latest});v.show();await turn();await v.click();
   assert.equal(v.timers.length,0);assert.equal(fs.readdirSync(path.join(folder,"test","Sauvegardes")).length,1);
 });
test("Les onglets avec une saisie sont conservés",async()=>{
 const tabs=[{id:7,url:"https://strate.example.invalid/#journal",safe:true,status:"complete"},
  {id:8,url:"https://strate.example.invalid/#printer",safe:false,status:"complete"}];
 const h=harness({grant:true,tabs});await h.send(apply);assert.equal(h.storage.strateUpgradeV1.clean.length,1);
 const k=harness({grant:true,tabs,version:"1.5.0"});k.storage.strateUpgradeV1=h.storage.strateUpgradeV1;
 k.events.installed[0]();await turn();assert.deepEqual(k.calls,["tab:7"]);
});
