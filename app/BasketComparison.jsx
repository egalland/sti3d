'use client'
import React,{useMemo,useState} from 'react'
import {ArrowUpRight,Check,ChevronDown,Download,PackageCheck,ShoppingBasket,Truck} from 'lucide-react'
import {money,fmt} from './data'
import {packLabel} from './seriesSupplies.js'
import {basketDefaults,basketLabel,basketRoutes,basketText,compareBaskets} from './seriesBaskets.js'
import './basketComparison.css'

const price=n=>money(n/100)
const outside={target:'_blank',rel:'noreferrer noopener'}
const heading=(r,winner)=>r.final==null?'Hors frais d’importation':winner?'Meilleur prix livré estimé':r.groups.length===1?'Un seul site':'Livraison comprise'
const entry=()=>typeof window==='undefined'?null:new URLSearchParams(window.location.search).get('panier')
const kits=n=>n+(n>1?' paniers':' panier')
const totalFor=(g,r)=>g.import&&r.quote?r.quote:g.total

function saveBasket(data,r,options){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([basketText(data,r,options)],{type:'text/plain;charset=utf-8'}))
  a.download='Strate-3D-panier-'+data.checked+'.txt'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function Breakdown({group:g,row:r}){
  const unknown=g.import&&!r.quote
  return <section className="bc-shop" aria-label={'Lots chez '+g.name}>
    <div className="sr-between"><h4>{g.name} · {g.items.length} {g.items.length>1?'lots':'lot'}</h4>
      <b>{price(totalFor(g,r))}{unknown?' avant importation':''}</b></div>
    <div className="bc-post"><Truck size={15}/><span>Articles {price(g.subtotal)} · Port {price(g.shipping)}
      {g.import&&r.quote?' · Total saisi tous frais compris':''}</span></div>
    <small>{g.terms} {g.url&&<a {...outside} href={g.url}>{g.import?'Règles douanières':'Tarifs de livraison'} <ArrowUpRight size={13}/></a>}</small>
    <ul>{g.items.map(o=><li key={o.key}>
      <div>
        <a {...outside} href={o.url}>{basketLabel(o)} <ArrowUpRight size={14}/></a>
        <small>{o.name} · {o.seller}</small>
        {o.note&&<small className="bc-note">{o.note}</small>}
      </div>
      <div className="bc-item-price"><b>{money(o.price)}</b><small>{packLabel(o.key,o.count)}</small></div>
    </li>)}</ul>
  </section>
}

function ImportTotal({row:r,raw,change}){
  const g=r.imported
  return <div className="bc-import">
    <div>
      <b>{g.name} · {price(g.total)} avant importation</b>
      <p>{r.threshold>0?'Cette combinaison est moins chère si la part '+g.name+' reste sous '+price(r.threshold)+' tous frais compris. ':''}
        {r.threshold!=null&&r.threshold<=0?'Une autre combinaison coûte déjà moins cher avant cette commande. ':''}
        Saisis le total final de ce site, livraison et droits inclus. Il remplacera {price(g.total)} dans le calcul.</p>
    </div>
    <label><small>Total final {g.name}</small>
      <span className="bc-quote"><input aria-label={'Total final '+g.name} inputMode="decimal" placeholder="À vérifier"
        value={raw} maxLength={8} onChange={e=>change(e.target.value)} aria-invalid={!!raw&&!r.quote}/> €</span>
      {!!raw&&!r.quote&&<small role="alert" className="sr-warning">Montant positif, deux décimales au plus.</small>}
    </label>
  </div>
}

function BasketDetail({data,options,row:r,raw,change}){
  const b=data.basis
  return <div className="bc-detail">
    {r.imported&&<ImportTotal row={r} raw={raw} change={change}/>}
    <div className="sr-between">
      <div><h3>{r.name} · {price(r.final??r.total)}</h3>
        <small>{r.final==null?'Port inclus, frais d’importation à ajouter. ':r.quote?'Total avec ton montant saisi. ':'Port inclus. '}
          Outillage compris à hauteur de {price(r.hardware)} hors frais.</small>
      </div>
      <button className="btn" onClick={()=>saveBasket(data,r,options)}><Download size={15}/>Télécharger ce panier</button>
    </div>
    <div className="bc-yield">
      <div><small>Paniers de Pâques</small><strong>{r.kits}</strong><small>{money(r.kitCost)} de fournitures / kit</small></div>
      <div><small>Porte-clés à un switch</small><strong>{r.clickers}</strong><small>{money(r.clickCost)} de fournitures / pièce</small></div>
      <div><small>Peinture seule · 6 × {r.paintML} ml</small><strong>{r.paintSets} palettes</strong><small>{money(r.paintCost)} / palette de 6 couleurs</small></div>
    </div>
    <p>Capacité indicative avec ces lots. Un panier utilise 6 godets, {fmt(b.paint,2)} ml par couleur, un pinceau, une feuille,
      {' '}{b.tape} cm de ruban, {b.filler} g de frisure et une boîte. Un porte-clés utilise un switch, un anneau et {fmt(b.glue,2)} g de colle.
      {' '}Les pastilles couvrent {r.plates} plaques légères. Prix unitaires hors PLA, outils, temps, livraison et importation.</p>
    <div className="bc-shops">{r.groups.map(g=><Breakdown key={g.id} group={g} row={r}/>)}</div>
    <small>Tester les dimensions, les fixations et la peinture sur le PLA. Vérifier les conditions de reconditionnement et de vente de la peinture avant de proposer les kits.</small>
  </div>
}

function Comparison({data,options,setOptions,maxSites,setMax,results,quotes,quote}){
  const [picked,pick]=useState(null)
  const {rows,choice}=results
  const selected=rows.find(x=>x.id===picked)||choice||rows[0]
  const configure=values=>{pick(null);setOptions({...options,...values})}
  return <div className="bc-open">
    <div className="bc-options">
      <div className="sr-chips" aria-label="Quantités du panier">
        <button aria-pressed={options.units===1} onClick={()=>configure({units:1})}>Un lot de chaque</button>
        <button aria-pressed={options.units===10} onClick={()=>configure({units:10})}>Série de 10</button>
      </div>
      <label>Papier<select value={options.paper} onChange={e=>configure({paper:e.target.value})}>
        <option value="white">Blanc A4</option><option value="kraft">Kraft brun A4</option></select></label>
      <label>Peinture<select value={options.volume} onChange={e=>configure({volume:+e.target.value})}>
        <option value="0">Au moins cher</option><option value="75">6 × 75 ml ou plus</option><option value="500">6 × 500 ml</option></select></label>
      <label>Pots et pinceaux<select value={options.brush} onChange={e=>configure({brush:e.target.value})}>
        <option value="any">Au moins cher</option><option value="bundle">Lot combiné</option><option value="short">Si séparés, pinceaux courts</option></select></label>
      <label>Commandes<select value={maxSites} onChange={e=>{pick(null);setMax(+e.target.value)}}>
        <option value="2">2 sites maximum</option><option value="3">3 sites maximum</option></select></label>
    </div>
    <p>{options.units===1?'Un lot par type utile, les trois pinces et les pipettes incluses. Les quantités varient d’un vendeur à l’autre.':
      'Un lot par type, dimensionné pour au moins 10 porte-clés à un switch, 10 paniers et 10 plaques. Les outils sont achetés une fois.'}
      {' '}Les pinceaux fournis avec les pots comptent une seule fois. La palette prête est une alternative au remplissage.</p>
    {!selected?<p role="status">Aucune combinaison complète avec ces formats. Essaie un autre conditionnement.</p>:<>
      <div className="bc-routes" role="group" aria-label="Paniers disponibles">
        {rows.map(r=><button key={r.id} aria-pressed={r.id===selected.id} className={r.final==null?'bc-pending':''} onClick={()=>pick(r.id)}>
          <span>{r.name}{r.id===selected.id&&<Check size={17}/>}</span>
          <strong>{price(r.final??r.total)}</strong>
          <small>{heading(r,r.id===choice?.id)}</small>
          <small>{kits(r.kits)} · {r.clickers} porte-clés</small>
        </button>)}
      </div>
      {choice&&<Advice {...{data,choice,options,rows,configure}}/>}
      <BasketDetail data={data} row={selected} options={options} raw={quotes[selected.id]||''} change={value=>quote(selected.id,value)}/>
    </>}
    <p>Relevé du {data.checked.split('-').reverse().join('/')} pour la France métropolitaine, avec Prime, sans coupon. Le calcul porte sur les références relevées, à vérifier au panier.
      {' '}Plusieurs vendeurs et colis sont possibles par site. Simulation indépendante du plan et du stock, sans commande ni envoi aux clients.</p>
  </div>
}

function Advice({data,choice,options,rows,configure}){
  const series=useMemo(()=>options.units===1&&!choice.imported?
    basketRoutes(data,{...options,units:10}).find(r=>r.id===choice.id):null,[data,options,choice.id,choice.imported])
  const single=rows.find(r=>r.groups.length===1&&r.final!=null)
  const saving=single&&single.final-choice.final
  const more=series&&series.kits>choice.kits&&series.total>choice.total&&series.total-choice.total<=500
  return <div className="bc-advice" role="status"><PackageCheck size={20}/><span>
    <b>{choice.name} · {price(choice.final)} livrés.</b>{' '}
    {saving>0&&<>{price(saving)} de moins que {single.name} seul. </>}
    {more?<button className="sr-link" onClick={()=>configure({units:10})}>Passer de {choice.kits} à {kits(series.kits)} pour {price(series.total-choice.total)} de plus</button>:
      rows.some(r=>r.final==null)&&'Choisis une offre avec importation pour saisir le total final.'}
  </span></div>
}

export default function BasketComparison({data}){
  const [open,toggle]=useState(()=>['atelier','serie'].includes(entry()))
  const [options,setOptions]=useState(()=>entry()==='serie'?{...basketDefaults,units:10}:basketDefaults),[maxSites,setMax]=useState(2)
  const [saved,save]=useState({})
  const key=JSON.stringify(options),quotes=saved[key]||{}
  function quote(id,value){save(prev=>({...prev,[key]:{...prev[key],[id]:value}}))}
  const routes=useMemo(()=>basketRoutes(data,options),[data,options])
  const results=compareBaskets(routes,quotes,maxSites)
  const best=results.choice
  return <section className="bc" aria-label="Panier atelier">
    <div className="bc-head">
      <div><span className="bc-icon"><ShoppingBasket size={23}/></span>
        <div><h3>Panier atelier</h3>
          <small>{open?'France métropolitaine · Prime · Relevé du '+data.checked.split('-').reverse().join('/'):
            best?best.name+' · '+price(best.final)+' livrés · '+(options.units===1?'un lot de chaque':'série de 10'):'Comparer les lots avec livraison'}</small>
        </div>
      </div>
      <button className="btn" aria-expanded={open} onClick={()=>toggle(!open)}>{open?'Replier le comparatif':'Comparer les paniers'} <ChevronDown size={16}/></button>
    </div>
    {open&&<Comparison {...{data,options,setOptions,maxSites,setMax,results,quotes,quote}}/>}
  </section>
}
