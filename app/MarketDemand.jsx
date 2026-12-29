'use client'
import React,{useState} from 'react'
import {ArrowUpRight,ChartNoAxesCombined,ExternalLink,Search} from 'lucide-react'
import {fmt} from './data.js'
import {listingLink} from './etsy.js'
import {send} from './MarketVolumes.jsx'
import {WindowSummary,ReviewHistory,signalText} from './ReviewHistory.jsx'
import './marketDemand.css'

const day=d=>new Date(d+'T12:00Z').toLocaleDateString('fr-FR')
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date())
const out={rel:'noreferrer noopener',target:'_blank'}
const diff=n=>n>0?'+'+fmt(n):fmt(n)
const amount=n=>n<1?'moins de 1 vente':'≈ '+fmt(n,0)+(Math.round(n)===1?' vente':' ventes')
const windowLabel=p=>day(p.from)+' au '+day(p.to)
const legacy=i=>i.badge?(i.age?'Badge repéré il y a ≈ '+i.age+' mois':'Badge sans date précise'):'Badge non vérifié'
const badgeText=({item,demand:{badge,period}})=>period?.concordant?'Best-seller et hausse des avis sur la période':
  badge?(badge.badge?'Best-seller le ':'Badge absent le ')+day(badge.date):legacy(item)
export function Method(){
  return <details className="mk-costs md-method"><summary>Comment Strate estime les ventes</summary>
    <p>Le compteur public Etsy additionne les ventes de toute la boutique. Pour isoler une fiche, Strate compare sa part dans les nouveaux avis du vendeur. Les ventes exactes de cet objet restent inconnues sans données du vendeur.</p>
    <p>Exemple fictif sur sept jours. La boutique gagne 10 ventes, cinq acheteurs laissent un avis dont deux sur cette fiche. Strate attribue environ 4 ventes à la fiche sur ces sept jours (10 × 2 ÷ 5). Le badge ne change jamais ce chiffre.</p>
    <p><b>Avis sur 30 jours.</b> Strate compte les dates de publication retrouvées sur la fiche et les avis de boutique qui renvoient à son numéro. La fenêtre se termine au dernier relevé, quel que soit le filtre de période. Le scénario applique à ces avis le rapport historique entre ventes et évaluations du vendeur. Cette approximation est très sensible aux avis manquants et aux délais. <a className="mk-link" href="https://help.etsy.com/hc/fr/articles/115013293148" {...out}>Délai des avis sur Etsy</a></p>
    <p><b>Évolution des compteurs.</b> Pour chaque boutique, on retient la première et la dernière date de la période où ventes et avis du vendeur sont connus. Les avis de la fiche doivent être disponibles à ces deux dates.</p>
    <p><b>Ventes estimées = hausse des ventes de la boutique × nouveaux avis de la fiche ÷ nouveaux avis de toute la boutique.</b> La part des articles absents du suivi reste libre. Les variantes d’une annonce sont réunies.</p>
    <p>Le calcul suppose qu’un acheteur a la même probabilité de laisser un avis pour chaque produit et que la répartition des achats varie peu. Les avis peuvent arriver tard et les annulations réduire le compteur. Un article peut se vendre sans recevoir de nouvel avis.</p>
    <p>Strate attend au moins cinq nouveaux avis boutique et un avis supplémentaire sur la fiche. Une période de moins de 14 jours, moins de 20 nouveaux avis boutique, moins de trois sur la fiche ou un relevé indexé rendent le résultat fragile. Ces seuils sont des choix de prudence.</p>
    <p>Le badge Best-seller sert à repérer les signaux concordants sur la période. Il ne chiffre pas les ventes. Un ancien badge, un panier ou le statut du vendeur ne servent jamais à calculer un volume.</p>
    <p>Le scénario cumulé applique la part de tous les avis de l’annonce à toutes les ventes de la boutique au même jour. Les différences d’ancienneté et de clientèle peuvent fortement le fausser. Les exports EverBee restent séparés.</p>
    <p><a className="mk-link" href="https://help.etsy.com/hc/fr/articles/360024112734" {...out}>Compteur Etsy <ExternalLink size={14}/></a> · <a className="mk-link" href="https://www.etsy.com/fr/legal/buyers/" {...out}>Délai des avis <ExternalLink size={14}/></a></p>
  </details>
}
export function DemandLine({group}){
  const {period:p,simulation:s,dated}=group.demand
  const w=group.demand.window
  if(!p&&w?.count)return <div className="md-line">Fiche · {signalText(w)}{w.scenario?' · Simulation très incertaine · '+amount(w.scenario.units):''}</div>
  if(!p&&!s&&!dated)return null
  return <div className="md-line">{p?'Estimation fiche · '+amount(p.units)+' en '+p.days+' j · '+p.confidence:
    'Fiche · suivi des avis en cours'}</div>
}
function Capture({item,onDone}){
  const [busy,setBusy]=useState(false),[message,status]=useState('')
  async function submit(e){
    e.preventDefault()
    const form=e.currentTarget,fields=new FormData(form)
    const read=k=>fields.get(k)===''?null:Number(fields.get(k))
    const entry={id:item.id,shop:item.shop,seen:item.date,source:listingLink(item.id),indexed:false,
      reviews:read('reviews'),shopReviews:read('shopReviews'),badge:fields.get('badge')===''?null:fields.get('badge')==='yes'}
    if(entry.badge==null&&entry.reviews==null&&entry.shopReviews==null)return status('Renseigne au moins un compteur ou un badge.')
    setBusy(true)
    try{
      const data=await send('evidence',today(),[entry])
      status(data.added+' donnée(s) ajoutée(s) · '+data.existing+' déjà présentes · '+data.conflicts+' conflit(s) ignoré(s).')
      form.reset();onDone()
    }catch(err){status(err.message)}finally{setBusy(false)}
  }
  return <details className="mk-costs"><summary>Compléter le relevé du jour</summary>
    <p>Recopie les compteurs entiers affichés sur la fiche Etsy. Laisse vide tout chiffre arrondi ou inconnu. Le compteur de ventes se complète dans Boutiques.</p>
    <form className="md-form" onSubmit={submit}>
      <div className="mv-fields">{[['reviews','Avis de la fiche'],['shopReviews','Avis boutique']].map(([key,title])=><label key={key}>{title}<input type="text" inputMode="numeric" name={key} pattern="[0-9]{1,9}" maxLength={9}/></label>)}
      <label>Best-seller<select name="badge"><option value="">Inconnu</option><option value="yes">Présent</option><option value="no">Absent</option></select></label></div>
      <button className="btn black" disabled={busy}>Enregistrer le {day(today())}</button>
      {message&&<p role="status">{message}</p>}
    </form>
  </details>
}
function Cell({point,field}){
  const v=point[field]
  const text=v==null?'—':field==='badge'?(v?'Oui':'Non'):fmt(v)
  const link=point[field+'Link']
  return <td>{link?<a href={link} {...out} title={point[field+'Index']?'Index Etsy':'Observation directe'}>{text}{point[field+'Index']?' *':''}</a>:text}</td>
}
export function DemandDetail({group,onDone}){
  const {period:p,simulation:s,comparison:c,rows,reason}=group.demand
  return <section className="mk-panel md-detail">
    <div className="mk-between"><h2>Estimation pour cette fiche</h2><ChartNoAxesCombined size={21}/></div>
    <p className="mk-small">Etsy affiche les ventes de toute la boutique. Strate estime la part de cet article, toutes variantes réunies.</p>
    {p?<div className="md-box"><b>{amount(p.units)} sur {p.days} jours</b><span>Du {windowLabel(p)} · Fiabilité {p.confidence.toLowerCase()}</span>
      <span>Sur {fmt(p.store)} nouveaux avis de la boutique, {fmt(p.article)} concernent cette fiche ({fmt(100*p.article/p.store,1)} %). Strate applique cette part aux {fmt(p.sales)} ventes supplémentaires de la boutique.</span>
      {p.indexed&&<small>Au moins une valeur provient de l’index Etsy.</small>}</div>:
      <div className="md-box"><strong>Période en attente</strong><span>{reason}</span></div>}
    {c&&<p className="mk-small">Du {windowLabel(c)}, variation des avis de {diff(c.article)} sur la fiche et de {diff(c.store)} pour la boutique.</p>}
    <div className="mk-tags"><span className={p?.concordant?'mk-stock':''}>{badgeText(group)}</span><span>Toutes variantes</span></div>
    <ReviewHistory data={group.demand.window}/>
    {s&&<div className="md-scenario"><strong>Scénario cumulé · {amount(s.units)}</strong>
      <p className="mk-small">Au {day(s.date)}, la fiche rassemble {fmt(s.article)} des {fmt(s.store)} avis de la boutique ({fmt(100*s.article/s.store)} %). On applique cette part aux {fmt(s.total)} ventes cumulées du vendeur.</p>
      <p className="mk-small">Hypothèse très incertaine sur toute l’histoire de la boutique. Aucun rythme mensuel n’en est déduit.</p></div>}
    {rows.length>0&&<><div className="mk-table"><table><thead><tr><th>Date</th><th>Ventes boutique</th><th>Avis boutique</th><th>Avis fiche</th><th>Badge</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.date}><td>{day(row.date)}</td>{['sales','store','article','badge'].map(f=><Cell key={f} point={row} field={f}/>)}</tr>)}</tbody></table></div>
      <small>* Source indexée à la date indiquée. Un tiret indique une valeur inconnue.</small></>}
    <Method/>
    {group.item.shop&&<Capture item={group.item} onDone={onDone}/>}
  </section>
}
export function DemandView({groups,open}){
  const [query,search]=useState(''),[filter,show]=useState(''),[limit,extend]=useState(24)
  const unique=[...new Map(groups.map(g=>[g.item.id,g])).values()]
  const score=({demand:d,item})=>d.period?9:d.window?.scenario?8:d.window?.count?7:d.simulation?5:d.dated?4:d.badge?.badge?3:d.window?.dated?2:item.badge?1:0
  const list=unique.filter(g=>{
    const {item:i,demand:d}=g
    return (!filter||({recent:d.window?.count,dates:d.window?.dated,ratio:d.window?.scenario,period:d.period,paired:d.paired,scenario:d.simulation,badge:d.period?.concordant,pending:!d.period})[filter])&&
      [i.shop,i.title,i.id].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  }).sort((a,b)=>score(b)-score(a)||(b.demand.window?.count||0)-(a.demand.window?.count||0)||(b.demand.period?.units||0)-(a.demand.period?.units||0)||
    (b.demand.simulation?.units||0)-(a.demand.simulation?.units||0)||a.item.title.localeCompare(b.item.title,'fr'))
  const n=unique.filter(g=>g.demand.period).length
  const shops=new Set(unique.filter(g=>g.demand.rows.some(r=>r.store!=null)).map(g=>g.item.shop.toLowerCase()))
  return <>
    <p className="mk-small">Les ventes affichées ici concernent chaque fiche, toutes variantes réunies. Le compteur public Etsy concerne la boutique entière. Les avis servent à estimer la part de chaque article.</p>
    <WindowSummary list={unique}/>
    <details className="mk-costs md-method"><summary>Couverture des compteurs sur la période choisie</summary>
    <div className="mk-kpis">{[['Estimations sur la période',n+' / '+unique.length],['Avis fiche et boutique',unique.filter(g=>g.demand.paired).length],['Boutiques avec avis datés',shops.size],['Badge et hausse des avis',unique.filter(g=>g.demand.period?.concordant).length]].map(([label,count])=><div key={label}><div>{label}</div><b>{count}</b></div>)}</div>
    <p>{n?'Les estimations couvrent les dates indiquées pour chaque vendeur.':'Pas encore assez de relevés comparables pour calculer des variations.'} Les scénarios cumulés couvrent toute l’histoire de la boutique.</p></details>
    <Method/>
    <div className="mk-filters mv-search"><label><Search size={17}/><input aria-label="Rechercher une estimation" type="search" value={query} onChange={e=>{search(e.target.value);extend(24)}} placeholder="Article, boutique, numéro Etsy…"/></label>
      <select aria-label="Filtrer les estimations" value={filter} onChange={e=>{show(e.target.value);extend(24)}}><option value="">Toutes les fiches</option><option value="recent">Avis sur 30 jours</option><option value="ratio">Scénarios sur 30 jours</option><option value="dates">Avec dates d’avis</option><option value="period">Évolution des compteurs</option><option value="badge">Avec badge concordant</option><option value="paired">Avis fiche et boutique</option><option value="scenario">Scénarios cumulés</option><option value="pending">Compteurs en attente</option></select></div>
    <div className="mv-rows md-list">
      {list.slice(0,limit).map(g=>{
        const {item:i,demand:{period:p,simulation:s,rows,window:w}}=g
        const review=rows.find(r=>r.article!=null),store=rows.find(r=>r.store!=null)
        return <button key={i.id} onClick={()=>open(i.uid)}>
          <span className="md-name">{i.image&&<img src={i.image} referrerPolicy="no-referrer" alt="" loading="lazy"/>}<span><b>{i.title}</b><small>{i.shop}</small></span></span>
          <span><b>{p?amount(p.units):w?.scenario?amount(w.scenario.units):'En attente'}</b><small>{p?'Du '+windowLabel(p)+' · '+p.confidence:w?.scenario?'Scénario sur 30 j · très incertain':s?'Scénario cumulé · '+amount(s.units):'Relevés insuffisants'}</small></span>
          <span><b>{w?signalText(w):review?fmt(review.article)+' avis sur la fiche':store?fmt(store.store)+' avis boutique':'Avis à dater'}</b><small>{badgeText(g)}</small></span>
          <ArrowUpRight size={18}/></button>
      })}
      {!list.length&&<p className="mk-start">Aucune fiche pour ces critères.</p>}
    </div>
    {list.length>limit&&<button className="btn mv-more" onClick={()=>extend(n=>n+24)}>Afficher la suite · {limit} sur {list.length}</button>}
  </>
}
