"use client";
import React,{useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,BookOpen,Box,Boxes,Check,ChevronDown,CirclePlay,Eye,Focus,Hand,Image,Layers,LoaderCircle,Maximize2,Minimize2,Minus,MousePointer2,Orbit,PanelRight,Plus,RotateCcw,RotateCw,Search,Upload,X} from "lucide-react";
import {fileUrl,fmt,hash,read,storeFile} from "./data.js";
import {galleryData,inspectPiece,printList,readPack} from "./gallery.js";
import "./gallery.css";
import {PieceActions,TagFilter} from "./PieceTools.jsx";
import {articleScene} from "./gallery/articles.js";
import {tags} from "./pieceBook.js";

const sources={custom:"Fichier associé",linked:"Modèle de la collection",paths:"Reconstitution du G-code",probable:"Projet probable",project:"Projet d’origine",picture:"Aperçu seul"};
const date=r=>[r.date.split("-").reverse().join("/"),r.time].filter(Boolean).join(" · ");
const normalize=s=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
function Tool({icon:Icon,name,children,...rest}){
  return <button type="button" aria-label={name} title={name} {...rest}><Icon size={17} strokeWidth={1.85}/>{children}</button>;
}
function Details({piece,engine,solo,previewPlate,associate,db,book,save,notify}){
  const {article,number,dims,mesh}=piece;
  const {pieces,origins}=article;
  const [chosen,pick]=useState(null);
  const print=origins.find(o=>o.key===chosen)||piece.print;
  const {row,image,source}=print;
  const step=i=>engine.current.focus(pieces[(number-1+i+pieces.length)%pieces.length]);
  return <div className="gal-detail">
    <div><b title={article.title}>{article.title}</b><Tool icon={X} name="Désélectionner" onClick={()=>engine.current.choose(null)}/></div>
    {origins.length>1&&<select aria-label="Plateau d’origine" value={print.key} onChange={e=>pick(e.target.value)}>
      {origins.map(o=><option key={o.key} value={o.key}>{date(o.row)} · {o.row.plate?"Plateau "+o.row.plate+" · ":""}{o.row.title}</option>)}
    </select>}
    <small>{date(row)} · {sources[source]}{print.imported&&" · Import automatique"}</small>
    {print.error&&<small>Lecture 3D impossible</small>}
    {print.captureError&&<small>Capture du PC indisponible</small>}
    {piece.shared&&<small>Plateau partagé · séparation dans le journal uniquement</small>}
    {piece.components&&<small>{piece.components} éléments côte à côte · dimensions d’ensemble</small>}
    {mesh&&<strong>{dims.map(d=>fmt(d,1)).join(" × ")} mm</strong>}
    {pieces.length>1&&<div className="gal-step">
      <Tool icon={ArrowLeft} name="Pièce précédente" onClick={()=>step(-1)}/>
      Pièce {number} sur {pieces.length}
      <Tool icon={ArrowRight} name="Pièce suivante" onClick={()=>step(1)}/>
    </div>}
    <PieceActions {...{db,save,notify,book,print}} items={[article]}/>
    <div className="gal-act">
      <Tool icon={Focus} name="Cadrer la pièce" onClick={()=>engine.current.focus(piece)}/>
      <Tool icon={Eye} name={solo?"Revenir dans la pièce":"Isoler cet objet"} aria-pressed={solo} onClick={()=>engine.current.isolate()}/>
      <Tool icon={RotateCw} name={solo?"Tourner la vue":"Faire pivoter de 45°"} onClick={()=>engine.current.rotate()}/>
      {image&&<Tool icon={Image} name="Voir l’aperçu" onClick={()=>previewPlate(row,image)}/>}
      {row.timelapse&&<Tool icon={CirclePlay} name="Voir le timelapse" onClick={()=>previewPlate(row,image,true)}/>}
      <Tool icon={Upload} name="Associer un modèle à cette impression" onClick={()=>associate(print)}>{!mesh&&"Associer"}</Tool>
    </div>
  </div>;
}

export default function Gallery({db,save,notify,previewPlate,tag,setTag}){
  const canvas=useRef(),engine=useRef(),tip=useRef(),scale=useRef(),bundle=useRef(),one=useRef(),target=useRef();
  const [data,setData]=useState(null),[count,progress]=useState(0),[selected,select]=useState(null),[solo,setSolo]=useState(false);
  const [mode,setMode]=useState("auto"),[expand,full]=useState(false),[list,show]=useState(()=>window.innerWidth>1100);
  const [query,search]=useState(""),[pending,confirm]=useState(null),[busy,working]=useState(""),[error,fail]=useState(""),[revision,retry]=useState(0);
  const bookState=useRef(db);bookState.current=db;
  const raw=useRef(), sceneId=useRef(), sceneData=useRef();
  const [edited,change]=useState(false),[proposal,offer]=useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/atelier/galerie",{signal:controller.signal})
      .then(r=>r.ok?r.json():null).then(entry=>offer(entry?.file||null)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  // A new machine observation alone should not return the visitor to the entrance.
  const signature=JSON.stringify([db.galleryPack?.hash,printList(db).map(({row,key,image,custom,linked})=>
    [key,row.date,row.time,row.title,row.timelapse?.hash,image?.hash,custom?.hash,linked?.hash]),db.galleryFiles,db.galleryAuto]);
  const structure=JSON.stringify([Object.entries(db.pieceBook?.plates||{}).filter(([,p])=>p.parts).map(([k,p])=>[k,p.mode,p.parts.length]),
    db.pieceBook?.groups.map(g=>[g.id,g.refs])||[],tag,tag?db.pieceBook:null]);
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    let mounted;
    const cacheKey=JSON.stringify([signature,revision]);
    const old=sceneId.current;
    select(null);setData(null);progress(0);setSolo(false);fail("");setMode("auto");
    const fresh=raw.current?.key===cacheKey;
    Promise.all([import("./gallery/scene.js"),fresh?raw.current.data:galleryData(db,n=>{if(!signal.aborted)progress(n)},signal)]).then(([module,models])=>{
      if(signal.aborted)return;
      raw.current={key:cacheKey,data:models};
      const result=articleScene(bookState.current,models,tag);
      sceneData.current=result;
      if(result.pieces.length)mounted=engine.current=module.mountGallery(canvas.current,result,{
        select(p){sceneId.current=p?{id:p.id,key:p.print.key}:null;select(p?.id||null)},
        solo:setSolo,notify,edited:change,
        hover(p,x,y){
          const el=tip.current;el.hidden=!p;
          if(!p)return;
          const active=sceneData.current.pieces.find(v=>v.id===p.id)||p;
          el.textContent=active.article.title+(active.article.pieces.length>1?" · "+active.number+"/"+active.article.pieces.length:"");
          el.style.left=Math.max(8,Math.min(x+15,canvas.current.clientWidth-el.offsetWidth-8))+"px";
          el.style.top=Math.max(8,y-42)+"px";
        },
        scale(mm,w){
          const el=scale.current;
          el.style.width=w+"px";el.textContent=mm>=1000?fmt(mm/1000,1)+" m":mm+" mm";
        }
      });
      setData(result);
      const next=old&&(result.pieces.find(p=>p.id===old.id)||result.pieces.find(p=>p.article.origins.some(o=>o.key===old.key)));
      if(next)mounted.focus(next,false);
      else sceneId.current=null;
    }).catch(()=>{if(!signal.aborted)fail("La galerie n’a pas pu être chargée.")});
    return ()=>{controller.abort();mounted?.destroy();engine.current=null};
  },[signature,revision,structure]);
  // Renaming and tagging leave the camera and local layout alone.
  const labels=JSON.stringify(db.pieceBook);
  useEffect(()=>{
    if(!data||!engine.current||!raw.current||tag)return;
    const result=articleScene(db,raw.current.data);
    sceneData.current=result;setData(result);
  },[labels]);
  useEffect(()=>{
    const onKey=e=>{if(e.key==="Escape"&&!e.defaultPrevented&&!document.querySelector("dialog[open]")){if(pending)confirm(null);else full(false)}};
    document.addEventListener("keydown",onKey);
    return ()=>document.removeEventListener("keydown",onKey);
  },[pending]);
  const piece=data?.pieces.find(p=>p.id===selected);
  const active=!!data?.pieces.length;
  const pictures=data?.pieces.filter(p=>!p.mesh).length||0;
  const filtered=data?.articles.filter(a=>normalize([a.title,tags[a.tag],...a.origins.map(o=>o.row.title+" "+date(o.row))].join(" ")).includes(normalize(query.trim())));
  const associate=print=>{target.current=print;one.current.click()};
  async function fromPC(){
    if(window.innerWidth<=1000)show(false);
    working("Vérification des modèles du PC…");
    try{
      const file=await read(proposal);
      if(await hash(file)!==proposal.hash)throw Error();
      await propose(file,proposal);
    }catch{notify("Archive du PC indisponible ou invalide.")}
    finally{working("")}
  }
  async function propose(file,descriptor){
    const {items}=await readPack(file,true);
    const matches=printList(db,items).filter(p=>p.project);
    if(!matches.length)throw Error();
    const parts=matches.reduce((n,p)=>n+p.project.pieces.length,0);
    confirm({file:new File([file],"galerie.zip",{type:"application/zip"}),pack:true,descriptor,
      message:(db.galleryPack?"Remplacer l’archive actuelle par ":"Charger ")+parts+" objets correspondant à "+matches.length+" impressions dans la galerie privée ?"});
  }
  async function load(e,pack){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    working("Vérification du fichier…");
    try{
      if(pack){await propose(file)}else{
        const {dims}=await inspectPiece(file);
        confirm({file,print:target.current,message:"Associer ce modèle ("+dims.map(d=>fmt(d,1)).join(" × ")+" mm) à l’impression « "+target.current.row.title+" » ?"});
      }
    }catch{notify(pack?"Archive ZIP de galerie invalide ou sans correspondance.":"Modèle illisible. Choisis un STL, un GLB ou un projet 3MF non tranché.")}
    finally{working("")}
  }
  async function accept(){
    if(pending.reset){engine.current.reset();confirm(null);return}
    working("Enregistrement privé…");
    try{
      const file=pending.descriptor||await storeFile(pending.file);
      const next=pending.pack?{...db,galleryPack:file}:{...db,galleryFiles:{...db.galleryFiles,[pending.print.key]:file}};
      if(await save(next)){confirm(null);notify("Modèles enregistrés dans la galerie.")}
    }catch(e){notify(e.message)}
    finally{working("")}
  }
  const details=piece&&<Details key={piece.id} {...{piece,engine,solo,previewPlate,associate,db,book:data.book,save,notify}}/>;
  const pick=p=>{
    engine.current.focus(p.pieces[0]);
    if(window.innerWidth<=1000)show(false);
  };
  return <section className={"gal"+(expand?" gal-max":"")}>
    <input hidden ref={bundle} type="file" accept=".zip" onChange={e=>load(e,true)}/>
    <input hidden ref={one} type="file" accept=".glb,.3mf,.stl" onChange={e=>load(e,false)}/>
    <div className="gal-head">
      <h1>Galerie 3D</h1>
      {data&&<div className="gal-count">{tag?null:<>{data.prints.length} impressions <span>·</span> </>}{(tag||data.articles.length!==data.prints.length)&&<>{data.articles.length} pièce{data.articles.length!==1?"s":""} <span>·</span> </>}{data.pieces.length-pictures} objet{data.pieces.length-pictures!==1?"s":""} 3D {!!pictures&&<><span>·</span> {pictures} en image</>}</div>}
      <div className="gal-links">
        <TagFilter value={tag} onChange={setTag}/>
        <a className="btn" href="#journal" aria-label="Retour au journal"><BookOpen size={16}/><span>Journal</span></a>
        <Tool className="btn" icon={PanelRight} name="Liste des impressions" aria-pressed={list} onClick={()=>show(!list)}><span>Liste</span></Tool>
        <Tool className="btn" icon={expand?Minimize2:Maximize2} name={expand?"Réduire":"Plein écran"} onClick={()=>full(!expand)}/>
      </div>
    </div>
    <div className="gal-stage">
      <div className="gal-view">
        <canvas ref={canvas} style={{visibility:active?"visible":"hidden"}} tabIndex={active?0:-1} aria-label="Pièce interactive. Glisse un objet pour le déplacer ou le fond pour tourner. Les flèches déplacent la sélection. R pour pivoter. Zéro pour tout voir."/>
        <div className="gal-tip" ref={tip} hidden/>
        <div className="gal-scale" ref={scale} hidden={!active}/>
        {active&&<>
          <div className="gal-camera gal-float">
            <Tool icon={Boxes} name="Vue d’ensemble" onClick={()=>engine.current.overview()}><span>Ensemble</span></Tool>
            <Tool icon={Layers} name="Vue du dessus" onClick={()=>engine.current.overview(true)}><span>Dessus</span></Tool>
            {solo&&<Tool icon={ArrowLeft} name="Quitter le mode isolé" onClick={()=>engine.current.isolate()}>Retour</Tool>}
          </div>
          <div className="gal-zoom gal-float">
            <Tool icon={Plus} name="Zoom avant" onClick={()=>engine.current.zoom(.72)}/>
            <Tool icon={Minus} name="Zoom arrière" onClick={()=>engine.current.zoom(1.39)}/>
          </div>
          {!solo&&<div className="gal-modes gal-float">
            {[[MousePointer2,"auto","Déplacer les objets ou tourner sur le fond"],[Orbit,"orbit","Tourner la caméra"],[Hand,"pan","Déplacer la caméra"]].map(([icon,m,name])=>
              <Tool key={m} icon={icon} name={name} aria-pressed={mode===m} onClick={()=>{engine.current.mode(m);setMode(m)}}/>)}
          </div>}
        </>}
        {!list&&details}
        {(!active||busy||pending)&&<div className="gal-status" role="status">
          {busy?<><LoaderCircle className="spin"/>{busy}</>:pending?<div className="gal-question">
            <p>{pending.message}</p><button className="btn" onClick={()=>confirm(null)}>Annuler</button>
            <button className="btn primary" onClick={accept}>{pending.reset?"Ranger":"Confirmer"}</button></div>:
            error?<>{error}<button className="btn" onClick={()=>retry(revision+1)}>Réessayer</button></>:
            !data?<><LoaderCircle className="spin"/>Installation des objets… {count||""}</>:tag?<div className="gal-empty">Aucune pièce avec ce filtre.<button type="button" className="btn" onClick={()=>setTag("")}>Voir toutes les pièces</button></div>:<>Les impressions réussies apparaîtront ici.</>}
        </div>}
      </div>
      {list&&<aside className="gal-index" aria-label="Liste des impressions">
        <div className="gal-search"><Search size={17}/><input aria-label="Rechercher une impression" placeholder="Nom ou date" value={query} onChange={e=>search(e.target.value)}/>
          <Tool icon={X} name="Fermer la liste" onClick={()=>show(false)}/></div>
        {details}
        <div className="gal-results">
          {filtered?.map(p=><button key={p.id} aria-pressed={piece?.article.id===p.id} onClick={()=>pick(p)} title={p.title}>
            {p.image?<img src={fileUrl(p.image)} loading="lazy" alt=""/>:<Box size={22}/>}
            <span><b>{p.title}</b><small>{date(p.row)} · {p.group?p.members.length+" éléments":!p.pieces[0].mesh?"Image":p.pieces.length+" en 3D"}{p.tag&&" · "+tags[p.tag]}</small></span>
          </button>)}
          {filtered?.length===0&&<small>Aucune pièce</small>}
        </div>
      </aside>}
    </div>
    <div className="gal-caption">
      <span className="gal-mouse">Glisse un objet pour le déplacer · Glisse le fond pour tourner · Molette pour zoomer · Double-clic pour cadrer</span>
      <span className="gal-touch">Fais glisser pour déplacer ou tourner · Pince pour zoomer</span>
      {edited&&<span className="gal-local"><Check size={14}/>Positions sur cet appareil</span>}
      <div>
        <Tool icon={RotateCcw} name="Ranger les objets" disabled={!active} onClick={()=>{show(window.innerWidth>1000&&list);confirm({reset:true,message:"Remettre tous les objets à leur place de départ sur cet appareil ?"})}}>Ranger</Tool>
        {proposal&&db.galleryPack?.hash!==proposal.hash&&<Tool icon={Boxes} name="Vérifier les modèles du PC" disabled={!!busy} onClick={fromPC}>Modèles du PC</Tool>}
        <Tool icon={Upload} name="Importer une archive de galerie" disabled={!!busy} onClick={()=>{if(window.innerWidth<=1000)show(false);bundle.current.click()}}>Importer</Tool>
      </div>
    </div>
    {data?.warning&&<div role="alert">{data.warning} <button onClick={()=>retry(revision+1)}>Réessayer</button></div>}
    <details className="gal-info"><summary><ChevronDown size={16}/>Échelle et modèles</summary>
      <p>Choisis Organiser pour séparer les éléments d’un plateau, les nommer ou rassembler plusieurs impressions. Les groupes se déplacent ensemble. Leurs éléments sont présentés côte à côte, sans simuler l’assemblage. Les tags sont partagés avec le Journal.</p>
      <p>Les objets partagent la même échelle en millimètres. Les modèles optimisés peuvent simplifier des détails et les couleurs du projet peuvent différer du filament utilisé. Les reconstitutions et les correspondances probables sont signalées à la sélection.</p>
      <p>Le relais du PC ajoute les impressions réussies dès qu’il retrouve le plateau. Il utilise le projet d’origine ou reconstitue la forme à partir du tranchage. Sans modèle disponible, une vignette sans échelle représente l’impression. Sélectionne-la pour associer un fichier STL, GLB ou 3MF d’un seul plateau. Les déplacements restent sur cet appareil et ne changent ni le projet ni le stock.</p>
    </details>
  </section>;
}
