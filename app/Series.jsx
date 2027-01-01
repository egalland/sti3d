'use client'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUpRight,Boxes,Box,Check,ChevronDown,ChevronRight,Download,Heart,Keyboard,Layers3,Minus,Package,Plus,RefreshCw,RotateCcw,Save,Settings2,ShoppingBag,X} from 'lucide-react'
import {duration,fmt,money,shortDate,weight} from './data'
import {listingLink} from './etsy.js'
import {parisDay,validDay} from './market.js'
import {batch,basket,maxUnits,mixedBatch,pilotBatch,scenarios,stockResult,suggestion} from './seriesPlan.js'
import {Egg,Palette,Gift} from 'lucide-react'
import {paintOptions,paintSheets,parcelOptions,isEaster,freight,supplyNames as names,unitFor,supplyPreset} from './seriesKits.js'
import {rateLabel,sizeLabel,offerFor,packLabel} from './seriesSupplies.js'
import Field,{AttachmentDose} from './SeriesField.jsx'
import Supplies from './Supplies.jsx'
import './series.css'
import './coffrets.css'

const inPlan=(offers,s,o)=>!o.market?.out&&s.price===o.price&&offerFor(offers,s)===o
const outside={target:'_blank',rel:'noreferrer noopener'}
const asset=file=>'/api/series?asset='+file
const qty=(n,noun='article')=>fmt(n,0)+' '+noun+(n>1?noun.endsWith('eau')?'x':'s':'')
const percent=n=>n==null?'—':fmt(n,1)+' %'
const colors=rolls=>rolls.map(r=>weight(r.grams)+' en '+r.name).join(' · ')
const date=d=>d?shortDate(d+'T12:00:00Z'):'—'
const costOf=(e,n)=>e.complete?money(n):'—'
const amountOf=(x,num)=>fmt(num,4)+unitFor(x.key)+(x.key==='paint'?' / teinte':'')
const supplyRate=x=>rateLabel(x.key,x.rate)
const countText=p=>p.switch?p.switch+' touche'+(p.switch>1?'s':''):p.unit==='trio'?'3 marque-pages':p.unit==='paire'?'2 porte-clés':p.pc===1?'1 pièce':p.pc+' pièces'
const gainClass=n=>n>0?'sr-gain':'sr-warning'
const pluralUnits=(n,p)=>qty(n,p.unit)
const displayDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('fr-FR',{day:'numeric',month:'short'})
const compute=async(url,options)=>{
  const response=await fetch(url,{cache:'no-store',...options})
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data)throw Error(data?.error||'Impossible de lire les séries. Vérifie ta connexion.')
  return data
}

function Disclosure({title,extra,children,open=false}){
  return <details className="sr-disclosure" open={open||undefined}>
    <summary><span>{title}</span>{extra&&<small>{extra}</small>}<ChevronDown size={18}/></summary>
    <div>{children}</div>
  </details>
}
function DownloadFile({file,children}){return <a className="sr-link" download href={asset(file)}><Download size={16}/>{children}</a>}
function Tag({children,tone=''}){return <span className={'sr-tag '+tone}>{children}</span>}
function Metric({label,children,accent=''}){return <div className="sr-metric"><small>{label}</small><strong className={accent}>{children}</strong></div>}
function go(ref){
  ref.current?.focus({preventScroll:true})
  ref.current?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
}
function Step({number,title,children}){
  return <div className="sr-heading"><div><span className="sr-number">{number}</span><h2>{title}</h2></div>{children}</div>
}

function ProductCard({row,active,select,busy}){
  const {p,lot,amount,estimate}=row
  const label=p.quantity!=null?qty(p.quantity,'prévu'):busy&&!row.manual?'Calcul…':amount?(!p.validated?'1 essai':amount+' à préparer'):
    estimate==null?(p.forms?weight(p.one.grams)+' · '+duration(p.one.seconds):'Volume inconnu'):!row.gap?'0 à préparer':'À vérifier'
  return <button type="button" className="sr-product" aria-pressed={active} onClick={select}>
    <span className="sr-photo"><img src={asset(p.img)} alt={'Rendu 3D · '+p.name} width="1200" height="840"/>
      {active&&<span className="sr-selected"><Check size={17}/></span>}</span>
    <span className="sr-body">
      <span className="sr-card-meta">{p.forms?(isEaster(p)?'Pâques':'Saint-Valentin')+' · '+p.pc+' objets':countText(p)} · {p.qty} par plateau</span>
      <strong>{p.name}</strong>
      <span className="sr-result"><Tag tone={amount||p.quantity?'sr-good':''}>{label}</Tag><ChevronRight size={17}/></span>
      <span className="sr-profit"><b className={gainClass(lot.unitNet)}>{costOf(lot,lot.unitNet)}</b> / vente</span>
    </span>
  </button>
}

function Settings({plan,catalog,setGlobals,easter}){
  const s=plan.settings
  const period=easter?catalog.easter:catalog,cutoff=easter?'easterCutoff':'cutoff'
  const field=(k,label,unit='€',max=10000)=><Field label={label} value={s[k]} onChange={v=>setGlobals({[k]:v})} unit={unit} max={max}/>
  return <section className="sr-panel sr-options" aria-label="Hypothèses de calcul">
    <h3>Préparer le stock</h3>
    <div className="sr-fields">
      <label className="sr-field"><span>Dernier jour de vente</span><span className="sr-input">
        <input type="date" value={s[cutoff]} max={period.event} min={new Date(Date.parse(period.event)-365*86400000).toISOString().slice(0,10)}
          onChange={e=>{if(validDay(e.target.value)&&e.target.validity.valid)setGlobals({[cutoff]:e.target.value})}}/></span></label>
      {field('share','Part des ventes d’une fiche comparable','%',100)}
      {field('coverage','Part à préparer en avance','%',100)}
    </div>
    <p>Cette date concerne {period.label} le {date(period.event)}. Ajuste-la selon le transporteur. Chaque fête garde sa propre échéance. Les modèles hors saison se calculent sur 30 jours.</p>
    <h3>Coûts de la série</h3>
    <div className="sr-fields">
      {field('labour','Main-d’œuvre','€/h')}{field('loss','Impressions ratées','%',95)}{field('pack',catalog.easter?'Emballage hors kits':'Emballage par vente')}
      {field('fee','Frais variables','%',99)}{field('fixed','Frais fixes par vente')}{field('margin','Marge visée','%',99)}
    </div>
    <p>Les montants incluent une provision pour les frais de vente. Ajuste-la à ta situation. Les cotisations, la fiscalité, la publicité, les retours et les frais éventuels sans vente restent à part.</p>
    <p>La série reprend les valeurs de l’atelier. Par défaut, les pertes sont d’au moins 5 %, les frais d’au moins 11,64 % et 0,50 € par vente. Si le taux horaire est nul, la simulation démarre à 15 €/h.</p>
    <div className="sr-links"><a className="sr-link" href="#profit">Coûts de l’atelier <ArrowUpRight size={15}/></a>
      <a className="sr-link" href="https://www.etsy.com/legal/fees/" {...outside}>Frais Etsy</a>
      <a className="sr-link" href="https://help.etsy.com/hc/fr/articles/115015628847" {...outside}>Paiement</a>
      <a className="sr-link" href="https://help.etsy.com/hc/fr/articles/1500011073202" {...outside}>Exploitation</a>
      <a className="sr-link" href="https://www.laposte.fr/tarif-lettre-suivie" {...outside}>Lettre suivie</a>
      <a className="sr-link" href="https://www.laposte.fr/tarif-colissimo" {...outside}>Colissimo</a>
    </div>
  </section>
}

function Demand({row,settings,change,evidence,busy}){
  const {bench,p,manual,estimate,days,gap,amount,reason}=row
  return <section className="sr-panel sr-demand">
    <div className="sr-between"><h3>Combien en préparer ?</h3><Tag>{busy?'Calcul…':manual?'Objectif libre':!bench.used.length?'Volume inconnu':bench.fragile?'Confiance faible':'Indicatif'}</Tag></div>
    <div className="sr-metrics">
      <Metric label="Référence Etsy / 30 j">{bench.units==null?'—':'≈ '+fmt(bench.units,1)}</Metric>
      <Metric label={manual?'Tes ventes visées':'Tes ventes simulées'}>{estimate==null?'—':fmt(estimate,1)}</Metric>
      <Metric label="À imprimer d’avance" accent={amount?'sr-gain':''}>{busy&&!manual?'…':pluralUnits(amount,p)}</Metric>
    </div>
    <p>{busy&&!manual?'Lecture de la veille Etsy…':reason}</p>
    <div className="sr-fields sr-pair">
      <Field label="Ventes visées sur la période" integer optional placeholder="Automatique" max={100000} value={p.target} onChange={target=>change({target})}/>
      <Field label="Déjà prêts à vendre" integer max={100000} value={p.stock} onChange={stock=>change({stock})}/>
    </div>
    <label className="sr-check"><input type="checkbox" checked={p.validated} onChange={e=>change({validated:e.target.checked})}/>J’ai testé et validé un exemplaire</label>
    <Disclosure title="Détail de l’estimation" extra={bench.used.length+' / '+bench.all.length+' fiches'}>
      <p>{manual?'Ton objectif remplace le calcul Etsy.':bench.units==null?'Aucune fiche avec un volume récent exploitable.':
        fmt(bench.units,2)+' ventes sur 30 j × '+percent(settings.share)+' pour ta boutique × '+days+' j ÷ 30 ≈ '+fmt(estimate,2)+' ventes.'}</p>
      {estimate!=null&&<p>{percent(settings.coverage)} à préparer, arrondi à l’unité, puis retrait de {qty(p.stock,'article')} en stock. Besoin théorique de {qty(gap,'article')}.</p>}
      <p>La médiane est calculée par boutique, puis entre boutiques. Une même fiche avec plusieurs options ne compte qu’une fois. {bench.indirect?'Seuls des produits voisins disposent de données. Le rapprochement est indirect.':'Les fiches les plus proches avec un volume exploitable sont prioritaires.'}</p>
      <p>Une fiche sans estimation directe peut être évaluée par les nouveaux avis et la progression des ventes de sa boutique, ou par les avis datés sur la fiche multipliés par le rapport ventes / évaluations de la boutique. Une fenêtre incomplète peut sous-estimer la demande.</p>
      <p>Ces repères couvrent plusieurs pays et toutes les variantes. Ils ne mesurent ni tes commandes ni la demande française. Aucun bonus saisonnier ou Instagram n’est appliqué.</p>
      <p>Avant validation, le conseil est limité à un exemplaire, stock prêt compris. Ensuite, les estimations fragiles sont limitées à un plateau, sauf objectif manuel.</p>
      {evidence?.latest&&<p>Dernier relevé Etsy le {date(evidence.latest)}.</p>}
      <ul className="sr-evidence">{bench.all.map(x=><li key={x.id}>
        <a className="sr-link" href={listingLink(x.id)} {...outside}>{x.title||x.label} <ArrowUpRight size={15}/></a>
        <small>{[x.shop,x.label,x.indirect?'indirect':null,bench.used.includes(x)?'retenue':null].filter(Boolean).join(' · ')}</small>
        {x.method==='reviews'?<span>{x.count} avis {x.complete?'':'visibles '}du {displayDate(x.from)} au {displayDate(x.to)} × {fmt(x.sales,0)} / {fmt(x.ratings,0)} ≈ {fmt(x.units,1)} ventes</span>:
        x.method==='period'?<span>{fmt(x.period.units)} ventes estimées sur {x.period.days} j, soit ≈ {fmt(x.units,1)} sur 30 j.</span>:
          x.units!=null?<span>{fmt(x.units,1)} ventes / 30 j · {x.method==='observed'?'relevé':x.method==='export'?'export EverBee':'estimation'} du {date(x.asOf)}</span>:
          <span>Volume indisponible</span>}
      </li>)}</ul>
    </Disclosure>
  </section>
}

function Materials({row,shown,catalog,setPack,plan}){
  const {p}=row
  return <section className="sr-panel sr-material">
    <div className="sr-between"><h3>Prix des matériaux</h3><Tag>{pluralUnits(shown.n,p)}</Tag></div>
    <div className="sr-supplies">{shown.rolls.map(r=><div key={r.color}>
      <div><b><i style={{background:r.color}}/>PLA mat {r.name}</b>
        <small>{weight(r.grams)} × {money(r.kg)}/kg {r.indicative?'· indicatif':'· bobine'}</small>
        {r.remaining!=null&&<small>{r.estimated?'≈ ':''}{weight(r.remaining)} disponibles sur la bobine</small>}</div>
      <b>{money(r.cost)}</b></div>)}
      {shown.supply.filter(s=>!['box','outer'].includes(s.key)).map(s=><div key={s.key}><div><b>{names[s.key]}</b>
        <small>{amountOf(s,s.required)} · {supplyRate(s)} · {amountOf(s,s.stock)} en réserve</small></div><b>{money(s.cost)}</b></div>)}
      {shown.consumables>0&&<div><span>{p.switch?'Colle':'Adhésif'} · {shown.n} × {money(p.consumables)}</span><b>{money(shown.consumables)}</b></div>}
      <div><b>Matériaux consommés</b><strong>{money(shown.materials)}</strong></div>
    </div>
    {p.kit&&<p>Le coût complet comprend {money(plan.packing[p.kit==='gift'?'outer':'box'].rate)} de carton et {money(plan.kit.protection)} de protection par colis. Ces montants remplacent le forfait d’emballage.</p>}
    <p className={shown.status==='ok'?'':'sr-warning'}>{shown.reason}</p>
    {shown.supply.length>0&&<>
      <div className="sr-charge"><ShoppingBag size={20}/><div><b>{money(shown.buy)} à avancer en fournitures</b>
        {shown.supply.map(x=><span key={x.key}>{names[x.key]} · {x.packs?x.packs+' × '+amountOf(x,x.count)+' à acheter':'disponible'} · reste {amountOf(x,x.left)}</span>)}
        <small>{p.kit?'Boîtes comprises. ':''}Hors port fournisseur. Les lots sont partagés entre les modèles du plan.</small>
      </div></div>
      <Disclosure title="Prix d’achat et réserve" extra="Lot ou unité">
        <p>Renseigne ton stock pour déduire ce que tu as déjà. Les dates de contrôle et l’historique sont dans Fournitures. Vérifie le port et la compatibilité.</p>
        {shown.supply.map(s=><div className="sr-offers" key={s.key}><b>{names[s.key]}</b>
          {catalog.offers[s.key].map(o=><div className="sr-offer" key={o.ref||o.url+o.count}>
            <div><a className="sr-link" href={o.url} {...outside}>{o.name}<ArrowUpRight size={14}/></a>
              <small>{money(o.price)} pour {amountOf(s,o.count)}{s.key==='paint'?', six teintes':o.count>1?' · '+supplyRate({key:s.key,rate:o.price/o.count}):''}</small>
              {o.note&&<small>{o.note}</small>}</div>
            <button type="button" className="btn" disabled={o.market?.out} aria-pressed={inPlan(catalog.offers[s.key],s,o)} onClick={()=>setPack(s.key,{count:o.count,price:o.price,ref:o.ref})}>{o.market?.out?'Indisponible':inPlan(catalog.offers[s.key],s,o)?'Retenu':'Simuler'}</button>
          </div>)}
          <div className="sr-fields sr-three">
            <Field label="Prix du lot" unit="€" value={s.price} onChange={price=>setPack(s.key,{price})}/>
            <Field label={sizeLabel(s.key)} min={1} integer value={s.count} onChange={count=>setPack(s.key,{count})}/>
            <Field label={s.key==='paint'?'ml restants¹':'En réserve'} unit={unitFor(s.key)} max={100000} integer={!unitFor(s.key)} value={s.stock} onChange={stock=>setPack(s.key,{stock})}/>
          </div>
        </div>)}
        {p.kit&&plan.kit.mode==='bulk'&&<p>¹ Saisis le volume restant de la couleur la moins fournie. Le prix du lot comprend les six bidons. Les autres couleurs peuvent avoir un surplus.</p>}
        <p>Les tarifs et les réserves sont communs aux modèles qui utilisent les mêmes fournitures. Les calculs gardent les décimales du prix unitaire.</p>
      </Disclosure>
    </>}
    <a className="sr-link" href="#supplies"><ShoppingBag size={16}/>Toutes les fournitures et les pinces <ArrowUpRight size={15}/></a>
  </section>
}

function Shipping({catalog,change,row}){
  const {p,lot}=row
  const options=parcelOptions(catalog,p)
  if(!options.length)return null
  return <Disclosure title="Comparer les envois en France" extra={money(p.ship)+' / colis'}>
    {p.kit&&<><Field label="Poids du colis fermé" min={1} integer max={catalog.easter.post.at(-1).max} unit="g" value={p.parcel} onChange={parcel=>change({parcel})}/>
      <p>Hypothèse de départ de {row.original.parcel} g, à remplacer après pesée. Le barème suit le poids pour le mode choisi. Une saisie directe du port fixe ton propre tarif.</p>
      <p>Mode actuel · {p.postMode==='custom'?'tarif libre':p.postMode==='relay'?'point de retrait':'domicile'}. Les boîtes de 5 cm de haut excluent la lettre suivie.</p></>}
    <p>Prix livré inchangé. Compare la marge par vente si le plateau est écoulé. Vérifie le poids du colis complet et mesure son épaisseur avec la protection avant de retenir un tarif.</p>
    {options.map((d,i)=><div className="sr-offer" key={d.name}>
      <div><a className="sr-link" {...outside} href={d.url}>{d.name}<ArrowUpRight size={14}/></a>
        <small>{d.condition}</small><b>{money(d.price)} de port · {costOf(lot,lot.unitNet+p.ship-d.price)} de marge</b></div>
      <button aria-pressed={p.ship===d.price&&p.postMode!=='custom'} onClick={()=>change(p.kit?{ship:d.price,postMode:i?'relay':'home'}:{ship:d.price})}>{p.ship===d.price&&p.postMode!=='custom'?'Retenu':'Simuler'}</button>
    </div>)}
  </Disclosure>
}

function Compare({row,plan,change,catalog}){
  const {p,one,lot,chosen,amount}=row
  const q=chosen?.n??0
  const costs=[
    ['PLA',v=>money(v.filament)],
    ...one.supply.filter(s=>!['box','outer'].includes(s.key)).map(s=>[names[s.key],v=>money(v.supply.find(a=>a.key===s.key)?.cost)]),
    ...(p.consumables?[[p.switch?'Colle':'Adhésif',v=>money(v.consumables)]]:[]),
    ['Électricité',v=>money(v.power)],['Machine, AMS et entretien',v=>costOf(v,v.equipment)],
    ['Pertes prévues',v=>costOf(v,v.wastage)],['Conception',v=>money(v.design)],
    ...(p.inbound?[['Port fournisseur',v=>money(v.inbound)]]:[]),
    ['Main-d’œuvre',v=>money(v.labour)],['Emballage',v=>money(v.pack)],['Envoi France',v=>money(v.shipping)],['Frais de vente',v=>money(v.fees)]
  ]
  const many=[
    ['Articles à vendre',v=>v.n],['Pièces à imprimer',v=>v.pieces],
    ['Temps machine',v=>duration(v.seconds)],['Filament',v=>weight(v.grams)],
    ['Matériaux',v=>money(v.materials)],
    ...(p.switch?[['Switchs requis',v=>v.needs.switch]]:[]),
    ...(p.kit?[['Fournitures à acheter',v=>money(v.buy)],['Temps manuel',v=>fmt(v.wrap+v.assembly)+' min']]:[]),
    ['À engager avant vente',v=>costOf(v,v.upfront)],
    ['Coût complet',v=>costOf(v,v.cost)],
    ['Ventes port inclus',v=>money(v.revenue)],
    ['Marge si tout est vendu',v=>costOf(v,v.net),'sr-total'],
    ['Marge / vente',v=>costOf(v,v.unitNet)],['Marge en % du prix',v=>v.complete?percent(v.ratio):'—'],
    ['Marge / h machine',v=>costOf(v,v.perHour)],
    ['Ventes pour couvrir le coût',v=>!v.complete?'—':v.required==null||v.required>v.n?'Hors portée':v.required+' / '+v.n]
  ]
  function table(rows){
    return <table className="sr-table"><thead><tr><th scope="col">Fabrication</th><th scope="col">Unité</th><th scope="col">Plateau</th><th scope="col">Mon plan</th></tr></thead>
      <tbody>{rows.map(([title,fn,style])=><tr key={title} className={style}><th scope="row">{title}</th>
        {[one,lot,chosen].map((v,j)=><td key={j} className={v&&style?gainClass(v.net):''}>{v?fn(v):'—'}</td>)}
      </tr>)}</tbody></table>
  }
  return <section className="sr-panel sr-comparison">
    <div className="sr-between"><h3>Unité ou plateau</h3><Tag><Layers3 size={15}/>{pluralUnits(p.qty,p)} / plateau</Tag></div>
    <p>Un article vendu correspond à {p.pc===1?'une pièce':qty(p.pc,'pièce')+' imprimées'}. Temps et poids issus du tranchage Bambu Studio pour la X2D.</p>
    <div className="sr-fields">
      <Field label="Prix livré / vente" value={p.price} min={.01} unit="€" onChange={price=>change({price})}/>
      <Field label="Port / vente" value={p.ship} unit="€" onChange={ship=>change(p.kit?{ship,postMode:'custom'}:{ship})}/>
      <Field label="Quantité prévue" integer max={maxUnits} value={q} onChange={quantity=>change({quantity})}/>
    </div>
    <div className="sr-chips">
      <button aria-pressed={p.quantity==null} onClick={()=>change({quantity:null})}>Conseil · {amount}</button>
      <button aria-pressed={p.quantity===1} onClick={()=>change({quantity:1})}>Unité</button>
      <button aria-pressed={p.quantity===p.qty} onClick={()=>change({quantity:p.qty})}>Plateau · {p.qty}</button>
      <button aria-pressed={p.quantity===0} onClick={()=>change({quantity:0})}>Retirer du plan</button>
    </div>
    <div className="sr-run">{chosen?<><b>{qty(chosen.cycles,'lancement')}</b> · {[chosen.plates?qty(chosen.plates,'plateau')+' de '+p.qty:null,chosen.partial?'1 plateau de '+chosen.remainder:null,chosen.single?qty(chosen.single,'impression')+' à l’unité':null].filter(Boolean).join(' + ')}
      {chosen.partial&&<div><DownloadFile file={chosen.partial.file}>Plateau × {chosen.remainder} · 3MF</DownloadFile></div>}
      {chosen.single>1&&<span> Le solde est calculé avec des impressions individuelles. Un plateau partiel peut être plus rapide après tranchage.</span>}</>:'Aucun exemplaire dans ton plan. Le plateau reste disponible pour la simulation.'}</div>
    {table(many)}
    <p>Le coût engagé inclut la fabrication, l’assemblage et la conception. Les envois, l’emballage, les frais de vente et jusqu’à 3 min de préparation par colis ne sont comptés qu’à la vente.</p>
    <Shipping {...{catalog,change,row}}/>
    <Disclosure title="Décomposer les coûts" extra="Unité · plateau · plan">
      {table(costs)}
      <div className="sr-fields sr-pair">
        <Field label={p.kit?'Temps hors remplissage':'Temps manuel / vente'} unit="min" value={p.manual} onChange={manual=>change({manual})}/>
        <Field label="Conception / vente" unit="€" value={p.design} onChange={design=>change({design})}/>
        {p.attachment?<AttachmentDose product={p} change={change}/>:(p.switch>0||p.consumables>0||row.original.consumables>0)&&<Field label="Colle ou adhésif / vente" unit="€" value={p.consumables} onChange={consumables=>change({consumables})}/>}
        {(p.ring>0||p.kit)&&<Field label="Port fournisseur / vente" unit="€" value={p.inbound} onChange={inbound=>change({inbound})}/>}
      </div>
      <p>Coût machine amorti sur {fmt(plan.base.lifetime,0)} h. Puissance de {fmt(plan.base.watts)} W à {money(plan.base.kwh)}/kWh. La provision de {percent(plan.settings.loss)} de ratés porte sur l’impression seule. Le poids et la durée restent ceux du tranchage réussi.</p>
    </Disclosure>
  </section>
}

function Risk({row,plan}){
  const [basis,setBasis]=useState('lot')
  const v=basis==='lot'||!row.chosen?row.lot:row.chosen
  const [wanted,sold]=useState(null)
  const count=wanted==null?v.n:Math.min(v.n,wanted)
  const test=stockResult(v,count)
  return <section className="sr-panel sr-risk">
    <div className="sr-between"><h3>Et s’il reste des invendus ?</h3>
      <div className="sr-chips"><button aria-pressed={v===row.lot} onClick={()=>{sold(null);setBasis('lot')}}>Plateau</button>
        <button disabled={!row.chosen} aria-pressed={v===row.chosen} onClick={()=>{sold(null);setBasis('plan')}}>Mon plan</button></div>
    </div>
    <div className="sr-sold"><label htmlFor="sr-sales">Ventes réalisées dans ce scénario <b>{count} / {v.n}</b></label>
      <strong className={gainClass(test.net)} aria-live="polite">{costOf(v,test.net)}</strong></div>
    <input id="sr-sales" aria-label="Ventes simulées" type="range" min="0" max={v.n} value={count} onChange={e=>sold(+e.target.value)}/>
    <div className="sr-between"><span>Aucune vente</span><span>Tout vendu</span></div>
    <div className="sr-metrics">
      <Metric label="Restent en stock">{qty(test.unsold)}</Metric>
      <Metric label="Prix livré à l’équilibre">{costOf(v,v.minPrice)}</Metric>
      <Metric label={'Prix pour '+percent(plan.settings.margin)}>{costOf(v,v.targetPrice)}</Metric>
    </div>
    <p>Les deux prix sont calculés par vente si tout le lot part. Le curseur conserve le coût de fabrication de tous les invendus. Résultat estimé avant cotisations et impôts.</p>
    {v.complete&&v.required!=null&&v.required<=v.n&&<button className="sr-link" onClick={()=>sold(v.required)}>Tester le seuil de {qty(v.required,'vente')} <ChevronRight size={16}/></button>}
  </section>
}

function Paint({row,plan,catalog,setKit,setPack}){
  const k=plan.kit,a=plan.packing,bulk=k.mode==='bulk'
  const {p,lot}=row
  const n=row.chosen?.n||1,tiers=catalog.easter.tiers
  const calc=paintOptions(plan,n,tiers)
  const refillGain=calc.delta
  const sealedNet=lot.unitNet-(bulk?refillGain:0)
  const input=(key,label,unit,min,max)=><Field {...{label,unit,min,max}} value={k[key]} onChange={v=>setKit({[key]:v})}/>
  return <section className="sr-panel sr-paint">
    <div className="sr-between"><h3>Peinture et préparation</h3><Tag><Palette size={16}/>6 couleurs</Tag></div>
    <p>Choix commun à tous les kits. Les marges supposent que le plateau entier est vendu à {money(p.price)} par kit, port compris.</p>
    <div className="sr-choice">
      <button aria-pressed={!bulk} onClick={()=>setKit({mode:'sealed'})}>
        <span>Palette prête</span><strong>{money(calc.readyUnit)}</strong><small>6 pots de 3,5 ml</small>
        <b>{costOf(lot,sealedNet)} de marge / kit</b>
      </button>
      <button aria-pressed={bulk} onClick={()=>setKit({mode:'bulk'})}>
        <span>Bidons</span><strong>{money(calc.costBulk)}</strong><small>Godets et dosage inclus</small>
        <b>{costOf(lot,sealedNet+refillGain)} de marge / kit</b>
      </button>
    </div>
    <p>Avec les bidons, {money(calc.paint.cost/n)} de peinture + {money(calc.pots.cost/n)} pour six godets + {money(calc.labour)} de remplissage par kit. Écart de {money(Math.abs(refillGain))} {refillGain>=0?'en faveur des bidons':'en faveur de la palette'}.</p>
    <div className="sr-fields">
      {input('dose','Par godet','ml',.1,3)}
      {input('extra','Surplus à prévoir','%',0,100)}
      {input('minutes','Remplissage / kit','min',0,180)}
    </div>
    <p>En vrac pour {qty(n,'kit')}, prévoir <b>{fmt(calc.dose*n,4)} ml de chaque couleur</b> avec surplus, soit {fmt(calc.dose*n*6,4)} ml au total et {n*6} godets. Un jeu de six flacons de {fmt(a.paint.count)} ml couvre environ {qty(calc.perSet,'kit')} si les teintes sont utilisées à parts égales.</p>
    {catalog.offers.paint.length>1&&<div className="sr-chips" aria-label="Formats de peinture">
      {catalog.offers.paint.map(x=><button key={x.url} aria-pressed={inPlan(catalog.offers.paint,a.paint,x)}
        onClick={()=>setPack('paint',{count:x.count,price:x.price,ref:x.ref})}>6 × {fmt(x.count)} ml · {money(x.price)}</button>)}
    </div>}
    <div className="sr-charge"><ShoppingBag size={21}/><div>
      <b>Achats de peinture pour {qty(n,'kit')}</b>
      <span>{money(calc.buyReady)} en palettes ou {money(calc.buyBulk)} en bidons et godets, réserve déduite.</span>
      <small>{calc.first?'Sans réserve, les bidons deviennent moins chers une première fois à '+qty(calc.first,'kit')+', remplissage inclus, face à la palette à '+money(calc.firstPrice)+'.':'Aucun avantage à l’achat des bidons jusqu’à 999 kits avec ces hypothèses.'}
        {calc.first&&calc.steady!==calc.first&&(calc.steady?' Le gain se maintient de '+calc.steady+' à 999 kits.':' Les achats par lots peuvent ensuite annuler le gain.')}</small>
      <small>Comparaison de deux conditionnements différents. Hors port, essais, conformité et invendus.</small>
    </div></div>
    <Disclosure title="Tarifs et volumes d’achat" extra="Palettes et bidons">
      <p>Le calcul principal utilise le tarif sélectionné. Ne choisis une remise que si tu achètes la quantité nécessaire. Le seuil comparatif utilise les paliers ci-dessous ou ton tarif s’il est plus bas.</p>
      <div className="sr-chips">{tiers.map(t=><button key={t.min} aria-pressed={a.sealed.price===t.price&&a.sealed.count===1}
        onClick={()=>setPack('sealed',{price:t.price,count:1})}>{t.min} et + · {money(t.price)}</button>)}</div>
      {['sealed','paint','pots'].map(key=><div key={key} className="sr-offers">
        {catalog.offers[key].map(o=><a key={o.ref||o.url+o.count} className="sr-link" {...outside} href={o.url}>{o.name} · {money(o.price)} <ArrowUpRight size={14}/></a>)}
        <div className="sr-fields sr-three">
          <Field label="Prix du lot" unit="€" value={a[key].price} onChange={price=>setPack(key,{price})}/>
          <Field label={key==='paint'?'ml / teinte':'Unités / lot'} min={1} integer value={a[key].count} onChange={count=>setPack(key,{count})}/>
          <Field label={key==='paint'?'ml restants¹':'En réserve'} integer={!unitFor(key)} max={100000} value={a[key].stock} onChange={stock=>setPack(key,{stock})}/>
        </div></div>)}
      <p>¹ Indique les ml disponibles dans le bidon le moins rempli. Le prix d’un lot couvre les six couleurs. Le volume à verser reste limité à la contenance du godet de 3 ml.</p>
    </Disclosure>
    <Disclosure title="Préparer le colis" extra="Protection et frisure">
      <div className="sr-fields sr-pair">
        {input('protection','Protection par colis','€',0,10000)}
        {p.kit==='gift'?<>{input('crinkle','Frisure par coffret','g',0,250)}{input('ribbon','Ruban par coffret','cm',0,1000)}</>:input('grass','Frisure par panier','g',0,250)}
      </div>
      <p>La protection couvre le sachet fermé, l’absorbant et la carte à titre indicatif. Les tarifs du calage et des emballages se règlent dans les fournitures.</p>
    </Disclosure>
    <p className="sr-warning">Avant toute vente, vérifie la tenue sur le PLA et les obligations liées au kit complet et à la peinture. Les coûts d’essai et de conformité restent à chiffrer.</p>
  </section>
}

function Pilot({catalog,plan}){
  const pilot=pilotBatch(catalog,plan)
  if(!pilot)return null
  const {mix,ready,bulk,palette}=pilot
  const dose=catalog.offers.paint[1]?.count??plan.packing.paint.count
  return <section className="sr-panel sr-pilot">
    <div className="sr-between"><h3>Un duo et un panier à l’essai</h3><Tag>Hors plan</Tag></div>
    <p>Les six formes tiennent sur un seul plateau. Compare les achats pour un test en petits lots, avec tes réserves et tes prix de vente actuels.</p>
    <div className="sr-metrics">
      <Metric label="Poids du PLA">{weight(ready.grams)}</Metric>
      <Metric label="Temps machine">{duration(ready.seconds)}</Metric>
      <Metric label="Ventes visées">{money(ready.revenue)}</Metric>
    </div>
    <table className="sr-table"><thead><tr><th>Pour les deux kits</th><th>Palettes</th><th>6 × {fmt(dose)} ml</th></tr></thead>
      <tbody>{[['Achats par lots','buy'],['Matériaux utilisés','materials'],['Coût complet','cost'],['Marge si vendus','net']].map(([label,key])=>
        <tr key={key} className={key==='net'?'sr-total':''}><th scope="row">{label}</th>
          {[ready,bulk].map((v,j)=><td key={j} className={key==='net'?gainClass(v.net):''}>{['cost','net'].includes(key)?costOf(v,v[key]):money(v[key])}</td>)}
        </tr>)}</tbody>
    </table>
    <p>Les achats par lots incluent les boîtes et les fournitures à commander hors port. Le coût complet ne retient que la part utilisée, le port estimé et les frais. Le reste est réutilisable.</p>
    <div className="sr-links"><DownloadFile file={mix.file}>Plateau d’essai · 3MF</DownloadFile><DownloadFile file={catalog.easter.pattern}>Panier · PDF</DownloadFile></div>
    <Disclosure title="Liste de courses pour le test" extra="Deux kits">
      <p>Simulation aux tarifs des petits lots relevés le {date(catalog.asOf)}. La palette revient à {money(palette)} avec le palier applicable à cet achat. Les tarifs personnalisés de fournitures restent dans ton plan.</p>
      {ready.supply.concat(bulk.supply.filter(t=>['paint','pots'].includes(t.key))).map(t=>{
        const o=catalog.offers[t.key].find(x=>x.count===t.count&&x.price===t.price)||catalog.offers[t.key][0]
        return <div key={t.key} className="sr-offer">
          <div><a className="sr-link" {...outside} href={o.url}>{o.name}<ArrowUpRight size={14}/></a>
          <small>{t.key==='sealed'?'Palettes · ':['paint','pots'].includes(t.key)?'En vrac · ':''}{t.packs?t.packs+' × '+amountOf(t,t.count):'En stock'}</small></div>
          <b>{money(t.buy)}</b></div>
      })}
      <small>Une seule option de peinture à retenir. Vérifie les minimums de commande, les frais de livraison et la taille du pinceau. Les protections sont provisionnées à l’usage.</small>
    </Disclosure>
  </section>
}

function EasterGuide({catalog}){
  const e=catalog.easter
  return <section className="sr-panel sr-guide">
    <div className="sr-between"><h3>Du prototype au colis</h3><Tag>Essais à faire</Tag></div>
    <p>Tester la peinture sur une pièce témoin. Après séchage complet selon la notice, vérifier le frottement, l’accroche, les bords et la résistance des oreilles. Chronométrer la préparation réelle.</p>
    <p>Pour le panier, découper le patron A4 à 100 % et vérifier le témoin de 30 mm. Préplier le kraft et rabattre les côtés. Envoyer l’anse à part, légèrement courbée. Réserver la frisure de papier à la présentation.</p>
    <p>Immobiliser les formes dans une enveloppe en papier. Séparer la peinture dans un sachet étanche avec absorbant. Caler le tout dans la boîte rigide et tester sur les six faces. Vérifier l’admissibilité du produit et peser le colis fermé.</p>
    <DownloadFile file={e.pattern}>Patron du panier · PDF A4</DownloadFile>
    <div className="sr-caution">
      <b>Avant la mise en vente</b>
      <p>Pour un kit destiné au jeu des enfants, vérifier la qualification de jouet et, le cas échéant, évaluer les risques et la conformité de l’ensemble, constituer le dossier, établir la déclaration, prévoir le marquage CE et les avertissements adaptés. Les godets et leurs bouchons sont à examiner.</p>
      <p>Pour le remplissage maison, demander les fiches de sécurité disponibles au fournisseur, vérifier la classification, l’emballage et l’étiquetage applicables, conserver les lots et tester l’étanchéité. Une palette d’origine fermée simplifie l’essai sans valider le kit.</p>
      <div className="sr-links">
        <a className="sr-link" href="https://www.entreprises.gouv.fr/espace-entreprises/s-informer-sur-la-reglementation/la-reglementation-applicable-aux-jouets" {...outside}>Jouets · DGE</a>
        <a className="sr-link" href="https://europa.eu/youreurope/business/product-rules-compliance/chemicals-and-hazardous-substances/classification-labelling-packaging/index_fr.htm" {...outside}>Règlement CLP</a>
        <a className="sr-link" href="https://www.laposte.fr/envoyer/envoi-liquides" {...outside}>Liquides · La Poste</a>
      </div>
    </div>
    <Disclosure title="Repères de prix sur Etsy" extra="Boutiques françaises">
      <p>Prix affichés hors port le {date(catalog.asOf)}. Les formats, les matières et les options sont différents. Un prix affiché ne permet pas de déduire un volume de ventes.</p>
      {e.benchmarks.map(x=><div className="sr-offer" key={x.id}>
        <a className="sr-link" href={listingLink(x.id)} {...outside}>{x.label}<ArrowUpRight size={14}/></a>
        <b>{money(x.price)}</b>
      </div>)}
    </Disclosure>
  </section>
}

function Social({catalog,easter}){
  if(!catalog.instagram.length)return null
  const found=catalog.instagram.filter(x=>x.from)
  const general=catalog.instagram.filter(x=>!x.from)
  return <section className="sr-panel sr-social">
    <div className="sr-between"><h3>Repérage Instagram</h3><Tag>{date(catalog.asOf)}</Tag></div>
    <p>Les publications donnent des idées de formats à préparer sans personnalisation. Elles ne comptent pas dans les ventes.</p>
    {found.length>0&&<>
      <b>Repérés via tes enregistrements et tes J’aime</b>
      <ul className="sr-evidence">{found.map(x=><li key={x.url}>
        <small>{x.from==='both'?'Enregistré et aimé':x.from==='saved'?'Enregistré':'Autre publication d’un compte repéré dans tes J’aime'}</small>
        <a href={x.url} className="sr-link" {...outside}>{x.label}<ArrowUpRight size={15}/></a><span>{x.note}</span></li>)}</ul>
      <small>Lecture des grilles et légendes uniquement. Les liens ouvrent Instagram. Aucun lecteur vidéo ni contenu de ton compte n’est chargé ici.</small>
    </>}
    {!easter&&<>
    <div className="sr-ig">{general.filter(x=>x.label.startsWith('#')).map(x=>
      <a key={x.url} href={x.url} {...outside}><span>{x.label}<ArrowUpRight size={14}/></span><b>{x.note}</b></a>)}</div>
    <p>Seuils affichés par Instagram, toutes dates et tous pays confondus. Les hashtags peuvent se recouper et inclure d’autres objets.</p>
    <Disclosure title="Voir les références visuelles">
      <ul className="sr-evidence">{general.filter(x=>!x.label.startsWith('#')).map(x=>
        <li key={x.url}><a href={x.url} className="sr-link" {...outside}>{x.label}<ArrowUpRight size={15}/></a><span>{x.note}</span></li>)}</ul>
      <p>Liens externes vers Instagram. Aucun lecteur vidéo n’est chargé ici.</p>
    </Disclosure>
    </>}
  </section>
}

function TrayView({tray,relief=false,figure=false}){
  const [state,setState]=useState('loading')
  const element=useRef(null),viewer=useRef(null)
  useEffect(()=>{
    const cancel=new AbortController()
    async function open(){
      const [response,lib]=await Promise.all([fetch(asset(tray.file),{signal:cancel.signal}),import('./geometry/viewer.js')])
      if(!response.ok)throw Error()
      const file=new File([await response.blob()],tray.file.endsWith('.stl')?'figurine.stl':'plateau.3mf')
      if(cancel.signal.aborted)return
      const control=await lib.show3d(element.current,file,tray.parts.map(r=>r.color),{emphasizeRelief:relief})
      if(cancel.signal.aborted){control();return}
      viewer.current=control
      if(!figure)control.top()
      setState('loaded')
    }
    open().catch(()=>{if(!cancel.signal.aborted)setState('error')})
    return ()=>{cancel.abort();viewer.current?.();viewer.current=null}
  },[tray,relief,figure])
  return <div className="sr-view">
    <div className="sr-plate" ref={element}/>
    {state==='loaded'?<div className="sr-chips">
      <button onClick={()=>viewer.current?.top()}>Dessus</button>
      <button onClick={()=>viewer.current?.reset()}><RotateCcw size={15}/>Perspective</button>
      <button aria-label="Dézoomer" onClick={()=>viewer.current?.zoom(.8)}><Minus size={16}/></button>
      <button aria-label="Zoomer" onClick={()=>viewer.current?.zoom(1.25)}><Plus size={16}/></button>
    </div>:<span role="status">{state==='error'?'Aperçu indisponible. Le fichier reste téléchargeable.':'Ouverture du modèle…'}</span>}
    <small>Glisse pour tourner la vue. {figure?'Formes à taille relative, avant peinture.':relief?'Les reliefs sont éclaircis pour lire les contours. Une seule couleur est imprimée.':'Les pièces sont montrées avant assemblage, hors tour de purge et quincaillerie.'}</small>
  </div>
}

function CardPrint({row}){
  const n=row.chosen?.n||row.p.qty
  const {sheets,extra}=paintSheets(n)
  return <div className="sg-guide">
    <DownloadFile file={row.p.paintCard.file}>Cartes à découper · PDF A4</DownloadFile>
    <b aria-live="polite">{row.chosen?'Plan':'Plateau'} de {qty(n,'coffret')} · {qty(sheets,'feuille')} A4{extra>0?' · '+qty(extra,'carte')+' en plus':''}</b>
    <small>Imprimer à 100 % en paysage. Chaque feuille donne quatre cartes de 13 × 9 cm. La carte est comprise dans « Protection par colis ».</small>
  </div>
}

function PaintedGift({row}){
  const {p}=row,card=p.paintCard
  return <div className="sg-painted">
    <img alt={p.name+' · exemple en couleur des objets à peindre'} src={asset(card.preview)}/>
    <small>Simulation après peinture. Les objets s’impriment en une seule couleur.</small>
    <div className="sg-mixes">
      {card.mixes.map((mix,i)=><div key={i}>
        <span aria-hidden="true" style={{backgroundColor:mix.color}}/>
        <div><b>{mix.name}</b><small>{mix.recipe}</small></div>
      </div>)}
    </div>
    <p>{card.tip}</p>
    <CardPrint row={row}/>
  </div>
}

function GiftView({row,plan,catalog,setKit}){
  const {p,one,lot}=row
  const [view,pick]=useState('packed')
  const form=p.forms.find(f=>f.key===view)
  const single=useMemo(()=>form?{file:form.file,parts:p.one.parts}:null,[form,p.one.parts])
  const {crinkle,ribbon,mode,boxMode}=plan.kit
  const compact=boxMode==='compact',port=freight(catalog,plan.kit)
  const guide=p.fitting?.[compact?'compact':'gift']
  const filled=mode==='bulk'
  const display=!filled&&guide?.sealed?guide.sealed:(compact?p.compact:p.packed)
  const ribbonOffer=p.sampleRibbon&&catalog.offers.ribbon.find(o=>o.ref===p.sampleRibbon)
  const spare=p.spareRibbon&&catalog.offers.ribbon.find(o=>o.ref===p.spareRibbon&&o.market?.status==='ok'&&!o.market.out)
  const sets=[['packed','Coffret'],['models','Objets debout']]
  if(p.paintCard)sets.push(['paint/example','Exemple peint'])
  sets.push(['rotate','Tourner en 3D'])
  const wrapping=one.supply.filter(t=>['filler','ribbon','gift','compact','outer'].includes(t.key)).reduce((acc,t)=>acc+t.cost,plan.kit.protection)
  return <section className="sg" aria-label="Présentation du coffret">
    <div className="sg-stage">
      <div className={'sr-chips'+(p.paintCard?' sg-four':'')} role="group" aria-label="Vues du coffret">{sets.map(([id,label])=><button type="button" key={id}
        aria-pressed={id===view||id==='rotate'&&!!form} onClick={()=>pick(id)}>{label}</button>)}</div>
      {view==='paint/example'&&p.paintCard?<PaintedGift row={row}/>:
        view==='rotate'||form?<TrayView figure key={view} tray={single||p.one}/>:
        <img key={view} alt={p.name+(view==='models'?' · objets debout avant peinture':
          guide?.sealed?(filled?' · les six godets dans le coffret':' · la palette emballée à côté du coffret'):' · simulation avec fenêtre, ruban et calage')}
          src={asset(view==='packed'?display:p.img)}/>}
      {view==='packed'&&guide?.sealed&&<div className="sg-recipe">
        <div className="sr-chips sg-forms" role="group" aria-label="Préparation commune à tous les kits">
          <button type="button" aria-pressed={!filled} onClick={()=>setKit({mode:'sealed'})}>Palette emballée</button>
          <button type="button" aria-pressed={filled} onClick={()=>setKit({mode:'bulk'})}>Godets maison</button>
        </div>
        <small aria-live="polite">{filled?guide.fillNote:guide.packedNote}</small>
      </div>}
      {view==='packed'&&guide&&<div className="sg-guide">
        <DownloadFile file={guide.file}>Gabarit {compact?'rectangle':'carré'} · PDF A4</DownloadFile>
        <small>Imprimer à 100 %. Prévoir {fmt(guide.height,1)} mm de hauteur avec le calage simulé. Mesurer l’intérieur de la boîte.</small>
        {ribbonOffer?.market?.out&&<small className="sr-warning">Ruban du visuel indisponible · {ribbonOffer.name}. {spare?<><a className="sr-link" {...outside} href={spare.url}>{spare.name}<ArrowUpRight size={13}/></a> à {money(spare.price)} pour {packLabel('ribbon',spare.count)} hors port. Choix dans Fournitures.</>:'Vérifier le coloris choisi dans Fournitures.'}</small>}
      </div>}
      {form&&<div className="sr-between"><b>{form.name} · {form.mm.map(n=>fmt(n,1)).join(' × ')} mm</b>
        <DownloadFile file={form.file}>Télécharger le STL</DownloadFile></div>}
    </div>
    <div className="sg-content">
      <div className="sr-between"><Tag><Gift size={16}/> {isEaster(p)?'Pâques':'Saint-Valentin'}</Tag><small>Prototype · tarif à tester</small></div>
      <h3>{p.pc} objets à peindre</h3>
      <p>Choisis un objet pour le faire tourner et voir ses dimensions.</p>
      <div className="sr-chips sg-forms">
        {p.forms.map(f=><button type="button" key={f.key} aria-pressed={view===f.key} onClick={()=>pick(f.key)}>
          <Box size={15}/>{f.name}</button>)}
      </div>
      <div className="sg-prices">
        <Metric label="Prix livré visé">{money(p.price)}</Metric>
        <Metric label="Coût à l’unité">{costOf(one,one.cost)}</Metric>
        <Metric label="Marge à l’unité" accent={gainClass(one.net)}>{costOf(one,one.net)}</Metric>
        <Metric label="Marge du plateau" accent={gainClass(lot.net)}>{costOf(lot,lot.net)}</Metric>
      </div>
      <div className="sg-facts">
        <div><b>1 coffret</b><span>{weight(one.grams)} · {duration(one.seconds)}</span></div>
        <div><b>{p.qty} coffrets par plateau</b><span>{weight(lot.grams)} · {duration(lot.seconds)}</span></div>
        <div><b>Emballages par envoi</b><span>{money(wrapping)}</span></div>
      </div>
      {p.compact&&<div className="sr-chips sg-forms" aria-label="Format commun aux coffrets">
        <button type="button" aria-pressed={compact} onClick={()=>{setKit({boxMode:'compact'});pick('packed')}}>Rectangle · 20,3 × 15,2 cm</button>
        <button type="button" aria-pressed={!compact} onClick={()=>{setKit({boxMode:'gift'});pick('packed')}}>Carré · 20 × 20 cm</button>
      </div>}
      <p>6 couleurs {mode==='bulk'?'à doser':'en palette'}, 1 pinceau et 1 boîte à fenêtre de {compact?'20,3 × 15,2':'20 × 20'} × 5 cm. Prévoir {fmt(crinkle)} g de frisure, {fmt(ribbon)} cm de satin et un carton extérieur de 25 × 25 × 10 cm.</p>
      {port&&<small>Format commun aux quatre coffrets. <a className="sr-link" {...outside} href={port.url}>Port des boîtes <ArrowUpRight size={13}/></a> estimé à {money(port.fee)} pour {port.count} boîtes, soit {money(port.each)} par coffret. Pris en compte dans le port fournisseur par défaut. Un montant saisi le remplace.</small>}
      <small>Rendu des fichiers d’impression. Essayer le calage, la peinture et la fermeture du colis, puis le peser pour ajuster les frais de port. Les marges supposent toutes les pièces vendues.</small>
      <div className="sr-links"><DownloadFile file={p.one.file}>Essai · 1 coffret</DownloadFile>
        <DownloadFile file={p.lot.file}>Plateau · {p.qty} coffrets</DownloadFile></div>
    </div>
  </section>
}

function Downloads({row,catalog}){
  const {p,chosen}=row
  const [preview,view]=useState('')
  const variants=[{label:'Unité',tray:p.one},{label:'Plateau × '+p.qty,tray:p.lot}]
  if(chosen?.partial)variants.push({label:'Plateau × '+chosen.remainder,tray:chosen.partial})
  const trial=p.kit==='gift'&&catalog.giftTrial
  const boxes=trial?trial.products.map(key=>catalog.products.find(x=>x.key===key)):[]
  const pieces=boxes.reduce((n,x)=>n+x.pc,0)
  if(trial)variants.push({label:'Essai · '+qty(pieces,'objet'),tray:trial})
  const active=variants.find(x=>x.tray.file===preview)
  return <section className="sr-panel sr-files"><div className="sr-between"><h3>Fichiers X2D</h3><Tag>{p.validated?'Essai validé':'Prototype à tester'}</Tag></div>
    <div className="sr-chips">
      {variants.map(({label,tray})=><button key={tray.file} aria-pressed={preview===tray.file} onClick={()=>view(preview===tray.file?'':tray.file)}><Box size={16}/>{label} en 3D</button>)}
    </div>
    {active&&<TrayView key={active.tray.file} tray={active.tray} relief={!!p.kit&&!p.forms} figure={!!p.forms}/>}
    <p>{trial&&active?.tray===trial?'Plateau d’essai · '+qty(pieces,'objet')+' indépendants en PLA':p.dims} · {p.how}</p>
    <div className="sr-links"><DownloadFile file={p.one.file}>1 {p.unit} · 3MF</DownloadFile>
      <DownloadFile file={p.lot.file}>Plateau × {p.qty} · 3MF</DownloadFile>
      {chosen?.partial&&<DownloadFile file={chosen.partial.file}>Plateau × {chosen.remainder} · 3MF</DownloadFile>}
      {p.switch>0&&catalog.gauge&&<DownloadFile file={catalog.gauge}>Calibre MX · STL</DownloadFile>}</div>
    {trial&&<div className="sr-charge sg-test"><Boxes size={20}/><div>
      <DownloadFile file={trial.file}>Essai des {pieces} objets · 3MF</DownloadFile>
      <small>{boxes.map(x=>x.name).join(' + ')} sur un plateau. {weight(trial.grams)} · {duration(trial.seconds)}. Essai séparé du plan de production.</small>
    </div></div>}
    {p.kit&&<Disclosure title="Formes individuelles" extra="STL">
      <div className="sr-links">{(p.forms||catalog.easter.forms.slice(0,p.pc)).map(x=><DownloadFile key={x.key} file={x.file}>{x.name} · STL</DownloadFile>)}</div>
    </Disclosure>}
    {p.kit==='gift'&&p.paintCard&&<CardPrint row={row}/>}
    {p.kit&&p.cardSheet&&<div className="sr-charge"><Palette size={20}/><div>
      <DownloadFile file={p.cardSheet}>Cartes à colorier · PDF A4</DownloadFile>
      <small>Quatre cartes de 136 × 90 mm par feuille, à glisser dans le kit pour essayer les couleurs sur papier. Prévoir la notice et l’étiquetage séparément.</small>
    </div></div>}
    <p>Ouvre le projet dans Bambu Studio et vérifie le profil, le placement, les couleurs puis le tranchage avant impression. Le téléchargement ne commande pas l’imprimante.</p>
  </section>
}

function Mixes({catalog,plan,easter}){
  const [selected,pick]=useState(0)
  const [preview,view]=useState(false)
  const items=catalog.mixes.filter(m=>!!m.easter===!!easter)
  const m=items[selected]
  if(!m)return null
  const v=mixedBatch(plan,m)
  return <section className="sr-panel sr-mixes">
    <Step number="03" title="Plateaux mixtes"><Tag>Simulation séparée</Tag></Step>
    <div className="sr-chips">{items.map((x,i)=><button key={x.key} aria-pressed={i===selected} onClick={()=>pick(i)}>{x.name}</button>)}</div>
    <div className="sr-mix-body">
      {m.img&&<img src={asset(m.img)} alt={'Implantation · '+m.name}/>}
      <div>
        <div className="sr-metrics"><Metric label="À vendre">{qty(v.n)}</Metric><Metric label="À imprimer">{qty(v.pieces,'pièce')}</Metric>
          <Metric label="Plateau">{weight(v.grams)} · {duration(v.seconds)}</Metric>
          <Metric label="Matériaux">{money(v.materials)}</Metric><Metric label="À engager">{costOf(v,v.upfront)}</Metric>
          <Metric label="Marge si tout est vendu" accent={gainClass(v.net)}>{costOf(v,v.net)}</Metric></div>
        <p>{colors(v.rolls)}. {v.reason}</p>
        <div className="sr-links"><button className="btn" aria-expanded={preview} onClick={()=>view(!preview)}><Box size={16}/>{preview?'Fermer l’aperçu':'Voir le plateau en 3D'}</button>
          <DownloadFile file={m.file}>Télécharger le plateau · 3MF</DownloadFile></div>
      </div>
    </div>
    {preview&&<TrayView key={m.file} tray={m} relief={!!m.easter}/>}
  </section>
}

function Overview({totals,active,plan}){
  return <section className="sr-panel sr-summary">
    <Step number="02" title="Mon plan de fabrication"><Tag>Tous les modèles</Tag></Step>
    {active.length?<>
      <div className="sr-metrics">
        <Metric label="Production prévue">{qty(totals.n)} · {qty(totals.pieces,'pièce')}</Metric>
        <Metric label="Temps machine">{duration(totals.seconds)} · {qty(totals.cycles,'lancement')}</Metric>
        <Metric label="Filament">{weight(totals.grams)}</Metric>
        <Metric label="Matériaux consommés">{money(totals.materials)}</Metric>
        <Metric label="Coût avant ventes">{plan.complete?money(totals.upfront):'—'}</Metric>
        <Metric label="Marge si tout est vendu" accent={gainClass(totals.net)}>{plan.complete?money(totals.net):'—'}</Metric>
      </div>
      <div className="sr-summary-products">{active.map(({p,chosen})=>
        <div key={p.key}><img loading="lazy" src={asset(p.img)} alt=""/><div><b>{p.name} × {chosen.n}</b>
          <small>{weight(chosen.grams)} · {duration(chosen.seconds)} · {p.validated?'Validé':'À tester'}</small></div></div>)}</div>
      {totals.stock&&<p className={totals.stock.status==='ok'?'':'sr-warning'}>{colors(totals.stock.rolls)}. {totals.stock.reason}</p>}
      {totals.supply.length>0&&<div className="sr-charge"><ShoppingBag size={21}/><div>
        <b>{money(totals.buy)} de fournitures à acheter pour tout le plan</b>
        {totals.supply.map(x=><span key={x.key}>{names[x.key]} · {amountOf(x,x.required)} nécessaires · {amountOf(x,x.stock)} en réserve · {qty(x.packs,'lot')} de {amountOf(x,x.count)} à acheter · {money(x.buy)}</span>)}
        <small>Un seul achat par fourniture, avant port fournisseur. Les lots sont partagés entre les modèles. Le reliquat reste en réserve.</small>
        <a className="sr-link" href="#supplies">Voir les fournitures et l’outillage <ArrowUpRight size={15}/></a></div></div>}
      <p>Les coûts supposent un colis par vente. Les totaux reprennent les quantités de tous les modèles, même masqués par le filtre. Aucun stock n’est débité et aucune impression n’est lancée.</p>
    </>:<p>Ton plan est vide. Choisis une quantité sur une fiche ou conserve le conseil calculé d’après la veille.</p>}
  </section>
}

function Workshop({db,source,refresh,supplies}){
  const {catalog,revision}=source
  const [stored,remember]=useState(source.prefs),[prefs,edit]=useState(source.prefs),[etag,tag]=useState(source.etag)
  const [feedback,report]=useState(''),[saving,saveBusy]=useState(false)
  const gifts=catalog.products.some(p=>p.kit==='gift')
  const [filter,setFilter]=useState(()=>{
    const f=new URLSearchParams(location.search).get('serie')
    if(gifts&&f==='coffrets')return 'gifts'
    return catalog.easter&&f==='paques'?'easter':'season'
  })
  const [selected,select]=useState(null),[options,configure]=useState(false)
  const [evidence,read]=useState(null),[failure,warn]=useState(''),[reload,update]=useState(0)
  const detail=useRef(null),summary=useRef(null),toolbar=useRef(null),social=useRef(null),downloads=useRef(null)
  const [today,setToday]=useState(()=>parisDay())
  useEffect(()=>{
    function clock(){if(!document.hidden)setToday(parisDay())}
    document.addEventListener('visibilitychange',clock)
    const timer=setInterval(clock,60000)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',clock)}
  },[])
  useEffect(()=>{
    const controller=new AbortController()
    compute('/api/series?demand='+encodeURIComponent(revision),{signal:controller.signal}).then(d=>{
      if(!controller.signal.aborted){read(d);warn('')}
    }).catch(e=>{if(!controller.signal.aborted)warn(e.message)})
    return ()=>controller.abort()
  },[revision,reload,today])
  const plan=useMemo(()=>scenarios(catalog,db,prefs),[catalog,db,prefs])
  const dirty=JSON.stringify(stored)!==JSON.stringify(prefs)
  const busy=!evidence&&!failure
  const {rows,totals,active}=useMemo(()=>{
    const rows=plan.products.map((p,i)=>{
      const row=suggestion(plan,p,evidence,today)
      const n=p.quantity??row.amount
      return {...row,original:catalog.products[i],chosen:n?batch(plan,p,n):null}
    })
    const active=rows.filter(x=>x.chosen)
    return {rows,totals:basket(plan,active.map(x=>x.chosen)),active}
  },[plan,evidence,today,catalog])
  const visible=rows.filter(({p})=>filter==='gifts'?p.kit==='gift':filter==='switch'?p.switch>0:
    filter==='flat'?p.kit&&p.kit!=='gift':filter==='easter'?isEaster(p)&&(!gifts||p.kit==='gift'):
    filter==='season'?p.seasonal&&!isEaster(p):true)
  const row=visible.find(x=>x.p.key===selected)||visible[0]
  const kit=!!row?.p.kit,gift=row?.p.kit==='gift',easter=!!row&&isEaster(row.p),period=easter?catalog.easter:catalog
  const setPack=(k,values)=>set(['packing',k],('price' in values||'count' in values)?{ref:undefined,...values}:values)
  function family(id){
    setFilter(id)
    if(catalog.easter){
      const url=new URL(location.href)
      if(id==='easter')url.searchParams.set('serie','paques')
      else if(id==='gifts')url.searchParams.set('serie','coffrets')
      else url.searchParams.delete('serie')
      history.replaceState(history.state,'',url)
    }
  }
  function set(path,changes){
    report('')
    edit(prev=>{
      const group=prev[path[0]]||{}
      return {...prev,[path[0]]:path.length===1?{...group,...changes}:{...group,[path[1]]:{...group[path[1]],...changes}}}
    })
  }
  const change=values=>set(['products',row.p.key],values)
  async function save(){
    report('');saveBusy(true)
    try{
      const data=await compute('/api/series',{method:'PUT',headers:{'Content-Type':'application/json','X-Strate':'1'},body:JSON.stringify({revision,etag,prefs})})
      tag(data.etag);remember(prefs);report(supplies?'Fournitures et plan enregistrés':'Plan enregistré')
    }catch(e){report(e.message)}
    finally{saveBusy(false)}
  }
  const filters=[['season',catalog.label,Heart],...(gifts?[['gifts','Coffrets 3D',Gift]]:[]),
    ...(catalog.easter?[['easter',catalog.easter.label,Egg]]:[]),['switch','Switchs',Keyboard],
    ...(gifts?[['flat','Essais à plat',Layers3]]:[]),['all','Tout',Boxes]]
  const {settings}=plan
  return <div className="sr">
    {supplies?<Supplies {...{plan,catalog,totals,active,busy,failure,setPack}} setKit={v=>set(['kit'],v)} change={(k,v)=>set(['products',k],v)}/>:<>
    <div ref={toolbar} className="sr-toolbar" tabIndex={-1}>
      <div className="sr-chips" aria-label="Familles de modèles">{filters.map(([id,label,Icon])=>
        <button key={id} onClick={()=>family(id)} aria-pressed={id===filter}><Icon size={16}/>{label}</button>)}</div>
      <div className="sr-actions">
        {catalog.instagram.length>0&&<button className="btn sr-ig-jump" onClick={()=>go(social)}>Instagram <ArrowDown size={16}/></button>}
        <button className="btn" aria-expanded={options} onClick={()=>configure(!options)}><Settings2 size={17}/>Hypothèses</button>
        <button className="btn primary" onClick={()=>go(summary)}><Package size={17}/>{easter?'Plan global':'Mon plan'} · {busy?'…':totals.n}<ArrowDown size={16}/></button>
      </div>
    </div>
    {options&&<Settings plan={plan} catalog={catalog} easter={easter} setGlobals={values=>set(['settings'],values)}/>}
    <div className="sr-strip">
      <div><b>{period.label} {easter?date(period.event):period.event.slice(0,4)} · ventes jusqu’au {displayDate(easter?settings.easterCutoff:settings.cutoff)}</b>
        <span>{kit?'Kits à peindre · '+(plan.kit.mode==='sealed'?'palettes prêtes':'bidons'):percent(settings.share)+' des ventes d’une fiche comparable'} · {percent(settings.coverage)} à préparer</span></div>
      <button className="sr-link" disabled={busy} onClick={()=>{warn('');read(null);update(reload+1)}}><RefreshCw size={15} className={busy?'spin':''}/>{busy?'Calcul Etsy…':evidence?.latest?'Etsy · '+date(evidence.latest):'Relire Etsy'}</button>
    </div>
    {failure&&<div className="warning" role="alert">Veille indisponible. {failure} Les quantités automatiques sont suspendues.</div>}
    {!plan.complete&&<div role="alert" className="warning">Coût machine à renseigner dans <a href="#profit">Coûts et rentabilité</a>. Les marges sont suspendues.</div>}
    <div className={'sr-cards'+(filter==='flat'||filter==='easter'&&!gifts?' sr-spring':filter==='gifts'?' sr-gifts':'')}>{visible.map(r=><ProductCard key={r.p.key} row={r} busy={busy} active={r.p.key===row.p.key} select={()=>{
      select(r.p.key);requestAnimationFrame(()=>go(detail))
    }}/>)}
      {(filter==='flat'||filter==='easter'&&!gifts)&&<article className="sr-paper">
        <img src={asset(period.img)} width="1200" height="840" alt="Simulation du panier kraft avec les quatre formes à peindre"/>
        <div><small>À découper dans du kraft A4</small><h3>Le panier à monter</h3>
          <p>Une anse rapportée, quatre languettes et un fond de 158 × 100 mm.</p>
          <DownloadFile file={period.pattern}>Patron à taille réelle · PDF</DownloadFile></div>
      </article>}
    </div>
    <p className="sr-caption">Aperçus 3D de modèles sans personnalisation. Marges estimées par vente si tout le plateau est vendu, après frais et temps de travail, avant fiscalité.</p>
    {kit&&!gift&&catalog.offers.paint.length>1&&<section className="sr-bundles" aria-label="Lots de fournitures">
      <div><b>Fournitures des deux kits</b><small>Changer les conditionnements et leurs prix, en gardant les réserves et le choix de peinture.</small></div>
      <div className="sr-chips">{['Grands lots','Petits lots'].map((title,i)=>{
        const preset=supplyPreset(catalog,i)
        const active=Object.entries(preset).every(([k,v])=>plan.packing[k].price===v.price&&plan.packing[k].count===v.count)
        return <button key={title} aria-pressed={active} onClick={()=>{for(const [k,v] of Object.entries(preset))setPack(k,v)}}>{title}</button>
      })}</div>
    </section>}
    {row?<section className="sr-detail" ref={detail} tabIndex={-1}>
      <Step number="01" title={row.p.name}><div className="sr-links"><button className="sr-link" onClick={()=>go(downloads)}><Box size={16}/>Plateaux 3D</button><button className="sr-link" onClick={()=>go(toolbar)}>Voir les modèles ↑</button></div></Step>
      <p className="sr-note">{row.p.note}</p>
      {gift&&<GiftView key={'gift-'+row.p.key} row={row} plan={plan} catalog={catalog} setKit={v=>set(['kit'],v)}/>}
      <div className="sr-columns" key={row.p.key}>
        <div className="sr-stack">
          {kit&&<Paint {...{row,plan,catalog,setPack}} setKit={v=>set(['kit'],v)}/>}
          <Demand {...{row,settings,change,evidence,busy}}/>
          <Materials {...{row,plan,catalog,setPack}} shown={row.chosen||row.one}/>
          <div className="sr-anchor" tabIndex={-1} ref={downloads}><Downloads {...{row,catalog}}/></div>
        </div>
        <div className="sr-stack">
          <Compare {...{row,plan,change,catalog}}/>
          <Risk {...{row,plan}}/>
          {easter&&!gift&&<Pilot {...{catalog,plan}}/>}
          {easter&&!gift&&<EasterGuide catalog={catalog}/>}
          {catalog.instagram.length>0&&<div className="sr-anchor" tabIndex={-1} ref={social}><Social catalog={catalog} easter={easter}/></div>}
        </div>
      </div>
    </section>:<p>Aucun modèle dans cette famille.</p>}
    <div className="sr-stack sr-bottom" ref={summary} tabIndex={-1}>
      <Overview {...{totals,active,plan}}/>
      {!gift&&<Mixes key={String(easter)} {...{catalog,plan,easter}}/>}
      <div className="sr-between"><a className="sr-link" href="#etsy">Veille Etsy <ArrowUpRight size={15}/></a>
        <button className="sr-link" onClick={()=>go(toolbar)}>Retour aux modèles ↑</button></div>
    </div>
    </>}
    {(dirty||feedback)&&<div className="sr-save" role="status">
      <span>{feedback||'Modifications à enregistrer avant de quitter'}</span>
      {dirty?<div className="sr-actions"><button className="btn" disabled={saving} onClick={()=>{edit(stored);report('')}}>Annuler</button>
      <button className="btn primary" disabled={saving} onClick={save}><Save size={16}/>{saving?'Enregistrement…':'Enregistrer'}</button></div>:
        <button aria-label="Fermer" onClick={()=>report('')}><X size={17}/></button>}
      {feedback.includes('Recharge')&&<button className="btn" onClick={refresh}>Recharger</button>}
    </div>}
  </div>
}

export default function Series({db,supplies=false}){
  const [source,load]=useState(null),[error,fail]=useState(''),[attempt,retry]=useState(0)
  function refresh(){fail('');load(null);retry(n=>n+1)}
  useEffect(()=>{
    const controller=new AbortController()
    compute('/api/series',{signal:controller.signal}).then(d=>{if(!controller.signal.aborted)load(d)})
      .catch(e=>{if(!controller.signal.aborted)fail(e.message)})
    return ()=>controller.abort()
  },[attempt])
  if(error)return <div role="alert" className="warning">{error}<button className="btn" onClick={refresh}>Réessayer</button></div>
  if(!source)return <div role="status">Chargement des modèles et des plateaux…</div>
  if(!source.catalog)return <div className="sr"><div className="sr-panel"><h3>Le catalogue des séries est vide</h3>
    <p>Les modèles et tranchages sont conservés dans le catalogue privé de l’atelier.</p>
    <button className="btn" onClick={refresh}>Relire le catalogue</button></div></div>
  return <Workshop {...{db,source,refresh,supplies}}/>
}
