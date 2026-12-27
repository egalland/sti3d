'use client'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Clock3,Layers3,Printer,RefreshCw,Thermometer,Radio,Monitor,TriangleAlert} from 'lucide-react'
import {machine,phases,normalizeSlot} from './live-x2d.js'
import {duration} from './atelier.js'
import './direct.css'

const when=iso=>new Date(iso).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const temperature=n=>n==null?'—':n.toLocaleString('fr-FR',{maximumFractionDigits:1})+' °C'
const messages={
  unpaired:'Sur la X2D, ouvre ⚙ → Paramètres → LAN uniquement. Lis le code à 8 caractères sous l’adresse IP, sans changer l’interrupteur. Sur le PC, ouvre Démarrer → Strate 3D → Associer la X2D, complète le champ Code d’accès LAN puis clique sur Enregistrer.',
  connecting:'Le collecteur Windows établit la connexion à la X2D.',
  offline:'Vérifie que la X2D est allumée et sur le même réseau que le PC. Le collecteur réessaie automatiquement.',
  away:'Le PC ne répond plus au site. Le suivi reprendra lorsque le PC sera éveillé, connecté à Internet et la session Windows ouverte.',
  auth_error:'La X2D a refusé la connexion. Vérifie le code sur son écran et corrige-le dans Associer la X2D sur le PC.',
  tls_error:'Vérifie le numéro de série, la date du PC et le certificat fourni par Bambu Studio.',
  missing_cert:'Le certificat Bambu Studio manque sur le PC. Vérifie son installation.',
  storage_error:'Vérifie les informations dans le formulaire Associer la X2D de ta session Windows.',
  stopped:'Le relais du PC est disponible. Relance le collecteur depuis Démarrer → Strate 3D → Démarrer le suivi.',
  waiting:'Le collecteur attend un relevé récent de l’imprimante. Les anciennes mesures sont masquées.',
  paired:'Le relais attend les informations de la X2D.',error:'Le site n’a pas pu actualiser les données. Nouvelle tentative automatique.',
  unknown:'Vérifie que le collecteur et le relais fonctionnent tous les deux sur le PC.'
}
export function useDirect(page){
 const [packet,set]=useState(null),[error,fail]=useState(false),[busy,lock]=useState(false)
 const seq=useRef(0),running=useRef(false)
 async function refresh(){
  if(running.current||document.hidden)return
  const id=++seq.current
  running.current=true;lock(true)
  try{
    const r=await fetch('/api/atelier/direct',{cache:'no-store',signal:AbortSignal.timeout(7000)})
    if(!r.ok)throw Error()
    const info=await r.json()
    if(!Number.isFinite(info.now))throw Error()
    if(seq.current===id){set({...info,received:Date.now()});fail(false)}
  }catch{if(seq.current===id)fail(true)}
  finally{if(seq.current===id){running.current=false;lock(false)}}
 }
 useEffect(()=>{
  refresh()
  const timer=setInterval(refresh,page==='printer'?7500:['file','stock'].includes(page)?12000:30000)
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('online',refresh)
  return ()=>{clearInterval(timer);seq.current++;running.current=false;document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh)}
 },[page])
 const now=packet?packet.now+Math.max(0,Date.now()-packet.received):Date.now()
 const snapshot=machine(packet?.pc,now,error)
 return {...snapshot,pc:packet?.pc,loading:!error&&!packet,busy,refresh}
}

export default function Direct({feed}){
 const {current:d,loading,mode,label,last,busy,refresh,pc}=feed
 const total=d?.layers||0
 const active=['RUNNING','PREPARE','INIT','SLICING','PAUSE'].includes(d?.phase)
 return <section className="dx-panel" aria-label="Suivi de la X2D">
   <div className="dx-top">
    <div className="dx-product"><div className="dx-icon"><Printer size={24}/></div><div><h2>Bambu Lab X2D</h2><small>Combo · Lecture seule</small></div></div>
    <div className="dx-topline">
     <span role="status" className={'dx-label '+(d?'dx-on':'')}><i/>{loading?'Vérification…':label}</span>
     <button title="Actualiser le suivi" aria-label="Actualiser le suivi" className="icon" disabled={busy} onClick={refresh}><RefreshCw className={busy?'spin':''}/></button>
    </div>
   </div>
   {d?<div className="dx-body">
    <div className="dx-print">
     <div className="dx-title"><h3>{d.name||phases[d.phase]}</h3>{d.name&&<b>{phases[d.phase]}</b>}</div>
     {active&&<>
       <div className="dx-progress"><strong>{d.percent==null?'—':d.percent+' %'}</strong>
         {d.remainingMin!=null&&<span><Clock3 size={16}/> {d.remainingMin===0?'Moins d’une minute':duration(d.remainingMin*60)+' restantes'}</span>}</div>
       {d.percent!=null&&<progress value={d.percent} max="100" aria-label="Avancement de l’impression"/>}
       <div className="dx-topline">{d.plate&&<small>Plateau {d.plate}</small>}{d.layer!=null&&<small><Layers3 size={15}/> Couche {d.layer}{total?' / '+total:''}</small>}</div>
     </>}
     {d.error&&<p className="dx-alert"><TriangleAlert size={16}/> Erreur {d.error} · Vérifie l’écran de la X2D.</p>}
    </div>
    <div className="dx-temps">{[['Buse',d.nozzle],['Plateau',d.bed],['Chambre',d.chamber]].map(([k,v])=><div key={k}><small><Thermometer size={14}/> {k}</small><b>{temperature(v)}</b></div>)}</div>
    <div className="dx-trays">
     <div className="dx-top"><h3>Filaments signalés {d.trays.length>0&&d.partial&&<small>· Relevé partiel</small>}</h3><a href="#stock">Voir le stock <ArrowUpRight size={14}/></a></div>
     {d.trays.length>0?<div className="dx-slots">{d.trays.map((t,i)=><div key={t.slot+i} title={when(t.at)}><i style={{background:t.color||'var(--line)'}}/><b>{normalizeSlot(t.slot)==='Ext'?'Externe':normalizeSlot(t.slot)}</b> {t.material||'Inconnu'} {t.remainingPct!=null&&<small>≈ {t.remainingPct} %</small>}</div>)}</div>:<p>La X2D n’a pas transmis d’emplacement récent.</p>}
    </div>
   </div>:!loading&&<div className="dx-info"><Radio size={20}/><p>{messages[mode]||messages.unknown}</p></div>}
   {!loading&&<div className="dx-bottom">
    <span><Monitor size={15}/> {mode==='error'?'Contact à vérifier':pc?'PC · '+when(pc.seen):'PC sans contact'}</span>
    <span><Radio size={15}/> {d?'Relevé · '+when(d.at):last?'Dernier relevé · '+when(last):'Aucun relevé récent'}</span>
   </div>}
 </section>
}
