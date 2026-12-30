'use client'
import React,{useState} from 'react'
import {supplyNames,unitFor} from './seriesKits.js'

export default function Field({label,value,onChange,min=0,max=10000,integer=false,optional=false,placeholder,unit}){
  const [draft,edit]=useState(null)
  const valid=raw=>raw.trim()!==''&&Number.isFinite(+raw)&&+raw>=min&&+raw<=max&&(!integer||Number.isInteger(+raw))
  const invalid=draft!==null&&!valid(draft)&&!(optional&&draft==='')
  return <label className="sr-field"><span>{label}</span><span className="sr-input">
    <input type="number" min={min} max={max} step={integer?1:'any'} inputMode={integer?'numeric':'decimal'}
      value={draft??value??''} aria-invalid={invalid} placeholder={placeholder}
      onChange={e=>{
        const raw=e.target.value
        edit(raw)
        if(valid(raw))onChange(+raw)
        else if(optional&&raw==='')onChange(null)
      }} onBlur={()=>edit(null)}/>
    {unit&&<span>{unit}</span>}
  </span>{invalid&&<small>De {min} à {max}{integer?' en nombres entiers':''}</small>}</label>
}

export function AttachmentDose({product:p,change,includeName=false}){
  const a=p.attachment
  const label=includeName?p.name:supplyNames[a.key]+' par vente'
  return <div className="sr-dose">
    {a.manual?<><Field label={label+' · forfait conservé'} unit="€" value={p.consumables} onChange={consumables=>change({consumables})}/>
      <button className="sr-link" onClick={()=>change({consumables:null})}>Utiliser le prix du lot</button></>:
      <><Field label={label} unit={unitFor(a.key)||'pièce(s)'} integer={!unitFor(a.key)} value={a.dose} onChange={dose=>change({dose})}/>
        <button className="sr-link" onClick={()=>change({consumables:Math.round(a.unitCost*100)/100})}>Saisir un forfait en €</button></>}
  </div>
}
