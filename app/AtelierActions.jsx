import React,{useState} from 'react'
import {Archive,ArrowUpToLine,ArrowUpRight,BookOpenCheck,Box,Check,CircleAlert,CircleCheck,Clock3,Copy,ExternalLink,FileBox,Layers3,MessagesSquare,PackageOpen,Pencil,Printer,RotateCcw,Send,Sparkles,Timer,TriangleAlert,Wand2,Weight} from 'lucide-react'
import {kinds,statsFor,jobPrompt,duration} from './atelier.js'
import {checkStock,spoolName} from './atelier-data.js'

export const nf=x=>Number(x||0).toLocaleString('fr-FR',{maximumFractionDigits:2})
export const stamp=x=>new Date(x).toLocaleString('fr-FR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
export const activity={waiting:'En attente du PC',running:'Analyse en cours',done:'Réponse reçue',failed:'Contrôle interrompu',cancelled:'Annulé'}
const pending=r=>['waiting','running'].includes(r.state)
const choices=[
 ['check',CircleCheck,'Contrôler'],['quality',Timer,'Qualité et durée'],['assembly',PackageOpen,'Montage'],['finish',Wand2,'Finitions']
]
export function Usage({totals,runs,jump}){
 function download(){
  const quote=t=>'"'+String(t??'').replace(/^\s*[=+@-]/,"'$&").replace(/"/g,'""')+'"'
  const csv=[['date','projet','plateau','controle','etat','entree','sortie','dont_cache','secondes','id'],...runs.map(r=>[new Date(r.stamp).toISOString(),r.project,r.part,kinds[r.kind],activity[r.state],r.usage?.input,r.usage?.output,r.usage?.cached,r.usage?.seconds,r.id])]
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(r=>r.map(quote).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  a.download='Strate-3D-Codex-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 return <div className="at-panel at-report">
   <div className="at-row"><h2>Bilan Codex</h2><button className="btn small" disabled={!runs.length} onClick={download}>Exporter en CSV</button></div>
   <div className="at-metrics">{[[totals.runs,'Analyses mesurées'],[totals.input,'Tokens en entrée'],[totals.output,'Tokens en sortie'],[totals.cached,'Dont entrée en cache']].map(([n,t])=><div key={t}><b>{nf(n)}</b><span>{t}</span></div>)}</div>
   <p>Les totaux couvrent tous les contrôles mesurés depuis cette file. Le cache est déjà compris dans l’entrée. Les discussions ouvertes manuellement dans Codex sont séparées.</p>
   <h3>Historique · {runs.length} dernières demandes</h3>
   {runs.length?runs.map(r=><button key={r.id} className="at-log" onClick={()=>jump(r)}><small>{stamp(r.stamp)}</small><span><b>{r.project}</b><br/>{r.part}</span><span>{kinds[r.kind]}<br/><small>{activity[r.state]}</small></span><b>{r.usage?nf(r.usage.input+r.usage.output)+' tokens':'—'} <ArrowUpRight size={14}/></b></button>):<p>Ton premier contrôle apparaîtra ici.</p>}
 </div>
}
function Handoff({p,notify,warning}){
 const [mode,select]=useState(null)
 const launch=mode==='launch',prompt=jobPrompt(p,launch)
 return <div className="at-handoff">
  <h3>Passer à Bambu Studio</h3>
  <div className="at-actions"><button className="btn small" onClick={()=>select(mode==='prepare'?null:'prepare')}><Box size={16}/>Préparer</button>
    <button className="btn small" disabled={!!warning||['printing','done','archived','verify'].includes(p.stage)} onClick={()=>select(launch?null:'launch')}><Printer size={16}/>Demander le lancement</button></div>
  {mode&&(!launch||(!warning&&!['printing','done','archived','verify'].includes(p.stage)))?<div className="at-review"><b>{launch?'Vérifie le plateau et la bobine avant de confirmer':'Préparation et tranchage uniquement'}</b>
    <p>Sur le PC, ouvre la demande dans Codex puis relis-la avant de l’envoyer. Si le lien ne s’ouvre pas, copie le texte.</p>
    <textarea rows={5} readOnly aria-label="Demande à envoyer dans Codex" value={prompt} onFocus={e=>e.target.select()}/>
    <div className="at-actions"><a className="btn black small" href={'codex://new?prompt='+encodeURIComponent(prompt)}>Ouvrir Codex <ArrowUpRight size={15}/></a>
      <button className="btn small" onClick={async()=>{try{await navigator.clipboard.writeText(prompt);notify('Demande copiée')}catch{notify('Sélectionne le texte pour le copier.')}}}><Copy size={14}/>Copier</button></div>
  </div>:<p>Ces raccourcis préparent une demande à valider sur le PC. Aucune impression automatique.</p>}
 </div>
}
export function Focus({p,db,inventory,runs,online,pc,busy,doIt,edit,first,notify,editJournal,openModel,highlight}){
 const [q,type]=useState('')
 const log=statsFor(p,runs),free=log.some(r=>r.kind==='ask'&&pending(r))
 const {stock,observation,current,warning}=checkStock(p,db,inventory)
 const stage=stage=>doIt({op:'edit',id:p.id,changed:p.changed,plan:{...p,stage}},p.id)
 const waiting=log.some(r=>r.state==='waiting')
 async function send(kind){
   const ok=await doIt({op:'ask',kind,question:q,id:p.id,changed:p.changed,stock,observation,request:crypto.randomUUID()},p.id)
   if(ok)type('')
 }
 const journal=(db.journal||[]).find(r=>r.title===p.name+' · '+p.part)
 const archived=p.stage==='archived',done=p.stage==='done'
 return <article className="at-panel at-focus">
  <div className="at-row">
   <div className="at-label"><span style={{background:p.color}}/>{p.name}</div>
   <div className="at-actions"><button className="btn small" onClick={edit}><Pencil size={14}/>Modifier</button>
    {!first&&!archived&&!done&&<button className="icon" title="Mettre en tête" aria-label="Mettre en tête" disabled={busy} onClick={()=>doIt({op:'front',id:p.id},p.id)}><ArrowUpToLine/></button>}</div>
  </div>
  <h2>{p.part}</h2>
  <div className="at-facts">
   <span><Layers3/>{p.slot==='Ext'?'Externe':p.slot||'Entrée à choisir'}</span>
   <span><Clock3/>{duration(p.seconds)}</span><span><Weight/>{p.grams?nf(p.grams)+' g':'Poids inconnu'}</span>
   {p.url&&<a href={p.url} target="_blank" rel="noopener noreferrer">MakerWorld <ExternalLink size={13}/></a>}
  </div>
  <div className="at-spec"><div><b>{p.filament||'Filament à définir'}</b>{current&&<p>Stock déclaré · {spoolName(current)}{current.remaining!=null?' · '+nf(current.remaining)+' g':''}</p>}</div>
   {p.settings&&<p>{p.settings}</p>}
   {p.file&&<p><FileBox size={14}/> {p.file}</p>}
   {p.note&&<div>{p.note}</div>}
   {p.model&&db.models.some(m=>m.id===p.model)&&<button className="at-link" onClick={()=>openModel(p.model)}>Voir dans la collection ↗</button>}
  </div>
  {warning&&<div className="at-warn"><TriangleAlert size={16}/>{warning}</div>}
  <section className="at-assist">
   <div className="at-row"><h3><Sparkles size={18}/> Contrôle Codex</h3><small>{!online?'Envoi au retour du PC':pc?.busy?'PC occupé':'Sur ton PC'}</small></div>
   <div className="at-choice">{choices.map(([kind,Icon,title])=>{
    const active=log.some(r=>r.kind===kind&&pending(r))
    return <button key={kind} className={'btn '+(kind==='check'?'black':'')} disabled={busy||active} onClick={()=>send(kind)}><Icon size={16}/>{active?'Demandé':title}</button>
   })}</div>
   <form onSubmit={e=>{e.preventDefault();if(!busy&&q.trim()&&!free)send('ask')}} className="at-question"><MessagesSquare size={17}/><input aria-label="Une question pour Codex" placeholder="Quelle face faut-il lisser ?" value={q} maxLength={700} onChange={e=>type(e.target.value)}/><button type="submit" className="icon" aria-label="Envoyer ma question" disabled={busy||free||!q.trim()}><Send/></button></form>
   <p>Chaque demande utilise ton quota Codex. L’analyse se base sur la fiche, le stock déclaré et tes notes. Elle ne pilote pas la X2D.</p>
   {log.map((r,i)=><details key={r.id} className={'at-answer at-'+r.state} open={!!(highlight?highlight===r.id:i===0||pending(r))}>
    <summary>{kinds[r.kind]} <small>{activity[r.state]} · {stamp(r.stamp)}</small></summary>
    {r.revision!==p.changed&&<p><CircleAlert size={14}/> La fiche a changé depuis cette demande.</p>}
    {r.question&&<div className="at-asked">{r.question}</div>}
    {r.state==='waiting'&&<div className="at-row"><p>{online?'En file sur le PC.':'Conservé sur le site en attendant le PC.'}</p><button className="btn small" disabled={busy} onClick={()=>doIt({op:'cancel',id:r.id},p.id)}>Annuler</button></div>}
    {r.state==='running'&&<p>{online?'Codex étudie la fiche…':'PC non joignable. Le résultat sera vérifié à la reconnexion.'}</p>}
    {r.result&&<div className="at-text">{r.result}</div>}
    {r.usage&&<small>{nf(r.usage.input+r.usage.output)} tokens · {nf(r.usage.seconds)} s</small>}
   </details>)}
  </section>
  {!archived&&!done&&<Handoff {...{p,warning,notify}}/>}
  <section className="at-final">
    {waiting&&<p>Un changement d’état annule les contrôles en attente.</p>}
    <div className="at-actions">
     {!archived&&!done&&<button disabled={busy} className="btn small" onClick={()=>stage('done')}><Check size={16}/>Terminé</button>}
     {(archived||done)&&<button disabled={busy} className="btn small" onClick={()=>stage('todo')}><RotateCcw size={14}/>Remettre en file</button>}
     {!archived&&<button className="btn small" onClick={()=>editJournal(journal||{pending:true,title:p.name+' · '+p.part,machine:'X2D',plate:p.part,modelId:p.model,estimatedG:p.grams,estimatedS:p.seconds,makerworld:p.url})}><BookOpenCheck size={15}/>{journal?'Voir le journal':'Préremplir le journal'}</button>}
     {!archived&&<button disabled={busy} className="icon" title="Archiver" aria-label="Archiver" onClick={()=>stage('archived')}><Archive/></button>}
    </div>
    <p>Le statut de cette file est manuel. Seul un enregistrement dans le journal peut débiter le stock.</p>
  </section>
 </article>
}
