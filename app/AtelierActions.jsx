import React,{useState} from 'react'
import {Archive,ArrowUpToLine,ArrowUpRight,BookOpenCheck,Box,Check,CircleAlert,CircleCheck,Clock3,ExternalLink,FileBox,Layers3,MessagesSquare,PackageOpen,Pencil,Printer,RotateCcw,Send,Sparkles,Timer,TriangleAlert,Wand2,Weight} from 'lucide-react'
import {kinds,statsFor,duration} from './atelier.js'
import {checkStock,spoolName} from './atelier-data.js'
import {storeFile} from './data.js'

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
function Handoff({p,db,notify,busy,preparing,send,online,pc}){
 const [attached,attach]=useState(null),[uploading,upload]=useState(false)
 const eligible=['todo','ready'].includes(p.stage)
 const matches=(db.models.find(m=>m.id===p.model)?.versions||[]).flatMap(v=>v.files||[])
    .filter(f=>!f.seed&&!f.gzip&&f.name===p.file&&/\.3mf$/i.test(f.name)&&!(/\.gcode\.3mf$/i.test(f.name)))
 const file=matches.length===1?matches[0]:null
 const disabled=busy||uploading||preparing
 async function prepare(){
   if(disabled||!eligible)return
   upload(true)
   try{
     if(attached&&(!/\.3mf$/i.test(attached.name)||/\.gcode\.3mf$/i.test(attached.name)))throw Error('Choisis le projet 3MF avant tranchage.')
     const src=attached?await storeFile(attached):file
     if(await send('prepare',src?{hash:src.hash,size:src.size}:null))attach(null)
   }catch(e){notify(e.message||'La préparation a échoué.')}
   finally{upload(false)}
 }
 return <div className="at-handoff">
  <h3>Préparation sur le PC</h3>
  {eligible?<><div className="at-actions">
    <button className="btn primary" disabled={disabled} onClick={prepare}>
      <Box size={17}/>{preparing?'Préparation demandée':uploading?'Envoi en cours…':'Préparer et trancher'}
    </button>
    <label className="btn small at-attach"><FileBox size={15}/>{attached?'Changer le 3MF':'Joindre un 3MF'}
     <input type="file" accept=".3mf" disabled={disabled} onChange={e=>{attach(e.target.files[0]||null);e.target.value=''}}/>
    </label>
  </div>
  {attached?<p className="at-filename">{attached.name} · copie sur ton site privé à l’envoi. <button className="at-link" disabled={disabled} onClick={()=>attach(null)}>Retirer</button></p>:
    file?<p>Projet de la collection · {file.name}</p>:<p>Le relais cherche un 3MF unique dans Téléchargements et Documents / Strate 3D / Sources. Tu peux aussi joindre le projet ici.</p>}
  <p>{!online?'La demande attend le retour du PC. ':pc?.prepare?'':'Le relais du PC doit être mis à jour. '}Bambu Studio tranche une copie. Le bouton « Lancer l’impression » apparaît sous le dernier compte rendu validé. L’envoi à la X2D se confirme dans Studio.</p>
  </>:<p>Remets le plateau en file avant de demander une nouvelle préparation.</p>}
 </div>
}
function Studio({p,report,last,pc,now,busy,blocked,doIt}){
 const recent=pc&&now-pc.seen<30000
 const current=pc?.studio?.reports?.includes(report.id)
 const pendingOpen=last&&pending(last)
 const reason=blocked||(!recent?'Le PC doit être connecté pour ouvrir Studio.':
   !pc.studio?'Bambu Studio ou le relais compatible est indisponible sur le PC.':
   !current?'Relance « Préparer et trancher » pour enregistrer ce plateau sur le PC.':
   pc.busy&&!pendingOpen?'Le PC termine un contrôle.':'')
 const cooldown=last&&now-last.stamp<12000&&last.state==='done'
 const disabled=busy||pendingOpen||cooldown||!!reason
 function open(){
   if(!disabled)doIt({op:'studio',id:p.id,changed:p.changed,report:report.id,request:crypto.randomUUID(),session:pc.studio.session},p.id)
 }
 return <div className="at-studio">
  <button className="btn primary" disabled={disabled} onClick={open}>
   <Printer size={17}/>{pendingOpen?'Ouverture sur le PC…':cooldown?'Ouverture demandée':'Lancer l’impression'}
  </button>
  <p>Ouvre le plateau déjà tranché dans Bambu Studio. Vérifie la X2D, le plateau vide et la bobine, puis choisis « Imprimer le plateau » et « Envoyer ».</p>
  {reason&&<p className="at-block">{reason}</p>}
  {last&&<p role="status">{pendingOpen?'Demande transmise au PC. Aucun envoi à la X2D.':last.result+' · '+stamp(last.updated)}</p>}
 </div>
}
export function Focus({p,db,inventory,runs,online,pc,busy,doIt,edit,first,notify,editJournal,openModel,highlight,now}){
 const [q,type]=useState('')
 const history=statsFor(p,runs)
 const log=history.filter(r=>r.kind!=='studio'),free=log.some(r=>r.kind==='ask'&&pending(r))
 const {stock,observation,current,warning}=checkStock(p,db,inventory)
 const stage=stage=>doIt({op:'edit',id:p.id,changed:p.changed,plan:{...p,stage}},p.id)
 const waiting=log.some(r=>r.state==='waiting')
 const report=log.find(r=>r.kind==='prepare')
 const last=history.find(r=>r.kind==='studio'&&r.report===report?.id)
 const eligible=report?.state==='done'&&report.revision===p.changed&&['todo','ready'].includes(p.stage)
 const opening=!!last&&pending(last)
 const preparing=log.some(r=>r.kind==='prepare'&&pending(r))
 async function send(kind,source){
   const ok=await doIt({op:'ask',kind,question:kind==='ask'?q:'',id:p.id,changed:p.changed,stock,observation,source,request:crypto.randomUUID()},p.id)
   if(ok&&kind==='ask')type('')
   return ok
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
  {!archived&&!done&&<Handoff key={p.changed} {...{p,db,notify,preparing,send,online,pc}} busy={busy||opening}/>}
  <section className="at-assist">
   <div className="at-row"><h3><Sparkles size={18}/> Contrôle Codex</h3><small>{!online?'Envoi au retour du PC':pc?.busy?'PC occupé':'Sur ton PC'}</small></div>
   <div className="at-choice">{choices.map(([kind,Icon,title])=>{
    const active=log.some(r=>r.kind===kind&&pending(r))
    return <button key={kind} className={'btn '+(kind==='check'?'black':'')} disabled={busy||active} onClick={()=>send(kind)}><Icon size={16}/>{active?'Demandé':title}</button>
   })}</div>
   <form onSubmit={e=>{e.preventDefault();if(!busy&&q.trim()&&!free)send('ask')}} className="at-question"><MessagesSquare size={17}/><input aria-label="Une question pour Codex" placeholder="Quelle face faut-il lisser ?" value={q} maxLength={700} onChange={e=>type(e.target.value)}/><button type="submit" className="icon" aria-label="Envoyer ma question" disabled={busy||free||!q.trim()}><Send/></button></form>
   <p>Chaque analyse utilise ton quota Codex. L’analyse se base sur la fiche, le stock déclaré et tes notes. Elle ne pilote pas la X2D.</p>
   {log.map((r,i)=><details key={r.id} className={'at-answer at-'+r.state} open={!!(highlight?highlight===r.id:i===0||pending(r)||r===report&&eligible)}>
    <summary>{kinds[r.kind]} <small>{activity[r.state]} · {stamp(r.stamp)}</small></summary>
    {r.revision!==p.changed&&<p><CircleAlert size={14}/> La fiche a changé depuis cette demande.</p>}
    {r.question&&<div className="at-asked">{r.question}</div>}
    {r.state==='waiting'&&<div className="at-row"><p>{online?'En file sur le PC.':'Conservé sur le site en attendant le PC.'}</p><button className="btn small" disabled={busy} onClick={()=>doIt({op:'cancel',id:r.id},p.id)}>Annuler</button></div>}
    {r.state==='running'&&<p>{online?(r.kind==='prepare'?'Vérification du 3MF, tranchage et analyse Codex en cours…':'Codex étudie la fiche…'):'PC non joignable. Le résultat sera vérifié à la reconnexion.'}</p>}
    {r.result&&<div className="at-text">{r.result}</div>}
    {r.usage&&<small>{nf(r.usage.input+r.usage.output)} tokens · {nf(r.usage.seconds)} s</small>}
    {eligible&&r===report&&<Studio {...{p,report,last,pc,now,busy,doIt}} blocked={warning}/>}
   </details>)}
  </section>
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
