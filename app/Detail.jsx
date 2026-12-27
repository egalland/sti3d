'use client'
import React,{useEffect,useRef,useState} from 'react'
import {Box,Plus,Minus,Maximize2,Minimize2,RotateCcw,Download,FileDown,Heart,Camera,Trash2,Check,Image,ExternalLink,LoaderCircle,Pencil,Printer,FolderOpen,Layers3} from 'lucide-react'
import {version,Status,Render} from './Collection'
import {labels,clock,figure} from './journal.js'
import {states,sources,categories,fmt,weight,unit,duration,money,fileUrl,history,read,download,storeFile,price,shortDate} from './data'
import {statusLabel} from './stock.js'
import ModelPlan from './ModelPlan.jsx'
import EtsyCompare from './EtsyCompare.jsx'
import {makerLink} from './maker.js'
const dimensions=values=>values?.length?values.map(n=>fmt(n,2)).join(' × ')+' mm':'—'
const decimal=n=>n==null?'—':unit(n,'g')
function Facts({pairs}){
  return <dl className="facts">{pairs.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value??'—'}</dd></div>)}</dl>
}
function Viewer({model:m,ver:v,start}){
  const files=v.files.filter(f=>/\.(glb|3mf|stl)$/i.test(f.name)).sort((a,b)=>Number(/\.glb$/i.test(b.name))-Number(/\.glb$/i.test(a.name)))
  const hasRender=Boolean(v.cover||v.id===version(m).id&&m.cover||m.photos.length||m.mw?.image)
  const [active,setActive]=useState((start||!hasRender)&&files.length?0:-1)
  const [fullscreen,expand]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(false)
  const root=useRef(),box=useRef(),controls=useRef()
  const file=files[active]
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape'&&fullscreen){e.preventDefault();expand(false)}}
    const changed=()=>expand(!!document.fullscreenElement)
    document.addEventListener('keydown',key,true);document.addEventListener('fullscreenchange',changed)
    return ()=>{document.removeEventListener('keydown',key,true);document.removeEventListener('fullscreenchange',changed)}
  },[fullscreen])
  useEffect(()=>{
    setError('');if(!file){setLoading(false);return}
    let disposed=false
    setLoading(true)
    Promise.all([read(file),import('./geometry/index.js')]).then(async([data,lib])=>{
      if(disposed)return
      const off=await lib.show3d(box.current,data,m.color||'#8291ac')
      if(disposed)off();else controls.current=off
    }).catch(e=>{if(!disposed)setError(e.message||'Aperçu indisponible.')}).finally(()=>{if(!disposed)setLoading(false)})
    return ()=>{disposed=true;controls.current?.();controls.current=null}
  },[file?.hash])
  async function toggle(){
    if(document.fullscreenElement){await document.exitFullscreen();return}
    if(!fullscreen&&root.current.requestFullscreen){try{await root.current.requestFullscreen();return}catch{}}
    expand(!fullscreen)
  }
  return <div ref={root} className={'viewer '+(fullscreen?'isfull':'')}>
    <div className="canvas" ref={box}/>
    {active<0&&<div className="still"><Render item={m} ver={v}/></div>}
    <div className="viewButtons">
      {!!files.length&&hasRender&&<button className="btn small" onClick={()=>setActive(active<0?0:-1)}>{active<0?<><Box size={17}/>Vue 3D</>:<><Image size={17}/>Rendu</>}</button>}
      {files.length>1&&active>=0&&<select aria-label="Fichier à visualiser" value={active} onChange={e=>setActive(+e.target.value)}>{files.map((f,i)=><option key={f.hash} value={i}>{f.name}</option>)}</select>}
    </div>
    {loading&&<div className="viewMessage"><LoaderCircle className="spin"/>Ouverture du modèle…</div>}
    {error&&<div className="viewMessage">{error}</div>}
    <div className="viewCorner">
      {file&&!error&&<><button className="icon" title="Dézoomer" onClick={()=>controls.current?.zoom(.825)}><Minus/></button>
      <button className="icon" title="Zoomer" onClick={()=>controls.current?.zoom(1.2)}><Plus/></button>
      <button className="icon" title="Réinitialiser la vue" onClick={()=>controls.current?.reset()}><RotateCcw/></button></>}
      <button className="icon" title={fullscreen?'Quitter le plein écran':'Plein écran'} onClick={toggle}>{fullscreen?<Minimize2/>:<Maximize2/>}</button>
    </div>
  </div>
}
function Overview({v,db,prints}){
  const t=v.meta,c=price(t,db.settings),p=prints.find(p=>p.versionId===v.id)
  const rows=[['Temps',duration(t.s),duration(p?.s)],['Filament',weight(t.g),weight(p?.g)],['Longueur',unit(t.m,'m',3),unit(p?.m,'m',3)],['Déchets',decimal(t.waste),decimal(p?.waste)],['Purges',decimal(t.purge),decimal(p?.purge)],['Supports',decimal(t.supports),decimal(p?.supports)],['Électricité',unit(c.energy,'kWh',3),unit(p?.kwh,'kWh',3)],['Coût matière',money(c.material),(p?.filamentEstimated?'≈ ':'')+money(p?.filamentCost)],['Coût électrique',money(c.electricity),(p?.estimatedKwh!=null?'≈ ':'')+money(p?.energyCost)],['Matière et électricité',money(c.total),(p?.costEstimated?'≈ ':'')+money(p?.cost)]]
  return <div className="stack">
    <div className="tableWrap"><table className="matrix"><thead><tr><th>Fabrication</th><th>Estimation</th><th>{p?'Dernier relevé':'Relevé'}</th></tr></thead><tbody>{rows.map(([k,a,b])=><tr key={k}><th>{k}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table></div>
    <p className="note">{p?shortDate(p.date)+' · '+statusLabel[p.status]+' · '+p.qty+' exemplaire(s). ': 'Aucune impression enregistrée pour cette version. '}Les coûts sont calculés. Le signe ≈ indique une estimation. Un tiret indique une valeur inconnue.</p>
    <h3>Géométrie et tranchage</h3>
    <Facts pairs={[
      ...(t.assembled?[['Modèle assemblé',dimensions(t.assembled)]]:[]),
      ['Encombrement',dimensions(t.dims)],['Volume géométrique',unit(t.volume,'cm³')],['Matière',t.material],
      ['Couleurs du profil',t.colors?.length?<span className="palette">{t.colors.map(c=><i style={{backgroundColor:c}} key={c} title={c}/>)}</span>:null],
      ['Hauteur de couche',unit(t.layer,'mm',3)],['Buse',t.nozzles?.join(' / ')||unit(t.nozzle,'mm')],['Remplissage',unit(t.infill,'%')],['Supports',t.support==null?'—':t.support?'Activés':'Désactivés'],
      ...[['Parois',t.walls],['Motif',t.infillPattern],['Couches',t.layerCount],['Plateaux',t.plates],['Imprimante',t.printer],['Prix du profil au kg',t.profilePriceKg!=null?money(t.profilePriceKg):null],['Coût du trancheur',t.slicerCost],['Hauteur maximale',t.maxHeight!=null?unit(t.maxHeight,'mm'):null],['Volume de filament',t.filamentVolume!=null?unit(t.filamentVolume,'cm³'):null]].filter(([,n])=>n!=null)
    ]}/>
    {t.plateDetails?.map((row,i)=><details key={i}><summary>Plateau {row.index||i+1}</summary><Facts pairs={[[ 'Temps estimé',duration(row.seconds)],['Filament estimé',weight(row.grams)],['Longueur estimée',unit(row.meters,'m')],['Matière',row.material],['Purges',decimal(row.purge)],['Supports',decimal(row.supports)]]}/></details>)}
    <p className="note">{t.notes} Les dimensions incluent toutes les pièces disposées sur le plateau. Le volume du maillage ne correspond pas au volume extrudé.</p>
    <p className="note">Hypothèses de calcul · {money(db.settings.kg)}/kg · {money(db.settings.kwh)}/kWh · {fmt(db.settings.watts)} W.</p>
  </div>
}
function Versions({model:m,v,choose,db}){
  const [compare,setCompare]=useState(m.versions.find(x=>x.id!==v.id)?.id)
  const other=m.versions.find(x=>x.id===compare&&x.id!==v.id)||m.versions.find(x=>x.id!==v.id)
  const a=v.meta,b=other?.meta
  return <div className="stack">
    {other&&<>
      <label className="field">Comparer {v.label} avec<select value={other.id} onChange={e=>setCompare(e.target.value)}>{m.versions.filter(x=>x.id!==v.id).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <div className="tableWrap"><table className="matrix compact"><thead><tr><th>Estimation</th><th>{v.label}</th><th>{other.label}</th></tr></thead>
      <tbody>{[['Temps',duration(a.s),duration(b.s)],['Poids',weight(a.g),weight(b.g)],['Coût',money(price(a,db.settings).total),money(price(b,db.settings).total)],['Couche',unit(a.layer,'mm'),unit(b.layer,'mm')],['Dimensions',dimensions(a.dims),dimensions(b.dims)],['Volume',unit(a.volume,'cm³'),unit(b.volume,'cm³')]].map(([k,x,y])=><tr key={k}><th>{k}</th><td>{x}</td><td>{y}</td></tr>)}</tbody></table></div>
    </>}
    <h3>Toutes les versions</h3>
    {m.versions.map(x=><button key={x.id} className={'rowItem '+(v.id===x.id?'chosen':'')} onClick={()=>choose(x.id)}><Layers3 size={18}/><span>{x.label}<small>{x.files.length} fichier(s) · {duration(x.meta.s)} estimé</small></span>{v.id===x.id&&<Check size={18}/>}</button>)}
  </div>
}
function Edit({model:m,v,db,update,notify,done}){
  const [f,set]=useState({...m,tags:m.tags.join(', '),label:v.label,main:version(m).id})
  const bind=k=>({value:f[k]??'',onChange:e=>set({...f,[k]:e.target.value})})
  const [meta,setMeta]=useState({...v.meta})
  return <form className="stack" onSubmit={async e=>{
    e.preventDefault()
    const {label,...rest}=f
    const tags=[...new Set(f.tags.split(',').map(s=>s.trim()).filter(Boolean))]
    if(!f.name.trim()||!label.trim()||!f.category.trim())return notify('Nom, version et catégorie sont requis.')
    const next={...rest,tags,name:f.name.trim(),category:f.category.trim(),versions:m.versions.map(x=>x.id===v.id?{...x,label:label.trim(),meta}:x)}
    if(next.makerworld!==m.makerworld){
      const link=makerLink(next.makerworld)
      if(next.makerworld&&!link)return notify('Utilise le lien HTTPS d’un modèle MakerWorld.')
      if(link&&db.models.some(a=>a.id!==m.id&&makerLink(a.makerworld)?.id===link.id))return notify('Ce modèle est déjà dans la collection.')
      if(m.mw&&link?.id!==m.mw.id)return notify('Importe le nouveau modèle séparément pour conserver les profils.')
      if(m.mw&&link?.profileId!==m.mw.profileId)return notify('Utilise l’import MakerWorld pour changer de profil.')
      next.makerworld=link?.url||''
    }
    if(next.main!==version(m).id)next.cover=m.versions.find(x=>x.id===next.main)?.cover||null
    if(await update(history(next,'Modification de la fiche · '+label))){notify('Fiche enregistrée');done()}
  }}>
    <label className="field">Nom du modèle<input {...bind('name')} required maxLength={100}/></label>
    <div className="formGrid"><label className="field">Statut<select {...bind('status')}>{Object.entries(states).map(([k,text])=><option key={k} value={k}>{text}</option>)}</select></label>
    <label className="field">Origine<select {...bind('source')}>{sources.map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="field">Catégorie<input {...bind('category')} list="categories" required maxLength={48}/><datalist id="categories">{[...new Set([...categories,...db.models.map(a=>a.category)])].map(c=><option key={c}>{c}</option>)}</datalist></label>
    <label className="field">Nom de la version<input {...bind('label')} required maxLength={80}/></label></div>
    <label className="field">Version par défaut<select {...bind('main')}>{m.versions.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
    <label className="field">Étiquettes séparées par une virgule<input {...bind('tags')}/></label>
    <label className="field">Lien MakerWorld<input type="url" placeholder="https://makerworld.com/…" {...bind('makerworld')}/></label>
    <label className="field">Notes<textarea {...bind('note')} rows="3"/></label>
    <details><summary>Compléter les estimations de cette version</summary><div className="formGrid">
      <label className="field">Matière<input value={meta.material||''} onChange={e=>setMeta({...meta,material:e.target.value})}/></label>
      {[['s','Durée (s)'],['g','Poids (g)'],['m','Longueur (m)'],['layer','Couche (mm)'],['infill','Remplissage (%)'],['nozzle','Buse (mm)'],['waste','Déchets (g)'],['purge','Purges (g)'],['supports','Supports (g)']].map(([key,title])=><label key={key} className="field">{title}<input type="number" step="any" min="0" max={key==='infill'?100:undefined} value={meta[key]??''} onChange={e=>setMeta({...meta,[key]:e.target.value===''?null:+e.target.value})}/></label>)}
    </div></details><button className="btn primary">Enregistrer la fiche</button>
  </form>
}
export default function Detail({db,model:m,initial,update,openImport,notify,record,editJournal,planModel}){
  const [selected,choose]=useState(version(m).id),[tab,setTab]=useState(initial&&initial!=='3d'?initial:version(m).mwImported?'MakerWorld et Etsy':'Détails')
  const [busy,wait]=useState(false),[photo,setPhoto]=useState(null)
  const v=m.versions.find(x=>x.id===selected)||version(m)
  const prints=db.prints.filter(p=>p.modelId===m.id).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt?.localeCompare(a.createdAt))
  const journal=(db.journal||[]).filter(j=>j.modelId===m.id).sort((a,b)=>b.date.localeCompare(a.date))
  const qty=[...prints,...journal].reduce((r,p)=>r+(p.status==='success'?(p.qty||0):0),0)
  const incomplete=journal.some(j=>j.status==='success'&&j.qty==null)
  async function doFile(fn){wait(true);try{await fn()}catch(e){notify(e.message)}finally{wait(false)}}
  async function addPhotos(files){
    const photos=m.photos.slice()
    for(const f of files){
      if(!/^image\/(jpeg|png|webp|avif)$/.test(f.type))throw Error('Choisis une image JPEG, PNG, AVIF ou WebP.')
      const d=await storeFile(f)
      if(!photos.some(p=>p.hash===d.hash))photos.push(d)
    }
    if(photos.length!==m.photos.length)await update(history({...m,photos},'Ajout de photos'))
    else notify('Ces photos sont déjà présentes.')
  }
  const tabs=['Détails','MakerWorld et Etsy','Fichiers','Versions','Historique','Photos','Modifier']
  return <div className="detail">
    <section className="visual">
      <Viewer key={v.id} model={m} ver={v} start={initial==='3d'}/>
      <div className="visualFooter">
        <label className="field">Version<select value={v.id} onChange={e=>choose(e.target.value)}>{m.versions.map(x=><option value={x.id} key={x.id}>{x.label}</option>)}</select></label>
        <button className="btn" onClick={()=>openImport(m.id)}><Plus size={17}/>Version</button>
      </div>
      <div className="inline tags">{m.tags.map(t=><span key={t}>{t}</span>)}</div>
      {m.makerworld&&<a href={m.makerworld} rel="noreferrer" target="_blank" className="external">MakerWorld <ExternalLink size={16}/></a>}
    </section>
    <section className="sheet">
      <div className="eyebrow">{m.category} · {m.source}</div>
      <div className="inline"><h2>{m.name}</h2><button className={'heart '+(m.favorite?'loved':'')} title="Favori" onClick={()=>update({...m,favorite:!m.favorite})}><Heart size={20} fill={m.favorite?'currentColor':'none'}/></button></div>
      <div className="inline infoStatus"><label><Status value={m.status}/><select aria-label="Changer le statut" value={m.status} onChange={e=>{const status=e.target.value;update(history({...m,status},'Statut · '+states[status]))}}>{Object.entries(states).map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
        <span className="note">{incomplete&&!qty?'Quantité inconnue':qty+' exemplaire'+(qty===1?'':'s')+' réussi'+(qty===1?'':'s')+(incomplete?' · partiel':'')}</span></div>
      <div className="at-actions"><button className="btn primary" onClick={()=>record(m.id,v.id)}><Printer size={18}/>Enregistrer une impression</button><button className="btn" onClick={()=>planModel(m,v)}>Planifier</button></div>
      <div className="tabs">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      {tab==='Détails'&&<>{m.note&&<p className="modelNote">{m.note}</p>}<Overview v={v} db={db} prints={prints}/></>}
      {tab==='MakerWorld et Etsy'&&<>
        {!v.meta.g&&!v.plan?.grams&&<button className="btn small mw-attach" onClick={()=>openImport(m.id)}><Plus size={16}/>Lire le poids dans un 3MF tranché ou un G-code</button>}
        <ModelPlan db={db} model={m} version={v} update={update} notify={notify}/>
        <EtsyCompare db={db} model={m} version={v} update={update} notify={notify}/>
      </>}
      {tab==='Fichiers'&&<div className="stack">
        <p className="note">{v.label} · {v.files.length} fichier(s)</p>
        {v.files.map(f=><div key={f.hash} className="rowItem"><FileDown size={20}/><span>{f.name}<small>{fmt(f.size/1e6)} Mo</small></span>
          {f.remote?<a href={'https://chatgpt.com/library?file_id='+f.libraryId+'&account_id=personal'} target="_blank" rel="noreferrer" title="Fichier original"><ExternalLink size={18}/></a>:<button className="icon" disabled={busy} title={'Télécharger '+f.name} onClick={()=>doFile(async()=>download(await read(f),f.name))}><Download/></button>}</div>)}
        <button className="btn" onClick={()=>openImport(m.id)}><Plus size={17}/>Associer un fichier</button>
      </div>}
      {tab==='Versions'&&<Versions model={m} v={v} db={db} choose={choose}/>}
      {tab==='Historique'&&<div className="stack">
        {journal.length>0&&<><h3>Journal</h3>{journal.map(j=><details key={j.id}>
          <summary>{shortDate(j.date)} {j.time} · {labels[j.status]} · {j.title}</summary>
          <Facts pairs={[[ 'Plateau',j.plate||'—'],['Exemplaires',j.qty],['Durée affichée',j.display||'—'],['Durée mesurée',clock(j.s)],['Poids mesuré',weight(j.g)],['Coût complet estimé',money(figure(j,db.settings).cost)]]}/>
          <button className="btn small" onClick={()=>editJournal(j)}><Pencil size={14}/>Corriger</button></details>)}</>}
        <h3>Impressions avec version</h3>{!prints.length&&<p className="note">Aucune impression confirmée.</p>}
        {prints.map(p=><details key={p.id}><summary>{shortDate(p.date)} · {statusLabel[p.status]} · {duration(p.s)}</summary>
          <Facts pairs={[[ 'Version',m.versions.find(x=>x.id===p.versionId)?.label],['Exemplaires',p.qty],['Filament',weight(p.g)],['Longueur',unit(p.m,'m',3)],['Énergie mesurée',unit(p.kwh,'kWh',3)],['Déchets',decimal(p.waste)],['Supports',decimal(p.supports)],['Purges',decimal(p.purge)],[p.costEstimated?'Coût estimé':'Coût calculé',money(p.cost)]]}/>
          {p.allocations?.map((a,i)=><p key={i} className="note">{[a.brand,a.material,a.colorName||a.color,weight(a.g)].filter(Boolean).join(' · ')}</p>)}
          <p>{p.note}</p><button className="btn small" onClick={()=>record(m.id,p.versionId,p.id)}><Pencil size={14}/>Corriger</button></details>)}
        <h3>Modifications</h3>{m.history.map((h,i)=><div className="rowItem" key={i}><span>{h.text}<small>{new Date(h.date).toLocaleString('fr-FR')}</small></span></div>)}
        {!m.history.length&&<p className="note">Aucune modification enregistrée.</p>}
      </div>}
      {tab==='Photos'&&<div className="stack">
        <label className="btn"><Camera size={18}/>Photos des impressions<input hidden type="file" accept="image/png,image/webp,image/jpeg,image/avif" multiple disabled={busy} onChange={e=>{const files=[...e.target.files];e.target.value='';doFile(()=>addPhotos(files))}}/></label>
        {busy&&<LoaderCircle className="spin"/>}
        {photo&&<img alt="Impression" className="bigPhoto" src={fileUrl(photo)} onClick={()=>setPhoto(null)}/>}
        {m.photos.map(p=><div className="rowItem" key={p.hash}><button onClick={()=>setPhoto(p)}><img alt={p.name} src={fileUrl(p)}/></button><span>{p.name}</span><button className="icon" title="Télécharger la photo" onClick={()=>doFile(async()=>download(await read(p),p.name))}><Download/></button><button className="icon" title="Retirer la photo" onClick={()=>{setPhoto(null);update(history({...m,photos:m.photos.filter(x=>x.hash!==p.hash)},'Photo retirée'))}}><Trash2/></button></div>)}
      </div>}
      {tab==='Modifier'&&<Edit key={v.id} model={m} v={v} db={db} update={update} notify={notify} done={()=>setTab('Détails')}/>}
    </section>
  </div>
}
