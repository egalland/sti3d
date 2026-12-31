'use client'
import React,{useEffect,useRef,useState,useEffectEvent,useLayoutEffect} from 'react'
import {Box,ChartNoAxesColumn,Calculator,Settings2,Moon,Sun,Plus,X,LoaderCircle,CloudCheck,Menu,BookOpen,Upload,CloudOff} from 'lucide-react'
import {WorkshopLogo} from './WorkshopLogo.jsx'
import Collection,{Spool} from './Collection'
import {loadDb,persist} from './data'
import {Stock,Record} from './Stock.jsx'
import Stats from './Stats'
import Journal,{JournalSyncPanel,JournalEdit,JournalImport,PlatePreview} from './Journal.jsx'
import {remember} from './journal.js'
import AutoSync from './AutoSync.jsx'
import {revisionKey} from './bambuSchedule.js'
import {MakerBridge} from './MakerWorld.jsx'
import Profit from './Profit.jsx'
import Market from './Market.jsx'
import Gallery from './Gallery.jsx'
import {Store,ListChecks,Factory,ShoppingBasket,GalleryHorizontalEnd} from 'lucide-react'
import Series from './Series.jsx'
import Atelier from './Atelier.jsx'
import Direct,{useDirect} from './Direct.jsx'
import {liveInventory} from './live-x2d.js'
import {versionLabel} from './release.js'
import {mountBridge} from './bridge'
import Detail from './Detail'
import {Import,Preferences} from './Manage'
import './design.css'

const pages=[['collection','Collection',Box],['file','File',ListChecks],['journal','Journal',BookOpen],['galerie','Galerie',GalleryHorizontalEnd],['stats','Statistiques',ChartNoAxesColumn],['stock','Filaments',Spool],['profit','Coûts et rentabilité',Calculator],['etsy','Veille Etsy',Store],['series','À produire en série',Factory],['supplies','Fournitures',ShoppingBasket]]
function PrinterPanel({db,onSnapshot,onRecord}){
  const mount=useRef(null)
  const snapshot=useEffectEvent(onSnapshot)
  const record=useEffectEvent(onRecord)
  const initial=useRef(db)
  useEffect(()=>{
    const source=initial.current
    return mountBridge(mount.current,{saved:source.live,onSnapshot:d=>snapshot(d),onRecord:j=>record(j),recordedIds:[...source.prints,...(source.journal||[])].map(p=>p.jobId).filter(Boolean)})
  },[])
  return <div ref={mount}/>
}
function Modal({wide,close,children}){
  const ref=useRef()
  const dismiss=useEffectEvent(close)
  useEffect(()=>{
    const dialog=ref.current,previous=document.activeElement,old=document.body.style.overflow
    document.body.style.overflow='hidden'
    dialog.querySelector('button')?.focus({preventScroll:true})
    function key(e){
      if(e.key==='Escape'&&!document.fullscreenElement&&!e.defaultPrevented)dismiss()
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
    <div role="dialog" aria-modal="true" aria-label="STI3D" ref={ref} className={'dialog '+(wide?'wide':'')}>
      <button className="icon closer" onClick={close} title="Fermer" aria-label="Fermer"><X size={20}/></button>{children}
    </div>
  </div>
}
export default function Studio(){
  const [doc,setDoc]=useState(null), [busy,setBusy]=useState(false),[error,setError]=useState(''),[offline,setOffline]=useState(false)
  const [page,setPage]=useState('collection'), [modal,setModal]=useState(null),[dark,setDark]=useState(false)
  const [navOpen,openNav]=useState(false)
  const [pieceTag,setPieceTag]=useState('')
  useEffect(()=>{
    if(!navOpen)return
    const close=e=>{if(e.key==='Escape'||e.type==='pointerdown'&&!e.target.closest('.studio-nav'))openNav(false)}
    document.addEventListener('keydown',close);document.addEventListener('pointerdown',close)
    return ()=>{document.removeEventListener('keydown',close);document.removeEventListener('pointerdown',close)}
  },[navOpen])
  const [inventory,setInventory]=useState(null)
  const feed=useDirect(page)
  const currentInventory=liveInventory(feed.current)||inventory
  const [planning,plan]=useState(null)
  const [installed,detected]=useState('')
  const [watch,setWatch]=useState(null)
  const [toast,setToast]=useState(''), [drag,setDrag]=useState(false)
  const [ui,setUI]=useState({q:'',favorites:false,list:false,category:'',status:'',source:'',material:'',tag:'',sort:0})
  const timer=useRef(),cur=useRef(),saving=useRef(false),dialog=useRef(),dragDepth=useRef(0)
  useLayoutEffect(()=>{dialog.current=modal},[modal])
  function notify(message){setToast(message);clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(''),4100)}
  function replace(result){cur.current=result;setDoc(result);setOffline(false);setError('')}
  async function refresh(initial=false){
    if(saving.current||(!initial&&(dialog.current||document.hidden||document.activeElement?.closest('form'))))return
    const before=cur.current
    try{
      let data=await loadDb(initial?'':'?after='+(before?.rev||0))
      if(before!==cur.current||saving.current)return
      if(data?.pendingStudioImport && initial && !before){
        // A concurrent tab may already have saved the same update. In that case
        // reload its revision, never overwrite it with an older snapshot.
        saving.current=true
        try {data={db:data.db,rev:await persist(data.db,data.rev)}}
        catch {data=await loadDb();if(data?.pendingStudioImport)notify("Le relevé Bambu est chargé. Sa sauvegarde reste à confirmer.")}
        finally {saving.current=false}
      }
      if(data&&(initial||(!dialog.current&&data.rev>(before?.rev??0))))replace(data)
      setOffline(false)
    }catch(e){if(!before)setError(e.message);setOffline(true)}
  }
  const refreshPage=useEffectEvent(refresh)
  useEffect(()=>{
    let active=true
    queueMicrotask(()=>{
      if(!active)return
      refreshPage(true)
      setDark(localStorage.getItem('strate-theme')==='dark')
      route()
    })
    const focus=()=>refreshPage()
    const changed=e=>{
      if(e.key===revisionKey&&Number(e.newValue)>(cur.current?.rev||0))refreshPage()
    }
    window.addEventListener('storage',changed)
    window.addEventListener('focus',focus)
    window.addEventListener('online',focus)
    document.addEventListener('visibilitychange',focus)
    function route(){const hash=location.hash.slice(1);setPage([...pages.map(p=>p[0]),'printer','maker-sync'].includes(hash)?hash:'collection');setModal(null);window.scrollTo(0,0)}
    window.addEventListener('hashchange',route)
    return ()=>{
      active=false
      window.removeEventListener('storage',changed)
      window.removeEventListener('focus',focus)
      window.removeEventListener('online',focus)
      document.removeEventListener('visibilitychange',focus)
      window.removeEventListener('hashchange',route)
    }
  },[])
  useEffect(()=>{
    const frequent=['journal','printer','stock','galerie'].includes(page)
    if(cur.current&&frequent)refreshPage()
    const interval=setInterval(()=>refreshPage(),frequent?12000:30000)
    return ()=>clearInterval(interval)
  },[page])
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
  const previewPlate=(row,image,video=false)=>setModal({kind:'preview',row,image,video})
  const planModel=(m,v)=>{close();plan({m,v});location.hash='file'}
  const ctx={db,save,notify,update,close,openModel,openImport,record,editJournal,importJournal,previewPlate,planModel}
  const low=db?.spools.filter(s=>!s.archived&&!s.incoming&&s.remaining!=null&&s.remaining<=db.settings.low).length||0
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
  if(!db)return <main className="loading"><WorkshopLogo/>{error?<><p>{error}</p><button className="btn" onClick={()=>refresh(true)}>Réessayer</button></>:<LoaderCircle className="spin"/>}</main>
  // An inactive receiver only needs the vault and the authenticated transfer
  // bridge. Opening it must not start a Bambu history sync or fetch every cover.
  if(page==='maker-sync')return <main className="loading">
    <WorkshopLogo/>
    <p role="status">{toast||'Synchronisation de la collection MakerWorld'}</p>
    <a className="btn" href="#collection">Voir ma collection</a>
    <MakerBridge {...{db,save,notify,saving,dialog,modal,detected,setWatch}}/>
  </main>
  return <>
    <header className="top studio-nav"><div className="wrap topInner">
      <a className="brand" href="#collection" onClick={()=>openNav(false)}><WorkshopLogo/><span title="Version du site" className="dx-version">{versionLabel}</span></a>
      <nav id="studio-links" className={navOpen?'is-open':''} aria-label="Navigation principale">
        {pages.map(([key,title,Icon])=><a key={key} href={'#'+key} aria-label={key==='profit'?title:undefined} aria-current={page===key?'page':undefined} onClick={()=>openNav(false)}>
          <Icon size={18}/>{key==='profit'?'Coûts':title}{key==='stock'&&low>0&&<em>{low}</em>}
        </a>)}
      </nav>
      <div className="utilities">
        <a className={'machine '+(page==='printer'?'current':'')} href="#printer" onClick={()=>openNav(false)} aria-label="Suivi X2D" title={'Suivi X2D · '+(feed.loading?'Vérification…':feed.short)}><i className={'dx-led '+(feed.current?'dx-on':'')}/><span>X2D<span className="nav-combo"> Combo</span></span></a>
        <span className="vr"/>
        <button className="icon" title={dark?'Mode clair':'Mode sombre'} onClick={()=>{localStorage.setItem('strate-theme',dark?'light':'dark');setDark(!dark)}}>{dark?<Sun/>:<Moon/>}</button>
        <button className="icon" title="Réglages et sauvegardes" onClick={()=>{openNav(false);settings()}}><Settings2/></button>
        <button className="icon menu-toggle" aria-label={navOpen?'Fermer le menu':'Ouvrir le menu'} aria-expanded={navOpen} aria-controls="studio-links" onClick={()=>openNav(!navOpen)}>{navOpen?<X/>:<Menu/>}</button>
      </div>
    </div></header>
    <main className={"wrap main studio-page page-"+page}>
      {offline&&<div className="warning"><CloudOff size={17}/>Synchronisation interrompue.<button className="btn" onClick={()=>refresh(true)}>Recharger</button></div>}
      {!['collection','file','stock','journal','galerie'].includes(page)&&<div className="headline"><h1>{page==='printer'?'Imprimante':pages.find(p=>p[0]===page)?.[1]}</h1>{['stats','printer'].includes(page)&&<button className="btn primary" onClick={()=>record()}><Plus size={19}/>Impression</button>}</div>}
      {page==='printer'&&<Direct feed={feed}/>}
      <JournalSyncPanel page={page}><AutoSync {...{db,save,page,cur,saving,dialog,replace,notify,setInventory,installed}}/></JournalSyncPanel>
      <MakerBridge {...{db,save,notify,saving,dialog,modal,detected,setWatch}}/>
      {page==='collection'&&<Collection {...ctx} watch={watch} installed={installed} ui={ui} setUI={setUI}/>}
      {page==='file'&&<Atelier {...ctx} feed={feed} inventory={currentInventory} planning={planning} consume={()=>plan(null)}/>}
      {page==='journal'&&<Journal {...ctx} tag={pieceTag} setTag={setPieceTag} settings={settings}/>}
      {page==='galerie'&&<Gallery {...ctx} tag={pieceTag} setTag={setPieceTag}/>}
      {page==='stats'&&<Stats db={db} openModel={openModel} onRecord={()=>record()} onSettings={settings}/>}
      {page==='stock'&&<Stock {...ctx} inventory={currentInventory||db.live} feed={feed} dark={dark}/>}
      {page==='profit'&&<Profit {...ctx}/>}
      {page==='etsy'&&<Market {...ctx}/>}
      {['series','supplies'].includes(page)&&<Series db={db} supplies={page==='supplies'}/>}
      {page==='printer'&&<details className="dx-legacy"><summary>Importer un ancien relevé local</summary><PrinterPanel db={db} onSnapshot={async live=>{if(dialog.current||!await save(remember(db,live)))throw Error("Non enregistré")}} onRecord={job=>record(undefined,undefined,undefined,job)}/></details>}
      <footer><span><img src="/favicon.svg?sti3d" alt="" width="19" height="19"/> STI3D · {versionLabel}</span><button onClick={settings}>{busy?<LoaderCircle className="spin" size={16}/>:offline?<CloudOff size={16}/>:<CloudCheck size={16}/>}{busy?'Enregistrement…':offline?'Synchronisation interrompue':'Espace privé'}</button></footer>
    </main>
    {modal&&<Modal key={modal.kind} close={close} wide={modal.kind==='detail'}>
      {modal.kind==='detail'&&<Detail {...ctx} model={db.models.find(m=>m.id===modal.id)} initial={modal.tab}/>}
      {modal.kind==='import'&&<Import {...ctx} target={modal.modelId} files={modal.files} onDone={()=>{setUI(u=>({...u,maker:false,availability:'',q:'',favorites:false,category:'',status:'',source:'',material:'',tag:''}));location.hash='collection';close()}}/>}
      {modal.kind==='settings'&&<Preferences {...ctx} rev={doc.rev}/>}
      {modal.kind==='preview'&&<PlatePreview row={modal.row} image={modal.image} video={modal.video}/>}
      {modal.kind==='entry'&&<JournalEdit {...ctx} row={modal.row}/>}
      {modal.kind==='csv'&&<JournalImport {...ctx} file={modal.file}/>}
      {modal.kind==='record'&&<Record {...ctx} {...modal}/>}
    </Modal>}
    {drag&&<div className="shade drop"><Upload size={44}/>Dépose tes fichiers ici</div>}
    {toast&&<div role="status" className="toast">{toast}</div>}
  </>
}
