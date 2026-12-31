"use strict";
importScripts("queue.js","batch.js","bambu.js");
const Q=globalThis.StrateQueue, B=globalThis.StrateBatch;
const home=Q.origin+"/#collection";
const popupUrl=chrome.runtime.getURL("popup.html");
const siteTabs=async()=>(await chrome.tabs.query({url:Q.origin+"/*"})).filter(tab=>!tab.incognito);
const key="mwQueueV1";
let chain=Promise.resolve(), wake;
const load=async()=> (await chrome.storage.local.get(key))[key] || Q.initial();
const message=(tab,body)=>chrome.tabs.sendMessage(tab,body).catch(()=>{});
const active=r=>["collect","waiting","reading","paused"].includes(r?.phase);
function status(s,details=false) {
  return {...(details?{watch:watchView(s)}:{}),auto:s.auto,pending:s.pending.length,error:s.error||"",last:s.last,own:s.own,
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
  if(s.watch?.job?.tab===id){
    // Opening a window activates its only tab, even though the window itself
    // stays behind the user's current window. Focus is handled separately.
    if(!closed&&s.watch.job.windowId!=null)return;
    if(closed&&s.lease?.tabId===id)delete s.lease;
    await endWatch(s,"Onglet temporaire repris ou fermé. Nouvel essai au prochain passage.",false);
  }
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
// Automatic collection sync. Store the delivery queue across restarts, but never
// trust a tab ID across browser sessions. MV3 may suspend us between any two messages.
const WATCH_ALARM="sti3d-collection", TIMEOUT_ALARM=WATCH_ALARM+"-timeout";
const PERIOD=30, MINUTE=60000, RECEIVER=Q.origin+"/#maker-sync";
const enabled=s=>s.auto&&Q.ownList(s.own);
const sameOwner=(s,url)=>enabled(s)&&Q.ownList(url)&&s.own.split("@")[1]===url.split("@")[1];
const manualBusy=s=>active(s.run)&&s.run.phase!=="paused";
const watchState=s=>s.watch??={};
function watchView(s) {
  const w=s.watch||{};
  return {phase:w.job?.kind||(w.message?"error":"idle"),count:w.count||0,total:w.total??w.count??0,
    at:w.at||0,checked:w.checked||0,next:w.next||0,message:w.message||""};
}
function publicWatch(s) {
  return {...watchView(s),auto:!!s.auto,linked:!!enabled(s),pending:s.pending.length};
}
async function planWatch(s,delay=PERIOD*MINUTE) {
  if(!enabled(s)) {
    await chrome.alarms.clear(WATCH_ALARM);
    return;
  }
  const when=Date.now()+delay;
  await chrome.alarms.create(WATCH_ALARM,{when,periodInMinutes:PERIOD});
  watchState(s).next=when;
}
async function ownedWatch(job) {
  if(!job||!Number.isInteger(job.tab))return false;
  const session=await chrome.storage.session.get(WATCH_ALARM);
  if(session[WATCH_ALARM]!==job.token)return false;
  const tab=await chrome.tabs.get(job.tab).catch(()=>null);
  if(!tab||tab.pinned||tab.incognito||(tab.pendingUrl||tab.url)!==job.url)return false;
  if(job.windowId==null)return !tab.active;
  if(tab.windowId!==job.windowId)return false;
  const view=await chrome.windows.get(job.windowId).catch(()=>null);
  return !!view&&!view.focused;
}
async function releaseWatch(s,close=true) {
  const job=s.watch?.job;
  if(!job)return;
  if(job.kind==="reading")void message(job.tab,{op:"cancelWatch",token:job.token});
  if(close&&await ownedWatch(job))await chrome.tabs.remove(job.tab).catch(()=>{});
  delete s.watch.job;
  await chrome.storage.session.remove(WATCH_ALARM);
  await chrome.alarms.clear(TIMEOUT_ALARM);
}
async function temporary(s,kind,url,windowed=false) {
  const w=watchState(s);
  // A login redirect is outside our allowed closing scope. Wait for the user
  // to resolve or close it instead of leaving another tab at each interval.
  const gate=WATCH_ALARM+"-gate-"+kind;
  const previous=(await chrome.storage.session.get(gate))[gate];
  if(previous){
    const tab=await chrome.tabs.get(previous).catch(()=>null);
    if(tab&&(tab.pendingUrl||tab.url)!==url){
      w.message="Connexion nécessaire. Vérifie l’onglet "+(kind==="reading"?"MakerWorld":"STI3D")+" déjà ouvert.";
      return save(s);
    }
    await chrome.storage.session.remove(gate);
  }
  const token=crypto.randomUUID(),until=Date.now()+(kind==="reading"?100000:120000);
  await chrome.alarms.create(TIMEOUT_ALARM,{when:until});
  await chrome.storage.session.set({[WATCH_ALARM]:token});
  try {
    if(windowed) {
      // The infinite list waits for rendering in an active tab. The one-tab
      // window is deliberately unfocused. Only our own tab may ever be closed.
      const view=await chrome.windows.create({focused:false,type:"normal",width:1100,height:800,url});
      const [tab]=view.tabs||await chrome.tabs.query({windowId:view.id});
      if(!Number.isInteger(tab?.id)||!Number.isInteger(view.id))throw Error("window");
      w.job={kind,url,token,until,tab:tab.id,windowId:view.id};
    }else{
      const tab=await chrome.tabs.create({active:false,url});
      w.job={kind,url,token,until,tab:tab.id};
    }
    await save(s);
  }catch{
    await releaseWatch(s);
    w.message="Impossible d’ouvrir l’onglet temporaire. Nouvel essai au prochain passage.";
    await save(s);
  }
}
async function endWatch(s,reason,close=true) {
  await releaseWatch(s,close);
  watchState(s).message=reason;
  await save(s);
}
async function expireWatch(s) {
  const job=s.watch?.job;
  if(!job)return;
  if(job.until>Date.now()) {
    await chrome.alarms.create(TIMEOUT_ALARM,{when:job.until});
    return;
  }
  const session=await chrome.storage.session.get(WATCH_ALARM);
  if(session[WATCH_ALARM]===job.token){
    const tab=await chrome.tabs.get(job.tab).catch(()=>null);
    if(tab&&(!tab.active||job.windowId!=null)&&!tab.pinned&&(tab.pendingUrl||tab.url)!==job.url)
      await chrome.storage.session.set({[WATCH_ALARM+"-gate-"+job.kind]:job.tab});
  }
  if(s.lease?.tabId===job.tab)delete s.lease;
  await endWatch(s,job.kind==="reading"?"Lecture interrompue. Vérifie ta connexion à MakerWorld.":
    "Livraison en attente. Vérifie ta connexion à STI3D.");
}
async function startWatch(s) {
  if(!enabled(s)||upgrades.applying())return;
  const w=watchState(s);
  if(w.job&&w.job.until<=Date.now())await expireWatch(s);
  if(w.job)return;
  if(manualBusy(s)||s.lease?.expires>Date.now()){
    w.message="Vérification reportée pendant l’import en cours.";
    await planWatch(s,5*MINUTE);
    return save(s);
  }
  w.message="";
  await planWatch(s);
  await temporary(s,"reading",s.own);
}
async function deliverWatch(s) {
  if(!enabled(s)||s.watch?.job||manualBusy(s)||!s.pending.length||
     s.lease?.expires>Date.now()||s.blockedUntil>Date.now())return;
  // Only a live receiver counts. A discarded tab, or one loaded before an
  // extension upgrade, has no content script to confirm a transfer.
  const tabs=await siteTabs();
  for(const tab of tabs) {
    if(!tab.discarded&&!tab.incognito&&await message(tab.id,{op:"drain"})===true)return;
  }
  await temporary(s,"sending",RECEIVER);
}
async function acceptWatch(s,msg) {
  const w=s.watch,entries=new Map();
  const valid=Array.isArray(msg.items);
  for(const item of valid?msg.items:[]) {
    const row=Q.normalize({title:item?.title,url:item?.url,image:item?.image,batch:true});
    if(row)entries.set(row.key,row.item);
  }
  const complete=valid&&msg.complete===true&&entries.size===msg.items.length;
  const seen=new Set(w.seen||[]);
  const pending=new Set(s.pending.map(row=>row.key));
  const fresh=[];
  for(const [id,card] of entries)if(!seen.has(id)&&!pending.has(id))fresh.push(card);
  // Persist the index and queue in the SAME write. A pending revision is
  // only removed after the site's existing acknowledgement of a successful save.
  if(fresh.length)Q.enqueue(s,fresh);
  const head=[...entries.keys()].slice(0,20);
  if(!complete&&msg.head===true&&w.job.windowId==null&&entries.size>=20&&
     Number.isSafeInteger(msg.expected)&&msg.expected>entries.size&&entries.size===msg.items.length){
    // Most checks only compare the count and newest cards. A change or a
    // missing/old baseline requires a full pass. Never infer a complete list
    // merely from the number of records stored in the workshop.
    w.seen=[...new Set([...seen,...entries.keys()])];
    const added=msg.expected-(w.total??w.count);
    // New favorites are prepended. Only advance incrementally when the entire
    // overlap still matches in order and the increase accounts for every new ID.
    const current=w.at&&added>=0&&added<head.length&&w.head?.length===head.length&&
      head.slice(0,added).every(id=>!w.head.includes(id))&&
      head.slice(added).every((id,i)=>id===w.head[i]);
    await releaseWatch(s);
    if(!current){
      w.message=String(msg.reason||"").slice(0,100);
      await save(s);
      return temporary(s,"reading",s.own,true);
    }
    w.head=head;
    w.total=msg.expected;
    w.checked=Date.now();
    w.message="";
  }else if(complete) {
    w.checked=w.at=Date.now();
    w.head=head;
    w.total=w.count=entries.size;
    w.seen=[...entries.keys()];
    w.message="";
  }else{
    w.seen=[...new Set([...seen,...entries.keys()])];
    const reason=typeof msg.reason==="string"&&msg.reason.trim()?msg.reason.slice(0,140):
      "Lecture partielle. Nouvelle vérification au prochain passage.";
    w.message=[w.job?.windowId!=null?w.message:"",reason].filter(Boolean).join(" ");
  }
  await releaseWatch(s);
  await save(s);
  await deliverWatch(s);
}
async function bootstrapWatch(startup=false) {
  const s=await load();
  const job=s.watch?.job;
  if(job) {
    const session=await chrome.storage.session.get(WATCH_ALARM);
    if(session[WATCH_ALARM]!==job.token) {
      // A stale local record cannot authorize closing a restored tab.
      if(s.lease?.tabId===job.tab)delete s.lease;
      delete s.watch.job;
      await save(s);
    }else{
      await expireWatch(s);
    }
  }
  if(!enabled(s))return;
  if(startup||!await chrome.alarms.get(WATCH_ALARM)){
    await planWatch(s,10000);
    await save(s);
  }
}
function background(task){void serialize(task).catch(()=>{});}
if(chrome.alarms) {
  chrome.windows?.onFocusChanged?.addListener(windowId=>background(async()=>{
    if(windowId<0)return;
    const s=await load();
    if(s.watch?.job?.windowId===windowId)
      await endWatch(s,"Fenêtre reprise. Nouvel essai au prochain passage.",false);
  }));
  chrome.alarms.onAlarm.addListener(({name})=>{
    if(name===WATCH_ALARM)background(async()=>startWatch(await load()));
    if(name===TIMEOUT_ALARM)background(async()=>expireWatch(await load()));
  });
  chrome.runtime.onInstalled?.addListener(()=>background(()=>bootstrapWatch(true)));
  chrome.runtime.onStartup?.addListener(()=>background(()=>bootstrapWatch(true)));
  background(()=>bootstrapWatch());
}
async function handle(msg,sender) {
  if(!msg||sender.id!==chrome.runtime.id)return;
  const popup=sender.url===popupUrl&&!sender.tab;
  const tabId=sender.tab?.id;
  const top=Number.isInteger(tabId)&&sender.frameId===0&&!sender.tab.incognito;
  const maker=top&&Q.maker(sender.url);
  const site=top&&sender.url?.startsWith(Q.origin+"/");
  if(!(popup||maker||site))return;
  const s=await load(),r=s.run,now=Date.now();
  if(!wake && r)schedule(s);
  if(msg.op==="status"&&(popup||maker)){
    const state=status(s,popup);
    const job=s.watch?.job;
    if(maker&&job?.kind==="reading"&&job.tab===tabId) {
      // A redirected page must never trigger the normal observation path.
      if(enabled(s)&&msg.readerReady&&sender.url===job.url&&job.url===s.own&&await ownedWatch(job))
        return {auto:true,watch:{token:job.token,url:job.url,windowed:job.windowId!=null,headOnly:job.windowId==null}};
      return {auto:false};
    }
    if(maker && msg.readerReady && r?.phase==="reading" && r.tab===tabId && r.flight &&
        B.modelNumber(sender.url)===r.modelId && await owned(r)) {
      state.read={op:"read",token:r.flight.token,card:B.current(r)};
    }
    return state;
  }
  if(popup&&msg.op==="watchNow"){
    if(!enabled(s))return {ok:false,error:"Connecte-toi à MakerWorld et active la synchronisation."};
    await startWatch(s);
    return status(s,true);
  }
  if(maker&&msg.op==="watched") {
    const job=s.watch?.job;
    if(!enabled(s)||job?.kind!=="reading"||tabId!==job.tab||msg.token!==job.token||
       sender.url!==job.url||s.own!==job.url||!await ownedWatch(job))return {ok:false};
    await acceptWatch(s,msg);
    return {ok:true};
  }
  if(maker&&s.watch?.job?.tab===tabId)return {ok:false};
  if(maker&&msg.op==="observed"&&sameOwner(s,msg.owner)&&sender.url===msg.owner&&
      !s.watch?.job&&Array.isArray(msg.items)&&msg.items.length>0&&msg.items.length===msg.expected) {
    await acceptWatch(s,{items:msg.items,complete:true});
    return {ok:true};
  }
  if(maker && msg.op==="collect") {
    if(active(r))return {ok:false,error:"Un import est déjà en cours. Termine-le ou arrête-le avant de recommencer."};
    if(s.watch?.job?.kind==="reading")await endWatch(s,"Priorité à l’import manuel.");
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
    if(s.watch?.job?.kind==="reading")await releaseWatch(s);
    await save(s,true);
    await notifySite(true,true);
    return {ok:true,...status(s,true)};
  }
  if(popup&&msg.op==="auto"){
    s.auto=msg.on===true;
    if(!s.auto){
      await releaseWatch(s);
      delete s.watch;
      s.own="";
    }
    await planWatch(s,10000);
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
    if(!Q.ownList(s.own)){
      s.own=msg.url;
      await planWatch(s,10000);
      await save(s);
    }else if(!sameOwner(s,msg.url)){
      return {ok:false};
    }
    return {ok:true};
  }
  if(maker&&msg.op==="queue"&&Array.isArray(msg.items)&&(msg.manual===true||s.auto)){
    let items=msg.items;
    if(!msg.manual){
      if(!sameOwner(s,msg.owner))return {ok:false};
      const known=new Set(s.watch?.seen||[]);
      items=items.filter(item=>!known.has(B.modelNumber(item?.url)));
      if(!items.length)return {ok:true,accepted:0};
      for(const item of items){
        const row=Q.normalize(item);
        if(row)known.add(row.key);
      }
      watchState(s).seen=[...known];
    }
    const accepted=Q.enqueue(s,items);
    if(!accepted)return {ok:false,error:"Aucun modèle reconnu sur cette page."};
    if(msg.manual)s.blockedUntil=0;
    await save(s);
    if(!msg.manual&&enabled(s))await deliverWatch(s);
    else await notifySite(msg.manual===true).catch(()=>{});
    return {ok:true,accepted,...status(s)};
  }
  if(site&&msg.op==="take"){
    const batch=Q.take(s,tabId,now);
    if(batch)await save(s);
    return {batch,watch:publicWatch(s),run:r&&(!r.finishedAt||now-r.finishedAt<600000)?B.summary(r):null};
  }
  if(site&&msg.op==="ack"){
    const keys=r?.phase==="waiting"?s.pending.filter(row=>s.lease?.revs.includes(row.rev)).map(row=>row.key):[];
    const ok=Q.ack(s,tabId,msg,now);
    if(ok){
      if(r?.phase==="waiting"&&!s.error)B.confirmed(r,keys,msg.targets,now);
      if(s.watch?.job?.kind==="sending"&&(!s.pending.length||s.error))await releaseWatch(s);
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
  const reader=(await load()).watch?.job?.tab;
  const tab=tabs.find(t=>t.id!==reader&&!t.incognito&&!t.discarded&&t.status==="complete");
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
    if(sender.id!==chrome.runtime.id||!Number.isInteger(sender.tab?.id)||sender.tab.incognito||sender.frameId!==0||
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
