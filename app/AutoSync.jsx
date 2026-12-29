'use client'
import React,{useEffect,useRef,useState} from "react";
import {Radio, RefreshCw} from "lucide-react";
import {loadDb,persist} from "./data";
import {syncQueue,resolveReview} from "./auto.js";
import {parseSnapshot} from "./bridge.js";
import {labels} from "./journal.js";
import BambuSync from "./BambuSync.jsx";
import {announceRevision,manualKey,sessionKey} from "./bambuSchedule.js";

const key="strate-x2d-sync";
const states={
  unpaired:"En attente d’association dans le menu Démarrer de Windows", connecting:"Connexion à la X2D",
  waiting:"Aucun état de la X2D reçu sur cette connexion", listening:"États reçus de la X2D",
  offline:"X2D hors connexion · nouvelle tentative automatique", auth_error:"Accès refusé · vérifie l’association Windows",
  tls_error:"Certificat non validé · vérifie la série, la date et le certificat",
  storage_error:"Stockage local à vérifier", missing_cert:"Certificat constructeur introuvable"
};
const time=t=>t?new Date(t).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—";
async function request(path,data){
  const res=await fetch("http://127.0.0.1:49273"+path,{
    method:data?"POST":"GET", credentials:"omit", cache:"no-store", referrerPolicy:"no-referrer", redirect:"error",
    headers:{"X-Strate-Local":"1",...(data?{"Content-Type":"application/json"}:{})},
    signal:AbortSignal.timeout(6000), body:data?JSON.stringify(data):undefined
  });
  if(!res.ok) throw Error("Agent indisponible.");
  return data ? null : res.json();
}

export default function AutoSync({db,save,page,cur,saving,dialog,replace,notify,setInventory,installed}) {
  const visible=page==="journal"||page==="printer";
  const active=useRef(false),running=useRef(false),resume=useRef(true);
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[result,setResult]=useState(null),[error,setError]=useState("");
  async function poll(connect=false){
    if(running.current || (!connect && !active.current)) return;
    running.current=true;
    if(connect)setBusy(true);
    let received=false;
    try{
      const data=await syncQueue({
        local:async(path,body)=>{
          const answer=await request(path,body);
          if(answer?.schema==="strate.queue.v1"){
            received=true;
            if(connect){localStorage.setItem(key,"on");resume.current=true;active.current=true;setEnabled(true)}
          }
          return answer;
        },
        load:()=>loadDb(),
        allowed:()=>active.current&&!saving.current&&!dialog.current&&!document.activeElement?.closest("form"),
        write:persist,
        onSaved:latest=>{
          announceRevision(latest.rev);
          if(!saving.current&&!dialog.current&&latest.rev>cur.current.rev)replace(latest);
        }
      });
      if (!active.current) return;
      const stock=data.state==="listening" && data.inventory;
      if(stock && Date.now()-Date.parse(stock.at)<300000){
        const {at,trays}=parseSnapshot({schema:"strate.live.v1",jobs:[],at:stock.at,trays:stock.trays});
        setInventory({at,trays:trays.map(t=>({...t,at})),partial:stock.partial!==false});
      }else setInventory(null);
      setResult(data);setError("");
    }catch{
      setInventory(null);
      setError(received?"Envoi en attente · la file reste sur le PC. Vérifie la session privée.":"Agent inaccessible · vérifie le démarrage Windows et l’autorisation d’accès local du navigateur.");
    }finally{running.current=false;setBusy(false)}
  }
  useEffect(()=>{
    function restore(event){
      if(event?.type==="storage"&&event.key!==key&&event.key!==null)return;
      if(event?.type==="visibilitychange"&&document.hidden)return;
      resume.current=true;
      active.current=localStorage.getItem(key)==="on";
      setEnabled(active.current);
      if(active.current)poll();
      else {setInventory(null);setResult(null);setError("")}
    }
    restore();
    const timer=setInterval(()=>poll(),20000);
    const events=["online","focus","pageshow","storage"];
    for(const e of events)window.addEventListener(e,restore);
    document.addEventListener("visibilitychange",restore);
    return ()=>{
      clearInterval(timer);active.current=false;
      for(const e of events)window.removeEventListener(e,restore);
      document.removeEventListener("visibilitychange",restore);
    };
  },[]);
  useEffect(()=>{
    if(visible){resume.current=true;poll()}
  },[page]);
  async function unlink(){
    if(result?.history){
      try{await request("/v1/history",{enabled:false})}
      catch{notify("PC inaccessible. L’ouverture du journal pourra encore se produire au démarrage.")}
    }
    localStorage.removeItem(key);localStorage.removeItem(sessionKey);localStorage.removeItem(manualKey);
    active.current=false;setInventory(null);setEnabled(false);setError("");setResult(null);
  }
  const stale=result?.state==="listening" && Date.now()-Date.parse(result.lastReport)>90000;
  return <>
    <BambuSync {...{visible,enabled,installed,result,error,db,cur,save,replace,saving,dialog,active,request,poll,resume}}/>
    {visible&&<section className="x2d-sync" aria-label="Synchronisation automatique de la X2D">
      <Radio size={20} aria-hidden="true"/>
      <div>
        <b>Journal automatique · X2D</b>
        <small role="status">{error || (enabled ? stale?"Aucun état récent":states[result?.state]||"Recherche de l’agent Windows…" : "Sur le PC de l’atelier, relie Brave pour transmettre les relevés locaux. Sur les autres appareils, utilise « Synchroniser Bambu ».")}</small>
        {enabled && result && !error && <small>Relevé {time(result.lastReport)} · Envoi {time(result.lastSync)} · {result.pending} en attente</small>}
        <details><summary>Fonctionnement et confidentialité</summary>
          <p>Dans le menu Démarrer, ouvre Strate 3D puis Associer la X2D. Relie ce PC et autorise l’accès local du navigateur. Les trois informations d’association restent sur Windows.</p>
          <p>Garde le PC éveillé et le navigateur connecté. L’agent conserve les tâches hors ligne et peut rouvrir ta session privée pour les transmettre. Il ne pilote pas la X2D.</p>
          <p>Dans l’agent Windows, choisis le dossier des fichiers tranchés. Vérifie les emplacements dans Filaments à chaque changement de bobine. Après une impression réussie suivie en entier, les grammes estimés sont déduits une fois si le fichier et toutes les bobines correspondent. En cas de doute, utilise le filtre « Stock à vérifier » du journal.</p>
          <p>Les durées observées incluent les pauses. Les intervalles incomplets restent hors calcul. Le poids est estimé uniquement avec un tranchage identifié dans le dossier choisi. <a href="/bridge/agent.zip" download>Télécharger l’agent Windows</a></p>
        </details>
      </div>
      {enabled ? <><button className="icon" aria-label="Synchroniser maintenant" onClick={()=>poll(true)} disabled={busy}><RefreshCw size={17}/></button>
        <button className="btn" onClick={unlink}>Délier le navigateur</button></> :
        <button className="btn" disabled={busy} onClick={()=>poll(true)}>{busy?"Connexion…":"Relier ce PC"}</button>}
    </section>}
    {visible&&(db.x2dReview||[]).map(r=>{
      async function choose(target){try{await save(resolveReview(db,r.jobId,target))}catch(e){notify(e.message)}}
      return <section className="x2d-sync" key={r.jobId}>
        <div><b>Impression déjà en cours lors de l’association</b><small>{r.title} · {time(r.firstSeen)} · {labels[r.status]} · relevé partiel hors bilan</small>
          <small>Un autre travail figurait déjà dans le journal à cette heure. Vérifie la correspondance avant de les regrouper.</small></div>
        {db.journal.filter(a=>r.possible.includes(a.id)&&a.status==="printing"&&!a.edited&&!a.jobId).map(a=>
          <button key={a.id} className="btn" onClick={()=>choose(a.id)}>Rattacher à {a.title}</button>)}
        <button className="btn" onClick={()=>choose(null)}>Travail distinct</button>
      </section>
    })}
  </>;
}
