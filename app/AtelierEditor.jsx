import React,{useEffect,useRef,useState} from 'react'
import {Upload,Plus,X,Trash2,ArrowUpRight} from 'lucide-react'
import {activeSpools,fromFile,spoolName} from './atelier-data.js'
import {states,normalize,limits} from './atelier.js'

export default function AtelierEditor({initial,busy,close,submit,db}){
 const edit=!!initial[0].id
 const [rows,set]=useState(initial),[index,pick]=useState(0),[err,fail]=useState(''),[reading,read]=useState(false)
 const dialog=useRef(null),input=useRef(null)
 useEffect(()=>{const d=dialog.current;d.showModal();return ()=>d.close()},[])
 const p=rows[index],spools=activeSpools(db)
 function change(o,all=false){set(items=>items.map((v,i)=>all||i===index?{...v,...o}:v))}
 function field(k,label,placeholder,type='text',all=false){
   return <label>{label}<input type={type} maxLength={limits[k]} placeholder={placeholder} value={p[k]??''} onChange={e=>change({[k]:e.target.value},all)}/></label>
 }
 async function file(e){
  const f=e.target.files[0];e.target.value=''
  if(!f)return
  read(true);fail('')
  try{
   const next=await fromFile(f)
   set(next.map(v=>({...v,name:rows[0].name||v.name,url:rows[0].url,day:rows[0].day})));pick(0)
  }catch(e){fail(e.message||'Lecture du fichier impossible.')}
  finally{read(false)}
 }
 async function commit(e){
  e.preventDefault();fail('')
  try{const data=rows.map(normalize);await submit(edit?{op:'edit',id:p.id,changed:p.changed,plan:data[0]}:{op:'add',plans:data})}
  catch(e){fail(e.message)}
 }
 return <dialog ref={dialog} className="at-modal" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <form onSubmit={commit}>
   <div className="at-row"><h2>{edit?'Modifier le plateau':'Planifier une impression'}</h2><button disabled={busy} type="button" className="icon" aria-label="Fermer" onClick={close}><X/></button></div>
   <p>La date sert à t’organiser. Aucun lancement automatique n’est programmé.</p>
   {!edit&&<><div className="at-actions">
    <input hidden ref={input} type="file" accept=".3mf,.gcode,.gco" onChange={file}/>
    <button type="button" className="btn small" disabled={reading} onClick={()=>input.current.click()}><Upload size={15}/>{reading?'Lecture…':'Lire un 3MF ou G-code'}</button>
    <a className="btn small" href="https://makerworld.com/fr" target="_blank" rel="noopener noreferrer">MakerWorld <ArrowUpRight size={15}/></a>
   </div><p>Le fichier reste sur ton appareil. Sa lecture remplace les plateaux de ce formulaire.</p></>}
   <div className="at-form">
    {field('name','Projet','Ex. Boîte de rangement','text',true)}
    {field('day','Date souhaitée','', 'date',true)}
    <div className="at-wide">{field('url','Modèle MakerWorld','https://makerworld.com/fr/models/…','url',true)}</div>
   </div>
   {!edit&&<div className="at-chooser">
    {rows.map((r,i)=><button type="button" key={i} title={r.part} aria-pressed={i===index} onClick={()=>pick(i)}>P{i+1}</button>)}
    {rows.length<60&&<button type="button" onClick={()=>{set([...rows,{...p,part:'Plateau '+(rows.length+1),grams:'',seconds:'',note:''}]);pick(rows.length)}}><Plus size={14}/> Plateau</button>}
    {rows.length>1&&<button type="button" title="Retirer ce plateau du formulaire" onClick={()=>{set(rows.filter((_,i)=>i!==index));pick(Math.max(0,index-1))}}><Trash2 size={15}/></button>}
   </div>}
   <div className="at-form">
    {field('part','Plateau ou pièce','Ex. Couvercle')}
    <label>État<select value={p.stage||'todo'} onChange={e=>change({stage:e.target.value})}>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className="at-wide">Bobine du stock<select value={p.spool||''} onChange={e=>{const s=spools.find(s=>s.id===e.target.value);change(s?{spool:s.id,filament:[s.brand,s.material,s.colorName].filter(Boolean).join(' '),color:s.color||p.color,slot:s.slot||p.slot}:{spool:''})}}>
      <option value="">Choix manuel</option>{spools.map(s=><option value={s.id} key={s.id}>{spoolName(s)}{s.remaining!=null?' · '+s.remaining+' g':''}</option>)}
    </select></label>
    <label>Filament et teinte<div className="at-actions at-nowrap"><input type="color" aria-label="Couleur du plateau" value={p.color||'#818995'} onChange={e=>change({color:e.target.value})}/><input placeholder="PLA bleu mat" maxLength={100} value={p.filament||''} onChange={e=>change({filament:e.target.value,spool:''})}/></div></label>
    <label>Alimentation<select value={p.slot||''} onChange={e=>change({slot:e.target.value})}><option value="">À choisir</option>{['A1','A2','A3','A4','B1','B2','B3','B4','Ext','Manuel'].map(v=><option value={v} key={v}>{v==='Ext'?'Externe':v==='Manuel'?'Changements manuels':'AMS '+v}</option>)}</select></label>
    <label>Matière prévue (g)<input type="number" step="0.001" min="0" value={p.grams??''} placeholder="Inconnue" onChange={e=>change({grams:e.target.value})}/></label>
    <label>Durée prévue (min)<input type="number" step="any" min="0" value={p.seconds?Math.round(p.seconds/60*100)/100:''} placeholder="Inconnue" onChange={e=>change({seconds:Math.round(e.target.value*60)})}/></label>
    {field('file','Nom du fichier','Projet.3mf')}{field('settings','Réglages','Échelle, couche, buse, plaque…')}
    <label className="at-wide">Notes<textarea rows={2} placeholder="Pauses, ordre des couleurs, surface à soigner…" value={p.note||''} maxLength={1300} onChange={e=>change({note:e.target.value})}/></label>
   </div>
   {edit&&<p>Modifier la fiche annule les contrôles encore en attente. Le journal et le stock restent inchangés.</p>}
   {err&&<div role="alert" className="at-warn">{err}</div>}
   <div className="at-actions at-end"><button type="button" className="btn" disabled={busy} onClick={close}>Annuler</button><button className="btn primary" disabled={busy||reading}>{busy?'Enregistrement…':edit?'Enregistrer':rows.length>1?'Ajouter les '+rows.length+' plateaux':'Ajouter à la file'}</button></div>
  </form>
 </dialog>
}
