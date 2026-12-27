"use client";
import React,{useEffect,useRef,useLayoutEffect,useState} from "react";
import {Plus,Minus,Maximize2,Minimize2,RotateCcw,Move3d,X,Box,ChevronRight,ChevronLeft,LoaderCircle,History,Pencil,ArrowUpRight,AlertCircle,Layers3,Printer,ArrowLeft} from "lucide-react";
import {brand,percent,weight,mass,presetName,rackPage,support,volume} from "./layout.js";
import {phases} from "../live-x2d.js";
import "./workshop.css";

const formatTime=t=>Number.isFinite(Date.parse(t))?new Date(t).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Paris"}):"heure inconnue";
const fillText=n=>n==null?"—":Math.round(n)+" %";
const dot=c=><i style={{"--swatch":c}} className="ws-swatch"/>;
const actual=item=>item.mismatch?item.signal?.material||"Signal X2D":item.spool?.material||item.signal?.material||"Emplacement libre";
const name=item=>item.mismatch?"Signal X2D":item.spool?.colorName||brand(item.spool)||item.signal?.material||"";
const capacity=item=>item.signal?.remainingPct!=null?"≈ "+fillText(item.signal.remainingPct):item.spool&&!item.mismatch?(item.spool.estimatedStock&&item.spool.remaining!=null?"≈ ":"")+weight(item.spool.remaining):item.signal?"Poids inconnu":"Libre";
const sectionTitle={ams:"AMS",shelf:"Réserve",printer:"Bambu Lab X2D"};
const total=items=>!items.length?"0 g":items.every(t=>t.spool?.remaining==null)?"à peser":(items.some(t=>t.spool?.estimatedStock)?"≈ ":"")+mass(items.reduce((a,t)=>a+(t.spool?.remaining||0),0));

function PartInfo({item,edit,history,inspect}){
  const s=item.spool, t=item.signal;
  return <>
    {(s||t?.color)&&<div className="ws-color" style={{"--paint":item.paint}}><span>{item.paint.toUpperCase()}</span></div>}
    <div className="ws-keyline">{item.mismatch?"Relevé X2D":item.label} {(s||t)&&" · "+actual(item)}</div>
    <h3>{item.mismatch?item.label:s?.colorName||s?.brand||t?.material||"Emplacement libre"}</h3>
    {item.mismatch&&<div className="ws-mismatch"><AlertCircle size={16}/>Le relevé diffère du stock enregistré. Vérifie la bobine avant de modifier sa fiche.</div>}
    {s&&<div className="ws-info">
      <div><span>En stock</span><strong>{dot(s.color)}{s.colorName||s.material}</strong></div>
      {brand(s)&&<div><span>Marque</span><strong>{brand(s)}</strong></div>}
      <div><span>{s.estimatedStock?"Reste estimé":"Reste"}</span><strong>{weight(s.remaining)}</strong></div>
      {volume(s)!=null&&<div className="ws-gauge"><i style={{width:volume(s)+"%",backgroundColor:s.color}}/></div>}
      {volume(s)!=null&&<div><span>Support de {mass(support(s))}</span><strong>≈ {fillText(volume(s))}</strong></div>}
      {s.total!=null&&<div><span>Poids initial</span><strong>{weight(s.total)}</strong></div>}
      {s.total<support(s)&&percent(s)!=null&&<div><span>Filament restant</span><strong>{fillText(percent(s))} du lot</strong></div>}
      {s.price!=null&&<div><span>Achat</span><strong>{s.price.toLocaleString("fr-FR",{style:"currency",currency:"EUR"})}</strong></div>}
    </div>}
    {t&&<div className="ws-info"><div><span>X2D · {formatTime(t.at)}</span><strong>{t.color&&dot(t.color)}{t.material||"Non précisé"}{t.remainingPct!=null?" · ≈ "+fillText(t.remainingPct):""}</strong></div></div>}
    {s?.refill&&<p>Recharge sans support</p>}
    <div className="ws-detail-actions">
      <button className="btn primary" onClick={()=>edit(s||{slot:item.slot,observedAt:t?.at,unweighed:true,material:t?.material||"PLA",brand:"Non renseignée",color:item.paint})}>{s?<Pencil size={16}/>:<Plus size={16}/>}{s?"Modifier la fiche":"Ajouter au stock"}</button>
      {s&&<button className="btn" onClick={()=>history(s.id)}><History size={16}/>Historique</button>}
    </div>
    <button className="ws-textlink" onClick={()=>inspect(item.section)}><ArrowLeft size={15}/>Retour · {sectionTitle[item.section]}</button>
  </>;
}

function Rows({items,inspect}){
  return <div className="ws-rows">{items.map(t=><button key={t.key} onClick={()=>inspect(t.key)}>
    {dot(t.paint)}<span><b>{t.label}</b><small>{t.mismatch?"À vérifier":name(t)||actual(t)}</small></span>
    <strong>{capacity(t)}</strong><ChevronRight size={15}/>
  </button>)}</div>;
}

function Detail({picked,inspect,data,feed,edit,history,exit}){
 const item=data.byId.get(picked),d=feed?.current;
 const ref=useRef();
 useEffect(()=>{if(ref.current)ref.current.scrollTop=0},[picked]);
 return <aside className="ws-inspect" aria-label="Détails de l’atelier" ref={ref}>
   <div className="ws-detail-head"><b>{item?item.label:"Atelier"}</b><button onClick={exit} aria-label="Fermer les détails"><X size={18}/></button></div>
   {item?<PartInfo {...{item,edit,history,inspect}}/>:picked==="printer"?<>
     <Printer size={30}/><h3>Bambu Lab X2D</h3>
     <p>{d?phases[d.phase]:feed?.label||"Hors ligne"}{d?.percent!=null?" · "+d.percent+" %":""}</p>
     {d?.name&&<p>{d.name}</p>}
     {d&&<div className="ws-info">{[["Buse",d.nozzle],["Plateau",d.bed],["Chambre",d.chamber]].map(([label,v])=>v!=null?<div key={label}><span>{label}</span><strong>{v} °C</strong></div>:null)}</div>}
     <a className="btn primary" href="#printer">Suivi de la X2D <ArrowUpRight size={16}/></a>
     {data.extras.length>0&&<><h4>Supports externes</h4><Rows items={data.extras} inspect={inspect}/></>}
   </>:picked==="ams"?<>
     <Layers3 size={28}/><h3>AMS</h3>
     <p>{data.channels.filter(t=>t.spool).length} sur {data.channels.length} emplacements attribués</p>
     <Rows items={data.channels} inspect={inspect}/>
     {data.channels.some(t=>t.mismatch)&&<p className="ws-mismatch">Vérifie {data.channels.filter(t=>t.mismatch).map(t=>t.label).join(", ")}. La machine et le stock enregistré diffèrent.</p>}
   </>:<>
     <Box size={28}/><h3>Réserve</h3>
     <p>{data.reserve.length} bobine{data.reserve.length>1?"s":""} · {data.pla} en PLA · {total(data.reserve)}</p>
     <Rows items={data.reserve} inspect={inspect}/>
     {!data.reserve.length&&<button className="btn" onClick={()=>edit("new")}><Plus size={16}/>Ajouter une bobine</button>}
   </>}
 </aside>;
}

function Tip({info,data,feed}){
 const t=data.byId.get(info.id);
 if(!t&&!sectionTitle[info.id])return null;
 return <div className="ws-hint" style={{left:info.x,top:info.y}} role="tooltip">
  {t?<>{dot(t.paint)}<div><b>{t.label} · {actual(t)}</b><span>{[name(t),capacity(t)].filter(Boolean).join(" · ")}</span>{t.volume!=null&&t.spool?.total<1000&&!t.mismatch&&<span>≈ {fillText(t.volume)} du support de 1 kg</span>}{t.mismatch&&<span>Fiche différente du relevé</span>}</div></>:
  <div><b>{sectionTitle[info.id]}</b><span>{info.id==="printer"?feed?.short:info.id==="ams"?data.channels.length+" emplacements":data.reserve.length+" bobines · "+total(data.reserve)}</span></div>}
 </div>;
}

function Pins({view,hoverPin,hint,inspect}){
 return Object.keys(sectionTitle).map(id=><button type="button" hidden={view!=="all"} key={id}
   className={"ws-pin pin-"+id} aria-label={"Explorer "+sectionTitle[id]}
   onPointerEnter={e=>hoverPin(id,e)} onPointerLeave={()=>hint(null)} onClick={()=>inspect(id)}>
   <span><Plus size={13} strokeWidth={2.25}/></span><b>{id==="printer"?"X2D":sectionTitle[id]}</b>
 </button>);
}

export default function Workshop({data,feed,edit,history,dark}){
 const area=useRef(),engine=useRef(),events=useRef({});
 const [selected,pick]=useState(""),[tip,hint]=useState(null),[zoom,scale]=useState(1);
 const part=data.byId.get(selected);
 const picked=part||sectionTitle[selected]?selected:"";
 const view=part?.section||picked||"all";
 const [full,expand]=useState(false),[ready,readySet]=useState(false),[failed,fail]=useState(false),[page,movePage]=useState(0);
 useEffect(()=>{
   if(!picked||full||!area.current||!window.matchMedia("(max-width:930px)").matches)return;
   const box=area.current.getBoundingClientRect();
   if(box.bottom>window.innerHeight-180)area.current.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
 },[picked,full]);
 const rack=rackPage(data.reserve,page), shown={...data,rack:rack.items};
 const fingerprint=JSON.stringify([dark,...[...data.channels,...data.extras,...rack.items].map(t=>[t.key,t.paint,t.volume,t.spool?.id,t.spool?.brand,!!t.signal])]);
 const current=useRef();
 const inspect=id=>{
   hint(null);
   if(id==="all"||!id){pick("");return}
   const part=data.byId.get(id);
   if(part?.section==="shelf")movePage(Math.floor(data.reserve.indexOf(part)/21));
   pick(id);
 };
 const exit=()=>{inspect("");engine.current?.reset()};
 function command(name){
   if(name==="all"){exit();return}
   if(view===name&&picked===name)engine.current?.reset();
   inspect(name);
 }
 useLayoutEffect(()=>{
   current.current={shown,dark,picked};
   events.current={
     pick:inspect,
     escape:()=>{if(picked)inspect("");else expand(false)},
     over:(id,x,y)=>{
       if(!id||!area.current){hint(null);return}
       const w=area.current.clientWidth,h=area.current.clientHeight;
       hint({id,x:Math.max(8,Math.min(w-228,x+14)),y:Math.max(9,Math.min(h-91,y>114?y-92:y+14))});
     },
     project:(labels,z,moved)=>{
       scale(z);
       for(const [k,[x,y]] of Object.entries(labels)){
         const b=area.current?.querySelector(".pin-"+k);if(!b)continue;
         b.style.left=x+"px";b.style.top=y+"px";
         b.style.visibility=moved||Math.abs(z-1)>.05?"hidden":"visible";
       }
     }
   };
 });
 useEffect(()=>{
   let cancelled=false;
   import("./engine.js").then(async({makeWorkshop})=>{
    if(cancelled)return;
    const viewer=await makeWorkshop(area.current,{
      over:(...a)=>events.current.over(...a),pick:id=>events.current.pick(id),escape:()=>events.current.escape(),project:(...a)=>events.current.project(...a)
    });
    if(cancelled){viewer.dispose();return}
    engine.current=viewer;
    const v=current.current;viewer.update(v.shown,v.dark);viewer.highlight(v.picked);readySet(true);
   }).catch(()=>{if(!cancelled)fail(true)});
   return ()=>{cancelled=true;engine.current?.dispose();engine.current=null};
 },[]);
 useEffect(()=>{
   const v=current.current;
   engine.current?.update(v.shown,v.dark);
   engine.current?.highlight(v.picked);
 },[fingerprint]);
 useLayoutEffect(()=>{if(ready)engine.current?.focus(view)},[ready,view]);
 useEffect(()=>{engine.current?.highlight(picked)},[picked]);
 useEffect(()=>{
   if(!full&&!picked)return;
   function close(e){
     if(e.target.closest?.("input,textarea,select,dialog"))return;
     if(e.key==="Escape"&&!e.defaultPrevented){
       events.current.escape();
     }
   }
   document.addEventListener("keydown",close);
   const prior=document.body.style.overflow;
   if(full)document.body.style.overflow="hidden";
   return ()=>{document.removeEventListener("keydown",close);if(full)document.body.style.overflow=prior};
 },[full,picked]);
 const action=fn=>v=>{expand(false);fn(v)};
 function hoverPin(id,e){
   if(e.pointerType!=="mouse")return;
   const r=area.current.getBoundingClientRect();
   events.current.over(id,e.clientX-r.left,e.clientY-r.top);
 }
 function selectPage(dir){movePage(rack.pos+dir);if(view==="shelf")pick("shelf")}
 return <div className={"ws-room"+(full?" is-full":"")+(picked?" has-selection":"")} role="region" aria-label="Atelier 3D">
   <div className="ws-left">
     <div className="ws-top">
       <div className="ws-modes" role="group" aria-label="Vue de l’atelier">
         {Object.entries(presetName).map(([k,label])=><button key={k} type="button" aria-pressed={view===k} onClick={()=>command(k)}>
           {k==="all"&&<Box size={16}/>}{label}</button>)}
       </div>
       <button className="ws-control ws-expand" onClick={()=>expand(!full)} title={full?"Réduire":"Plein écran"} aria-label={full?"Réduire":"Plein écran"}>
         {full?<Minimize2 size={18}/>:<Maximize2 size={18}/>}
       </button>
     </div>
     <div className="ws-zone" ref={area}>
        {!ready&&!failed&&<div className="ws-load"><LoaderCircle size={20} className="spin"/>Ouverture de l’atelier</div>}
        {failed&&<div className="ws-load">Vue 3D indisponible. Les fiches restent accessibles.</div>}
        {ready&&<Pins {...{view,hoverPin,hint,inspect}}/>}
        {tip&&<Tip info={tip} data={data} feed={feed}/>}
     </div>
     <div className="ws-bottom">
       <span className="ws-move"><Move3d size={18}/>Glisser pour pivoter</span>
       {rack.pages>1&&["all","shelf"].includes(view)&&<div className="ws-zoom"><button aria-label="Étagère précédente" disabled={!rack.pos} onClick={()=>selectPage(-1)}><ChevronLeft size={16}/></button>
        <span>{rack.pos+1} / {rack.pages}</span><button aria-label="Étagère suivante" disabled={rack.pos+1>=rack.pages} onClick={()=>selectPage(1)}><ChevronRight size={16}/></button></div>}
       <div className="ws-zoom">
         <button aria-label="Zoom arrière" title="Zoom arrière" disabled={zoom<=.72} onClick={()=>engine.current?.zoom(.83)}><Minus size={17}/></button>
         <button className="ws-reset" aria-label="Recentrer la vue" title="Recentrer la vue" onClick={()=>engine.current?.reset()}><RotateCcw size={16}/></button>
         <button aria-label="Zoom avant" title="Zoom avant" disabled={zoom>=2.15} onClick={()=>engine.current?.zoom(1.2)}><Plus size={17}/></button>
       </div>
     </div>
   </div>
   {picked&&<Detail {...{picked,inspect,data,feed,exit}} history={action(history)} edit={action(edit)}/>}
 </div>;
}
