'use client'
import React,{useEffect,useRef,useState} from 'react'
import {Box,ChartNoAxesColumn,Calculator,Printer,Settings2,Moon,Sun,Plus,X,LoaderCircle,CloudCheck,Settings,Layers3,Menu,BookOpen,Upload,ChevronRight,CloudOff,RefreshCw} from 'lucide-react'
import Collection,{Spool,version} from './Collection'
import {loadDb,persist,history,defaults} from './data'
import {Stock,Record} from './Stock.jsx'
import Stats from './Stats'
import Journal,{JournalEdit,JournalImport} from './Journal.jsx'
import {remember} from './journal.js'
import Profit from './Profit.jsx'
import {mountBridge} from './bridge'
import Detail from './Detail'
import {Import,Preferences} from './Manage'

const pages=[['collection','Collection',Box],['journal','Journal',BookOpen],['stats','Statistiques',ChartNoAxesColumn],['stock','Filaments',Spool],['profit','Rentabilité',Calculator]]
function PrinterPanel({db,onSnapshot,onRecord}){
  const mount=useRef(null)
  const actions=useRef();actions.current={onSnapshot,onRecord}
  useEffect(()=>mountBridge(mount.current,{saved:db.live,onSnapshot:d=>actions.current.onSnapshot(d),onRecord:j=>actions.current.onRecord(j),recordedIds:[...db.prints,...(db.journal||[])].map(p=>p.jobId).filter(Boolean)}),[])
  return <div ref={mount}/>
}
function Modal({wide,close,children}){
  const ref=useRef()
  useEffect(()=>{
    const dialog=ref.current,previous=document.activeElement,old=document.body.style.overflow
    document.body.style.overflow='hidden'
    dialog.querySelector('button')?.focus({preventScroll:true})
    function key(e){
      if(e.key==='Escape'&&!document.fullscreenElement&&!e.defaultPrevented)close()
      if(e.key!=='Tab')return
      const items=Array.from(dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]')).filter(el=>el.offsetParent)
      const first=items[0],last=items.at(-1)
      if(e.shiftKey&&document.activeElement===first){last?.focus();e.preventDefault()}
      else if(!e.shiftKey&&document.activeElement===last){first?.focus();e.preventDefault()}
    }
    document.addEventListener('keydown',key)
    return ()=>{document.body.style.overflow=old;document.removeEventListener('keydown',key);previous?.focus({preventScroll:true})}
  },[])
  return <div className="shade" onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div role="dialog" aria-modal="true" aria-label="Strate 3D" ref={ref} className={'dialog '+(wide?'wide':'')}>
      <button className="icon closer" onClick={close} title="Fermer" aria-label="Fermer"><X size={20}/></button>{children}
    </div>
  </div>
}
export default function Studio(){
  const [doc,setDoc]=useState(null), [busy,setBusy]=useState(false),[error,setError]=useState(''),[offline,setOffline]=useState(false)
  const [page,setPage]=useState('collection'), [modal,setModal]=useState(null),[dark,setDark]=useState(false)
  const [toast,setToast]=useState(''), [drag,setDrag]=useState(false)
  const [ui,setUI]=useState({q:'',favorites:false,list:false,category:'',status:'',source:'',material:'',tag:'',sort:0})
  const timer=useRef(),cur=useRef(),saving=useRef(false),dialog=useRef(),dragDepth=useRef(0)
  dialog.current=modal
  function notify(message){setToast(message);clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(''),4100)}
  function replace(result){cur.current=result;setDoc(result);setOffline(false);setError('')}
  async function refresh(initial=false){
    if(saving.current||(!initial&&(dialog.current||document.hidden||document.activeElement?.closest('form'))))return
    const before=cur.current
    try{
      const data=await loadDb(initial?'':'?after='+(before?.rev||0))
      if(before!==cur.current||saving.current)return
      if(data&&(initial||(!dialog.current&&data.rev>(before?.rev??0))))replace(data)
      setOffline(false)
    }catch(e){if(!before)setError(e.message);setOffline(true)}
  }
  useEffect(()=>{
    refresh(true)
    setDark(localStorage.getItem('strate-theme')==='dark')
    const focus=()=>refresh(),interval=setInterval(focus,30000)
    window.addEventListener('focus',focus)
    function route(){const hash=location.hash.slice(1);setPage([...pages.map(p=>p[0]),'printer'].includes(hash)?hash:'collection');setModal(null);window.scrollTo(0,0)}
    route();window.addEventListener('hashchange',route)
    return ()=>{clearInterval(interval);window.removeEventListener('focus',focus);window.removeEventListener('hashchange',route)}
  },[])
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light'},[dark])
  const db=doc?.db
  async function save(next){
    if(saving.current||doc!==cur.current){notify('Une mise à jour est en cours. Réessaie dans un instant.');return false}
    saving.current=true;setBusy(true)
    try{
      const rev=await persist(next,doc.rev)
      replace({db:next,rev});return true
    }catch(e){notify(e.message);setOffline(true);return false}
    finally{saving.current=false;setBusy(false)}
  }
  const close=()=>setModal(null)
  const update=m=>save({...db,models:db.models.map(a=>a.id===m.id?m:a)})
  const openModel=(id,tab)=>setModal({kind:'detail',id,tab})
  const openImport=(modelId,files)=>setModal({kind:'import',modelId,files})
  const record=(modelId,versionId,editId,job)=>setModal({kind:'record',modelId,versionId,editId,job})
  const settings=()=>setModal({kind:'settings'})
  const editJournal=row=>setModal({kind:'entry',row})
  const importJournal=file=>setModal({kind:'csv',file})
  const ctx={db,save,notify,update,close,openModel,openImport,record,editJournal,importJournal}
  const low=db?.spools.filter(s=>!s.archived&&s.remaining<=db.settings.low).length||0
  useEffect(()=>{
    const over=e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()}
    const enter=e=>{if(e.dataTransfer?.types.includes('Files')&&db&&!modal){dragDepth.current++;setDrag(true)}}
    const leave=()=>{if(--dragDepth.current<=0){setDrag(false);dragDepth.current=0}}
    function drop(e){
      if(!e.dataTransfer?.files.length)return
      e.preventDefault();dragDepth.current=0;setDrag(false)
      if(db&&!modal){
        const files=[...e.dataTransfer.files]
        if(files.length===1 && /\.csv$/i.test(files[0].name))importJournal(files[0])
        else openImport(null,files)
      }
    }
    const events={dragenter:enter,dragleave:leave,dragover:over,drop}
    for(const [name,fn] of Object.entries(events))window.addEventListener(name,fn)
    return ()=>{for(const [name,fn] of Object.entries(events))window.removeEventListener(name,fn)}
  },[db,modal])
  if(!db)return <main className="loading"><img src="/favicon.svg" width="48" height="48" alt=""/><h2>Strate 3D</h2>{error?<><p>{error}</p><button className="btn" onClick={()=>refresh(true)}>Réessayer</button></>:<LoaderCircle className="spin"/>}</main>
  return <>
    <header className="top"><div className="wrap topInner">
      <a className="brand" href="#collection"><img src="/favicon.svg" alt="" width="34" height="34"/>Strate <b>3D</b></a>
      <nav>{pages.map(([key,title,Icon])=><a key={key} href={'#'+key} aria-current={page===key?'page':undefined}><Icon size={18}/>{title}{key==='stock'&&low>0&&<em>{low}</em>}</a>)}</nav>
      <div className="utilities">
        <a className={'machine '+(page==='printer'?'current':'')} href="#printer" title="Imprimante et suivi local"><Printer size={18}/><span>X2D Combo</span></a>
        <span className="vr"/>
        <button className="icon" title={dark?'Mode clair':'Mode sombre'} onClick={()=>{localStorage.setItem('strate-theme',dark?'light':'dark');setDark(!dark)}}>{dark?<Sun/>:<Moon/>}</button>
        <button className="icon" title="Réglages et sauvegardes" onClick={settings}><Settings/></button>
      </div>
    </div></header>
    <main className="wrap main">
      {offline&&<div className="warning"><CloudOff size={17}/>Synchronisation interrompue.<button className="btn" onClick={()=>refresh(true)}>Recharger</button></div>}
      {page!=='collection'&&<div className="headline"><h1>{page==='printer'?'Imprimante':pages.find(p=>p[0]===page)?.[1]}</h1>{['stats','printer'].includes(page)&&<button className="btn primary" onClick={()=>record()}><Plus size={19}/>Impression</button>}</div>}
      {page==='collection'&&<Collection {...ctx} ui={ui} setUI={setUI}/>}
      {page==='journal'&&<Journal {...ctx} settings={settings}/>}
      {page==='stats'&&<Stats db={db} openModel={openModel} onRecord={()=>record()} onSettings={settings}/>}
      {page==='stock'&&<Stock {...ctx}/>}
      {page==='profit'&&<Profit {...ctx}/>}
      {page==='printer'&&<PrinterPanel db={db} onSnapshot={async live=>{if(dialog.current||!await save(remember(db,live)))throw Error("Non enregistré")}} onRecord={job=>record(undefined,undefined,undefined,job)}/>}
      <footer><span><Layers3 size={15}/> Strate 3D</span><button onClick={settings}>{busy?<LoaderCircle className="spin" size={16}/>:offline?<CloudOff size={16}/>:<CloudCheck size={16}/>}{busy?'Enregistrement…':offline?'Synchronisation interrompue':'Espace privé'}</button></footer>
    </main>
    {modal&&<Modal key={modal.kind} close={close} wide={modal.kind==='detail'}>
      {modal.kind==='detail'&&<Detail {...ctx} model={db.models.find(m=>m.id===modal.id)} initial={modal.tab}/>}
      {modal.kind==='import'&&<Import {...ctx} target={modal.modelId} files={modal.files} onDone={()=>{setUI(u=>({...u,q:'',favorites:false,category:'',status:'',source:'',material:'',tag:''}));location.hash='collection';close()}}/>}
      {modal.kind==='settings'&&<Preferences {...ctx} rev={doc.rev}/>}
      {modal.kind==='entry'&&<JournalEdit {...ctx} row={modal.row}/>}
      {modal.kind==='csv'&&<JournalImport {...ctx} file={modal.file}/>}
      {modal.kind==='record'&&<Record {...ctx} {...modal}/>}
    </Modal>}
    {drag&&<div className="shade drop"><Upload size={44}/>Dépose tes fichiers ici</div>}
    {toast&&<div role="status" className="toast">{toast}</div>}
  </>
}
