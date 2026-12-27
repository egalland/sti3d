'use client'
import React from 'react'
import {fmt} from './data.js'
const day=d=>new Date(d+'T12:00Z').toLocaleDateString('fr-FR')
const out={rel:'noreferrer noopener',target:'_blank'}
export const signalText=w=>w.count?fmt(w.count)+' avis visible'+(w.count>1?'s':'')+' sur 30 j':
  w.complete?'0 avis sur 30 j':w.dated?'Dernier avis retrouvé le '+day(w.days[0].date):'Dates indisponibles'
export function WindowSummary({list}){
  const found=list.filter(g=>g.demand.window)
  if(!found.length)return null
  const windows=found.map(g=>g.demand.window)
  const withDates=windows.filter(w=>w.dated).length
  const complete=windows.filter(w=>w.complete).length
  const {from,to}=windows[0]
  return <section className="mk-panel md-guide">
    <div className="mk-between"><h2>Avis des 30 derniers jours</h2><small>Du {day(from)} au {day(to)}</small></div>
    <div className="mk-totals">{[
      ['Fiches avec dates',withDates+' / '+list.length,windows.reduce((n,w)=>n+w.dated,0)+' avis datés au total'],
      ['Avis sur 30 jours',windows.reduce((n,w)=>n+w.count,0),'sur '+windows.filter(w=>w.count).length+' fiches'],
      ['Scénarios sur 30 j',windows.filter(w=>w.scenario).length,'selon le taux d’avis du vendeur']
    ].map(([label,n,detail])=><div key={label}><small>{label}</small><b>{n}</b><span>{detail}</span></div>)}</div>
    <p className="mk-small">{complete===1?'Une seule fiche a un historique complet.':complete+' fiches ont un historique complet.'} Les extraits Etsy peuvent omettre des avis et les acheteurs peuvent répondre bien après la livraison. Ces scénarios sont très incertains. Ils restent séparés des variations de compteurs et des volumes EverBee.</p>
  </section>
}
export function ReviewHistory({data:w}){
  if(!w)return null
  const {scenario:s}=w
  return <div className="md-window">
    <div className="mk-between"><h3>Avis sur 30 jours</h3><span className="mk-small">{day(w.from)} – {day(w.to)}</span></div>
    <strong>{signalText(w)} · {w.complete?'Historique complet':w.dated?'Extraits partiels':'À compléter'}</strong>
    {s?<div className="md-box"><b>Scénario sur 30 j · ≈ {fmt(s.units,0)} ventes</b>
      <span>{w.count} avis retrouvé{w.count>1?'s':''} × {s.rounded?'environ ':''}{fmt(s.sales)} ventes / {fmt(s.ratings)} évaluations de la boutique.</span>
      <small>Rapport historique du vendeur au {day(s.asOf)}{s.rounded?' · compteur arrondi':''}. {s.source&&<a href={s.source} {...out}>Source Etsy</a>}</small>
      <small>Très incertain. Ce calcul suppose un taux d’avis stable. Les avis manquants et le délai de publication peuvent fortement modifier le résultat. Ce chiffre ne constitue ni un minimum ni un total observé.</small>
    </div>:<p className="mk-small">{w.count?'Le rapport ventes/évaluations de ce vendeur est indisponible ou incohérent.':'Aucun avis daté de la période n’a été retrouvé. Cela ne permet pas de conclure à zéro vente.'}</p>}
    {w.dated>0&&<details className="mk-costs"><summary>Consulter les dates des avis ({fmt(w.dated)})</summary>
      <div className="mk-table"><table><thead><tr><th>Publication</th><th>Avis</th><th>Source</th></tr></thead>
      <tbody>{w.days.map(p=><tr key={p.date}><td>{day(p.date)}{p.date>=w.from?' •':''}</td><td>{p.n}</td><td><a href={p.source} {...out}>{p.source.includes('/shop/')?'Boutique':'Fiche Etsy'}</a></td></tr>)}</tbody></table></div>
      <p>• Avis publié dans les 30 jours. Les extraits répétés d’une même date sont dédoublonnés entre les sources. Dernière recherche le {day(w.checked)}.</p>
    </details>}
  </div>
}
