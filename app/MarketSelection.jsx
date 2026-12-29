'use client'
import React,{useState} from 'react'
import {Check,FlaskConical,Heart,TreePine,CalendarDays,TriangleAlert} from 'lucide-react'
import {duration,fmt,money,unit} from './data.js'
import {scenarios} from './etsy.js'
import {occasions,minima,deliveredTest} from './marketSelection.js'
import './marketSelection.css'

const icons={'saint-valentin':Heart,noel:TreePine}
const out={target:'_blank',rel:'noreferrer noopener'}
export function EventFilters({all,event,choose}){
  const counts=occasions.map(e=>({...e,count:all.filter(g=>g.events.includes(e)).length}))
  const labels=counts.filter(e=>e.count||e.id===event||icons[e.id])
  return <div className="ms-events" role="group" aria-label="Événements">
    <strong>Événements</strong>
    <button aria-pressed={!event} onClick={()=>choose('')}>Tous</button>
    {labels.map(e=>{
      const Icon=icons[e.id]||CalendarDays
      return <button aria-pressed={event===e.id} key={e.id} onClick={()=>choose(e.id)}>
        <Icon size={16} aria-hidden="true"/>{e.name} <span>{e.count}</span>
      </button>
    })}
  </div>
}
export function SelectionGuide({count,goal}){
  return <section className="ms-guide">
    <div><h2>{count===1?'Une idée à tester':count+' idées à tester'}</h2>
      <p>Un signal récent sur la fiche, un profil X2D compatible et une marge suffisante après livraison. Vérifie le stock et les droits avant de vendre.</p></div>
    <details className="mk-costs"><summary>Critères de sélection</summary>
      <p>Strate retient une variante par fiche du dernier relevé. La marge au prix test doit atteindre l’objectif de l’atelier{goal!=null?' ('+fmt(goal)+' %)':''}, au moins {money(minima.net)} par vente et {money(minima.hour)} par heure machine. Un profil de comparaison peut différer de l’objet vendu.</p>
      <p>En tête, les volumes récents de l’article, puis les estimations croisées sur la période, puis les avis sur plusieurs dates et enfin les indices isolés. À signal égal, priorité au filament disponible puis au gain horaire. Un badge ou une hausse des ventes de la boutique ne suffit jamais.</p>
      <p>La sélection écarte les profils incompatibles ou non testés sur X2D, les manques de matière, les restrictions de vente repérées et les fêtes hors saison. Si une impression reste à répartir, le stock est à vérifier. Les droits ne sont jamais validés automatiquement.</p>
      <p>Le prix test reprend le prix de l’objet et limite le port facturé au tarif du colis estimé. Le coût inclut le port complet en France métropolitaine et les provisions du relevé. Le colis tient compte de 100 g d’emballage. Ouvre une fiche pour ajuster le prix ou les frais.</p>
    </details>
  </section>
}
export function PickMark(){
  return <span className="ms-mark"><FlaskConical size={16} aria-hidden="true"/>À tester</span>
}
export function PickSummary({group}){
  const {item:i,trial:{test:t,signal,stock}}=group
  return <>
    <div className={'ms-signal'+(signal.level===1?' ms-weak':'')}>{signal.level===1?<TriangleAlert size={17} aria-hidden="true"/>:<Check size={17} aria-hidden="true"/>}{signal.label}</div>
    <div className="mk-small">{unit(i.spec.grams,'g')} · {duration(i.spec.seconds)} · {fmt(i.assumptions.manual)} min de travail</div>
    <div className="mk-between mk-numbers">
      <div><small>Test livré</small><b>{money(t.price)}</b></div>
      <div><small>Marge · {unit(t.rate,'%',0)}</small><b className="mk-good">{money(t.net)}</b></div>
      <div><small>Heure machine</small><b>{money(t.hour)}</b></div>
    </div>
    <div className="mk-tags"><span className="mk-stock">Profil X2D</span>
      <span>{stock==='ok'?scenarios[i.mode]+' en stock':'Stock à vérifier'}</span><span>Droits à vérifier</span>
    </div>
  </>
}
function Estimate({item,mode}){
  const [values,set]=useState({})
  const base=deliveredTest(item,mode)
  if(!base)return null
  const fields=[['price','Prix livré'],['port','Coût du port'],['extra','Autres frais']]
  const raw=k=>values[k]??base[k].toFixed(2).replace('.',',')
  const numeric=k=>/^\d{1,7}([.,]\d{1,2})?$/.test(raw(k))?Number(raw(k).replace(',','.')):NaN
  const t=deliveredTest(item,mode,Object.fromEntries(fields.map(([k])=>[k,numeric(k)])))
  return <div className="ms-calc">
    <div className="mk-between"><h3>Prix test livré en France</h3><span className="mk-small">Etsy livré · {money(base.compare)}</span></div>
    <div aria-live="polite">
      {t?<><div className="ms-metrics">
        <div><small>Prix livré</small><b>{money(t.price)}</b></div>
        <div><small>Marge · {unit(t.rate,'%',1)}</small><b className={t.net>0?'mk-good':'mk-bad'}>{money(t.net)}</b></div>
        <div><small>Gain par heure</small><b>{money(t.hour)}</b></div>
      </div>
      <p className="mk-small">Coût {money(t.cost)} · Seuil {money(t.breakEven)} · Cible {unit(t.goal,'%')} à {money(t.target)}</p></>:
      <p role="alert" className="mk-bad">Indique un prix positif et des frais valides en euros.</p>}
    </div>
    <details className="mk-costs">
      <summary>Simuler mon prix et mes frais</summary>
      <div className="ms-inputs">{fields.map(([key,label])=><label key={key}>{label} (€)
        <input type="text" inputMode="decimal" value={raw(key)} onChange={e=>set({...values,[key]:e.target.value})}/>
      </label>)}</div>
      <button className="mk-link" onClick={()=>set({})}>Rétablir les montants</button>
      <p>Le prix proposé ajoute au prix Etsy le port du vendeur plafonné à {money(base.parcel.price)}. Par défaut, le port complet remplace le port résiduel, avec le montant du relevé comme minimum. Les frais proportionnels portent sur le prix livré.</p>
      <p>Colis estimé à {unit(base.parcel.grams,'g',0)} avec 100 g d’emballage. <a className="mk-link" href="https://www.laposte.fr/tarif-colissimo" {...out}>Colissimo domicile {base.parcel.year}</a>. Vérifie le poids emballé, les accessoires et le temps de préparation. Ajoute ici uniquement les frais manquants.</p>
      <p>Simulation temporaire {mode==='original'?'dans les couleurs du profil':'en '+scenarios[mode].toLowerCase()}. Le classement, le relevé et les réglages de l’atelier restent inchangés.</p>
    </details>
  </div>
}
export function Decision({group}){
  const {item:i,trial:t}=group
  const Icon=t.selected?FlaskConical:TriangleAlert
  return <section className={'mk-panel ms-decision'+(t.selected?' ms-selected':'')}>
    <strong className="ms-mobile-title">{i.title}</strong>
    <h2><Icon size={21} aria-hidden="true"/>{t.selected?'À tester':'Hors sélection'}</h2>
    {t.selected?<><p>{t.signal.label}. Le profil de référence atteint l’objectif de {unit(t.test.goal,'%')} de marge {i.mode==='original'?'dans ses couleurs d’origine':'en '+scenarios[i.mode].toLowerCase()}.</p>
      <p className="mk-small">{t.stock==='ok'?'Filament disponible au relevé. ':'Impression en cours à répartir. Vérifie la bobine. '}Conception et droits de vente à vérifier.</p></>:
      <ul>{t.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
    {i.limits&&<p className="mk-small">{i.limits}</p>}
    {t.test&&<Estimate item={i} mode={i.mode}/>}
  </section>
}
