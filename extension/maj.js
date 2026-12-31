"use strict";
// L'extension ne transmet à Windows ni profil, ni URL, ni chemin, ni données d'atelier.
globalThis.StrateUpgrades=({popupUrl,load,serialize,active,siteTabs,message,historyBusy})=>{
  const installed=chrome.runtime.getManifest().version;
  const host="fr.strate3d.maj_"+chrome.runtime.id;
  const privilege={permissions:["nativeMessaging"]};
  const receipt="strateUpgradeV1";
  const valid=s=>typeof s==="string"&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(s);
  function newer(a,b){
    const target=a.split(".").map(Number),current=b.split(".").map(Number);
    for(let i=0;i<3;i++)if(target[i]!==current[i])return target[i]>current[i];
    return false;
  }
  let applying=false,flag="",checking=null,checkedAt=0,last=null;
  async function native(action){
    if(!await chrome.permissions.contains(privilege))return {ok:true,grant:true,installed};
    let answer;
    try{answer=await chrome.runtime.sendNativeMessage(host,{action})}
    catch{return {ok:false,error:"Assistant Windows introuvable. Relance Activer.cmd pour ce dossier."}}
    if(answer?.ok!==true||!valid(answer.version)||!valid(answer.latest))
      return {ok:false,error:typeof answer?.error==="string"?answer.error.slice(0,200):"Réponse de l’assistant invalide."};
    return {ok:true,installed,disk:answer.version,latest:answer.latest,online:answer.online===true,
      available:newer(answer.latest,installed)||newer(answer.version,installed)};
  }
  async function badge(info){
    if(!info?.ok||info.grant)return;
    const before=flag;
    flag=info.available?"!":"";
    const state=await load();
    if(!active(state.run)&&!state.pending.length&&(flag||before)) {
      await chrome.action.setBadgeBackgroundColor({color:"#be370a"}).catch(()=>{});
      await chrome.action.setBadgeText({text:flag}).catch(()=>{});
    }
  }
  async function probe(){
    if(applying)return {ok:false,error:"Mise à jour en cours…"};
    if(checking)return checking;
    if(last&&Date.now()-checkedAt<60000)return last;
    checking=native("check").then(async info=>{
      if(!applying&&info.ok&&!info.grant){last=info;checkedAt=Date.now();await badge(info)}
      return info;
    }).finally(()=>{checking=null});
    return checking;
  }
  async function apply(){
    if(applying)return {ok:false,error:"Mise à jour déjà en cours."};
    applying=true;
    let reloading=false;
    try{
      if(checking)await checking.catch(()=>{});
      const s=await load();
      if(historyBusy()||s.watch?.job||s.lease?.expires>Date.now()||active(s.run)&&s.run.phase!=="paused")
        return {ok:false,error:"Un transfert est en cours. Termine-le ou mets la collection en pause puis réessaie."};
      const result=await native("apply");
      last=null;
      if(!result.ok||result.grant)return result;
      await badge(result).catch(()=>{});
      if(!newer(result.disk,installed))return result;
      // Relancer uniquement un journal sans saisie. Ne jamais fermer un onglet tiers.
      const clean=[];
      try{
        for(const t of await siteTabs()){
          const safe=await message(t.id,{op:"safe-refresh"});
          if(safe&&safe===t.url)clean.push({id:t.id,url:safe});
        }
        await chrome.storage.local.set({[receipt]:{version:result.disk,at:Date.now(),clean}});
      }catch{/* La mise à jour est déjà sur le disque. */}
      reloading=true;
      setTimeout(()=>chrome.runtime.reload(),450);
      return {...result,reload:true};
    }finally{if(!reloading)applying=false}
  }
  async function afterReload(){
    const r=(await chrome.storage.local.get(receipt))[receipt];
    if(!r)return;
    await chrome.storage.local.remove(receipt);
    if(r.version!==installed||!(Date.now()-r.at<60000)||!Array.isArray(r.clean))return;
    for(const t of await siteTabs()){
      if(r.clean.some(item=>item.id===t.id&&item.url===t.url)&&!t.pendingUrl&&t.status==="complete")
        await chrome.tabs.reload(t.id).catch(()=>{});
    }
  }
  chrome.runtime.onInstalled?.addListener(()=>void afterReload().catch(()=>{}));
  chrome.runtime.onStartup?.addListener(()=>void probe().catch(()=>{}));
  return {
    handle(msg,sender,respond){
      if(sender.id!==chrome.runtime.id||sender.url!==popupUrl||sender.tab||Object.keys(msg).length!==1)return false;
      if(msg.op!=="strate:check"&&msg.op!=="strate:apply")return false;
      const task=msg.op==="strate:check"?probe():serialize(apply);
      task.then(respond,()=>respond({ok:false,error:"Vérification indisponible. Réessaie dans un instant."}));
      return true;
    },
    applying:()=>applying,
    badge:()=>flag
  };
};
