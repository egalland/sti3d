"use client";
import React,{useState} from "react";
import {Check,ChevronDown,Radio,X} from "lucide-react";
import {distance,externalSlots,fitsMaterial,matches,profile,readings,setExternal,swapSpool,uniqueReserve} from "../ams.js";
import {normalizeSlot} from "../live-x2d.js";
import {weight} from "./layout.js";
import "./quickSwap.css";

const label=slot=>slot==="Ext"?"EXT":slot;
const shade=s=>s.colorName||s.color;
const name=s=>[shade(s),s.brand,s.material].filter(Boolean).join(" · ");
const dot=color=><i className="qs-dot" style={{"--shade":color}} aria-hidden="true"/>;

function External({db,signals,busy,commit}){
  const source=db.settings.externalSource||"",enabled=db.settings.autoExt===true;
  const available=externalSlots.filter(key=>signals.has(key)||key===source);
  const save=(key,auto)=>commit(()=>setExternal(db,key,auto),()=>{},
    auto?"Auto EXT activé · "+key:key?"EXT · "+key+" en mode manuel":"EXT en mode manuel");
  return <div className="qs-external">
    <div className="qs-row">
      <Radio size={17} aria-hidden="true"/>
      <b>Profil Bambu</b>
      {available.map(key=>{
        const tray=signals.get(key);
        return <button type="button" className="qs-source" key={key} aria-pressed={key===source}
          disabled={busy} onClick={()=>{if(key!==source)save(key,false)}}>
          {tray&&dot(tray.color)}{key}{tray?" · "+tray.color:" · hors ligne"}{key===source&&<Check size={15}/>}
        </button>;
      })}
      <button type="button" role="switch" className="am-switch" aria-label="Auto EXT"
        disabled={busy||!source} aria-checked={enabled} onClick={()=>save(source,!enabled)}>
        Auto EXT<i/>
      </button>
    </div>
    <p>{!available.length?"Aucun relevé récent. Tu peux choisir une bobine en réserve.":!source?
      "Choisis le profil qui correspond à la bobine externe pour recevoir les suggestions de la X2D.":
      enabled?"Après deux relevés concordants, Strate associe la seule bobine compatible de couleur identique. En cas de doute, choisis-la ci-dessus.":
      "Active Auto EXT pour suivre ce profil quand une seule bobine correspond. Changer de profil désactive l’automatisme."}</p>
  </div>;
}

export default function QuickSwap({db,data,feed,busy,commit}){
  const [picked,pick]=useState("");
  const live=feed?.current,signals=readings(live,Date.now(),true);
  const source=db.settings.externalSource;
  const keys=[...data.channels.map(t=>t.slot),"Ext"];
  const signal=k=>signals.get(k==="Ext"?source:k);
  const mounted=k=>db.spools.find(s=>!s.archived&&!s.incoming&&normalizeSlot(s.slot)===k);
  const slot=picked||"Ext",old=mounted(slot),tray=signal(slot);
  const recommended=uniqueReserve(db.spools,tray,signals);
  const suggestion=tray&&(!old||!matches(old,tray))&&recommended;
  const rank=s=>!tray?0:fitsMaterial(s,tray)?distance(s.color,tray.color):1000;
  const options=data.reserve.map(t=>t.spool).filter(s=>s.remaining!==0).sort((a,b)=>rank(a)-rank(b));
  function apply(s,fromSignal=false){
    commit(()=>swapSpool(db,slot,s.id,old?.id||"",live,fromSignal?profile(tray):""),
      ()=>pick(""),label(slot)+" · "+shade(s)+(old?" en place · "+shade(old)+" en réserve":" en place"));
  }
  const changed=old&&tray&&!matches(old,tray);
  return <section className="qs" aria-label="Changement rapide de bobine" onKeyDown={e=>{if(e.key==="Escape")pick("")}}>
    <div className="qs-row qs-title">
      <h2>Changer de bobine</h2>
      <span>{db.settings.autoExt&&source?"Auto EXT · "+source:"Stock Strate"}</span>
    </div>
    <div className="qs-slots">
      {keys.map(k=>{
        const s=mounted(k),t=signal(k),different=t&&(!s||!matches(s,t));
        return <button key={k} type="button" aria-expanded={k===picked} disabled={busy} className={different?"qs-check":""}
          aria-label={"Changer "+label(k)+" · "+(s?name(s):"Libre")} onClick={()=>pick(picked===k?"":k)}>
          {dot(s?.color||"transparent")}<span><b>{label(k)}</b>
            <small>{different?"À vérifier":s?shade(s):"Libre"}</small></span><ChevronDown size={16}/>
        </button>;
      })}
    </div>
    {!picked&&changed&&!suggestion&&<p className="qs-warn">{dot(tray.color)}Le profil EXT diffère du stock. Ouvre EXT pour choisir la bobine.</p>}
    {suggestion&&<div className="qs-row qs-suggest">
      {dot(suggestion.color)}<div><b>{name(suggestion)}</b> · {weight(suggestion.remaining)}
        <p>{tray.slot} · {old?shade(old)+" retournera en réserve.":"Emplacement libre."}</p></div>
      <button type="button" className="st-action st-primary" disabled={busy} onClick={()=>apply(suggestion,true)}>Associer à {label(slot)}</button>
    </div>}
    {picked&&<div className="qs-open" key={slot+(old?.id||"")}>
      <div className="qs-row">
        <b>{label(slot)} · {old?name(old):"Libre"}</b>
        <button type="button" aria-label="Fermer le choix de bobine" className="st-action st-icon" onClick={()=>pick("")}><X size={18}/></button>
      </div>
      <p>Choisis la bobine installée. {old?"L’ancienne retourne en réserve. ":""}Les poids restent inchangés. Le profil de l’imprimante se règle dans Bambu.</p>
      {changed&&<p className="qs-warn">{dot(tray.color)}La X2D indique {tray.material} · {tray.color}. {old.pendingSignal?"Ton choix manuel est conservé jusqu’à concordance.":""}</p>}
      {options.length?<div className="qs-list">
        {options.map((s,i)=><button type="button" key={s.id} disabled={busy}
          aria-label={"Mettre sur "+label(slot)+" · "+name(s)+" · "+weight(s.remaining)+" · n° "+(i+1)} onClick={()=>apply(s)}>
          {dot(s.color)}<span><b>{shade(s)}</b><small>{s.brand} · {s.material}</small></span>
          <span>{weight(s.remaining)}<small>{s.date?.split("-").reverse().join("/")||"N° "+(i+1)}</small></span>
        </button>)}
      </div>:<p>Aucune bobine disponible en réserve.</p>}
      {slot==="Ext"&&<External {...{db,signals,busy,commit}}/>}
    </div>}
  </section>;
}
