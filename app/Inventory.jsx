'use client'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ArrowRight,Boxes,ChartNoAxesCombined,Check,ChevronRight,ClipboardList,ExternalLink,
  Gift,Info,Layers,Package,Search,ShoppingBasket,X} from 'lucide-react'
import {money,shortDate} from './data'
import Field from './SeriesField.jsx'
import {unitFor} from './seriesKits.js'
import {titles,terms,categories,hints} from './seriesSupplies.js'
import {tile,costLabel,shop,compareOffers,confirmedOn} from './inventory.js'
import {parisDay} from './market.js'
import './inventory.css'

const when=d=>d?shortDate(d+'T12:00:00Z'):'en attente'
const count=n=>n+(n===1?' offre':' offres')
const names={click:'Montage',paint:'Peinture',pack:'Emballage',tools:'Outils'}
const outside={target:'_blank',rel:'noreferrer noopener'}

export function SupplyTabs({page,visit,hasBasket}){
  return <div role="navigation" className="iv-tabs" aria-label="Vues des fournitures">
    {[['stock','Stock virtuel',Boxes],['plan','Besoins du plan',ClipboardList],...(hasBasket?[['basket','Paniers livrés',ShoppingBasket]]:[])].map(([id,label,Icon])=>
      <button key={id} type="button" aria-current={page===id?'page':undefined} onClick={()=>visit(id)}><Icon size={17}/>{label}</button>)}
  </div>
}
function Photo({catalog,id}){
  const style=tile(catalog,id)
  if(style&&id==='compact')style.transform='scaleY(.78)'
  return style?<span className="iv-picture" role="img" aria-label={titles[id]+' · illustration'} style={style}/>:<Package size={55}/>
}
function Price({id,o}){
  const [value,unit]=costLabel(id,o.rate)
  return <span className="iv-price"><b>{value}</b><small>/ {unit}</small></span>
}
function Discount({list,id,open,today}){
  if(!list.length)return null
  const label=list[0].real?'Prix de gros':'Autres lots'
  return <div className={list[0].real?'iv-bulk':'iv-bulk iv-volume'}>
    <button type="button" aria-label={label+' pour '+titles[id]} aria-describedby={'iv-tip-'+id} onClick={open}>
      <Layers size={13}/>{list[0].real&&label}
    </button>
    <div role="tooltip" className="iv-tip" id={'iv-tip-'+id}>
      <b>{label}</b>
      {list.slice(0,3).map((o,i)=><span key={i}>{o.real?'Dès ':''}{o.lot} · {costLabel(id,o.rate).join(' / ')}<small>{o.shop}{!confirmedOn(o,today)&&' · à vérifier'}</small></span>)}
      <small>Voir toutes les offres</small>
    </div>
  </div>
}
function Card({catalog,x,open,setPack,today}){
  const {best,confirmed,rows,discounts}=compareOffers(catalog,x,today),id=x.key,unit=unitFor(id)
  const [price,per]=best?costLabel(id,best.rate):[]
  const last=best?.market?.history
  const delta=last?.length>=2?last[0].price-last[1].price:0
  return <article className="iv-card" aria-label={titles[id]} data-supply={id}>
    <div className="iv-media">
      <button type="button" className="iv-open" onClick={open} aria-label={'Voir les offres de '+titles[id]}><Photo {...{catalog,id}}/></button>
      <Discount list={discounts} id={id} open={open} today={today}/>
    </div>
    <div className="iv-body">
      <button type="button" onClick={open} className="iv-title">{titles[id]}</button>
      {best?<><div className="iv-price" aria-label={'Meilleur prix unitaire '+price+' par '+per}><b>{price}</b><small>/ {per}</small>
        {!!delta&&<span className={delta<0?'sr-gain':'sr-warning'}>{delta<0?'↓':'↑'} {Math.abs(100*delta/last[1].price).toFixed(0)} %</span>}</div>
        <small className="iv-seller">{shop(best)} · {money(best.price)} pour {best.lot}
          {best!==confirmed&&<span className="iv-stale"> · à vérifier</span>}</small></>:
        <p className="sr-warning">En rupture</p>}
      <div className="iv-foot">
        <Field label={id==='paint'?'Stock / teinte':'Stock'} integer={!unit} value={x.stock} unit={unit} max={100000} onChange={stock=>setPack(id,{stock})}/>
        <button type="button" onClick={open} className="iv-count" aria-label={count(rows.length)+' pour '+titles[id]}>{count(rows.length)}<ChevronRight size={15}/></button>
      </div>
    </div>
  </article>
}
function Dialog({close,children}){
  const ref=useRef(null)
  useEffect(()=>{
    const d=ref.current
    d.showModal()
    return ()=>{d.close()}
  },[])
  return <dialog ref={ref} aria-labelledby="iv-heading" className="iv-dialog" onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===ref.current)close()}}>
    <div className="iv-dialog-in">
      <button type="button" className="iv-close" onClick={close} aria-label="Fermer"><X size={21}/></button>
      {children}
    </div>
  </dialog>
}
function DateLine({o,catalog,today}){
  const m=o.market
  const note=m?.out?'En rupture':m?.status==='blocked'?'Accès limité':m?.status==='review'?'À contrôler':confirmedOn(o,today)?'Prix confirmé':'Prix relevé'
  return <small className={m?.out?'sr-warning':''}>{note} · {when(m?.day||catalog.asOf)}
    {m?.checked&&m.status!=='ok'?' · contrôle du '+when(m.checked):''}</small>
}
function Detail({x,catalog,setPack,visit,advanced,today}){
  const {rows,best,confirmed,discounts,selected}=compareOffers(catalog,x,today),k=x.key
  const [msg,tell]=useState('')
  function choose(price,count,ref){
    setPack(k,{price,count,ref})
    tell('Tarif repris dans le plan. Enregistre pour le conserver.')
  }
  return <>
    <div className="iv-detail">
      <Photo catalog={catalog} id={k}/>
      <div><small>{count(rows.length)} · hors port</small><h2 id="iv-heading">{titles[k]}</h2>
      {best&&<Price id={k} o={best}/>}
      {best&&best!==confirmed&&<small className="iv-stale">Prix du {when(best.market?.day||catalog.asOf)} · à vérifier</small>}</div>
    </div>
    {confirmed&&confirmed!==best&&<div className="iv-confirmed">
      <strong>Meilleur prix confirmé aujourd’hui · {costLabel(k,confirmed.rate).join(' / ')}</strong>
      <a {...outside} href={confirmed.url}>{confirmed.name} · {money(confirmed.price)} pour {confirmed.lot}<ExternalLink size={14}/></a>
    </div>}
    <p>{hints[k]}</p>
    <div className="iv-selected"><span>Tarif du plan <b>{costLabel(k,x.rate).join(' / ')}</b></span>
      <button type="button" className="sr-link" onClick={advanced}>Régler le coût <ArrowRight size={16}/></button>
    </div>
    {x.warn&&<small className="sr-warning">{x.warn}</small>}
    <div role="status">{msg&&<small className="sr-gain">{msg}</small>}</div>
    {!!discounts.length&&<div className="iv-ladder">
      <b>{discounts.some(o=>o.real)?'Prix de gros':'Lots plus grands'}</b>
      {discounts.map((o,i)=><div key={i}><span>{o.real?'Dès ':''}{o.lot}<small>{o.shop}{!confirmedOn(o,today)&&' · à vérifier'}</small></span><Price id={k} o={o}/>
        {o.min?<button type="button" className="sr-link" onClick={()=>choose(o.rate,1)}>Choisir</button>:<span>{money(o.price)}</span>}</div>)}
      {k==='sealed'&&<small>Le tarif par palette dépend de la quantité commandée. Vérifie le minimum avant achat.</small>}
    </div>}
    <h3>Toutes les offres</h3>
    {rows.map(o=>{
      const history=o.market?.history
      return <div key={o.ref||o.url+o.count} className="iv-offer">
        <div>
          <a {...outside} href={o.url}>{o.name}<ExternalLink size={14}/></a>
          <small>{[shop(o),o.seller].filter(Boolean).join(' · ')}</small>
          <DateLine {...{o,catalog,today}}/>
          {o.imported&&<small>Vérifier port et taxes au paiement.</small>}
          {o.note&&<small>{o.note}</small>}
          {history?.length>1&&<details><summary>Historique du lot</summary>{history.map(d=><small key={d.day}>{when(d.day)} · {money(d.price)}</small>)}</details>}
        </div>
        <div>{o===best&&<strong className={o===confirmed?'sr-gain':'iv-stale'}>{o===confirmed?'Meilleur prix unitaire':'Prix le plus bas · à vérifier'}</strong>}
          <Price id={k} o={o}/><small>{money(o.price)} pour {o.lot}</small>
          {o.brushes?<button type="button" className="sr-link" onClick={()=>visit('basket')}>Voir le lot combiné <ArrowRight size={14}/></button>:
          <button type="button" className="btn" aria-pressed={selected===o} disabled={o.market?.out} onClick={()=>choose(o.price,o.count,o.ref)}>
            {o.market?.out?'En rupture':selected===o?<><Check size={14}/>Retenu</>:'Utiliser ce prix'}</button>}
        </div>
      </div>
    })}
    <small>Les prix affichés portent sur le lot indiqué. Les frais de livraison et les remises personnelles restent à vérifier.</small>
  </>
}
function Report({catalog,lines,choose,today}){
  const m=catalog.monitor
  const groups=[['ok','Tarifs confirmés'],['out','Indisponibles'],['review','À contrôler'],['blocked','Accès limité'],['pending','Non vérifiés aujourd’hui']]
  const states=new Map(groups.map(([key])=>[key,[]]))
  for(const x of lines){
    const offers=[...x.offers,...(x.key==='sealed'?catalog.easter.tiers.filter(t=>t.min>1).map(t=>({...t,name:'À partir de '+t.min+' palettes',url:x.offers[0].url})):[])]
    for(const o of offers){
      const g=o.market?.checked===today?o.market?.status:null
      states.get(g||'pending').push({id:x.key,o})
    }
  }
  return <>
    <h2 id="iv-heading">Veille des prix</h2>
    <p>{m?.last?'Dernier passage le '+when(m.last)+'. ':'Premier relevé du '+when(catalog.asOf)+'. '}
      Les prix non vérifiables gardent leur dernière date. Une rupture confirmée écarte l’offre du classement.</p>
    <p>Les paliers d’un même vendeur sont contrôlés séparément. Ton stock et les tarifs que tu as saisis restent inchangés.</p>
    {groups.map(([id,label])=>{
      const list=states.get(id)
      if(!list.length)return null
      return <details key={id} className="iv-log"><summary>{label} · {list.length}</summary>
        {list.map(({id:k,o},n)=><button type="button" key={n} onClick={()=>choose(k)}><span>{o.name}<small>{shop(o)} · dernier prix du {when(o.market?.day||catalog.asOf)}</small></span>
          <b>{money(o.price)}</b><ChevronRight size={16}/></button>)}</details>
    })}
  </>
}
export default function Inventory({catalog,lines,setPack,visit,advanced}){
  const today=parisDay()
  const [query,search]=useState(''),[group,filter]=useState('all'),[id,pick]=useState(null)
  const groups=categories.filter(g=>lines.some(x=>x.group===g.id))
  const list=lines.filter(x=>(group==='all'||group===x.group)&&terms(query).split(' ').every(t=>x.search.includes(t)))
  const selected=lines.find(x=>x.key===id)
  const total=lines.reduce((n,x)=>n+x.offers.length,0)
  return <section className="iv" aria-label="Stock virtuel">
    <div className="iv-intro"><div>
      <b>{lines.length} références · {count(total)}</b>
      <small>Meilleurs prix relevés à l’unité, hors port · visuels indicatifs</small>
    </div>
    <div>
      {catalog.offers.gift&&<a href="?serie=coffrets#series" className="sr-link"><Gift size={16}/>Coffrets 3D<ArrowUpRight size={14}/></a>}
      <button type="button" className="sr-link" onClick={()=>pick('report')}><ChartNoAxesCombined size={17}/>Veille des prix{catalog.monitor?.last?' · '+when(catalog.monitor.last):''}</button>
    </div></div>
    <div className="iv-filters">
      <div className="iv-groups">{[['all','Tout'],...groups.map(g=>[g.id,names[g.id]])].map(([key,title])=>
        <button type="button" key={key} aria-pressed={group===key} onClick={()=>filter(key)}>{title}</button>)}</div>
      <label className="iv-search"><Search size={16}/><input aria-label="Rechercher une fourniture" type="search" placeholder="Objet ou boutique" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    <div className="iv-grid">{list.map(x=><Card key={x.key} catalog={catalog} x={x} setPack={setPack} today={today} open={()=>pick(x.key)}/>)}</div>
    {!list.length&&<div className="iv-none"><Info size={20}/>Aucun résultat <button type="button" className="sr-link" onClick={()=>{search('');filter('all')}}>Tout afficher</button></div>}
    {id&&<Dialog close={()=>pick(null)}>{selected?<Detail key={id} x={selected} {...{catalog,setPack,visit,today}} advanced={()=>advanced(id)}/>:
      <Report {...{catalog,lines,today}} choose={pick}/>}</Dialog>}
  </section>
}
