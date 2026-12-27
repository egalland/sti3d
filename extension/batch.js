// Persistent, sequential collection run. Only the worker may change this state.
(() => {
  "use strict";
  const Q=globalThis.StrateQueue;
  const id = s => typeof s === "string" && /^[1-9]\d{0,17}$/.test(s);
  function modelNumber(url) {
    try {
      const u=new URL(url);
      if(!Q.maker(u.href)||u.port||u.username||u.password)return;
      return u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?models\/([1-9]\d{0,17})(?:-[^/]+)?\/?$/i)?.[1];
    }catch{}
  }
  const profile = url => url?.match(/#profileId-([1-9]\d{0,17})$/)?.[1];
  const clean = s => typeof s==="string"?s.replace(/\s+/g," ").trim().slice(0,200):"";
  function start(tabId, now) {
    return {id:crypto.randomUUID(),source:tabId,phase:"collect",since:now,index:0,count:0,expected:0,
      cards:[],failed:[],staged:[],notice:"",message:"",due:0,preferred:{},awaiting:[]};
  }
  function collect(s,msg,now) {
    const run=s.run;
    const entries=new Map();
    for(const input of Array.isArray(msg.items)?msg.items:[]) {
      const row=Q.normalize({url:input?.url,title:input?.title,image:input?.image,batch:true});
      if (row && modelNumber(row.item.url)===row.key) entries.set(row.key, row.item);
    }
    run.count=entries.size;
    run.cards=[...entries.values()];
    run.notice=msg.complete===true?"":clean(msg.reason)||"Liste partielle. Relance la collecte pour les modèles manquants.";
    if(!run.count) {
      run.phase="stopped";
      run.message=run.notice||"Aucune fiche reconnue. Recharge ta collection.";
      return;
    }
    Q.enqueue(s,run.cards);
    run.awaiting=[...entries.keys()];
    run.phase="waiting";
    run.since=now;
    s.blockedUntil=0;
  }
  function confirmed(run,keys,targets,now) {
    if(run.phase!=="waiting")return;
    const allowed=new Set(keys);
    for(const t of Array.isArray(targets)?targets:[]) {
      if(id(t?.id)&&allowed.has(t.id)&&id(t.profileId))run.preferred[t.id]=t.profileId;
    }
    run.awaiting=run.awaiting.filter(k=>!allowed.has(k));
    if(!run.awaiting.length) {
      run.phase="reading";
      run.due=now;
    }
  }
  function current(run) {
    const card=run.cards[run.index];
    if(!card)return;
    const pid=run.preferred[modelNumber(card.url)];
    return pid?{...card,url:card.url.split("#")[0]+"#profileId-"+pid}:card;
  }
  function flush(s) {
    const run=s.run;
    if(!run.staged.length)return false;
    Q.enqueue(s,run.staged);
    run.staged=[];
    return true;
  }
  function pause(s,reason) {
    const run=s.run;
    run.phase="paused";
    run.message=reason;
    delete run.flight;
    flush(s);
  }
  function finishOne(s,result,now) {
    const run=s.run;
    const card=current(run);
    const reason=clean(result?.reason);
    if(result?.blocked) {
      pause(s,reason||"Vérifie l’accès à MakerWorld puis reprends l’import.");
      return;
    }
    const row=Q.normalize({...result?.item,batch:true,title:card.title});
    const pid=profile(card.url);
    const match=row && row.key===modelNumber(card.url) && (!pid || profile(row.item.url)===pid);
    if (match && (row.item.grams || row.item.seconds)) {
      run.staged.push({...card,...row.item});
    }
    if(!match || !row.item.grams || !row.item.seconds) {
      run.failed.push({card,reason:reason || (!match?"Profil non confirmé.":"Poids ou durée indisponible.")});
    }
    delete run.flight;
    run.index++;
    run.due=now+1800;
    if(run.index>=run.cards.length)run.phase="done";
    if(run.staged.length>=6 || run.phase==="done")flush(s);
  }
  function retry(run,now) {
    if(run.phase==="done"&&run.failed.length) {
      run.cards=run.failed.map(e=>e.card);
      run.count=run.cards.length;
      run.expected=run.count;
      run.index=0;
      run.failed=[];
      run.notice="";
    }else if(run.phase!=="paused")return false;
    run.message="";
    delete run.finishedAt;
    run.phase="reading";
    run.due=now;
    return true;
  }
  function summary(run,details=false) {
    if(!run)return null;
    return {phase:run.phase,done:run.index,count:run.count,expected:run.expected,missing:run.failed.length,
      notice:run.notice,message:run.message,
      ...(details?{issues:run.failed.map(f=>({title:f.card.title,reason:f.reason}))}:{})};
  }
  globalThis.StrateBatch=Object.freeze({start,collect,confirmed,current,flush,pause,finishOne,retry,summary,modelNumber});
})();
