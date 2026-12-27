"use client";
import React, { useMemo, useState } from "react";
import { Calculator, ChartPie, CircleHelp, Save, SlidersHorizontal, Printer, Zap, ShoppingBag } from "lucide-react";
import { fallbackCosts, readCosts, simulate } from "./profit.js";
import { costHistory } from "./costHistory.js";
import { parisDate, validDate } from "./metrics.js";
import CostPanel, { MachineCard } from "./CostPanel.jsx";
import "./profit.css";

const format = (n, digits = 2) => n.toLocaleString("fr-FR", { maximumFractionDigits: digits });
const money = n => (Math.abs(n) < .0000001 ? 0 : n).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const date = d => new Date(d).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const groups = [
  ["Matériel", [
    ["machine", "Prix de la X2D Combo", "€", "À renseigner"],
    ["lifetime", "Durée d’amortissement", "h"],
    ["ams", "AMS acheté séparément", "€"],
    ["amsLifetime", "Durée de l’AMS séparé", "h"],
    ["accessories", "Accessoires et outillage", "€"],
    ["maintenance", "Maintenance et usure", "€/h"],
  ],Printer,"Pour un Combo, saisis le prix complet et garde l’AMS séparé à 0 €. Les accessoires suivent la durée de la machine."],
  ["Énergie et filament", [
    ["kwh", "Tarif électrique", "€/kWh"],
    ["watts", "Puissance moyenne", "W"],
    ["kg", "Filament par défaut", "€/kg"],
    ["loss", "Plateaux perdus", "%"],
  ],Zap,"Le tarif par défaut complète les prix de bobines manquants. Les kWh mesurés ont priorité sur la puissance moyenne. Le taux de perte sert aux simulations."],
  ["Vente et préparation", [
    ["fee", "Frais variables", "%"],
    ["fixed", "Frais fixes", "€/vente"],
    ["pack", "Emballage", "€/pièce"],
    ["labour", "Main-d’œuvre", "€/pièce"],
    ["shipping", "Expédition à ta charge", "€/pièce"],
    ["margin", "Marge visée", "%"],
  ],ShoppingBag,"Valeurs indicatives pour les simulations. Chaque pièce vendue compte comme une vente."],
];

function Numeric({ label, unit, value, onChange, integer = false, hint = "" }) {
  return <label className="pf-input">
    <span>{label}</span>
    <div>
      <input aria-label={label} type="number" step={integer ? 1 : "any"} min={integer ? 1 : 0} inputMode={integer ? "numeric" : "decimal"}
        value={value ?? ""} placeholder={hint} onChange={event => onChange(event.target.value)} />
      <span>{unit}</span>
    </div>
  </label>;
}

function Dropdown({ label, value, change, children }) {
  return <label className="pf-input">
    <span>{label}</span>
    <div><select aria-label={label} value={value} onChange={event => change(event.target.value)}>{children}</select></div>
  </label>;
}

function inputs(source = {}, measured = false) {
  return {
    grams: source.g ?? "",
    minutes: source.s ? Number((source.s / 60).toFixed(6)) : "",
    batch: source.qty ?? 1,
    energy: measured ? source.kwh ?? "" : "",
  };
}

function Split({ result: r, quantity, settings, hasEnergy, sale }) {
  const segments = [
    ["Filament", r.filament],
    ["Électricité", r.electricity],
    [settings.ams?"Imprimante":"X2D Combo avec AMS", settings.machine==null?null:r.machineAmortization],
    ...(settings.ams?[["AMS séparé",r.amsAmortization]]:[]),
    ...(settings.accessories?[["Accessoires",r.accessoriesAmortization]]:[]),
    ["Maintenance", r.maintenance],
    ["Emballage", r.packaging],
    ["Main-d’œuvre", r.labour],
    ["Expédition", r.shipping],
    ["Frais fixes", r.fixedFees],
    ["Frais variables", r.variableFees],
  ];
  return <section className="pf-box pf-results" aria-live="polite">
    <div className="pf-price">
      <span>Prix conseillé par pièce</span>
      <strong>{money(r.suggested)}</strong>
      <p>Pour une marge de {format(Number(settings.margin))} % sur le prix de vente. Seuil de rentabilité <b>{money(r.breakEven)}</b> par pièce.</p>
    </div>
    <div className="pf-grid pf-figures">
      <div><span>Coût de revient / pièce</span><strong>{money(r.unitCost)}</strong></div>
      <div><span>Résultat / pièce</span><strong className={r.netPerPiece<0?"pf-loss":""}>{money(r.netPerPiece)}</strong></div>
      <div><span>Résultat / heure</span><strong>{money(r.perHour)}</strong></div>
      <div><span>Marge estimée</span><strong>{r.margin === null ? "—" : format(r.margin) + " %"}</strong></div>
    </div>
    <h3>Série de {format(Number(quantity), 0)} pièce{Number(quantity) === 1 ? "" : "s"}</h3>
    <p>{format(r.plates)} plateau{r.plates === 1 ? "" : "x"} · {format(r.hours)} h · {format(r.kg, 3)} kg · {format(r.energy, 3)} kWh</p>
    {r.surplus > 0 && <p>{format(r.surplus)} pièce{r.surplus === 1 ? "" : "s"} en surplus, sans recette associée.</p>}
    {r.runs > r.plates && <p>En moyenne, {format(r.runs)} plateaux à lancer avec les pertes.</p>}
    <dl className="pf-costs">
      <div className="pf-sum"><dt>Ventes à {money(r.price)}{!sale ? " · prix conseillé" : ""}</dt><dd>{money(r.revenue)}</dd></div>
      {segments.map(([label, total]) => <div key={label}><dt>{label}</dt><dd>{total==null?"Non inclus":money(total)}</dd></div>)}
      <div className="pf-sum"><dt>Coût total estimé</dt><dd>{money(r.costTotal)}</dd></div>
      <div className="pf-net"><dt>{r.net<0?"Perte estimée":"Résultat estimé"}</dt><dd className={r.net<0?"pf-loss":""}>{money(r.net)}</dd></div>
    </dl>
    <p>Fabrication seule <b>{money(r.fabrication)}</b> pour la série, dont {money(r.amortization)} d’amortissement.</p>
    <p>{hasEnergy ? "Énergie extrapolée à partir des kWh du plateau." : "Énergie estimée à partir de la puissance moyenne."} {settings.machine == null && "Renseigne le prix de la machine pour inclure son amortissement."}</p>
  </section>;
}

function entryInputs(row) {
  return inputs({g:row.grams,s:row.elapsed,qty:row.qty,kwh:row.kwh},true);
}
const menus=[["history","Coûts du journal",ChartPie],["simulation","Simuler une vente",Calculator],["settings","Matériel et tarifs",SlidersHorizontal]];
const keyOf=row=>row.origin+"-"+row.id;
const pricePerKg=s=>s.price*1000/s.total;

export default function Profit({ db, save, notify, record, editJournal }) {
  // Draft contains edited fields only. Other settings can still refresh in another tab.
  const [draft,setDraft]=useState({});
  const [tab,go]=useState("history");
  const [pending,setPending]=useState(false);
  const cost=useMemo(()=>({...fallbackCosts,...db.settings,...draft}),[db.settings,draft]);
  const params=useMemo(()=>{
    const parsed=readCosts(cost);
    if(cost.since && (!validDate(cost.since)||cost.since>parisDate()))return {error:"Vérifie la date d’achat."};
    return parsed;
  },[cost]);
  const pricing=useMemo(()=>params.error?db.settings:{...params.values,since:cost.since},[db.settings,params,cost.since]);
  const history=useMemo(()=>costHistory(db,pricing),[db,pricing]);
  const jobs=history.rows.filter(r=>r.status==="success");
  const first=jobs.find(r=>r.grams>0 && r.elapsed>0);
  const [basis,setBasis]=useState(first?"journal":"manual");
  const [journalId,setJournalId]=useState(first?keyOf(first):"");
  const [modelId,setModelId]=useState(db.models[0]?.id||"");
  const model=db.models.find(m=>m.id===modelId);
  const [versionId,setVersionId]=useState(model?.versions[0]?.id||"");
  const [run,setRun]=useState(()=>({...(first?entryInputs(first):inputs()),quantity:first?.qty||1,sale:""}));
  const [rate,setRate]=useState(first?.filament!=null && first?.source!=="default"?"history":"default");
  const row=jobs.find(r=>keyOf(r)===journalId);
  const selectedPrice=row?.grams>0 && row.filament!=null ? row.filament*1000/row.grams:null;
  const spools=db.spools.filter(s=>!s.archived&&!s.incoming&&s.price!=null&&s.total>0);
  const spool=spools.find(s=>s.id===rate);
  const kgPrice=rate==="history"?selectedPrice:spool?pricePerKg(spool):null;
  const result=simulate(cost,{...run,kgPrice});
  const dirty=Object.keys(draft).length>0;
  function completeRow(row){
    if(row.origin==="catalog")return record(row.modelId,row.versionId,row.id);
    const source=db.journal?.find(r=>r.id===row.id);
    if(source)editJournal(source);
  }
  const setCost=(k,v)=>setDraft(old=>({...old,[k]:v}));
  const changeTab=next=>{go(next);window.scrollTo(0,0)};
  function fromJournal(job){
    if(job){
      setBasis("journal");setJournalId(keyOf(job));
      setRun(old=>({...old,...entryInputs(job),quantity:job.qty||1}));
      setRate(job.grams>0 && job.filament!=null?"history":"default");
    }
    changeTab("simulation");
  }
  function fromModel(m,v=m?.versions[0]){
    setBasis("slice");setModelId(m?.id||"");setVersionId(v?.id||"");
    setRun(old=>({...old,...inputs(v?.meta),quantity:v?.meta?.qty||1}));
    setRate("default");
  }
  function source(value){
    if(value==="journal")return fromJournal(row||jobs[0]);
    if(value==="slice")return fromModel(model||db.models[0]);
    setBasis("manual");setRate("default");setRun({...inputs(),quantity:1,sale:""});
  }
  function control(key,label,unit,integer=false,hint=""){
    return <Numeric {...{label,unit,integer,hint}} value={run[key]} onChange={v=>setRun(old=>({...old,[key]:v}))}/>;
  }
  async function persist(){
    if(pending||params.error)return;
    setPending(true);
    try {
      if(await save({...db,settings:{...db.settings,...params.values,since:cost.since||"",accessoryNote:cost.accessoryNote?.trim()||""}})){
        setDraft({});notify("Tarifs de l’atelier enregistrés");
      }
    } catch {notify("Impossible d’enregistrer les tarifs.")}
    finally{setPending(false)}
  }
  const saveButton=<button type="button" className="pf-save btn primary" disabled={pending||!!params.error||!dirty} onClick={persist}><Save size={16}/>{pending?"Enregistrement…":"Enregistrer les tarifs"}</button>;
  return <div className="pf-wrap">
    <div className="pf-line pf-toolbar">
      <div className="pf-nav" role="group" aria-label="Calcul des coûts">{menus.map(([id,text,Icon])=>
        <button key={id} onClick={()=>changeTab(id)} aria-pressed={tab===id}><Icon size={17}/>{text}</button>)}</div>
      {dirty && <div className="pf-dirty"><span>Modifications non enregistrées</span><button className="pf-link" onClick={()=>setDraft({})} disabled={pending}>Annuler</button>{saveButton}</div>}
    </div>
    {params.error&&<p role="alert" className="pf-notice">{params.error} <button className="pf-link" onClick={()=>changeTab("settings")}>Voir les tarifs</button></p>}
    {tab==="history"&&<CostPanel history={history} cost={pricing} configure={()=>changeTab("settings")} simulateRow={fromJournal} completeRow={completeRow}/>}
    {tab==="settings"&&<div className="pf-layout">
      <div className="pf-stack">
        {groups.map(([group,fields,Icon,note],index)=><section className="pf-box" key={group}>
          <h2><Icon size={19}/>{group}</h2><p>{note}</p>
          <div className="pf-grid pf-fields">
            {fields.map(([key,label,unit,hint])=><Numeric key={key} {...{label,unit,hint}} value={cost[key]} onChange={v=>setCost(key,v)}/>)}
            {index===0&&<>
              <label className="pf-input"><span>Date d’achat</span><input type="date" max={parisDate()} value={cost.since||""} onChange={e=>setCost("since",e.target.value)}/></label>
              <label className="pf-input"><span>Détail des accessoires</span><input type="text" maxLength={140} placeholder="Facultatif" value={cost.accessoryNote||""} onChange={e=>setCost("accessoryNote",e.target.value)}/></label>
            </>}
          </div>
        </section>)}
        <div className="pf-line"><button className="btn primary" disabled={pending||!!params.error||!dirty} onClick={persist}><Save size={16}/>Enregistrer les paramètres</button><p>Ces tarifs sont partagés avec ton atelier privé.</p></div>
      </div>
      <div className="pf-stack pf-side">
        <MachineCard cost={pricing} totals={history.totals}/>
        <section className="pf-box">
          <h2>Impact sur le journal</h2>
          <p>Coût de fabrication estimé pour {history.totals.count} tâches</p>
          <strong className="pf-amount">{history.totals.total==null?"—":money(history.totals.total)}</strong>
          <p>{history.totals.completeCount} tâches entièrement chiffrées. Les montants connus des tâches partielles sont inclus.</p>
          <p>La date d’achat fixe le début de la période. Les impressions avec un coût enregistré gardent leurs tarifs. Les prix de tes bobines servent à valoriser les autres impressions attribuées.</p>
        </section>
      </div>
    </div>}
    {tab==="simulation"&&<div className="pf-layout">
      <div className="pf-stack">
        <section className="pf-box">
          <div className="pf-line"><h2>Plateau à chiffrer</h2><button className="pf-link" onClick={()=>changeTab("settings")}>Régler les tarifs</button></div>
          <Dropdown label="Source du plateau" value={basis} change={source}>
            {!!jobs.length&&<option value="journal">Impression du journal</option>}
            {!!db.models.length&&<option value="slice">Modèle de la collection</option>}
            <option value="manual">Saisie libre</option>
          </Dropdown>
          {basis==="journal"&&<Dropdown label="Impression réussie" value={journalId} change={id=>fromJournal(jobs.find(r=>keyOf(r)===id))}>
            {jobs.map(j=><option key={keyOf(j)} value={keyOf(j)}>{date(j.date)} {j.time} · {j.title}{j.plate?" · Pl. "+j.plate:""}</option>)}
          </Dropdown>}
          {basis==="slice"&&<div className="pf-grid pf-fields">
            <Dropdown label="Modèle" value={modelId} change={id=>fromModel(db.models.find(m=>m.id===id))}>
              {db.models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
            </Dropdown>
            {!!model?.versions.length&&<Dropdown label="Version" value={versionId} change={id=>fromModel(model,model.versions.find(v=>v.id===id))}>
              {model.versions.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}
            </Dropdown>}
          </div>}
          <Dropdown label="Prix du filament" value={rate} change={setRate}>
            {basis==="journal"&&selectedPrice!=null&&<option value="history">Coût du journal · {money(selectedPrice)}/kg</option>}
            <option value="default">Tarif par défaut · {money(+cost.kg)}/kg</option>
            {spools.map(s=><option key={s.id} value={s.id}>{[s.slot||"Réserve",s.brand,s.material,s.colorName||s.color,money(pricePerKg(s))+"/kg"].join(" · ")}</option>)}
          </Dropdown>
          <div className="pf-grid pf-fields">
            {control("minutes","Durée du plateau","min")}
            {control("grams","Filament du plateau","g")}
            {control("energy","Énergie mesurée","kWh",false,"Automatique")}
            {control("batch","Pièces par plateau","pièces",true)}
          </div>
          <p className="pf-tip"><CircleHelp size={17}/>{basis==="journal" && !row?.qty?"Quantité inconnue dans le journal. Vérifie le nombre de pièces par plateau avant de fixer un prix. ":"Vérifie le nombre de pièces. "}Sans mesure, le calcul utilise {cost.watts} W à {format(+cost.kwh,5)} €/kWh. La simulation ne modifie ni le journal ni le stock.</p>
        </section>
        <section className="pf-box">
          <h2>Vente de la série</h2>
          <div className="pf-grid pf-fields">
            {control("quantity","Quantité à vendre","pièces",true)}
            <Numeric label="Marge visée" unit="%" value={cost.margin} onChange={v=>setCost("margin",v)}/>
          </div>
          {control("sale","Prix de vente par pièce à tester","€",false,"Prix conseillé par défaut")}
          <p>La simulation compte les plateaux entiers et répartit les surplus sur les pièces vendues. Les frais fixes, l’emballage, l’expédition et la main-d’œuvre s’appliquent par pièce vendue.</p>
        </section>
        {!result.error&&<section className="pf-box pf-return">
          <h2>Quand l’achat sera-t-il couvert ?</h2>
          {result.investment==null?<p>Ajoute le prix du matériel dans les tarifs.</p>:result.paybackLots==null?
            <p>À ce prix, les ventes ne dégagent rien pour couvrir l’investissement.</p>:<>
            <strong className="pf-amount">{format(result.paybackLots*Number(run.quantity),0)} pièces</strong>
            <p>{format(result.paybackLots)} séries identiques pour couvrir {money(result.investment)} d’équipement à partir de zéro.</p>
          </>}
          <p>Chaque série dégage {money(result.contribution)} avant amortissement. Le calcul déduit les autres charges indiquées. Il exclut les taxes et cotisations non saisies.</p>
        </section>}
      </div>
      {result.error?<section className="pf-box" aria-live="polite"><h2>Estimation</h2><p>{result.error}</p></section>:
        <Split result={result} quantity={run.quantity} settings={params.values} hasEnergy={run.energy!==""} sale={run.sale}/>}
    </div>}
  </div>;
}
