'use client'
import React,{useState,useRef,useEffect} from 'react'
import {Upload,Download,LoaderCircle,File,Trash2,Plus,Clock3,ArchiveRestore,CloudCheck,Check} from 'lucide-react'
import {defaults,loadDb,id,baseName,hash,storeFile,read,download,write,history,fmt,unit,sources,categories} from './data'
import {importBackup,exportBackup} from './backup.js'
import {today} from './stock.js'
import {makerLink} from './maker.js'

const extensions=/\.(3mf|gcode|gco|g|glb|stl|zip|pdf|stp|step|obj|scad|dxf|svg|txt|f3d)$/i
const supported=/\.(3mf|gcode|gco|g|stl|glb)$/i
const splitVersion=s=>s.match(/^(.+?)\s+((?:v|version\s*)\d.*)$/i)
const clean=s=>s.trim().toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[^\p{L}\p{N}]+/gu,'')
function categoryList(db){
  return [...new Set([...categories,...db.models.map(x=>x.category)])].map(c=><option key={c}>{c}</option>)
}
function grouping(files,db){
  const groups=new Map()
  files.forEach(f=>{
    const base=baseName(f.name),m=splitVersion(base),name=(m?.[1]||base).trim()||f.name
    const key=clean(name)||name
    const target=db.models.find(x=>clean(x.name)===key||x.versions.some(v=>v.files.some(a=>clean(baseName(a.name))===clean(base))))
    if(!groups.has(key))groups.set(key,{name,target:target?.id,versions:new Map()})
    const vs=groups.get(key).versions,label=m?.[2]||'V1'
    if(!vs.has(label))vs.set(label,[])
    vs.get(label).push(f)
  })
  return [...groups.values()]
}
export function Import({db,save,notify,onDone,target,files=[]}){
  const [picked,setPicked]=useState(files),[source,setSource]=useState('Personnel'),[category,setCategory]=useState('Autres')
  const [into,setInto]=useState(target||''),[mode,setMode]=useState(target?'version':'auto')
  const [title,setTitle]=useState(''),[maker,setMaker]=useState(''),[progress,wait]=useState(''),[problem,setProblem]=useState('')
  const m=db.models.find(a=>a.id===into)
  const [ver,setVer]=useState(''),[label,setLabel]=useState('')
  const groups=grouping(picked,db)
  const pick=arr=>{setProblem('');setPicked(prev=>[...prev,...Array.from(arr)])}
  const linkOnly=mode==='link'
  async function submit(e){
    e.preventDefault();setProblem('')
    if(progress)return
    if(!picked.length&&!linkOnly)return setProblem('Choisis au moins un fichier.')
    const name=title.trim(),link=maker.trim()
    if((linkOnly||link)&&!/^https:\/\/([\w-]+\.)*makerworld\.com\//i.test(link))return setProblem('Indique une adresse HTTPS de MakerWorld.')
    const makerId=makerLink(link)?.id
    if(linkOnly&&db.models.some(a=>a.makerworld===link||(makerId&&makerLink(a.makerworld)?.id===makerId)))return setProblem('Ce modèle est déjà dans la collection.')
    if(!linkOnly&&picked.some(f=>!extensions.test(f.name)||!f.size||f.size>90*1024*1024))return setProblem('Format non reconnu, fichier vide ou de plus de 90 Mio.')
    wait('Vérification des fichiers…')
    try{
      const {inspect,thumbnail}=await import('./geometry/index.js')
      const known=new Set(db.models.flatMap(a=>a.versions.flatMap(v=>v.files.map(f=>f.hash))))
      let models=db.models.slice(),n=0,skips=0
      const now=new Date().toISOString()
      const batches=mode==='auto'?groups:[{name:name||groups[0]?.name,target:into,versions:new Map([[label.trim()||'V'+((m?.versions.length||0)+1),linkOnly?[]:picked]])}]
      for(const batch of batches){
        let item=models.find(a=>a.id===batch.target)
        const fresh=!item
        if(!item)item={id:id(),name:(batches.length===1&&name)||batch.name||'Nouveau modèle',created:now,category,source:linkOnly?'Externe':source,tags:[],status:'todo',history:[],favorite:false,versions:[],photos:[],color:'#7792ab'}
        const initial=n
        for(const [key,items] of batch.versions){
          const existing=mode==='attach'&&item.versions.find(v=>v.id===(ver||item.main||item.versions[0].id))
          const previous=existing||null
          let meta=previous?.mwImported?{}:{...previous?.meta},cover=previous?.cover
          const attached=[]
          for(const f of items){
            wait('Analyse · '+f.name)
            const digest=await hash(f)
            if(known.has(digest)){skips++;continue}
            known.add(digest)
            if(supported.test(f.name)){
              const data=await inspect(f)
              if(/\.stl$/i.test(f.name))meta={...data,...meta}
              else meta={...meta,...data}
              if(!cover){
                const pic=await thumbnail(f,item.color)
                if(pic)cover=await storeFile(pic,'apercu.'+(pic.type==='image/webp'?'webp':'png'))
              }
            }
            wait('Enregistrement · '+f.name)
            attached.push(await storeFile(f,f.name,digest));n++
          }
          if(!attached.length&&!linkOnly)continue
          let versionLabel=key
          if(!previous&&item.versions.some(v=>v.label===key))versionLabel=key+' · '+(item.versions.length+1)
          const version={...previous,id:previous?.id||id(),label:previous?.label||versionLabel,files:[...(previous?.files||[]),...attached],meta,cover}
          if(attached.length)delete version.mwImported
          const versions=previous?item.versions.map(v=>v.id===previous.id?version:v):[version,...item.versions]
          item={...item,versions,...(!previous?{main:version.id,cover:cover||null}:{})}
          item=history(item,(linkOnly?'Lien MakerWorld':previous?'Fichiers associés':'Ajout de version')+' · '+version.label)
        }
        if(initial===n&&!linkOnly)continue
        if(link&&batches.length===1)item.makerworld=link
        models=fresh?[item,...models]:models.map(a=>a.id===item.id?item:a)
      }
      if(!n&&!linkOnly)throw Error('Tous ces fichiers sont déjà présents. Aucun doublon ajouté.')
      wait('Sauvegarde…')
      if(await save({...db,models})){
        notify(linkOnly?'Fiche MakerWorld créée':n+' fichier(s) ajouté(s)'+(skips?' · '+skips+' doublon(s) ignoré(s)':''))
        onDone()
      }
    }catch(error){setProblem(error.message||'Impossible de lire ce fichier.')}
    finally{wait('')}
  }
  return <form className="stack manage" onSubmit={submit}>
    <h2>Importer</h2>
    <div className="tabs">{['Fichiers','Lien MakerWorld'].map((a,i)=><button type="button" key={a} aria-pressed={linkOnly===!!i} onClick={()=>{setMode(i?'link':into?'version':'auto');if(i)setInto('');setProblem('')}}>{a}</button>)}</div>
    {!linkOnly&&<>
      <label className="filezone" onDrop={e=>{e.preventDefault();e.stopPropagation();pick(e.dataTransfer.files)}} onDragOver={e=>e.preventDefault()}>
        <Upload size={24}/><strong>Déposer ou choisir des fichiers</strong>
        <span>STL, 3MF, G-code, GLB et documents associés · 90 Mio par fichier</span>
        <input hidden type="file" multiple onChange={e=>{pick(e.target.files);e.target.value=''}}/>
      </label>
      {!!picked.length&&<div className="queue">{picked.map((f,i)=><div className="rowItem" key={i}><File size={18}/><span>{f.name} <small>{fmt(f.size/1e6)} Mo</small></span><button type="button" title="Retirer" onClick={()=>setPicked(picked.filter((_,k)=>k!==i))}><Trash2 size={17}/></button></div>)}</div>}
      <label className="field">Destination<select value={into||mode} onChange={e=>{const key=e.target.value;const isNew=['auto','single'].includes(key);setInto(isNew?'':key);setVer('');setMode(isNew?key:'version')}}>
        <option value="auto">Regrouper par nom et numéro de version</option>
        <option value="single">Créer un modèle avec tous ces fichiers</option>
        <optgroup label="Ajouter à une fiche">{db.models.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup></select></label>
      {mode==='auto'&&!!picked.length&&<p className="note">{groups.map(g=>[g.name,g.versions.size+' version(s)',g.target?'fiche existante':'nouvelle fiche'].join(' · ')).join(' / ')}</p>}
      {m&&<label className="field">Affectation<select value={mode==='attach'?ver||m.main||m.versions[0].id:''} onChange={e=>{setVer(e.target.value);setMode(e.target.value?'attach':'version')}}>
        <option value="">Nouvelle version</option>{m.versions.map(v=><option key={v.id} value={v.id}>Compléter {v.label}</option>)}</select></label>}
      {['version','single'].includes(mode)&&<label className="field">Version<input placeholder={'V'+((m?.versions.length||0)+1)} value={label} onChange={e=>setLabel(e.target.value)}/></label>}
    </>}
    {!m&&<><div className="formGrid">
      {!linkOnly&&<label className="field">Origine<select value={source} onChange={e=>setSource(e.target.value)}>{sources.map(s=><option key={s}>{s}</option>)}</select></label>}
      <label className="field">Catégorie<select value={category} onChange={e=>setCategory(e.target.value)}>{categoryList(db)}</select></label></div>
      {(mode!=='auto'||groups.length===1&&!groups[0].target)&&<label className="field">Nom du modèle<input value={title} required={linkOnly} placeholder={groups[0]?.name||'Nom du modèle'} onChange={e=>setTitle(e.target.value)}/></label>}</>}
    {(mode!=='auto'||groups.length===1)&&<label className="field">Lien MakerWorld<input type="url" required={linkOnly} value={maker} placeholder="https://makerworld.com/…" onChange={e=>setMaker(e.target.value)}/></label>}
    <p className="note">{linkOnly?'Le lien crée une fiche externe à compléter avec tes fichiers.':'Les données de Bambu Studio restent des estimations. Les fichiers identiques sont ignorés.'}</p>
    {problem&&<div className="warning" role="alert">{problem}</div>}
    <button className="btn primary" disabled={!!progress}>{progress?<><LoaderCircle size={16} className="spin"/>{progress}</>:'Ajouter à la collection'}</button>
  </form>
}

export function Preferences({db,save,notify,close,rev}){
  const [draft,set]=useState(db.settings),[progress,wait]=useState(''),[log,show]=useState([]),[pending,ask]=useState(null),[error,warn]=useState('')
  const [tab,go]=useState('Atelier')
  useEffect(()=>{
    if(tab==='Sauvegardes')fetch('/api/vault?log',{cache:'no-store'}).then(r=>r.json()).then(data=>{if(Array.isArray(data))show(data)}).catch(()=>warn('Journal indisponible.'))
  },[tab,rev])
  async function run(fn){
    if(progress)return
    warn('');wait('Préparation…')
    try{await fn()}catch(e){warn(e.message||'Opération interrompue.')}finally{wait('')}
  }
  async function recover(){
    let next
    if(pending.file)next=await importBackup(pending.file,{write,progress:wait})
    else if(pending.rev===0)next=await fetch('/api/seed?file=index.json').then(r=>{if(!r.ok)throw Error("Catalogue initial indisponible.");return r.json()})
    else next=(await loadDb('?rev='+pending.rev)).db
    if(await save({...next,settings:{...defaults,...next.settings}})){
      notify('Collection restaurée.');close()
    }
  }
  function field(key,title){
    return <label key={key} className="field">{title}<input type={key==='since'?'date':'number'} value={draft[key]??''} min={key==='since'?undefined:0} max={key==='since'?today():undefined} required={!['machine','since'].includes(key)} step="any" onChange={e=>set({...draft,[key]:key==='since'?e.target.value:e.target.value===''?null:+e.target.value})}/></label>
  }
  return <div className="manage stack">
    <h2>Réglages</h2>
    <div className="tabs">{['Atelier','Sauvegardes'].map(t=><button key={t} aria-pressed={t===tab} onClick={()=>go(t)}>{t}</button>)}</div>
    {tab==='Atelier'?<form className="stack" onSubmit={async e=>{e.preventDefault();if(await save({...db,settings:draft})){notify('Réglages enregistrés');close()}}}>
      <h3>Bambu Lab X2D Combo · AMS</h3>
      <div className="formGrid">{field('since','Date d’achat')}{field('machine','X2D Combo avec AMS (€)')}{field('kg','Filament par défaut (€/kg)')}{field('kwh','Tarif électrique (€/kWh)')}{field('watts','Puissance moyenne (W)')}{field('low','Alerte de stock (g)')}</div>
      <a href="#profit" onClick={close} className="btn">Coûts et rentabilité</a>
      <p className="note">Les valeurs de départ sont indicatives. La puissance sert à estimer l’énergie. Les tâches sans mouvement de stock suivent ces tarifs. Les impressions saisies avec stock gardent leurs tarifs d’origine.</p>
      <button className="btn primary"><Check size={18}/>Enregistrer</button>
    </form>:<>
      <h3><CloudCheck size={19}/> Espace privé</h3>
      <p className="note">Chaque modification validée crée une sauvegarde. L’export .strate inclut les données, les fichiers et les photos de la version actuelle. Pour les grandes collections, privilégie un ordinateur.</p>
      <div className="actions">
        <button className="btn black" disabled={!!progress} onClick={()=>run(async()=>download(await exportBackup(db,{read,progress:wait}),'Strate3D-'+today()+'.strate'))}><Download size={17}/>Exporter tout</button>
        <label className="btn"><Upload size={17}/>Importer .strate<input type="file" accept=".strate" hidden disabled={!!progress} onChange={e=>{const file=e.target.files[0];if(file)ask({file});e.target.value=''}}/></label>
      </div>
      {progress&&<div className="note"><LoaderCircle className="spin" size={18}/> {progress}</div>}
      {error&&<div className="warning">{error}</div>}
      {pending&&<div className="notice stack"><strong>Restaurer {pending.file?.name||('la révision '+pending.rev)} ?</strong>
        <p>Cette opération remplacera la collection et le journal actuels. Tu pourras revenir à la sauvegarde précédente.</p>
        <div className="actions"><button className="btn primary" disabled={!!progress} onClick={()=>run(recover)}>Confirmer la restauration</button><button className="btn" disabled={!!progress} onClick={()=>ask(null)}>Annuler</button></div>
      </div>}
      <h3>Dernières sauvegardes</h3>
      <div className="queue">{[...log,{rev:0}].map(s=><div key={s.rev} className="rowItem"><Clock3 size={17}/><span>{s.time?new Date(s.time).toLocaleString('fr-FR'):'Collection initiale'}</span>{s.rev===rev?<small>Actuelle</small>:<button className="btn small" disabled={!!progress} onClick={()=>ask(s)}>Restaurer</button>}</div>)}</div>
    </>}
  </div>
}
