'use client'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ArrowLeft,ChartNoAxesColumn,Check,ChevronRight,Clock3,Layers3,LoaderCircle,Monitor,Plus,Printer,RefreshCw,Search,Sparkles} from 'lucide-react'
import {duration,states} from './atelier.js'
import {fromCollection} from './atelier-data.js'
import {Focus,Usage,nf,stamp} from './AtelierActions.jsx'
import AtelierEditor from './AtelierEditor.jsx'
import './atelier.css'

const group=p=>['done','archived'].includes(p.stage)?p.stage:'active'
const blank=()=>({name:'',part:'Plateau 1',stage:'todo',color:'#f05b32'})
const date=d=>new Date(d+'T12:00:00').toLocaleDateString('fr-FR',{month:'short',day:'numeric'})
async function api(payload){
 const res=await fetch('/api/atelier',{cache:'no-store',...(payload?{method:'POST',headers:{'Content-Type':'application/json','X-Strate':'1'},body:JSON.stringify(payload)}:{})})
 const v=await res.json().catch(()=>({error:'Le site est indisponible. Recharge la page.'}))
 if(!res.ok||v.error)throw Error(v.error||'Connexion impossible.')
 return v
}
function Plate({color,done}){
 return <span className="at-plate" style={{'--fil':color}}>
  <svg width="51" height="51" viewBox="0 0 56 56" fill="none" aria-hidden="true">
   <path d="M5 34 28 22 51 34 28 47Z" fill="currentColor" opacity=".12"/>
   <path d="m5 31 23 11 23-11v4L28 47 5 35Z" fill="currentColor" opacity=".5"/>
   <path d="M5 31 28 20 51 31 28 42Z" fill="currentColor" opacity=".28"/>
   <g fill="var(--fil)" stroke="#14141422" strokeLinejoin="round">
    <path d="M11 20 28 12 45 20V30L28 38 11 30Z"/>
    <path d="M11 20 28 28 45 20V30L28 38 11 30Z" fill="#14141430"/>
    <path d="M11 23 28 31 45 23M11 26 28 34 45 26" stroke="#fff6" fill="none"/>
    <path d="M11 20 28 12 45 20 28 28Z"/>
    <path d="M11 20 28 12 45 20 28 28Z" fill="white" opacity=".15"/>
   </g>
  </svg>
  {done&&<Check size={14}/>}
 </span>
}
export default function Atelier({planning,consume,...props}){
 const {notify}=props
 const [data,set]=useState(null),[err,fail]=useState(''),[busy,lock]=useState(false),[tab,show]=useState('active'),[selected,pick]=useState(''),[modal,edit]=useState(null),[filter,search]=useState(''),[highlight,mark]=useState(''),[detail,zoom]=useState(false)
 const sequence=useRef(0),working=useRef(false),panel=useRef()
 async function refresh(){
  const req=++sequence.current
  try{const value=await api();if(req===sequence.current){set(value);fail('')}}
  catch(e){if(req===sequence.current)fail(e.message)}
 }
 useEffect(()=>{
  refresh()
  const check=()=>{if(!document.hidden&&!working.current)refresh()}
  const id=setInterval(check,12000)
  document.addEventListener('visibilitychange',check)
  return ()=>{sequence.current++;clearInterval(id);document.removeEventListener('visibilitychange',check)}
 },[])
 useEffect(()=>{
  if(!planning)return
  try{edit(fromCollection(planning))}catch(e){notify(e.message)}consume()
 },[planning])
 const plans=data?.plans||[], runs=data?.runs||[], pc=data?.pc
 const online=!err&&pc&&data.now-pc.seen<70000&&pc.installed
 const active=plans.filter(p=>group(p)==='active'),list=plans.filter(p=>group(p)===tab&&[p.name,p.part,p.filament,p.slot].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
 const p=list.find(p=>p.id===selected)||list.find(p=>p.stage==='todo')||list[0]
 const outstanding=runs.filter(r=>['waiting','running'].includes(r.state)).length
 const opening=runs.some(r=>r.kind==='studio'&&['waiting','running'].includes(r.state))
 useEffect(()=>{
  if(!opening)return
  const id=setInterval(()=>{if(!document.hidden&&!working.current)refresh()},2000)
  return ()=>clearInterval(id)
 },[opening])
 const est=active.filter(p=>!['verify','printing'].includes(p.stage)&&p.seconds)
 function select(id,run=''){pick(id);mark(run);zoom(true);if(matchMedia('(max-width: 820px)').matches)requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'start'}))}
 function change(k){show(k);pick('');mark('');search('');zoom(false)}
 async function doIt(payload,id,form=false){
  if(working.current)return false
  lock(true);working.current=true;sequence.current++
  try{
   const result=await api(payload)
   await refresh()
   if(form){edit(null);change(group(payload.plan||payload.plans[0]));select(result.ids?.[0]||payload.id)}
   else if(payload.plan&&group(payload.plan)!==tab){zoom(false);pick('');mark('')}
   else{pick(id);mark('')}
   notify(({studio:'Ouverture de Bambu Studio demandée sur le PC',ask:online?(payload.kind==='prepare'?'Préparation envoyée au PC':'Contrôle demandé à Codex'):'Demande enregistrée pour le retour du PC',edit:'Fiche mise à jour',add:'Ajouté à la file',cancel:'Contrôle annulé',front:'Plateau en tête de file'})[payload.op])
   return true
  }catch(e){await refresh();if(form)throw e;notify(e.message);return false}
  finally{lock(false);working.current=false}
 }
 return <div className="at-page">
  <div className="at-row at-head">
    <h1>File d’impression</h1>
    <div className="at-actions"><a className="btn" target="_blank" rel="noopener noreferrer" href="https://makerworld.com/fr">MakerWorld <ArrowUpRight size={16}/></a><button className="btn primary" disabled={!data} onClick={()=>edit([blank()])}><Plus size={19}/>Ajouter</button></div>
  </div>
  <div className="at-connect">
    <span title={pc?'Dernier contact · '+stamp(pc.seen):'Aucun contact'}><i className={online?'ok':''}/><Monitor size={16}/>{!data?'Recherche du PC…':online?(pc.busy?'PC · Codex occupé':'PC connecté'):pc&&data.now-pc.seen<100000&&!pc.installed?'Codex indisponible':'PC hors ligne'}</span>
    <a href="#printer"><Printer size={16}/>X2D · {props.feed.loading?'Suivi':props.feed.short}<ChevronRight size={13}/></a>
    {outstanding>0&&<span><Sparkles size={14}/>{outstanding} demande{outstanding>1?'s':''} en cours</span>}
    {!online&&data&&!err&&<span>Les contrôles attendront la reconnexion du PC.</span>}
    <button className="icon" title="Actualiser" aria-label="Actualiser la file" disabled={busy} onClick={refresh}><RefreshCw size={15}/></button>
  </div>
  {err&&<div className="at-warn" role="alert">{err} <button className="at-link" onClick={refresh}>Réessayer</button></div>}
  {!data&&!err?<div className="at-empty"><LoaderCircle className="spin"/></div>:data&&<>
  <div className="at-tabs">
   {[['active','En file'],['done','Terminés'],['archived','Archives'],['usage','Bilan IA']].map(([k,t])=><button key={k} aria-pressed={tab===k} onClick={()=>change(k)}>{k==='usage'&&<ChartNoAxesColumn size={17}/>}{t}{k!=='usage'&&<span>{plans.filter(p=>group(p)===k).length}</span>}</button>)}
  </div>
  {tab==='usage'?<Usage {...data} runs={runs.filter(r=>r.kind!=='studio')} jump={r=>{const dest=plans.find(p=>p.id===r.item);if(dest){change(group(dest));select(r.item,r.id)}}}/>:<div className={'at-grid '+(detail&&p?'at-detail':'')}>
   <div className="at-panel at-list">
    <div className="at-row at-count"><h3>{tab==='active'?'Plateaux':'Historique'}</h3>
     {tab==='active'&&est.length>0&&<small title="Somme des durées renseignées pour les plateaux à préparer et prêts"><Clock3 size={14}/> Estimation · {duration(est.reduce((n,x)=>n+x.seconds,0))}</small>}
    </div>
    {(plans.length>5||filter)&&<div className="at-search"><Search size={16}/><input aria-label="Rechercher un plateau" type="search" value={filter} onChange={e=>search(e.target.value)} placeholder="Projet, pièce, filament…"/></div>}
    {list.map((row,i)=>{
      const r=runs.find(r=>r.item===row.id&&r.revision===row.changed&&r.state!=='cancelled')
      return <button className="at-card" key={row.id} aria-pressed={row.id===p?.id} onClick={()=>select(row.id)}>
       <span className="at-index">{String(i+1).padStart(2,'0')}</span>
       <Plate color={row.color} done={row.stage==='done'}/>
       <span className="at-desc"><small>{row.name}{row.day&&' · '+date(row.day)}</small><b>{row.part}</b><small>{[row.slot==='Ext'?'Externe':row.slot,row.grams?nf(row.grams)+' g':'',row.seconds?duration(row.seconds):''].filter(Boolean).join(' · ')||'À compléter'}</small></span>
       <span className={'at-tag at-'+row.stage}>{r&&<Sparkles size={13} aria-label="Contrôle Codex"/>}{r&&['waiting','running'].includes(r.state)?(r.state==='waiting'?'En attente':'Analyse'):states[row.stage]}</span><ChevronRight size={15}/>
      </button>
    })}
    {!list.length&&<div className="at-empty"><Layers3/><h3>{filter?'Aucun résultat':'Aucun plateau'}</h3>{filter?<button className="at-link" onClick={()=>search('')}>Effacer la recherche</button>:tab==='active'&&<button className="at-link" onClick={()=>edit([blank()])}>Ajouter un premier plateau</button>}</div>}
   </div>
   {p?<div className="at-right" ref={panel}><button className="at-back btn small" onClick={()=>{zoom(false);window.scrollTo(0,0)}}><ArrowLeft size={14}/>Tous les plateaux</button><Focus key={p.id} {...props} {...{p,runs,pc,online,doIt,busy,highlight,now:data.now}} edit={()=>edit([p])} first={active[0]?.id===p.id}/></div>:<div className="at-panel at-empty at-help"><Sparkles size={32}/><h2>De la pièce au montage</h2><p>Ajoute un modèle depuis ta collection ou un fichier 3MF. Choisis ensuite un plateau pour préparer le filament, affiner la qualité ou demander les étapes de finition à Codex.</p></div>}
  </div>}
  </>}
  {modal&&<AtelierEditor initial={modal} db={props.db} busy={busy} close={()=>edit(null)} submit={payload=>doIt(payload,'',true)}/>}
 </div>
}
