'use client'
import React,{useEffect,useRef,useState} from "react";
import {History,RefreshCw,LoaderCircle} from "lucide-react";
import {loadDb,persist} from "./data";
import {recoverHistory} from "./bambuHistory.js";

const errors={
  busy:"Une synchronisation est déjà en cours. Nouvelle tentative automatique.",
  extension:"Recharge l’extension Strate 3D pour MakerWorld 1.2 ou supérieure dans Brave, puis cette page.",
  login:"Ouvre ta session MakerWorld dans Brave, puis relance la synchronisation.",
  offline:"MakerWorld est inaccessible. La reprise reste en attente.",
  limit:"MakerWorld limite les lectures. Nouvelle tentative dans 30 minutes.",
  printer:"Aucune tâche de la X2D associée sur ce compte. Vérifie le compte MakerWorld.",
  format:"Les données de Bambu sont incomplètes ou illisibles. Journal conservé.",
  pagination:"Historique incomplet. La date de reprise est conservée.",
  save:"Enregistrement à reprendre. Le dernier relevé confirmé est conservé.",
  local:"L’agent de l’atelier ne répond pas. Vérifie son démarrage et l’association de la X2D."
};
const stamp=t=>new Date(t).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
const plural=(n,word)=>n+" "+word+(n>1?"s":"");
const capable=v=>{const [major,minor]=String(v).split(".").map(Number);return major>=2||major===1&&minor>=2};
const key="strate-bambu-session-v1";
function readHistory(info,since){
  const requestId=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const close=()=>{clearTimeout(timer);window.removeEventListener("message",answer)};
    function answer(event){
      if(event.source!==window||event.origin!==location.origin||event.data?.type!=="strate.bambu.result.v1"||
        event.data.requestId!==requestId)return;
      close();resolve(event.data.result);
    }
    const timer=setTimeout(()=>{close();reject(Error("offline"))},60000);
    window.addEventListener("message",answer);
    window.postMessage({type:"strate.bambu.read.v1",requestId,nonce:info.nonce,proof:info.proof,since},location.origin);
  });
}
function session(){
  try{return JSON.parse(localStorage.getItem(key))||{}}catch{return {}}
}
export default function BambuSync({visible,enabled,installed,result,error,db,cur,save,replace,saving,dialog,active,request,poll}){
  const [busy,setBusy]=useState(false),[problem,setProblem]=useState(""),[running,setRunning]=useState(false);
  const marker=useRef(""),lastCheck=useRef(0),working=useRef(false),retry=useRef(0);
  const info=!error&&result?.history;
  const available=capable(installed);
  const recentFinish=useRef(0);
  const reported=useRef("");
  async function report(code){
    if(!allowed()||cur.current.db.bambuIssue?.code===code||reported.current===code)return;
    reported.current=code;
    try{await save({...cur.current.db,bambuIssue:{code,at:new Date().toISOString()}})}
    finally{reported.current=""}
  }
  const allowed=()=>active.current&&!saving.current&&!dialog.current&&!document.activeElement?.closest("form");
  const pending=db.bambuRequest, sync=db.bambuSync;
  const live=useRef({});
  live.current={info,available,enabled};
  async function check(force=false){
    if(working.current||!allowed()||!info||!available)return;
    const run=async lock=>{
      if(!lock||!allowed())return;
      const s=session(),now=Date.now();
      const last=s.at||0;
      const wake=lastCheck.current&&now-lastCheck.current>180000;
      lastCheck.current=now;
      const requested=cur.current.db.bambuRequest;
      if(result.jobs?.some(j=>j.state==="FINISH"))recentFinish.current=now;
      const due=force||requested||s.retry||s.boot!==info.nonce||wake||
        now-last>=30*60000||(recentFinish.current>last&&now-recentFinish.current>=60000);
      if(!due||(!force&&now<Math.max(retry.current,s.retry||0)&&(!requested||requested===s.request)))return;
      if(!force&&requested&&s.request===requested&&s.at>=Date.parse(requested)&&!s.retry)return;
      if(result.pending>0){
        setProblem("Envoi des relevés locaux avant la lecture de Bambu…");
        if(force&&!requested)await save({...cur.current.db,bambuRequest:new Date().toISOString()});
        return;
      }
      setBusy(true);setProblem("");
      try{
        const latest=await recoverHistory({initial:cur.current.db,load:loadDb,write:persist,deep:force,
          allowed:()=>allowed()&&live.current.info?.proof===info.proof&&live.current.available,
          read:since=>readHistory(info,since)});
        retry.current=0;
        localStorage.setItem(key,JSON.stringify({boot:info.nonce,at:Date.now(),request:requested||null}));
        if(allowed()&&latest.rev>cur.current.rev)replace(latest);
        setProblem("");
      }catch(e){
        const code=Object.hasOwn(errors,e.message)?e.message:"save";
        retry.current=Date.now()+(code==="busy"?25000:code==="limit"?1800000:300000);
        if(active.current)localStorage.setItem(key,JSON.stringify({...s,retry:retry.current,request:requested||null,code}));
        setProblem(errors[code]);
        if(!["busy","save"].includes(code))await report(code);
      }finally{setBusy(false)}
    };
    working.current=true;
    try{
      if(navigator.locks)await navigator.locks.request("strate-history-v1",{ifAvailable:true},lock=>{
        if(!lock&&force)setProblem(errors.busy);
        return run(lock);
      });
      else await run(true);
    }finally{working.current=false}
  }
  useEffect(()=>{
    if(!enabled){marker.current="";setProblem("");setRunning(false);return}
    if(!info){
      if(error&&pending)void report("local");
      return;
    }
    let cancelled=false;
    (async()=>{
      if(marker.current!==info.nonce){
        try{
          await request("/v1/history",{enabled:true});
          if(cancelled)return;
          marker.current=info.nonce;setRunning(true);
        }catch{setProblem(errors.local);return}
      }
      // Les onglets en arrière-plan ne rafraîchissent pas le tableau de bord.
      // Lire la révision du coffre pour voir une demande provenant du téléphone.
      if(document.hidden&&allowed()&&Date.now()-remote.current>60000){
        remote.current=Date.now();
        try{
          const newer=await loadDb("?after="+cur.current.rev);
          if(!cancelled&&newer&&allowed()&&newer.rev>cur.current.rev)replace(newer);
        }catch{/* Le cycle suivant reprendra la lecture. */}
      }
      if(!available){
        if(!cancelled&&cur.current.db.bambuRequest)await report("extension");
        return;
      }
      if(!cancelled)await check();
    })();
    return ()=>{cancelled=true};
  },[enabled,available,result,error,pending]);
  const remote=useRef(0);
  useEffect(()=>{
    const update=e=>{
      if(e.key===key){
        const s=session();
        setProblem(s.retry&&s.code?errors[s.code]||"":"" );
      }
    };
    window.addEventListener("storage",update);
    return ()=>window.removeEventListener("storage",update);
  },[]);
  if(!visible)return null;
  const local=enabled&&available&&info;
  async function manual(){
    if(local){
      if(!allowed()||working.current){setProblem(errors.busy);return}
      return check(true);
    }
    setBusy(true);
    try{await save({...db,bambuRequest:new Date().toISOString()})}
    finally{setBusy(false)}
    if(enabled)poll();
  }
  const remoteIssue=Object.hasOwn(errors,db.bambuIssue?.code)&&errors[db.bambuIssue.code];
  const alert=enabled&&(!available&&result?errors.extension:error?errors.local:
    result&&!info?"Mets à jour l’agent Windows pour récupérer l’historique.":problem);
  return <section className="x2d-sync bambu-sync" aria-label="Historique Bambu Lab">
    <History size={20} aria-hidden="true"/>
    <div><b>Historique Bambu Lab</b>
      <small role="status">{busy?"Lecture de l’historique…":alert||(!enabled&&remoteIssue)||(
        pending?"Synchronisation demandée · en attente de Brave sur le PC de l’atelier":
        enabled&&running&&available?"Rattrapage automatique à l’ouverture de la session Windows":
        "Le PC de l’atelier récupère les impressions manquées via Brave.")}</small>
      {pending&&<small>Demande du {stamp(pending)} · reprise sur le PC relié</small>}
      {sync&&<small>Dernière synchro le {stamp(sync.at)} · {plural(sync.added,"ajout")} · {plural(sync.completed,"mise")} à jour · {sync.known} déjà au journal{sync.review?" · "+sync.review+" à vérifier":""}</small>}
      {sync?.conflicts?.length>0&&<details><summary>Correspondances à vérifier</summary>
        {sync.conflicts.map((c,i)=><p key={i}>{c.date} · {c.time} · {c.name}</p>)}</details>}
      <details><summary>Impressions réalisées PC éteint</summary>
        <p>Le journal complète les tâches disponibles dans ton historique Bambu au retour du PC. Garde Strate et <a href="https://makerworld.com/" rel="noreferrer" target="_blank">MakerWorld</a> connectés dans le même profil Brave. Depuis un autre appareil, le bouton met ta demande en attente sur le site privé.</p>
        <p>Le bouton revérifie les 30 derniers jours. La reprise se fait aussi au démarrage et toutes les 30 minutes quand Brave est relié. Un arrêt ne débite rien. Seules les réussites avec une attribution AMS certaine débitent le stock. Vérifie les changements manuels et le fil externe dans « Stock à vérifier ». Les tirages absents de Bambu peuvent être ajoutés avec « Tâche ».</p>
        <p><a href="/extensions/strate-makerworld-manuel.zip" download>Extension MakerWorld 1.4.0</a> · <a href="/bridge/agent.zip" download>Agent Windows</a></p>
      </details>
      {enabled&&problem===errors.login&&<a href="https://makerworld.com/" rel="noreferrer" target="_blank">Ouvrir MakerWorld</a>}
    </div>
    <button className="btn primary" type="button" onClick={manual} disabled={busy}>
      {busy?<LoaderCircle className="spin" size={17}/>:<RefreshCw size={17}/>}
      {busy?"Synchronisation…":pending&&!local?"Relancer la synchronisation":"Synchroniser Bambu"}
    </button>
  </section>;
}
