"use client";
import React,{useState} from "react";
import {Check,ChevronDown,CircleAlert,Clock3,Radio,Send,X} from "lucide-react";
import {distance,externalSlots,fitsMaterial,matches,profile,readings,requestProfile,setExternal,swapSpool,uniqueReserve} from "../ams.js";
import {normalizeSlot} from "../live-x2d.js";
import {weight} from "./layout.js";
import "./quickSwap.css";

const label=slot=>slot==="Ext"?"EXT":slot;
const shade=s=>s.colorName||s.color;
const name=s=>[shade(s),s.brand,s.material].filter(Boolean).join(" · ");
const dot=color=><i className="qs-dot" style={{"--shade":color}} aria-hidden="true"/>;
const grades={GFA00:"PLA Basic",GFA01:"PLA Matte",GFG00:"PETG Basic",GFG02:"PETG HF"};
const reasons={
  studio:"Ouvre Bambu Studio en français sur Imprimante → État et sélectionne ta X2D.",
  changed:"Le profil de la X2D a changé. Vérifie le support avant de réessayer.",
  preset:"Le profil exact manque dans Bambu Studio. Vérifie la marque et la matière de ta fiche.",
  blocked:"L’envoi n’a pas été confirmé. Vérifie le profil dans Bambu Studio avant de réessayer.",
  expired:"La demande a expiré. Vérifie la bobine avant de relancer l’envoi."
};

function status(slot,s,t,live,enabled,source,now){
  if(!s)return null;
  const request=s.profileRequest;
  const result=request&&live?.profileResult?.id===request.id?live.profileResult.state:"";
  const wait=(title,text)=>({mode:"wait",title,text});
  const warn=(title,text,send=false)=>({mode:"warn",title,text,send});
  if(slot==="Ext"&&!source)return warn("Stock enregistré","Choisis le profil Bambu du support externe pour comparer les couleurs.");
  if(!t)return wait("Stock enregistré","Aucun relevé récent de la X2D. Le choix reste enregistré dans STI3D.");
  if(matches(s,t)){
    if(request)return wait("Vérification en cours","La X2D indique le même profil. En attente de confirmation.");
    return {mode:"ok",title:t.tagRef?"Bobine identifiée par RFID":"Profil concordant",
      text:t.tagRef?"La puce est liée à cette fiche.":s.amsLink?"Tu as confirmé cette association.":"Le profil de la X2D correspond au stock."};
  }
  if(t.tagRef)return warn("Profil RFID protégé","La X2D lit la puce. Vérifie l’association dans Synchronisation AMS.");
  if(!enabled)return warn("Profils différents","Active l’envoi pour proposer ce profil à Bambu Studio.");
  if(!t.writable||!(slot==="Ext"||/^A[1-4]$/.test(slot)))
    return warn("Profil en lecture seule","Le relais ne permet pas de modifier ce support.");
  if(!["IDLE","FINISH"].includes(live.phase))return wait("X2D occupée","Attends que la X2D soit au repos pour envoyer le profil.");
  if(!profile(s)||s.remaining===0)return warn("Fiche à vérifier","Vérifie la matière, la couleur et le stock de cette bobine.");
  if(request){
    if(reasons[result])return warn("Envoi à vérifier",reasons[result],true);
    if(now-Date.parse(request.at)>=90000)return warn("Envoi à vérifier",reasons.expired,true);
    if(result==="sent")return wait("Profil transmis","Bambu Studio a reçu le profil. En attente du relevé de la X2D.");
    return wait("Envoi demandé","Le relais du PC attend de pouvoir transmettre le profil à Bambu Studio.");
  }
  return warn("Profils différents","Tu peux appliquer le profil de cette fiche à la X2D.",true);
}

function ProfileStatus({slot,spool,tray,info,open,busy,send}){
  if(!info)return null;
  const Icon=info.mode==="ok"?Check:info.mode==="wait"?Clock3:CircleAlert;
  const different=tray&&!matches(spool,tray);
  return <div className={"qs-status qs-"+info.mode}>
    <Icon size={17} aria-hidden="true"/>
    <div role="status">
      <b>{label(slot)} · {info.title}</b>
      {different&&<div className="qs-compare">
        <span>{dot(spool.color)}STI3D · {spool.material} · {shade(spool)}</span>
        <span>{dot(tray.color)}X2D · {grades[tray.profileId]||tray.material} · {tray.color}</span>
      </div>}
      <p>{info.text}{!open&&info.send?" Ouvre "+label(slot)+" pour l’envoyer.":""}</p>
    </div>
    {open&&info.send&&<button type="button" className="st-action st-primary" disabled={busy} onClick={send}>
      <Send size={15} aria-hidden="true"/>Envoyer {label(slot)} à Bambu Studio
    </button>}
  </div>;
}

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
      enabled?"Après deux relevés concordants, STI3D associe la seule bobine compatible de couleur identique. En cas de doute, choisis-la dans la réserve.":
      "Active Auto EXT pour suivre ce profil quand une seule bobine correspond. Changer de profil désactive l’automatisme."}</p>
  </div>;
}

export default function QuickSwap({db,data,feed,busy,commit}){
  const [picked,pick]=useState("");
  const [tracked,track]=useState("");
  const live=feed?.current,now=feed?.pc?.seen??Date.parse(live?.at),signals=readings(live,now,true);
  const source=db.settings.externalSource,enabled=db.settings.pushProfiles===true;
  const keys=[...data.channels.map(t=>t.slot),"Ext"];
  const signal=k=>signals.get(k==="Ext"?source:k);
  const mounted=k=>db.spools.find(s=>!s.archived&&!s.incoming&&normalizeSlot(s.slot)===k);
  const pending=keys.find(k=>mounted(k)?.profileRequest);
  const slot=picked||tracked||pending||"Ext",old=mounted(slot),tray=signal(slot);
  const recommended=uniqueReserve(db.spools,tray,signals);
  const suggestion=tray&&!old?.pendingSignal&&(!old||!matches(old,tray))&&recommended;
  const rank=s=>!tray?0:fitsMaterial(s,tray)?distance(s.color,tray.color):1000;
  const options=data.reserve.map(t=>t.spool).filter(s=>s.remaining!==0).sort((a,b)=>rank(a)-rank(b));
  function toggle(){
    commit(()=>({...db,settings:{...db.settings,pushProfiles:!enabled},
      spools:db.spools.map(s=>s.profileRequest?{...s,profileRequest:null}:s)}),()=>{},
      enabled?"Envoi désactivé · demandes en attente annulées":"Envoi activé pour les prochains changements de bobine");
  }
  const send=()=>commit(()=>requestProfile(db,slot,live),()=>track(slot),label(slot)+" · Envoi du profil demandé");
  function apply(s,fromSignal=false){
    commit(()=>swapSpool(db,slot,s.id,old?.id||"",live,fromSignal?profile(tray):""),
      ()=>{track(slot);pick("")},label(slot)+" · "+shade(s)+(old?" en place · "+shade(old)+" en réserve":" en place"));
  }
  const info=status(slot,old,tray,live,enabled,source,now);
  const feedback=<ProfileStatus {...{slot,tray,info,busy,send}} spool={old} open={!!picked}/>;
  return <section className="qs" aria-label="Changement rapide de bobine" onKeyDown={e=>{if(e.key==="Escape")pick("")}}>
    <div className="qs-row qs-title">
      <h2>Changer de bobine</h2>
      {db.settings.autoExt&&source&&<span>Auto EXT · {source}</span>}
      <button type="button" role="switch" className="am-switch" aria-label="Envoi vers Bambu Studio"
        aria-checked={enabled} disabled={busy} onClick={toggle}>Envoi vers Bambu Studio<i/></button>
    </div>
    <p className="qs-guide">{enabled?
      "À chaque changement compatible, STI3D envoie uniquement le profil. Laisse Bambu Studio ouvert sur Imprimante → État. Le filament reste en place.":
      "Les changements restent dans le stock STI3D. L’envoi peut mettre à jour le profil dans Bambu Studio sans charger le filament."}</p>
    <div className="qs-slots">
      {keys.map(k=>{
        const s=mounted(k),t=signal(k),different=t&&(!s||!matches(s,t));
        return <button key={k} type="button" aria-expanded={k===picked} disabled={busy} className={different?"qs-check":""}
          aria-label={"Changer "+label(k)+" · "+(s?name(s):"Libre")} onClick={()=>pick(picked===k?"":k)}>
          {dot(s?.color||"transparent")}<span><b>{label(k)}</b>
            <small>{s?.profileRequest?status(k,s,t,live,enabled,source,now).title:different?"À vérifier":s?shade(s):"Libre"}</small></span><ChevronDown size={16}/>
        </button>;
      })}
    </div>
    {!picked&&!suggestion&&(tracked||pending||(old&&tray&&!matches(old,tray)))&&feedback}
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
      {feedback}
      {slot==="Ext"&&<External {...{db,signals,busy,commit}}/>}
      <p className="qs-choose">Choisis la bobine installée. {old?"L’ancienne retourne en réserve. ":""}Les poids restent inchangés.</p>
      {options.length?<div className="qs-list">
        {options.map((s,i)=><button type="button" key={s.id} disabled={busy}
          aria-label={"Mettre sur "+label(slot)+" · "+name(s)+" · "+weight(s.remaining)+" · n° "+(i+1)} onClick={()=>apply(s)}>
          {dot(s.color)}<span><b>{shade(s)}</b><small>{s.brand} · {s.material}</small></span>
          <span>{weight(s.remaining)}<small>{s.date?.split("-").reverse().join("/")||"N° "+(i+1)}</small></span>
        </button>)}
      </div>:<p>Aucune bobine disponible en réserve.</p>}
    </div>}
  </section>;
}
