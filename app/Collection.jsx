'use client'
import React,{useEffect,useRef,useState} from 'react'
import {Search,SlidersHorizontal,Heart,LayoutGrid,List,ChevronDown,ArrowDownWideNarrow,Clock3,Layers3,Box,Ellipsis,Check,Archive,CheckCircle2,CircleDashed,LoaderCircle,CircleX,Plus,Download,Expand,RotateCcw,FunnelX} from 'lucide-react'
import {states,sources,fmt,weight,duration,fileUrl,history,read,download} from './data'
import {MakerPanel,MakerResult} from './MakerWorld.jsx'
import {makerImage,modelSpec} from './maker.js'
import {filamentPlan} from './filamentPlan.js'
export const version=m=>m.versions.find(v=>v.id===m.main)||m.versions[0]
export function Spool({size=16}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><ellipse cx="9.5" cy="12" rx="7.5" ry="9"/><ellipse cx="9.5" cy="12" rx="2.7" ry="3.3"/><path d="M9.5 3h5C18.6 3 22 7 22 12s-3.4 9-7.5 9h-5m5 0H22"/></svg>
}
export function Status({value}){
  const Icon={todo:CircleDashed,printing:LoaderCircle,success:CheckCircle2,failed:CircleX,archived:Archive}[value]||CircleDashed
  return <span className={'status '+value}><Icon size={14}/>{states[value]}</span>
}
export function Render({item,ver=version(item),lazy=false}){
  const img=ver.cover||(ver===version(item)?item.cover:null)||item.photos?.[0]
  const external=makerImage(item.mw?.image)
  const [failed,fail]=useState('')
  if(!img&&external&&external!==failed)return <img alt={item.name} className="render mw-cover" src={external} referrerPolicy="no-referrer" onError={()=>fail(external)} loading={lazy?'lazy':'eager'} draggable={false}/>
  return img?<img alt={item.name} className="render" src={fileUrl(img)} loading={lazy?'lazy':'eager'} draggable={false}/>:<Box className="no-preview" size={76} strokeWidth={1}/>
}
export function MiniInfo({meta}){
  return <div className="miniInfo" title="Estimations de tranchage">
    {meta.s!=null&&<span><Clock3/>≈ {duration(meta.s)}</span>}
    {meta.g!=null&&<span><Spool/>≈ {weight(meta.g)}</span>}
    {meta.material&&<span><Layers3/>{meta.material}</span>}
    {meta.s==null&&meta.g==null&&<span><Box/>{meta.dims?.map(d=>fmt(d,1)).join(' × ')}{meta.dims?' mm':'Non tranché'}</span>}
  </div>
}
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const sorts=['Ordre du catalogue','Plus récents','Nom A – Z','Durée estimée','Poids estimé','Plus imprimés']
export default function Collection({db,update,openModel,openImport,record,notify,ui,setUI,installed,save,watch}){
  const [filters,setFilters]=useState(false), [menu,setMenu]=useState('')
  const search=useRef(null)
  const {q,favorites,list,category,status,source,material,tag,sort}=ui
  function patch(changes){setUI(u=>({...u,...changes}))}
  const focusMaker=maker=>patch({q:'',favorites:false,category:'',status:'',source:'',material:'',tag:'',maker,availability:''})
  const clear=()=>focusMaker(false)
  useEffect(()=>{
    function key(e){
      if(e.key==='Escape'){setFilters(false);setMenu('')}
      if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!document.querySelector('[role=dialog]')){
        e.preventDefault();search.current?.focus()
      }
    }
    function click(e){if(!e.target.closest('.cardMenu'))setMenu('')}
    document.addEventListener('keydown',key);document.addEventListener('pointerdown',click)
    return ()=>{document.removeEventListener('keydown',key);document.removeEventListener('pointerdown',click)}
  },[])
  const options=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'))
  const nFilters=[category,status,source,tag,material,ui.availability].filter(Boolean).length
  function available(m){
    if(!ui.availability)return true
    const spec=modelSpec(m,version(m))
    if(ui.availability==='unknown')return !spec.grams||!spec.seconds
    if(ui.availability==='incompatible')return spec.x2d===false
    if(spec.x2d===false)return false
    const plans=filamentPlan(db,spec)
    if(ui.availability==='any')return Object.values(plans).some(p=>p.status==='ok')
    return plans[ui.availability]?.status==='ok'
  }
  const favCount=db.models.filter(x=>x.favorite).length
  const count=id=>db.prints.filter(p=>p.modelId===id&&p.status==='success').reduce((t,p)=>t+p.qty,0)
  const models=db.models.filter(m=>(!favorites||m.favorite)&&(!category||m.category===category)&&(!source||m.source===source)&&(!tag||m.tags.includes(tag))&&(!material||m.versions.some(v=>v.meta.material===material))&&(status?m.status===status:m.status!=='archived')&&
    (!ui.maker||m.makerworld)&&available(m)&&norm(q).trim().split(/\s+/).every(word=>norm([m.name,m.source,m.category,m.makerworld,m.mw?.profile,...m.tags,...m.versions.flatMap(v=>[v.label,v.meta.material,...v.files.map(f=>f.name)])].join(' ')).includes(word)))
  const compare=[null,(a,b)=>(b.created||'').localeCompare(a.created||''),(a,b)=>a.name.localeCompare(b.name,'fr'),(a,b)=>(version(b).meta.s||0)-(version(a).meta.s||0),(a,b)=>(version(b).meta.g||0)-(version(a).meta.g||0),(a,b)=>count(b.id)-count(a.id)][sort]
  if(compare)models.sort(compare)
  function filter(field,title,values){
    return <label className="field">{title}<select value={ui[field]} onChange={e=>patch({[field]:e.target.value})}><option value="">{field==='status'?'Hors archives':'Tout'}</option>{values.map(v=><option key={v} value={v}>{field==='status'?states[v]:v}</option>)}</select></label>
  }
  return <>
    <div className="headline">
      <h1>Ma collection <span className="total">{models.length}</span></h1>
      <button className="btn primary" onClick={()=>openImport()}><Plus size={20} strokeWidth={2.2}/>Importer</button>
    </div>
    <MakerPanel {...{db,save,notify,installed,focusMaker,watch}} filtered={!!ui.maker}/>
    <div className="tools">
      <label className="searchbox"><Search size={19}/><input ref={search} value={q} type="search" aria-label="Rechercher" placeholder="Rechercher un modèle…" onChange={e=>patch({q:e.target.value})}/>{!q&&<kbd>/</kbd>}</label>
      <button className={'btn filt '+(filters||nFilters?'active':'')} onClick={()=>setFilters(!filters)} aria-expanded={filters}><SlidersHorizontal size={17}/>Filtres {nFilters>0&&<b>{nFilters}</b>}</button>
      <button className={'btn favfilter '+(favorites?'active':'')} aria-pressed={favorites} onClick={()=>patch({favorites:!favorites})}><Heart size={18} fill={favorites?'currentColor':'none'}/>Favoris{favCount>0&&<b>{favCount}</b>}</button>
      <label className="sort"><ArrowDownWideNarrow size={18}/><span>{sorts[sort]}</span><ChevronDown size={16}/><select aria-label="Trier la collection" value={sort} onChange={e=>patch({sort:+e.target.value})}>{sorts.map((t,i)=><option key={t} value={i}>{t}</option>)}</select></label>
      <div className="switch"><button title="Grille" aria-pressed={!list} onClick={()=>patch({list:false})}><LayoutGrid size={18}/></button><button title="Liste" aria-pressed={list} onClick={()=>patch({list:true})}><List size={20}/></button></div>
    </div>
    {filters&&<div className="filterpanel panel">
      <label className="field">Filaments disponibles<select value={ui.availability||''} onChange={e=>patch({availability:e.target.value})}>
        <option value="">Tous les projets</option><option value="any">Au moins une variante</option><option value="original">Couleurs du profil</option>
        <option value="black">En noir</option><option value="white">En blanc</option><option value="incompatible">Profil hors X2D</option><option value="unknown">Données à compléter</option>
      </select></label>
      {filter('category','Catégorie',options(db.models.map(m=>m.category)))}
      {filter('source','Origine',sources)}
      {filter('status','Statut',Object.keys(states))}
      {filter('material','Matière',options(db.models.flatMap(m=>m.versions.map(v=>v.meta.material))))}
      {filter('tag','Étiquette',options(db.models.flatMap(m=>m.tags)))}
      <button className="btn ghost" onClick={clear}><RotateCcw size={16}/>Effacer</button>
    </div>}
    {!models.length&&<div className="panel blank"><FunnelX size={32}/><h2>Aucun modèle trouvé</h2><button className="btn" onClick={clear}>Réinitialiser la recherche</button></div>}
    <div className={'gallery '+(list?'asList':'')}>
      {models.map((m,i)=>{
        const v=version(m),primary=v.files[0],n=m.versions.length
        const spec=modelSpec(m,v)
        return <article className="modelcard" key={m.id}>
          <div className="stage" onClick={()=>openModel(m.id)}>
            <Render item={m} lazy={i>5}/>
            <Status value={m.status}/>
            <button type="button" className={'heart '+(m.favorite?'loved':'')} title={m.favorite?'Retirer des favoris':'Ajouter aux favoris'} aria-pressed={m.favorite} aria-label={'Favori · '+m.name} onClick={e=>{e.stopPropagation();update({...m,favorite:!m.favorite})}}><Heart fill={m.favorite?'currentColor':'none'} size={19}/></button>
            {v.files.some(f=>/\.(3mf|stl|glb)$/i.test(f.name))&&<button className="peek" aria-label={'Vue 3D · '+m.name} onClick={e=>{e.stopPropagation();openModel(m.id,'3d')}}><Box size={17}/>Vue 3D</button>}
          </div>
          <div className="caption">
            <div className="nameRow"><button className="name" onClick={()=>openModel(m.id)}>{m.name}</button>{n>1&&<button title="Comparer les versions" onClick={()=>openModel(m.id,'Versions')} className="versionTag">{/^V\d+/.exec(v.label)?.[0]||n+' versions'}</button>}</div>
            <MiniInfo meta={{...v.meta,g:spec.grams,s:spec.seconds,material:spec.material}}/>
            <MakerResult db={db} spec={spec} onClick={()=>openModel(m.id,'MakerWorld et Etsy')}/>
            <div className="cardMenu">
              <button title={'Options · '+m.name} className="icon" aria-expanded={menu===m.id} onClick={()=>setMenu(menu===m.id?'':m.id)}><Ellipsis size={21}/></button>
              {menu===m.id&&<div className="popover" onClick={()=>setMenu('')}>
                <button onClick={()=>record(m.id,v.id)}>Enregistrer une impression</button>
                <button onClick={()=>openImport(m.id)}>Ajouter une version</button>
                <button onClick={()=>openModel(m.id,'Modifier')}>Modifier la fiche</button>
                {primary&&<button onClick={async()=>{try{download(await read(primary),primary.name)}catch(e){notify(e.message)}}}><Download size={15}/>Télécharger le fichier</button>}
                <button onClick={()=>update(history({...m,status:m.status==='archived'?'todo':'archived'},m.status==='archived'?'Restauration':'Archivage'))}>{m.status==='archived'?'Restaurer':'Archiver'}</button>
              </div>}
            </div>
          </div>
        </article>
      })}
    </div>
    <p className="legend">Durées et quantités estimées au tranchage.</p>
  </>
}
