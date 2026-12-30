'use client'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUpRight,Boxes,Box,Check,ChevronDown,ChevronRight,Download,Heart,Keyboard,Layers3,Minus,Package,Plus,RefreshCw,RotateCcw,Save,Settings2,ShoppingBag,X} from 'lucide-react'
import {duration,fmt,money,shortDate,weight} from './data'
import {listingLink} from './etsy.js'
import {parisDay,validDay} from './market.js'
import {batch,basket,maxUnits,mixedBatch,parts,scenarios,stockResult,suggestion} from './seriesPlan.js'
import './series.css'

const outside={target:'_blank',rel:'noreferrer noopener'}
const asset=file=>'/api/series?asset='+file
const qty=(n,noun='article')=>fmt(n,0)+' '+noun+(n>1?noun.endsWith('eau')?'x':'s':'')
const percent=n=>n==null?'—':fmt(n,1)+' %'
const colors=rolls=>rolls.map(r=>weight(r.grams)+' en '+r.name).join(' · ')
const date=d=>d?shortDate(d+'T12:00:00Z'):'—'
const costOf=(e,n)=>e.complete?money(n):'—'
const names={switch:'Switchs',ring:'Anneaux'}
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

function Field({label,value,onChange,min=0,max=10000,integer=false,optional=false,placeholder,unit}){
  const [draft,edit]=useState(null)
  const valid=raw=>raw.trim()!==''&&Number.isFinite(+raw)&&+raw>=min&&+raw<=max&&(!integer||Number.isInteger(+raw))
  const invalid=draft!==null&&!valid(draft)&&!(optional&&draft==='')
  return <label className="sr-field"><span>{label}</span><span className="sr-input">
    <input type="number" min={min} max={max} step={integer?1:'any'} inputMode={integer?'numeric':'decimal'}
      value={draft??value??''} aria-invalid={invalid} placeholder={placeholder}
      onChange={e=>{
        const raw=e.target.value
        edit(raw)
        if(valid(raw))onChange(+raw)
        else if(optional&&raw==='')onChange(null)
      }} onBlur={()=>edit(null)}/>
    {unit&&<span>{unit}</span>}
  </span>{invalid&&<small>De {min} à {max}{integer?' en nombres entiers':''}</small>}</label>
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
    estimate==null?'Volume inconnu':!row.gap?'0 à préparer':'À vérifier'
  return <button type="button" className="sr-product" aria-pressed={active} onClick={select}>
    <span className="sr-photo"><img src={asset(p.img)} alt={'Rendu 3D · '+p.name} width="1200" height="840"/>
      {active&&<span className="sr-selected"><Check size={17}/></span>}</span>
    <span className="sr-body">
      <span className="sr-card-meta">{countText(p)} · {p.qty} par plateau</span>
      <strong>{p.name}</strong>
      <span className="sr-result"><Tag tone={amount||p.quantity?'sr-good':''}>{label}</Tag><ChevronRight size={17}/></span>
      <span className="sr-profit"><b className={gainClass(lot.unitNet)}>{costOf(lot,lot.unitNet)}</b> / vente</span>
    </span>
  </button>
}

function Settings({plan,catalog,setGlobals}){
  const s=plan.settings
  const field=(k,label,unit='€',max=10000)=><Field label={label} value={s[k]} onChange={v=>setGlobals({[k]:v})} unit={unit} max={max}/>
  return <section className="sr-panel sr-options" aria-label="Hypothèses de calcul">
    <h3>Préparer le stock</h3>
    <div className="sr-fields">
      <label className="sr-field"><span>Dernier jour de vente</span><span className="sr-input">
        <input type="date" value={s.cutoff} max={catalog.event} min={new Date(Date.parse(catalog.event)-365*86400000).toISOString().slice(0,10)}
          onChange={e=>{if(validDay(e.target.value)&&e.target.validity.valid)setGlobals({cutoff:e.target.value})}}/></span></label>
      {field('share','Part des ventes d’une fiche comparable','%',100)}
      {field('coverage','Part à préparer en avance','%',100)}
    </div>
    <p>La date laisse du temps pour livrer en France avant le {date(catalog.event)}. Ajuste-la selon le transporteur. Les modèles hors saison se calculent sur 30 jours.</p>
    <h3>Coûts de la série</h3>
    <div className="sr-fields">
      {field('labour','Main-d’œuvre','€/h')}{field('loss','Impressions ratées','%',95)}{field('pack','Emballage par vente')}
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

function Materials({row,shown,catalog,setPack}){
  const {p}=row
  return <section className="sr-panel sr-material">
    <div className="sr-between"><h3>Prix des matériaux</h3><Tag>{pluralUnits(shown.n,p)}</Tag></div>
    <div className="sr-supplies">{shown.rolls.map(r=><div key={r.color}>
      <div><b><i style={{background:r.color}}/>PLA mat {r.name}</b>
        <small>{weight(r.grams)} × {money(r.kg)}/kg {r.indicative?'· indicatif':'· bobine'}</small>
        {r.remaining!=null&&<small>{r.estimated?'≈ ':''}{weight(r.remaining)} disponibles sur la bobine</small>}</div>
      <b>{money(r.cost)}</b></div>)}
      {shown.supply.map(s=><div key={s.key}><div><b>{names[s.key]}</b><small>{s.required} × {money(s.rate)} · {s.stock} en réserve</small></div><b>{money(s.cost)}</b></div>)}
      {shown.consumables>0&&<div><span>{p.switch?'Colle':'Adhésif'} · {shown.n} × {money(p.consumables)}</span><b>{money(shown.consumables)}</b></div>}
      <div><b>Matériaux consommés</b><strong>{money(shown.materials)}</strong></div>
    </div>
    <p className={shown.status==='ok'?'':'sr-warning'}>{shown.reason}</p>
    {shown.supply.length>0&&<>
      <div className="sr-charge"><ShoppingBag size={20}/><div><b>{money(shown.buy)} à avancer en fournitures</b>
        {shown.supply.map(x=><span key={x.key}>{names[x.key]} · {x.packs} × {x.count} à acheter · {x.left} en reste</span>)}
        <small>Hors port fournisseur. Ne rajoute pas les lots au coût des matières déjà comptées.</small>
      </div></div>
      <Disclosure title="Prix d’achat et réserve" extra="Lot ou unité">
        <p>Tarifs relevés le {date(catalog.asOf)}. Renseigne ton stock pour déduire ce que tu as déjà. La disponibilité, la livraison et la compatibilité sont à vérifier.</p>
        {shown.supply.map(s=><div className="sr-offers" key={s.key}><b>{names[s.key]}</b>
          {catalog.offers[s.key].map(o=><div className="sr-offer" key={o.url}>
            <div><a className="sr-link" href={o.url} {...outside}>{o.name}<ArrowUpRight size={14}/></a>
              <small>{o.count===1?money(o.price)+' la pièce':money(o.price)+' les '+o.count+' · '+money(o.price/o.count)+' par pièce'}</small></div>
            <button type="button" className="btn" aria-pressed={o.count===s.count&&o.price===s.price} onClick={()=>setPack(s.key,{count:o.count,price:o.price})}>{o.count===s.count&&o.price===s.price?'Retenu':'Simuler'}</button>
          </div>)}
          <div className="sr-fields sr-three">
            <Field label="Prix du lot" unit="€" value={s.price} onChange={price=>setPack(s.key,{price})}/>
            <Field label="Pièces / lot" min={1} integer value={s.count} onChange={count=>setPack(s.key,{count})}/>
            <Field label="En réserve" max={100000} integer value={s.stock} onChange={stock=>setPack(s.key,{stock})}/>
          </div>
        </div>)}
        <p>Les tarifs et les réserves sont communs aux modèles qui utilisent les mêmes fournitures. Les calculs gardent les décimales du prix unitaire.</p>
      </Disclosure>
    </>}
  </section>
}

function Shipping({catalog,change,row}){
  if(!catalog.delivery?.length)return null
  const {p,lot}=row
  return <Disclosure title="Comparer les envois en France" extra={money(p.ship)+' / colis'}>
    <p>Prix livré inchangé. Compare la marge par vente si le plateau est écoulé. Vérifie le poids du colis complet et mesure son épaisseur avec la protection avant de retenir un tarif.</p>
    {catalog.delivery.map(d=><div className="sr-offer" key={d.name}>
      <div><a className="sr-link" {...outside} href={d.url}>{d.name}<ArrowUpRight size={14}/></a>
        <small>{d.condition}</small><b>{money(d.price)} de port · {costOf(lot,lot.unitNet+p.ship-d.price)} de marge</b></div>
      <button aria-pressed={p.ship===d.price} onClick={()=>change({ship:d.price})}>{p.ship===d.price?'Retenu':'Simuler'}</button>
    </div>)}
  </Disclosure>
}

function Compare({row,plan,change,catalog}){
  const {p,one,lot,chosen,amount}=row
  const q=chosen?.n??0
  const costs=[
    ['PLA',v=>money(v.filament)],...parts.filter(key=>p[key]).map(key=>[names[key],v=>money(v.supply.find(s=>s.key===key).cost)]),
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
      <Field label="Port / vente" value={p.ship} unit="€" onChange={ship=>change({ship})}/>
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
        <Field label="Temps manuel / vente" unit="min" value={p.manual} onChange={manual=>change({manual})}/>
        <Field label="Conception / vente" unit="€" value={p.design} onChange={design=>change({design})}/>
        {(p.switch>0||p.consumables>0||row.original.consumables>0)&&<Field label="Colle ou adhésif / vente" unit="€" value={p.consumables} onChange={consumables=>change({consumables})}/>}
        {p.ring>0&&<Field label="Port fournisseur / vente" unit="€" value={p.inbound} onChange={inbound=>change({inbound})}/>}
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

function Social({catalog}){
  if(!catalog.instagram.length)return null
  return <section className="sr-panel sr-social">
    <div className="sr-between"><h3>Repérage Instagram</h3><Tag>{date(catalog.asOf)}</Tag></div>
    <p>Les cœurs à message fixe et les touches à motif se préparent sans prénom. Les publications donnent des idées de formats. Elles ne comptent pas dans les ventes.</p>
    <div className="sr-ig">{catalog.instagram.filter(x=>x.label.startsWith('#')).map(x=>
      <a key={x.url} href={x.url} {...outside}><span>{x.label}<ArrowUpRight size={14}/></span><b>{x.note}</b></a>)}</div>
    <p>Seuils affichés par Instagram, toutes dates et tous pays confondus. Les hashtags peuvent se recouper et inclure d’autres objets.</p>
    <Disclosure title="Voir les références visuelles">
      <ul className="sr-evidence">{catalog.instagram.filter(x=>!x.label.startsWith('#')).map(x=>
        <li key={x.url}><a href={x.url} className="sr-link" {...outside}>{x.label}<ArrowUpRight size={15}/></a><span>{x.note}</span></li>)}</ul>
      <p>Liens externes vers Instagram. Aucun lecteur vidéo n’est chargé ici.</p>
    </Disclosure>
  </section>
}

function TrayView({tray}){
  const [state,setState]=useState('loading')
  const element=useRef(null),viewer=useRef(null)
  useEffect(()=>{
    const cancel=new AbortController()
    async function open(){
      const [response,lib]=await Promise.all([fetch(asset(tray.file),{signal:cancel.signal}),import('./geometry/viewer.js')])
      if(!response.ok)throw Error()
      const file=new File([await response.blob()],'plateau.3mf')
      if(cancel.signal.aborted)return
      const control=await lib.show3d(element.current,file,tray.parts.map(r=>r.color))
      if(cancel.signal.aborted){control();return}
      viewer.current=control
      control.top()
      setState('loaded')
    }
    open().catch(()=>{if(!cancel.signal.aborted)setState('error')})
    return ()=>{cancel.abort();viewer.current?.();viewer.current=null}
  },[tray])
  return <div className="sr-view">
    <div className="sr-plate" ref={element}/>
    {state==='loaded'?<div className="sr-chips">
      <button onClick={()=>viewer.current?.top()}>Dessus</button>
      <button onClick={()=>viewer.current?.reset()}><RotateCcw size={15}/>Perspective</button>
      <button aria-label="Dézoomer" onClick={()=>viewer.current?.zoom(.8)}><Minus size={16}/></button>
      <button aria-label="Zoomer" onClick={()=>viewer.current?.zoom(1.25)}><Plus size={16}/></button>
    </div>:<span role="status">{state==='error'?'Aperçu indisponible. Le 3MF reste téléchargeable.':'Ouverture du 3MF…'}</span>}
    <small>Glisse pour tourner la vue. Les pièces sont montrées avant assemblage, hors tour de purge et quincaillerie.</small>
  </div>
}

function Downloads({row,catalog}){
  const {p,chosen}=row
  const [preview,view]=useState('')
  const variants=[{label:'Unité',tray:p.one},{label:'Plateau × '+p.qty,tray:p.lot}]
  if(chosen?.partial)variants.push({label:'Plateau × '+chosen.remainder,tray:chosen.partial})
  const active=variants.find(x=>x.tray.file===preview)
  return <section className="sr-panel sr-files"><div className="sr-between"><h3>Fichiers X2D</h3><Tag>{p.validated?'Essai validé':'Prototype à tester'}</Tag></div>
    <div className="sr-chips">
      {variants.map(({label,tray})=><button key={tray.file} aria-pressed={preview===tray.file} onClick={()=>view(preview===tray.file?'':tray.file)}><Box size={16}/>{label} en 3D</button>)}
    </div>
    {active&&<TrayView key={active.tray.file} tray={active.tray}/>}
    <p>{p.dims} · {p.how}</p>
    <div className="sr-links"><DownloadFile file={p.one.file}>1 {p.unit} · 3MF</DownloadFile>
      <DownloadFile file={p.lot.file}>Plateau × {p.qty} · 3MF</DownloadFile>
      {p.switch>0&&catalog.gauge&&<DownloadFile file={catalog.gauge}>Calibre MX · STL</DownloadFile>}</div>
    <p>Ouvre le projet dans Bambu Studio et vérifie le profil, le placement, les couleurs puis le tranchage avant impression. Le téléchargement ne commande pas l’imprimante.</p>
  </section>
}

function Mixes({catalog,plan}){
  const [selected,pick]=useState(0)
  const [preview,view]=useState(false)
  const m=catalog.mixes[selected]
  if(!m)return null
  const v=mixedBatch(plan,m)
  return <section className="sr-panel sr-mixes">
    <Step number="03" title="Plateaux mixtes"><Tag>Simulation séparée</Tag></Step>
    <div className="sr-chips">{catalog.mixes.map((x,i)=><button key={x.key} aria-pressed={i===selected} onClick={()=>pick(i)}>{x.name}</button>)}</div>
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
    {preview&&<TrayView key={m.file} tray={m}/>}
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
        <b>{money(totals.buy)} de switchs et d’anneaux à acheter pour tout le plan</b>
        {totals.supply.map(x=><span key={x.key}>{names[x.key]} · {x.required} nécessaires · {x.stock} en réserve · {qty(x.packs,'lot')} de {x.count} à acheter · {money(x.buy)}</span>)}
        <small>Un seul achat par fourniture, avant port fournisseur. Les lots sont partagés entre les modèles. Le reliquat reste en réserve.</small></div></div>}
      <p>Les coûts supposent un colis par vente. Les totaux reprennent les quantités de tous les modèles, même masqués par le filtre. Aucun stock n’est débité et aucune impression n’est lancée.</p>
    </>:<p>Ton plan est vide. Choisis une quantité sur une fiche ou conserve le conseil calculé d’après la veille.</p>}
  </section>
}

function Workshop({db,source,refresh}){
  const {catalog,revision}=source
  const [stored,remember]=useState(source.prefs),[prefs,edit]=useState(source.prefs),[etag,tag]=useState(source.etag)
  const [feedback,report]=useState(''),[saving,saveBusy]=useState(false),[filter,setFilter]=useState('season')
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
  const visible=rows.filter(({p})=>filter==='switch'?p.switch>0:filter==='season'?p.seasonal:true)
  const row=visible.find(x=>x.p.key===selected)||visible[0]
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
      tag(data.etag);remember(prefs);report('Plan enregistré')
    }catch(e){report(e.message)}
    finally{saveBusy(false)}
  }
  const filters=[['season',catalog.label,Heart],['switch','Switchs',Keyboard],['all','Tout',Boxes]]
  const {settings}=plan
  return <div className="sr">
    <div ref={toolbar} className="sr-toolbar" tabIndex={-1}>
      <div className="sr-chips" aria-label="Familles de modèles">{filters.map(([id,label,Icon])=>
        <button key={id} onClick={()=>setFilter(id)} aria-pressed={id===filter}><Icon size={16}/>{label}</button>)}</div>
      <div className="sr-actions">
        {catalog.instagram.length>0&&<button className="btn sr-ig-jump" onClick={()=>go(social)}>Instagram <ArrowDown size={16}/></button>}
        <button className="btn" aria-expanded={options} onClick={()=>configure(!options)}><Settings2 size={17}/>Hypothèses</button>
        <button className="btn primary" onClick={()=>go(summary)}><Package size={17}/>Mon plan · {busy?'…':totals.n}<ArrowDown size={16}/></button>
      </div>
    </div>
    {options&&<Settings plan={plan} catalog={catalog} setGlobals={values=>set(['settings'],values)}/>}
    <div className="sr-strip">
      <div><b>{catalog.label} {catalog.event.slice(0,4)} · ventes jusqu’au {displayDate(settings.cutoff)}</b><span>{percent(settings.share)} des ventes d’une fiche comparable · {percent(settings.coverage)} à préparer</span></div>
      <button className="sr-link" disabled={busy} onClick={()=>{warn('');read(null);update(reload+1)}}><RefreshCw size={15} className={busy?'spin':''}/>{busy?'Calcul Etsy…':evidence?.latest?'Etsy · '+date(evidence.latest):'Relire Etsy'}</button>
    </div>
    {failure&&<div className="warning" role="alert">Veille indisponible. {failure} Les quantités automatiques sont suspendues.</div>}
    {!plan.complete&&<div role="alert" className="warning">Coût machine à renseigner dans <a href="#profit">Coûts et rentabilité</a>. Les marges sont suspendues.</div>}
    <div className="sr-cards">{visible.map(r=><ProductCard key={r.p.key} row={r} busy={busy} active={r.p.key===row.p.key} select={()=>{
      select(r.p.key);requestAnimationFrame(()=>go(detail))
    }}/>)}</div>
    <p className="sr-caption">Aperçus 3D de modèles sans personnalisation. Marges estimées par vente si tout le plateau est vendu, après frais et temps de travail, avant fiscalité.</p>
    {row?<section className="sr-detail" ref={detail} tabIndex={-1}>
      <Step number="01" title={row.p.name}><div className="sr-links"><button className="sr-link" onClick={()=>go(downloads)}><Box size={16}/>Plateaux 3D</button><button className="sr-link" onClick={()=>go(toolbar)}>Voir les modèles ↑</button></div></Step>
      <p className="sr-note">{row.p.note}</p>
      <div className="sr-columns" key={row.p.key}>
        <div className="sr-stack">
          <Demand {...{row,settings,change,evidence,busy}}/>
          <Materials {...{row,plan,catalog}} shown={row.chosen||row.one} setPack={(k,values)=>set(['packing',k],values)}/>
          <div className="sr-anchor" tabIndex={-1} ref={downloads}><Downloads {...{row,catalog}}/></div>
        </div>
        <div className="sr-stack">
          <Compare {...{row,plan,change,catalog}}/>
          <Risk {...{row,plan}}/>
          {catalog.instagram.length>0&&<div className="sr-anchor" tabIndex={-1} ref={social}><Social catalog={catalog}/></div>}
        </div>
      </div>
    </section>:<p>Aucun modèle dans cette famille.</p>}
    <div className="sr-stack sr-bottom" ref={summary} tabIndex={-1}>
      <Overview {...{totals,active,plan}}/>
      <Mixes {...{catalog,plan}}/>
      <div className="sr-between"><a className="sr-link" href="#etsy">Veille Etsy <ArrowUpRight size={15}/></a>
        <button className="sr-link" onClick={()=>go(toolbar)}>Retour aux modèles ↑</button></div>
    </div>
    {(dirty||feedback)&&<div className="sr-save" role="status">
      <span>{feedback||'Modifications à enregistrer avant de quitter'}</span>
      {dirty?<div className="sr-actions"><button className="btn" disabled={saving} onClick={()=>{edit(stored);report('')}}>Annuler</button>
      <button className="btn primary" disabled={saving} onClick={save}><Save size={16}/>{saving?'Enregistrement…':'Enregistrer'}</button></div>:
        <button aria-label="Fermer" onClick={()=>report('')}><X size={17}/></button>}
      {feedback.includes('Recharge')&&<button className="btn" onClick={refresh}>Recharger</button>}
    </div>}
  </div>
}

export default function Series({db}){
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
  return <Workshop {...{db,source,refresh}}/>
}
