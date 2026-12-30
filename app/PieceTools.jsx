"use client";
import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Boxes,Check,Combine,Scissors,Tag,Undo2,X} from "lucide-react";
import {fileUrl,fmt} from "./data.js";
import {galleryData} from "./gallery.js";
import {separated} from "./gallery/articles.js";
import {tags,updateBook,editItem,divide,reunite,assemble,disband} from "./pieceBook.js";
import "./pieces.css";

const tidy=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const date=r=>[!r.undated&&r.date?.split("-").reverse().join("/"),r.time,r.plate&&"Plateau "+r.plate].filter(Boolean).join(" · ");
const tagList=Object.entries(tags).map(([v,name])=><option key={v} value={v}>{name}</option>);
function TagSelect({value,onChange,label,disabled}){
  return <select className="pc-tag" aria-label={label} data-tag={value} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    <option value="">Sans tag</option>{tagList}
  </select>;
}
export function TagFilter({value,onChange}){
  return <label className="pc-filter"><Tag size={15}/><select aria-label="Filtrer par tag" value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">Tous les tags</option>{tagList}<option value="none">Sans tag</option>
  </select></label>;
}

export function PieceActions({db,book,items,save,notify,print}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  if(!items.length)return null;
  const item=items[0],multiple=items.length>1;
  async function commit(change){
    if(busy)return false;
    setBusy(true);
    try{
      const ok=await save(updateBook(db,change));
      if(ok)setOpen(false);
      return ok;
    }catch(error){notify(error.message);return false}
    finally{setBusy(false)}
  }
  return <div className="pc-tools">
    {!multiple&&<TagSelect label={"Tag de "+item.title} value={item.tag} disabled={busy} onChange={tag=>commit(v=>editItem(v,item,{tag}))}/>}
    <button type="button" className="pc-manage" onClick={()=>setOpen(true)} title="Séparer, rassembler ou renommer" aria-label={"Organiser les pièces de "+item.title}>
      <Boxes size={16}/>{multiple?items.length+" pièces":item.group?"Groupe":"Organiser"}
    </button>
    {multiple&&[...new Set(items.map(i=>i.tag))].map(t=><span key={t} data-tag={t}>{tags[t]||"Sans tag"}</span>)}
    {open&&createPortal(<Editor {...{db,book,items,busy,commit,print}} close={()=>setOpen(false)}/>,document.body)}
  </div>;
}

function Editor({db,book,items,busy,commit,close,print}){
  const dialog=useRef(),controller=useRef(),initial=useRef(JSON.stringify(book.value));
  const [id,pick]=useState(items[0].id),[step,go]=useState("edit"),[error,fail]=useState("");
  const item=items.find(i=>i.id===id)||items[0];
  const [name,rename]=useState(item.title.slice(0,160)),[tag,mark]=useState(item.tag);
  const [matches,setMatches]=useState([]),[query,search]=useState(""),[chosen,choose]=useState([]);
  const [mode,method]=useState("objects"),[parts,setParts]=useState([]);
  const member=item.members[0],plate=book.value.plates[member.key];
  const grouped=item.group,split=member.index!=null;
  const canJoin=!book.value.groups.some(g=>g.refs.some(ref=>ref[0]===member.key));
  const stale=initial.current!==JSON.stringify(book.value);
  const candidates=book.items.filter(i=>i.id!==item.id&&!i.group&&
    tidy(i.title+" "+i.members[0].row.title+" "+date(i.row)).includes(tidy(query)));
  const reset=i=>{
    controller.current?.abort();pick(i.id);go("edit");fail("");rename(i.title.slice(0,160));mark(i.tag);choose([]);search("");
  };
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{controller.current?.abort();node.close()};
  },[]);
  const prepare=(list,mode,n=list.length)=>{
    method(mode);
    setParts(Array.from({length:n},(_,i)=>({name:(name.trim()||item.title).slice(0,148)+" · "+(i+1),tag})));
  };
  async function detect(){
    go("loading");fail("");
    const c=controller.current=new AbortController();
    try{
      const source=print?.key===member.key?print:(await galleryData(db,()=>{},c.signal,member.key)).prints[0];
      if(c.signal.aborted)return;
      const models=source?.pieces.filter(p=>p.mesh)||[];
      const pieces=models.length?separated(source):[];
      const options=[];
      if(models.length>1&&models.length<=128)options.push({mode:"objects",list:models,label:"Objets du projet"});
      if(pieces.length>Math.max(1,models.length)&&pieces.length<=128)options.push({mode:"shells",list:pieces,label:"Éléments détachés"});
      if(!options.length)options.push({mode:"manual",list:[],label:"Nombre de pièces"});
      setMatches(options);
      prepare(options[0].list,options[0].mode,options[0].list.length||Math.min(128,Math.max(2,item.row.qty||2)));
      go("split");
    }catch{if(!c.signal.aborted){go("edit");fail("Lecture impossible. Réessaie après le chargement du modèle.")}}
  }
  const submit=async e=>{
    e.preventDefault();
    if(stale||busy||step==="loading")return;
    const ok=await commit(v=>{
      if(step==="split")divide(v,item,mode,parts.map(p=>({...p,name:p.name.trim()})));
      else if(step==="join"){
        const more=chosen.map(s=>book.items.find(i=>i.id===s));
        if(grouped)editItem(v,item,{name:name.trim(),tag,refs:[...grouped.refs,...more.map(i=>i.members[0].ref)]});
        else assemble(v,[item,...more],name,tag,crypto.randomUUID());
      }
      else if(step==="undo")grouped?disband(v,item):reunite(v,member.key);
      else editItem(v,item,{name:name.trim()===item.title?(grouped?item.title:(split?plate.parts[member.index]:plate)?.name||""):name.trim(),tag});
    });
    if(!ok)fail("Enregistrement impossible. Ferme cette fenêtre et réessaie.");
  };
  const button={edit:"Enregistrer",split:"Créer "+parts.length+" pièces",join:"Rassembler",undo:grouped?"Dissocier":"Réunir le plateau"};
  const heading={edit:"Organiser les pièces",loading:"Lecture du modèle…",split:"Séparer le plateau",join:"Rassembler en une pièce",undo:grouped?"Dissocier le groupe":"Réunir le plateau"};
  const alternative=matches.find(m=>m.mode===mode)?.list;
  return <dialog ref={dialog} className="pc-dialog" aria-label={heading[step]} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={submit}>
      <header><h2>{heading[step]}</h2><button className="icon" type="button" aria-label="Fermer" onClick={close} disabled={busy}><X size={20}/></button></header>
      <section>
        {items.length>1&&step==="edit"&&<label>Pièce à organiser<select value={item.id} onChange={e=>reset(items.find(i=>i.id===e.target.value))}>
          {items.map(i=><option key={i.id} value={i.id}>{i.title} · {tags[i.tag]||"Sans tag"}</option>)}
        </select></label>}
        <div className="pc-origin">
          {item.image&&<img src={fileUrl(item.image)} alt=""/>}
          <div><b>{grouped?item.title:member.row.title}</b><small>{date(item.row)}{split&&!grouped&&" · Pièce "+(member.index+1)}</small></div>
        </div>
        {(step==="edit"||step==="join")&&<div className="pc-fields">
          <label>{step==="join"?"Nom du groupe":"Nom de la pièce"}<input required maxLength={160} value={name} onChange={e=>rename(e.target.value)}/></label>
          <label>Tag<TagSelect label="Tag de la pièce" value={tag} onChange={mark}/></label>
        </div>}
        {step==="edit"&&<>
          {grouped&&<div className="pc-members">{item.members.map(m=><div key={m.id}>{m.title}<small>{date(m.row)}</small></div>)}</div>}
          {!grouped&&!split&&<button type="button" className="btn" onClick={detect}><Scissors size={17}/>Séparer les pièces</button>}
          <button type="button" className="btn" onClick={()=>go("join")} disabled={grouped?.refs.length===128}><Combine size={17}/>{grouped?"Ajouter des pièces au groupe":"Rassembler avec d’autres pièces"}</button>
          {(grouped||split)&&<button type="button" className="btn" disabled={!grouped&&!canJoin} onClick={()=>go("undo")}><Undo2 size={17}/>{grouped?"Dissocier le groupe":"Réunir tout le plateau"}</button>}
          {!grouped&&split&&!canJoin&&<small>Dissocie d’abord les groupes contenant des pièces de ce plateau.</small>}
        </>}
        {step==="split"&&<>
          {matches.length>1&&<label>Découpage<select value={mode} onChange={e=>{const sel=matches.find(m=>m.mode===e.target.value);prepare(sel.list,sel.mode)}}>
            {matches.map(m=><option key={m.mode} value={m.mode}>{m.label} · {m.list.length}</option>)}</select></label>}
          {mode==="manual"?<>
            <p>Aucun volume indépendant détecté. Tu peux suivre les pièces séparément dans le journal. Le modèle complet reste sur la première fiche, les autres gardent l’aperçu.</p>
            <label>Nombre de pièces<input type="number" min="2" max="128" defaultValue={parts.length} required onChange={e=>{
              const n=Number(e.target.value);
              if(Number.isInteger(n)&&n>=2&&n<=128)setParts(Array.from({length:n},(_,i)=>parts[i]||{name:item.title.slice(0,148)+" · "+(i+1),tag}));
            }}/></label>
          </>:<p>{parts.length} pièces détectées. Chacune pourra être déplacée et classée séparément.</p>}
          {parts.map((p,i)=>{
            const patch=changes=>setParts(parts.map((v,k)=>k===i?{...v,...changes}:v));
            return <div key={i} className="pc-fields">
              <label>Pièce {i+1}{alternative?.[i]&&" · "+alternative[i].dims.map(d=>fmt(d,1)).join(" × ")+" mm"}
                <input value={p.name} required maxLength={160} onChange={e=>patch({name:e.target.value})}/>
              </label>
              <TagSelect label={"Tag de la pièce "+(i+1)} value={p.tag} onChange={tag=>patch({tag})}/>
            </div>;
          })}
        </>}
        {step==="join"&&<>
          <p>Les éléments seront réunis sur une fiche et placés côte à côte en 3D. Chaque impression garde ses propres coûts et médias.</p>
          <label>Ajouter des pièces · {chosen.length} sélectionnée{chosen.length===1?"":"s"}
            <input type="search" placeholder="Nom, plateau ou date" value={query} onChange={e=>search(e.target.value)}/></label>
          <div className="pc-options">{candidates.map(i=><label key={i.id}>
            <input type="checkbox" checked={chosen.includes(i.id)} disabled={chosen.length>=128-(grouped?.refs.length||1)&&!chosen.includes(i.id)} onChange={e=>choose(e.target.checked?[...chosen,i.id]:chosen.filter(k=>k!==i.id))}/>
            {i.image&&<img loading="lazy" src={fileUrl(i.image)} alt=""/>}
            <span>{i.title}<small>{date(i.row)} · {tags[i.tag]||"Sans tag"}</small></span>
          </label>)}
          {!candidates.length&&<p>Aucune pièce disponible pour cette recherche.</p>}</div>
        </>}
        {step==="undo"&&<p>{grouped?"Les pièces retrouveront leur nom et leur tag d’avant le regroupement.":"Les noms individuels seront supprimés. Si les tags diffèrent, le plateau retrouvera son tag d’origine."}</p>}
        <small>Les impressions d’origine, les coûts et les bobines restent inchangés.</small>
        {(error||stale)&&<p role="alert">{stale?"Les pièces ont changé entre-temps. Rouvre cette fenêtre.":error}</p>}
      </section>
      <footer>
        <button type="button" className="btn" onClick={()=>step==="edit"?close():reset(item)} disabled={busy}>{step==="edit"?"Annuler":"Retour"}</button>
        {step!=="loading"&&<button type="submit" className="btn primary" disabled={busy||stale||step==="join"&&!chosen.length||["join","edit"].includes(step)&&!name.trim()||step==="split"&&parts.some(p=>!p.name.trim())}>
          <Check size={16}/>{busy?"Enregistrement…":button[step]}</button>}
      </footer>
    </form>
  </dialog>;
}
