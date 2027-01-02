"use client";
import React,{useState} from "react";
import {ArrowRight,ChevronDown,Radio} from "lucide-react";
import {assignTray,choices,profile,readings} from "../ams.js";
import {weight} from "./layout.js";
import "./ams.css";

const describe=s=>[s.brand,s.colorName||s.color,s.total!=null?weight(s.total):null].filter(Boolean).join(" · ");

function Tray({db,item,tray,live,busy,commit}){
  const [id,pick]=useState("");
  const options=choices(db.spools,tray),selected=options.find(s=>s.id===id);
  const old=item.spool;
  const change=()=>commit(
    ()=>assignTray(db,live,item.slot,id,profile(tray)),
    ()=>pick(""),item.slot+" · "+describe(selected)+" chargée"+(old?" · ancienne bobine en réserve":"")
  );
  return <div className="am-tray">
    <div className="am-from">
      <b>{item.slot}</b>
      <span>{old?<><i style={{background:old.color}}/>{describe(old)}</>:"Libre"}</span>
      <ArrowRight size={14}/><span><i style={{background:tray.color}}/>{tray.material} · {tray.color}{tray.tagRef?" · RFID":""}</span>
    </div>
    <div className="am-pick">
      <select aria-label={"Bobine chargée en "+item.slot} value={selected?id:""} disabled={busy||!options.length} onChange={e=>pick(e.target.value)}>
        <option value="">{options.length?"Choisir la bobine chargée":"Aucune bobine compatible en réserve"}</option>
        {options.map(s=><option key={s.id} value={s.id}>{describe(s)} · reste {weight(s.remaining)}{s.date?" · "+s.date.split("-").reverse().join("/"):""}</option>)}
      </select>
      <button className="btn primary" type="button" disabled={busy||!selected} onClick={change}>Associer à {item.slot}</button>
    </div>
    {old?.pendingSignal&&!selected&&<small>Ton choix manuel est conservé. Pour vérifier l’envoi, ouvre {item.slot} dans « Changer de bobine ».</small>}
    {selected&&old&&<small>{describe(old)} retournera en réserve. Les poids resteront inchangés.</small>}
  </div>;
}

export default function AmsSync({db,data,live,seen,busy,commit}){
  const enabled=db.settings.autoAms===true;
  const signals=readings(live,seen);
  const reported=data.channels.filter(i=>signals.has(i.slot));
  const pending=reported.filter(i=>i.mismatch||!i.spool);
  const other=reported.filter(i=>!pending.includes(i));
  const render=t=><Tray key={t.slot+profile(signals.get(t.slot))+(signals.get(t.slot).tagRef||"")+(signals.get(t.slot).profileId||"")+(t.spool?.id||"")}
     {...{db,busy,commit,live}} item={t} tray={signals.get(t.slot)}/>;
  function toggle(){
    commit(()=>({...db,settings:{...db.settings,autoAms:!enabled}}),()=>{},
      enabled?"Synchronisation AMS désactivée":"Synchronisation AMS activée");
  }
  return <section className="am-panel" aria-label="Synchronisation AMS">
    <div className="am-line">
      <Radio size={19}/><h2>Synchronisation AMS</h2>
      <button className="am-switch" type="button" role="switch" aria-label="Synchronisation automatique de l’AMS" aria-checked={enabled} disabled={busy} onClick={toggle}>
        {enabled?"Activée":"Désactivée"}<i/>
      </button>
    </div>
    <p>{!reported.length?"En attente d’un relevé récent de l’AMS. ":""}{enabled?"Deux relevés concordants et une seule bobine compatible suffisent. Le PC doit transmettre les données de la X2D.":"Active la détection pour mettre à jour le stock à chaque changement reconnu, même navigateur fermé."}</p>
    {!!pending.length&&<>
      <p className="am-note">Si plusieurs bobines se ressemblent, précise celle que tu as chargée.</p>
      {pending.map(render)}
    </>}
    {!!other.length&&<details><summary>Changement de bobine de même couleur<ChevronDown size={16}/></summary>
      <p>Une puce RFID déjà associée permet de reconnaître une bobine de même couleur. Sans puce connue, précise laquelle tu as chargée.</p>
      {other.map(render)}
    </details>}
  </section>;
}
