"use client";
import React, {useState} from "react";
import {ArrowUpRight, Box, Clock3, Printer, Search, Settings2, Zap} from "lucide-react";
import {fmt, money, duration, fileUrl, unit} from "./data.js";
import {labels} from "./journal.js";

const sourceNames={stock:"Prix des bobines",saved:"Coût enregistré",default:"Tarif par défaut utilisé",unknown:"Poids ou tarif inconnu"};
const shortDate=d=>d?.split("-").reverse().join("/");
const euro=n=>n>0 && n<.01 ? unit(n,"€",4) : money(n);
const sum=(...v)=>v.some(Number.isFinite)?v.reduce((a,b)=>a+(b||0),0):null;
const sections=(t,s)=>[
  ["Filament",t.filament,"#fa5529",unit(t.grams,"g")],
  ["Électricité",t.electricity,"#0aaf9b",unit(t.energy,"kWh",3)],
  [s.ams?"Imprimante":"X2D et AMS",t.machine,"#7388ed",duration(t.elapsed)],
  ...(s.ams?[["AMS séparé",t.ams,"#ac78dc","Amortissement"]]:[]),
  ...(s.accessories?[["Accessoires",t.accessories,"#d69d40","Amortissement"]]:[]),
  ["Entretien",t.maintenance,"#98a0ac",money(s.maintenance)+"/h"]
];
export function MachineCard({cost:s,totals:t,configure}) {
  const capital=s.machine==null?null:s.machine+s.ams+s.accessories;
  const hourly=s.machine==null?null:(s.machine+s.accessories)/s.lifetime+s.ams/s.amsLifetime;
  const done=capital==null?null:t.count?t.amortization:0;
  const percent=capital>0&&done!=null?Math.min(100,done/capital*100):null;
  return <section className="pf-box pf-machine">
    <div className="pf-line"><h2><Printer size={19}/> Matériel</h2>{configure&&<button className="pf-link" onClick={configure}><Settings2 size={16}/> Ajuster</button>}</div>
    <dl className="pf-costs">
      <div><dt>{s.ams?"Imprimante":"X2D Combo"}</dt><dd>{s.machine==null?"À renseigner":money(s.machine)}</dd></div>
      <div><dt>AMS</dt><dd>{s.ams?money(s.ams):"Inclus dans le Combo"}</dd></div>
      <div><dt>Accessoires</dt><dd>{money(s.accessories)}</dd></div>
      <div className="pf-sum"><dt>Investissement initial</dt><dd>{money(capital)}</dd></div>
    </dl>
    <div className="pf-meter">
      <div className="pf-line"><span>Amortissement à l’usage</span><strong>{capital?unit(percent,"%",2):"—"}</strong></div>
      {percent!=null&&<progress value={percent} max="100" aria-label="Part du matériel amortie à l’usage"/>}
      <p>{capital==null?"Ajoute le prix d’achat pour calculer l’amortissement.":done==null?"Durées manquantes pour calculer l’amortissement.":<>
        <b>{money(done)}</b> répartis sur les impressions · {money(Math.max(0,capital-done))} à amortir.
      </>}</p>
    </div>
    <div className="pf-hour">
      <Clock3 size={18}/><span>Amortissement horaire</span><b>{unit(hourly,"€/h",4)}</b>
    </div>
    <div className="pf-hour"><Zap size={18}/><span>Électricité à {unit(s.watts,"W")}</span><b>{s.watts?unit(s.watts*s.kwh/1000,"€/h",4):"—"}</b></div>
    <p>L’amortissement suit les heures connues. Les ventes nécessaires pour récupérer l’achat se calculent dans le simulateur.</p>
  </section>;
}
function Distribution({totals:t,cost:s}) {
  const segments=sections(t,s);
  const partial=t.completeCount<t.count;
  let cursor=0;
  return <section className="pf-box pf-distribution">
    <div className="pf-line"><h2>Coût de fabrication</h2><span className="pf-tag">{partial?"Estimation partielle":"Estimation"}</span></div>
    <div className="pf-chart">
      <div className="pf-ring">
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <circle cx="80" cy="80" r="68" stroke="var(--wash)"/>
          {t.total>0&&segments.map(([name,value,color])=>{
            if(!value)return null;
            const size=100*value/t.total,start=cursor;
            cursor+=size;
            return <circle key={name} cx="80" cy="80" r="68" pathLength="100" stroke={color}
              strokeDasharray={Math.max(size-Math.min(.55,size/6),.001)+" 100"} strokeDashoffset={-start} />;
          })}
        </svg>
        <div><strong>{money(t.total)}</strong><span>{t.count} tâche{t.count!==1?"s":""}</span></div>
      </div>
      <div className="pf-legend">{segments.map(([name,value,color,detail])=><div key={name}>
        <i style={{background:color}}/><div>{name}<small>{detail}</small></div>
        <b>{euro(value)}</b></div>)}</div>
    </div>
    <div className="pf-highlights">
      <div><span>Matière et énergie</span><b>{money(sum(t.electricity,t.filament))}</b></div>
      <div><span>Matériel amorti</span><b>{money(t.amortization)}</b></div>
      <div><span>Temps machine</span><b>{duration(t.elapsed)}</b></div>
    </div>
    <p>Prix des bobines utilisés pour {t.stockCount} tâches · {t.energyEstimatedCount} estimations d’énergie · {unit(s.kwh,"€/kWh",5)}.</p>
    {partial && <p className="pf-notice">Coûts complets pour {t.completeCount} tâches sur {t.count}. Le total inclut les montants connus des autres tâches, y compris les annulations.</p>}
  </section>;
}

export default function CostPanel({history,cost,configure,simulateRow,completeRow}){
  const [query,search]=useState(""), [filter,choose]=useState("all"), [max,show]=useState(12);
  const {rows,totals}=history;
  const matches=rows.filter(r=>(filter==="all" || (filter==="partial"?!r.complete:filter==="stopped"?r.status!=="success":r.status===filter)) &&
    [r.title,r.plate,shortDate(r.date),r.material].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="pf-line pf-period"><span>{cost.since?"Depuis le "+shortDate(cost.since):"Tout le journal"} · Tâches terminées</span>
      <button className="pf-link" onClick={()=>simulateRow()} >Simuler un prix de vente <ArrowUpRight size={17}/></button>
    </div>
    <div className="pf-summary">
      <Distribution totals={totals} cost={cost}/>
      <MachineCard cost={cost} totals={totals} configure={configure}/>
    </div>
    <section className="pf-box pf-ledger">
      <div className="pf-line">
        <h2>Coût par impression <span className="pf-tag">{matches.length}</span></h2>
        <div className="pf-filter">
          <label><Search size={16}/><input aria-label="Rechercher une impression" placeholder="Nom, date, matière…" type="search" value={query} onChange={e=>{search(e.target.value);show(12)}}/></label>
          <select aria-label="Filtrer le détail" value={filter} onChange={e=>{choose(e.target.value);show(12)}}>
            <option value="all">Toutes</option><option value="success">Réussies</option><option value="stopped">Arrêts</option><option value="partial">Coûts partiels</option>
          </select>
        </div>
      </div>
      <p>Les filtres portent sur le détail. Les montants sont arrondis après addition.</p>
      <div className="pf-head pf-record">{["Impression","Durée","Filament","Électricité","Amortissement","Entretien","Total",""].map(k=><span key={k}>{k}</span>)}</div>
      {matches.slice(0,max).map(r=><article key={r.origin+r.id} className="pf-record">
        <div className="pf-identity">
          {r.preview?<img loading="lazy" src={fileUrl(r.preview)} alt=""/>:<Box size={27}/>}
          <div><b>{r.title}</b><small>{shortDate(r.date)} {r.time} · {labels[r.status]}{r.plate?" · Pl. "+r.plate:""}</small></div>
        </div>
        <div><small>Durée</small>{duration(r.elapsed)}</div>
        <div><small>Filament</small>{euro(r.filament)}<em>{unit(r.grams,"g")} · {sourceNames[r.source]}</em></div>
        <div><small>Électricité</small>{euro(r.electricity)}<em>{r.energyEstimated?"≈ ":""}{unit(r.energy,"kWh",3)}</em></div>
        <div><small>Amortissement</small>{euro(r.amortization)}</div>
        <div><small>Entretien</small>{euro(r.maintenance)}</div>
        <div><small>Total</small><b>{euro(r.total)}</b>{!r.complete&&<em className="pf-incomplete">Partiel</em>}</div>
        <div className="pf-options">
          {r.status==="success"&&<button className="pf-link" aria-label={"Simuler la vente de "+r.title} onClick={()=>simulateRow(r)}>Simuler <ArrowUpRight size={15}/></button>}
          {!r.complete&&(r.elapsed==null||r.grams==null)&&<button className="pf-link" aria-label={"Compléter les données de "+r.title} onClick={()=>completeRow(r)}>Compléter</button>}
        </div>
      </article>)}
      {!matches.length&&<p className="pf-empty">{rows.length?"Aucune impression pour ces filtres.":"Les impressions apparaîtront ici une fois terminées."}</p>}
      {matches.length>max&&<button className="btn" onClick={()=>show(n=>n+25)}>Voir la suite</button>}
    </section>
  </>;
}
