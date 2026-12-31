'use client'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,ChevronDown,Download,Layers3,Puzzle} from 'lucide-react'
import {mergeMaker,readMaker,makerTargets,makerLink} from './maker.js'
import {filamentPlan} from './filamentPlan.js'
import {money} from './data'
import './maker.css'

function summary({added,updated}){
  return added||updated?'MakerWorld · '+added+' ajout'+(added===1?'':'s')+' · '+updated+' mise'+(updated===1?'':'s')+' à jour':'Tous ces modèles sont déjà à jour.'
}
export function MakerBridge({db,save,notify,saving,dialog,modal,detected,setWatch}){
  const current=useRef()
  const [progress,setProgress]=useState(null)
  const [dismissed,dismiss]=useState(false)
  current.current={db,save,notify}
  const blocked=!!modal
  useEffect(()=>{
    const send=data=>window.postMessage(data,location.origin)
    async function receive(event){
      if(event.source!==window||event.origin!==location.origin)return
      const msg=event.data
      if(msg?.type==='strate.mw.watch.v1'){
        const v=msg.watch
        if(!v||!['idle','reading','sending','error'].includes(v.phase)||
           ![v.at,v.next,v.count,v.pending].every(n=>Number.isSafeInteger(n)&&n>=0)||
           v.at>8640000000000000||v.next>8640000000000000)return
        const data={auto:v.auto===true,linked:v.linked===true,phase:v.phase,at:v.at,next:v.next,
          checked:Number.isSafeInteger(v.checked)&&v.checked>0&&v.checked<=8640000000000000?v.checked:v.at,
          count:v.count,pending:v.pending,message:typeof v.message==='string'?v.message.slice(0,180):''}
        setWatch(prev=>JSON.stringify(prev)===JSON.stringify(data)?prev:data)
        return
      }
      if(msg?.type==='strate.mw.progress.v1'){
        const r=msg.run
        if(!r||!['collect','waiting','reading','done','paused','stopped'].includes(r.phase)||
           ![r.count,r.done,r.missing].every(n=>Number.isSafeInteger(n)&&n>=0)||r.done>r.count||r.missing>r.done)return
        if(r.phase==='collect'||r.phase==='reading')dismiss(false)
        const next={phase:r.phase,done:r.done,count:r.count,missing:r.missing,partial:!!r.notice}
        setProgress(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next)
        return
      }
      if(msg?.type==='strate.mw.installed.v1'&&/^\d{1,3}(\.\d{1,3}){1,3}$/.test(msg.version))return detected(msg.version)
      if(msg?.type!=='strate.mw.push.v1'||typeof msg.id!=='string'||!/^[\w-]{1,80}$/.test(msg.id))return
      const ack=(ok,result={},reason='',targets=[])=>send({type:'strate.mw.ack.v1',id:msg.id,ok,added:result.added||0,updated:result.updated||0,reason,targets})
      if(dialog.current||saving.current)return ack(false,{},'Nouvelle tentative après la saisie.')
      const snapshot=current.current
      try{
        const result=mergeMaker(snapshot.db,msg.items)
        if(result.db!==snapshot.db){
          if(!await snapshot.save(result.db))return ack(false,{},'Enregistrement à réessayer.')
          snapshot.notify(summary(result))
        }
        const ids=msg.items.filter(item=>item.batch===true).map(item=>makerLink(item.url)?.id)
        ack(true,result,'',makerTargets(result.db,ids))
      }catch{ack(false,{},'Envoi invalide.')}
    }
    window.addEventListener('message',receive)
    if(!blocked)send({type:'strate.mw.ready.v1'})
    return ()=>window.removeEventListener('message',receive)
  },[blocked])
  if(!progress||dismissed)return null
  const {count,done,missing,phase,partial}=progress
  const label={
    collect:'Collecte de la liste · '+count+' modèles trouvés',
    waiting:'En attente d’enregistrement des fiches · termine les saisies ouvertes',
    reading:'Lecture des profils · '+done+' sur '+count,
    paused:'Import en pause · reprends depuis l’extension',
    stopped:'Import arrêté · les fiches enregistrées sont conservées',
    done:'Profils lus avec poids et durée · '+(done-missing)+' sur '+count
  }[phase]
  return <div className="mw-progress">
    <span role="status">MakerWorld · {label}{partial&&phase!=='stopped'?' · liste potentiellement incomplète':''}
      {missing>0?' · '+missing+' à vérifier dans l’extension':''}</span>
    {phase==='reading'?<progress aria-label="Lecture des profils" max={count||1} value={done}/>:
      phase!=='collect'&&<button className="btn small" onClick={()=>dismiss(true)}>Masquer</button>}
  </div>
}
function parse(raw){
  if(!raw.trim())return []
  const list=raw.trim().startsWith('[')?JSON.parse(raw):raw.trim().split(/\r?\n/).filter(s=>s.trim()).map(line=>{
    const [url,...title]=line.trim().split(/\s+/)
    return {url,title:title.join(' ')}
  })
  if(!Array.isArray(list)||list.length>60)throw Error('Envoie jusqu’à 60 modèles à la fois.')
  return list.map(readMaker)
}
const watchTime=at=>new Date(at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})
function watchLabel(w){
  if(!w?.auto)return ''
  if(!w.linked)return 'Connexion à MakerWorld requise'
  if(w.phase==='reading')return 'Lecture en cours…'
  if(w.phase==='sending')return 'Envoi en cours…'
  if(w.phase==='error')return 'Vérification à reprendre'
  if(w.pending)return w.pending+' en attente'
  return w.at?'Vérifiée à '+watchTime(w.checked||w.at):'Suivi automatique actif'
}
export function MakerPanel({db,save,notify,installed,focusMaker,filtered,watch}){
  const [open,toggle]=useState(false),[raw,write]=useState(''),[busy,wait]=useState(false)
  const count=db.models.filter(m=>m.makerworld&&m.status!=='archived').length
  let rows=[],error=''
  try{rows=parse(raw)}catch(e){error=e instanceof SyntaxError?'Vérifie le format de la liste JSON.':e.message}
  const n=new Set(rows.map(r=>r.id)).size
  async function submit(e){
    e.preventDefault()
    if(!n||busy)return
    wait(true)
    try{
      const result=mergeMaker(db,rows)
      if(result.db===db||await save(result.db)){
        notify(summary(result));write('');toggle(false);focusMaker(true)
      }
    }finally{wait(false)}
  }
  return <section className="mw-box">
    <div className="mw-top">
      <button className="mw-title" aria-expanded={open} onClick={()=>toggle(!open)}><Layers3 size={18}/>MakerWorld <ChevronDown size={15}/></button>
      {count>0&&<button className="mw-filter" aria-pressed={filtered} onClick={()=>focusMaker(!filtered)}>{filtered?<><Check size={14}/>Tout afficher</>:count+' modèle'+(count===1?'':'s')}</button>}
      <button className="mw-state" onClick={()=>toggle(!open)}><Puzzle size={15}/>{watchLabel(watch)&&<span>{watchLabel(watch)} ·</span>}{installed?'Extension active · v'+installed:'Ajouter l’extension'}</button>
    </div>
    {open&&<div className="mw-body">
      <div>
        <h3>Synchronisation automatique</h3>
        {watch?.auto&&watch.linked?<p role="status">
          {watch.at>0&&<>Dernière lecture complète le {new Date(watch.at).toLocaleDateString('fr-FR')} à {watchTime(watch.at)} · {watch.count} modèle{watch.count===1?'':'s'} sur MakerWorld. </>}
          {watch.checked>watch.at&&<>Dernier contrôle des nouveautés à {watchTime(watch.checked)}. </>}
          {watch.message&&<>{watch.message} </>}{watch.next>Date.now()&&<>Prochaine vérification vers {watchTime(watch.next)}.</>}
        </p>:<p>Active le suivi dans l’extension 1.5.3 ou plus récente, puis ouvre MakerWorld une fois avec ton compte.</p>}
        <p>Garde Brave ou Chrome ouvert et les deux sessions connectées. L’extension vérifie les nouveautés toutes les 30 minutes environ, même si les deux onglets sont fermés. Tes fiches existantes restent dans STI3D.</p>
        <h3>Poids et durées</h3>
        <p>Pour compléter les estimations, ouvre ta collection MakerWorld et clique sur « Importer la collection avec les poids » dans l’extension. Laisse la liste ouverte pendant le défilement.</p>
        <p>STI3D utilise ton profil enregistré ou celui sélectionné par défaut sur MakerWorld. Il recalcule les coûts à partir des grammes, de la durée, du stock et des tarifs de l’atelier.</p>
        {installed==='1.0.0'&&<p>Pour lire la collection entière, installe la version 1.1.0 puis recharge les onglets.</p>}
        <a className="btn small" href="/extensions/strate-makerworld-manuel.zip" download><Download size={15}/>Télécharger l’extension</a>
        <details><summary>Installation et confidentialité</summary>
          <p>Extrais le ZIP. Dans brave://extensions ou chrome://extensions, active le mode développeur puis charge le dossier non empaqueté. Recharge les deux sites. La synchronisation automatique est facultative et désactivée au départ.</p>
          <p>L’import envoie à ton espace privé les fiches sélectionnées et les estimations visibles. Le suivi automatique lit les favoris dans ta session MakerWorld et les compare aux cartes de ton compte. Si cette lecture échoue, une fenêtre temporaire peut apparaître en arrière-plan. Les aperçus distants se chargent chez MakerWorld. Les fichiers restent à importer séparément.</p>
        </details>
      </div>
      <form onSubmit={submit}>
        <label className="field">Importer des liens MakerWorld<textarea rows={3} value={raw} onChange={e=>write(e.target.value)} placeholder="Un lien par ligne, suivi du titre facultatif" maxLength={300000}/></label>
        <p>{error||(!n?'Jusqu’à 60 liens ou une liste JSON. Pour récupérer les poids automatiquement, importe depuis l’extension sur MakerWorld.':n+' modèle'+(n===1?'':'s')+' à vérifier dans la collection.')}</p>
        <button className="btn primary small" disabled={busy||!n}>{busy?'Enregistrement…':'Importer dans ma collection'}</button>
      </form>
    </div>}
  </section>
}

export function MakerResult({db,spec,onClick}){
  const plans=spec.grams?filamentPlan(db,spec):null
  const best=plans&&['original','black','white'].find(mode=>plans[mode].status==='ok')
  const cost=plans?.[best||'original']
  const label=spec.x2d===false?'Profil à adapter à la X2D':best?{original:'Filaments en stock',black:'Noir disponible',white:'Blanc disponible'}[best]:
    !plans?'Filaments, coût et Etsy':Object.values(plans).every(p=>p.status==='missing')?'Stock insuffisant':'À vérifier'
  return <button className="mw-result" onClick={onClick}>
    {best&&spec.x2d!==false&&<Check size={14}/>}{label}
    {cost?.total!=null?' · ≈ '+money(cost.total):cost?.filament!=null?' · matière ≈ '+money(cost.filament):''}
    <ArrowUpRight size={14}/>
  </button>
}
