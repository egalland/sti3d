const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const own="https://makerworld.com/en/@account/collections/models";
const site="https://strate.example.invalid/",alarm="sti3d-collection";
const card=i=>({title:"Model "+i,url:"https://makerworld.com/en/models/"+i+"-item"});
const id="a".repeat(32),popup={id,url:"chrome-extension://"+id+"/popup.html"};
const from=tab=>({id,frameId:0,tab,url:tab.url});
const eventLoop=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(values={}){
  const events={},tabs=new Map(),alarms=new Map(),session={},removed=[],calls=[];
  let now=Date.now(),next=12;
  const local={mwQueueV1:{pending:[],own,auto:true,...values}};
  const store=obj=>({
    get:async k=>({[k]:structuredClone(obj[k])}),set:async v=>Object.assign(obj,structuredClone(v)),
    remove:async k=>delete obj[k]
  });
  const event=k=>({addListener:f=>(events[k]??=[]).push(f)});
  const fire=async(k,arg)=>{for(const f of events[k])await f(arg);await eventLoop()};
  const chrome={
    runtime:{id,getURL:p=>"chrome-extension://"+id+"/"+p,getManifest:()=>({version:"1.5.0"}),
      onInstalled:event("install"),onStartup:event("start"),onMessage:event("message")},
    action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    permissions:{contains:async()=>false},
    storage:{local:store(local),session:store(session)},
    alarms:{create:async(k,v)=>alarms.set(k,v),get:async k=>alarms.get(k),clear:async k=>alarms.delete(k),onAlarm:event("alarm")},
    windows:{onFocusChanged:event("focused"),
      create:async options=>{
        assert.equal(options.focused,false);
        const tab={windowId:98,id:++next,active:true,url:options.url};
        tabs.set(tab.id,tab);
        return {id:98,tabs:[tab],focused:false};
      },get:async id=>({id,focused:false})},
    tabs:{onActivated:event("active"),onRemoved:event("closed"),
      get:async id=>tabs.get(id),query:async()=>[...tabs.values()].filter(t=>t.url.startsWith(site)),
      create:async options=>{
        assert.equal(options.active,false);
        const tab={...options,id:++next};tabs.set(next,tab);return tab;
      },
      remove:async id=>{tabs.delete(id);removed.push(id)},
      sendMessage:async(id,msg)=>{calls.push([id,msg.op]);return !!tabs.get(id)?.live}}
  };
  function load(){
    for(const k of Object.keys(events))delete events[k];
    const ctx=vm.createContext({chrome,console,URL,TextEncoder,AbortSignal,crypto,setTimeout,clearTimeout,Date:class extends Date{static now(){return now}}});
    ctx.importScripts=(...args)=>args.forEach(name=>vm.runInContext(fs.readFileSync(path.join(__dirname,"..","extension",name),"utf8"),ctx,{filename:name}));
    ctx.importScripts("worker.js");
  }
  load();
  const send=(msg,who=popup)=>new Promise(resolve=>{if(!events.message[0](msg,who,resolve))resolve(null)});
  const state=()=>local.mwQueueV1;
  const status=()=>send({op:"status"});
  const latest=()=>tabs.get(next);
  const tick=async(name=alarm)=>{now=alarms.get(name).when;await fire("alarm",{name})};
  const scan=async()=>{
    await eventLoop();await tick();
    const tab=latest();assert.equal(tab.url,own);
    const {watch}=await send({op:"status",readerReady:true},from(tab));
    assert.equal(watch.url,own);
    return (items,fields={},origin=from(tab))=>send({op:"watched",token:watch.token,items,complete:true,...fields},origin);
  };
  const drain=async(tab=latest(),ok=true)=>{
    const {batch}=await send({op:"take"},from(tab));
    assert.ok(batch);
    assert.ok((await send({op:"ack",id:batch.id,added:batch.items.length,updated:0,ok},from(tab))).ok);
    return batch.items.length;
  };
  return {send,fire,alarms,tabs,latest,calls,removed,scan,state,status,tick,load,session,drain};
}
test("Démarrage, suspension du worker, 67 cartes sans onglet STI3D, deux confirmations, puis delta seulement",async()=>{
  const h=fixture();await h.fire("start");
  assert.equal(h.alarms.get(alarm).periodInMinutes,30);
  const submit=await h.scan(),all=Array.from({length:67},(_,i)=>card(i+1));
  assert.equal((await h.status()).watch.phase,"reading");
  h.load();await eventLoop();
  assert.ok((await submit(all)).ok);
  assert.equal(h.latest().url,site+"#maker-sync");
  assert.equal((await h.status()).watch.count,67);
  assert.equal(h.state().pending.length,67);
  assert.equal(await h.drain(),60);assert.equal(h.tabs.size,1);
  assert.equal(await h.drain(),7);assert.equal(h.tabs.size,0);
  assert.equal((await h.status()).watch.phase,"idle");
  await (await h.scan())(all);assert.equal(h.tabs.size,0);assert.equal(h.state().pending.length,0);
  await (await h.scan())([...all,card(68)]);
  assert.equal(h.state().pending.length,1);assert.equal(h.state().pending[0].key,"68");
  assert.equal(h.state().pending[0].item.batch,true);assert.equal(await h.drain(),1);
});
test("Désactivation, import manuel et demande depuis un autre site",async()=>{
  const h=fixture({auto:false,own:""});await h.fire("install");assert.equal(h.alarms.size,0);
  assert.equal((await h.send({op:"watchNow"})).ok,false);
  await h.send({op:"auto",on:true});
  await h.send({op:"own",url:own},from({id:3,url:card(1).url}));
  assert.equal(h.alarms.size,1);
  await h.send({op:"watchNow"},from({id:2,url:site}));
  assert.equal(h.tabs.size,0);
  const submit=await h.scan();await h.send({op:"auto",on:false});
  assert.equal(h.alarms.size,0);assert.equal(h.tabs.size,0);
  assert.equal((await submit([card(1)])).ok,false);
  assert.equal(h.state().pending.length,0);
  const h2=fixture({run:{phase:"reading",id:"a",due:0,failed:[],count:1,index:0}});
  await eventLoop();await h2.tick();assert.equal(h2.tabs.size,0);
});
test("Jeton, compte, contexte et onglet obligatoires, un clic ne crée pas de doublon",async()=>{
  const h=fixture(),submit=await h.scan();
  await h.send({op:"watchNow"});assert.equal(h.tabs.size,1);
  for(const [msg,tab] of [[{token:"wrong"},h.latest()],[{}, {...h.latest(),id:33}],[{},{...h.latest(),url:own.replace("account","else")}]]){
    assert.equal((await submit([card(1)],msg,from(tab))).ok,false);
  }
  h.latest().active=true;await h.fire("active",{tabId:h.latest().id});
  await submit([card(1)]);assert.equal(h.removed.length,0);assert.equal(h.state().pending.length,0);
  assert.equal((await h.status()).watch.phase,"error");
});
test("Délais et redémarrage ne ferment aucun onglet repris, épinglé, réutilisé ou redirigé",async()=>{
  for(const change of [{pinned:true},{active:true},{pendingUrl:"https://example.org/"},{url:site}]){
    const h=fixture();await h.scan();Object.assign(h.latest(),change);
    await h.tick(alarm+"-timeout");assert.equal(h.removed.length,0);assert.equal((await h.status()).watch.phase,"error");
  }
  const h=fixture();await h.scan();delete h.session[alarm];h.load();await h.fire("start");
  assert.equal(h.removed.length,0);assert.equal(h.tabs.size,1);assert.equal((await h.status()).watch.phase,"idle");
});
test("Lecture partielle, reprise de file après échec et conservation d’une fiche détaillée",async()=>{
  const h=fixture({pending:[{key:"1",rev:"x",item:{...card(1),grams:10}}]});
  await (await h.scan())([card(1),card(2)],{complete:false,reason:"Lecture partielle"});
  assert.equal(h.state().pending[0].item.grams,10);assert.equal(h.state().pending.length,2);
  assert.equal((await h.status()).watch.at,0);
  await h.drain(h.latest(),false);assert.equal(h.state().pending.length,2);assert.equal(h.tabs.size,0);
  await (await h.scan())([card(1),card(2)]);assert.equal(await h.drain(),2);
  assert.equal(h.state().pending.length,0);
});
test("Un récepteur déjà ouvert reste intact et la lecture automatique ne divulgue pas de lien de compte au site",async()=>{
  const h=fixture(),tab={id:1,url:site+"#stock",live:true};
  h.tabs.set(1,tab);await (await h.scan())([card(7)]);
  assert.equal(h.tabs.size,1);assert.deepEqual(h.calls.at(-1),[1,"drain"]);
  const result=await h.send({op:"take"},from(tab));
  assert.equal(result.watch.count,1);assert.equal(JSON.stringify(result).includes("@account"),false);
  assert.equal(h.tabs.get(1),tab);
});
test("Un changement déclenche la lecture détaillée en fenêtre non focalisée. Les passages stables restent masqués",async()=>{
  const h=fixture();
  const items=Array.from({length:67},(_,i)=>card(i+1));
  const top={head:true,expected:67,complete:false};
  await (await h.scan())(items.slice(0,20),top);
  const win=h.latest();
  assert.equal(win.windowId,98);
  await h.fire("active",{tabId:win.id});
  const {watch}=await h.send({op:"status",readerReady:true},from(win));
  assert.equal(watch.windowed,true);assert.equal(watch.headOnly,false);
  await h.send({op:"watched",token:watch.token,items,complete:true},from(win));
  assert.equal((await h.status()).watch.count,67);assert.equal(h.tabs.has(win.id),false);
  assert.equal(await h.drain(),60);assert.equal(await h.drain(),7);
  const full=(await h.status()).watch.at;
  await (await h.scan())(items.slice(0,20),top);
  const {watch:stable}=await h.status();
  assert.equal(h.tabs.size,0);assert.equal(stable.at,full);assert.ok(stable.checked>full);
  await (await h.scan())([card(99),...items.slice(0,19)],top);
  const userWindow=h.latest();
  assert.equal(userWindow.windowId,98);
  await h.fire("focused",userWindow.windowId);
  assert.equal(h.tabs.has(userWindow.id),true);assert.equal(h.state().pending.length,1);
});
test("Aucun transfert automatique pour une identité absente ou différente, même depuis une fiche",async()=>{
  const h=fixture();
  for(const owner of [undefined,own.replace("account","autre")]){
    const result=await h.send({op:"queue",owner,manual:false,items:[card(1)]},from({id:3,url:card(1).url}));
    assert.equal(result.ok,false);assert.equal(h.state().pending.length,0);
  }
  await h.send({op:"queue",owner:own,manual:false,items:[card(1)]},from({id:3,url:card(1).url}));
  assert.equal(await h.drain(),1);
  await (await h.scan())([card(1)]);
  assert.equal(h.tabs.size,0);assert.equal(h.state().pending.length,0);
});

test("Trois nouveautés avant le dernier relevé connu passent sans fenêtre supplémentaire",async()=>{
  const h=fixture();
  const items=Array.from({length:67},(_,i)=>card(i+1));
  assert.equal((await h.send({op:"observed",owner:own,items,expected:67},from({id:9,url:own}))).ok,true);
  await h.drain();await h.drain();
  const next=[card(70),card(69),card(68),...items.slice(0,17)];
  await (await h.scan())(next,{head:true,expected:70,complete:false});
  assert.equal(h.latest().url,site+"#maker-sync");
  assert.equal(await h.drain(),3);
  assert.equal((await h.status()).watch.total,70);
  await (await h.scan())(next,{head:true,expected:70,complete:false});
  assert.equal(h.tabs.size,0);
});
