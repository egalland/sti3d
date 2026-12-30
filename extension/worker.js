"use strict";
importScripts("queue.js","batch.js","bambu.js");
const Q=globalThis.StrateQueue, B=globalThis.StrateBatch;
const home=Q.origin+"/#collection";
const popupUrl=chrome.runtime.getURL("popup.html");
const siteTabs=()=>chrome.tabs.query({url:Q.origin+"/*"});
const key="mwQueueV1";
let chain=Promise.resolve(), wake;
const load=async()=> (await chrome.storage.local.get(key))[key] || Q.initial();
const message=(tab,body)=>chrome.tabs.sendMessage(tab,body).catch(()=>{});
const active=r=>["collect","waiting","reading","paused"].includes(r?.phase);
function status(s,details=false) {
  return {auto:s.auto,pending:s.pending.length,error:s.error||"",last:s.last,own:s.own,
    run:s.run?B.summary(s.run,details):null};
}
async function notifySite(open,background=false) {
  const tabs=await siteTabs();
  if(!tabs.length && open)return chrome.tabs.create({url:home,...(background?{active:false}:{})});
  for(const tab of tabs)void message(tab.id,{op:"drain"});
}
function schedule(s) {
  if(wake)clearTimeout(wake);
  const r=s.run;
  if(!r)return;
  // A persistent deadline also lets an open Strate tab resume a suspended worker.
  const due=r.phase==="reading" ? (r.flight?.until||r.due) : r.phase==="collect"?r.since+70000:0;
  if(due)wake=setTimeout(()=>serialize(tick),Math.min(20000,Math.max(30,due-Date.now())));
}
async function save(s,report=false) {
  if(s.run && ["done","stopped"].includes(s.run.phase)) {
    // Keep only the cards needed for an explicit retry. The delivery queue is separate.
    s.run.cards=[];
    s.run.awaiting=[];
    s.run.finishedAt??=Date.now();
    if(s.run.phase==="stopped")s.run.failed=[];
  }
  await chrome.storage.local.set({[key]:s});
  schedule(s);
  const r=s.run,n=s.pending.length;
  const text=r?.phase==="paused"?"Ⅱ":r?.phase==="collect"?"…":r?.phase==="reading"?String(r.index)+"/"+r.count:n>99?"99+":n?String(n):upgrades.badge();
  await chrome.action.setBadgeBackgroundColor({color:"#be370a"}).catch(()=>{});
  await chrome.action.setBadgeText({text}).catch(()=>{});
  if(report && r) {
    for(const t of await siteTabs())void message(t.id,{op:"progress",run:B.summary(r)});
  }
}
function serialize(fn) {
  const task=chain.then(fn);
  chain=task.catch(()=>{});
  return task;
}
// Never navigate or remove a tab that belongs to the user. An inactive tab has
// to match both the session-scoped owner and the last model we opened.
async function owned(r) {
  if(!Number.isInteger(r.tab))return false;
  const session=(await chrome.storage.session.get("reader")).reader;
  if(session?.run!==r.id||session.tab!==r.tab)return false;
  const tab=await chrome.tabs.get(r.tab).catch(()=>null);
  return !!tab&&!tab.active&&!tab.pinned&&B.modelNumber(tab.pendingUrl||tab.url)===r.modelId;
}
async function release(r,close=true) {
  if(!Number.isInteger(r.tab))return;
  if(close && await owned(r))await chrome.tabs.remove(r.tab).catch(()=>{});
  delete r.tab;
  delete r.modelId;
  await chrome.storage.session.remove("reader");
}
async function interrupt(s,reason,close) {
  const r=s.run;
  if(r.flight && r.tab!=null)void message(r.tab,{op:"stop",token:r.flight.token});
  B.pause(s,reason);
  await release(r,close);
  await save(s,true);
  await notifySite(false);
}
async function finish(s,result) {
  const r=s.run;
  B.finishOne(s,result,Date.now());
  if(r.phase==="done")await release(r);
  if(r.phase==="paused")await release(r,false);
  await save(s,true);
  if(s.pending.length)await notifySite(false);
}
async function tick() {
  const s=await load(),r=s.run,now=Date.now();
  if(!r)return;
  if(r.phase==="collect"&&now>=r.since+70000) {
    r.phase="stopped";
    r.message="Collecte interrompue. Ouvre la collection et relance l’import.";
    void message(r.source,{op:"stop",run:r.id});
    return save(s,true);
  }
  if(r.phase!=="reading" || (r.flight?.until||r.due)>now)return schedule(s);
  if(r.flight) {
    if(!await owned(r))return interrupt(s,"L’onglet de lecture n’est plus disponible.",false);
    void message(r.tab,{op:"stop",token:r.flight.token});
    return finish(s,{reason:"Le profil n’a pas répondu à temps."});
  }
  const card=B.current(r);
  if(!card)return;
  const flight={token:crypto.randomUUID(),until:now+28000};
  try {
    if(Number.isInteger(r.tab)) {
      if(!await owned(r))return interrupt(s,"L’onglet de lecture a changé. Reprends quand tu veux.",false);
      await chrome.tabs.update(r.tab,{url:card.url});
    } else {
      const t=await chrome.tabs.create({active:false,url:card.url});
      r.tab=t.id;
      await chrome.storage.session.set({reader:{run:r.id,tab:r.tab}});
    }
    r.modelId=B.modelNumber(card.url);
    r.flight=flight;
    await save(s,true);
  }catch{
    await interrupt(s,"Impossible de charger la fiche MakerWorld. Reprends l’import.",false);
  }
}
async function tabInterrupted(id,closed) {
  const s=await load(),r=s.run;
  if(r?.phase==="collect"&&closed&&r.source===id) {
    r.phase="stopped";r.message="La collection a été fermée. Relance la collecte.";
    return save(s,true);
  }
  if(r?.phase==="reading"&&r.tab===id)
    return interrupt(s,"Onglet de lecture repris ou fermé. Tu peux reprendre l’import.",false);
}
chrome.tabs.onActivated?.addListener(({tabId})=>serialize(()=>tabInterrupted(tabId,false)));
chrome.tabs.onRemoved?.addListener(tabId=>serialize(()=>tabInterrupted(tabId,true)));
chrome.runtime.onStartup?.addListener(()=>serialize(async()=>{
  const s=await load(),r=s.run;
  if(r?.phase==="reading")await interrupt(s,"Brave a redémarré. Reprends l’import.",false);
  else if(r?.phase==="collect"){r.phase="stopped";r.message="Relance la collecte après le redémarrage.";await save(s,true);}
}));
async function handle(msg,sender) {
  if(!msg||sender.id!==chrome.runtime.id)return;
  const popup=sender.url===popupUrl;
  const tabId=sender.tab?.id;
  const top=Number.isInteger(tabId)&&sender.frameId===0;
  const maker=top&&Q.maker(sender.url);
  const site=top&&sender.url?.startsWith(Q.origin+"/");
  if(!(popup||maker||site))return;
  const s=await load(),r=s.run,now=Date.now();
  if(!wake && r)schedule(s);
  if(msg.op==="status"&&(popup||maker)){
    const state=status(s,popup);
    if(maker && msg.readerReady && r?.phase==="reading" && r.tab===tabId && r.flight &&
        B.modelNumber(sender.url)===r.modelId && await owned(r)) {
      state.read={op:"read",token:r.flight.token,card:B.current(r)};
    }
    return state;
  }
  if(maker && msg.op==="collect") {
    if(active(r))return {ok:false,error:"Un import est déjà en cours. Termine-le ou arrête-le avant de recommencer."};
    s.run=B.start(tabId,now);
    await save(s,true);
    return {ok:true,runId:s.run.id,...status(s)};
  }
  if(maker && r?.phase==="collect" && tabId===r.source && msg.run===r.id){
    if(msg.op==="scanning") {
      if(Number.isSafeInteger(msg.count)&&msg.count>=0)r.count=msg.count;
      if(Number.isSafeInteger(msg.expected)&&msg.expected>0)r.expected=msg.expected;
      await save(s,true);
      return {ok:true};
    }
    if(msg.op==="collected") {
      B.collect(s,msg,now);
      await save(s,true);
      if(r.phase==="waiting")await notifySite(true,true);
      return {ok:true};
    }
  }
  if(maker && msg.op==="profile" && r?.phase==="reading" && r.tab===tabId &&
     r.flight && r.flight.token===msg.token && B.modelNumber(sender.url)===r.modelId) {
    if(!await owned(r))return interrupt(s,"L’onglet de lecture a changé. Reprends quand tu veux.",false);
    await finish(s,msg.result);
    return {ok:true};
  }
  if(popup && msg.op==="stop" && active(r)) {
    if(r.phase==="collect")void message(r.source,{op:"stop",run:r.id});
    if(r.tab!=null && r.flight)void message(r.tab,{op:"stop",token:r.flight.token});
    await release(r);
    B.flush(s);
    r.phase="stopped";
    delete r.flight;
    r.message="Import arrêté. Les modèles déjà envoyés sont conservés.";
    await save(s,true);
    await notifySite(false);
    return {ok:true,...status(s,true)};
  }
  if(popup && msg.op==="pause" && r?.phase==="reading"){
    await interrupt(s,"Lecture en pause.",true);
    return {ok:true,...status(s,true)};
  }
  if(popup && msg.op==="resume" && r && B.retry(r,now)) {
    await save(s,true);
    await notifySite(true,true);
    return {ok:true,...status(s,true)};
  }
  if(popup&&msg.op==="auto"){
    s.auto=msg.on===true;
    if(!s.auto)s.own="";
    await save(s);
    const tabs=await chrome.tabs.query({url:["https://makerworld.com/*","https://www.makerworld.com/*"]});
    for(const t of tabs)void message(t.id,{op:"settings",auto:s.auto});
    return status(s,true);
  }
  if(popup&&msg.op==="open"){
    const tabs=await siteTabs();
    if(tabs.length){
      await chrome.tabs.update(tabs[0].id,{active:true});
      await chrome.windows.update(tabs[0].windowId,{focused:true});
    }else await chrome.tabs.create({url:home});
    s.blockedUntil=0;
    await save(s);
    await notifySite(false);
    return status(s,true);
  }
  if(maker&&msg.op==="own"&&s.auto&&Q.ownList(msg.url)){
    if(s.own!==msg.url){s.own=msg.url;await save(s);}
    return {ok:true};
  }
  if(maker&&msg.op==="queue"&&Array.isArray(msg.items)&&(msg.manual===true||s.auto)){
    const accepted=Q.enqueue(s,msg.items);
    if(!accepted)return {ok:false,error:"Aucun modèle reconnu sur cette page."};
    if(msg.manual)s.blockedUntil=0;
    await save(s);
    await notifySite(msg.manual===true).catch(()=>{});
    return {ok:true,accepted,...status(s)};
  }
  if(site&&msg.op==="take"){
    const batch=Q.take(s,tabId,now);
    if(batch)await save(s);
    return {batch,run:r&&(!r.finishedAt||now-r.finishedAt<600000)?B.summary(r):null};
  }
  if(site&&msg.op==="ack"){
    const keys=r?.phase==="waiting"?s.pending.filter(row=>s.lease?.revs.includes(row.rev)).map(row=>row.key):[];
    const ok=Q.ack(s,tabId,msg,now);
    if(ok){
      if(r?.phase==="waiting"&&!s.error)B.confirmed(r,keys,msg.targets,now);
      await save(s,!!r);
    }
    return {ok};
  }
}
let historyFlight,historyStarted=0;
importScripts("maj.js");
const upgrades=globalThis.StrateUpgrades({popupUrl,load,serialize,active,siteTabs,message,historyBusy:()=>!!historyFlight});
async function historyRequest(msg){
  if(Date.now()-historyStarted<10000)return {ok:false,error:"busy"};
  historyStarted=Date.now();
  const {nonce,proof,since,previewed}=msg;
  const input={nonce,proof,since,previewed};
  const tabs=await chrome.tabs.query({url:"https://makerworld.com/*"});
  const tab=tabs.find(t=>!t.discarded && t.status==="complete");
  if(tab){
    const result=await chrome.tabs.sendMessage(tab.id,{op:"readBambuHistory",input},{frameId:0}).catch(()=>null);
    if(typeof result?.ok==="boolean")return result;
  }
  return globalThis.StrateBambu.collect(input);
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(msg?.op==="strate:check"||msg?.op==="strate:apply")return upgrades.handle(msg,sender,respond);
  if(upgrades.applying()) {respond({ok:false,error:"busy"});return;}
  if(msg?.op==="bambuHistory"){
    if(sender.id!==chrome.runtime.id||!Number.isInteger(sender.tab?.id)||sender.frameId!==0||
       !sender.url?.startsWith(Q.origin+"/"))return;
    if(historyFlight){respond({ok:false,error:"busy"});return;}
    historyFlight=historyRequest(msg).then(respond,e=>respond({ok:false,error:e?.message||"offline"}))
      .finally(()=>{historyFlight=null});
    return true;
  }
  // Keep the storage operations short. The content scripts do all page waiting.
  serialize(()=>handle(msg,sender)).then(
    result=>respond(result??null),
    ()=>respond({ok:false,error:"Impossible de traiter la demande. Vérifie le stockage local et réessaie."})
  ).catch(()=>{});
  return true;
});
