"use client";
import React,{useRef,useState} from "react";
import {ExternalLink, Plus, Search, Trash2} from "lucide-react";
import {duration,fmt,history,money,unit} from "./data.js";
import {modelSpec} from "./maker.js";
import {compareListing,listingId,listingLink,replaceListing,savedListing,scenarios} from "./etsy.js";
import "./etsy.css";

const extension="https://chromewebstore.google.com/detail/everbee-find-best-selling/oeicpkgdngoghobnbjngekclpcmpgpij";
const analytics="https://help.everbee.io/en/article/3-product-analytics";
const out={rel:"noopener noreferrer",target:"_blank"};
const profitClass=n=>n<0?"et-loss":n>0?"et-gain":"";
const percent=n=>n==null?"—":unit(n,"%",1);
const stamp=at=>Number.isFinite(Date.parse(at)) ? new Date(at).toLocaleDateString("fr-FR") : "";
const draft=r=>({address:listingLink(r?.listingId)||"",title:r?.title||"",price:r?.price??"",
  batch:r?.batch??1,monthlySales:r?.monthlySales??"",scenario:Object.hasOwn(scenarios,r?.scenario)?r.scenario:"original"});

function Comparison({data,mode,onPick}) {
  const {results,settings,monthlySales,batch}=data;
  const {unit:chosen,month,plan}=results[mode];
  return <section className="et-results" aria-label="Simulation de vente">
    <p className="et-caption">Coût et marge par pièce si toute la production est vendue. Le stock est vérifié pour une impression du projet entier.</p>
    <div className="et-table" role="group" aria-label="Scénario retenu">
      <div className="et-columns"><span>Filament</span><span>Coût total</span><span>Résultat</span><span>Marge</span></div>
      {Object.entries(scenarios).map(([id,label])=>{
        const {unit:r,plan:p}=results[id];
        return <button className="et-columns" type="button" key={id}
          aria-pressed={id===mode} onClick={()=>onPick(id)}>
          <span><i aria-hidden="true"/>{label}</span>
          <span>{money(r?.unitCost)}</span><strong className={profitClass(r?.netPerPiece)}>{money(r?.netPerPiece)}</strong>
          <span>{percent(r?.margin)}</span>
          <small>{p.status==="ok"?"Stock suffisant":p.status==="missing"?"Stock insuffisant":"Stock à vérifier"}</small>
        </button>;
      })}
    </div>
    <p className="et-info">{plan.reason}</p>
    {chosen&&<>
      <div className="et-kpis">
        <div><span>Seuil par pièce</span><b>{money(chosen.breakEven)}</b></div>
        <div><span>Prix à {percent(settings.margin)} de marge</span><b>{money(chosen.suggested)}</b></div>
      </div>
      {month ? <div className="et-month" aria-live="polite">
        <div><span>Résultat mensuel estimé</span><b className={profitClass(month.net)}>{money(month.net)}</b></div>
        <p>Pour {fmt(monthlySales,0)} vente{monthlySales===1?"":"s"} au prix indiqué, le chiffre d’affaires serait de {money(month.revenue)}.</p>
        <p>{fmt(month.plates,0)} impression{month.plates===1?"":"s"} du projet · {unit(month.hours,"h",1)} · {unit(month.kg,"kg",3)}
          {month.surplus>0?" · "+fmt(month.surplus,0)+" pièce"+(month.surplus>1?"s":"")+" en surplus":""}</p>
      </div> : <p className="et-info">Volume mensuel inconnu. Renseigne une estimation pour projeter le résultat du mois.</p>}
      <details className="et-breakdown">
        <summary>Coûts et frais par pièce</summary>
        <dl>{[
          ["Filament",chosen.filament],["Électricité",chosen.electricity],
          ["Entretien et amortissement",chosen.maintenance+chosen.amortization],
          ["Emballage et envoi",chosen.packaging+chosen.shipping],["Main-d’œuvre",chosen.labour],
          ["Frais fixes",chosen.fixedFees],["Frais variables · "+percent(settings.fee),chosen.variableFees]
        ].map(([label,n])=><div key={label}><dt>{label}</dt><dd>{money(n/batch)}</dd></div>)}</dl>
        <p className="et-info">Tarifs de Rentabilité, avec {percent(settings.loss)} de pertes. Chaque vente correspond à une pièce. La projection mensuelle inclut les lots entiers et leur surplus.</p>
      </details>
      {settings.machine==null&&<p className="et-info">Calcul partiel. Le prix de la machine manque pour intégrer son amortissement.</p>}
    </>}
  </section>;
}

function Listings({db,model,version,update,notify,spec,profileId}) {
  const all=(Array.isArray(model.etsy)?model.etsy:[]).filter(r=>r?.modelId===model.id && listingLink(r.listingId));
  const records=all.filter(r=>r.versionId===version.id && String(r.profileId??"")===profileId);
  const other=all.filter(r=>!records.includes(r));
  const profileName=model.mw?.profile || profileId;
  const [selected,select]=useState(records[0]?.listingId||"");
  const current=records.find(r=>r.listingId===selected);
  const [form,setForm]=useState(()=>draft(current));
  const [error,setError]=useState("");
  const [remove,askRemove]=useState(false);
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const address=listingLink(listingId(form.address));
  const data=compareListing(db,spec,form);
  const patch=change=>{setForm({...form,...change});setError("");askRemove(false);};
  const input=name=>({value:form[name],onChange:e=>patch({[name]:e.target.value})});
  function choose(record){
    select(record?.listingId||"");setForm(draft(record));setError("");askRemove(false);
  }
  async function save(deleting=false){
    if(pending.current)return;
    pending.current=true;
    setBusy(true);setError("");
    try {
      const next=deleting?null:savedListing(form,model,version,spec,profileId);
      const etsy=replaceListing(model,current,next);
      const text=deleting?"Lien Etsy retiré":current?"Annonce Etsy mise à jour":"Annonce Etsy associée";
      const saved=await update(history({...model,etsy},text+" · "+version.label));
      if(!saved) {setError("La fiche n’a pas été enregistrée. Vérifie la synchronisation.");return;}
      choose(next||records.find(r=>r!==current));
      notify?.(text);
    } catch(e) {setError(e.message||"Impossible d’enregistrer cette annonce.");}
    finally {pending.current=false;setBusy(false);}
  }
  return <section className="et-compare" aria-label="Comparaison Etsy">
    <div className="et-line">
      <h3>Comparer sur Etsy</h3>
      <a className="et-link" href={"https://www.etsy.com/fr/search?q="+encodeURIComponent(model.name)} {...out}><Search size={15}/>Produits similaires</a>
    </div>
    <p className="et-info">{model.name} · {version.label}{profileName?" · Profil "+profileName:""} · {unit(spec.grams,"g")} · {duration(spec.seconds)}</p>
    {records.length>0&&<div className="et-select">
      <select aria-label="Annonces liées à ce profil" disabled={busy} value={selected}
        onChange={e=>choose(records.find(r=>r.listingId===e.target.value))}>
        {!selected&&<option value="">Nouvelle annonce</option>}
        {records.map(r=><option key={r.listingId} value={r.listingId}>{r.title||"Annonce "+r.listingId} · {money(r.price)}</option>)}
      </select>
      <button type="button" className="btn small" disabled={busy||!selected} onClick={()=>choose(null)}><Plus size={16}/>Ajouter</button>
    </div>}
    {current&&<p className="et-info">Relevé du {stamp(current.checkedAt)} · {scenarios[form.scenario]}
      {(current.grams!==spec.grams || current.seconds!==spec.seconds) && " · Tranchage modifié depuis ce relevé"}</p>}
    <fieldset className="et-fields" disabled={busy}>
      <label className="field">Lien de l’annonce
        <span className="et-select"><input type="url" maxLength={4096} placeholder="https://www.etsy.com/fr/listing/…" {...input("address")}/>
          {address&&<a href={address} {...out} className="icon" aria-label="Ouvrir cette annonce Etsy"><ExternalLink size={16}/></a>}
        </span>
      </label>
      <label className="field">Nom ou variante de l’article
        <input type="text" maxLength={120} placeholder="Facultatif" {...input("title")}/>
      </label>
      <div className="et-inputs">
        <label className="field">Prix unitaire (€)<input type="text" inputMode="decimal" placeholder="Prix observé" {...input("price")}/></label>
        <label className="field">Pièces vendables / projet<input type="text" inputMode="numeric" {...input("batch")}/></label>
        <label className="field">Ventes / mois<input type="text" inputMode="numeric" placeholder="Inconnu" {...input("monthlySales")}/></label>
      </div>
    </fieldset>
    <p className="et-info">Reporte ici l’estimation de ventes de l’annonce fournie par <a href={extension} {...out}>EverBee</a>. Ce chiffre n’est pas certifié. <a href={analytics} {...out}>Lire la méthode</a></p>
    {data.results ? <Comparison data={data} mode={form.scenario} onPick={scenario=>!busy&&patch({scenario})}/> :
      <p className="et-info" role="status">{form.price===""?"Saisis le prix observé pour comparer les trois scénarios.":data.error}</p>}
    {error&&<p role="alert" className="et-loss">{error}</p>}
    <div className="et-line">
      {remove ? <>
        <button type="button" className="btn small" disabled={busy} onClick={()=>askRemove(false)}>Annuler</button>
        <button type="button" className="btn small" disabled={busy} onClick={()=>save(true)}>Confirmer le retrait du lien</button>
      </> : <>
        <button type="button" className="btn black" disabled={busy} onClick={()=>save()}>{busy?"Enregistrement…":current?"Actualiser le relevé":profileId?"Lier à ce profil":"Lier à cette version"}</button>
        {current&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>askRemove(true)}><Trash2 size={15}/>Retirer le lien</button>}
      </>}
    </div>
    {other.length>0&&<details className="et-breakdown">
      <summary>Autres profils et versions · {other.length}</summary>
      {other.map(r=><p key={JSON.stringify([r.versionId,r.profileId,r.listingId])} className="et-info">
        <a href={listingLink(r.listingId)} {...out}>{r.title||"Annonce "+r.listingId}</a>
        {" · "+(model.versions.find(v=>v.id===r.versionId)?.label||"Ancienne version")}
        {r.profileId?" · Profil "+r.profileId:""} · {money(r.price)}
      </p>)}
    </details>}
    <p className="et-info">Vérifie la licence du modèle avant toute vente. La comparaison ne donne aucun droit de commercialisation.</p>
  </section>;
}

export default function EtsyCompare(props) {
  const spec=modelSpec(props.model,props.version)||{};
  const profileId=String(props.model.mw?.profileId || props.model.mw?.profile || "");
  return <Listings key={JSON.stringify([props.model.id,props.version.id,profileId])} {...props} spec={spec} profileId={profileId}/>;
}
